package com.solv.app;

import android.app.Notification;
import android.content.Context;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.os.Bundle;
import android.provider.Settings;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;
import com.getcapacitor.Logger;
import org.json.JSONObject;

/**
 * Captures incoming financial app notifications (InstaPay, Vodafone Cash, banking apps, etc.)
 * ONLY when the user explicitly grants Android Notification Access and enables notification reading in solv.
 */
public class SolvNotificationListenerService extends NotificationListenerService {

    private static final String TAG = "SolvNotifListener";

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null) return;
        try {
            String pkg = sbn.getPackageName();
            if (pkg == null || pkg.isEmpty()) return;
            // Never capture solv's own notifications or core Android system UI noise
            if (pkg.equals(getPackageName())
                || pkg.startsWith("com.solv.app")
                || pkg.equals("android")
                || pkg.equals("com.android.systemui")) {
                return;
            }

            Notification notif = sbn.getNotification();
            if (notif == null) return;
            // Skip ongoing notifications (music players, calls, download progress bars) & group summaries
            if ((notif.flags & Notification.FLAG_ONGOING_EVENT) != 0) return;
            if ((notif.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;

            Context ctx = getApplicationContext();
            SolvSmsNativeStore.Config cfg = SolvSmsNativeStore.loadConfig(ctx);
            if (!cfg.notificationsEnabled || "off".equals(cfg.autoProcessMode)) {
                return;
            }

            Bundle extras = notif.extras;
            if (extras == null) return;

            CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
            CharSequence bigTextCs = extras.getCharSequence(Notification.EXTRA_BIG_TEXT);
            CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);

            String title = titleCs != null ? titleCs.toString().trim() : "";
            String body = bigTextCs != null && bigTextCs.length() > 0
                ? bigTextCs.toString().trim()
                : (textCs != null ? textCs.toString().trim() : "");

            if (body.length() < 6) return;

            String appLabel = resolveAppLabel(ctx, pkg);
            String sender = !title.isEmpty() ? title : appLabel;
            if (!appLabel.isEmpty() && !sender.toLowerCase().contains(appLabel.toLowerCase())) {
                sender = appLabel + " · " + sender;
            }

            if ("watched_only".equals(cfg.autoProcessMode)) {
                if (!SolvSmsNativeStore.matchesWatchedSenders(sender, body, pkg, cfg.watchedSenders)) {
                    return;
                }
            }

            SolvSmsNativeStore.FinancialPreview preview = SolvSmsNativeStore.parseFinancialPreview(sender, body);
            if ("all_financial".equals(cfg.autoProcessMode) && !preview.isFinancial) {
                if (!SolvSmsNativeStore.matchesWatchedSenders(sender, body, pkg, cfg.watchedSenders)) {
                    return;
                }
            }

            long postedAt = sbn.getPostTime() > 0 ? sbn.getPostTime() : System.currentTimeMillis();
            JSONObject enqueued = SolvSmsNativeStore.enqueueIncoming(
                ctx,
                sender,
                body,
                postedAt,
                "native_notification",
                pkg,
                preview
            );
            if (enqueued == null) return;

            boolean deliveredForeground = SolvSmsPlugin.emitIncomingToJs(enqueued);
            if (!deliveredForeground && preview.isFinancial && cfg.overlayEnabled && Settings.canDrawOverlays(ctx)) {
                SolvOverlayService.showForMessage(ctx, enqueued);
            }
        } catch (Exception e) {
            Logger.error(TAG, "Error processing notification", e);
        }
    }

    private static String resolveAppLabel(Context ctx, String pkg) {
        try {
            PackageManager pm = ctx.getPackageManager();
            ApplicationInfo info = pm.getApplicationInfo(pkg, 0);
            CharSequence label = pm.getApplicationLabel(info);
            return label != null ? label.toString().trim() : pkg;
        } catch (Exception e) {
            return pkg;
        }
    }
}
