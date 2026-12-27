package de.mblogistics.tablet;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.IBinder;

/**
 * Hält das Hauptgerät erreichbar, während MB Logistics im Hintergrund oder der Bildschirm aus ist. Nur auf Wunsch des Nutzers,
 * Android zeigt dafür eine dauerhafte Benachrichtigung. Neuere Android-Klassen per Reflexion: Übersetzt wird gegen Android 6.
 */
public class HauptgeraetDienst extends Service {

    private static final String CHANNEL = "hauptgeraet";
    private static final int NOTE = 1;

    static void set(Context context, boolean on) throws Exception {
        Intent i = new Intent(context, HauptgeraetDienst.class);
        if (!on) context.stopService(i);
        else if (Build.VERSION.SDK_INT >= 26) Context.class.getMethod("startForegroundService", Intent.class).invoke(context, i);
        else context.startService(i);
    }

    @Override
    @SuppressWarnings("deprecation")
    public int onStartCommand(Intent intent, int flags, int startId) {
        Notification.Builder b = new Notification.Builder(this);
        try {
            if (Build.VERSION.SDK_INT >= 26) {
                Class<?> type = Class.forName("android.app.NotificationChannel");
                Object channel = type.getConstructor(String.class, CharSequence.class, int.class)
                        .newInstance(CHANNEL, getString(R.string.hauptgeraet_kanal), 2); // 2 = leise
                NotificationManager.class.getMethod("createNotificationChannel", type).invoke(getSystemService(NOTIFICATION_SERVICE), channel);
                Notification.Builder.class.getMethod("setChannelId", String.class).invoke(b, CHANNEL);
            }
        } catch (Exception e) {
            stopSelf();
            return START_NOT_STICKY;
        }
        Intent open = new Intent(this, MainActivity.class);
        b.setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(getString(R.string.hauptgeraet_titel))
                .setContentText(getString(R.string.hauptgeraet_text))
                .setOngoing(true)
                .setContentIntent(PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE));
        startForeground(NOTE, b.build());
        return START_NOT_STICKY;
    }

    /** App aus der Übersicht gewischt: Ohne Oberfläche kann niemand mehr antworten, also auch nicht so tun. */
    @Override
    public void onTaskRemoved(Intent rootIntent) {
        Hauptgeraet.stop();
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
