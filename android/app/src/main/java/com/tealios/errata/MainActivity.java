package com.tealios.errata;

import android.app.DownloadManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.util.Log;
import android.view.Window;
import android.webkit.WebView;

import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.concurrent.TimeUnit;

public class MainActivity extends BridgeActivity {
    /** The on-device Errata server the loader hands off to (mobile/node/boot.cjs DEFAULT_PORT). */
    private static final String APP_ORIGIN = "http://127.0.0.1:7739";

    private NativeTts nativeTts;
    private boolean immersive = false;

    // One-tap update: the queued DownloadManager download and its file name.
    private long updateDownloadId = -1;
    private String updateDownloadName;
    private BroadcastReceiver downloadReceiver;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new ErrataNative(this), "ErrataNative");
            installWebSpeech(webView);
        }
        requestNotificationPermission();
        registerDownloadReceiver();
        scheduleUpdateChecks();
    }

    /** Android 13+ needs a runtime grant before notifications can be posted. */
    private void requestNotificationPermission() {
        if (android.os.Build.VERSION.SDK_INT >= 33
            && checkSelfPermission(android.Manifest.permission.POST_NOTIFICATIONS)
                != android.content.pm.PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[] { android.Manifest.permission.POST_NOTIFICATIONS }, 1);
        }
    }

    /**
     * Read-aloud: the System WebView has no Web Speech API, so expose Android TTS and
     * inject a speechSynthesis shim into the app page (mobile/shell/webspeech-shim.js).
     */
    private void installWebSpeech(WebView webView) {
        final String shim;
        try {
            shim = readAsset("public/webspeech-shim.js");
        } catch (IOException e) {
            Log.w("Errata", "webspeech shim missing; read aloud unavailable", e);
            return;
        }
        nativeTts = new NativeTts(this, webView);
        webView.addJavascriptInterface(nativeTts, "ErrataNativeTts");

        if (WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addDocumentStartJavaScript(webView, shim, Collections.singleton(APP_ORIGIN));
        } else {
            // Older WebViews: install after load. The shim is idempotent.
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public void onPageLoaded(WebView view) {
                    String url = view.getUrl();
                    if (url != null && url.startsWith(APP_ORIGIN)) view.evaluateJavascript(shim, null);
                }
            });
        }
    }

    private String readAsset(String path) throws IOException {
        try (InputStream in = getAssets().open(path); ByteArrayOutputStream out = new ByteArrayOutputStream()) {
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) != -1) out.write(buf, 0, n);
            return out.toString(StandardCharsets.UTF_8.name());
        }
    }

    /** Toggle immersive fullscreen (hides the status and navigation bars). */
    public void setImmersive(boolean enabled) {
        immersive = enabled;
        runOnUiThread(this::applyImmersive);
    }

    private void applyImmersive() {
        Window window = getWindow();
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (immersive) {
            // Draw into the camera cutout area as well, not just under the bars.
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                android.view.WindowManager.LayoutParams attrs = window.getAttributes();
                attrs.layoutInDisplayCutoutMode =
                    android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(attrs);
            }
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        } else {
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.P) {
                android.view.WindowManager.LayoutParams attrs = window.getAttributes();
                attrs.layoutInDisplayCutoutMode =
                    android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_DEFAULT;
                window.setAttributes(attrs);
            }
            controller.show(WindowInsetsCompat.Type.systemBars());
        }
    }

    // ── One-tap update install ──────────────────────────────────────────

    /** Called by the JS bridge after it queues an update download. */
    public void expectUpdateInstall(long downloadId, String filename) {
        updateDownloadId = downloadId;
        updateDownloadName = filename;
    }

    private void registerDownloadReceiver() {
        downloadReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
                if (id == -1 || id != updateDownloadId) return;
                updateDownloadId = -1;
                installDownloadedUpdate();
            }
        };
        ContextCompat.registerReceiver(
            this,
            downloadReceiver,
            new IntentFilter(DownloadManager.ACTION_DOWNLOAD_COMPLETE),
            ContextCompat.RECEIVER_EXPORTED
        );
    }

    /** Hand the downloaded APK to the system installer. */
    private void installDownloadedUpdate() {
        try {
            File dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            File apk = new File(dir, updateDownloadName == null ? "errata-update.apk" : updateDownloadName);
            if (!apk.exists()) return;
            Uri uri = FileProvider.getUriForFile(this, getPackageName() + ".fileprovider", apk);
            Intent install = new Intent(Intent.ACTION_VIEW)
                .setDataAndType(uri, "application/vnd.android.package-archive")
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(install);
        } catch (Exception e) {
            Log.w("Errata", "could not launch the update installer", e);
        }
    }

    // ── Background update checks ───────────────────────────────────────

    /** Every 12h while online, check for a new release and notify. WorkManager dedupes it. */
    private void scheduleUpdateChecks() {
        try {
            PeriodicWorkRequest request =
                new PeriodicWorkRequest.Builder(UpdateCheckWorker.class, 12, TimeUnit.HOURS)
                    .setConstraints(
                        new Constraints.Builder()
                            .setRequiredNetworkType(NetworkType.CONNECTED)
                            .build()
                    )
                    .build();
            WorkManager.getInstance(this).enqueueUniquePeriodicWork(
                UpdateCheckWorker.UNIQUE_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                request
            );
        } catch (Exception e) {
            Log.w("Errata", "could not schedule background update checks", e);
        }
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus && immersive) {
            applyImmersive();
        }
    }

    @Override
    public void onDestroy() {
        if (nativeTts != null) nativeTts.shutdown();
        if (downloadReceiver != null) {
            try {
                unregisterReceiver(downloadReceiver);
            } catch (IllegalArgumentException ignored) {
                // Already unregistered.
            }
            downloadReceiver = null;
        }
        super.onDestroy();
    }
}
