package fr.n55.dashboard;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Bundle;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.List;
import java.util.UUID;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Foreground dashboard. The bridge exposes read-only OBD and two fixed app launchers. */
public final class MainActivity extends Activity implements Handoff.Host {
    private static final int CONNECT_PERMISSION = 55;
    private static final UUID SPP = UUID.fromString("00001101-0000-1000-8000-00805f9b34fb");
    private static final String INTERRUPTED = "Lecture interrompue en arrière-plan. Relance la connexion.";
    private WebView web;
    // The following lifecycle and session references are accessed on the UI thread only.
    private enum Operation { LIVE, CODES }
    private boolean visible, foreground, permissionPending;
    private Operation requested, interrupted;
    private Session session;
    private final Handoff handoff = new Handoff(this);
    private final Runnable switchTimeout = () -> {
        if (handoff.waitingForReader()) {
            handoffFailed("Fermeture du Vgate trop longue. Vérifie la déconnexion avant de réessayer.");
        }
    };

    @Override @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String html;
        try (InputStream input = getAssets().open("N55.html")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            int n;
            while ((n = input.read(buffer)) != -1) bytes.write(buffer,0,n);
            html = bytes.toString(StandardCharsets.UTF_8.name());
            Matcher head = Pattern.compile("(?i)<head(?:\\s[^>]*)?>").matcher(html);
            if (!head.find()) throw new IOException();
            // The asset is fully self-contained. No nested frames, network calls or external scripts.
            String policy = "<meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'; "
                + "script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; "
                + "font-src data:; base-uri 'none'; form-action 'none'\">";
            html = html.substring(0,head.end()) + policy + html.substring(head.end());
        } catch (IOException e) {
            TextView message = new TextView(this);
            message.setText("Page N55.html introuvable ou invalide dans cette version.");
            setContentView(message);
            return;
        }

        web = new WebView(this);
        web.setBackgroundColor(Color.BLACK);
        WebSettings settings = web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setBlockNetworkLoads(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView w, WebResourceRequest request) {
                return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
                    Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
            }
        });
        web.addJavascriptInterface(new Bridge(), "N55Android");
        setContentView(web);
        getWindow().setDecorFitsSystemWindows(false);
        web.setOnApplyWindowInsetsListener((view, insets) -> {
            android.graphics.Insets cutout = insets.getInsets(WindowInsets.Type.displayCutout());
            view.setPadding(cutout.left, cutout.top, cutout.right, cutout.bottom);
            return insets;
        });
        // The HTTPS origin only identifies the local document. WebView receives the bytes directly.
        web.loadDataWithBaseURL("https://appassets.androidplatform.net/N55.html",
            html, "text/html", "UTF-8", null);
    }

    @Override public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (!focus) return;
        WindowInsetsController c = getWindow().getInsetsController();
        if (c != null) {
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            c.hide(WindowInsets.Type.systemBars());
        }
    }

    @Override protected void onStart() {
        super.onStart();
        visible = true;
        if (web != null) web.onResume();
        if (interrupted != null) {
            error(interrupted,INTERRUPTED);
            interrupted = null;
        }
    }

    @Override protected void onResume() {
        super.onResume();
        foreground = true;
    }

    @Override protected void onPause() {
        foreground = false;
        if (web != null) web.removeCallbacks(switchTimeout);
        // A pending app switch may never fire after the user leaves this screen.
        // Losing focus alone does not stop OBD when a sharing overlay is visible.
        handoff.cancel();
        super.onPause();
    }

    @Override protected void onStop() {
        visible = false;
        handoff.cancel();
        if (session != null) interrupted = session.operation;
        else if (requested != null) interrupted = requested;
        disconnect();
        if (web != null) web.onPause();
        super.onStop();
    }

    @Override protected void onDestroy() {
        handoff.cancel();
        disconnect();
        if (web != null) {
            web.removeJavascriptInterface("N55Android");
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    public final class Bridge {
        @JavascriptInterface public void start() { runOnUiThread(() -> startReader(Operation.LIVE)); }
        @JavascriptInterface public void readCodes() { runOnUiThread(() -> startReader(Operation.CODES)); }
        @JavascriptInterface public void stop() { runOnUiThread(MainActivity.this::disconnect); }
        @JavascriptInterface public void openBimmerLink() {
            runOnUiThread(() -> switchApp(Handoff.Target.BIMMERLINK));
        }
        @JavascriptInterface public void openMHD() {
            runOnUiThread(() -> switchApp(Handoff.Target.MHD));
        }
    }

    private void switchApp(Handoff.Target target) {
        if (!foreground || !visible || web == null || isFinishing() || isDestroyed()) return;
        disconnect(); // Also cancels any pending request to start via a permission result.
        if (handoff.waitingForReader()) return;
        handoff.request(target);
        if (handoff.waitingForReader()) web.postDelayed(switchTimeout,5000);
    }

    @Override public void launch(Handoff.Target target) {
        if (web != null) web.removeCallbacks(switchTimeout);
        if (!foreground || !visible || web == null || isFinishing() || isDestroyed()) {
            handoff.cancel();
            return;
        }
        try {
            Intent app = getPackageManager().getLaunchIntentForPackage(target.packageName);
            if (app == null || app.getComponent() == null ||
                    !target.matches(app.getComponent().getPackageName())) {
                handoffFailed(target.label + " est absente ou désactivée sur ce téléphone.");
                return;
            }
            // The normal launcher activity receives no OBD information or action.
            startActivity(app);
        } catch (ActivityNotFoundException | SecurityException e) {
            handoffFailed("Impossible d’ouvrir " + target.label + ". Vérifie son installation.");
        }
    }

    @Override public void handoffFailed(String message) {
        if (web != null) web.removeCallbacks(switchTimeout);
        handoff.cancel();
        send("handoffError",message);
    }

    private void send(String key, Object payload) {
        if (web == null || !visible) return;
        String event = new JSONObject(Collections.singletonMap(key,payload)).toString();
        web.evaluateJavascript("if(typeof window.receiveOBD==='function')window.receiveOBD("+event+");",null);
    }

    private void error(Operation op, String message) {
        send(op == Operation.CODES ? "codesError" : "error",message);
    }

    private boolean canConnect() {
        return checkSelfPermission(Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED;
    }

    private void startReader(Operation op) {
        if (!foreground || !visible || web == null) return;
        if (session != null || requested != null) {
            if (op != (session != null ? session.operation : requested)) {
                error(op,"Termine la lecture en cours avant de changer de mode.");
            }
            return;
        }
        if (!handoff.canRead()) {
            error(op,handoff.releaseFailed() ? "Fermeture Bluetooth non confirmée. Redémarre N55."
                 : "Libération du Vgate en cours. Réessaie dans un instant.");
            return;
        }
        if (permissionPending) {
            error(op,"Attends la réponse à la demande Bluetooth, puis réessaie.");
            return;
        }
        requested = op;
        if (!canConnect()) {
            permissionPending = true;
            requestPermissions(new String[]{Manifest.permission.BLUETOOTH_CONNECT}, CONNECT_PERMISSION);
        } else openIfRequested();
    }

    @Override public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(code,permissions,results);
        if (code != CONNECT_PERMISSION || !permissionPending) return;
        permissionPending = false;
        // A cancelled or backgrounded session must not restart on a late permission result.
        if (!visible || requested == null) return;
        if (results.length == 1 && results[0] == PackageManager.PERMISSION_GRANTED && canConnect()) {
            openIfRequested();
        } else {
            error(requested,"Autorise les appareils à proximité dans les réglages de N55.");
            requested = null;
        }
    }

    private void openIfRequested() {
        if (requested == null || !visible || session != null || !handoff.canRead()) return;
        handoff.readerStarted();
        session = new Session(requested);
        requested = null;
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        session.start();
    }

    private void disconnect() {
        requested = null;
        Session old = session;
        session = null; // Reject queued callbacks from the old session immediately.
        if (old != null) old.cancel();
        getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    }

    private final class Session extends Thread implements ElmReader.Listener {
        private final Operation operation;
        private volatile BluetoothSocket socket;
        private volatile long deadline;
        private volatile boolean cancelled, timeout, expired;
        private boolean closeFailed;
        private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();

        Session(Operation op) { super("N55-SPP"); operation = op; }

        private synchronized boolean closeSocket() {
            BluetoothSocket s = socket;
            if (s != null) {
                try { s.close(); }
                catch (IOException | RuntimeException e) { closeFailed = true; }
            }
            return !closeFailed;
        }

        void cancel() {
            cancelled = true;
            interrupt();
            // The timer closes the socket off the UI thread, unblocking connect/read.
        }

        @Override public void beginExchange() {
            deadline = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(3500);
        }

        @Override public void sample(String key, double value) {
            runOnUiThread(() -> {
                if (session == this && !cancelled && !expired && !timeout) {
                    send("data",Collections.singletonMap(key,value));
                }
            });
        }

        @SuppressLint("MissingPermission")
        private BluetoothDevice pairedVgate() throws IOException {
            BluetoothManager manager = getSystemService(BluetoothManager.class);
            BluetoothAdapter adapter = manager == null ? null : manager.getAdapter();
            if (adapter == null || !adapter.isEnabled()) {
                throw new ElmReader.ProtocolError("Active le Bluetooth du téléphone.");
            }
            BluetoothDevice match = null;
            for (BluetoothDevice device : adapter.getBondedDevices()) {
                if (!"ANDROID-VLINK".equalsIgnoreCase(device.getName())
                        || device.getType() == BluetoothDevice.DEVICE_TYPE_LE) continue;
                if (match != null) throw new ElmReader.ProtocolError(
                    "Plusieurs ANDROID-VLINK associés. Garde uniquement ton adaptateur pour cet essai.");
                match = device;
            }
            if (match == null) throw new ElmReader.ProtocolError(
                "Associe d’abord ANDROID-VLINK dans les réglages Bluetooth du téléphone.");
            return match;
        }

        @Override @SuppressLint("MissingPermission")
        public void run() {
            String failure = "Connexion Bluetooth interrompue. Vérifie le contact et ferme les autres applis OBD.";
            List<String> codes = null;
            try {
                if (cancelled) return;
                if (!canConnect()) throw new SecurityException();
                BluetoothDevice device = pairedVgate();
                if (cancelled) return;
                socket = device.createRfcommSocketToServiceRecord(SPP);
                if (cancelled) return;
                deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(12);
                long end = System.nanoTime() + TimeUnit.MINUTES.toNanos(15);
                timer.scheduleAtFixedRate(() -> {
                    if (cancelled) { closeSocket(); return; }
                    if (expired || timeout) return;
                    long now = System.nanoTime();
                    if (now-end >= 0 || now-deadline >= 0) {
                        expired = now-end >= 0;
                        timeout = !expired;
                        closeSocket();
                    }
                },100,100,TimeUnit.MILLISECONDS);
                socket.connect();
                if (!cancelled && !expired && !timeout) {
                    ElmReader reader = new ElmReader(socket.getInputStream(),socket.getOutputStream(),this);
                    if (operation == Operation.CODES) codes = reader.readCodes();
                    else reader.run();
                }
            } catch (ElmReader.ProtocolError e) {
                failure = e.getMessage();
            } catch (SecurityException e) {
                failure = "Autorisation Bluetooth manquante. Vérifie les réglages de N55.";
            } catch (InterruptedException e) {
                interrupt();
            } catch (IOException | RuntimeException e) {
                // Transport diagnostics may contain private hardware addresses. Do not forward them.
            } finally {
                timer.shutdownNow();
                boolean released = closeSocket();
                final List<String> result = codes;
                final String message = expired ? "Arrêt automatique après 15 minutes."
                    : !released ? "Fermeture Bluetooth non confirmée. Redémarre N55."
                    : timeout ? "Délai Bluetooth dépassé. Vérifie le Vgate et le contact." : failure;
                runOnUiThread(() -> {
                    if (session == this) {
                        session = null;
                        disconnect();
                        if (result != null && !timeout && !expired && released) send("codes",result);
                        else error(operation,message);
                    }
                    // This is reached even when JS called stop() before its app button.
                    handoff.readerFinished(released);
                });
            }
        }
    }
}
