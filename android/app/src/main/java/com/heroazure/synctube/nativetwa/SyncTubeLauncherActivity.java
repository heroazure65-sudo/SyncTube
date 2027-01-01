package com.heroazure.synctube.nativetwa;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.util.Log;

import androidx.browser.customtabs.CustomTabsCallback;
import androidx.core.content.FileProvider;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

import java.io.File;

/**
 * Personal SyncTube TWA launcher.
 *
 * Chrome's QualityEnforcer can deliberately crash the host app when the browser reports a
 * TWA quality/navigation failure. Use a normal callback so those diagnostics do not terminate
 * the Android launcher process. Digital Asset Links verification remains enabled in Chrome.
 */
public final class SyncTubeLauncherActivity extends LauncherActivity {
    private static final String TAG = "SyncTubeLauncher";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Chrome 152+ checks that the caller has an explicit URI grant, even for its own
        // FileProvider. Create the grant before LauncherActivity starts the splash transfer.
        grantSplashUriPermission();
        super.onCreate(savedInstanceState);
    }

    private void grantSplashUriPermission() {
        try {
            File splashImage = new File(
                    new File(getFilesDir(), "twa_splash"),
                    "splash_image.png"
            );
            Uri splashUri = FileProvider.getUriForFile(
                    this,
                    getPackageName() + ".fileprovider",
                    splashImage
            );
            grantUriPermission(
                    getPackageName(),
                    splashUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            );
        } catch (Exception exception) {
            // A splash transfer must never prevent the website from launching.
            Log.w(TAG, "Could not grant the splash image URI permission", exception);
        }
    }

    @Override
    protected CustomTabsCallback getCustomTabsCallback() {
        return new CustomTabsCallback();
    }
}
