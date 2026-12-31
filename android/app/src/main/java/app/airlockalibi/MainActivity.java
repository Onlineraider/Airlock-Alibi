package app.airlockalibi;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;

/**
 * The game in a full-screen WebView. Its files come from the small server below,
 * which can also be opened to the local network so that others can join.
 */
public class MainActivity extends Activity {
    private static final int PORT = 8765;

    private final Handler ui = new Handler(Looper.getMainLooper());
    private WebView web;
    private LanServer server;
    private int port;
    private boolean hosting;
    private Updater updater;
    private volatile boolean updating;

    /** Keeps the hosted match running, even when the screen is not being redrawn. */
    private final Runnable tick = new Runnable() {
        public void run() {
            if (!hosting) return;
            js("window.__lan&&__lan.tick()");
            ui.postDelayed(this, 50);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        useCameraArea();
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 16, 32));
        setContentView(web);

        updater = new Updater(new File(getFilesDir(), "update"), versionNumber());
        updater.launch();

        server = new LanServer(new LanServer.Files() {
            public byte[] read(String path) throws IOException {
                // a fetched update replaces the files that came with the app
                if (updater.active()) return updater.read(path);
                InputStream in;
                try {
                    in = getAssets().open("web/" + path);
                } catch (IOException missing) {
                    return null;
                }
                try {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buf = new byte[16384];
                    for (int n = in.read(buf); n >= 0; n = in.read(buf)) out.write(buf, 0, n);
                    return out.toByteArray();
                } finally {
                    in.close();
                }
            }
        }, new LanServer.Events() {
            public void open(int id, String path, String ip) {
                js("window.__lan&&__lan.open(" + id + "," + JSONObject.quote(path) + "," + JSONObject.quote(ip) + ")");
            }

            public void message(int id, String text) {
                js("window.__lan&&__lan.message(" + id + "," + JSONObject.quote(text) + ")");
            }

            public void closed(int id) {
                js("window.__lan&&__lan.closed(" + id + ")");
            }
        });

        try {
            port = server.start(PORT);
        } catch (IOException e) {
            Toast.makeText(this, "Space Intrigues: " + e.getMessage(), Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("http://127.0.0.1:" + port + "/")) return false;
                // the links in the credits open in the phone's browser
                if (url.startsWith("https://github.com/") || url.startsWith("https://onlineraider.itch.io/")) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                    } catch (ActivityNotFoundException ignored) {
                        // no browser installed
                    }
                }
                // only the game itself is ever shown in here
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "AirlockHost");
        web.loadUrl("http://127.0.0.1:" + port + "/index.html");
    }

    /** The N of version 1.1.N that this APK was built as. */
    @SuppressWarnings("deprecation")
    private int versionNumber() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException e) {
            return 0;
        }
    }

    /**
     * Draws beside the front camera too. By default Android leaves a black bar there
     * in landscape. The page keeps its controls clear with safe-area-inset.
     */
    private void useCameraArea() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.P) return;
        WindowManager.LayoutParams window = getWindow().getAttributes();
        window.layoutInDisplayCutoutMode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.R
                ? WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_ALWAYS
                : WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
        getWindow().setAttributes(window);
    }

    private void js(final String code) {
        ui.post(new Runnable() {
            public void run() {
                if (web != null) web.evaluateJavascript(code, null);
            }
        });
    }

    /** What the page may ask of the app. */
    private class Bridge {
        /** Opens or closes the server for the local network. */
        @JavascriptInterface
        public String share(final boolean on) {
            server.setShared(on);
            ui.post(new Runnable() {
                public void run() {
                    boolean was = hosting;
                    hosting = on;
                    if (on && !was) ui.post(tick);
                }
            });
            try {
                return new JSONObject().put("port", port).put("addresses", new JSONArray(LanServer.addresses())).toString();
            } catch (Exception e) {
                return "{\"port\":" + port + ",\"addresses\":[]}";
            }
        }

        @JavascriptInterface
        public void send(int id, String text) { server.send(id, text); }

        @JavascriptInterface
        public void close(int id, int code, String reason) { server.close(id, code, reason); }

        @JavascriptInterface
        public void lobbies(String json) { server.setLobbies(json); }

        /** Fetches the game files of release 1.1.number and starts them. */
        @JavascriptInterface
        public void update(final int number) {
            if (updating) return;
            updating = true;
            new Thread(new Runnable() {
                public void run() {
                    int result;
                    try {
                        result = updater.download(number);
                    } catch (Exception e) {
                        result = -1;
                    }
                    updating = false;
                    if (result == Updater.OK) {
                        ui.post(new Runnable() {
                            public void run() {
                                if (web == null) return;
                                web.clearCache(true);
                                web.loadUrl("http://127.0.0.1:" + port + "/index.html");
                            }
                        });
                    } else {
                        js("window.__update&&__update('" + (result == Updater.NEEDS_APK ? "apk" : "failed") + "')");
                    }
                }
            }, "update").start();
        }

        /** The page is up: the files it came from work. */
        @JavascriptInterface
        public void booted() { updater.booted(); }

        /** Android's share sheet, for invitations. */
        @JavascriptInterface
        public void invite(final String text) {
            ui.post(new Runnable() {
                public void run() {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_TEXT, text);
                    startActivity(Intent.createChooser(send, null));
                }
            });
        }
    }

    @Override
    public void onBackPressed() {
        web.evaluateJavascript("window.__back?window.__back():false", new ValueCallback<String>() {
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) {
            getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                    | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_FULLSCREEN
                    | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
        }
    }

    @Override
    protected void onDestroy() {
        hosting = false;
        if (server != null) server.stop();
        if (web != null) {
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }
}
