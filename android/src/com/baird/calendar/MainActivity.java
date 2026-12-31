package com.baird.calendar;

import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ActivityInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import java.io.IOException;

/**
 * Shows the calendar page full screen, from the server inside this app. Set up over adb:
 *   --es orientation landscape            or reverseLandscape, portrait, reversePortrait, auto
 *   --ez home true                        offer this app as the home screen (false to undo)
 *   --ez reload true                      show the page again, after a new one was copied here
 */
public class MainActivity extends Activity {
    private static final int PORT = 3000;
    private static final String PAGE = "http://localhost:" + PORT + "/";
    private static final int RETRY_MS = 10000;

    private static CalendarServer server;

    private final Handler handler = new Handler();
    private final Runnable reload = new Runnable() {
        @Override
        public void run() {
            load();
        }
    };
    private SharedPreferences settings;
    private WebView web;
    private boolean failed;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        settings = getSharedPreferences("calendar", MODE_PRIVATE);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        // Lets Chrome on a computer inspect the page over adb.
        WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(20, 28, 43));
        WebSettings options = web.getSettings();
        options.setJavaScriptEnabled(true);
        options.setDomStorageEnabled(true);
        // Tells the page it's on the wall calendar, where nobody can sign in.
        options.setUserAgentString(options.getUserAgentString() + " BairdCalendar");
        options.setUseWideViewPort(true);
        options.setLoadWithOverviewMode(true);
        web.setWebViewClient(new PageClient());
        setContentView(web);

        readExtras(getIntent());
        load();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (readExtras(intent)) load();
    }

    /** Follows any settings sent with the intent. Returns true if the page should load again. */
    private boolean readExtras(Intent intent) {
        String turned = intent.getStringExtra("orientation");
        if (turned != null) settings.edit().putString("orientation", turned).apply();
        if (intent.hasExtra("home")) {
            setHome(intent.getBooleanExtra("home", false));
        }
        setRequestedOrientation(orientation(settings.getString("orientation", "auto")));
        return intent.getBooleanExtra("reload", false);
    }

    private ComponentName homeAlias() {
        return new ComponentName(this, "com.baird.calendar.Home");
    }

    private void setHome(boolean on) {
        getPackageManager().setComponentEnabledSetting(
                homeAlias(),
                on ? PackageManager.COMPONENT_ENABLED_STATE_ENABLED
                        : PackageManager.COMPONENT_ENABLED_STATE_DISABLED,
                PackageManager.DONT_KILL_APP);
    }

    private boolean isHome() {
        return getPackageManager().getComponentEnabledSetting(homeAlias())
                == PackageManager.COMPONENT_ENABLED_STATE_ENABLED;
    }

    private static int orientation(String name) {
        switch (name) {
            case "landscape":
                return ActivityInfo.SCREEN_ORIENTATION_LANDSCAPE;
            case "reverseLandscape":
                return ActivityInfo.SCREEN_ORIENTATION_REVERSE_LANDSCAPE;
            case "portrait":
                return ActivityInfo.SCREEN_ORIENTATION_PORTRAIT;
            case "reversePortrait":
                return ActivityInfo.SCREEN_ORIENTATION_REVERSE_PORTRAIT;
            default:
                return ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED;
        }
    }

    private void load() {
        handler.removeCallbacks(reload);
        failed = false;
        // Android doesn't allow network work on the thread that draws the screen.
        new Thread(new Runnable() {
            @Override
            public void run() {
                final boolean started = startServer(getApplicationContext());
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (isDestroyed()) return;
                        if (started) web.loadUrl(PAGE);
                        else retryLater();
                    }
                });
            }
        }).start();
    }

    private static synchronized boolean startServer(Context app) {
        if (server != null) return true;
        CalendarServer starting = new CalendarServer(new AppStore(app), PORT);
        try {
            starting.start();
        } catch (IOException e) {
            return false;
        }
        server = starting;
        return true;
    }

    private void showMessage(String text) {
        web.loadDataWithBaseURL(null,
                "<meta name='viewport' content='width=device-width'>"
                        + "<body style='background:#141c2b;color:#fff;font:24px sans-serif;"
                        + "display:flex;height:90vh;align-items:center;justify-content:center;"
                        + "text-align:center'>" + text,
                "text/html", "utf-8", null);
    }

    private void retryLater() {
        if (failed) return;
        failed = true;
        showMessage("The calendar can't start yet. This keeps trying by itself.");
        handler.postDelayed(reload, RETRY_MS);
    }

    @Override
    protected void onResume() {
        super.onResume();
        CalendarApp.showing = true;
    }

    @Override
    protected void onPause() {
        CalendarApp.showing = false;
        super.onPause();
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            web.setSystemUiVisibility(View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                    | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                    | View.SYSTEM_UI_FLAG_LAYOUT_STABLE);
        }
    }

    @Override
    public void onBackPressed() {
        if (!isHome()) super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(reload);
        web.destroy();
        super.onDestroy();
    }

    private class PageClient extends WebViewClient {
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, String url) {
            if (url.startsWith(PAGE)) return false;
            // Google refuses sign-in inside an app like this one.
            Toast.makeText(MainActivity.this,
                    "Do this from your computer: run android/calendar.sh signin",
                    Toast.LENGTH_LONG).show();
            return true;
        }

        @Override
        public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame()) retryLater();
        }

        @Override
        public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame()) retryLater();
        }
    }
}
