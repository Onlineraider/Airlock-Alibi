import app.airlockalibi.Updater;

import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.net.InetSocketAddress;
import java.nio.file.Files;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;

/**
 * The app's updater on a desktop JVM: java UpdaterTest workdir web.zip
 * web.zip is a real web build of version 1.1.7. Exits with 1 if anything fails.
 */
public class UpdaterTest {
    private static int passed, failed;

    private static void check(boolean ok, String label) {
        if (ok) passed++;
        else {
            failed++;
            System.out.println("  FAIL: " + label);
        }
    }

    /** name, content, name, content ... */
    private static byte[] zip(String... entries) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ZipOutputStream out = new ZipOutputStream(bytes);
        for (int i = 0; i < entries.length; i += 2) {
            out.putNextEntry(new ZipEntry(entries[i]));
            out.write(entries[i + 1].getBytes("UTF-8"));
            out.closeEntry();
        }
        out.close();
        return bytes.toByteArray();
    }

    private static byte[] build(int number, int shell) throws IOException {
        return zip("index.html", "page " + number, "app.js", "code",
                "version.json", "{\"version\":\"1.1." + number + "\",\"build\":\"x\",\"shell\":" + shell + "}",
                "fonts/a.woff2", "font");
    }

    private static int install(Updater u, byte[] zip) {
        try {
            return u.install(new ByteArrayInputStream(zip));
        } catch (IOException e) {
            return -1;
        }
    }

    private static String page(Updater u) throws IOException {
        byte[] b = u.read("index.html");
        return b == null ? "" : new String(b, "UTF-8");
    }

    public static void main(String[] args) throws Exception {
        File work = new File(args[0]);
        File home = new File(work, "update");
        final byte[] real = Files.readAllBytes(new File(args[1]).toPath());

        Updater u = new Updater(home, 10);
        u.launch();
        check(!u.active(), "nothing fetched yet");

        check(install(u, build(20, 1)) == Updater.OK, "installs a newer build");
        check(u.active() && page(u).equals("page 20"), "serves the new files");
        check(u.read("fonts/a.woff2") != null, "serves files in folders");
        check(u.read("nope.js") == null, "no file, no answer");
        check(u.read("../unproven") == null, "reading stays inside the update");

        // it never reported that it started
        Updater again = new Updater(home, 10);
        again.launch();
        check(!again.active(), "an update that did not start is dropped");

        check(install(again, build(20, 1)) == Updater.OK, "can be fetched again");
        again.booted();
        Updater third = new Updater(home, 10);
        third.launch();
        check(third.active(), "a working update stays");

        check(install(third, build(21, 2)) == Updater.NEEDS_APK, "files for a newer app are refused");
        check(page(third).equals("page 20"), "and the old ones stay");
        check(install(third, build(9, 1)) == -1, "older than the app: refused");
        check(install(third, zip("index.html", "x")) == -1, "incomplete: refused");
        check(install(third, "not a zip at all".getBytes("UTF-8")) == -1, "rubbish: refused");
        check(install(third, zip("../../escaped.txt", "x")) == -1, "climbing out: refused");
        check(!new File(work, "escaped.txt").exists() && !new File(home, "escaped.txt").exists(), "nothing was written outside");
        check(page(third).equals("page 20"), "failures leave the working update alone");
        check(!new File(home, "staging").exists(), "nothing half-done is left");

        Updater newerApp = new Updater(home, 25);
        newerApp.launch();
        check(!newerApp.active(), "a newer APK replaces the fetched files");

        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/", new HttpHandler() {
            public void handle(HttpExchange x) throws IOException {
                String path = x.getRequestURI().getPath();
                if (path.equals("/v1.1.7/airlock-alibi-web.zip")) {
                    // GitHub answers with a redirect to where the file really is
                    x.getResponseHeaders().add("Location", "/file");
                    x.sendResponseHeaders(302, -1);
                } else if (path.equals("/file")) {
                    x.sendResponseHeaders(200, real.length);
                    x.getResponseBody().write(real);
                } else {
                    x.sendResponseHeaders(404, -1);
                }
                x.close();
            }
        });
        server.start();
        Updater net = new Updater(home, 3, "http://127.0.0.1:" + server.getAddress().getPort() + "/");
        int result = -1;
        try {
            result = net.download(7);
        } catch (IOException e) {
            System.out.println("  " + e);
        }
        check(result == Updater.OK, "downloads and installs a real web build");
        check(net.read("app.js") != null && net.read("app.css") != null && net.read("config.js") != null, "the build is complete");
        boolean threw = false;
        try {
            net.download(8);
        } catch (IOException e) {
            threw = true;
        }
        check(threw && net.active(), "a missing release changes nothing");
        server.stop(0);

        System.out.println("updater: " + passed + " checks passed, " + failed + " failed");
        System.exit(failed == 0 ? 0 : 1);
    }
}
