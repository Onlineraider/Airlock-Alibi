package app.airlockalibi;

import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.NetworkInterface;
import java.net.ServerSocket;
import java.net.Socket;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * A very small web server: the game's files over HTTP and its lobbies over WebSocket.
 * It only moves bytes; the rules run in JavaScript (client/lanhost.ts).
 * Plain Java without Android classes, so it can be tested on a desktop JVM.
 *
 * As long as sharing is off, only this device itself may connect.
 */
public class LanServer {
    public interface Events {
        void open(int id, String path, String ip);
        void message(int id, String text);
        void closed(int id);
    }

    public interface Files {
        /** The file's content, or null if there is no such file. */
        byte[] read(String path) throws IOException;
    }

    private static final int MAX_CONNECTIONS = 48;
    private static final int MAX_MESSAGE = 16 * 1024;
    private static final int PING_MS = 15000;
    private static final String GUEST_CONFIG =
            "window.AIRLOCK_CONFIG={server:(location.protocol==='https:'?'wss://':'ws://')+location.host,lan:true};";

    private final Files files;
    private final Events events;
    private final Map<Integer, Client> clients = new ConcurrentHashMap<Integer, Client>();
    private final Map<Socket, Boolean> sockets = new ConcurrentHashMap<Socket, Boolean>();
    private ServerSocket server;
    private volatile boolean shared;
    private volatile String lobbies = "{\"lobbies\":[]}";
    private int nextId = 1;

    public LanServer(Files files, Events events) {
        this.files = files;
        this.events = events;
    }

    /** Listens on the preferred port or one of the next few. Returns the port. */
    public int start(int preferred) throws IOException {
        IOException last = null;
        for (int port = preferred; port < preferred + 10; port++) {
            try {
                ServerSocket s = new ServerSocket();
                s.setReuseAddress(true);
                s.bind(new InetSocketAddress(port));
                server = s;
                Thread t = new Thread(new Runnable() {
                    public void run() { acceptLoop(); }
                }, "lan-accept");
                t.setDaemon(true);
                t.start();
                return port;
            } catch (IOException e) {
                last = e;
            }
        }
        throw last;
    }

    public void stop() {
        setShared(false);
        try { if (server != null) server.close(); } catch (IOException ignored) { }
        for (Socket s : sockets.keySet()) quietly(s);
    }

    /** Whether other devices in the network may connect. */
    public void setShared(boolean on) {
        shared = on;
        if (!on) {
            lobbies = "{\"lobbies\":[]}";
            for (Socket s : sockets.keySet()) if (!s.getInetAddress().isLoopbackAddress()) closeAfterFlush(s);
        }
    }

    public void setLobbies(String json) { lobbies = json; }

    public void send(int id, String text) {
        Client c = clients.get(id);
        if (c != null) c.queue(frame(1, utf8(text)));
    }

    public void close(int id, int code, String reason) {
        Client c = clients.get(id);
        if (c == null) return;
        byte[] why = utf8(reason.length() > 60 ? reason.substring(0, 60) : reason);
        byte[] payload = new byte[why.length + 2];
        payload[0] = (byte) (code >> 8);
        payload[1] = (byte) code;
        System.arraycopy(why, 0, payload, 2, why.length);
        c.queue(frame(8, payload));
        c.queue(Client.END);
    }

    /** IPv4 addresses other devices can use, WLAN and hotspot first. */
    public static List<String> addresses() {
        List<String> wlan = new ArrayList<String>();
        List<String> other = new ArrayList<String>();
        try {
            for (NetworkInterface n : Collections.list(NetworkInterface.getNetworkInterfaces())) {
                String name = n.getName().toLowerCase();
                // mobile data and VPN addresses are of no use to people in the same room
                if (!n.isUp() || n.isLoopback() || name.startsWith("rmnet") || name.startsWith("ccmni") || name.startsWith("tun") || name.startsWith("dummy")) continue;
                for (InetAddress a : Collections.list(n.getInetAddresses())) {
                    if (!(a instanceof Inet4Address) || !a.isSiteLocalAddress()) continue;
                    (name.startsWith("wlan") || name.startsWith("ap") || name.startsWith("swlan") ? wlan : other).add(a.getHostAddress());
                }
            }
        } catch (Exception ignored) { }
        wlan.addAll(other);
        return wlan;
    }

    // ------------------------------------------------------------ connections

    private void acceptLoop() {
        while (!server.isClosed()) {
            final Socket s;
            try {
                s = server.accept();
            } catch (IOException e) {
                if (server.isClosed()) return;
                continue;
            }
            if ((!shared && !s.getInetAddress().isLoopbackAddress()) || sockets.size() >= MAX_CONNECTIONS) {
                quietly(s);
                continue;
            }
            sockets.put(s, Boolean.TRUE);
            Thread t = new Thread(new Runnable() {
                public void run() {
                    try {
                        serve(s);
                    } catch (Exception ignored) {
                        // a broken or closed connection is simply over
                    } finally {
                        sockets.remove(s);
                        quietly(s);
                    }
                }
            }, "lan-client");
            t.setDaemon(true);
            t.start();
        }
    }

    private void serve(Socket s) throws Exception {
        s.setSoTimeout(10000);
        s.setTcpNoDelay(true);
        InputStream in = new BufferedInputStream(s.getInputStream());
        OutputStream out = s.getOutputStream();
        String request = line(in);
        String[] parts = request.split(" ");
        if (parts.length < 2) return;
        String key = null;
        boolean upgrade = false;
        for (int i = 0; ; i++) {
            String h = line(in);
            if (h.length() == 0) break;
            if (i > 60) return;
            int colon = h.indexOf(':');
            if (colon < 0) continue;
            String name = h.substring(0, colon).trim().toLowerCase(), value = h.substring(colon + 1).trim();
            if (name.equals("sec-websocket-key")) key = value;
            if (name.equals("upgrade") && value.equalsIgnoreCase("websocket")) upgrade = true;
        }
        String path = parts[1];
        int q = path.indexOf('?');
        if (q >= 0) path = path.substring(0, q);
        if (upgrade && key != null && path.matches("/room/[A-Z]{5}")) {
            websocket(s, in, out, key, path);
        } else if (parts[0].equals("GET") || parts[0].equals("HEAD")) {
            page(s, out, path, parts[0].equals("HEAD"));
        } else {
            respond(out, "405 Method Not Allowed", "text/plain", utf8("not allowed"), false);
        }
    }

    private void page(Socket s, OutputStream out, String path, boolean head) throws IOException {
        if (path.equals("/lobbies")) {
            respond(out, "200 OK", "application/json", utf8(lobbies), head);
            return;
        }
        if (path.endsWith("/")) path += "index.html";
        // the host's own screen keeps the normal configuration, guests are pointed here
        if (path.equals("/config.js") && !s.getInetAddress().isLoopbackAddress()) {
            respond(out, "200 OK", "text/javascript", utf8(GUEST_CONFIG), head);
            return;
        }
        byte[] body = path.contains("..") || path.contains("\\") || path.contains("//") ? null : files.read(path.substring(1));
        if (body == null) respond(out, "404 Not Found", "text/plain", utf8("not found"), head);
        else respond(out, "200 OK", type(path), body, head);
    }

    private static String type(String path) {
        if (path.endsWith(".html")) return "text/html; charset=utf-8";
        if (path.endsWith(".js")) return "text/javascript; charset=utf-8";
        if (path.endsWith(".css")) return "text/css; charset=utf-8";
        if (path.endsWith(".svg")) return "image/svg+xml";
        if (path.endsWith(".woff2")) return "font/woff2";
        if (path.endsWith(".webmanifest")) return "application/manifest+json";
        return "application/octet-stream";
    }

    private static void respond(OutputStream out, String status, String type, byte[] body, boolean head) throws IOException {
        out.write(utf8("HTTP/1.1 " + status + "\r\nContent-Type: " + type + "\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n"));
        if (!head) out.write(body);
        out.flush();
    }

    private static String line(InputStream in) throws IOException {
        StringBuilder b = new StringBuilder();
        for (int c = in.read(); c != '\n'; c = in.read()) {
            if (c < 0) throw new EOFException();
            if (c != '\r') b.append((char) c);
            if (b.length() > 4096) throw new IOException("header too long");
        }
        return b.toString();
    }

    // ------------------------------------------------------------ websocket

    private static final class Client {
        static final byte[] END = new byte[0];
        final LinkedBlockingQueue<byte[]> out = new LinkedBlockingQueue<byte[]>(400);
        final Socket socket;

        Client(Socket socket) { this.socket = socket; }

        void queue(byte[] data) {
            // somebody who cannot keep up must not slow down everyone else
            if (!out.offer(data)) quietly(socket);
        }
    }

    private void websocket(Socket s, InputStream in, final OutputStream out, String key, String path) throws Exception {
        byte[] digest = MessageDigest.getInstance("SHA-1").digest(utf8(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"));
        out.write(utf8("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + base64(digest) + "\r\n\r\n"));
        out.flush();
        // browsers answer our pings even when their tab sleeps, so silence means gone
        s.setSoTimeout(3 * PING_MS);
        final Client client = new Client(s);
        final int id;
        synchronized (this) { id = nextId++; }
        clients.put(id, client);
        Thread writer = new Thread(new Runnable() {
            public void run() {
                try {
                    long pinged = System.nanoTime();
                    while (true) {
                        byte[] data = client.out.poll(1, TimeUnit.SECONDS);
                        if (data == Client.END) break;
                        if (data != null) out.write(data);
                        if (System.nanoTime() - pinged > PING_MS * 1000000L) {
                            out.write(frame(9, new byte[0]));
                            pinged = System.nanoTime();
                        }
                        if (client.out.isEmpty()) out.flush();
                    }
                    out.flush();
                } catch (Exception ignored) {
                    // the reader notices and cleans up
                }
                quietly(client.socket);
            }
        }, "lan-writer");
        writer.setDaemon(true);
        writer.start();
        events.open(id, path, s.getInetAddress().getHostAddress());
        try {
            read(client, in, id);
        } finally {
            clients.remove(id);
            client.out.clear();
            client.out.offer(Client.END);
            events.closed(id);
        }
    }

    private void read(Client client, InputStream in, int id) throws IOException {
        ByteArrayOutputStream message = new ByteArrayOutputStream();
        boolean text = false;
        while (true) {
            int first = need(in), second = need(in);
            boolean fin = (first & 0x80) != 0;
            int op = first & 0x0f;
            long length = second & 0x7f;
            if ((second & 0x80) == 0) return;             // browsers always mask
            if (length == 126) length = ((long) need(in) << 8) | need(in);
            else if (length == 127) { length = 0; for (int i = 0; i < 8; i++) length = (length << 8) | need(in); }
            if (length < 0 || length > MAX_MESSAGE) return;
            byte[] mask = new byte[4];
            full(in, mask);
            byte[] data = new byte[(int) length];
            full(in, data);
            for (int i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
            if (op == 8) return;
            if (op == 9) { client.queue(frame(10, data)); continue; }
            if (op == 10) continue;
            if (op == 1) { text = true; message.reset(); }
            else if (op != 0) { text = false; message.reset(); }
            if (!text) continue;
            message.write(data);
            if (message.size() > MAX_MESSAGE) return;
            if (fin) {
                events.message(id, new String(message.toByteArray(), "UTF-8"));
                message.reset();
                text = false;
            }
        }
    }

    private static int need(InputStream in) throws IOException {
        int c = in.read();
        if (c < 0) throw new EOFException();
        return c;
    }

    private static void full(InputStream in, byte[] into) throws IOException {
        for (int at = 0; at < into.length; ) {
            int n = in.read(into, at, into.length - at);
            if (n < 0) throw new EOFException();
            at += n;
        }
    }

    private static byte[] frame(int op, byte[] data) {
        int n = data.length;
        int header = n < 126 ? 2 : n < 65536 ? 4 : 10;
        byte[] out = new byte[header + n];
        out[0] = (byte) (0x80 | op);
        if (n < 126) out[1] = (byte) n;
        else if (n < 65536) { out[1] = 126; out[2] = (byte) (n >> 8); out[3] = (byte) n; }
        else { out[1] = 127; for (int i = 0; i < 4; i++) out[6 + i] = (byte) (n >> (24 - 8 * i)); }
        System.arraycopy(data, 0, out, header, n);
        return out;
    }

    // ------------------------------------------------------------ helpers

    private void closeAfterFlush(Socket s) {
        for (Client c : clients.values()) {
            if (c.socket == s) {
                c.queue(Client.END);
                return;
            }
        }
        quietly(s);
    }

    private static void quietly(Socket s) {
        try { s.close(); } catch (IOException ignored) { }
    }

    private static byte[] utf8(String s) {
        try { return s.getBytes("UTF-8"); } catch (java.io.UnsupportedEncodingException e) { throw new AssertionError(e); }
    }

    /** java.util.Base64 only exists from Android 8 on. */
    private static String base64(byte[] d) {
        final String a = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < d.length; i += 3) {
            int left = d.length - i;
            int v = (d[i] & 0xff) << 16 | (left > 1 ? (d[i + 1] & 0xff) << 8 : 0) | (left > 2 ? d[i + 2] & 0xff : 0);
            b.append(a.charAt(v >> 18)).append(a.charAt((v >> 12) & 63))
             .append(left > 1 ? a.charAt((v >> 6) & 63) : '=').append(left > 2 ? a.charAt(v & 63) : '=');
        }
        return b.toString();
    }
}
