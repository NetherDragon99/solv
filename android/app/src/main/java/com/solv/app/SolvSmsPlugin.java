package com.solv.app;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import android.provider.Telephony;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Logger;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(
    name = "SolvSms",
    permissions = {
        @Permission(
            alias = "sms",
            strings = { Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_SMS }
        )
    }
)
public class SolvSmsPlugin extends Plugin {

    private static final String TAG = "SolvSms";
    private static volatile WeakReference<SolvSmsPlugin> activeInstance = new WeakReference<>(null);
    private static volatile boolean isAppForeground = false;
    private static volatile String pendingOpenMessageId = null;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        isAppForeground = true;
    }

    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        activeInstance = new WeakReference<>(this);
        isAppForeground = true;
    }

    @Override
    protected void handleOnPause() {
        isAppForeground = false;
        super.handleOnPause();
    }

    @Override
    protected void handleOnDestroy() {
        isAppForeground = false;
        executor.shutdownNow();
        super.handleOnDestroy();
    }

    /**
     * Emits a real-time captured SMS/notification to the running WebView if solv is in the foreground.
     * Returns true if delivered directly to the foreground JS listener (suppressing the external overlay).
     */
    public static boolean emitIncomingToJs(JSONObject item) {
        if (!isAppForeground || item == null) return false;
        SolvSmsPlugin plugin = activeInstance.get();
        if (plugin == null) return false;
        try {
            JSObject payload = JSObject.fromJSONObject(item);
            plugin.notifyListeners("nativeSmsCaptured", payload);
            return true;
        } catch (Exception e) {
            Logger.warn(TAG, "emitIncomingToJs failed: " + e.getMessage());
            return false;
        }
    }

    /**
     * Called by MainActivity when launched from SolvOverlayService's "Edit in solv" button.
     */
    public static void notifyOpenEditMessage(String messageId) {
        if (messageId == null || messageId.trim().isEmpty()) return;
        pendingOpenMessageId = messageId.trim();
        SolvSmsPlugin plugin = activeInstance.get();
        if (plugin != null) {
            JSObject data = new JSObject();
            data.put("messageId", pendingOpenMessageId);
            plugin.notifyListeners("nativeSmsOpenEdit", data);
        }
    }

    @PluginMethod
    public void getPendingOpenMessageId(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("messageId", pendingOpenMessageId);
        pendingOpenMessageId = null;
        call.resolve(ret);
    }

    @PluginMethod
    public void getPermissionsStatus(PluginCall call) {
        call.resolve(buildPermissionsStatusObject());
    }

    @PluginMethod
    public void requestSmsPermissions(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            call.resolve(buildPermissionsStatusObject());
            return;
        }
        requestPermissionForAlias("sms", call, "smsPermissionCallback");
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        call.resolve(buildPermissionsStatusObject());
    }

    @PluginMethod
    public void openNotificationListenerSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchIntent(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not open Notification Access settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void openOverlayPermissionSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                Uri.parse("package:" + getContext().getPackageName())
            );
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            launchIntent(intent);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Could not open Overlay settings: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void getConfig(PluginCall call) {
        SolvSmsNativeStore.Config cfg = SolvSmsNativeStore.loadConfig(getContext());
        JSObject ret = new JSObject();
        ret.put("smsEnabled", cfg.smsEnabled);
        ret.put("notificationsEnabled", cfg.notificationsEnabled);
        ret.put("autoProcessMode", cfg.autoProcessMode);
        ret.put("overlayEnabled", cfg.overlayEnabled);
        ret.put("language", cfg.language);
        ret.put("currency", cfg.currency);
        JSArray watched = new JSArray();
        for (String s : cfg.watchedSenders) watched.put(s);
        ret.put("watchedSenders", watched);
        call.resolve(ret);
    }

    @PluginMethod
    public void updateConfig(PluginCall call) {
        try {
            SolvSmsNativeStore.Config cur = SolvSmsNativeStore.loadConfig(getContext());
            if (call.hasOption("smsEnabled")) {
                cur.smsEnabled = Boolean.TRUE.equals(call.getBoolean("smsEnabled"));
            }
            if (call.hasOption("notificationsEnabled")) {
                cur.notificationsEnabled = Boolean.TRUE.equals(call.getBoolean("notificationsEnabled"));
            }
            if (call.hasOption("autoProcessMode")) {
                String mode = call.getString("autoProcessMode", cur.autoProcessMode);
                if ("all_financial".equals(mode) || "watched_only".equals(mode) || "off".equals(mode)) {
                    cur.autoProcessMode = mode;
                }
            }
            if (call.hasOption("overlayEnabled")) {
                cur.overlayEnabled = Boolean.TRUE.equals(call.getBoolean("overlayEnabled"));
            }
            if (call.hasOption("language")) {
                cur.language = call.getString("language", cur.language);
            }
            if (call.hasOption("currency")) {
                cur.currency = call.getString("currency", cur.currency);
            }
            if (call.hasOption("watchedSenders")) {
                JSArray arr = call.getArray("watchedSenders");
                List<String> nextWatched = new ArrayList<>();
                if (arr != null) {
                    for (int i = 0; i < arr.length(); i++) {
                        String val = arr.optString(i, "").trim();
                        if (!val.isEmpty()) nextWatched.add(val);
                    }
                }
                cur.watchedSenders = nextWatched;
            }
            SolvSmsNativeStore.saveConfig(getContext(), cur);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed updating SMS config: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void listSenders(PluginCall call) {
        if (!hasRuntimePermission(Manifest.permission.READ_SMS)) {
            JSObject ret = new JSObject();
            ret.put("senders", new JSArray());
            ret.put("permissionMissing", true);
            call.resolve(ret);
            return;
        }
        Integer rawLimitDays = call.getInt("limitDays", 30);
        int limitDays = rawLimitDays != null ? rawLimitDays : 30;
        long sinceMs = limitDays > 0 ? (System.currentTimeMillis() - (limitDays * 86_400_000L)) : 0L;

        executor.execute(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                String selection = sinceMs > 0 ? Telephony.Sms.DATE + " >= ?" : null;
                String[] selArgs = sinceMs > 0 ? new String[] { String.valueOf(sinceMs) } : null;
                Map<String, JSObject> senderMap = new LinkedHashMap<>();
                Map<String, Integer> counts = new LinkedHashMap<>();

                try (Cursor cursor = cr.query(
                    Telephony.Sms.Inbox.CONTENT_URI,
                    new String[] { Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE },
                    selection,
                    selArgs,
                    Telephony.Sms.DATE + " DESC"
                )) {
                    if (cursor != null) {
                        int addrIdx = cursor.getColumnIndex(Telephony.Sms.ADDRESS);
                        int bodyIdx = cursor.getColumnIndex(Telephony.Sms.BODY);
                        int dateIdx = cursor.getColumnIndex(Telephony.Sms.DATE);
                        int scanned = 0;
                        while (cursor.moveToNext() && scanned < 600) {
                            scanned++;
                            String addr = addrIdx >= 0 ? cursor.getString(addrIdx) : null;
                            String body = bodyIdx >= 0 ? cursor.getString(bodyIdx) : "";
                            long date = dateIdx >= 0 ? cursor.getLong(dateIdx) : System.currentTimeMillis();
                            if (addr == null || addr.trim().isEmpty()) continue;
                            String cleanAddr = addr.trim();
                            String key = cleanAddr.toLowerCase(Locale.ROOT);
                            counts.put(key, (counts.containsKey(key) ? counts.get(key) : 0) + 1);
                            if (!senderMap.containsKey(key)) {
                                JSObject obj = new JSObject();
                                obj.put("sender", cleanAddr);
                                obj.put("lastReceivedAt", date);
                                obj.put("preview", body != null ? body.trim().substring(0, Math.min(body.trim().length(), 100)) : "");
                                senderMap.put(key, obj);
                            }
                        }
                    }
                }

                JSArray out = new JSArray();
                for (Map.Entry<String, JSObject> e : senderMap.entrySet()) {
                    JSObject obj = e.getValue();
                    obj.put("count", counts.containsKey(e.getKey()) ? counts.get(e.getKey()) : 1);
                    out.put(obj);
                }
                JSObject ret = new JSObject();
                ret.put("senders", out);
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "listSenders failed", e);
                call.reject("Failed to list SMS senders: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void readRecentMessages(PluginCall call) {
        if (!hasRuntimePermission(Manifest.permission.READ_SMS)) {
            JSObject ret = new JSObject();
            ret.put("messages", new JSArray());
            ret.put("permissionMissing", true);
            call.resolve(ret);
            return;
        }
        Long rawSince = call.getLong("sinceMs", 0L);
        long sinceMs = rawSince != null ? rawSince : 0L;
        Integer rawLimit = call.getInt("limit", 80);
        int limit = Math.max(1, Math.min(250, rawLimit != null ? rawLimit : 80));
        JSArray sendersArr = call.getArray("senders");
        List<String> filterSenders = new ArrayList<>();
        if (sendersArr != null) {
            for (int i = 0; i < sendersArr.length(); i++) {
                String s = sendersArr.optString(i, "").trim().toLowerCase(Locale.ROOT);
                if (!s.isEmpty()) filterSenders.add(s);
            }
        }

        executor.execute(() -> {
            try {
                ContentResolver cr = getContext().getContentResolver();
                String selection = sinceMs > 0 ? Telephony.Sms.DATE + " >= ?" : null;
                String[] selArgs = sinceMs > 0 ? new String[] { String.valueOf(sinceMs) } : null;
                JSArray out = new JSArray();

                try (Cursor cursor = cr.query(
                    Telephony.Sms.Inbox.CONTENT_URI,
                    new String[] { Telephony.Sms._ID, Telephony.Sms.ADDRESS, Telephony.Sms.BODY, Telephony.Sms.DATE },
                    selection,
                    selArgs,
                    Telephony.Sms.DATE + " DESC"
                )) {
                    if (cursor != null) {
                        int idIdx = cursor.getColumnIndex(Telephony.Sms._ID);
                        int addrIdx = cursor.getColumnIndex(Telephony.Sms.ADDRESS);
                        int bodyIdx = cursor.getColumnIndex(Telephony.Sms.BODY);
                        int dateIdx = cursor.getColumnIndex(Telephony.Sms.DATE);

                        while (cursor.moveToNext() && out.length() < limit) {
                            String rawId = idIdx >= 0 ? cursor.getString(idIdx) : String.valueOf(out.length());
                            String addr = addrIdx >= 0 ? cursor.getString(addrIdx) : "SMS";
                            String body = bodyIdx >= 0 ? cursor.getString(bodyIdx) : "";
                            long date = dateIdx >= 0 ? cursor.getLong(dateIdx) : System.currentTimeMillis();
                            if (body == null || body.trim().isEmpty()) continue;

                            String cleanAddr = (addr != null && !addr.trim().isEmpty()) ? addr.trim() : "SMS";
                            if (!filterSenders.isEmpty()) {
                                String lowerAddr = cleanAddr.toLowerCase(Locale.ROOT);
                                boolean match = false;
                                for (String fs : filterSenders) {
                                    if (lowerAddr.contains(fs)) {
                                        match = true;
                                        break;
                                    }
                                }
                                if (!match) continue;
                            }

                            JSObject item = new JSObject();
                            item.put("id", "android_sms_" + rawId);
                            item.put("sender", cleanAddr);
                            item.put("body", body.trim());
                            item.put("receivedAt", date);
                            item.put("source", "native_sms");
                            out.put(item);
                        }
                    }
                }

                JSObject ret = new JSObject();
                ret.put("messages", out);
                call.resolve(ret);
            } catch (Exception e) {
                Logger.error(TAG, "readRecentMessages failed", e);
                call.reject("Failed to read SMS inbox: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void drainQueue(PluginCall call) {
        try {
            JSONArray raw = SolvSmsNativeStore.drainQueue(getContext());
            JSArray out = new JSArray();
            for (int i = 0; i < raw.length(); i++) {
                JSONObject obj = raw.optJSONObject(i);
                if (obj != null) {
                    out.put(JSObject.fromJSONObject(obj));
                }
            }
            JSObject ret = new JSObject();
            ret.put("messages", out);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed draining SMS queue: " + e.getMessage(), e);
        }
    }

    @PluginMethod
    public void testOverlay(PluginCall call) {
        Context ctx = getContext();
        if (!Settings.canDrawOverlays(ctx)) {
            call.reject("Overlay permission not granted");
            return;
        }
        try {
            SolvSmsNativeStore.Config cfg = SolvSmsNativeStore.loadConfig(ctx);
            boolean isAr = !"en".equalsIgnoreCase(cfg.language);
            JSONObject sample = new JSONObject();
            sample.put("id", "preview_" + System.currentTimeMillis());
            sample.put("sender", "InstaPay");
            sample.put(
                "body",
                isAr
                    ? "تم خصم مبلغ 185 جنيه من حسابك في عملية شراء لدى كارفور — هذه معاينة للنافذة العائمة."
                    : "EGP 185.00 debited from your account at Carrefour — preview of the floating overlay."
            );
            sample.put("receivedAt", System.currentTimeMillis());
            sample.put("source", "native_notification");
            sample.put("isFinancial", true);
            sample.put("parsedAmount", 185.0);
            sample.put("parsedType", "expense");
            sample.put("isPreview", true);
            SolvOverlayService.showForMessage(ctx, sample);
            JSObject ret = new JSObject();
            ret.put("shown", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed showing test overlay: " + e.getMessage(), e);
        }
    }

    private JSObject buildPermissionsStatusObject() {
        Context ctx = getContext();
        boolean smsRead = hasRuntimePermission(Manifest.permission.READ_SMS);
        boolean smsReceive = hasRuntimePermission(Manifest.permission.RECEIVE_SMS);
        boolean notifListener = isNotificationListenerEnabled(ctx);
        boolean overlay = Settings.canDrawOverlays(ctx);
        boolean postNotifications = Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU
            || hasRuntimePermission(Manifest.permission.POST_NOTIFICATIONS);

        JSObject ret = new JSObject();
        ret.put("smsRead", smsRead);
        ret.put("smsReceive", smsReceive);
        ret.put("notificationListener", notifListener);
        ret.put("overlay", overlay);
        ret.put("postNotifications", postNotifications);
        return ret;
    }

    private boolean hasRuntimePermission(String perm) {
        return ContextCompat.checkSelfPermission(getContext(), perm) == PackageManager.PERMISSION_GRANTED;
    }

    private static boolean isNotificationListenerEnabled(Context ctx) {
        try {
            String flat = Settings.Secure.getString(ctx.getContentResolver(), "enabled_notification_listeners");
            if (flat == null || flat.isEmpty()) return false;
            String expected = new ComponentName(ctx, SolvNotificationListenerService.class).flattenToString();
            String pkgPrefix = ctx.getPackageName() + "/";
            for (String part : flat.split(":")) {
                if (part.equals(expected) || (part.startsWith(pkgPrefix) && part.contains("SolvNotificationListenerService"))) {
                    return true;
                }
            }
            return false;
        } catch (Exception e) {
            return false;
        }
    }

    private void launchIntent(Intent intent) {
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> act.startActivity(intent));
        } else {
            getContext().startActivity(intent);
        }
    }
}
