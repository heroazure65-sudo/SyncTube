package com.heroazure.synctube;

import android.animation.ValueAnimator;
import android.content.Context;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.view.View;
import android.view.animation.LinearInterpolator;

/** Full-screen blossom-to-axolotl opening animation. Artwork is drawn as scalable vector resources. */
final class SyncTubeSplashView extends View {
    private static final long DURATION_MS = 6200L;
    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Drawable blossom;
    private final Drawable axolotl;
    private final float[] petalX = new float[34];
    private final float[] petalY = new float[34];
    private final float[] petalSpeed = new float[34];
    private final float[] petalSize = new float[34];
    private final float[] petalPhase = new float[34];
    private final float[] bubbleX = new float[24];
    private final float[] bubbleY = new float[24];
    private final float[] bubbleSpeed = new float[24];
    private float progress;
    private final ValueAnimator animator;

    SyncTubeSplashView(Context context) {
        super(context);
        setFocusable(false);
        blossom = getResources().getDrawable(R.drawable.cherry_blossom_tree, null);
        axolotl = getResources().getDrawable(R.drawable.axolotl_pond, null);
        for (int i = 0; i < petalX.length; i++) {
            petalX[i] = ((i * 47) % 101) / 100f;
            petalY[i] = ((i * 31) % 97) / 97f;
            petalSpeed[i] = 0.055f + ((i * 13) % 17) / 230f;
            petalSize[i] = 2f + (i % 4) * 1.15f;
            petalPhase[i] = i * 1.73f;
        }
        for (int i = 0; i < bubbleX.length; i++) {
            bubbleX[i] = ((i * 41) % 97) / 100f;
            bubbleY[i] = ((i * 29) % 101) / 100f;
            bubbleSpeed[i] = 0.035f + ((i * 7) % 13) / 220f;
        }
        animator = ValueAnimator.ofFloat(0f, 1f);
        animator.setDuration(DURATION_MS);
        animator.setInterpolator(new LinearInterpolator());
        animator.addUpdateListener(a -> {
            progress = (float) a.getAnimatedValue();
            invalidate();
        });
        animator.start();
    }

    private float dp(float value) {
        return value * getResources().getDisplayMetrics().density;
    }

    @Override protected void onDraw(Canvas canvas) {
        super.onDraw(canvas);
        float w = getWidth(), h = getHeight();
        if (w <= 0 || h <= 0) return;

        float reveal = smooth((progress - .39f) / .22f);
        paint.setColor(blend(0xFF93AEB8, 0xFF2389E8, reveal));
        canvas.drawColor(paint.getColor());

        float blossomAlpha = 1f - smooth((progress - .32f) / .22f);
        if (blossomAlpha > 0f) {
            float bob = (float) Math.sin(progress * Math.PI * 5) * dp(3);
            drawContained(canvas, blossom, new RectF(0, h * .12f + bob, w, h * .78f + bob), blossomAlpha);
            drawPetals(canvas, w, h, blossomAlpha);
            drawCaption(canvas, w, h, "A little wonder is blooming", blossomAlpha, false);
        }

        float axolotlAlpha = smooth((progress - .39f) / .23f);
        if (axolotlAlpha > 0f) {
            float floatY = (float) Math.sin(progress * Math.PI * 8) * dp(5);
            canvas.save();
            canvas.translate(0, floatY * axolotlAlpha);
            drawContained(canvas, axolotl, new RectF(0, h * .035f, w, h * .965f), axolotlAlpha);
            canvas.restore();
            drawBubbles(canvas, w, h, axolotlAlpha);
            drawCaption(canvas, w, h, "WATCH TOGETHER", axolotlAlpha, true);
        }

        float flash = (float) Math.pow(Math.max(0f, 1f - Math.abs(progress - .43f) / .075f), 2);
        if (flash > 0f) {
            paint.setColor(Color.argb((int) (flash * 42), 255, 255, 255));
            canvas.drawRect(0, 0, w, h, paint);
        }
    }

    private void drawContained(Canvas canvas, Drawable drawable, RectF area, float alpha) {
        int iw = Math.max(1, drawable.getIntrinsicWidth());
        int ih = Math.max(1, drawable.getIntrinsicHeight());
        float scale = Math.min(area.width() / iw, area.height() / ih);
        int dw = Math.round(iw * scale), dh = Math.round(ih * scale);
        int left = Math.round(area.centerX() - dw / 2f);
        int top = Math.round(area.centerY() - dh / 2f);
        drawable.setAlpha((int) (255 * clamp(alpha)));
        drawable.setBounds(left, top, left + dw, top + dh);
        drawable.draw(canvas);
        drawable.setAlpha(255);
    }

    private void drawPetals(Canvas canvas, float w, float h, float alpha) {
        paint.setStyle(Paint.Style.FILL);
        for (int i = 0; i < petalX.length; i++) {
            float y = ((petalY[i] + progress * petalSpeed[i] * 3.1f) % 1.08f) * h;
            float sway = (float) Math.sin(progress * 19f + petalPhase[i]) * dp(19);
            float x = petalX[i] * w + sway;
            canvas.save();
            canvas.rotate((progress * 520f + petalPhase[i] * 24f) % 360f, x, y);
            paint.setColor(i % 3 == 0 ? 0xFFFCE7F3 : 0xFFEFBBD8);
            paint.setAlpha((int) (alpha * (95 + (i % 5) * 25)));
            canvas.drawOval(x - dp(petalSize[i]), y - dp(petalSize[i] * .58f),
                    x + dp(petalSize[i]), y + dp(petalSize[i] * .58f), paint);
            canvas.restore();
        }
        paint.setAlpha(255);
    }

    private void drawBubbles(Canvas canvas, float w, float h, float alpha) {
        paint.setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(dp(1.15f));
        for (int i = 0; i < bubbleX.length; i++) {
            float y = (1f - ((bubbleY[i] + progress * bubbleSpeed[i] * 3f) % 1.12f)) * h;
            float x = bubbleX[i] * w + (float) Math.sin(progress * 11f + i) * dp(8);
            float r = dp(2.5f + (i % 4) * 1.7f);
            paint.setColor(Color.argb((int) (alpha * (75 + (i % 4) * 28)), 255, 255, 255));
            canvas.drawCircle(x, y, r, paint);
            paint.setStyle(Paint.Style.FILL);
            paint.setColor(Color.argb((int) (alpha * 100), 255, 255, 255));
            canvas.drawCircle(x - r * .35f, y - r * .35f, Math.max(dp(.7f), r * .16f), paint);
            paint.setStyle(Paint.Style.STROKE);
        }
        paint.setStyle(Paint.Style.FILL);
    }

    private void drawCaption(Canvas canvas, float w, float h, String text, float alpha, boolean finalScene) {
        float baseline = h * .91f;
        paint.setStyle(Paint.Style.FILL);
        paint.setTextAlign(Paint.Align.CENTER);
        paint.setTypeface(Typeface.create("sans-serif", Typeface.BOLD));
        paint.setTextSize(dp(finalScene ? 23 : 18));
        paint.setColor(Color.argb((int) (alpha * (finalScene ? 245 : 215)), 255, 255, 255));
        paint.setShadowLayer(dp(8), 0, dp(2), finalScene ? 0x66305D9A : 0x66536B78);
        canvas.drawText(text, w / 2f, baseline, paint);
        paint.clearShadowLayer();
        if (finalScene) {
            paint.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
            paint.setTextSize(dp(9));
            paint.setColor(Color.argb((int) (alpha * 220), 255, 255, 255));
            canvas.drawText("YOUR SPACE TO WATCH TOGETHER", w / 2f, baseline + dp(19), paint);
        }
    }

    private static float smooth(float x) { x = clamp(x); return x * x * (3f - 2f * x); }
    private static float clamp(float x) { return Math.max(0f, Math.min(1f, x)); }
    private static int blend(int a, int b, float t) {
        int aa = Color.alpha(a) + Math.round((Color.alpha(b) - Color.alpha(a)) * t);
        int ar = Color.red(a) + Math.round((Color.red(b) - Color.red(a)) * t);
        int ag = Color.green(a) + Math.round((Color.green(b) - Color.green(a)) * t);
        int ab = Color.blue(a) + Math.round((Color.blue(b) - Color.blue(a)) * t);
        return Color.argb(aa, ar, ag, ab);
    }

    @Override protected void onDetachedFromWindow() {
        animator.cancel();
        super.onDetachedFromWindow();
    }
}
