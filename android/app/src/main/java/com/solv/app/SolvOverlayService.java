package com.solv.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.provider.Settings;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;
import com.getcapacitor.Logger;
import java.text.DecimalFormat;
import java.util.ArrayDeque;
import java.util.Deque;
import org.json.JSONObject;

/**
 * Truecaller-style floating overlay card shown over other apps when the user explicitly opts in
 * (Display Over Other Apps permission + overlayEnabled toggle) and a financial SMS/notification arrives.
 * - Shows sender, parsed amount, transaction type, 2-line preview, and a counter (1 / N) for multiple alerts.
 * - 3 actions: Quick Add (background approval + confirmation toast), Edit in solv (opens pre-filled modal), Dismiss.
 * - Supports horizontal swipe-to-dismiss and 12-second auto-dismiss (leaving untouched alerts safely pending in solv).
 */
public class SolvOverlayService extends Service {

    private static final String TAG = "SolvOverlayService";
    private static final String EXTRA_PAYLOAD = "solv_overlay_payload";
    private static final long AUTO_DISMISS_MS = 12_000L;

    private WindowManager windowManager;
    private View overlayView;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Deque<JSONObject> pendingCards = new ArrayDeque<>();
    private JSONObject currentCard;
    private int totalBatchCount = 0;
    private int currentBatchIndex = 0;

    private final Runnable autoDismissRunnable = () -> {
        // Auto-dismiss leaves current & remaining alerts safely as "pending" inside solv's inbox
        pendingCards.clear();
        currentCard = null;
        removeOverlayAndStop();
    };

    public static void showForMessage(Context ctx, JSONObject item) {
        if (ctx == null || item == null) return;
        if (!Settings.canDrawOverlays(ctx)) return;
        try {
            Intent intent = new Intent(ctx.getApplicationContext(), SolvOverlayService.class);
            intent.putExtra(EXTRA_PAYLOAD, item.toString());
            ctx.getApplicationContext().startService(intent);
        } catch (Exception e) {
            Logger.error(TAG, "Could not start SolvOverlayService", e);
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!Settings.canDrawOverlays(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        String raw = intent != null ? intent.getStringExtra(EXTRA_PAYLOAD) : null;
        if (raw != null && !raw.isEmpty()) {
            try {
                JSONObject obj = new JSONObject(raw);
                pendingCards.addLast(obj);
                totalBatchCount++;
                if (currentCard == null) {
                    showNextCard();
                } else {
                    // Refresh counter badge on active card
                    renderCurrentCard();
                }
            } catch (Exception e) {
                Logger.error(TAG, "Invalid overlay payload", e);
                if (currentCard == null) removeOverlayAndStop();
            }
        } else if (currentCard == null) {
            removeOverlayAndStop();
        }
        return START_NOT_STICKY;
    }

    private void showNextCard() {
        mainHandler.removeCallbacks(autoDismissRunnable);
        if (pendingCards.isEmpty()) {
            currentCard = null;
            removeOverlayAndStop();
            return;
        }
        currentCard = pendingCards.removeFirst();
        currentBatchIndex++;
        renderCurrentCard();
        mainHandler.postDelayed(autoDismissRunnable, AUTO_DISMISS_MS);
    }

    private void renderCurrentCard() {
        if (currentCard == null) return;
        if (windowManager == null) {
            windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        }
        if (windowManager == null) {
            stopSelf();
            return;
        }

        removeCurrentViewOnly();

        SolvSmsNativeStore.Config cfg = SolvSmsNativeStore.loadConfig(this);
        boolean isAr = !"en".equalsIgnoreCase(cfg.language);
        String currency = cfg.currency != null && !cfg.currency.isEmpty() ? cfg.currency : "£";

        String msgId = currentCard.optString("id", "");
        String sender = currentCard.optString("sender", "SMS");
        String body = currentCard.optString("body", "");
        double amount = currentCard.optDouble("parsedAmount", 0);
        String txType = currentCard.optString("parsedType", "expense");
        boolean isPreview = currentCard.optBoolean("isPreview", false);

        int dp12 = dp(12);
        int dp14 = dp(14);
        int dp16 = dp(16);

        // Root wrapper with horizontal margin and swipe gesture
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp12, dp(10), dp12, dp(6));

        // Card container
        LinearLayout card = new LinearLayout(this);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setPadding(dp16, dp14, dp16, dp14);
        card.setLayoutDirection(isAr ? View.LAYOUT_DIRECTION_RTL : View.LAYOUT_DIRECTION_LTR);
        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setColor(Color.parseColor("#F5141418"));
        cardBg.setCornerRadius(dp(22));
        cardBg.setStroke(dp(1), Color.parseColor("#3F3F46"));
        card.setBackground(cardBg);
        card.setElevation(dp(14));

        // Header row: solv badge + sender + counter badge + close X
        LinearLayout headerRow = new LinearLayout(this);
        headerRow.setOrientation(LinearLayout.HORIZONTAL);
        headerRow.setGravity(Gravity.CENTER_VERTICAL);

        TextView brandPill = new TextView(this);
        brandPill.setText("solv");
        brandPill.setTextColor(Color.parseColor("#34D399"));
        brandPill.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        brandPill.setTypeface(Typeface.DEFAULT_BOLD);
        brandPill.setPadding(dp(8), dp(3), dp(8), dp(3));
        GradientDrawable pillBg = new GradientDrawable();
        pillBg.setColor(Color.parseColor("#2610B981"));
        pillBg.setCornerRadius(dp(10));
        brandPill.setBackground(pillBg);
        headerRow.addView(brandPill);

        TextView senderTv = new TextView(this);
        senderTv.setText(sender);
        senderTv.setTextColor(Color.parseColor("#E4E4E7"));
        senderTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        senderTv.setTypeface(Typeface.DEFAULT_BOLD);
        senderTv.setMaxLines(1);
        senderTv.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams senderLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        senderLp.setMarginStart(dp(8));
        senderLp.setMarginEnd(dp(8));
        senderTv.setLayoutParams(senderLp);
        headerRow.addView(senderTv);

        if (totalBatchCount > 1) {
            TextView counterTv = new TextView(this);
            counterTv.setText(currentBatchIndex + " / " + totalBatchCount);
            counterTv.setTextColor(Color.parseColor("#FBBF24"));
            counterTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
            counterTv.setTypeface(Typeface.DEFAULT_BOLD);
            counterTv.setPadding(dp(8), dp(3), dp(8), dp(3));
            GradientDrawable cntBg = new GradientDrawable();
            cntBg.setColor(Color.parseColor("#26F59E0B"));
            cntBg.setCornerRadius(dp(10));
            counterTv.setBackground(cntBg);
            headerRow.addView(counterTv);
        }

        TextView closeBtn = new TextView(this);
        closeBtn.setText("✕");
        closeBtn.setTextColor(Color.parseColor("#A1A1AA"));
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        closeBtn.setPadding(dp(10), dp(4), dp(4), dp(4));
        closeBtn.setOnClickListener(v -> {
            // Keep untouched message pending in solv inbox and close overlay
            pendingCards.clear();
            currentCard = null;
            removeOverlayAndStop();
        });
        headerRow.addView(closeBtn);
        card.addView(headerRow);

        // Middle row: Type label + Parsed Amount
        LinearLayout amountRow = new LinearLayout(this);
        amountRow.setOrientation(LinearLayout.HORIZONTAL);
        amountRow.setGravity(Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams amountRowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        amountRowLp.topMargin = dp(10);
        amountRow.setLayoutParams(amountRowLp);

        boolean isIncome = "income".equals(txType);
        boolean isTransfer = "transfer".equals(txType);
        int accentColor = isIncome
            ? Color.parseColor("#34D399")
            : isTransfer
            ? Color.parseColor("#60A5FA")
            : Color.parseColor("#F87171");

        TextView titleTv = new TextView(this);
        titleTv.setText(
            isAr
                ? (isIncome ? "معاملة دخل جديدة" : isTransfer ? "تحويل مالي جديد" : "مصروف جديد مرصود")
                : (isIncome ? "New Income Detected" : isTransfer ? "New Transfer Detected" : "New Expense Detected")
        );
        titleTv.setTextColor(Color.WHITE);
        titleTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        titleTv.setTypeface(Typeface.DEFAULT_BOLD);
        LinearLayout.LayoutParams titleLp = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
        titleTv.setLayoutParams(titleLp);
        amountRow.addView(titleTv);

        if (amount > 0) {
            DecimalFormat df = new DecimalFormat("#,##0.##");
            String prefix = isIncome ? "+" : isTransfer ? "" : "-";
            TextView amtTv = new TextView(this);
            amtTv.setText(prefix + currency + df.format(amount));
            amtTv.setTextColor(accentColor);
            amtTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
            amtTv.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
            amountRow.addView(amtTv);
        }
        card.addView(amountRow);

        // Message body preview (2 lines)
        TextView bodyTv = new TextView(this);
        bodyTv.setText(body);
        bodyTv.setTextColor(Color.parseColor("#A1A1AA"));
        bodyTv.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        bodyTv.setMaxLines(2);
        bodyTv.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        bodyLp.topMargin = dp(6);
        bodyTv.setLayoutParams(bodyLp);
        card.addView(bodyTv);

        // 3 Action Buttons Row: Quick Add | Edit in solv | Dismiss
        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        LinearLayout.LayoutParams actLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        actLp.topMargin = dp(12);
        actionsRow.setLayoutParams(actLp);

        TextView quickAddBtn = buildButton(
            isAr ? "إضافة سريعة" : "Quick Add",
            Color.parseColor("#10B981"),
            Color.BLACK,
            true
        );
        LinearLayout.LayoutParams btn1Lp = new LinearLayout.LayoutParams(0, dp(40), 1.15f);
        btn1Lp.setMarginEnd(dp(6));
        quickAddBtn.setLayoutParams(btn1Lp);
        quickAddBtn.setOnClickListener(v -> {
            if (!isPreview) {
                SolvSmsNativeStore.updateOverlayAction(this, msgId, "quick_approve");
            }
            Toast.makeText(
                getApplicationContext(),
                isAr ? "تم حفظ المعاملة في solv ✓" : "Transaction queued for solv ✓",
                Toast.LENGTH_SHORT
            ).show();
            showNextCard();
        });
        actionsRow.addView(quickAddBtn);

        TextView editBtn = buildButton(
            isAr ? "تعديل في solv" : "Edit in solv",
            Color.parseColor("#27272A"),
            Color.WHITE,
            false
        );
        LinearLayout.LayoutParams btn2Lp = new LinearLayout.LayoutParams(0, dp(40), 1.15f);
        btn2Lp.setMarginEnd(dp(6));
        editBtn.setLayoutParams(btn2Lp);
        editBtn.setOnClickListener(v -> {
            if (!isPreview) {
                SolvSmsNativeStore.updateOverlayAction(this, msgId, "open_edit");
            }
            pendingCards.clear();
            currentCard = null;
            removeOverlayAndStop();
            try {
                Intent launch = new Intent(getApplicationContext(), MainActivity.class);
                launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                if (!isPreview && !msgId.isEmpty()) {
                    launch.putExtra("solv_open_sms_id", msgId);
                }
                startActivity(launch);
            } catch (Exception e) {
                Logger.error(TAG, "Failed launching MainActivity from overlay", e);
            }
        });
        actionsRow.addView(editBtn);

        TextView dismissBtn = buildButton(
            isAr ? "تجاهل" : "Dismiss",
            Color.parseColor("#1F1F23"),
            Color.parseColor("#A1A1AA"),
            false
        );
        LinearLayout.LayoutParams btn3Lp = new LinearLayout.LayoutParams(0, dp(40), 0.78f);
        dismissBtn.setLayoutParams(btn3Lp);
        dismissBtn.setOnClickListener(v -> {
            if (!isPreview) {
                SolvSmsNativeStore.updateOverlayAction(this, msgId, "rejected");
            }
            showNextCard();
        });
        actionsRow.addView(dismissBtn);

        card.addView(actionsRow);
        root.addView(card);

        // Horizontal swipe-to-dismiss gesture (keeps item safely pending in solv)
        card.setOnTouchListener(new View.OnTouchListener() {
            float downX = 0f;
            boolean dragging = false;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getActionMasked()) {
                    case MotionEvent.ACTION_DOWN:
                        downX = event.getRawX();
                        dragging = false;
                        return false;
                    case MotionEvent.ACTION_MOVE: {
                        float dx = event.getRawX() - downX;
                        if (Math.abs(dx) > dp(12)) {
                            dragging = true;
                            v.setTranslationX(dx);
                            v.setAlpha(Math.max(0.25f, 1f - Math.abs(dx) / (float) dp(240)));
                            return true;
                        }
                        return false;
                    }
                    case MotionEvent.ACTION_UP:
                    case MotionEvent.ACTION_CANCEL: {
                        if (!dragging) return false;
                        float dx = event.getRawX() - downX;
                        if (Math.abs(dx) > dp(90)) {
                            showNextCard();
                        } else {
                            v.animate().translationX(0f).alpha(1f).setDuration(150).start();
                        }
                        return true;
                    }
                    default:
                        return false;
                }
            }
        });

        int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            WindowManager.LayoutParams.MATCH_PARENT,
            WindowManager.LayoutParams.WRAP_CONTENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.CENTER_HORIZONTAL;
        params.y = dp(38);

        try {
            windowManager.addView(root, params);
            overlayView = root;
        } catch (Exception e) {
            Logger.error(TAG, "WindowManager.addView failed", e);
            stopSelf();
        }
    }

    private TextView buildButton(String label, int bgColor, int textColor, boolean bold) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextColor(textColor);
        btn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12);
        btn.setTypeface(bold ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
        btn.setGravity(Gravity.CENTER);
        btn.setMaxLines(1);
        btn.setEllipsize(TextUtils.TruncateAt.END);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(bgColor);
        bg.setCornerRadius(dp(12));
        btn.setBackground(bg);
        btn.setClickable(true);
        btn.setFocusable(true);
        return btn;
    }

    private int dp(int value) {
        return (int) TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        );
    }

    private void removeCurrentViewOnly() {
        if (overlayView != null && windowManager != null) {
            try {
                windowManager.removeViewImmediate(overlayView);
            } catch (Exception ignored) {}
            overlayView = null;
        }
    }

    private void removeOverlayAndStop() {
        mainHandler.removeCallbacks(autoDismissRunnable);
        removeCurrentViewOnly();
        totalBatchCount = 0;
        currentBatchIndex = 0;
        stopSelf();
    }

    @Override
    public void onDestroy() {
        mainHandler.removeCallbacks(autoDismissRunnable);
        removeCurrentViewOnly();
        super.onDestroy();
    }
}
