package de.mblogistics.tablet;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.math.BigInteger;
import java.security.KeyFactory;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.KeyStore;
import java.security.PrivateKey;
import java.security.SecureRandom;
import java.security.Signature;
import java.security.cert.Certificate;
import java.security.cert.CertificateFactory;
import java.security.cert.X509Certificate;
import java.security.spec.ECGenParameterSpec;
import java.security.spec.PKCS8EncodedKeySpec;

import javax.net.ssl.KeyManagerFactory;
import javax.net.ssl.SSLContext;

/**
 * Selbst ausgestelltes Zertifikat des Hauptgeräts. Die anderen Geräte prüfen seinen Fingerabdruck aus dem QR-Code und
 * vertrauen danach nur ihm. Android bringt keine Klasse zum Ausstellen mit, deshalb wird das Zertifikat hier von Hand kodiert (DER).
 */
final class Zertifikat {

    private static final byte[] ECDSA_SHA256 = {0x30, 0x0a, 0x06, 0x08, 0x2a, (byte) 0x86, 0x48, (byte) 0xce, 0x3d, 0x04, 0x03, 0x02};
    private static final byte[] COMMON_NAME = {0x06, 0x03, 0x55, 0x04, 0x03};
    /** basicConstraints: CA, damit es als eigener Vertrauensanker gilt */
    private static final byte[] EXTENSIONS = {0x30, 0x0f, 0x06, 0x03, 0x55, 0x1d, 0x13, 0x01, 0x01, (byte) 0xff, 0x04, 0x05, 0x30, 0x03, 0x01, 0x01, (byte) 0xff};

    final X509Certificate certificate;
    private final PrivateKey key;

    private Zertifikat(X509Certificate certificate, PrivateKey key) {
        this.certificate = certificate;
        this.key = key;
    }

    /** Das Zertifikat bleibt über Neustarts gleich, sonst müssten sich alle Geräte neu verbinden. */
    static Zertifikat loadOrCreate(File file) throws Exception {
        if (file.exists()) {
            try {
                DataInputStream in = new DataInputStream(new FileInputStream(file));
                try {
                    byte[] cert = new byte[in.readInt()];
                    in.readFully(cert);
                    byte[] key = new byte[in.readInt()];
                    in.readFully(key);
                    return new Zertifikat(parse(cert), KeyFactory.getInstance("EC").generatePrivate(new PKCS8EncodedKeySpec(key)));
                } finally {
                    in.close();
                }
            } catch (Exception unreadable) {
                // neu ausstellen, die Geräte melden dann ein geändertes Zertifikat
            }
        }
        KeyPairGenerator generator = KeyPairGenerator.getInstance("EC");
        generator.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair pair = generator.generateKeyPair();
        byte[] der = issue(pair);
        File tmp = new File(file.getPath() + ".tmp");
        FileOutputStream raw = new FileOutputStream(tmp);
        DataOutputStream out = new DataOutputStream(raw);
        try {
            out.writeInt(der.length);
            out.write(der);
            byte[] key = pair.getPrivate().getEncoded();
            out.writeInt(key.length);
            out.write(key);
            out.flush();
            raw.getFD().sync();
        } finally {
            out.close();
        }
        if (!tmp.renameTo(file)) throw new Exception("Zertifikat konnte nicht gespeichert werden");
        return new Zertifikat(parse(der), pair.getPrivate());
    }

    SSLContext context() throws Exception {
        KeyStore store = KeyStore.getInstance(KeyStore.getDefaultType());
        store.load(null, null);
        store.setKeyEntry("hauptgeraet", key, new char[0], new Certificate[]{certificate});
        KeyManagerFactory keys = KeyManagerFactory.getInstance(KeyManagerFactory.getDefaultAlgorithm());
        keys.init(store, new char[0]);
        SSLContext context = SSLContext.getInstance("TLS");
        context.init(keys.getKeyManagers(), null, null);
        return context;
    }

    private static X509Certificate parse(byte[] der) throws Exception {
        return (X509Certificate) CertificateFactory.getInstance("X.509").generateCertificate(new ByteArrayInputStream(der));
    }

    private static byte[] issue(KeyPair pair) throws Exception {
        byte[] name = der(0x30, der(0x31, der(0x30, COMMON_NAME, der(0x0c, "MB Lager Hauptgeraet".getBytes("US-ASCII")))));
        // Weiter Zeitraum: Auch ein Gerät mit falsch gestellter Uhr soll sich verbinden können.
        byte[] valid = der(0x30, der(0x17, "200101000000Z".getBytes("US-ASCII")), der(0x17, "491231235959Z".getBytes("US-ASCII")));
        byte[] body = der(0x30,
                der(0xa0, der(0x02, new byte[]{2})),
                der(0x02, new BigInteger(120, new SecureRandom()).setBit(119).toByteArray()),
                ECDSA_SHA256, name, valid, name,
                pair.getPublic().getEncoded(),
                der(0xa3, der(0x30, EXTENSIONS)));
        Signature s = Signature.getInstance("SHA256withECDSA");
        s.initSign(pair.getPrivate());
        s.update(body);
        return der(0x30, body, ECDSA_SHA256, der(0x03, new byte[]{0}, s.sign()));
    }

    private static byte[] der(int tag, byte[]... parts) {
        ByteArrayOutputStream content = new ByteArrayOutputStream();
        for (byte[] p : parts) content.write(p, 0, p.length);
        int n = content.size();
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        out.write(tag);
        if (n < 128) out.write(n);
        else if (n < 256) { out.write(0x81); out.write(n); }
        else { out.write(0x82); out.write(n >> 8); out.write(n); }
        out.write(content.toByteArray(), 0, n);
        return out.toByteArray();
    }
}
