package com.solv.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.provider.Settings;
import android.provider.Telephony;
import android.telephony.SmsMessage;
import com.getcapacitor.Logger;
import java.util.LinkedHashMap;
import java.util.Map;
import org.json.JSONObject;

/**
 * Receives real-time incoming Android SMS broadcasts when the user has enabled native SMS reading.
 * Enqueues financial/watched messages and triggers either the foreground Capacitor listener or
 * the opt-in Truecaller-style floating overlay card when solv is in the background.
 */
public class SolvSmsReceiver extends BroadcastReceiver {

    private static final String TAG = "SolvSmsReceiver";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!Telephony.Sms.Intents.SMS_RECEIVED_ACTION.equals(intent.getAction())) return;

        try {
            SolvSmsNativeStore.Config cfg = SolvSmsNativeStore.loadConfig(context);
            if (!cfg.smsEnabled || "off".equals(cfg.autoProcessMode)) {
                return;
            }

            SmsMessage[] parts = Telephony.Sms.Intents.getMessagesFromIntent(intent);
            if (parts == null || parts.length == 0) return;

            // Reassemble multi-part SMS by sender address
            Map<String, StringBuilder> groupedBodies = new LinkedHashMap<>();
            Map<String, Long> groupedTimestamps = new LinkedHashMap<>();
            for (SmsMessage msg : parts) {
                if (msg == null) continue;
                String addr = msg.getDisplayOriginatingAddress();
                if (addr == null || addr.trim().isEmpty()) {
                    addr = msg.getOriginatingAddress();
                }
                if (addr == null || addr.trim().isEmpty()) {
                    addr = "SMS";
                }
                String body = msg.getDisplayMessageBody();
                if (body == null) body = msg.getMessageBody();
                if (body == null) continue;

                StringBuilder sb = groupedBodies.get(addr);
                if (sb == null) {
                    sb = new StringBuilder();
                    groupedBodies.put(addr, sb);
                    long ts = msg.getTimestampMillis();
                    groupedTimestamps.put(addr, ts > 0 ? ts : System.currentTimeMillis());
                }
                sb.append(body);
            }

            for (Map.Entry<String, StringBuilder> entry : groupedBodies.entrySet()) {
                String sender = entry.getKey();
                String fullBody = entry.getValue().toString().trim();
                long receivedAt = groupedTimestamps.containsKey(sender)
                    ? groupedTimestamps.get(sender)
                    : System.currentTimeMillis();

                if ("watched_only".equals(cfg.autoProcessMode)) {
                    if (!SolvSmsNativeStore.matchesWatchedSenders(sender, fullBody, null, cfg.watchedSenders)) {
                        continue;
                    }
                }

                SolvSmsNativeStore.FinancialPreview preview = SolvSmsNativeStore.parseFinancialPreview(sender, fullBody);
                if ("all_financial".equals(cfg.autoProcessMode) && !preview.isFinancial) {
                    // Also allow explicitly watched senders even if heuristic missed an unusual bank template
                    if (!SolvSmsNativeStore.matchesWatchedSenders(sender, fullBody, null, cfg.watchedSenders)) {
                        continue;
                    }
                }

                JSONObject enqueued = SolvSmsNativeStore.enqueueIncoming(
                    context,
                    sender,
                    fullBody,
                    receivedAt,
                    "native_sms",
                    null,
                    preview
                );
                if (enqueued == null) continue;

                boolean deliveredForeground = SolvSmsPlugin.emitIncomingToJs(enqueued);
                if (!deliveredForeground && preview.isFinancial && cfg.overlayEnabled && Settings.canDrawOverlays(context)) {
                    SolvOverlayService.showForMessage(context, enqueued);
                }
            }
        } catch (Exception e) {
            Logger.error(TAG, "Failed handling incoming SMS", e);
        }
    }
}
