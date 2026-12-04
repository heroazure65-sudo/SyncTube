package com.heroazure.synctube.twastest;

import android.opengl.GLES20;
import android.opengl.GLSurfaceView;
import android.opengl.Matrix;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.FloatBuffer;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import javax.microedition.khronos.egl.EGLConfig;
import javax.microedition.khronos.opengles.GL10;

/**
 * Deterministic procedural cherry tree: tapered branch geometry, layered
 * blossom clusters, a softly lit ground plane, and independently animated petals.
 * No downloaded artwork, network requests, or runtime AI assets are used.
 */
final class CherryTreeRenderer implements GLSurfaceView.Renderer {
    private static final int FLOATS_PER_VERTEX = 9; // position, normal, color
    private static final String VERTEX_SHADER =
            "uniform mat4 uMVP; uniform mat4 uModel; uniform vec3 uLight; " +
            "attribute vec3 aPosition; attribute vec3 aNormal; attribute vec3 aColor; " +
            "varying vec3 vColor; varying float vLight; " +
            "void main(){ vec3 n=normalize(mat3(uModel)*aNormal); " +
            "vLight=0.48+0.52*max(dot(n,normalize(uLight)),0.0); " +
            "vColor=aColor; gl_Position=uMVP*vec4(aPosition,1.0); }";
    private static final String FRAGMENT_SHADER =
            "precision mediump float; varying vec3 vColor; varying float vLight; " +
            "void main(){ gl_FragColor=vec4(vColor*(0.56+0.62*vLight),1.0); }";

    private int program, positionHandle, normalHandle, colorHandle, mvpHandle, modelHandle, lightHandle;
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

    @Override public void onSurfaceCreated(GL10 gl, EGLConfig config) {
        GLES20.glClearColor(0.60f, 0.72f, 0.78f, 1f);
        GLES20.glEnable(GLES20.GL_DEPTH_TEST);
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

    @Override public void onSurfaceChanged(GL10 gl, int w, int h) {
        width = Math.max(1, w); height = Math.max(1, h);
        GLES20.glViewport(0, 0, width, height);
        Matrix.perspectiveM(projection, 0, 38f, (float) width / height, 0.1f, 60f);
    }

    @Override public void onDrawFrame(GL10 gl) {
        long now = System.nanoTime();
        float dt = Math.min(0.05f, (now - lastFrameNanos) / 1_000_000_000f);
        lastFrameNanos = now;
        elapsed += dt;
        GLES20.glClear(GLES20.GL_COLOR_BUFFER_BIT | GLES20.GL_DEPTH_BUFFER_BIT);
        float sway = (float)Math.sin(elapsed * 0.48f) * 1.6f;
        Matrix.setLookAtM(view, 0, 0.05f + sway * 0.012f, 1.35f, 7.7f,
                0f, 0.35f, 0f, 0f, 1f, 0f);
        Matrix.setIdentityM(model, 0);
        drawMesh(groundMesh);
        drawMesh(treeMesh);
        updatePetals(dt);
        drawPetals();
    }

    private void buildScene() {
        Builder tree = new Builder();
        // Main twisting trunk, built from overlapping tapered sections.
        branch(tree, new V(0f,-1.05f,0f), new V(-0.10f,-0.45f,0.02f), 0.22f, 0.17f, 0);
        branch(tree, new V(-0.10f,-0.45f,0.02f), new V(0.08f,0.05f,0f), 0.17f, 0.135f, 1);
        branch(tree, new V(0.08f,0.05f,0f), new V(0.02f,0.55f,-0.02f), 0.135f, 0.10f, 2);
        branch(tree, new V(0.02f,0.55f,-0.02f), new V(0.24f,0.92f,0.01f), 0.10f, 0.065f, 3);
        Random rng = new Random(9817L);
        grow(tree, new V(0.24f,0.92f,0.01f), 0.065f, 3, rng, 0);
        treeMesh = tree.toMesh();

        Builder ground = new Builder();
        ground.quad(new V(-12f,-1.07f,-8f), new V(-12f,-1.07f,8f),
                new V(12f,-1.07f,8f), new V(12f,-1.07f,-8f),
                new V(0f,1f,0f), 0.53f,0.66f,0.69f);
        groundMesh = ground.toMesh();

        Builder petalsBuilder = new Builder();
        // A small double-sided, pointed petal; each particle has its own transform.
        petalsBuilder.triangle(new V(0f,0.10f,0f), new V(-0.055f,0f,0f),
                new V(0.055f,0f,0f), new V(0f,0f,1f), 1f,0.72f,0.84f);
        petalsBuilder.triangle(new V(0f,0.10f,0f), new V(0.055f,0f,0f),
                new V(-0.055f,0f,0f), new V(0f,0f,-1f), 1f,0.72f,0.84f);
        petalMesh = petalsBuilder.toMesh();
        for (int i=0;i<110;i++) petals.add(new Petal(rng));
    }

    private void grow(Builder b, V start, float radius, int level, Random r, int depth) {
        if (depth >= 4) {
            blossomCloud(b, start, 0.20f + r.nextFloat()*0.10f, r);
            return;
        }
        int count = level < 2 ? 3 : 2;
        for (int i=0;i<count;i++) {
            float angle = (float)(i * (Math.PI*2/count)) + (r.nextFloat()-0.5f)*0.7f + depth*0.43f;
            float rise = 0.28f + r.nextFloat()*0.22f;
            float spread = 0.42f + r.nextFloat()*0.30f;
            V end = new V(start.x + (float)Math.cos(angle)*spread,
                    start.y + rise, start.z + (float)Math.sin(angle)*spread*0.72f);
            float nextRadius = radius * (0.62f + r.nextFloat()*0.08f);
            branch(b, start, end, radius, nextRadius, depth+2);
            if (depth >= 2) blossomCloud(b, end, 0.18f + r.nextFloat()*0.13f, r);
            grow(b, end, nextRadius, level+1, r, depth+1);
        }
    }

    private void branch(Builder b, V a, V c, float ra, float rb, int seed) {
        V axis = c.sub(a).norm();
        V helper = Math.abs(axis.y) > 0.9f ? new V(1,0,0) : new V(0,1,0);
        V u = axis.cross(helper).norm();
        V v = axis.cross(u).norm();
        int sides = 7;
        for (int i=0;i<sides;i++) {
            float t0=(float)(2*Math.PI*i/sides), t1=(float)(2*Math.PI*(i+1)/sides);
            V p0=a.add(u.mul((float)Math.cos(t0)*ra)).add(v.mul((float)Math.sin(t0)*ra));
            V p1=a.add(u.mul((float)Math.cos(t1)*ra)).add(v.mul((float)Math.sin(t1)*ra));
            V q0=c.add(u.mul((float)Math.cos(t0)*rb)).add(v.mul((float)Math.sin(t0)*rb));
            V q1=c.add(u.mul((float)Math.cos(t1)*rb)).add(v.mul((float)Math.sin(t1)*rb));
            float bark=0.19f + 0.045f*(float)Math.sin(i*13+seed);
            b.quad(p0,p1,q1,q0,u.mul((float)Math.cos((t0+t1)*0.5f)).add(v.mul((float)Math.sin((t0+t1)*0.5f))),
                    bark*1.22f,bark*0.88f,bark*0.68f);
        }
    }

    private void blossomCloud(Builder b, V center, float radius, Random r) {
        // Several overlapping blossom clusters create a soft, irregular canopy.
        for (int i=0;i<5;i++) {
            V p = center.add(new V((r.nextFloat()-0.5f)*radius*1.8f,
                    (r.nextFloat()-0.5f)*radius*1.45f,
                    (r.nextFloat()-0.5f)*radius*1.8f));
            float s=radius*(0.52f+r.nextFloat()*0.48f);
            float tint=r.nextFloat()*0.12f;
            sphere(b,p,s,0.88f+tint,0.55f+tint,0.72f+tint);
        }
    }

    private void sphere(Builder b, V c, float r, float red, float green, float blue) {
        int rings=5, segments=8;
        for(int y=0;y<rings;y++) {
            float p0=(float)(-Math.PI/2 + Math.PI*y/rings);
            float p1=(float)(-Math.PI/2 + Math.PI*(y+1)/rings);
            for(int x=0;x<segments;x++) {
                float t0=(float)(2*Math.PI*x/segments), t1=(float)(2*Math.PI*(x+1)/segments);
                V a=point(c,r,p0,t0), d=point(c,r,p0,t1), e=point(c,r,p1,t1), f=point(c,r,p1,t0);
                V n=a.sub(c).norm().add(d.sub(c).norm()).add(e.sub(c).norm()).norm();
                b.quad(a,f,e,d,n,red,green,blue);
            }
        }
    }
    private V point(V c,float r,float p,float t) {
        return c.add(new V((float)Math.cos(p)*(float)Math.cos(t)*r,
                (float)Math.sin(p)*r,(float)Math.cos(p)*(float)Math.sin(t)*r));
    }

    private void updatePetals(float dt) {
        for(Petal p:petals) {
            p.x += p.vx*dt + (float)Math.sin(elapsed*1.7f+p.phase)*0.10f*dt;
            p.y -= p.speed*dt;
            p.z += p.vz*dt;
            p.rotation += p.spin*dt;
            if(p.y < -1.0f || Math.abs(p.x)>3.8f) p.reset(random);
        }
    }
    private void drawPetals() {
        GLES20.glUseProgram(program);
        bindMesh(petalMesh);
        for(Petal p:petals) {
            Matrix.setIdentityM(model,0);
            Matrix.translateM(model,0,p.x,p.y,p.z);
            Matrix.rotateM(model,0,p.rotation,0,0,1);
            Matrix.scaleM(model,0,p.scale,p.scale,p.scale);
            setMatrices();
            GLES20.glDrawArrays(GLES20.GL_TRIANGLES,0,petalMesh.count);
        }
        unbindMesh();
    }
    private void drawMesh(Mesh mesh) {
        GLES20.glUseProgram(program);
        Matrix.setIdentityM(model,0);
        bindMesh(mesh); setMatrices();
        GLES20.glDrawArrays(GLES20.GL_TRIANGLES,0,mesh.count);
        unbindMesh();
    }
    private void setMatrices() {
        Matrix.multiplyMM(mvp,0,view,0,model,0);
        Matrix.multiplyMM(mvp,0,projection,0,mvp,0);
        GLES20.glUniformMatrix4fv(mvpHandle,1,false,mvp,0);
        GLES20.glUniformMatrix4fv(modelHandle,1,false,model,0);
        GLES20.glUniform3f(lightHandle,-0.45f,0.85f,0.55f);
    }
    private void bindMesh(Mesh m) {
        m.data.position(0); GLES20.glEnableVertexAttribArray(positionHandle);
        GLES20.glVertexAttribPointer(positionHandle,3,GLES20.GL_FLOAT,false,FLOATS_PER_VERTEX*4,m.data);
        m.data.position(3); GLES20.glEnableVertexAttribArray(normalHandle);
        GLES20.glVertexAttribPointer(normalHandle,3,GLES20.GL_FLOAT,false,FLOATS_PER_VERTEX*4,m.data);
        m.data.position(6); GLES20.glEnableVertexAttribArray(colorHandle);
        GLES20.glVertexAttribPointer(colorHandle,3,GLES20.GL_FLOAT,false,FLOATS_PER_VERTEX*4,m.data);
    }
    private void unbindMesh() {
        GLES20.glDisableVertexAttribArray(positionHandle);
        GLES20.glDisableVertexAttribArray(normalHandle);
        GLES20.glDisableVertexAttribArray(colorHandle);
    }
    private int createProgram(String vs,String fs) {
        int v=shader(GLES20.GL_VERTEX_SHADER,vs), f=shader(GLES20.GL_FRAGMENT_SHADER,fs);
        int p=GLES20.glCreateProgram(); GLES20.glAttachShader(p,v); GLES20.glAttachShader(p,f);
        GLES20.glLinkProgram(p); int[] ok=new int[1]; GLES20.glGetProgramiv(p,GLES20.GL_LINK_STATUS,ok,0);
        if(ok[0]==0) throw new RuntimeException("Shader link failed: "+GLES20.glGetProgramInfoLog(p));
        GLES20.glDeleteShader(v); GLES20.glDeleteShader(f); return p;
    }
    private int shader(int type,String src) {
        int s=GLES20.glCreateShader(type); GLES20.glShaderSource(s,src); GLES20.glCompileShader(s);
        int[] ok=new int[1]; GLES20.glGetShaderiv(s,GLES20.GL_COMPILE_STATUS,ok,0);
        if(ok[0]==0) throw new RuntimeException("Shader compile failed: "+GLES20.glGetShaderInfoLog(s));
        return s;
    }

    private static final class Petal {
        float x,y,z,vx,vz,speed,spin,rotation,scale,phase;
        Petal(Random r){reset(r); y=-0.8f+r.nextFloat()*2.6f;}
        void reset(Random r){x=(r.nextFloat()-0.5f)*4.4f;y=1.9f+r.nextFloat()*1.2f;
            z=(r.nextFloat()-0.5f)*2.8f;vx=(r.nextFloat()-0.5f)*0.48f;
            vz=(r.nextFloat()-0.5f)*0.20f;speed=0.22f+r.nextFloat()*0.42f;
            spin=-170+r.nextFloat()*340;rotation=r.nextFloat()*360;
            scale=0.45f+r.nextFloat()*0.85f;phase=r.nextFloat()*6.28f;}
    }
    private static final class Mesh {
        final FloatBuffer data; final int count;
        Mesh(float[] values){count=values.length/FLOATS_PER_VERTEX;
            data=ByteBuffer.allocateDirect(values.length*4).order(ByteOrder.nativeOrder()).asFloatBuffer();
            data.put(values).position(0);}
    }
    private static final class Builder {
        final List<Float> values=new ArrayList<>();
        void triangle(V a,V b,V c,V n,float r,float g,float blue){vertex(a,n,r,g,blue);vertex(b,n,r,g,blue);vertex(c,n,r,g,blue);}
        void quad(V a,V b,V c,V d,V n,float r,float g,float blue){triangle(a,b,c,n,r,g,blue);triangle(a,c,d,n,r,g,blue);}
        void vertex(V p,V n,float r,float g,float b){values.add(p.x);values.add(p.y);values.add(p.z);
            values.add(n.x);values.add(n.y);values.add(n.z);values.add(r);values.add(g);values.add(b);}
        Mesh toMesh(){float[] a=new float[values.size()];for(int i=0;i<a.length;i++)a[i]=values.get(i);return new Mesh(a);}
    }
    private static final class V {
        final float x,y,z; V(float x,float y,float z){this.x=x;this.y=y;this.z=z;}
        V add(V o){return new V(x+o.x,y+o.y,z+o.z);} V sub(V o){return new V(x-o.x,y-o.y,z-o.z);}
        V mul(float s){return new V(x*s,y*s,z*s);} float len(){return (float)Math.sqrt(x*x+y*y+z*z);}
        V norm(){float l=Math.max(0.00001f,len());return mul(1f/l);}
        V cross(V o){return new V(y*o.z-z*o.y,z*o.x-x*o.z,x*o.y-y*o.x);}
    }
}
