package com.solv.app;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.Window;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.Comparator;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "SolvNativeShare")
public class SolvNativeSharePlugin extends Plugin {

    private static final String TAG = "SolvNativeShare";
    private static final int MAX_CACHED_SHARE_FILES = 12;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    @PluginMethod
    public void saveImageToGallery(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName", "solv_receipt.png"), ".png");
        String mimeType = call.getString("mimeType", "image/png");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing base64 image payload");
            return;
        }

        executor.execute(() -> {
            try {
                byte[] bytes = decodeBase64Payload(base64);
                Context ctx = getContext();
                String savedPath;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = ctx.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + File.separator + "solv");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new IOException("MediaStore failed to allocate image URI");
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) throw new IOException("Could not open MediaStore output stream");
                        out.write(bytes);
                        out.flush();
                    } catch (IOException writeErr) {
                        try {
                            resolver.delete(uri, null, null);
                        } catch (Exception ignored) {}
                        throw writeErr;
                    }
                    values.clear();
                    values.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    savedPath = "Pictures/solv/" + fileName;
                } else {
                    File dir = ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES);
                    if (dir == null) dir = ctx.getCacheDir();
                    File solvDir = new File(dir, "solv");
                    if (!solvDir.exists() && !solvDir.mkdirs()) {
                        throw new IOException("Could not create pictures directory");
                    }
                    File outFile = new File(solvDir, fileName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    MediaScannerConnection.scanFile(ctx, new String[] { outFile.getAbsolutePath() }, new String[] { mimeType }, null);
                    savedPath = outFile.getAbsolutePath();
                }

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("path", savedPath);
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "saveImageToGallery failed", e);
                call.reject("Failed to save image: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void shareImage(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName", "solv_receipt.png"), ".png");
        String mimeType = call.getString("mimeType", "image/png");
        String title = call.getString("title", "solv");
        String text = call.getString("text");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing base64 image payload");
            return;
        }

        executor.execute(() -> {
            try {
                byte[] bytes = decodeBase64Payload(base64);
                Context ctx = getContext();
                File file = writeTempShareFile(ctx, fileName, bytes);
                Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);

                Intent sendIntent = new Intent(Intent.ACTION_SEND);
                sendIntent.setType(mimeType);
                sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
                if (title != null && !title.isEmpty()) {
                    sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
                }
                if (text != null && !text.isEmpty()) {
                    sendIntent.putExtra(Intent.EXTRA_TEXT, text);
                }
                sendIntent.setClipData(ClipData.newUri(ctx.getContentResolver(), title != null ? title : "solv", uri));
                sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);

                Intent chooser = Intent.createChooser(sendIntent, title != null ? title : "Share");
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);

                launchIntentOnUiThread(chooser);
                JSObject ret = new JSObject();
                ret.put("shared", true);
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "shareImage failed", e);
                call.reject("Failed to share image: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void shareText(PluginCall call) {
        String title = call.getString("title", "solv");
        String text = call.getString("text", "");
        String url = call.getString("url", "");

        StringBuilder body = new StringBuilder();
        if (text != null && !text.trim().isEmpty()) {
            body.append(text.trim());
        }
        if (url != null && !url.trim().isEmpty()) {
            if (body.length() > 0) body.append("\n");
            body.append(url.trim());
        }

        if (body.length() == 0) {
            call.reject("Nothing to share");
            return;
        }

        try {
            Intent sendIntent = new Intent(Intent.ACTION_SEND);
            sendIntent.setType("text/plain");
            if (title != null && !title.isEmpty()) {
                sendIntent.putExtra(Intent.EXTRA_SUBJECT, title);
            }
            sendIntent.putExtra(Intent.EXTRA_TEXT, body.toString());

            Intent chooser = Intent.createChooser(sendIntent, title != null ? title : "Share");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchIntentOnUiThread(chooser);

            JSObject ret = new JSObject();
            ret.put("shared", true);
            call.resolve(ret);
        } catch (Exception e) {
            Logger.error(TAG, "shareText failed", e);
            call.reject("Failed to share text: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void copyImageToClipboard(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName", "solv_receipt.png"), ".png");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing base64 image payload");
            return;
        }

        executor.execute(() -> {
            try {
                byte[] bytes = decodeBase64Payload(base64);
                Context ctx = getContext();
                File file = writeTempShareFile(ctx, fileName, bytes);
                Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);

                Activity act = getActivity();
                Runnable copyTask = () -> {
                    try {
                        ClipboardManager clipboard = (ClipboardManager) ctx.getSystemService(Context.CLIPBOARD_SERVICE);
                        if (clipboard == null) {
                            call.reject("Clipboard service unavailable");
                            return;
                        }
                        ClipData clip = ClipData.newUri(ctx.getContentResolver(), "solv receipt", uri);
                        clipboard.setPrimaryClip(clip);
                        JSObject ret = new JSObject();
                        ret.put("copied", true);
                        call.resolve(ret);
                    } catch (Exception ex) {
                        Logger.error(TAG, "copyImageToClipboard UI write failed", ex);
                        call.reject("Failed to copy image: " + ex.getMessage(), ex);
                    }
                };

                if (act != null) {
                    act.runOnUiThread(copyTask);
                } else {
                    copyTask.run();
                }
            } catch (Exception e) {
                Logger.error(TAG, "copyImageToClipboard failed", e);
                call.reject("Failed to prepare image for clipboard: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void saveFileToDownloads(PluginCall call) {
        String base64 = call.getString("base64");
        String fileName = sanitizeFileName(call.getString("fileName", "solv_backup.json"), ".json");
        String mimeType = call.getString("mimeType", "application/json");

        if (base64 == null || base64.isEmpty()) {
            call.reject("Missing base64 file payload");
            return;
        }

        executor.execute(() -> {
            try {
                byte[] bytes = decodeBase64Payload(base64);
                Context ctx = getContext();
                String savedPath;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = ctx.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Downloads.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Downloads.MIME_TYPE, mimeType);
                    values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + File.separator + "solv");
                    values.put(MediaStore.Downloads.IS_PENDING, 1);

                    Uri uri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                    if (uri == null) {
                        throw new IOException("MediaStore failed to allocate download URI");
                    }
                    try (OutputStream out = resolver.openOutputStream(uri)) {
                        if (out == null) throw new IOException("Could not open MediaStore download stream");
                        out.write(bytes);
                        out.flush();
                    } catch (IOException writeErr) {
                        try {
                            resolver.delete(uri, null, null);
                        } catch (Exception ignored) {}
                        throw writeErr;
                    }
                    values.clear();
                    values.put(MediaStore.Downloads.IS_PENDING, 0);
                    resolver.update(uri, values, null, null);
                    savedPath = "Downloads/solv/" + fileName;
                } else {
                    File file = writeTempShareFile(ctx, fileName, bytes);
                    Uri uri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", file);
                    Intent sendIntent = new Intent(Intent.ACTION_SEND);
                    sendIntent.setType(mimeType);
                    sendIntent.putExtra(Intent.EXTRA_STREAM, uri);
                    sendIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    Intent chooser = Intent.createChooser(sendIntent, fileName);
                    chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    launchIntentOnUiThread(chooser);
                    savedPath = file.getAbsolutePath();
                }

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("path", savedPath);
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "saveFileToDownloads failed", e);
                call.reject("Failed to save file: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            call.reject("Invalid external URL");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchIntentOnUiThread(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            Logger.error(TAG, "openExternalUrl failed", e);
            call.reject("Failed to open URL: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void setSystemBarsTheme(PluginCall call) {
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", true));
        Activity act = getActivity();
        if (act == null) {
            call.resolve();
            return;
        }
        act.runOnUiThread(() -> {
            try {
                Window window = act.getWindow();
                View decor = window.getDecorView();
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
                if (controller != null) {
                    // Light bars = dark icons (used when app theme is light)
                    controller.setAppearanceLightStatusBars(!isDark);
                    controller.setAppearanceLightNavigationBars(!isDark);
                }
            } catch (Exception e) {
                Logger.warn(TAG, "setSystemBarsTheme failed: " + e.getMessage());
            }
            call.resolve();
        });
    }

    private void launchIntentOnUiThread(Intent intent) {
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> act.startActivity(intent));
        } else {
            getContext().startActivity(intent);
        }
    }

    private static byte[] decodeBase64Payload(String raw) {
        int commaIdx = raw.indexOf(',');
        String clean = commaIdx >= 0 ? raw.substring(commaIdx + 1) : raw;
        return Base64.decode(clean, Base64.DEFAULT);
    }

    private static String sanitizeFileName(String raw, String fallbackExt) {
        String name = (raw == null ? "" : raw).trim().replaceAll("[^a-zA-Z0-9._\\-\\u0600-\\u06FF]", "_");
        if (name.isEmpty() || name.equals(".") || name.equals("..")) {
            name = "solv_" + System.currentTimeMillis() + fallbackExt;
        }
        if (!name.contains(".")) {
            name = name + fallbackExt;
        }
        return name;
    }

    private static File writeTempShareFile(Context ctx, String fileName, byte[] bytes) throws IOException {
        File shareDir = new File(ctx.getCacheDir(), "shared_receipts");
        if (!shareDir.exists() && !shareDir.mkdirs()) {
            throw new IOException("Could not create shared_receipts cache directory");
        }
        pruneOldFiles(shareDir);
        File outFile = new File(shareDir, System.currentTimeMillis() + "_" + fileName);
        try (FileOutputStream fos = new FileOutputStream(outFile)) {
            fos.write(bytes);
            fos.flush();
        }
        return outFile;
    }

    private static void pruneOldFiles(File dir) {
        File[] files = dir.listFiles();
        if (files == null || files.length <= MAX_CACHED_SHARE_FILES) return;
        Arrays.sort(files, Comparator.comparingLong(File::lastModified).reversed());
        for (int i = MAX_CACHED_SHARE_FILES; i < files.length; i++) {
            //noinspection ResultOfMethodCallIgnored
            files[i].delete();
        }
    }
}
