package com.heroazure.synctube.nativetwa;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;

import androidx.browser.customtabs.CustomTabsIntent;

import android.net.Uri;

public class MainActivity extends Activity {
    private static final String START_URL =
        "https://synctube-preview-git-git-experience-uns-e24308-heroazure65-7335.vercel.app/";

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        CustomTabsIntent customTabs = new CustomTabsIntent.Builder()
            .setToolbarColor(Color.BLACK)
            .setNavigationBarColor(Color.BLACK)
            .setColorScheme(CustomTabsIntent.COLOR_SCHEME_DARK)
            .setShowTitle(false)
            .build();

        customTabs.intent.addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
        customTabs.launchUrl(this, Uri.parse(START_URL));
        finish();
    }
}
