package com.heroazure.synctube.twastest;

import android.app.Activity;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.widget.Toast;

/**
 * Plays the intro, then launches the user's existing, verified SyncTube app
 * through its launcher activity. No browser URL or Custom Tab is opened here.
 */
public final class SyncTubeLauncherActivity extends Activity {
    private static final String SYNCTUBE_PACKAGE = "com.heroazure.synctube";
    private static final long INTRO_DURATION_MS = 6800L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean launchStarted;
    private CherryTreeSceneView sceneView;

    private final Runnable finishIntro = this::launchInstalledSyncTube;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        enterImmersiveMode();
        sceneView = new CherryTreeSceneView(this);
        setContentView(sceneView);
        handler.postDelayed(finishIntro, INTRO_DURATION_MS);
    }

    /**
     * Hide both system bars using Android 11+ insets and the sticky immersive
     * flags retained for older supported Android versions.
     */
    private void enterImmersiveMode() {
        Window window = getWindow();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars()
                        | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                        WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            }
        }
        window.getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN);
    }

    private void launchInstalledSyncTube() {
        if (launchStarted || isFinishing()) return;
        launchStarted = true;

        // Launch the installed app's own launcher activity. Starting a URL with
        // ACTION_VIEW can be routed into Chrome's Custom Tab and expose its URL bar.
        Intent launchIntent = getPackageManager()
                .getLaunchIntentForPackage(SYNCTUBE_PACKAGE);

        if (launchIntent == null) {
            Toast.makeText(this,
                    "The original SyncTube app wasn't found. Keep it installed and try again.",
                    Toast.LENGTH_LONG).show();
            finish();
            return;
        }

        launchIntent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP);

        try {
            startActivity(launchIntent);
            finish();
        } catch (RuntimeException error) {
            launchStarted = false;
            Toast.makeText(this,
                    "Couldn't open the installed SyncTube app.",
                    Toast.LENGTH_LONG).show();
        }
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
        super.onDestroy();
    }
}
