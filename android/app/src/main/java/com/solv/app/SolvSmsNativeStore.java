package com.solv.app;

import android.content.Context;
import android.content.SharedPreferences;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Thread-safe native SharedPreferences store + lightweight on-device financial SMS/notification parser.
 * Shared across SolvSmsPlugin, SolvSmsReceiver, SolvNotificationListenerService, and SolvOverlayService.
 */
public final class SolvSmsNativeStore {

    private static final String PREFS_NAME = "SolvSmsNativePrefs";
    private static final String KEY_SMS_ENABLED = "sms_enabled";
    private static final String KEY_NOTIF_ENABLED = "notif_enabled";
    private static final String KEY_AUTO_MODE = "auto_mode"; // "all_financial" | "watched_only" | "off"
    private static final String KEY_OVERLAY_ENABLED = "overlay_enabled";
    private static final String KEY_WATCHED_SENDERS = "watched_senders";
    private static final String KEY_LANGUAGE = "language";
    private static final String KEY_CURRENCY = "currency";
    private static final String KEY_QUEUE = "incoming_queue_v1";
    private static final String KEY_RECENT_DEDUP = "recent_dedup_v1";
    private static final int MAX_QUEUE_SIZE = 120;
    private static final long DEDUP_WINDOW_MS = 90_000L;

    private static final Object LOCK = new Object();

    private static final Pattern OTP_PATTERN = Pattern.compile(
        "(?i)\\b(otp|verification\\s*code|passcode|security\\s*code|one[\\s-]?time|pin\\s*code|3ds|cvv)\\b|"
            + "(رمز\\s*التحقق|كود\\s*التحقق|كود\\s*التفعيل|كلمة\\s*السر\\s*لمرة|الرقم\\s*السري\\s*المؤقت|كود\\s*التأكيد|لا\\s*تشارك\\s*الرمز)"
    );

    private static final Pattern PROMO_PATTERN = Pattern.compile(
        "(?i)\\b(win\\s+up\\s+to|cashback\\s+offer|discount\\s+code|promo\\s*code|subscribe\\s+now|limited\\s+offer|apply\\s+now)\\b|"
            + "(عرض\\s*خاص|كاش\\s*باك\\s*يصل|خصم\\s*يصل|اشترك\\s*الآن|كود\\s*الخصم|اكسب\\s*مع)"
    );

    private static final Pattern FINANCIAL_SIGNAL = Pattern.compile(
        "(?i)\\b(egp|usd|sar|aed|eur|gbp|le|l\\.e|debited|credited|spent|purchase|paid|payment|transfer|transferred|withdraw|withdrawn|deposit|deposited|received|sent|instapay|vodafone\\s*cash|orange\\s*cash|etisalat\\s*cash|fawry|valu|cib|nbe|qnb|banque\\s*misr|alexbank|pos|atm|card\\s*ending)\\b|"
            + "(جنيه|ج\\.م|جم|ريال|درهم|دولار|تم\\s*خصم|تم\\s*سحب|تم\\s*تحويل|تم\\s*إيداع|تم\\s*ايداع|تم\\s*استلام|تم\\s*دفع|عملية\\s*شراء|شراء\\s*بمبلغ|خصم\\s*مبلغ|تحويل\\s*بمبلغ|إنستاباي|انستاباي|فودافون\\s*كاش|أورنج\\s*كاش|اتصالات\\s*كاش|فوري|محفظة|رصيدك\\s*الحالي|الرصيد\\s*المتاح)"
    );

    private static final Pattern INCOME_SIGNAL = Pattern.compile(
        "(?i)\\b(credited|deposited|deposit|received|incoming|salary|refund|refunded|cashback\\s+credited)\\b|"
            + "(تم\\s*إيداع|تم\\s*ايداع|تم\\s*استلام|تم\\s*إضافة|تم\\s*اضافة|استلمت|تم\\s*تحويل\\s*إليك|تم\\s*تحويل\\s*اليك|وارد|راتب|استرداد)"
    );

    private static final Pattern TRANSFER_SIGNAL = Pattern.compile(
        "(?i)\\b(transfer|transferred|instapay|sent\\s+to|wallet\\s+transfer)\\b|"
            + "(تم\\s*تحويل|تحويل\\s*مبلغ|تحويل\\s*بمبلغ|إنستاباي|انستاباي|حولت)"
    );

    private static final Pattern AMOUNT_WITH_CURRENCY = Pattern.compile(
        "(?i)(?:egp|le|l\\.e\\.?|usd|sar|aed|eur|gbp|£|\\$|ج\\.م\\.?|جم|جنيه|ريال|درهم)\\s*([0-9][0-9,]*(?:\\.[0-9]{1,2})?)|"
            + "([0-9][0-9,]*(?:\\.[0-9]{1,2})?)\\s*(?:egp|le|l\\.e\\.?|usd|sar|aed|eur|gbp|£|\\$|ج\\.م\\.?|جم|جنيه|ريال|درهم)"
    );

    private static final Pattern AMOUNT_AFTER_KEYWORD = Pattern.compile(
        "(?i)(?:amount|of|for|debited|credited|paid|spent|withdrawn|transferred|بمبلغ|مبلغ|خصم|سحب|إيداع|ايداع|تحويل|شراء|دفع|قيمة)[:\\s]+([0-9][0-9,]*(?:\\.[0-9]{1,2})?)"
    );

    private SolvSmsNativeStore() {}

    public static final class Config {
        public boolean smsEnabled;
        public boolean notificationsEnabled;
        public String autoProcessMode; // "all_financial" | "watched_only" | "off"
        public boolean overlayEnabled;
        public List<String> watchedSenders;
        public String language;
        public String currency;
    }

    public static final class FinancialPreview {
        public boolean isFinancial;
        public String txType; // "expense" | "income" | "transfer"
        public double amount;
    }

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static Config loadConfig(Context ctx) {
        synchronized (LOCK) {
            SharedPreferences p = prefs(ctx);
            Config c = new Config();
            c.smsEnabled = p.getBoolean(KEY_SMS_ENABLED, false);
            c.notificationsEnabled = p.getBoolean(KEY_NOTIF_ENABLED, false);
            c.autoProcessMode = p.getString(KEY_AUTO_MODE, "all_financial");
            if (c.autoProcessMode == null || c.autoProcessMode.isEmpty()) {
                c.autoProcessMode = "all_financial";
            }
            c.overlayEnabled = p.getBoolean(KEY_OVERLAY_ENABLED, false);
            c.language = p.getString(KEY_LANGUAGE, "ar");
            c.currency = p.getString(KEY_CURRENCY, "£");
            c.watchedSenders = new ArrayList<>();
            try {
                JSONArray arr = new JSONArray(p.getString(KEY_WATCHED_SENDERS, "[]"));
                for (int i = 0; i < arr.length(); i++) {
                    String s = arr.optString(i, "").trim();
                    if (!s.isEmpty()) c.watchedSenders.add(s);
                }
            } catch (Exception ignored) {}
            return c;
        }
    }

    public static void saveConfig(Context ctx, Config c) {
        synchronized (LOCK) {
            JSONArray arr = new JSONArray();
            if (c.watchedSenders != null) {
                for (String s : c.watchedSenders) {
                    if (s != null && !s.trim().isEmpty()) {
                        arr.put(s.trim());
                    }
                }
            }
            prefs(ctx)
                .edit()
                .putBoolean(KEY_SMS_ENABLED, c.smsEnabled)
                .putBoolean(KEY_NOTIF_ENABLED, c.notificationsEnabled)
                .putString(KEY_AUTO_MODE, c.autoProcessMode != null ? c.autoProcessMode : "all_financial")
                .putBoolean(KEY_OVERLAY_ENABLED, c.overlayEnabled)
                .putString(KEY_WATCHED_SENDERS, arr.toString())
                .putString(KEY_LANGUAGE, c.language != null ? c.language : "ar")
                .putString(KEY_CURRENCY, c.currency != null ? c.currency : "£")
                .apply();
        }
    }

    public static boolean matchesWatchedSenders(String sender, String body, String packageName, List<String> watched) {
        if (watched == null || watched.isEmpty()) return false;
        String hay = ((sender != null ? sender : "") + " " + (packageName != null ? packageName : "") + " " + (body != null ? body : ""))
            .toLowerCase(Locale.ROOT);
        for (String w : watched) {
            String pat = w.trim().toLowerCase(Locale.ROOT);
            if (!pat.isEmpty() && hay.contains(pat)) {
                return true;
            }
        }
        return false;
    }

    public static String normalizeArabicDigits(String raw) {
        if (raw == null) return "";
        StringBuilder sb = new StringBuilder(raw.length());
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if (ch >= '\u0660' && ch <= '\u0669') {
                sb.append((char) ('0' + (ch - '\u0660')));
            } else if (ch >= '\u06F0' && ch <= '\u06F9') {
                sb.append((char) ('0' + (ch - '\u06F0')));
            } else if (ch == '\u066B') {
                sb.append('.');
            } else if (ch == '\u066C') {
                sb.append(',');
            } else {
                sb.append(ch);
            }
        }
        return sb.toString();
    }

    public static FinancialPreview parseFinancialPreview(String sender, String body) {
        FinancialPreview res = new FinancialPreview();
        res.isFinancial = false;
        res.txType = "expense";
        res.amount = 0;

        String normBody = normalizeArabicDigits(body != null ? body : "").trim();
        String normSender = normalizeArabicDigits(sender != null ? sender : "").trim();
        if (normBody.length() < 6) return res;

        String combined = normSender + " " + normBody;
        if (OTP_PATTERN.matcher(combined).find()) return res;
        if (PROMO_PATTERN.matcher(combined).find() && !FINANCIAL_SIGNAL.matcher(normBody).find()) return res;
        if (!FINANCIAL_SIGNAL.matcher(combined).find()) return res;

        double parsedAmount = extractAmount(normBody);
        if (parsedAmount <= 0) return res;

        res.isFinancial = true;
        res.amount = parsedAmount;
        if (INCOME_SIGNAL.matcher(normBody).find()) {
            res.txType = "income";
        } else if (TRANSFER_SIGNAL.matcher(normBody).find()) {
            res.txType = "transfer";
        } else {
            res.txType = "expense";
        }
        return res;
    }

    private static double extractAmount(String text) {
        Matcher m = AMOUNT_WITH_CURRENCY.matcher(text);
        if (m.find()) {
            String raw = m.group(1) != null ? m.group(1) : m.group(2);
            double v = parseNum(raw);
            if (v > 0 && v < 100_000_000d) return v;
        }
        Matcher m2 = AMOUNT_AFTER_KEYWORD.matcher(text);
        if (m2.find()) {
            double v = parseNum(m2.group(1));
            if (v > 0 && v < 100_000_000d) return v;
        }
        return 0;
    }

    private static double parseNum(String s) {
        if (s == null) return 0;
        try {
            return Double.parseDouble(s.replace(",", "").trim());
        } catch (Exception e) {
            return 0;
        }
    }

    public static JSONObject enqueueIncoming(
        Context ctx,
        String sender,
        String body,
        long receivedAt,
        String source,
        String packageName,
        FinancialPreview preview
    ) {
        synchronized (LOCK) {
            String cleanSender = sender != null ? sender.trim() : "Unknown";
            String cleanBody = body != null ? body.trim() : "";
            if (cleanBody.isEmpty()) return null;

            // Cross-source deduplication (SMS + Messages app notification within 90 seconds)
            String fp = (cleanSender.toLowerCase(Locale.ROOT) + "|" + cleanBody.toLowerCase(Locale.ROOT));
            if (isDuplicateRecently(ctx, fp, receivedAt)) {
                return null;
            }

            try {
                JSONArray queue = new JSONArray(prefs(ctx).getString(KEY_QUEUE, "[]"));
                JSONObject item = new JSONObject();
                String id = "nsms_" + receivedAt + "_" + Math.abs(fp.hashCode() % 100000);
                item.put("id", id);
                item.put("sender", cleanSender);
                item.put("body", cleanBody);
                item.put("receivedAt", receivedAt);
                item.put("source", source);
                if (packageName != null && !packageName.isEmpty()) {
                    item.put("packageName", packageName);
                }
                item.put("overlayAction", "pending");
                if (preview != null && preview.isFinancial) {
                    item.put("isFinancial", true);
                    item.put("parsedAmount", preview.amount);
                    item.put("parsedType", preview.txType);
                } else {
                    item.put("isFinancial", false);
                }

                queue.put(item);
                // Keep newest MAX_QUEUE_SIZE entries
                if (queue.length() > MAX_QUEUE_SIZE) {
                    JSONArray trimmed = new JSONArray();
                    for (int i = queue.length() - MAX_QUEUE_SIZE; i < queue.length(); i++) {
                        trimmed.put(queue.get(i));
                    }
                    queue = trimmed;
                }
                prefs(ctx).edit().putString(KEY_QUEUE, queue.toString()).apply();
                return item;
            } catch (Exception e) {
                return null;
            }
        }
    }

    public static void updateOverlayAction(Context ctx, String id, String action) {
        if (id == null || id.isEmpty()) return;
        synchronized (LOCK) {
            try {
                JSONArray queue = new JSONArray(prefs(ctx).getString(KEY_QUEUE, "[]"));
                boolean changed = false;
                for (int i = 0; i < queue.length(); i++) {
                    JSONObject obj = queue.optJSONObject(i);
                    if (obj != null && id.equals(obj.optString("id"))) {
                        obj.put("overlayAction", action);
                        changed = true;
                        break;
                    }
                }
                if (changed) {
                    prefs(ctx).edit().putString(KEY_QUEUE, queue.toString()).apply();
                }
            } catch (Exception ignored) {}
        }
    }

    public static JSONArray drainQueue(Context ctx) {
        synchronized (LOCK) {
            String raw = prefs(ctx).getString(KEY_QUEUE, "[]");
            prefs(ctx).edit().putString(KEY_QUEUE, "[]").apply();
            try {
                return new JSONArray(raw);
            } catch (Exception e) {
                return new JSONArray();
            }
        }
    }

    private static boolean isDuplicateRecently(Context ctx, String fp, long nowMs) {
        try {
            JSONArray recent = new JSONArray(prefs(ctx).getString(KEY_RECENT_DEDUP, "[]"));
            JSONArray kept = new JSONArray();
            boolean dup = false;
            for (int i = 0; i < recent.length(); i++) {
                JSONObject entry = recent.optJSONObject(i);
                if (entry == null) continue;
                long ts = entry.optLong("ts", 0L);
                if (nowMs - ts <= DEDUP_WINDOW_MS) {
                    kept.put(entry);
                    if (fp.equals(entry.optString("fp"))) {
                        dup = true;
                    }
                }
            }
            if (!dup) {
                JSONObject next = new JSONObject();
                next.put("fp", fp);
                next.put("ts", nowMs);
                kept.put(next);
            }
            prefs(ctx).edit().putString(KEY_RECENT_DEDUP, kept.toString()).apply();
            return dup;
        } catch (Exception e) {
            return false;
        }
    }
}
