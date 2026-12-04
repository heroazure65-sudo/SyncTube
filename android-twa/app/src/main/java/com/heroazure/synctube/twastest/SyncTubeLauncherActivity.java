package com.heroazure.synctube.twastest;

import android.app.Activity;
import android.content.ComponentName;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.ViewGroup;

import androidx.browser.customtabs.CustomTabsCallback;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntent;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

/**
 * Runs the native 3D cherry blossom intro, then launches the existing verified TWA.
 * The website, authentication, and browser handoff remain unchanged.
 */
public final class SyncTubeLauncherActivity extends Activity {
    private static final Uri START_URL = Uri.parse("https://synctube.pntr.dev/");
    private static final long INTRO_DURATION_MS = 6800L;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean launchStarted;
    private boolean serviceBound;
    private CherryTreeSceneView sceneView;

    private final Runnable finishIntro = this::launchBrowser;
    private final CustomTabsServiceConnection serviceConnection =
            new CustomTabsServiceConnection() {
        @Override
        public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
            client.warmup(0L);
            CustomTabsSession session = client.newSession(new CustomTabsCallback());
            if (session == null) {
                launchCustomTab();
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
                launchCustomTab();
            }
        }

        @Override
        public void onServiceDisconnected(ComponentName name) {
            if (!launchStarted) launchCustomTab();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        playIntroThenLaunch();
    }

    private void playIntroThenLaunch() {
        sceneView = new CherryTreeSceneView(this);
        sceneView.setLayoutParams(new ViewGroup.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(sceneView);
        handler.postDelayed(finishIntro, INTRO_DURATION_MS);
    }

    private void launchBrowser() {
        if (launchStarted || isFinishing()) return;
        String browser = CustomTabsClient.getPackageName(this, null);
        if (browser == null) browser = "com.android.chrome";
        serviceBound = CustomTabsClient.bindCustomTabsService(
                this, browser, serviceConnection);
        if (!serviceBound) launchCustomTab();
    }

    private void launchCustomTab() {
        if (launchStarted || isFinishing()) return;
        launchStarted = true;
        try {
            new CustomTabsIntent.Builder().build().launchUrl(this, START_URL);
        } catch (RuntimeException error) {
            android.widget.TextView message = new android.widget.TextView(this);
            message.setText("SyncTube couldn't open the browser. Please check Chrome is installed and enabled.");
            message.setPadding(32, 48, 32, 32);
            setContentView(message);
        }
    }

    @Override
    protected void onResume() {
        super.onResume();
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
                // Service was already disconnected.
            }
        }
        super.onDestroy();
    }
}
