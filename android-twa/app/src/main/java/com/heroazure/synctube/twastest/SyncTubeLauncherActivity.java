package com.heroazure.synctube.twastest;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;

import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntent;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

/**
 * Plays the native intro, then hands off to the installed, verified SyncTube app.
 * The original TWA remains the owner of web content, sign-in and room sessions.
 */
public final class SyncTubeLauncherActivity extends Activity {
    private static final Uri START_URL = Uri.parse("https://synctube.pntr.dev/");
    private static final String VERIFIED_SYNCTUBE_PACKAGE = "com.heroazure.synctube";
    private static final long INTRO_DURATION_MS = 6800L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean launchStarted;
    private boolean serviceBound;
    private CherryTreeSceneView sceneView;

    private final Runnable finishIntro = this::launchDestination;
    private final CustomTabsServiceConnection serviceConnection =
            new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            client.warmup(0L);
            CustomTabsSession session = client.newSession(new CustomTabsCallback());
            if (session == null) {
                launchCustomTabFallback();
                return;
            }
            try {
                TrustedWebActivityIntent twaIntent =
                        new TrustedWebActivityIntentBuilder(START_URL)
                                .setToolbarColor(getColor(R.color.sync_dark))
                                .setNavigationBarColor(getColor(R.color.sync_dark))
                                .build(session);
                launchStarted = true;
                twaIntent.launchTrustedWebActivity(SyncTubeLauncherActivity.this);
                finish();
            } catch (RuntimeException error) {
                launchCustomTabFallback();
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            if (!launchStarted) launchCustomTabFallback();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        enterImmersiveMode();
        playIntroThenLaunch();
    }

    private void enterImmersiveMode() {
        Window window = getWindow();
        window.getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    private void playIntroThenLaunch() {
        sceneView = new CherryTreeSceneView(this);
        setContentView(sceneView);
        handler.postDelayed(finishIntro, INTRO_DURATION_MS);
    }

    private void launchDestination() {
        if (launchStarted || isFinishing()) return;

        // This companion build has a different application ID/signature. Hand the
        // URL to the user's already-installed, domain-verified SyncTube package.
        // Android will open its fullscreen TWA instead of an ordinary browser tab.
        if (launchInstalledVerifiedApp()) return;

        // Fallback for devices where the original SyncTube app is not installed.
        // This path can show browser chrome until the package/signature in
        // assetlinks.json matches the installed build.
        launchTwaFallback();
    }

    private boolean launchInstalledVerifiedApp() {
        Intent intent = new Intent(Intent.ACTION_VIEW, START_URL);
        intent.setPackage(VERIFIED_SYNCTUBE_PACKAGE);
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        try {
            startActivity(intent);
            launchStarted = true;
            finish();
            return true;
        } catch (ActivityNotFoundException | SecurityException unavailable) {
            return false;
        }
    }

    private void launchTwaFallback() {
        if (launchStarted || isFinishing()) return;
        String browser = CustomTabsClient.getPackageName(this, null);
        if (browser == null) browser = "com.android.chrome";
        serviceBound = CustomTabsClient.bindCustomTabsService(
                this, browser, serviceConnection);
        if (!serviceBound) launchCustomTabFallback();
    }

    private void launchCustomTabFallback() {
        if (launchStarted || isFinishing()) return;
        launchStarted = true;
        try {
            new CustomTabsIntent.Builder().build().launchUrl(this, START_URL);
        } catch (RuntimeException error) {
            android.widget.TextView message = new android.widget.TextView(this);
            message.setText("SyncTube couldn't open. Please check Chrome is installed and enabled.");
            message.setPadding(32, 48, 32, 32);
            setContentView(message);
        }
        finish();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) enterImmersiveMode();
    }

    @Override
    protected void onResume() {
        super.onResume();
        enterImmersiveMode();
        if (sceneView != null) sceneView.onResume();
    }

    @Override
    protected void onPause() {
        if (sceneView != null) sceneView.onPause();
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(finishIntro);
        if (serviceBound) {
            try {
                unbindService(serviceConnection);
            } catch (IllegalArgumentException ignored) {
                // The service was already disconnected.
            }
        }
        super.onDestroy();
    }
}
