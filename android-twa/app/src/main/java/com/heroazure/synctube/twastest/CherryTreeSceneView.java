package com.heroazure.synctube.twastest;

import android.content.Context;
import android.opengl.GLSurfaceView;

/** Real-time OpenGL ES 2.0 cherry-blossom intro scene. */
public final class CherryTreeSceneView extends GLSurfaceView {
    public CherryTreeSceneView(Context context) {
        super(context);
        setEGLContextClientVersion(2);
        setRenderer(new CherryTreeRenderer());
        setRenderMode(GLSurfaceView.RENDERMODE_CONTINUOUSLY);
        setKeepScreenOn(true);
    }
}
