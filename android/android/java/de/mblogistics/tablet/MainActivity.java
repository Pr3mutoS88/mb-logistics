package de.mblogistics.tablet;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Vibrator;
import android.provider.OpenableColumns;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;

/**
 * Hülle für die Android-App MB Logistics.
 *
 * Die Oberfläche liegt als HTML/JS in assets/www und läuft in einer WebView.
 * Diese Klasse stellt der Oberfläche über das Objekt "MBL" bereit:
 *  - Datenbank lesen/schreiben (Datei lager.json im privaten App-Speicher, atomar geschrieben,
 *    vorheriger Stand als lager.prev.json, dazu tägliche automatische Sicherungen der letzten 14 Tage)
 *  - Text teilen (Android-Teilen-Menü: Quick Share, Messenger, Notizen …)
 *  - Datei speichern / öffnen (Datensicherung)
 *  - Kamera-Freigabe für den Barcode-Scan, Vibration
 *  - Update suchen und installieren (Updater.java)
 *  - Abgleich mit dem eigenen Heimserver im WLAN (Heimserver.java) oder zwischen Android-Geräten (Hauptgeraet.java)
 *
 * Die Oberfläche lädt nur Seiten aus dem eigenen Paket. Ins Internet geht allein der Updater, und er liest nur.
 */
public class MainActivity extends Activity {

    private static final int REQ_SAVE = 11;
    private static final int REQ_OPEN = 12;
    private static final int REQ_CAMERA = 13;
    private static final int REQ_NOTIFICATIONS = 14;
    private static final String NOTIFICATIONS = "android.permission.POST_NOTIFICATIONS";
    private static final int KEEP_DAILY_BACKUPS = 14;
    private static final int KEEP_COPIES = 5;
    /** Kein gültiges JSON: Die Oberfläche erkennt daran einen beschädigten Stand statt eines Erststarts. */
    private static final String UNREADABLE = "!nicht lesbar";
    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private WebView web;
    private String pendingSaveContent;
    private PermissionRequest pendingPermission;
    private static final Comparator<File> NEWEST_FIRST = new Comparator<File>() {
        @Override
        public int compare(File a, File b) { return Long.compare(b.lastModified(), a.lastModified()); }
    };
    private static WeakReference<MainActivity> current = new WeakReference<MainActivity>(null);
    private Updater updater;
    // für alle Instanzen gemeinsam: Es gibt nur eine Datenbankdatei
    private static final Object dbLock = new Object();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
        current = new WeakReference<MainActivity>(this);
        updater = new Updater(this, new Updater.Listener() {
            @Override
            public void onUpdate(JSONObject state) { reportUpdate(state); }
        });
        web = new WebView(this);
        web.setBackgroundColor(0xFF0F2A1F);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);           // assets bleiben trotzdem lesbar
        s.setAllowContentAccess(false);
        s.setAllowFileAccessFromFileURLs(false);
        s.setAllowUniversalAccessFromFileURLs(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setCacheMode(WebSettings.LOAD_NO_CACHE);
        s.setBlockNetworkLoads(true);          // die Oberfläche selbst bleibt offline

        web.addJavascriptInterface(new Bridge(), "MBL");
        web.setWebViewClient(new WebViewClient() {
            @Override
            @SuppressWarnings("deprecation")
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                // Nur eigene Seiten zulassen – nichts aus dem Netz.
                return url == null || !url.startsWith("file:///android_asset/www/");
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                boolean wantsCamera = Arrays.asList(request.getResources())
                        .contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
                if (!wantsCamera) { request.deny(); return; }
                if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
                } else {
                    if (pendingPermission != null) pendingPermission.deny();
                    pendingPermission = request;
                    requestPermissions(new String[]{Manifest.permission.CAMERA}, REQ_CAMERA);
                }
            }
        });
        setContentView(web);
        web.loadUrl(START_URL);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        if (requestCode != REQ_CAMERA || pendingPermission == null) return;
        if (grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            pendingPermission.grant(new String[]{PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        } else {
            pendingPermission.deny();
            callJs("mblCameraDenied", "");
        }
        pendingPermission = null;
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        // Zuerst darf die Oberfläche reagieren (Dialog schließen, zurück zur Übersicht).
        web.evaluateJavascript("(window.mblBack && window.mblBack()) ? 'handled' : 'exit'",
                new ValueCallback<String>() {
                    @Override
                    public void onReceiveValue(String value) {
                        if (value == null || !value.contains("handled")) moveTaskToBack(true);
                    }
                });
    }

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null) web.evaluateJavascript("window.mblFlush && window.mblFlush()", null);
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.evaluateJavascript("window.mblResume && window.mblResume()", null);
    }

    @Override
    protected void onDestroy() {
        if (current.get() == this) {
            Hauptgeraet.stop();
            try { HauptgeraetDienst.set(this, false); } catch (Exception ignored) { }
        }
        if (web != null) { web.destroy(); web = null; }
        super.onDestroy();
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        Uri uri = (resultCode == RESULT_OK && data != null) ? data.getData() : null;
        if (requestCode == REQ_SAVE) {
            String content = pendingSaveContent;
            pendingSaveContent = null;
            if (uri == null || content == null) { callJs("mblFileSaved", ""); return; }
            OutputStream out = null;
            try {
                try { out = getContentResolver().openOutputStream(uri, "wt"); }
                catch (Exception e) { out = getContentResolver().openOutputStream(uri, "w"); }
                out.write(content.getBytes(UTF8));
                out.flush();
                callJs("mblFileSaved", displayName(uri));
            } catch (Exception e) {
                callJs("mblFileError", "Speichern fehlgeschlagen: " + e.getMessage());
            } finally {
                try { if (out != null) out.close(); } catch (Exception ignored) { }
            }
        } else if (requestCode == REQ_OPEN) {
            if (uri == null) { callJs("mblFileOpened", ""); return; }
            InputStream in = null;
            try {
                in = getContentResolver().openInputStream(uri);
                String text = new String(readAll(in, 64 * 1024 * 1024), UTF8);
                callJs("mblFileOpened", text);
            } catch (Exception e) {
                callJs("mblFileError", "Öffnen fehlgeschlagen: " + e.getMessage());
            } finally {
                try { if (in != null) in.close(); } catch (Exception ignored) { }
            }
        }
    }

    // ---------------------------------------------------------------- Hilfen

    static void reportUpdate(JSONObject state) {
        MainActivity a = current.get();
        if (a != null) a.callJs("mblUpdate", state.toString());
    }

    private void callJs(final String fn, final String arg) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (web == null) return;
                web.evaluateJavascript("window." + fn + " && window." + fn + "(" + JSONObject.quote(arg) + ")", null);
            }
        });
    }

    private String displayName(Uri uri) {
        Cursor c = null;
        try {
            c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (c != null && c.moveToFirst()) return c.getString(0);
        } catch (Exception ignored) {
        } finally {
            if (c != null) c.close();
        }
        return "Datei";
    }

    private static byte[] readAll(InputStream in, int limit) throws Exception {
        ByteArrayOutputStream bo = new ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        int n, total = 0;
        while ((n = in.read(buf)) > 0) {
            total += n;
            if (total > limit) throw new Exception("Datei zu groß");
            bo.write(buf, 0, n);
        }
        return bo.toByteArray();
    }

    private static String readFile(File f) {
        if (!f.exists()) return "";
        FileInputStream in = null;
        try {
            in = new FileInputStream(f);
            return new String(readAll(in, 256 * 1024 * 1024), UTF8);
        } catch (Exception e) {
            return "";
        } finally {
            try { if (in != null) in.close(); } catch (Exception ignored) { }
        }
    }

    private static void writeFileSynced(File f, String content) throws Exception {
        FileOutputStream out = new FileOutputStream(f);
        try {
            out.write(content.getBytes(UTF8));
            out.flush();
            out.getFD().sync();
        } finally {
            out.close();
        }
    }

    private File dataDir() { return getFilesDir(); }
    private File backupDir() {
        File d = new File(getFilesDir(), "sicherungen");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** Kopien, die nicht mit den Tagessicherungen verfallen: Stand vor einem Update, beschädigte Dateien. */
    private File copiesDir() {
        File d = new File(getFilesDir(), "aufbewahrt");
        if (!d.exists()) d.mkdirs();
        return d;
    }

    /** Kopiert lager.json unverändert, Byte für Byte. Gibt es keine Datei, ist nichts zu tun. */
    private void keepCopy(String label) throws Exception {
        synchronized (dbLock) {
            File main = new File(dataDir(), "lager.json");
            if (!main.exists()) return;
            String stamp = new SimpleDateFormat("yyyy-MM-dd-HHmmss", Locale.GERMANY).format(new Date());
            File copy = new File(copiesDir(), label + "-" + stamp + ".json");
            InputStream in = new FileInputStream(main);
            FileOutputStream out = new FileOutputStream(copy);
            try {
                byte[] buf = new byte[65536];
                int n;
                while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                out.getFD().sync();
            } finally {
                in.close();
                out.close();
            }
            if (copy.length() != main.length()) throw new Exception("Kopie unvollständig");
            String group = label.startsWith("vor-update-") ? "vor-update-" : label;
            List<File> same = new ArrayList<File>();
            for (File f : copiesDir().listFiles()) if (f.getName().startsWith(group)) same.add(f);
            Collections.sort(same, NEWEST_FIRST);
            for (int i = KEEP_COPIES; i < same.size(); i++) same.get(i).delete();
        }
    }

    private interface Task { JSONObject run() throws Exception; }

    /** Führt eine Anfrage an den Heimserver im Hintergrund aus und meldet das Ergebnis mit der Kennung der Anfrage. */
    private void heimserver(final String id, final Task task) {
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSONObject o = null;
                try {
                    try { o = task.run(); }
                    catch (Exception e) { o = new JSONObject().put("problem", "netz"); }
                    o.put("id", id);
                } catch (Exception ignored) { }
                if (o != null) callJs("mblHeimserver", o.toString());
            }
        }, "heimserver").start();
    }

    // ---------------------------------------------------------------- Brücke für die Oberfläche

    private class Bridge {

        @JavascriptInterface
        public String appVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "?";
            }
        }

        @JavascriptInterface
        public String loadDb() {
            synchronized (dbLock) {
                File main = new File(dataDir(), "lager.json");
                // Abbruch mitten im Umbenennen: fertig geschriebene Zwischendatei verwenden
                File file = main.exists() ? main : new File(dataDir(), "lager.json.tmp");
                if (!file.exists()) return "";
                String text = readFile(file);
                return text.trim().isEmpty() ? UNREADABLE : text;
            }
        }

        @JavascriptInterface
        public String loadPrevious() {
            synchronized (dbLock) {
                return readFile(new File(dataDir(), "lager.prev.json"));
            }
        }

        /** Legt den gespeicherten Stand als Kopie beiseite, bevor er ersetzt wird. "" bei Erfolg. */
        @JavascriptInterface
        public String preserveDb() {
            try {
                keepCopy("beschaedigt");
                return "";
            } catch (Exception e) {
                return "Kopie fehlgeschlagen: " + e.getMessage();
            }
        }

        /** Sicherung vor einem Ersetzen, erscheint unter Datensicherung. "" bei Erfolg. */
        @JavascriptInterface
        public String backupBefore(String reason) {
            try {
                keepCopy("vor-" + String.valueOf(reason).replaceAll("[^a-z]", ""));
                return "";
            } catch (Exception e) {
                return "Die Sicherung ist fehlgeschlagen: " + e.getMessage();
            }
        }

        @JavascriptInterface
        public void heimserverCert(String id, final String host) {
            heimserver(id, new Task() {
                @Override
                public JSONObject run() throws Exception { return Heimserver.certificate(host); }
            });
        }

        @JavascriptInterface
        public void heimserverCall(String id, final String request) {
            heimserver(id, new Task() {
                @Override
                public JSONObject run() throws Exception { return Heimserver.call(new JSONObject(request)); }
            });
        }

        @JavascriptInterface
        public void heimserverPresented(String id, final String host, final int port) {
            heimserver(id, new Task() {
                @Override
                public JSONObject run() throws Exception { return Heimserver.presented(host, port); }
            });
        }

        @JavascriptInterface
        public void heimserverSearch(String id, final String request) {
            heimserver(id, new Task() {
                @Override
                public JSONObject run() throws Exception { return Heimserver.search(new JSONObject(request)); }
            });
        }

        // Dieses Gerät als Hauptgerät. Anfragen kommen als mblHauptgeraet({ id, path, body }) in der Oberfläche an.

        /** "" bei Erfolg, sonst Fehlermeldung */
        @JavascriptInterface
        public String mainStart(String key, int port, boolean background) {
            try {
                Hauptgeraet.start(MainActivity.this, key, port, new Hauptgeraet.Handler() {
                    @Override
                    public void onRequest(String id, String path, String body) {
                        try {
                            callJs("mblHauptgeraet", new JSONObject().put("id", id).put("path", path).put("body", body).toString());
                        } catch (Exception ignored) { }
                    }
                });
            } catch (Exception e) {
                return "Das Hauptgerät konnte nicht starten: " + e.getMessage();
            }
            return mainBackground(background);
        }

        @JavascriptInterface
        public String mainBackground(boolean on) {
            try {
                HauptgeraetDienst.set(MainActivity.this, on);
                // Ohne Erlaubnis läuft der Dienst trotzdem, nur ohne sichtbare Benachrichtigung
                if (on && Build.VERSION.SDK_INT >= 33 && checkSelfPermission(NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                    requestPermissions(new String[]{NOTIFICATIONS}, REQ_NOTIFICATIONS);
                }
                return "";
            } catch (Exception e) {
                return "Im Hintergrund erreichbar bleiben ist auf diesem Gerät nicht möglich.";
            }
        }

        @JavascriptInterface
        public void mainStop() {
            Hauptgeraet.stop();
            mainBackground(false);
        }

        @JavascriptInterface
        public String mainInfo() {
            try { return Hauptgeraet.info().toString(); } catch (Exception e) { return "{}"; }
        }

        @JavascriptInterface
        public void mainAnswer(String id, int status, String body) { Hauptgeraet.answer(id, status, body); }

        /** Gemeinsamer Stand aller Geräte, getrennt vom eigenen Lager in lager.json. "" bei Erfolg. */
        @JavascriptInterface
        public String mainSave(String json) {
            synchronized (dbLock) {
                try {
                    File tmp = new File(dataDir(), "hauptgeraet.json.tmp");
                    writeFileSynced(tmp, json);
                    if (!tmp.renameTo(new File(dataDir(), "hauptgeraet.json"))) throw new Exception("Umbenennen fehlgeschlagen");
                    return "";
                } catch (Exception e) {
                    return "Speichern fehlgeschlagen: " + e.getMessage();
                }
            }
        }

        @JavascriptInterface
        public String mainLoad() {
            synchronized (dbLock) { return readFile(new File(dataDir(), "hauptgeraet.json")); }
        }

        /** Schreibt den kompletten Stand atomar. Rückgabe "" bei Erfolg, sonst Fehlermeldung. */
        @JavascriptInterface
        public String saveDb(String json) {
            synchronized (dbLock) {
                try {
                    File dir = dataDir();
                    File main = new File(dir, "lager.json");
                    File tmp = new File(dir, "lager.json.tmp");
                    File prev = new File(dir, "lager.prev.json");
                    writeFileSynced(tmp, json);
                    if (main.exists()) {
                        if (prev.exists()) prev.delete();
                        if (!main.renameTo(prev)) main.delete();
                    }
                    if (!tmp.renameTo(main)) throw new Exception("Umbenennen fehlgeschlagen");
                    dailyBackup(json);
                    return "";
                } catch (Exception e) {
                    return "Speichern fehlgeschlagen: " + e.getMessage();
                }
            }
        }

        private void dailyBackup(String json) {
            try {
                String day = new SimpleDateFormat("yyyy-MM-dd", Locale.GERMANY).format(new Date());
                File f = new File(backupDir(), "lager-" + day + ".json");
                if (!f.exists()) writeFileSynced(f, json);
                File[] all = backupDir().listFiles();
                if (all != null && all.length > KEEP_DAILY_BACKUPS) {
                    Arrays.sort(all); // Namen sind nach Datum sortierbar
                    for (int i = 0; i < all.length - KEEP_DAILY_BACKUPS; i++) all[i].delete();
                }
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public String listBackups() {
            JSONArray arr = new JSONArray();
            List<File> all = new ArrayList<File>();
            File[] daily = backupDir().listFiles();
            if (daily != null) all.addAll(Arrays.asList(daily));
            File[] copies = copiesDir().listFiles();
            if (copies != null) for (File f : copies) if (f.getName().startsWith("vor-")) all.add(f);
            Collections.sort(all, NEWEST_FIRST);
            for (File f : all) {
                try {
                    JSONObject o = new JSONObject();
                    o.put("name", f.getName());
                    o.put("size", f.length());
                    arr.put(o);
                } catch (Exception ignored) { }
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String readBackup(String name) {
            if (name == null || name.contains("/") || name.contains("..")) return "";
            return readFile(new File(name.startsWith("vor-") ? copiesDir() : backupDir(), name));
        }

        @JavascriptInterface
        public void shareText(final String subject, final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_SUBJECT, subject);
                    send.putExtra(Intent.EXTRA_TITLE, subject);
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    try {
                        startActivity(Intent.createChooser(send, subject));
                    } catch (Exception e) {
                        callJs("mblFileError", "Teilen nicht möglich: " + e.getMessage());
                    }
                }
            });
        }

        @JavascriptInterface
        public void saveFile(final String fileName, final String mime, final String content) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pendingSaveContent = content;
                    Intent i = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType(mime);
                    i.putExtra(Intent.EXTRA_TITLE, fileName);
                    try {
                        startActivityForResult(i, REQ_SAVE);
                    } catch (Exception e) {
                        pendingSaveContent = null;
                        callJs("mblFileError", "Kein Dateimanager gefunden: " + e.getMessage());
                    }
                }
            });
        }

        @JavascriptInterface
        public void openFile() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    i.addCategory(Intent.CATEGORY_OPENABLE);
                    i.setType("*/*");
                    i.putExtra(Intent.EXTRA_MIME_TYPES, new String[]{"application/json", "text/plain", "application/octet-stream"});
                    try {
                        startActivityForResult(i, REQ_OPEN);
                    } catch (Exception e) {
                        callJs("mblFileError", "Kein Dateimanager gefunden: " + e.getMessage());
                    }
                }
            });
        }

        @JavascriptInterface
        public int appVersionCode() { return updater.ownVersionCode(); }

        @JavascriptInterface
        public void checkUpdate() { updater.check(); }

        /** Sichert die Datenbank und startet dann das Update. Ohne Sicherung kein Update. */
        @JavascriptInterface
        public void installUpdate(int versionCode, String versionName, String sha256) {
            if (!updater.mayInstall()) {
                reportUpdate(Updater.state("erlaubnis", null, null));
                try {
                    startActivity(updater.permissionSettings());
                } catch (Exception e) {
                    reportUpdate(Updater.state("fehler", "text", "Bitte in den Android-Einstellungen erlauben, dass MB Logistics Apps installieren darf."));
                }
                return;
            }
            try {
                keepCopy("vor-update-" + String.valueOf(versionName).replaceAll("[^0-9.]", ""));
            } catch (Exception e) {
                reportUpdate(Updater.state("fehler", "text", "Die Sicherung vor dem Update ist fehlgeschlagen, deshalb wurde nichts installiert: " + e.getMessage()));
                return;
            }
            updater.install(versionCode, sha256);
        }

        @JavascriptInterface
        public void vibrate(int ms) {
            try {
                Vibrator v = (Vibrator) getSystemService(VIBRATOR_SERVICE);
                if (v != null) v.vibrate(Math.max(10, Math.min(ms, 500)));
            } catch (Exception ignored) { }
        }

        @JavascriptInterface
        public void keepScreenOn(final boolean on) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                }
            });
        }
    }
}
