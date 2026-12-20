package com.tealios.errata;

import android.content.Context;

import androidx.annotation.NonNull;
import androidx.work.Worker;
import androidx.work.WorkerParameters;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Background check for a newer Errata release (WorkManager, every 12h while
 * online). Mirrors the in-app JS check: same GitHub endpoint, same semver
 * comparison, then an Android notification.
 *
 * Runs independently of the WebView and the embedded Node server, so it also
 * works while the app is closed.
 */
public class UpdateCheckWorker extends Worker {
    static final String UNIQUE_WORK_NAME = "errata-update-check";
    private static final String LATEST_RELEASE_URL =
        "https://api.github.com/repos/Stlucifer15t/errata/releases/latest";

    public UpdateCheckWorker(@NonNull Context context, @NonNull WorkerParameters params) {
        super(context, params);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            JSONObject release = fetchLatestRelease();
            if (release == null) return Result.success();
            if (release.optBoolean("draft") || release.optBoolean("prerelease")) return Result.success();

            String tag = release.optString("tag_name", "");
            String version = tag.startsWith("v") || tag.startsWith("V") ? tag.substring(1) : tag;
            if (version.isEmpty()) return Result.success();
            if (!isNewer(version, BuildConfig.VERSION_NAME)) return Result.success();

            UpdateNotifications.notifyUpdate(
                getApplicationContext(),
                "Errata " + version + " is available",
                "Open Errata to install the new release."
            );
            return Result.success();
        } catch (Exception e) {
            // Offline or the API hiccuped: let WorkManager retry with backoff.
            return Result.retry();
        }
    }

    private static JSONObject fetchLatestRelease() throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(LATEST_RELEASE_URL).openConnection();
        try {
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(15000);
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            if (conn.getResponseCode() != 200) return null;
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                StringBuilder body = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) body.append(line);
                return new JSONObject(body.toString());
            }
        } finally {
            conn.disconnect();
        }
    }

    /** Same rule as the JS check: strictly newer major.minor.patch. */
    static boolean isNewer(String latest, String current) {
        int[] a = parseVersion(latest);
        int[] b = parseVersion(current);
        if (a == null || b == null) return false;
        for (int i = 0; i < Math.max(a.length, b.length); i++) {
            int x = i < a.length ? a[i] : 0;
            int y = i < b.length ? b[i] : 0;
            if (x != y) return x > y;
        }
        return false;
    }

    private static int[] parseVersion(String value) {
        if (value == null) return null;
        Matcher m = Pattern.compile("^(\\d+)(?:\\.(\\d+))?(?:\\.(\\d+))?").matcher(value.trim());
        if (!m.find()) return null;
        return new int[] {
            Integer.parseInt(m.group(1)),
            m.group(2) == null ? 0 : Integer.parseInt(m.group(2)),
            m.group(3) == null ? 0 : Integer.parseInt(m.group(3)),
        };
    }
}
