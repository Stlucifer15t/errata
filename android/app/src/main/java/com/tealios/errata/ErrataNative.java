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
 * instead of a Capacitor plugin. It covers the two things the WebView cannot
 * do on its own: saving downloads and toggling immersive fullscreen.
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
