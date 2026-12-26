package de.mblogistics.tablet;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.Locale;

/**
 * Update der App: Versionsdatei lesen, APK laden, prüfen und an Android übergeben.
 *
 * Es wird nur gelesen, und nur von der einen Adresse in R.string.update_basis. Android selbst lehnt jede APK ab,
 * die nicht mit demselben Schlüssel signiert ist wie die installierte App. Die Daten der App bleiben bei einem Update erhalten.
 */
final class Updater {

    static final String APK = "MB-Lager-Tablet.apk";
    private static final int MAX_INFO = 64 * 1024;
    private static final int MAX_APK = 50 * 1024 * 1024;

    interface Listener { void onUpdate(JSONObject state); }

    private final Context context;
    private final Listener listener;
    private boolean busy;

    Updater(Context context, Listener listener) {
        this.context = context.getApplicationContext();
        this.listener = listener;
    }

    static JSONObject state(String state, String key, Object value) {
        JSONObject o = new JSONObject();
        try {
            o.put("state", state);
            if (key != null) o.put(key, value);
        } catch (Exception ignored) { }
        return o;
    }

    int ownVersionCode() {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    private synchronized boolean begin() {
        if (busy) return false;
        busy = true;
        return true;
    }

    private synchronized void end() { busy = false; }

    /** Versionsdatei lesen und an die Oberfläche geben. */
    void check() {
        if (!begin()) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection c = null;
                try {
                    c = open("version.json");
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    copy(c.getInputStream(), out, MAX_INFO, 0);
                    listener.onUpdate(state("info", "info", new JSONObject(new String(out.toByteArray(), "UTF-8"))));
                } catch (Exception e) {
                    listener.onUpdate(state("fehler", "text", "Keine Verbindung zur Update-Seite. Bitte später noch einmal versuchen."));
                } finally {
                    if (c != null) c.disconnect();
                    end();
                }
            }
        }, "update-suche").start();
    }

    /** Darf diese App Apps installieren? (Einzelerlaubnis ab Android 8, davor eine allgemeine Einstellung) */
    boolean mayInstall() {
        if (Build.VERSION.SDK_INT < 26) return true;
        try {
            PackageManager pm = context.getPackageManager();
            return (Boolean) PackageManager.class.getMethod("canRequestPackageInstalls").invoke(pm);
        } catch (Exception e) {
            return true;
        }
    }

    Intent permissionSettings() {
        return new Intent("android.settings.MANAGE_UNKNOWN_APP_SOURCES", Uri.parse("package:" + context.getPackageName()));
    }

    /** APK laden, prüfen und installieren. Die Sicherung der Datenbank legt der Aufrufer vorher an. */
    void install(final int versionCode, final String sha256) {
        if (!begin()) return;
        new Thread(new Runnable() {
            @Override
            public void run() {
                File apk = new File(context.getCacheDir(), "update.apk");
                try {
                    download(apk, sha256);
                    PackageInfo info = context.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
                    if (info == null || !context.getPackageName().equals(info.packageName)
                            || info.versionCode != versionCode || info.versionCode <= ownVersionCode()) {
                        throw new Problem("Die geladene Datei ist keine passende neue Version.");
                    }
                    listener.onUpdate(state("installieren", null, null));
                    commit(apk);
                } catch (Problem e) {
                    listener.onUpdate(state("fehler", "text", e.getMessage()));
                } catch (Exception e) {
                    listener.onUpdate(state("fehler", "text", "Das Update konnte nicht geladen werden. Die App und deine Daten sind unverändert."));
                } finally {
                    apk.delete();
                    end();
                }
            }
        }, "update-laden").start();
    }

    private void download(File apk, String sha256) throws Exception {
        HttpURLConnection c = open(APK);
        FileOutputStream out = new FileOutputStream(apk);
        try {
            byte[] hash = copy(c.getInputStream(), out, MAX_APK, c.getContentLength());
            StringBuilder hex = new StringBuilder();
            for (byte b : hash) hex.append(String.format(Locale.ROOT, "%02x", b));
            if (!hex.toString().equalsIgnoreCase(sha256)) {
                throw new Problem("Die Prüfsumme stimmt nicht. Es wurde nichts installiert, bitte später noch einmal versuchen.");
            }
        } finally {
            out.close();
            c.disconnect();
        }
    }

    private HttpURLConnection open(String file) throws Exception {
        HttpURLConnection c = (HttpURLConnection) new URL(context.getString(R.string.update_basis) + file).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(30000);
        c.setUseCaches(false);
        c.setRequestProperty("User-Agent", "MB-Lager-Tablet");
        if (c.getResponseCode() != 200) {
            c.disconnect();
            throw new Exception("HTTP " + c.getResponseCode());
        }
        return c;
    }

    /** Kopiert und liefert den SHA-256. Bei bekannter Länge wird der Fortschritt gemeldet. */
    private byte[] copy(InputStream in, OutputStream out, int limit, int length) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buf = new byte[32768];
        int n, total = 0, shown = -1;
        while ((n = in.read(buf)) > 0) {
            total += n;
            if (total > limit) throw new Exception("zu groß");
            digest.update(buf, 0, n);
            out.write(buf, 0, n);
            int percent = length > 0 ? (int) (100L * total / length) : -1;
            if (percent / 10 != shown / 10 && percent >= 0) {
                shown = percent;
                listener.onUpdate(state("laden", "percent", percent));
            }
        }
        return digest.digest();
    }

    private void commit(File apk) throws Exception {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params =
                new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) {
            try {
                // USER_ACTION_NOT_REQUIRED: Android verzichtet auf die Rückfrage, wo es das zulässt, sonst fragt es wie gewohnt.
                PackageInstaller.SessionParams.class.getMethod("setRequireUserAction", int.class).invoke(params, 2);
            } catch (Exception ignored) { }
        }
        int id = installer.createSession(params);
        PackageInstaller.Session session = installer.openSession(id);
        try {
            OutputStream out = session.openWrite("app", 0, apk.length());
            InputStream in = new FileInputStream(apk);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                session.fsync(out);
            } finally {
                in.close();
                out.close();
            }
            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= 31) flags |= 0x02000000; // FLAG_MUTABLE: Android trägt das Ergebnis ein
            Intent result = new Intent(context, UpdateReceiver.class);
            session.commit(PendingIntent.getBroadcast(context, id, result, flags).getIntentSender());
        } catch (Exception e) {
            session.abandon();
            throw e;
        } finally {
            session.close();
        }
    }

    private static final class Problem extends Exception {
        Problem(String text) { super(text); }
    }
}
