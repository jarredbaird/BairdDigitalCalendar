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
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Callable;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;
import org.json.JSONTokener;

/**
 * The calendar's own copy of server/index.js: serves the page and answers its /api calls, so no
 * computer has to stay on. Only programs on the calendar can reach it. A computer gets in through
 * "adb forward", which is how android/calendar.sh signs in to Google.
 *
 * It differs from server/index.js in two ways: it stays signed in after a restart, and it keeps
 * copies of the chosen photos, because Google's photo addresses stop working after an hour.
 * What the pages do with calendars, tasks, stars and recipes is all in the page's own code.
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

        /** Where stars, recipes and the other things made on the calendar are kept. */
        File dataFolder();
    }

    private static final String SCOPES =
            "openid profile email https://www.googleapis.com/auth/photospicker.mediaitems.readonly"
                    + " https://www.googleapis.com/auth/calendar.events"
                    + " https://www.googleapis.com/auth/calendar.calendarlist.readonly";
    private static final List<String> SETUP_KEYS = Arrays.asList(
            "GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "CLICKUP_CLIENT_ID",
            "CLICKUP_CLIENT_SECRET", "WEATHER_LATITUDE", "WEATHER_LONGITUDE");
    private static final String JSON_TYPE = "application/json; charset=utf-8";
    private static final int MAX_PHOTOS = 300;
    private static final int MAX_BODY = 8 * 1024 * 1024;
    private static final int MAX_LINE = 64 * 1024;

    private final Store store;
    private final int port;
    private final ExecutorService requests = Executors.newCachedThreadPool();
    private final Object tokenLock = new Object();
    private final Object photoLock = new Object();
    private final Object dataLock = new Object();
    private volatile String signInState;

    // Tests point these at a stand-in.
    String accountsHost = "https://accounts.google.com";
    String tokenHost = "https://oauth2.googleapis.com";
    String calendarHost = "https://www.googleapis.com";
    String pickerHost = "https://photospicker.googleapis.com";
    String clickUpHost = "https://api.clickup.com";
    String clickUpSignIn = "https://app.clickup.com/api";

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
        } catch (RefusedCall e) {
            return Response.json(e.status, e.body);
        } catch (IOException e) {
            return Response.error(502, "could not reach the internet");
        } catch (JSONException e) {
            return Response.error(502, "unexpected answer");
        }
    }

    private Response route(Request request) throws IOException, JSONException {
        String path = request.path;
        boolean get = request.method.equals("GET");
        // Another website can't add these headers without this server's permission.
        if (!get && path.equals("/setup")) {
            return request.headers.containsKey("x-calendar-setup")
                    ? setUp(request.text()) : Response.error(403, "not allowed");
        }
        if (!get && !request.headers.containsKey("x-calendar")) {
            return Response.error(403, "not allowed");
        }

        String calendarApi = "/api/google/calendar/";
        if (path.startsWith(calendarApi)) {
            return passToGoogle(request, path.substring(calendarApi.length()));
        }
        String clickUpApi = "/api/clickup/";
        if (path.startsWith(clickUpApi)) {
            return passToClickUp(request, path.substring(clickUpApi.length()));
        }
        if (path.equals("/api/store") || path.startsWith("/api/store/")) {
            return stored(request, path.substring("/api/store".length()));
        }
        if (path.equals("/api/google/picker/session") && request.method.equals("POST")) {
            return createPickerSession();
        }
        if (!get) return Response.error(404, "not found");

        if (path.equals("/auth/google")) return startSignIn();
        if (path.equals("/auth/google/callback")) return finishSignIn(request.query);
        if (path.equals("/auth/clickup")) return startClickUpSignIn();
        if (path.equals("/auth/clickup/callback")) return finishClickUpSignIn(request.query);
        if (path.equals("/api/config")) return config();
        if (path.equals("/api/google/photos")) return photos(request.query.get("sessionId"));
        if (path.startsWith("/api/photos/")) return photo(path.substring("/api/photos/".length()));

        String session = "/api/google/picker/session/";
        if (path.startsWith(session)) {
            String id = URLDecoder.decode(path.substring(session.length()), "UTF-8");
            return Response.json(200, google(pickerHost + "/v1/sessions/" + encode(id)));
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
        // Google is needed. ClickUp can be added to .env later.
        return Response.text(200, "text/plain", store.get("GOOGLE_CLIENT_ID") == null
                || store.get("GOOGLE_CLIENT_SECRET") == null ? "missing\n" : "ok\n");
    }

    private Response config() throws IOException, JSONException {
        JSONObject config = new JSONObject();
        config.put("latitude", number(store.get("WEATHER_LATITUDE")));
        config.put("longitude", number(store.get("WEATHER_LONGITUDE")));
        config.put("google", store.get("refresh_token") != null);
        config.put("clickup", store.get("clickup_token") != null);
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

    private String redirectUri(String service) {
        return "http://localhost:" + port + "/auth/" + service + "/callback";
    }

    /** Makes the one-time value that ties a sign-in's answer to its start. */
    private String newSignInState() {
        byte[] random = new byte[16];
        new SecureRandom().nextBytes(random);
        StringBuilder state = new StringBuilder();
        for (byte b : random) state.append(String.format("%02x", b));
        signInState = state.toString();
        return signInState;
    }

    /** Checks a sign-in's answer. Returns what to tell the user, or null if it's good. */
    private Response checkAnswer(Map<String, String> query) throws IOException {
        String state = signInState;
        if (state == null || !state.equals(query.get("state"))) {
            return Response.text(400, "text/plain", "This sign-in is out of date. Start again.");
        }
        signInState = null;
        if (query.get("code") == null) {
            return Response.text(400, "text/plain", "You weren't signed in. Start again.");
        }
        return null;
    }

    private static Response redirect(String location) throws IOException {
        Response response = Response.text(302, "text/plain", "");
        response.headers.put("Location", location);
        return response;
    }

    private Response startSignIn() throws IOException {
        if (store.get("GOOGLE_CLIENT_ID") == null) {
            return Response.text(500, "text/plain", "Run android/calendar.sh install first.");
        }
        return redirect(accountsHost + "/o/oauth2/v2/auth?" + form(
                "client_id", store.get("GOOGLE_CLIENT_ID"),
                "redirect_uri", redirectUri("google"),
                "response_type", "code",
                "scope", SCOPES,
                "access_type", "offline",
                "prompt", "consent",
                "state", newSignInState()));
    }

    private Response finishSignIn(Map<String, String> query) throws IOException, JSONException {
        Response problem = checkAnswer(query);
        if (problem != null) return problem;
        synchronized (tokenLock) {
            saveTokens(requestTokens(
                    "code", query.get("code"),
                    "redirect_uri", redirectUri("google"),
                    "grant_type", "authorization_code"));
        }
        return redirect("/#settings");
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
            } catch (RefusedCall e) {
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

    // --- ClickUp sign-in. ClickUp's sign-ins don't run out. ---

    private Response startClickUpSignIn() throws IOException {
        if (store.get("CLICKUP_CLIENT_ID") == null || store.get("CLICKUP_CLIENT_SECRET") == null) {
            return Response.text(500, "text/plain", "Fill in CLICKUP_CLIENT_ID and "
                    + "CLICKUP_CLIENT_SECRET in .env, then run android/calendar.sh signin.");
        }
        return redirect(clickUpSignIn + "?" + form(
                "client_id", store.get("CLICKUP_CLIENT_ID"),
                "redirect_uri", redirectUri("clickup"),
                "state", newSignInState()));
    }

    private Response finishClickUpSignIn(Map<String, String> query)
            throws IOException, JSONException {
        Response problem = checkAnswer(query);
        if (problem != null) return problem;
        JSONObject fields = new JSONObject();
        fields.put("client_id", store.get("CLICKUP_CLIENT_ID"));
        fields.put("client_secret", store.get("CLICKUP_CLIENT_SECRET"));
        fields.put("code", query.get("code"));
        JSONObject answer = parse(call("POST", clickUpHost + "/api/v2/oauth/token", null,
                JSON_TYPE, fields.toString()));
        store.put("clickup_token", answer.getString("access_token"));
        return redirect("/#settings");
    }

    // --- Calls passed on for the page, with the sign-in added ---

    private Response passToGoogle(Request request, String path) throws IOException, JSONException {
        return pass(googleCall(request.method,
                calendarHost + "/calendar/v3/" + address(path, request), body(request)));
    }

    private Response passToClickUp(Request request, String path) throws IOException {
        String token = store.get("clickup_token");
        if (token == null) throw new NotSignedIn();
        return pass(call(request.method, clickUpHost + "/api/v2/" + address(path, request),
                "Bearer " + token, JSON_TYPE, body(request)));
    }

    private static Response pass(byte[] answer) {
        return new Response(200, JSON_TYPE, answer.length == 0 ? new byte[] {'{', '}'} : answer);
    }

    private static String address(String path, Request request) throws IOException {
        if (path.contains("..")) throw new IOException("bad address");
        return request.rawQuery.isEmpty() ? path : path + "?" + request.rawQuery;
    }

    private static String body(Request request) throws IOException {
        return request.method.equals("GET") || request.method.equals("DELETE")
                ? null : request.text();
    }

    // --- Things made on the calendar: one JSON file for each kind ---

    /** Reads or saves one file (/name), or all of them at once for a backup. */
    private Response stored(Request request, String path) throws IOException, JSONException {
        synchronized (dataLock) {
            boolean save = request.method.equals("PUT");
            if (!save && !request.method.equals("GET")) return Response.error(405, "not allowed");

            if (path.isEmpty()) {
                if (save) {
                    JSONObject all = new JSONObject(request.text());
                    JSONArray names = all.names();
                    for (int i = 0; names != null && i < names.length(); i++) {
                        if (!isDataName(names.getString(i))) return Response.error(400, "bad name");
                    }
                    for (int i = 0; names != null && i < names.length(); i++) {
                        saveData(names.getString(i), all.get(names.getString(i)).toString());
                    }
                    return Response.json(200, new JSONObject());
                }
                JSONObject all = new JSONObject();
                String[] files = store.dataFolder().list();
                for (int i = 0; files != null && i < files.length; i++) {
                    if (!files[i].endsWith(".json")) continue;
                    String name = files[i].substring(0, files[i].length() - ".json".length());
                    all.put(name, new JSONTokener(readData(name)).nextValue());
                }
                return Response.json(200, all);
            }

            String name = path.substring(1);
            if (!isDataName(name)) return Response.error(404, "not found");
            if (save) {
                // Refuses anything cut short, before it replaces what's there.
                Object value = new JSONTokener(request.text()).nextValue();
                if (!(value instanceof JSONObject) && !(value instanceof JSONArray)) {
                    return Response.error(400, "not JSON");
                }
                saveData(name, value.toString());
                return Response.json(200, new JSONObject());
            }
            String text = readData(name);
            return Response.text(200, JSON_TYPE, text == null ? "null" : text);
        }
    }

    private static boolean isDataName(String name) {
        return name.matches("[a-z]{1,40}");
    }

    private String readData(String name) throws IOException {
        File file = new File(store.dataFolder(), name + ".json");
        return file.exists() ? new String(readAll(new FileInputStream(file)), "UTF-8") : null;
    }

    private void saveData(String name, String text) throws IOException {
        File part = new File(store.dataFolder(), name + ".part");
        try (FileOutputStream out = new FileOutputStream(part)) {
            out.write(text.getBytes("UTF-8"));
            out.getFD().sync();
        }
        if (!part.renameTo(new File(store.dataFolder(), name + ".json"))) {
            throw new IOException("could not save");
        }
    }

    // --- Google Photos ---

    private Response createPickerSession() throws IOException, JSONException {
        return Response.json(200, parse(googleCall("POST", pickerHost + "/v1/sessions", "{}")));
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
        final String token = "Bearer " + accessToken();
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
        return parse(googleCall("GET", url, null));
    }

    private byte[] googleCall(String method, String url, String body)
            throws IOException, JSONException {
        try {
            return call(method, url, "Bearer " + accessToken(), JSON_TYPE, body);
        } catch (RefusedCall e) {
            // Get a new access token next time, in case Google ended this one early.
            if (e.status == 401) store.put("expires_at", "0");
            throw e;
        }
    }

    private static JSONObject parse(byte[] body) throws IOException, JSONException {
        return new JSONObject(new String(body, "UTF-8"));
    }

    private static byte[] call(String method, String url, String token, String type, String body)
            throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(30000);
            if (token != null) connection.setRequestProperty("Authorization", token);
            if (method.equals("PATCH")) {
                // Google takes it this way too, and Java's own HTTP client has no PATCH.
                connection.setRequestMethod("POST");
                connection.setRequestProperty("X-HTTP-Method-Override", "PATCH");
            } else {
                connection.setRequestMethod(method);
            }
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
            throw new RefusedCall(status, json);
        } finally {
            connection.disconnect();
        }
    }

    private static class NotSignedIn extends IOException {}

    /** An error answer from Google or ClickUp, passed on to the page as it came. */
    private static class RefusedCall extends IOException {
        final int status;
        final JSONObject body;

        RefusedCall(int status, JSONObject body) {
            super("Answered " + status);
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
        /** The part after the question mark, as it came, or an empty string. */
        String rawQuery = "";
        byte[] body = new byte[0];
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
                request.rawQuery = target[1];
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

        String text() throws IOException {
            return new String(body, "UTF-8");
        }

        private static byte[] body(InputStream in, String length) throws IOException {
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
            return body;
        }

        private static String line(InputStream in) throws IOException {
            ByteArrayOutputStream line = new ByteArrayOutputStream();
            for (int c = in.read(); c != '\n'; c = in.read()) {
                if (c < 0) return null;
                if (line.size() > MAX_LINE) throw new IOException("line too long");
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
