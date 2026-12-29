package com.baird.calendar;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.security.SecureRandom;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.TimeZone;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The calendar's own copy of server/index.js: serves the page and answers its /api calls, so no
 * computer has to stay on. Only programs on the calendar can reach it. A computer gets in through
 * "adb forward", which is how android/calendar.sh signs in to Google.
 *
 * It differs from server/index.js in two ways: it stays signed in after a restart, and it keeps
 * copies of the chosen photos, because Google's photo addresses stop working after an hour.
 */
class CalendarServer {
    /** What the server needs from Android. */
    interface Store {
        String get(String key);

        /** Saves a value, or removes it when the value is null. */
        void put(String key, String value);

        /** A file of the built page, or null if there is none. */
        InputStream page(String path) throws IOException;

        File photoFolder();
    }

    private static final String SCOPES =
            "openid profile email https://www.googleapis.com/auth/photoslibrary.readonly"
                    + " https://www.googleapis.com/auth/photospicker.mediaitems.readonly"
                    + " https://www.googleapis.com/auth/calendar.readonly"
                    + " https://www.googleapis.com/auth/calendar.calendarlist.readonly";
    private static final List<String> SETUP_KEYS = Arrays.asList(
            "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "WEATHER_LATITUDE", "WEATHER_LONGITUDE");
    private static final int MAX_PHOTOS = 300;
    private static final int MAX_BODY = 64 * 1024;

    private final Store store;
    private final int port;
    private final ExecutorService requests = Executors.newCachedThreadPool();
    private final Object tokenLock = new Object();
    private final Object photoLock = new Object();
    private volatile String signInState;

    // Tests point these at a stand-in for Google.
    String accountsHost = "https://accounts.google.com";
    String tokenHost = "https://oauth2.googleapis.com";
    String calendarHost = "https://www.googleapis.com";
    String pickerHost = "https://photospicker.googleapis.com";

    CalendarServer(Store store, int port) {
        this.store = store;
        this.port = port;
    }

    void start() throws IOException {
        final ServerSocket socket =
                new ServerSocket(port, 50, InetAddress.getByName("127.0.0.1"));
        Thread thread = new Thread(new Runnable() {
            @Override
            public void run() {
                while (true) {
                    try {
                        handleLater(socket.accept());
                    } catch (IOException e) {
                        pause();
                    }
                }
            }
        }, "calendar-server");
        thread.setDaemon(true);
        thread.start();
    }

    private static void pause() {
        try {
            Thread.sleep(500);
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        }
    }

    private void handleLater(final Socket client) {
        requests.execute(new Runnable() {
            @Override
            public void run() {
                try {
                    client.setSoTimeout(15000);
                    Response response = respond(client.getInputStream());
                    if (response != null) response.writeTo(client.getOutputStream());
                } catch (IOException ignored) {
                    // The page went away before its answer did.
                } finally {
                    close(client);
                }
            }
        });
    }

    private static void close(Socket client) {
        try {
            client.close();
        } catch (IOException ignored) {
            // Already closed.
        }
    }

    // --- Requests ---

    private Response respond(InputStream in) throws IOException {
        Request request = Request.read(new BufferedInputStream(in));
        if (request == null) return null;
        // Keeps other websites from reaching this server through a visitor's browser.
        String host = request.headers.get("host");
        if (!("localhost:" + port).equals(host) && !("127.0.0.1:" + port).equals(host)) {
            return Response.error(403, "wrong host");
        }
        try {
            return route(request);
        } catch (NotSignedIn e) {
            return Response.error(401, "not authed");
        } catch (GoogleError e) {
            return Response.json(e.status, e.body);
        } catch (IOException e) {
            return Response.error(502, "could not reach Google");
        } catch (JSONException e) {
            return Response.error(502, "unexpected answer from Google");
        }
    }

    private Response route(Request request) throws IOException, JSONException {
        String path = request.path;
        if (request.method.equals("POST")) {
            // A website can't add this header without this server's permission.
            if (path.equals("/setup") && request.headers.containsKey("x-calendar-setup")) {
                return setUp(request.body);
            }
            if (path.equals("/api/google/picker/session")) return createPickerSession();
            return Response.error(404, "not found");
        }
        if (!request.method.equals("GET")) return Response.error(405, "not allowed");

        if (path.equals("/auth/google")) return startSignIn();
        if (path.equals("/auth/google/callback")) return finishSignIn(request.query);
        if (path.equals("/api/config")) return config();
        if (path.equals("/api/google/calendars")) return calendars();
        if (path.equals("/api/google/photos")) return photos(request.query.get("sessionId"));
        if (path.startsWith("/api/photos/")) return photo(path.substring("/api/photos/".length()));

        String session = "/api/google/picker/session/";
        if (path.startsWith(session)) {
            String id = URLDecoder.decode(path.substring(session.length()), "UTF-8");
            return Response.json(200, google(pickerHost + "/v1/sessions/" + encode(id)));
        }
        String calendar = "/api/google/calendar/";
        if (path.startsWith(calendar) && path.endsWith("/events")) {
            String id = path.substring(calendar.length(), path.length() - "/events".length());
            return events(URLDecoder.decode(id, "UTF-8"), request.query.get("maxResults"));
        }
        if (path.startsWith("/api/") || path.startsWith("/auth/")) {
            return Response.error(404, "not found");
        }
        return page(path);
    }

    /** Takes the lines of .env that the calendar needs. */
    private Response setUp(String lines) throws IOException {
        for (String line : lines.split("\n")) {
            int split = line.indexOf('=');
            if (split < 0 || !SETUP_KEYS.contains(line.substring(0, split).trim())) continue;
            String value = line.substring(split + 1).trim();
            if (value.length() > 1 && "\"'".indexOf(value.charAt(0)) >= 0
                    && value.charAt(value.length() - 1) == value.charAt(0)) {
                value = value.substring(1, value.length() - 1);
            }
            store.put(line.substring(0, split).trim(), value.isEmpty() ? null : value);
        }
        return Response.text(200, "text/plain", store.get("GOOGLE_CLIENT_ID") == null
                || store.get("GOOGLE_CLIENT_SECRET") == null ? "missing\n" : "ok\n");
    }

    private Response config() throws IOException, JSONException {
        JSONObject config = new JSONObject();
        config.put("latitude", number(store.get("WEATHER_LATITUDE")));
        config.put("longitude", number(store.get("WEATHER_LONGITUDE")));
        return Response.json(200, config);
    }

    private static Object number(String text) {
        try {
            return text == null ? JSONObject.NULL : (Object) Double.valueOf(text);
        } catch (NumberFormatException e) {
            return JSONObject.NULL;
        }
    }

    private Response page(String path) throws IOException {
        String file = path.equals("/") ? "index.html" : path.substring(1);
        if (file.contains("..")) return Response.error(404, "not found");
        InputStream in = store.page(file);
        if (in == null) return Response.error(404, "not found");
        Response response = new Response(200, contentType(file), readAll(in));
        // Built files have a new name each time they change. index.html doesn't.
        response.headers.put("Cache-Control",
                file.startsWith("assets/") ? "max-age=31536000" : "no-cache");
        return response;
    }

    private static String contentType(String file) {
        if (file.endsWith(".html")) return "text/html; charset=utf-8";
        if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (file.endsWith(".css")) return "text/css; charset=utf-8";
        if (file.endsWith(".svg")) return "image/svg+xml";
        if (file.endsWith(".png")) return "image/png";
        if (file.endsWith(".jpg")) return "image/jpeg";
        return "application/octet-stream";
    }

    // --- Google sign-in ---

    private String redirectUri() {
        return "http://localhost:" + port + "/auth/google/callback";
    }

    private Response startSignIn() throws IOException {
        if (store.get("GOOGLE_CLIENT_ID") == null) {
            return Response.text(500, "text/plain", "Run android/calendar.sh install first.");
        }
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        StringBuilder state = new StringBuilder();
        for (byte b : random) state.append(String.format("%02x", b));
        signInState = state.toString();

        Response response = Response.text(302, "text/plain", "");
        response.headers.put("Location", accountsHost + "/o/oauth2/v2/auth?" + form(
                "client_id", store.get("GOOGLE_CLIENT_ID"),
                "redirect_uri", redirectUri(),
                "response_type", "code",
                "scope", SCOPES,
                "access_type", "offline",
                "prompt", "consent",
                "state", signInState));
        return response;
    }

    private Response finishSignIn(Map<String, String> query) throws IOException, JSONException {
        String state = signInState;
        if (state == null || !state.equals(query.get("state"))) {
            return Response.text(400, "text/plain", "This sign-in is out of date. Start again.");
        }
        signInState = null;
        if (query.get("code") == null) {
            return Response.text(400, "text/plain", "Google didn't sign you in. Start again.");
        }
        synchronized (tokenLock) {
            saveTokens(requestTokens(
                    "code", query.get("code"),
                    "redirect_uri", redirectUri(),
                    "grant_type", "authorization_code"));
        }
        Response response = Response.text(302, "text/plain", "");
        response.headers.put("Location", "/");
        return response;
    }

    private JSONObject requestTokens(String... fields) throws IOException, JSONException {
        String body = form(fields) + "&" + form(
                "client_id", store.get("GOOGLE_CLIENT_ID"),
                "client_secret", store.get("GOOGLE_CLIENT_SECRET"));
        return parse(call("POST", tokenHost + "/token", null,
                "application/x-www-form-urlencoded", body));
    }

    private void saveTokens(JSONObject tokens) throws JSONException {
        long seconds = tokens.optLong("expires_in", 3600);
        store.put("access_token", tokens.getString("access_token"));
        store.put("expires_at", String.valueOf(System.currentTimeMillis() + seconds * 1000));
        // Google only sends this at sign-in, not when it renews the access token.
        if (tokens.has("refresh_token")) {
            store.put("refresh_token", tokens.getString("refresh_token"));
        }
    }

    private String accessToken() throws IOException, JSONException {
        synchronized (tokenLock) {
            String token = store.get("access_token");
            String expires = store.get("expires_at");
            if (token != null && expires != null
                    && Long.parseLong(expires) - 60000 > System.currentTimeMillis()) {
                return token;
            }
            String refresh = store.get("refresh_token");
            if (refresh == null) throw new NotSignedIn();
            try {
                saveTokens(requestTokens("refresh_token", refresh, "grant_type", "refresh_token"));
            } catch (GoogleError e) {
                // The sign-in was withdrawn or ran out. Anything else may work next time.
                if (!"invalid_grant".equals(e.body.optString("error"))) throw e;
                signOut();
                throw new NotSignedIn();
            }
            return store.get("access_token");
        }
    }

    private void signOut() {
        store.put("access_token", null);
        store.put("expires_at", null);
        store.put("refresh_token", null);
    }

    // --- Google Calendar ---

    private Response calendars() throws IOException, JSONException {
        JSONArray items = google(calendarHost + "/calendar/v3/users/me/calendarList")
                .optJSONArray("items");
        JSONArray calendars = new JSONArray();
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            JSONObject calendar = new JSONObject();
            calendar.put("id", item.getString("id"));
            calendar.put("summary", item.optString("summary", item.getString("id")));
            calendar.put("primary", item.optBoolean("primary"));
            calendar.put("accessRole", item.optString("accessRole"));
            calendars.put(calendar);
        }
        return Response.json(200, calendars);
    }

    private Response events(String calendarId, String requestedMax)
            throws IOException, JSONException {
        int max = 5;
        try {
            if (requestedMax != null) max = Math.max(1, Math.min(20, Integer.parseInt(requestedMax)));
        } catch (NumberFormatException ignored) {
            // Keep the default.
        }
        SimpleDateFormat utc = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        utc.setTimeZone(TimeZone.getTimeZone("UTC"));
        JSONArray items = google(calendarHost + "/calendar/v3/calendars/" + encode(calendarId)
                + "/events?" + form(
                        "timeMin", utc.format(new Date()),
                        "maxResults", String.valueOf(max),
                        "singleEvents", "true",
                        "orderBy", "startTime")).optJSONArray("items");
        JSONArray events = new JSONArray();
        for (int i = 0; items != null && i < items.length(); i++) {
            JSONObject item = items.getJSONObject(i);
            JSONObject start = item.optJSONObject("start");
            if (start == null) continue;
            JSONObject event = new JSONObject();
            event.put("id", item.getString("id"));
            event.put("title", item.optString("summary", "No title"));
            event.put("start", start.optString("dateTime", start.optString("date")));
            events.put(event);
        }
        return Response.json(200, events);
    }

    // --- Google Photos ---

    private Response createPickerSession() throws IOException, JSONException {
        return Response.json(200, parse(call("POST", pickerHost + "/v1/sessions", accessToken(),
                "application/json", "{}")));
    }

    /** Lists the photos kept here. A session that isn't kept yet is copied from Google first. */
    private Response photos(String session) throws IOException, JSONException {
        synchronized (photoLock) {
            if (session != null && !session.isEmpty()
                    && !session.equals(store.get("photo_session"))) {
                try {
                    copyPhotos(session);
                } catch (IOException e) {
                    // An old session no longer works. The photos already kept still do.
                    if (photoNames().isEmpty()) throw e;
                }
            }
            JSONArray addresses = new JSONArray();
            for (String name : photoNames()) addresses.put("/api/photos/" + name);
            return Response.json(200, addresses);
        }
    }

    private List<String> photoNames() {
        List<String> names = new ArrayList<>();
        String set = store.get("photo_set");
        String[] files = store.photoFolder().list();
        if (set != null && files != null) {
            for (String name : files) {
                if (name.startsWith(set + "-") && name.endsWith(".jpg")) names.add(name);
            }
        }
        Collections.sort(names);
        return names;
    }

    private void copyPhotos(String session) throws IOException, JSONException {
        List<String> addresses = new ArrayList<>();
        String next = "";
        do {
            JSONObject list = google(pickerHost + "/v1/mediaItems?" + form(
                    "sessionId", session, "pageSize", "100", "pageToken", next));
            JSONArray items = list.optJSONArray("mediaItems");
            for (int i = 0; items != null && i < items.length(); i++) {
                JSONObject item = items.getJSONObject(i);
                JSONObject file = item.optJSONObject("mediaFile");
                if (file == null || item.optString("type").equals("VIDEO")) continue;
                addresses.add(file.getString("baseUrl") + "=w1920-h1920");
            }
            next = list.optString("nextPageToken");
        } while (!next.isEmpty() && addresses.size() < MAX_PHOTOS);
        if (addresses.isEmpty()) throw new IOException("no photos");

        final String set = String.valueOf(System.currentTimeMillis());
        final String token = accessToken();
        ExecutorService downloads = Executors.newFixedThreadPool(4);
        List<Future<Boolean>> results = new ArrayList<>();
        for (int i = 0; i < Math.min(addresses.size(), MAX_PHOTOS); i++) {
            final String address = addresses.get(i);
            final File file = new File(store.photoFolder(),
                    String.format(Locale.US, "%s-%03d.jpg", set, i));
            results.add(downloads.submit(new Callable<Boolean>() {
                @Override
                public Boolean call() {
                    return copyPhoto(address, token, file);
                }
            }));
        }
        downloads.shutdown();
        int copied = 0;
        for (Future<Boolean> result : results) {
            try {
                if (result.get()) copied++;
            } catch (Exception ignored) {
                // Counted as not copied.
            }
        }
        if (copied == 0) throw new IOException("no photos could be copied");

        store.put("photo_set", set);
        store.put("photo_session", session);
        File[] files = store.photoFolder().listFiles();
        for (int i = 0; files != null && i < files.length; i++) {
            if (!files[i].getName().startsWith(set + "-")) files[i].delete();
        }
    }

    private static boolean copyPhoto(String address, String token, File file) {
        File part = new File(file.getPath() + ".part");
        try {
            byte[] photo = call("GET", address, token, null, null);
            try (OutputStream out = new FileOutputStream(part)) {
                out.write(photo);
            }
            return part.renameTo(file);
        } catch (IOException e) {
            part.delete();
            return false;
        }
    }

    private Response photo(String name) throws IOException {
        if (!name.matches("[0-9]+-[0-9]+\\.jpg")) return Response.error(404, "not found");
        File file = new File(store.photoFolder(), name);
        if (!file.exists()) return Response.error(404, "not found");
        Response response = new Response(200, "image/jpeg", readAll(new FileInputStream(file)));
        response.headers.put("Cache-Control", "max-age=31536000");
        return response;
    }

    // --- Calls to Google ---

    private JSONObject google(String url) throws IOException, JSONException {
        return parse(call("GET", url, accessToken(), null, null));
    }

    private static JSONObject parse(byte[] body) throws IOException, JSONException {
        return new JSONObject(new String(body, "UTF-8"));
    }

    private static byte[] call(String method, String url, String token, String type, String body)
            throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setRequestMethod(method);
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            if (token != null) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", type);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes("UTF-8"));
                }
            }
            int status = connection.getResponseCode();
            if (status < 400) return readAll(connection.getInputStream());

            InputStream error = connection.getErrorStream();
            String text = error == null ? "" : new String(readAll(error), "UTF-8");
            JSONObject json;
            try {
                json = new JSONObject(text);
            } catch (JSONException e) {
                json = new JSONObject();
            }
            throw new GoogleError(status, json);
        } finally {
            connection.disconnect();
        }
    }

    private static class NotSignedIn extends IOException {}

    private static class GoogleError extends IOException {
        final int status;
        final JSONObject body;

        GoogleError(int status, JSONObject body) {
            super("Google answered " + status);
            this.status = status;
            this.body = body;
        }
    }

    // --- Helpers ---

    private static String encode(String text) throws IOException {
        return URLEncoder.encode(text, "UTF-8").replace("+", "%20");
    }

    /** Joins names and values as name=value&name=value, leaving out empty values. */
    private static String form(String... fields) throws IOException {
        StringBuilder form = new StringBuilder();
        for (int i = 0; i < fields.length; i += 2) {
            if (fields[i + 1] == null || fields[i + 1].isEmpty()) continue;
            if (form.length() > 0) form.append('&');
            form.append(fields[i]).append('=').append(encode(fields[i + 1]));
        }
        return form.toString();
    }

    private static byte[] readAll(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) out.write(buffer, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private static class Request {
        String method;
        String path;
        String body = "";
        final Map<String, String> query = new HashMap<>();
        final Map<String, String> headers = new HashMap<>();

        /** Returns null if the browser closed the connection or sent something unreadable. */
        static Request read(InputStream in) throws IOException {
            String first = line(in);
            String[] parts = first == null ? new String[0] : first.split(" ");
            if (parts.length < 2) return null;
            Request request = new Request();
            request.method = parts[0];
            String[] target = parts[1].split("\\?", 2);
            request.path = target[0];
            if (target.length > 1) {
                for (String pair : target[1].split("&")) {
                    String[] field = pair.split("=", 2);
                    if (field.length < 2) continue;
                    try {
                        request.query.put(field[0], URLDecoder.decode(field[1], "UTF-8"));
                    } catch (IllegalArgumentException ignored) {
                        // Leave out a value that isn't encoded properly.
                    }
                }
            }
            for (String header = line(in); header != null && !header.isEmpty(); header = line(in)) {
                int split = header.indexOf(':');
                if (split < 0) continue;
                request.headers.put(header.substring(0, split).trim().toLowerCase(Locale.US),
                        header.substring(split + 1).trim());
            }
            request.body = body(in, request.headers.get("content-length"));
            return request;
        }

        private static String body(InputStream in, String length) throws IOException {
            int size;
            try {
                size = length == null ? 0 : Integer.parseInt(length);
            } catch (NumberFormatException e) {
                throw new IOException("bad length");
            }
            if (size < 0 || size > MAX_BODY) throw new IOException("bad length");
            byte[] body = new byte[size];
            for (int read = 0; read < size; ) {
                int n = in.read(body, read, size - read);
                if (n < 0) throw new IOException("cut short");
                read += n;
            }
            return new String(body, "UTF-8");
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream line = new ByteArrayOutputStream();
            for (int c = in.read(); c != '\n'; c = in.read()) {
                if (c < 0) return null;
                if (line.size() > MAX_BODY) throw new IOException("line too long");
                if (c != '\r') line.write(c);
            }
            return line.toString("UTF-8");
        }
    }

    private static class Response {
        final int status;
        final byte[] body;
        final Map<String, String> headers = new HashMap<>();

        Response(int status, String type, byte[] body) {
            this.status = status;
            this.body = body;
            headers.put("Content-Type", type);
            headers.put("Cache-Control", "no-store");
        }

        static Response text(int status, String type, String text) throws IOException {
            return new Response(status, type, text.getBytes("UTF-8"));
        }

        static Response json(int status, Object json) throws IOException {
            return text(status, "application/json; charset=utf-8", json.toString());
        }

        static Response error(int status, String message) throws IOException {
            return text(status, "application/json; charset=utf-8",
                    "{\"error\":\"" + message + "\"}");
        }

        void writeTo(OutputStream out) throws IOException {
            StringBuilder head = new StringBuilder("HTTP/1.1 " + status + " \r\n");
            for (Map.Entry<String, String> header : headers.entrySet()) {
                head.append(header.getKey()).append(": ").append(header.getValue()).append("\r\n");
            }
            head.append("Content-Length: ").append(body.length).append("\r\n");
            head.append("Connection: close\r\n\r\n");
            out.write(head.toString().getBytes("UTF-8"));
            out.write(body);
            out.flush();
        }
    }
}
