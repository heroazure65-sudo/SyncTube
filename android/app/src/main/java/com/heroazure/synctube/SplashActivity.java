package com.heroazure.synctube;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.TextView;
import android.widget.Toast;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * SyncTube's original native-to-TWA launch handoff.
 *
 * The launcher icon starts this Activity. This Activity then starts the stock Android
 * Browser Helper LauncherActivity. The stock activity owns the Chrome/TWA launch.
 */
public final class SplashActivity extends Activity {
    private static final String TAG = "SyncTube";
    private static final long HANDOFF_DELAY_MS = 650L;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean launched;

    private final Runnable openWebsite = () -> {
        if (isFinishing() || launched) return;
        launched = true;

        try {
            // Android Browser Helper requires LauncherActivity to be a task root.
            // Supplying NEW_TASK here prevents its internal restart trampoline from
            // relaunching itself after this splash Activity has already finished.
            Intent launchIntent = new Intent(this, LauncherActivity.class);
            launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(launchIntent);
            overridePendingTransition(android.R.anim.fade_in, android.R.anim.fade_out);
            finish();
        } catch (RuntimeException exception) {
            launched = false;
            Log.e(TAG, "Unable to open the Trusted Web Activity", exception);
            Toast.makeText(
                    this,
                    "SyncTube could not start the browser. Tap to retry.",
                    Toast.LENGTH_LONG
            ).show();
            showLaunchError();
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        Window window = getWindow();
        window.setStatusBarColor(Color.BLACK);
        window.setNavigationBarColor(Color.BLACK);
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        applyImmersiveMode();
        setContentView(createSplashView());
        handler.postDelayed(openWebsite, HANDOFF_DELAY_MS);
    }

    private View createSplashView() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);

        ImageView logo = new ImageView(this);
        logo.setImageResource(R.drawable.synctube_logo);
        logo.setScaleType(ImageView.ScaleType.FIT_CENTER);

        int size = Math.round(112f * getResources().getDisplayMetrics().density);
        FrameLayout.LayoutParams params = new FrameLayout.LayoutParams(size, size);
        params.gravity = Gravity.CENTER;
        root.addView(logo, params);
        return root;
    }

    private void showLaunchError() {
        TextView message = new TextView(this);
        message.setText("SyncTube couldn't start the browser. Tap to retry.");
        message.setTextColor(Color.WHITE);
        message.setTextSize(14f);
        message.setGravity(Gravity.CENTER);
        message.setPadding(32, 24, 32, 24);
        message.setOnClickListener(view -> {
            launched = false;
            handler.post(openWebsite);
        });

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.addView(message, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
        ));
        setContentView(root);
    }

    private void applyImmersiveMode() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
        );
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) applyImmersiveMode();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(openWebsite);
        super.onDestroy();
    }
}
