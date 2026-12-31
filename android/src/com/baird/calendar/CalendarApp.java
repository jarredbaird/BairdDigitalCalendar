package com.baird.calendar;

import android.app.Application;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Handler;

/**
 * Puts the calendar back on the screen. The original app turns the screen off and on at the times
 * set in it, and shows itself each time the screen comes on.
 *
 * Android 10 only lets an app do this from the background with the "display over other apps"
 * permission, which calendar.sh install turns on.
 */
public class CalendarApp extends Application {
    /** The original can take a while to show itself, so this looks more than once. */
    private static final int[] CHECKS_MS = {1500, 5000, 10000, 20000};

    /** Whether the calendar is in front. Only used on the main thread. */
    static boolean showing;

    private final Handler handler = new Handler();
    private final Runnable show = new Runnable() {
        @Override
        public void run() {
            if (showing) return;
            startActivity(new Intent(CalendarApp.this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
    };

    @Override
    public void onCreate() {
        super.onCreate();
        // Android only sends this one to receivers registered while running.
        registerReceiver(new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                comeBack();
            }
        }, new IntentFilter(Intent.ACTION_SCREEN_ON));
    }

    private void comeBack() {
        handler.removeCallbacks(show);
        for (int delay : CHECKS_MS) handler.postDelayed(show, delay);
    }

    /** Shows the calendar after a restart, such as a power cut. */
    public static class StartReceiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction())) return;
            ((CalendarApp) context.getApplicationContext()).comeBack();
        }
    }
}
