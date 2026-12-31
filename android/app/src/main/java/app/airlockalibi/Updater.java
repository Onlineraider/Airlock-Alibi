package app.airlockalibi;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Newer game files for the app without installing a new APK: the web build of a
 * GitHub release, unpacked into the app's own storage. If it does not start, the
 * next launch goes back to the files inside the APK.
 * Plain Java without Android classes, so it can be tested on a desktop JVM.
 */
public class Updater {
    /** What this app can do for the web files. Raise together with SHELL in tools/build.mjs. */
    public static final int SHELL = 1;
    public static final int OK = 0;
    public static final int NEEDS_APK = 1;

    private static final String RELEASES = "https://github.com/Onlineraider/Airlock-Alibi/releases/download/";
    private static final long MAX_BYTES = 40L * 1024 * 1024;
    private static final int MAX_FILES = 500;

    private final File web, staging, unproven;
    private final int bundled;
    private final String releases;

    /** @param bundled the N of version 1.1.N of the files inside the APK */
    public Updater(File home, int bundled) { this(home, bundled, RELEASES); }

    public Updater(File home, int bundled, String releases) {
        this.web = new File(home, "web");
        this.staging = new File(home, "staging");
        this.unproven = new File(home, "unproven");
        this.bundled = bundled;
        this.releases = releases;
        home.mkdirs();
    }

    /** Once at every launch: throws away what did not work or is no longer newer. */
    public synchronized void launch() {
        delete(staging);
        if (unproven.exists() || (active() && number(meta(web)) <= bundled)) {
            delete(web);
            unproven.delete();
        }
    }

    /** Whether the game is served from a fetched update. */
    public synchronized boolean active() { return new File(web, "index.html").isFile(); }

    /** A file of the update, or null if it has none of that name. */
    public synchronized byte[] read(String path) throws IOException {
        File file = new File(web, path);
        return inside(web, file) && file.isFile() ? bytes(new FileInputStream(file)) : null;
    }

    /** The page has started from the current files. */
    public synchronized void booted() { unproven.delete(); }

    /** Fetches release v1.1.number and switches to it. */
    public int download(int number) throws IOException {
        if (number <= bundled) throw new IOException("not newer");
        HttpURLConnection c = (HttpURLConnection) new URL(releases + "v1.1." + number + "/airlock-alibi-web.zip").openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        try {
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            try {
                return install(in);
            } finally {
                in.close();
            }
        } finally {
            c.disconnect();
        }
    }

    /** Unpacks a web build and switches to it, unless it needs a newer app. */
    public int install(InputStream zip) throws IOException {
        delete(staging);
        if (!staging.mkdirs()) throw new IOException("no room for the update");
        try {
            unzip(zip, staging);
            for (String need : new String[] { "index.html", "app.js", "version.json" }) {
                if (!new File(staging, need).isFile()) throw new IOException("incomplete: " + need + " is missing");
            }
            String meta = meta(staging);
            if (field(meta, "\"shell\"\\s*:\\s*(\\d{1,6})") > SHELL) return NEEDS_APK;
            if (number(meta) <= bundled) throw new IOException("not newer");
            synchronized (this) {
                if (!unproven.exists() && !unproven.createNewFile()) throw new IOException("cannot mark the update");
                delete(web);
                if (!staging.renameTo(web)) throw new IOException("cannot switch to the update");
            }
            return OK;
        } finally {
            delete(staging);
        }
    }

    private static void unzip(InputStream source, File into) throws IOException {
        ZipInputStream zip = new ZipInputStream(source);
        byte[] buf = new byte[16384];
        long total = 0;
        int files = 0;
        for (ZipEntry e = zip.getNextEntry(); e != null; e = zip.getNextEntry()) {
            File target = new File(into, e.getName());
            // no entry may climb out of the folder
            if (!inside(into, target)) throw new IOException("bad entry " + e.getName());
            if (e.isDirectory()) {
                target.mkdirs();
                continue;
            }
            if (++files > MAX_FILES) throw new IOException("too many files");
            target.getParentFile().mkdirs();
            OutputStream out = new FileOutputStream(target);
            try {
                for (int n = zip.read(buf); n >= 0; n = zip.read(buf)) {
                    total += n;
                    if (total > MAX_BYTES) throw new IOException("too large");
                    out.write(buf, 0, n);
                }
            } finally {
                out.close();
            }
        }
    }

    private static boolean inside(File dir, File file) throws IOException {
        return file.getCanonicalPath().startsWith(dir.getCanonicalPath() + File.separator);
    }

    private static String meta(File dir) {
        try {
            return new String(bytes(new FileInputStream(new File(dir, "version.json"))), "UTF-8");
        } catch (IOException e) {
            return "";
        }
    }

    /** N of "version": "1.1.N", or -1. */
    private static int number(String meta) { return field(meta, "\"version\"\\s*:\\s*\"1\\.1\\.(\\d{1,8})\""); }

    private static int field(String text, String pattern) {
        Matcher m = Pattern.compile(pattern).matcher(text);
        return m.find() ? Integer.parseInt(m.group(1)) : -1;
    }

    private static byte[] bytes(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            for (int n = in.read(buf); n >= 0; n = in.read(buf)) out.write(buf, 0, n);
            return out.toByteArray();
        } finally {
            in.close();
        }
    }

    private static void delete(File file) {
        File[] children = file.listFiles();
        if (children != null) for (File child : children) delete(child);
        file.delete();
    }
}
