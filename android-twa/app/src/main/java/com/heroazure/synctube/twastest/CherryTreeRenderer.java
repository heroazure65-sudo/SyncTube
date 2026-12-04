package com.heroazure.synctube.twastest;

import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.opengl.Matrix;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Procedural cherry-blossom tree scene.
 *
 * Blossoms are individual five-petal flowers, not low-poly sphere clusters.
 * Branches use tapered tube geometry with smooth radial normals. Everything is
 * rendered locally with OpenGL ES 2.0; no network or generated image assets.
 */
final class CherryTreeRenderer implements GLSurfaceView.Renderer {
    private static final int FLOATS_PER_VERTEX = 9;
    private static final float SKY_R = 0.69f;
    private static final float SKY_G = 0.84f;
    private static final float SKY_B = 0.88f;

    private static final String VERTEX_SHADER =
            "uniform mat4 uMVP; uniform mat4 uModel; uniform vec3 uLight; " +
            "attribute vec3 aPosition; attribute vec3 aNormal; attribute vec3 aColor; " +
            "varying vec3 vColor; varying float vLight; varying float vFog; " +
            "void main(){ vec3 n=normalize(mat3(uModel)*aNormal); " +
            "vLight=0.70+0.30*max(dot(n,normalize(uLight)),0.0); " +
            "vec4 clip=uMVP*vec4(aPosition,1.0); gl_Position=clip; " +
            "vColor=aColor; vFog=clamp((clip.w-5.0)/12.0,0.0,0.28); }";
    private static final String FRAGMENT_SHADER =
            "precision mediump float; varying vec3 vColor; varying float vLight; " +
            "varying float vFog; void main(){ " +
            "vec3 lit=vColor*(0.72+0.42*vLight); " +
            "vec3 sky=vec3(0.69,0.84,0.88); " +
            "gl_FragColor=vec4(mix(lit,sky,vFog),1.0); }";

    private int program;
    private int positionHandle, normalHandle, colorHandle;
    private int mvpHandle, modelHandle, lightHandle;
    private Mesh treeMesh, groundMesh, petalMesh;
    private final float[] projection = new float[16];
    private final float[] view = new float[16];
    private final float[] model = new float[16];
    private final float[] mvp = new float[16];
    private final Random random = new Random(73191L);
    private final List<Petal> petals = new ArrayList<>();
    private long lastFrameNanos;
    private float elapsed;
    private int width = 1, height = 1;

    @Override
    public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(SKY_R, SKY_G, SKY_B, 1f);
        GLES20.glEnable(GLES20.GL_DEPTH_TEST);
        GLES20.glDepthFunc(GLES20.GL_LEQUAL);
        GLES20.glEnable(GLES20.GL_CULL_FACE);
        GLES20.glCullFace(GLES20.GL_BACK);
        GLES20.glEnable(GLES20.GL_BLEND);
        GLES20.glBlendFunc(GLES20.GL_SRC_ALPHA, GLES20.GL_ONE_MINUS_SRC_ALPHA);

        program = createProgram(VERTEX_SHADER, FRAGMENT_SHADER);
        positionHandle = GLES20.glGetAttribLocation(program, "aPosition");
        normalHandle = GLES20.glGetAttribLocation(program, "aNormal");
        colorHandle = GLES20.glGetAttribLocation(program, "aColor");
        mvpHandle = GLES20.glGetUniformLocation(program, "uMVP");
        modelHandle = GLES20.glGetUniformLocation(program, "uModel");
        lightHandle = GLES20.glGetUniformLocation(program, "uLight");

        buildScene();
        lastFrameNanos = System.nanoTime();
    }

    @Override
    public void onSurfaceChanged(GL10 gl, int w, int h) {
        width = Math.max(1, w);
        height = Math.max(1, h);
        GLES20.glViewport(0, 0, width, height);

        // A slightly wider lens on portrait screens keeps the crown in frame.
        float fov = width < height ? 48f : 42f;
        Matrix.perspectiveM(projection, 0, fov, (float) width / height, 0.1f, 70f);
    }

    @Override
    public void onDrawFrame(GL10 gl) {
        long now = System.nanoTime();
        float dt = Math.min(0.05f, (now - lastFrameNanos) / 1_000_000_000f);
        lastFrameNanos = now;
        elapsed += dt;

        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        float cameraDrift = (float) Math.sin(elapsed * 0.22f) * 0.045f;
        Matrix.setLookAtM(view, 0,
                cameraDrift, 0.62f, 7.45f,
                0f, 0.48f, 0f,
                0f, 1f, 0f);

        Matrix.setIdentityM(model, 0);
        drawMesh(groundMesh);

        Matrix.setIdentityM(model, 0);
        Matrix.scaleM(model, 0, 0.82f, 1.0f, 0.84f);
        Matrix.rotateM(model, 0, (float) Math.sin(elapsed * 0.48f) * 0.42f,
                0f, 0f, 1f);
        drawCurrentModel(treeMesh);

        updatePetals(dt);
        drawPetals();
    }

    private void buildScene() {
        Builder tree = new Builder();
        Random rng = new Random(9817L);

        // A continuous, gently winding trunk with a natural taper.
        V[] trunk = {
                new V(0.02f, -1.23f, 0f),
                new V(-0.08f, -0.76f, 0.015f),
                new V(0.055f, -0.28f, -0.015f),
                new V(-0.025f, 0.20f, 0.01f),
                new V(0.075f, 0.68f, -0.015f),
                new V(0.015f, 1.12f, 0f),
                new V(-0.045f, 1.38f, 0.01f)
        };
        float[] trunkRadii = {0.205f, 0.169f, 0.132f, 0.101f, 0.074f, 0.052f, 0.031f};
        for (int i = 0; i < trunk.length - 1; i++) {
            branch(tree, trunk[i], trunk[i + 1], trunkRadii[i], trunkRadii[i + 1],
                    0, rng);
        }

        // Low roots soften the transition between trunk and ground.
        branch(tree, new V(0.02f, -1.08f, 0f), new V(-0.42f, -1.17f, 0.13f),
                0.085f, 0.018f, 1, rng);
        branch(tree, new V(0.02f, -1.08f, 0f), new V(0.39f, -1.18f, -0.12f),
                0.078f, 0.016f, 1, rng);

        // Six primary limbs rise outward from different points on the trunk.
        float[] heights = {-0.12f, 0.28f, 0.70f};
        for (int level = 0; level < heights.length; level++) {
            for (int side = -1; side <= 1; side += 2) {
                V start = new V(heights[level] * 0.055f, heights[level],
                        (rng.nextFloat() - 0.5f) * 0.08f);
                V direction = new V(side * (0.73f - level * 0.07f),
                        0.68f + rng.nextFloat() * 0.18f,
                        (rng.nextFloat() - 0.5f) * 0.42f).norm();
                float length = 1.32f - level * 0.13f + rng.nextFloat() * 0.12f;
                float radius = 0.074f - level * 0.009f;
                growLimb(tree, start, direction, length, radius, 0, side, rng);
            }
        }

        // A pair of upper branches fills the crown without making a solid ball.
        growLimb(tree, trunk[5], new V(-0.42f, 0.91f, 0.12f).norm(),
                0.94f, 0.049f, 0, -1, rng);
        growLimb(tree, trunk[5], new V(0.45f, 0.88f, -0.10f).norm(),
                0.91f, 0.048f, 0, 1, rng);

        treeMesh = tree.toMesh();

        Builder ground = new Builder();
        ground.quad(
                new V(-14f, -1.245f, -9f), new V(-14f, -1.245f, 9f),
                new V(14f, -1.245f, 9f), new V(14f, -1.245f, -9f),
                new V(0f, 1f, 0f), 0.70f, 0.82f, 0.82f);
        groundMesh = ground.toMesh();

        Builder fallingPetal = new Builder();
        addOvalPetal(fallingPetal, new V(0f, 0f, 0f),
                new V(0f, 1f, 0f), new V(1f, 0f, 0f),
                0.052f, 0.096f, 1.0f, 0.70f, 0.82f);
        petalMesh = fallingPetal.toMesh();

        for (int i = 0; i < 84; i++) {
            petals.add(new Petal(random));
        }
    }

    private void growLimb(Builder b, V start, V direction, float length,
                          float radius, int depth, int outward, Random rng) {
        V end = start.add(direction.norm().mul(length));
        float endRadius = Math.max(0.009f, radius * 0.60f);
        branch(b, start, end, radius, endRadius, depth + 1, rng);

        if (depth >= 2) {
            blossomCluster(b, end, 0.22f + rng.nextFloat() * 0.09f, rng);
            return;
        }

        for (int i = 0; i < 2; i++) {
            float split = i == 0 ? -1f : 1f;
            V bend = new V(outward * split * 0.24f,
                    0.30f + rng.nextFloat() * 0.17f,
                    (rng.nextFloat() - 0.5f) * 0.34f);
            V childDirection = direction.mul(0.68f).add(bend).norm();
            float childLength = length * (0.56f + rng.nextFloat() * 0.08f);
            growLimb(b, end, childDirection, childLength,
                    endRadius * 0.76f, depth + 1, outward, rng);
        }
    }

    private void branch(Builder b, V a, V c, float startRadius,
                        float endRadius, int depth, Random rng) {
        V axis = c.sub(a).norm();
        V helper = Math.abs(axis.y) > 0.90f
                ? new V(1f, 0f, 0f) : new V(0f, 1f, 0f);
        V u = axis.cross(helper).norm();
        V v = axis.cross(u).norm();
        int sides = 12;

        for (int i = 0; i < sides; i++) {
            float t0 = (float) (Math.PI * 2.0 * i / sides);
            float t1 = (float) (Math.PI * 2.0 * (i + 1) / sides);

            V n0 = u.mul((float) Math.cos(t0)).add(v.mul((float) Math.sin(t0))).norm();
            V n1 = u.mul((float) Math.cos(t1)).add(v.mul((float) Math.sin(t1))).norm();
            V p0 = a.add(n0.mul(startRadius));
            V p1 = a.add(n1.mul(startRadius));
            V q0 = c.add(n0.mul(endRadius));
            V q1 = c.add(n1.mul(endRadius));

            float shade = (rng.nextFloat() - 0.5f) * 0.035f;
            float depthLight = Math.max(0f, 0.03f - depth * 0.005f);
            float red = 0.285f + shade + depthLight;
            float green = 0.158f + shade * 0.50f + depthLight * 0.35f;
            float blue = 0.092f + shade * 0.25f;

            // Vertex normals vary around the tube, avoiding the old flat-sided look.
            b.quadSmooth(p0, n0, q0, n0, q1, n1, p1, n1,
                    red, green, blue);
        }
    }

    private void blossomCluster(Builder b, V center, float radius, Random rng) {
        // Each cluster is made of distinguishable flowers, with air between petals.
        int count = 20 + rng.nextInt(9);
        for (int i = 0; i < count; i++) {
            float y = rng.nextFloat() * 2f - 1f;
            float angle = rng.nextFloat() * (float) (Math.PI * 2.0);
            float ring = (float) Math.sqrt(Math.max(0f, 1f - y * y));
            float distance = (0.30f + rng.nextFloat() * 0.70f) * radius;
            V direction = new V((float) Math.cos(angle) * ring, y,
                    (float) Math.sin(angle) * ring);
            V position = center.add(direction.mul(distance));
            V facing = new V(direction.x * 0.74f,
                    direction.y + 0.44f, direction.z * 0.74f).norm();
            float size = 0.060f + rng.nextFloat() * 0.028f;
            int shade = rng.nextInt(4);
            float green = shade == 0 ? 0.68f : shade == 1 ? 0.76f : 0.82f;
            float blue = shade == 0 ? 0.78f : shade == 1 ? 0.84f : 0.88f;
            addFlower(b, position, facing, size, 1.0f, green, blue,
                    rng.nextFloat() * 6.28f);
        }
    }

    private void addFlower(Builder b, V center, V normal, float size,
                           float red, float green, float blue, float rotation) {
        V helper = Math.abs(normal.y) > 0.92f
                ? new V(1f, 0f, 0f) : new V(0f, 1f, 0f);
        V u = normal.cross(helper).norm();
        V v = normal.cross(u).norm();

        for (int i = 0; i < 5; i++) {
            float angle = rotation + (float) (i * Math.PI * 2.0 / 5.0);
            V direction = u.mul((float) Math.cos(angle))
                    .add(v.mul((float) Math.sin(angle))).norm();
            V side = normal.cross(direction).norm();
            V petalCenter = center.add(direction.mul(size * 0.42f));
            float petalRed = red;
            float petalGreen = green + (i % 2 == 0 ? 0.015f : -0.015f);
            float petalBlue = blue;

            addOvalPetal(b, petalCenter, normal, direction,
                    size * 0.37f, size * 0.64f,
                    petalRed, petalGreen, petalBlue, side);
        }

        // A warm, tiny centre gives each flower a readable focal point.
        V centreNormal = normal;
        float centreSize = size * 0.105f;
        sphereDot(b, center.add(normal.mul(size * 0.045f)),
                centreNormal, centreSize, 1.0f, 0.78f, 0.43f);
    }

    private void addOvalPetal(Builder b, V center, V normal, V direction,
                              float halfWidth, float halfLength,
                              float red, float green, float blue) {
        V side = normal.cross(direction).norm();
        addOvalPetal(b, center, normal, direction, halfWidth, halfLength,
                red, green, blue, side);
    }

    private void addOvalPetal(Builder b, V center, V normal, V direction,
                              float halfWidth, float halfLength,
                              float red, float green, float blue, V side) {
        int segments = 10;
        for (int i = 0; i < segments; i++) {
            float a0 = (float) (Math.PI * 2.0 * i / segments);
            float a1 = (float) (Math.PI * 2.0 * (i + 1) / segments);
            V p0 = center.add(direction.mul((float) Math.cos(a0) * halfLength))
                    .add(side.mul((float) Math.sin(a0) * halfWidth))
                    .add(normal.mul(0.008f * (float) Math.sin(a0)));
            V p1 = center.add(direction.mul((float) Math.cos(a1) * halfLength))
                    .add(side.mul((float) Math.sin(a1) * halfWidth))
                    .add(normal.mul(0.008f * (float) Math.sin(a1)));
            b.triangle(center, p0, p1, normal, red, green, blue);
            b.triangle(center, p1, p0, normal.mul(-1f), red, green, blue);
        }
    }

    private void sphereDot(Builder b, V center, V normal, float radius,
                           float red, float green, float blue) {
        V helper = Math.abs(normal.y) > 0.90f
                ? new V(1f, 0f, 0f) : new V(0f, 1f, 0f);
        V u = normal.cross(helper).norm();
        V v = normal.cross(u).norm();
        int sides = 6;
        for (int i = 0; i < sides; i++) {
            float a0 = (float) (Math.PI * 2.0 * i / sides);
            float a1 = (float) (Math.PI * 2.0 * (i + 1) / sides);
            V p0 = center.add(u.mul((float) Math.cos(a0) * radius))
                    .add(v.mul((float) Math.sin(a0) * radius));
            V p1 = center.add(u.mul((float) Math.cos(a1) * radius))
                    .add(v.mul((float) Math.sin(a1) * radius));
            b.triangle(center, p0, p1, normal, red, green, blue);
        }
    }

    private void updatePetals(float dt) {
        for (Petal p : petals) {
            p.x += p.vx * dt
                    + (float) Math.sin(elapsed * 1.35f + p.phase) * 0.13f * dt;
            p.y -= p.speed * dt;
            p.z += p.vz * dt;
            p.rotation += p.spin * dt;
            p.tilt += p.tiltSpeed * dt;
            if (p.y < -1.38f || Math.abs(p.x) > 3.4f) {
                p.reset(random);
            }
        }
    }

    private void drawPetals() {
        GLES20.glUseProgram(program);
        bindMesh(petalMesh);
        GLES20.glDisable(GLES20.GL_CULL_FACE);
        for (Petal p : petals) {
            Matrix.setIdentityM(model, 0);
            Matrix.translateM(model, 0, p.x, p.y, p.z);
            Matrix.rotateM(model, 0, p.tilt, 1f, 0f, 0f);
            Matrix.rotateM(model, 0, p.rotation, 0f, 0f, 1f);
            Matrix.scaleM(model, 0, p.scale, p.scale, p.scale);
            setMatrices();
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, petalMesh.count);
        }
        GLES20.glEnable(GLES20.GL_CULL_FACE);
        unbindMesh();
    }

    private void drawMesh(Mesh mesh) {
        Matrix.setIdentityM(model, 0);
        drawCurrentModel(mesh);
    }

    private void drawCurrentModel(Mesh mesh) {
        GLES20.glUseProgram(program);
        bindMesh(mesh);
        setMatrices();
        GLES20.glDrawArrays(GLES20.GL_TRIANGLES, 0, mesh.count);
        unbindMesh();
    }

    private void setMatrices() {
        Matrix.multiplyMM(mvp, 0, view, 0, model, 0);
        Matrix.multiplyMM(mvp, 0, projection, 0, mvp, 0);
        GLES20.glUniformMatrix4fv(mvpHandle, 1, false, mvp, 0);
        GLES20.glUniformMatrix4fv(modelHandle, 1, false, model, 0);
        GLES20.glUniform3f(lightHandle, -0.42f, 0.88f, 0.36f);
    }

    private void bindMesh(Mesh mesh) {
        mesh.data.position(0);
        GLES20.glEnableVertexAttribArray(positionHandle);
        GLES20.glVertexAttribPointer(positionHandle, 3, GLES20.GL_FLOAT, false,
                FLOATS_PER_VERTEX * 4, mesh.data);
        mesh.data.position(3);
        GLES20.glEnableVertexAttribArray(normalHandle);
        GLES20.glVertexAttribPointer(normalHandle, 3, GLES20.GL_FLOAT, false,
                FLOATS_PER_VERTEX * 4, mesh.data);
        mesh.data.position(6);
        GLES20.glEnableVertexAttribArray(colorHandle);
        GLES20.glVertexAttribPointer(colorHandle, 3, GLES20.GL_FLOAT, false,
                FLOATS_PER_VERTEX * 4, mesh.data);
    }

    private void unbindMesh() {
        GLES20.glDisableVertexAttribArray(positionHandle);
        GLES20.glDisableVertexAttribArray(normalHandle);
        GLES20.glDisableVertexAttribArray(colorHandle);
    }

    private int createProgram(String vertexSource, String fragmentSource) {
        int vertex = compileShader(GLES20.GL_VERTEX_SHADER, vertexSource);
        int fragment = compileShader(GLES20.GL_FRAGMENT_SHADER, fragmentSource);
        int result = GLES20.glCreateProgram();
        GLES20.glAttachShader(result, vertex);
        GLES20.glAttachShader(result, fragment);
        GLES20.glLinkProgram(result);
        int[] status = new int[1];
        GLES20.glGetProgramiv(result, GLES20.GL_LINK_STATUS, status, 0);
        if (status[0] == 0) {
            String log = GLES20.glGetProgramInfoLog(result);
            GLES20.glDeleteProgram(result);
            throw new RuntimeException("Shader link failed: " + log);
        }
        GLES20.glDeleteShader(vertex);
        GLES20.glDeleteShader(fragment);
        return result;
    }

    private int compileShader(int type, String source) {
        int shader = GLES20.glCreateShader(type);
        GLES20.glShaderSource(shader, source);
        GLES20.glCompileShader(shader);
        int[] status = new int[1];
        GLES20.glGetShaderiv(shader, GLES20.GL_COMPILE_STATUS, status, 0);
        if (status[0] == 0) {
            String log = GLES20.glGetShaderInfoLog(shader);
            GLES20.glDeleteShader(shader);
            throw new RuntimeException("Shader compile failed: " + log);
        }
        return shader;
    }

    private static final class Petal {
        float x, y, z, vx, vz, speed, spin, rotation, tilt, tiltSpeed, scale, phase;

        Petal(Random random) {
            reset(random);
            y = -0.7f + random.nextFloat() * 2.6f;
        }

        void reset(Random random) {
            x = (random.nextFloat() - 0.5f) * 3.0f;
            y = 1.65f + random.nextFloat() * 1.15f;
            z = (random.nextFloat() - 0.5f) * 2.0f;
            vx = (random.nextFloat() - 0.5f) * 0.42f;
            vz = (random.nextFloat() - 0.5f) * 0.20f;
            speed = 0.19f + random.nextFloat() * 0.34f;
            spin = -115f + random.nextFloat() * 230f;
            rotation = random.nextFloat() * 360f;
            tilt = random.nextFloat() * 70f - 35f;
            tiltSpeed = -45f + random.nextFloat() * 90f;
            scale = 0.52f + random.nextFloat() * 0.78f;
            phase = random.nextFloat() * 6.28f;
        }
    }

    private static final class Mesh {
        final FloatBuffer data;
        final int count;

        Mesh(float[] values) {
            count = values.length / FLOATS_PER_VERTEX;
            data = ByteBuffer.allocateDirect(values.length * 4)
                    .order(ByteOrder.nativeOrder()).asFloatBuffer();
            data.put(values).position(0);
        }
    }

    private static final class Builder {
        private float[] values = new float[4096];
        private int size;

        void triangle(V a, V b, V c, V normal, float red, float green, float blue) {
            vertex(a, normal, red, green, blue);
            vertex(b, normal, red, green, blue);
            vertex(c, normal, red, green, blue);
        }

        void quad(V a, V b, V c, V d, V normal,
                  float red, float green, float blue) {
            triangle(a, b, c, normal, red, green, blue);
            triangle(a, c, d, normal, red, green, blue);
        }

        void quadSmooth(V a, V na, V b, V nb, V c, V nc, V d, V nd,
                        float red, float green, float blue) {
            vertex(a, na, red, green, blue);
            vertex(b, nb, red, green, blue);
            vertex(c, nc, red, green, blue);
            vertex(a, na, red, green, blue);
            vertex(c, nc, red, green, blue);
            vertex(d, nd, red, green, blue);
        }

        void vertex(V point, V normal, float red, float green, float blue) {
            ensure(9);
            values[size++] = point.x;
            values[size++] = point.y;
            values[size++] = point.z;
            values[size++] = normal.x;
            values[size++] = normal.y;
            values[size++] = normal.z;
            values[size++] = red;
            values[size++] = green;
            values[size++] = blue;
        }

        private void ensure(int extra) {
            if (size + extra > values.length) {
                values = Arrays.copyOf(values, Math.max(values.length * 2, size + extra));
            }
        }

        Mesh toMesh() {
            return new Mesh(Arrays.copyOf(values, size));
        }
    }

    private static final class V {
        final float x, y, z;

        V(float x, float y, float z) {
            this.x = x;
            this.y = y;
            this.z = z;
        }

        V add(V other) {
            return new V(x + other.x, y + other.y, z + other.z);
        }

        V sub(V other) {
            return new V(x - other.x, y - other.y, z - other.z);
        }

        V mul(float scale) {
            return new V(x * scale, y * scale, z * scale);
        }

        float length() {
            return (float) Math.sqrt(x * x + y * y + z * z);
        }

        V norm() {
            return mul(1f / Math.max(0.00001f, length()));
        }

        V cross(V other) {
            return new V(y * other.z - z * other.y,
                    z * other.x - x * other.z,
                    x * other.y - y * other.x);
        }
    }
}
