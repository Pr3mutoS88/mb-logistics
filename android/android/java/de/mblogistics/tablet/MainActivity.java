package de.mblogistics.tablet;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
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
import java.nio.charset.Charset;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Date;
import java.util.Locale;

/**
 * Hülle für die MB-Lager-Tablet-App.
 *
 * Die Oberfläche liegt als HTML/JS in assets/www und läuft in einer WebView.
 * Diese Klasse stellt der Oberfläche über das Objekt "MBL" bereit:
 *  - Datenbank lesen/schreiben (Datei lager.json im privaten App-Speicher, atomar geschrieben,
 *    vorheriger Stand als lager.prev.json, dazu tägliche automatische Sicherungen der letzten 14 Tage)
 *  - Text teilen (Android-Teilen-Menü: Quick Share, Messenger, Notizen …)
 *  - Datei speichern / öffnen (Datensicherung)
 *  - Kamera-Freigabe für den Barcode-Scan, Vibration
 *
 * Die App hat keine Internet-Berechtigung und lädt nur Seiten aus dem eigenen Paket.
 */
public class MainActivity extends Activity {

    private static final int REQ_SAVE = 11;
    private static final int REQ_OPEN = 12;
    private static final int REQ_CAMERA = 13;
    private static final int KEEP_DAILY_BACKUPS = 14;
    private static final String START_URL = "file:///android_asset/www/index.html";
    private static final Charset UTF8 = Charset.forName("UTF-8");

    private WebView web;
    private String pendingSaveContent;
    private PermissionRequest pendingPermission;
    private final Object dbLock = new Object();

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            WebView.setWebContentsDebuggingEnabled(true);
        }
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
    protected void onDestroy() {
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
                if (main.exists()) return readFile(main);
                // Abbruch mitten im Umbenennen: fertig geschriebene Zwischendatei verwenden
                File tmp = new File(dataDir(), "lager.json.tmp");
                return readFile(tmp);
            }
        }

        @JavascriptInterface
        public String loadPrevious() {
            synchronized (dbLock) {
                return readFile(new File(dataDir(), "lager.prev.json"));
            }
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
            File[] all = backupDir().listFiles();
            if (all != null) {
                Arrays.sort(all);
                for (int i = all.length - 1; i >= 0; i--) {
                    try {
                        JSONObject o = new JSONObject();
                        o.put("name", all[i].getName());
                        o.put("size", all[i].length());
                        arr.put(o);
                    } catch (Exception ignored) { }
                }
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String readBackup(String name) {
            if (name == null || name.contains("/") || name.contains("..")) return "";
            return readFile(new File(backupDir(), name));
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
