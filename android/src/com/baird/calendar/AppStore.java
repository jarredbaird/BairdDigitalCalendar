package com.baird.calendar;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;

/** Keeps the server's sign-in and photos in storage that other apps can't read. */
class AppStore implements CalendarServer.Store {
    private final Context app;
    private final SharedPreferences values;

    AppStore(Context app) {
        this.app = app;
        values = app.getSharedPreferences("server", Context.MODE_PRIVATE);
    }

    @Override
    public String get(String key) {
        return values.getString(key, null);
    }

    @Override
    public void put(String key, String value) {
        values.edit().putString(key, value).apply();
    }

    /** A page copied here by "calendar.sh page" is used instead of the one built into the app. */
    @Override
    public InputStream page(String path) throws IOException {
        File copied = app.getExternalFilesDir("page");
        try {
            if (copied != null && new File(copied, "index.html").exists()) {
                return new FileInputStream(new File(copied, path));
            }
            return app.getAssets().open("page/" + path);
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override
    public File photoFolder() {
        File folder = new File(app.getFilesDir(), "photos");
        folder.mkdirs();
        return folder;
    }

    @Override
    public File dataFolder() {
        File folder = new File(app.getFilesDir(), "data");
        folder.mkdirs();
        return folder;
    }
}
