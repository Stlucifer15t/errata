package com.tealios.errata;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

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
 * own: saving downloads, toggling immersive fullscreen, and posting Android
 * notifications (e.g. "a new Errata release is available").
 */
public class ErrataNative {
    private static final String UPDATES_CHANNEL_ID = "errata-updates";
    private static final int UPDATE_NOTIFICATION_ID = 1001;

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
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && ContextCompat.checkSelfPermission(activity, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
                return "false";
            }

            NotificationManager manager =
                (NotificationManager) activity.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return "false";

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    UPDATES_CHANNEL_ID,
                    "App updates",
                    NotificationManager.IMPORTANCE_DEFAULT
                );
                channel.setDescription("New Errata releases");
                manager.createNotificationChannel(channel);
            }

            Intent openIntent = new Intent(activity, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pending = PendingIntent.getActivity(
                activity,
                0,
                openIntent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );

            NotificationCompat.Builder builder = new NotificationCompat.Builder(activity, UPDATES_CHANNEL_ID)
                .setSmallIcon(R.mipmap.ic_launcher)
                .setContentTitle(title == null ? "Errata" : title)
                .setContentText(body == null ? "" : body)
                .setStyle(new NotificationCompat.BigTextStyle().bigText(body == null ? "" : body))
                .setContentIntent(pending)
                .setAutoCancel(true)
                .setPriority(NotificationCompat.PRIORITY_DEFAULT);

            manager.notify(UPDATE_NOTIFICATION_ID, builder.build());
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
