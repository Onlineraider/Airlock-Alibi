import app.airlockalibi.LanServer;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.file.Files;
import java.util.Base64;

/**
 * Runs the app's LanServer on a desktop JVM. The test drives it over stdin and
 * stdout, standing in for the Android bridge. Usage: java Harness dist port
 */
public class Harness {
    private static synchronized void out(String line) {
        System.out.println(line);
        System.out.flush();
    }

    private static String b64(String s) throws IOException { return Base64.getEncoder().encodeToString(s.getBytes("UTF-8")); }

    private static String text(String b) throws IOException { return new String(Base64.getDecoder().decode(b), "UTF-8"); }

    public static void main(String[] args) throws Exception {
        final File root = new File(args[0]);
        LanServer server = new LanServer(new LanServer.Files() {
            public byte[] read(String path) throws IOException {
                File f = new File(root, path);
                return f.isFile() ? Files.readAllBytes(f.toPath()) : null;
            }
        }, new LanServer.Events() {
            public void open(int id, String path, String ip) { out("open " + id + " " + path + " " + ip); }
            public void message(int id, String t) {
                try { out("message " + id + " " + b64(t)); } catch (IOException e) { throw new AssertionError(e); }
            }
            public void closed(int id) { out("closed " + id); }
        });
        int port = server.start(Integer.parseInt(args[1]));
        out("ready " + port + " " + String.join(",", LanServer.addresses()));
        BufferedReader in = new BufferedReader(new InputStreamReader(System.in, "UTF-8"));
        for (String line = in.readLine(); line != null; line = in.readLine()) {
            String[] p = line.split(" ");
            if (p[0].equals("send")) server.send(Integer.parseInt(p[1]), text(p[2]));
            else if (p[0].equals("close")) server.close(Integer.parseInt(p[1]), Integer.parseInt(p[2]), "bye");
            else if (p[0].equals("lobbies")) server.setLobbies(text(p[1]));
            else if (p[0].equals("share")) server.setShared(p[1].equals("1"));
            else if (p[0].equals("quit")) break;
        }
        server.stop();
    }
}
