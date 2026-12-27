package de.mblogistics.tablet;

import android.content.Context;
import android.net.wifi.WifiManager;
import android.os.PowerManager;

import org.json.JSONObject;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.security.MessageDigest;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.SSLServerSocket;

/**
 * Dieses Gerät als Treffpunkt für die anderen Android-Geräte im WLAN, für Haushalte ohne Heimserver.
 *
 * Spricht dieselbe Schnittstelle wie der Heimserver (/api/status, /api/sync). Diese Klasse kümmert sich nur um Verbindung,
 * Verschlüsselung und Schlüsselprüfung; zusammengeführt wird in der Oberfläche (web/src/hauptgeraet.js) mit denselben Regeln
 * wie auf dem PC. Antworten gibt es nur für Geräte aus dem eigenen Netz.
 */
final class Hauptgeraet {

    /** Reicht eine geprüfte Anfrage an die Oberfläche weiter. Sie antwortet über {@link #answer}. */
    interface Handler { void onRequest(String id, String path, String body); }

    private static final int FIRST_PORT = 8443;
    private static final int PORTS = 8;
    private static final int MAX_BODY = 50 * 1024 * 1024;
    private static final int MAX_CONNECTIONS = 12;
    private static final int ANSWER_SECONDS = 25;
    private static final int MAX_FAILS = 10;
    private static final long BLOCK_MS = 15 * 60 * 1000L;

    private static Hauptgeraet running;

    private final Handler handler;
    private final String key;
    private final Zertifikat identity;
    private final SSLServerSocket server;
    private final PowerManager.WakeLock awake;
    private final WifiManager.WifiLock wifi;
    private final Semaphore slots = new Semaphore(MAX_CONNECTIONS);
    private final ExecutorService pool = Executors.newCachedThreadPool();
    private final Map<String, LinkedBlockingQueue<Object[]>> waiting = new ConcurrentHashMap<String, LinkedBlockingQueue<Object[]>>();
    /** Adresse → { Fehlversuche, Zeitpunkt des letzten } */
    private final Map<String, long[]> fails = new HashMap<String, long[]>();

    private Hauptgeraet(Handler handler, String key, Zertifikat identity, SSLServerSocket server, PowerManager.WakeLock awake, WifiManager.WifiLock wifi) {
        this.handler = handler;
        this.key = key;
        this.identity = identity;
        this.server = server;
        this.awake = awake;
        this.wifi = wifi;
    }

    /** Startet den Treffpunkt neu. Danach liefert {@link #info} Adresse und Fingerabdruck. */
    static synchronized void start(Context context, String key, int port, Handler handler) throws Exception {
        stop();
        if (normal(key).length() < 12) throw new Exception("Schlüssel fehlt");
        Zertifikat identity = Zertifikat.loadOrCreate(new File(context.getFilesDir(), "hauptgeraet.pem"));
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "mblager:abgleich");
        awake.setReferenceCounted(true);
        WifiManager wm = (WifiManager) context.getApplicationContext().getSystemService(Context.WIFI_SERVICE);
        WifiManager.WifiLock wifi = wm == null ? null : wm.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "mblager:hauptgeraet");
        Hauptgeraet h = new Hauptgeraet(handler, key, identity, open(identity, port), awake, wifi);
        if (wifi != null) wifi.acquire();
        running = h;
        h.listen();
    }

    static synchronized void stop() {
        Hauptgeraet h = running;
        running = null;
        if (h == null) return;
        try { h.server.close(); } catch (IOException ignored) { }
        h.pool.shutdown();
        if (h.wifi != null && h.wifi.isHeld()) h.wifi.release();
    }

    /** { host, port, fingerprint } oder {}, wenn nichts läuft. host fehlt ohne WLAN. */
    static synchronized JSONObject info() throws Exception {
        JSONObject o = new JSONObject();
        if (running == null) return o;
        InetAddress own = Heimserver.ownAddress();
        if (own != null) o.put("host", own.getHostAddress());
        o.put("port", running.server.getLocalPort());
        o.put("fingerprint", Heimserver.fingerprint(running.identity.certificate));
        return o;
    }

    static void answer(String id, int status, String body) {
        Hauptgeraet h;
        synchronized (Hauptgeraet.class) { h = running; }
        LinkedBlockingQueue<Object[]> q = h == null ? null : h.waiting.remove(id);
        if (q != null) q.offer(new Object[]{status, body});
    }

    /** Bevorzugt den bisherigen Port, damit verbundene Geräte ihn wiederfinden. */
    private static SSLServerSocket open(Zertifikat identity, int wanted) throws Exception {
        IOException last = null;
        for (int i = -1; i < PORTS; i++) {
            int port = i < 0 ? wanted : FIRST_PORT + i;
            if (port < 1024 || port > 65535) continue;
            SSLServerSocket s = (SSLServerSocket) identity.context().getServerSocketFactory().createServerSocket();
            try {
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(port), 32);
                return s;
            } catch (IOException e) {
                last = e;
                s.close();
            }
        }
        throw last == null ? new IOException("kein Port frei") : last;
    }

    private void listen() {
        Thread t = new Thread(new Runnable() {
            @Override
            public void run() {
                while (!server.isClosed()) {
                    try {
                        final Socket s = server.accept();
                        if (!fromHome(s.getInetAddress()) || !slots.tryAcquire()) { s.close(); continue; }
                        pool.execute(new Runnable() {
                            @Override
                            public void run() {
                                awake.acquire(60000);
                                try { serve(s); }
                                catch (Exception ignored) { } // Gegenstelle weg oder fremdes Zertifikat erwartet
                                finally {
                                    try { s.close(); } catch (IOException ignored) { }
                                    slots.release();
                                    try { awake.release(); } catch (RuntimeException ignored) { } // Zeitgrenze war schneller
                                }
                            }
                        });
                    } catch (Exception e) {
                        // Einzelne Verbindung gescheitert. Nach dem Schließen endet die Schleife von selbst.
                        try { Thread.sleep(50); } catch (InterruptedException stop) { return; }
                    }
                }
            }
        }, "hauptgeraet");
        t.setDaemon(true);
        t.start();
    }

    private static boolean fromHome(InetAddress a) {
        return a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isLoopbackAddress();
    }

    private void serve(Socket s) throws Exception {
        s.setSoTimeout(20000);
        InputStream in = new BufferedInputStream(s.getInputStream(), 32768);
        String[] first = line(in).split(" ");
        if (first.length < 3) return;
        String given = "";
        int length = 0;
        for (int i = 0; i < 60; i++) {
            String l = line(in);
            if (l.isEmpty()) break;
            int colon = l.indexOf(':');
            if (colon < 0) continue;
            String name = l.substring(0, colon).trim().toLowerCase(Locale.ROOT);
            String value = l.substring(colon + 1).trim();
            if (name.equals("x-sync-key")) given = value;
            if (name.equals("content-length")) length = Integer.parseInt(value);
        }
        OutputStream out = s.getOutputStream();
        String who = s.getInetAddress().getHostAddress();
        if (blocked(who)) { send(out, 429, error("Zu viele falsche Schlüssel. Bitte in 15 Minuten erneut versuchen.")); return; }
        if (!MessageDigest.isEqual(normal(key).getBytes("US-ASCII"), normal(given).getBytes("US-ASCII"))) {
            failed(who);
            Thread.sleep(400);
            send(out, 401, error("Falscher Sync-Schlüssel."));
            return;
        }
        synchronized (fails) { fails.remove(who); }
        if (length < 0 || length > MAX_BODY) { send(out, 413, error("Anfrage zu groß.")); return; }
        byte[] body = new byte[length];
        for (int n = 0, r; n < length; n += r) {
            r = in.read(body, n, length - n);
            if (r < 0) return;
        }
        String id = UUID.randomUUID().toString();
        LinkedBlockingQueue<Object[]> q = new LinkedBlockingQueue<Object[]>();
        waiting.put(id, q);
        handler.onRequest(id, first[1], new String(body, "UTF-8"));
        Object[] a = q.poll(ANSWER_SECONDS, TimeUnit.SECONDS);
        waiting.remove(id);
        if (a == null) send(out, 503, error("Das Hauptgerät antwortet gerade nicht. Bitte dort MB Logistics öffnen."));
        else send(out, (Integer) a[0], (String) a[1]);
    }

    private boolean blocked(String who) {
        synchronized (fails) {
            long[] f = fails.get(who);
            if (f == null) return false;
            if (System.currentTimeMillis() - f[1] > BLOCK_MS) { fails.remove(who); return false; }
            return f[0] >= MAX_FAILS;
        }
    }

    private void failed(String who) {
        synchronized (fails) {
            long[] f = fails.get(who);
            fails.put(who, new long[]{f == null ? 1 : f[0] + 1, System.currentTimeMillis()});
        }
    }

    private static String normal(String key) {
        return String.valueOf(key).toUpperCase(Locale.ROOT).replaceAll("[^A-Z0-9]", "");
    }

    private static String error(String text) throws Exception {
        return new JSONObject().put("ok", false).put("error", text).toString();
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        int c;
        while ((c = in.read()) >= 0 && c != '\n') {
            if (c != '\r') b.append((char) c);
            if (b.length() > 4096) throw new IOException("Zeile zu lang");
        }
        return b.toString();
    }

    private static void send(OutputStream out, int status, String body) throws IOException {
        byte[] data = body.getBytes("UTF-8");
        out.write(("HTTP/1.1 " + status + " X\r\nContent-Type: application/json; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\nContent-Length: "
                + data.length + "\r\n\r\n").getBytes("US-ASCII"));
        out.write(data);
        out.flush();
    }
}
