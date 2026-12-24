package com.solv.app;

import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Guard against bad OTA bundles before Capacitor Bridge loads the WebView
        SolvUpdaterPlugin.checkBootRollback(this);
        registerPlugin(SolvUpdaterPlugin.class);
        registerPlugin(SolvNativeSharePlugin.class);
        registerPlugin(SolvSmsPlugin.class);

        super.onCreate(savedInstanceState);

        // Android 15/16+ Edge-to-Edge layout with transparent system bars and OLED-safe defaults
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(
            getWindow(),
            getWindow().getDecorView()
        );
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(false);
            insetsController.setAppearanceLightNavigationBars(false);
        }

        // Prevent Android WebView from painting Chromium's ugly white default <video> poster
        // while getUserMedia() initializes the live camera feed.
        if (getBridge() != null && getBridge().getWebView() != null) {
            getBridge().getWebView().setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
                @Override
                public Bitmap getDefaultVideoPoster() {
                    Bitmap bmp = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
                    bmp.eraseColor(Color.BLACK);
                    return bmp;
                }
            });
        }

        // Handle launch from SolvOverlayService ("Edit in solv")
        handleOverlayIntent(getIntent());

        // Strictly disable remote WebView debugging in release builds
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleOverlayIntent(intent);
    }

    private void handleOverlayIntent(Intent intent) {
        if (intent == null) return;
        String smsId = intent.getStringExtra("solv_open_sms_id");
        if (smsId != null && !smsId.trim().isEmpty()) {
            intent.removeExtra("solv_open_sms_id");
            SolvSmsPlugin.notifyOpenEditMessage(smsId);
        }
    }
}
