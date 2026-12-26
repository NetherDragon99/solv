package com.solv.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.os.StatFs;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.plugin.WebView;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.Comparator;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONObject;

@CapacitorPlugin(name = "SolvUpdater")
public class SolvUpdaterPlugin extends Plugin {

    private static final String TAG = "SolvUpdater";
    private static final String OTA_PREFS = "SolvOtaPrefs";
    private static final String KEY_PENDING_PATH = "pending_bundle_path";
    private static final String KEY_PENDING_VERSION = "pending_bundle_version";
    private static final String KEY_PENDING_ATTEMPTS = "pending_boot_attempts";
    private static final String KEY_ACTIVE_VERSION = "active_ota_version";
    private static final String KEY_ROLLED_BACK_VERSION = "last_rolled_back_version";
    private static final String KEY_PENDING_APK_PATH = "pending_apk_path";
    private static final long MIN_FREE_BYTES = 20L * 1024L * 1024L;
    private static final int MAX_REDIRECTS = 6;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final AtomicBoolean busy = new AtomicBoolean(false);

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    /**
     * Called in MainActivity.onCreate() BEFORE super.onCreate() so Capacitor's Bridge
     * rolls back cleanly to built-in APK assets if an OTA bundle failed to boot twice.
     */
    public static void checkBootRollback(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
            String pendingPath = prefs.getString(KEY_PENDING_PATH, null);
            if (pendingPath == null || pendingPath.isEmpty()) {
                return;
            }
            int attempts = prefs.getInt(KEY_PENDING_ATTEMPTS, 0) + 1;
            if (attempts > 2) {
                String failedVersion = prefs.getString(KEY_PENDING_VERSION, "");
                Logger.warn(TAG, "OTA bundle failed health check after " + attempts + " launches; rolling back version=" + failedVersion);
                SharedPreferences capPrefs = context.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
                capPrefs.edit().remove(WebView.CAP_SERVER_PATH).apply();
                prefs
                    .edit()
                    .remove(KEY_PENDING_PATH)
                    .remove(KEY_PENDING_VERSION)
                    .remove(KEY_ACTIVE_VERSION)
                    .putInt(KEY_PENDING_ATTEMPTS, 0)
                    .putString(KEY_ROLLED_BACK_VERSION, failedVersion)
                    .apply();
            } else {
                prefs.edit().putInt(KEY_PENDING_ATTEMPTS, attempts).apply();
            }
        } catch (Exception e) {
            Logger.error(TAG, "checkBootRollback failed", e);
        }
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo pkgInfo = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            String nativeVersionName = pkgInfo.versionName != null ? pkgInfo.versionName : "0.0.0";
            long nativeVersionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? pkgInfo.getLongVersionCode()
                : pkgInfo.versionCode;

            SharedPreferences prefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
            SharedPreferences capPrefs = ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
            String capServerPath = capPrefs.getString(WebView.CAP_SERVER_PATH, null);
            String activeOtaVersion = (capServerPath != null && new File(capServerPath).exists())
                ? prefs.getString(KEY_ACTIVE_VERSION, null)
                : null;
            String rolledBack = prefs.getString(KEY_ROLLED_BACK_VERSION, null);
            boolean canInstall = Build.VERSION.SDK_INT < Build.VERSION_CODES.O || ctx.getPackageManager().canRequestPackageInstalls();
            String pendingApk = prefs.getString(KEY_PENDING_APK_PATH, null);
            boolean hasPendingApk = pendingApk != null && new File(pendingApk).exists();

            JSObject ret = new JSObject();
            ret.put("nativeVersionName", nativeVersionName);
            ret.put("nativeVersionCode", nativeVersionCode);
            ret.put("activeOtaVersion", activeOtaVersion);
            ret.put("lastRolledBackVersion", rolledBack);
            ret.put("canRequestPackageInstalls", canInstall);
            ret.put("hasPendingApk", hasPendingApk);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to read app info: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void notifyAppReady(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
            prefs.edit().remove(KEY_PENDING_PATH).remove(KEY_PENDING_VERSION).putInt(KEY_PENDING_ATTEMPTS, 0).apply();
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("notifyAppReady failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void downloadAndApplyOta(PluginCall call) {
        String urlStr = call.getString("url");
        String expectedSha256 = call.getString("sha256");
        String version = call.getString("version");
        boolean reloadNow = call.getBoolean("reloadNow", true);

        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("Invalid OTA bundle URL");
            return;
        }
        if (version == null || !version.matches("^[0-9A-Za-z._-]+$")) {
            call.reject("Invalid OTA version");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("^[0-9a-fA-F]{64}$")) {
            call.reject("Invalid OTA SHA-256 checksum");
            return;
        }
        if (!busy.compareAndSet(false, true)) {
            call.reject("An update operation is already in progress");
            return;
        }

        executor.execute(() -> {
            File zipFile = null;
            File stagingDir = null;
            try {
                Context ctx = getContext();
                ensureFreeSpace(ctx.getFilesDir());

                File updatesCache = new File(ctx.getCacheDir(), "updates");
                if (!updatesCache.exists() && !updatesCache.mkdirs()) {
                    throw new IOException("Could not create updates cache directory");
                }
                zipFile = new File(updatesCache, "ota-" + version + ".zip");
                downloadFileWithProgress(urlStr, zipFile, "ota");

                emitProgress("ota", "verifying", 100);
                String actualSha = computeSha256(zipFile);
                if (!actualSha.equalsIgnoreCase(expectedSha256)) {
                    throw new SecurityException("OTA SHA-256 mismatch (expected " + expectedSha256 + ", got " + actualSha + ")");
                }

                emitProgress("ota", "extracting", 100);
                File otaRoot = new File(ctx.getFilesDir(), "solv-ota");
                if (!otaRoot.exists() && !otaRoot.mkdirs()) {
                    throw new IOException("Could not create OTA root directory");
                }
                stagingDir = new File(otaRoot, "staging-" + version + "-" + System.currentTimeMillis());
                if (!stagingDir.mkdirs()) {
                    throw new IOException("Could not create OTA staging directory");
                }
                unzipSafely(zipFile, stagingDir);

                // Validate extracted bundle integrity
                File indexHtml = new File(stagingDir, "index.html");
                File versionJsonFile = new File(stagingDir, "version.json");
                if (!indexHtml.exists() || !versionJsonFile.exists()) {
                    throw new IOException("Extracted OTA bundle is missing index.html or version.json");
                }
                String vText = readTextFile(versionJsonFile);
                JSONObject vObj = new JSONObject(vText);
                String embeddedVersion = vObj.optString("version", "").trim();
                if (!version.equals(embeddedVersion)) {
                    throw new IOException("Embedded OTA version (" + embeddedVersion + ") does not match manifest (" + version + ")");
                }

                File finalDir = new File(otaRoot, "v-" + version);
                if (finalDir.exists()) {
                    deleteRecursively(finalDir);
                }
                if (!stagingDir.renameTo(finalDir)) {
                    throw new IOException("Failed to promote OTA staging directory");
                }
                stagingDir = null;

                // Persist Capacitor server base path + rollback guard
                SharedPreferences capPrefs = ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
                capPrefs.edit().putString(WebView.CAP_SERVER_PATH, finalDir.getAbsolutePath()).apply();

                SharedPreferences otaPrefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
                otaPrefs
                    .edit()
                    .putString(KEY_PENDING_PATH, finalDir.getAbsolutePath())
                    .putString(KEY_PENDING_VERSION, version)
                    .putString(KEY_ACTIVE_VERSION, version)
                    .putInt(KEY_PENDING_ATTEMPTS, 0)
                    .remove(KEY_ROLLED_BACK_VERSION)
                    .apply();

                pruneOldOtaDirs(otaRoot, finalDir);
                safeDelete(zipFile);

                JSObject ret = new JSObject();
                ret.put("applied", true);
                ret.put("version", version);
                ret.put("path", finalDir.getAbsolutePath());
                call.resolve(ret);

                if (reloadNow && getActivity() != null && getBridge() != null) {
                    final String targetPath = finalDir.getAbsolutePath();
                    getActivity().runOnUiThread(() -> {
                        try {
                            getBridge().setServerBasePath(targetPath);
                        } catch (Exception ex) {
                            Logger.error(TAG, "Failed to reload bridge into OTA bundle", ex);
                        }
                    });
                }
            } catch (Exception e) {
                Logger.error(TAG, "downloadAndApplyOta failed", e);
                safeDelete(zipFile);
                if (stagingDir != null) deleteRecursively(stagingDir);
                call.reject("OTA update failed: " + e.getMessage(), e);
            } finally {
                busy.set(false);
            }
        });
    }

    @PluginMethod
    public void applyStagedOta(PluginCall call) {
        try {
            Context ctx = getContext();
            SharedPreferences capPrefs = ctx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE);
            String stagedPath = capPrefs.getString(WebView.CAP_SERVER_PATH, null);
            if (stagedPath == null || stagedPath.isEmpty() || !new File(stagedPath, "index.html").exists()) {
                JSObject ret = new JSObject();
                ret.put("applied", false);
                call.resolve(ret);
                return;
            }
            if (getActivity() != null && getBridge() != null) {
                final String targetPath = stagedPath;
                getActivity().runOnUiThread(() -> {
                    try {
                        getBridge().setServerBasePath(targetPath);
                    } catch (Exception ex) {
                        Logger.error(TAG, "applyStagedOta failed to reload bridge", ex);
                    }
                });
                JSObject ret = new JSObject();
                ret.put("applied", true);
                ret.put("path", targetPath);
                call.resolve(ret);
                return;
            }
            JSObject ret = new JSObject();
            ret.put("applied", false);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("applyStagedOta failed: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String urlStr = call.getString("url");
        String expectedSha256 = call.getString("sha256");
        String version = call.getString("version", "latest");

        if (urlStr == null || !urlStr.startsWith("https://")) {
            call.reject("Invalid APK URL");
            return;
        }
        if (expectedSha256 == null || !expectedSha256.matches("^[0-9a-fA-F]{64}$")) {
            call.reject("Missing or invalid APK SHA-256 checksum");
            return;
        }
        String safeVersion = (version != null ? version : "latest").replaceAll("[^0-9A-Za-z._-]", "");
        if (safeVersion.isEmpty()) safeVersion = "latest";

        if (!busy.compareAndSet(false, true)) {
            call.reject("An update operation is already in progress");
            return;
        }

        final String finalSafeVersion = safeVersion;
        executor.execute(() -> {
            File apkFile = null;
            try {
                Context ctx = getContext();
                ensureFreeSpace(ctx.getCacheDir());

                File updatesCache = new File(ctx.getCacheDir(), "updates");
                if (!updatesCache.exists() && !updatesCache.mkdirs()) {
                    throw new IOException("Could not create updates cache directory");
                }
                // Clean old cached APKs first
                File[] existing = updatesCache.listFiles();
                if (existing != null) {
                    for (File f : existing) {
                        if (f.getName().endsWith(".apk")) safeDelete(f);
                    }
                }

                apkFile = new File(updatesCache, "solv-" + finalSafeVersion + ".apk");
                downloadFileWithProgress(urlStr, apkFile, "apk");

                emitProgress("apk", "verifying", 100);
                String actualSha = computeSha256(apkFile);
                if (!actualSha.equalsIgnoreCase(expectedSha256)) {
                    safeDelete(apkFile);
                    throw new SecurityException("APK SHA-256 verification failed");
                }

                final File verifiedApk = apkFile;
                SharedPreferences prefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
                    prefs.edit().putString(KEY_PENDING_APK_PATH, verifiedApk.getAbsolutePath()).apply();
                    Activity act = getActivity();
                    if (act != null) {
                        act.runOnUiThread(() -> {
                            try {
                                Intent intent = new Intent(
                                    Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                    Uri.parse("package:" + ctx.getPackageName())
                                );
                                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                                act.startActivity(intent);
                            } catch (Exception ex) {
                                Logger.error(TAG, "Failed to open unknown app sources settings", ex);
                            }
                        });
                    }
                    JSObject ret = new JSObject();
                    ret.put("status", "needs_install_permission");
                    ret.put("path", verifiedApk.getAbsolutePath());
                    call.resolve(ret);
                    return;
                }

                prefs.edit().remove(KEY_PENDING_APK_PATH).apply();
                launchApkInstaller(ctx, verifiedApk);

                JSObject ret = new JSObject();
                ret.put("status", "installer_launched");
                ret.put("path", verifiedApk.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "downloadAndInstallApk failed", e);
                safeDelete(apkFile);
                call.reject("APK update failed: " + e.getMessage(), e);
            } finally {
                busy.set(false);
            }
        });
    }

    @PluginMethod
    public void resumePendingApkInstall(PluginCall call) {
        try {
            Context ctx = getContext();
            SharedPreferences prefs = ctx.getSharedPreferences(OTA_PREFS, Activity.MODE_PRIVATE);
            String pendingPath = prefs.getString(KEY_PENDING_APK_PATH, null);
            if (pendingPath == null || pendingPath.isEmpty()) {
                JSObject ret = new JSObject();
                ret.put("status", "none");
                call.resolve(ret);
                return;
            }
            File apkFile = new File(pendingPath);
            if (!apkFile.exists()) {
                prefs.edit().remove(KEY_PENDING_APK_PATH).apply();
                JSObject ret = new JSObject();
                ret.put("status", "none");
                call.resolve(ret);
                return;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
                JSObject ret = new JSObject();
                ret.put("status", "needs_install_permission");
                call.resolve(ret);
                return;
            }
            prefs.edit().remove(KEY_PENDING_APK_PATH).apply();
            launchApkInstaller(ctx, apkFile);
            JSObject ret = new JSObject();
            ret.put("status", "installer_launched");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to resume APK install: " + e.getMessage(), e);
        }
    }

    private void launchApkInstaller(Context ctx, File apkFile) {
        Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", apkFile);
        Intent intent = new Intent(Intent.ACTION_VIEW);
        intent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> act.startActivity(intent));
        } else {
            ctx.startActivity(intent);
        }
    }

    private void emitProgress(String kind, String phase, int progress) {
        JSObject data = new JSObject();
        data.put("kind", kind);
        data.put("phase", phase);
        data.put("progress", Math.max(0, Math.min(100, progress)));
        notifyListeners("updateProgress", data);
    }

    private void ensureFreeSpace(File dir) throws IOException {
        StatFs stat = new StatFs(dir.getAbsolutePath());
        long avail = stat.getAvailableBytes();
        if (avail < MIN_FREE_BYTES) {
            throw new IOException("Not enough free storage space for update");
        }
    }

    private void downloadFileWithProgress(String urlStr, File destFile, String kind) throws IOException {
        String currentUrl = urlStr;
        HttpURLConnection conn = null;
        boolean connected = false;
        for (int redirect = 0; redirect < MAX_REDIRECTS; redirect++) {
            URL url = new URL(currentUrl);
            if (!"https".equalsIgnoreCase(url.getProtocol())) {
                throw new SecurityException("Blocked non-HTTPS update redirect: " + currentUrl);
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(false);
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            conn.setRequestProperty("User-Agent", "solv-android-updater");
            int code = conn.getResponseCode();
            if (code == HttpURLConnection.HTTP_MOVED_PERM
                || code == HttpURLConnection.HTTP_MOVED_TEMP
                || code == HttpURLConnection.HTTP_SEE_OTHER
                || code == 307
                || code == 308) {
                String location = conn.getHeaderField("Location");
                conn.disconnect();
                conn = null;
                if (location == null || location.isEmpty()) {
                    throw new IOException("Empty redirect location");
                }
                currentUrl = new URL(url, location).toString();
                continue;
            }
            if (code < 200 || code >= 300) {
                conn.disconnect();
                throw new IOException("Download failed with HTTP " + code);
            }
            connected = true;
            break;
        }
        if (!connected || conn == null) throw new IOException("Too many redirects");

        long total = conn.getContentLengthLong();
        long downloaded = 0;
        int lastReportedPct = -1;
        emitProgress(kind, "downloading", 0);

        try (
            InputStream in = new BufferedInputStream(conn.getInputStream(), 16384);
            BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(destFile), 16384)
        ) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                out.write(buf, 0, n);
                downloaded += n;
                if (total > 0) {
                    int pct = (int) ((downloaded * 100L) / total);
                    if (pct >= lastReportedPct + 4 || pct == 100) {
                        lastReportedPct = pct;
                        emitProgress(kind, "downloading", pct);
                    }
                }
            }
            out.flush();
        } finally {
            conn.disconnect();
        }
        emitProgress(kind, "downloading", 100);
    }

    private static String computeSha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new BufferedInputStream(new FileInputStream(file), 16384)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) != -1) {
                digest.update(buf, 0, n);
            }
        }
        byte[] hash = digest.digest();
        StringBuilder sb = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            sb.append(String.format(Locale.US, "%02x", b));
        }
        return sb.toString();
    }

    private static void unzipSafely(File zipFile, File targetDir) throws IOException {
        String canonicalTarget = targetDir.getCanonicalPath() + File.separator;
        try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(new FileInputStream(zipFile), 16384))) {
            ZipEntry entry;
            byte[] buf = new byte[16384];
            while ((entry = zis.getNextEntry()) != null) {
                File outFile = new File(targetDir, entry.getName());
                String canonicalOut = outFile.getCanonicalPath();
                if (!canonicalOut.startsWith(canonicalTarget)) {
                    throw new SecurityException("Blocked Zip Slip entry: " + entry.getName());
                }
                if (entry.isDirectory()) {
                    if (!outFile.exists() && !outFile.mkdirs()) {
                        throw new IOException("Failed to create dir " + outFile);
                    }
                } else {
                    File parent = outFile.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        throw new IOException("Failed to create parent dir " + parent);
                    }
                    try (BufferedOutputStream bos = new BufferedOutputStream(new FileOutputStream(outFile), 16384)) {
                        int n;
                        while ((n = zis.read(buf)) != -1) {
                            bos.write(buf, 0, n);
                        }
                    }
                }
                zis.closeEntry();
            }
        }
    }

    private static String readTextFile(File file) throws IOException {
        byte[] bytes = new byte[(int) Math.min(file.length(), 65536)];
        try (InputStream in = new FileInputStream(file)) {
            int off = 0;
            while (off < bytes.length) {
                int r = in.read(bytes, off, bytes.length - off);
                if (r < 0) break;
                off += r;
            }
            return new String(bytes, 0, off, StandardCharsets.UTF_8);
        }
    }

    private static void pruneOldOtaDirs(File otaRoot, File activeDir) {
        File[] children = otaRoot.listFiles();
        if (children == null) return;
        Arrays.sort(children, Comparator.comparingLong(File::lastModified).reversed());
        int keptOther = 0;
        for (File child : children) {
            if (child.equals(activeDir)) continue;
            if (child.getName().startsWith("v-") && keptOther < 1) {
                keptOther++;
                continue;
            }
            deleteRecursively(child);
        }
    }

    private static void safeDelete(File f) {
        if (f != null && f.exists()) {
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private static void deleteRecursively(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursively(c);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }
}
