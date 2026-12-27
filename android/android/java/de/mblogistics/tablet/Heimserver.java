package de.mblogistics.tablet;

import android.util.Base64;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.MulticastSocket;
import java.net.NetworkInterface;
import java.net.Socket;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.UnknownHostException;
import java.security.KeyStore;
import java.security.MessageDigest;
import java.security.cert.CertificateException;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

import javax.net.ssl.HostnameVerifier;
import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLException;
import javax.net.ssl.SSLSession;
import javax.net.ssl.SSLSocket;
import javax.net.ssl.TrustManager;
import javax.net.ssl.TrustManagerFactory;
import javax.net.ssl.X509TrustManager;

/**
 * Verbindung zum eigenen Heimserver im WLAN.
 *
 * Der Heimserver hat eine eigene Zertifizierungsstelle, die nur für diesen einen PC ausstellt. Beim Verbinden vergleicht der
 * Nutzer deren Fingerabdruck mit der Anzeige am PC. Danach gilt ausschließlich sie: Ein öffentlich ausgestelltes Zertifikat
 * oder ein fremder Server im WLAN wird abgelehnt. Alle Methoden blockieren und gehören in einen eigenen Thread.
 */
final class Heimserver {

    /** Ohne Verschlüsselung, liefert nur das öffentliche Zertifikat */
    private static final int SETUP_PORT = 8080;
    private static final int MAX_CERT = 64 * 1024;
    private static final int MAX_ANSWER = 50 * 1024 * 1024;

    private Heimserver() { }

    /** Zertifikat der Zertifizierungsstelle laden: { ca, fingerprint } oder { problem } */
    static JSONObject certificate(String host) throws Exception {
        JSONObject o = new JSONObject();
        try {
            byte[] body = plainGet(resolve(host), SETUP_PORT, "/mb-logistics-zertifikat.crt");
            X509Certificate ca = parse(new String(body, "US-ASCII"));
            o.put("ca", new String(body, "US-ASCII"));
            o.put("fingerprint", fingerprint(ca));
        } catch (UnknownHostException e) {
            o.put("problem", "name");
        } catch (Exception e) {
            o.put("problem", "netz");
        }
        return o;
    }

    static String fingerprint(X509Certificate c) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(c.getEncoded())) {
            if (hex.length() > 0) hex.append(' ');
            hex.append(String.format(Locale.ROOT, "%02X", b));
        }
        return hex.toString();
    }

    /**
     * Zertifikat, mit dem sich ein Hauptgerät meldet: { ca, fingerprint } oder { problem }. Gesendet wird dabei nichts.
     * Vertraut wird ihm erst, wenn der Fingerabdruck zu dem aus dem QR-Code passt.
     */
    static JSONObject presented(String host, int port) throws Exception {
        JSONObject o = new JSONObject();
        final X509Certificate[] seen = new X509Certificate[1];
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, new TrustManager[]{new X509TrustManager() {
            @Override
            public void checkClientTrusted(X509Certificate[] chain, String type) throws CertificateException { throw new CertificateException(); }
            @Override
            public void checkServerTrusted(X509Certificate[] chain, String type) { seen[0] = chain[0]; }
            @Override
            public X509Certificate[] getAcceptedIssuers() { return new X509Certificate[0]; }
        }}, null);
        try {
            handshake(context, resolve(host), port, 6000);
            // Ein Heimserver am PC stellt sein Zertifikat nicht selbst aus und wird über certificate() verbunden
            if (!seen[0].getSubjectX500Principal().equals(seen[0].getIssuerX500Principal())) return o.put("problem", "netz");
            StringBuilder pem = new StringBuilder("-----BEGIN CERTIFICATE-----\n");
            pem.append(Base64.encodeToString(seen[0].getEncoded(), Base64.DEFAULT).trim()).append("\n-----END CERTIFICATE-----\n");
            o.put("ca", pem.toString());
            o.put("fingerprint", fingerprint(seen[0]));
        } catch (Exception e) {
            o.put("problem", "netz");
        }
        return o;
    }

    private static void handshake(SSLContext context, InetAddress address, int port, int timeout) throws IOException {
        Socket plain = new Socket();
        try {
            plain.connect(new InetSocketAddress(address, port), timeout);
            plain.setSoTimeout(6000);
            ((SSLSocket) context.getSocketFactory().createSocket(plain, address.getHostAddress(), port, true)).startHandshake();
        } finally {
            plain.close();
        }
    }

    /** Hat der Router dem Hauptgerät eine neue Adresse gegeben, wird es am Zertifikat wiedererkannt: { host } oder { problem } */
    static JSONObject search(JSONObject request) throws Exception {
        InetAddress own = ownAddress();
        return own == null ? new JSONObject().put("problem", "netz") : search(own, request);
    }

    static JSONObject search(final InetAddress own, JSONObject request) throws Exception {
        final int port = request.getInt("port");
        final SSLContext context = trustOnly(parse(request.getString("ca")));
        final String[] found = new String[1];
        ExecutorService pool = Executors.newFixedThreadPool(48);
        for (int i = 1; i < 255; i++) {
            final byte[] ip = own.getAddress();
            if (ip[3] == (byte) i) continue;
            ip[3] = (byte) i;
            pool.execute(new Runnable() {
                @Override
                public void run() {
                    if (found[0] != null) return;
                    try {
                        InetAddress a = InetAddress.getByAddress(ip);
                        handshake(context, a, port, 700);
                        found[0] = a.getHostAddress();
                    } catch (Exception ignored) { } // dort ist nichts oder ein fremdes Gerät
                }
            });
        }
        pool.shutdown();
        pool.awaitTermination(20, TimeUnit.SECONDS);
        return found[0] == null ? new JSONObject().put("problem", "netz") : new JSONObject().put("host", found[0]);
    }

    /** IPv4-Adresse dieses Geräts im Heimnetz, WLAN zuerst; Mobilfunk und VPN zählen nicht. */
    static InetAddress ownAddress() throws IOException {
        InetAddress other = null;
        for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
            if (!n.isUp() || n.isLoopback() || n.isPointToPoint() || n.getName().startsWith("rmnet")) continue;
            for (InetAddress a : Collections.list(n.getInetAddresses())) {
                if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                if (n.getName().startsWith("wlan")) return a;
                if (other == null) other = a;
            }
        }
        return other;
    }

    /** Anfrage { host, port, ca, key, path, body } senden: { status, body } oder { problem } */
    static JSONObject call(JSONObject request) throws Exception {
        JSONObject o = new JSONObject();
        HttpsURLConnection c = null;
        try {
            InetAddress address = resolve(request.getString("host"));
            c = (HttpsURLConnection) new URL("https", address.getHostAddress(), request.getInt("port"), request.getString("path")).openConnection();
            c.setSSLSocketFactory(trustOnly(parse(request.getString("ca"))).getSocketFactory());
            // Der Name braucht keine Prüfung: Diese Zertifizierungsstelle stellt nur für den Heimserver aus.
            // So klappt es auch, wenn der Router dem PC eine neue IP-Adresse gegeben hat.
            c.setHostnameVerifier(new HostnameVerifier() {
                @Override
                public boolean verify(String hostname, SSLSession session) { return true; }
            });
            c.setConnectTimeout(8000);
            c.setReadTimeout(30000);
            c.setUseCaches(false);
            c.setInstanceFollowRedirects(false);
            c.setRequestProperty("X-Sync-Key", request.getString("key"));
            String body = request.optString("body");
            if (!body.isEmpty()) {
                byte[] data = body.getBytes("UTF-8");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(data.length);
                c.setRequestProperty("Content-Type", "application/json");
                OutputStream out = c.getOutputStream();
                out.write(data);
                out.close();
            }
            int status = c.getResponseCode();
            InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream();
            o.put("status", status);
            o.put("body", in == null ? "" : new String(readAll(in, MAX_ANSWER), "UTF-8"));
        } catch (UnknownHostException e) {
            o.put("problem", "name");
        } catch (SSLException e) {
            o.put("problem", "zertifikat");
        } catch (Exception e) {
            o.put("problem", "netz");
        } finally {
            if (c != null) c.disconnect();
        }
        return o;
    }

    private static X509Certificate parse(String pem) throws Exception {
        return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(pem.getBytes("US-ASCII")));
    }

    private static SSLContext trustOnly(X509Certificate ca) throws Exception {
        KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
        store.load(null, null);
        store.setCertificateEntry("heimserver", ca);
        TrustManagerFactory trust = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm());
        trust.init(store);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(null, trust.getTrustManagers(), null);
        return context;
    }

    /** Einfache Anfrage über einen Socket: Unverschlüsselte Verbindungen sind für den Rest der App gesperrt und sollen es bleiben. */
    private static byte[] plainGet(InetAddress address, int port, String path) throws Exception {
        Socket socket = new Socket();
        try {
            socket.connect(new InetSocketAddress(address, port), 8000);
            socket.setSoTimeout(8000);
            socket.getOutputStream().write(("GET " + path + " HTTP/1.0\r\nHost: " + address.getHostAddress() + "\r\n\r\n").getBytes("US-ASCII"));
            byte[] all = readAll(socket.getInputStream(), MAX_CERT);
            String text = new String(all, "ISO-8859-1");
            int end = text.indexOf("\r\n\r\n");
            if (end < 0 || !text.matches("(?s)HTTP/1\\.[01] 200 .*")) throw new IOException("unerwartete Antwort");
            byte[] body = new byte[all.length - end - 4];
            System.arraycopy(all, end + 4, body, 0, body.length);
            return body;
        } finally {
            socket.close();
        }
    }

    private static byte[] readAll(InputStream in, int limit) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[32768];
        int n;
        while ((n = in.read(buf)) > 0) {
            if (out.size() + n > limit) throw new IOException("zu groß");
            out.write(buf, 0, n);
        }
        return out.toByteArray();
    }

    // ---------------------------------------------------------------- Namen im Heimnetz

    /** IPv4-Adresse des PCs. Der Heimserver bedient nur IPv4. */
    static InetAddress resolve(String host) throws IOException {
        try {
            for (InetAddress a : InetAddress.getAllByName(host)) if (a instanceof Inet4Address) return a;
        } catch (UnknownHostException ignored) { }
        // Namen auf .local lösen erst neuere Android-Versionen selbst auf, sonst direkt im WLAN nachfragen (mDNS).
        InetAddress found = host.toLowerCase(Locale.ROOT).endsWith(".local") ? askLocalNetwork(host, 5353) : null;
        if (found == null) throw new UnknownHostException(host);
        return found;
    }

    static InetAddress askLocalNetwork(String host, int port) throws IOException {
        ByteArrayOutputStream q = new ByteArrayOutputStream();
        q.write(new byte[]{0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0}, 0, 12); // eine Frage
        for (String label : host.split("\\.")) {
            byte[] b = label.getBytes("UTF-8");
            if (b.length == 0 || b.length > 63) return null;
            q.write(b.length);
            q.write(b, 0, b.length);
        }
        q.write(new byte[]{0, 0, 1, 0, 1}, 0, 5); // Ende des Namens, Typ A, Klasse IN
        byte[] question = q.toByteArray();
        InetAddress group = InetAddress.getByName("224.0.0.251");
        // Ein gewöhnlicher Absenderport: Die Antwort kommt dann direkt an dieses Gerät statt an die ganze Gruppe.
        MulticastSocket socket = new MulticastSocket(0);
        try {
            for (int attempt = 0; attempt < 3; attempt++) {
                for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                    try {
                        if (!n.isUp() || !n.supportsMulticast()) continue;
                        socket.setNetworkInterface(n);
                        socket.send(new DatagramPacket(question, question.length, group, port));
                    } catch (IOException ignored) { }
                }
                long end = System.currentTimeMillis() + 1000;
                while (System.currentTimeMillis() < end) {
                    socket.setSoTimeout((int) Math.max(1, end - System.currentTimeMillis()));
                    DatagramPacket p = new DatagramPacket(new byte[9000], 9000);
                    try {
                        socket.receive(p);
                    } catch (SocketTimeoutException e) {
                        break;
                    }
                    InetAddress a = answerFor(host, p.getData(), p.getLength());
                    if (a != null) return a;
                }
            }
            return null;
        } finally {
            socket.close();
        }
    }

    private static InetAddress answerFor(String host, byte[] data, int length) {
        try {
            DataInputStream in = new DataInputStream(new ByteArrayInputStream(data, 0, length));
            in.skipBytes(4);
            int questions = in.readUnsignedShort();
            int answers = in.readUnsignedShort() + in.readUnsignedShort() + in.readUnsignedShort();
            int[] pos = {12};
            for (int i = 0; i < questions; i++) { name(data, pos); pos[0] += 4; }
            for (int i = 0; i < answers; i++) {
                String owner = name(data, pos);
                int type = short16(data, pos[0]);
                int size = short16(data, pos[0] + 8);
                pos[0] += 10;
                if (type == 1 && size == 4 && owner.equalsIgnoreCase(host)) {
                    return InetAddress.getByAddress(new byte[]{data[pos[0]], data[pos[0] + 1], data[pos[0] + 2], data[pos[0] + 3]});
                }
                pos[0] += size;
            }
        } catch (Exception ignored) { } // unvollständige oder fremde Antwort
        return null;
    }

    private static int short16(byte[] d, int i) { return (d[i] & 0xff) << 8 | (d[i + 1] & 0xff); }

    /** Name ab pos lesen, auch mit Verweisen auf frühere Stellen; pos steht danach dahinter. */
    private static String name(byte[] d, int[] pos) throws Exception {
        StringBuilder s = new StringBuilder();
        int i = pos[0];
        boolean jumped = false;
        for (int steps = 0; steps < 128; steps++) {
            int len = d[i] & 0xff;
            if (len == 0) {
                if (!jumped) pos[0] = i + 1;
                return s.toString();
            }
            if ((len & 0xc0) == 0xc0) {
                if (!jumped) pos[0] = i + 2;
                jumped = true;
                i = short16(d, i) & 0x3fff;
                continue;
            }
            if (s.length() > 0) s.append('.');
            s.append(new String(d, i + 1, len, "UTF-8"));
            i += len + 1;
        }
        throw new IOException("Name zu lang");
    }
}
