package com.solv.app;

import android.graphics.Color;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.core.view.WindowCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Guard against bad OTA bundles before Capacitor Bridge loads the WebView
        SolvUpdaterPlugin.checkBootRollback(this);
        registerPlugin(SolvUpdaterPlugin.class);

        super.onCreate(savedInstanceState);

        // Android 15/16+ Edge-to-Edge layout with transparent system bars and OLED-safe defaults
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(Color.TRANSPARENT);
        getWindow().setNavigationBarColor(Color.TRANSPARENT);

        // Strictly disable remote WebView debugging in release builds
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
    }
}
