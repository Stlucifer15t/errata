package com.tealios.errata;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;

/**
 * Small JS bridge injected into the WebView as `window.ErrataNative`.
 *
 * The app page is served from the on-device loopback server, which is outside
 * Capacitor's injected origin rules, so this uses a plain JavascriptInterface
 * instead of a Capacitor plugin. It covers what the WebView cannot do on its
 * own: saving downloads, toggling immersive fullscreen, posting Android
 * notifications, and one-tap update installs.
 */
public class ErrataNative {
    private final MainActivity activity;

    public ErrataNative(MainActivity activity) {
        this.activity = activity;
    }

    @JavascriptInterface
    public String saveFile(String filename, String mimeType, String base64) {
        try {
            byte[] bytes = Base64.decode(base64 == null ? "" : base64, Base64.DEFAULT);
            String safeName = sanitizeFilename(filename);
            String type = (mimeType == null || mimeType.isEmpty()) ? "application/octet-stream" : mimeType;
            String location;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                values.put(MediaStore.Downloads.MIME_TYPE, type);
                values.put(MediaStore.Downloads.IS_PENDING, 1);
                ContentResolver resolver = activity.getContentResolver();
                Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    return error("Could not create file in Downloads");
                }
                try (OutputStream out = resolver.openOutputStream(uri)) {
                    if (out == null) {
                        return error("Could not open file in Downloads");
                    }
                    out.write(bytes);
                }
                values.clear();
                values.put(MediaStore.Downloads.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
                location = "Downloads/" + safeName;
            } else {
                File dir = activity.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (dir == null) dir = activity.getFilesDir();
                if (!dir.exists() && !dir.mkdirs()) {
                    return error("Could not create downloads folder");
                }
                File file = new File(dir, safeName);
                try (FileOutputStream out = new FileOutputStream(file)) {
                    out.write(bytes);
                }
                location = file.getAbsolutePath();
            }

            final String message = "Saved to " + location;
            new Handler(Looper.getMainLooper()).post(() ->
                Toast.makeText(activity, message, Toast.LENGTH_SHORT).show()
            );

            JSONObject result = new JSONObject();
            result.put("ok", true);
            result.put("path", location);
            return result.toString();
        } catch (Exception e) {
            String message = e.getMessage() == null ? "Save failed" : e.getMessage();
            return error(message);
        }
    }

    @JavascriptInterface
    public void setFullscreen(final boolean enabled) {
        activity.setImmersive(enabled);
    }

    /**
     * Post an Android notification. Returns "true" when it was shown, "false"
     * when the user has not granted POST_NOTIFICATIONS (Android 13+).
     */
    @JavascriptInterface
    public String notify(String title, String body) {
        try {
            return UpdateNotifications.notifyUpdate(activity, title, body) ? "true" : "false";
        } catch (Exception e) {
            return "false";
        }
    }

    /**
     * Download and install an update APK in one tap. The download runs in
     * Android's DownloadManager; when it completes, MainActivity opens the
     * system installer. Returns "true" when the download was queued.
     */
    @JavascriptInterface
    public String installUpdate(String url, String filename) {
        try {
            if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) {
                return "false";
            }
            android.app.DownloadManager manager =
                (android.app.DownloadManager) activity.getSystemService(Context.DOWNLOAD_SERVICE);
            if (manager == null) return "false";

            String name = sanitizeFilename(filename == null || filename.isEmpty() ? "errata-update.apk" : filename);
            if (!name.toLowerCase().endsWith(".apk")) name = name + ".apk";

            android.app.DownloadManager.Request request =
                new android.app.DownloadManager.Request(Uri.parse(url));
            request.setTitle("Errata update");
            request.setDescription("Downloading the new release");
            request.setMimeType("application/vnd.android.package-archive");
            request.setNotificationVisibility(
                android.app.DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            request.setDestinationInExternalFilesDir(
                activity, Environment.DIRECTORY_DOWNLOADS, name);

            long id = manager.enqueue(request);
            activity.expectUpdateInstall(id, name);
            return "true";
        } catch (Exception e) {
            return "false";
        }
    }

    private static String sanitizeFilename(String filename) {
        String name = filename == null ? "" : filename;
        name = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (name.isEmpty() || name.equals(".") || name.equals("..")) {
            return "download";
        }
        return name;
    }

    private static String error(String message) {
        try {
            JSONObject result = new JSONObject();
            result.put("ok", false);
            result.put("error", message);
            return result.toString();
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"Save failed\"}";
        }
    }
}
