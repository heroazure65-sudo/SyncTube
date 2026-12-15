const vertexSource = [
  "attribute vec3 aPosition;",
  "attribute vec3 aNormal;",
  "attribute vec2 aUv;",
  "uniform mat4 uMvp;",
  "uniform mat4 uModel;",
  "varying vec3 vNormal;",
  "varying vec2 vUv;",
  "void main() {",
  "  vNormal = normalize(mat3(uModel) * aNormal);",
  "  vUv = aUv;",
  "  gl_Position = uMvp * vec4(aPosition, 1.0);",
  "}"
].join("\n");
const fragmentSource = [
  "precision mediump float;",
  "uniform vec3 uColor;",
  "uniform int uMode;",
  "varying vec3 vNormal;",
  "varying vec2 vUv;",
  "void main() {",
  "  vec3 color = uColor;",
  "  if (uMode == 1) {",
  "    float sky = smoothstep(0.0, 1.0, vUv.y);",
  "    color = mix(vec3(0.105, 0.13, 0.22), vec3(0.43, 0.34, 0.53), sky);",
  "    float ridgeA = 0.28 + 0.09 * sin(vUv.x * 8.0) + 0.045 * cos(vUv.x * 17.0);",
  "    float ridgeB = 0.18 + 0.05 * sin(vUv.x * 12.0 + 1.2);",
  "    if (vUv.y < ridgeA) color = vec3(0.20, 0.25, 0.36);",
  "    if (vUv.y < ridgeB) color = vec3(0.115, 0.16, 0.25);",
  "    float moon = 1.0 - smoothstep(0.038, 0.048, distance(vUv, vec2(0.77, 0.73)));",
  "    color = mix(color, vec3(0.98, 0.82, 0.69), moon);",
  "    float glow = 1.0 - smoothstep(0.04, 0.32, distance(vUv, vec2(0.77, 0.73)));",
  "    color += vec3(0.14, 0.075, 0.08) * glow;",
  "  }",
  "  float light = 0.68 + max(dot(normalize(vNormal), normalize(vec3(-0.45, 0.65, 1.0))), 0.0) * 0.34;",
  "  gl_FragColor = vec4(color * light, 1.0);",
  "}"
].join("\n");

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(message || "WebGL shader compilation failed");
  }
  return shader;
}
function createProgram(gl) {
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertexSource));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragmentSource));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  return program;
}
function mesh(gl, positions, normals, uvs, indices) {
  const interleaved = [];
  for (let i = 0; i < positions.length / 3; i++) {
    interleaved.push(
      positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2],
      normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2],
      uvs[i * 2], uvs[i * 2 + 1]
    );
  }
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(interleaved), gl.STATIC_DRAW);
  let indexBuffer = null;
  if (indices) {
    indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(indices), gl.STATIC_DRAW);
  }
  return { buffer, indexBuffer, count: indices ? indices.length : positions.length / 3, indexed: Boolean(indices) };
}
function boxMesh(gl) {
  const p = [], n = [], uv = [];
  const faces = [
    [[-1,-1,1],[1,-1,1],[1,1,1],[-1,1,1],[0,0,1]],
    [[1,-1,-1],[-1,-1,-1],[-1,1,-1],[1,1,-1],[0,0,-1]],
    [[-1,-1,-1],[-1,-1,1],[-1,1,1],[-1,1,-1],[-1,0,0]],
    [[1,-1,1],[1,-1,-1],[1,1,-1],[1,1,1],[1,0,0]],
    [[-1,1,1],[1,1,1],[1,1,-1],[-1,1,-1],[0,1,0]],
    [[-1,-1,-1],[1,-1,-1],[1,-1,1],[-1,-1,1],[0,-1,0]]
  ];
  for (const face of faces) {
    for (const index of [0,1,2,0,2,3]) {
      p.push(...face[index]); n.push(...face[4]);
      uv.push(index === 0 || index === 3 ? 0 : 1, index < 2 ? 0 : 1);
    }
  }
  return mesh(gl, p, n, uv, null);
}
function quadMesh(gl) {
  return mesh(gl,
    [-.5,-.5,0, .5,-.5,0, .5,.5,0, -.5,-.5,0, .5,.5,0, -.5,.5,0],
    [0,0,1, 0,0,1, 0,0,1, 0,0,1, 0,0,1, 0,0,1],
    [0,0, 1,0, 1,1, 0,0, 1,1, 0,1], null
  );
}
function sphereMesh(gl, segments = 14, rings = 10) {
  const p = [], n = [], uv = [], ix = [];
  for (let y = 0; y <= rings; y++) {
    const v = y / rings, phi = v * Math.PI;
    for (let x = 0; x <= segments; x++) {
      const u = x / segments, theta = u * Math.PI * 2;
      const px = -Math.cos(theta) * Math.sin(phi);
      const py = Math.cos(phi), pz = Math.sin(theta) * Math.sin(phi);
      p.push(px,py,pz); n.push(px,py,pz); uv.push(u,1-v);
    }
  }
  for (let y = 0; y < rings; y++) for (let x = 0; x < segments; x++) {
    const a = y * (segments + 1) + x, b = a + segments + 1;
    ix.push(a,b,a+1,b,b+1,a+1);
  }
  return mesh(gl,p,n,uv,ix);
}
function triangleMesh(gl) {
  return mesh(gl,[-.28,-.38,0,.42,0,0,-.28,.38,0],[0,0,1,0,0,1,0,0,1],[0,0,1,.5,0,1],null);
}
function identity() { return new Float32Array([1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1]); }
function multiply(a,b) {
  const out = new Float32Array(16);
  for (let col=0;col<4;col++) for (let row=0;row<4;row++)
    out[col*4+row]=a[row]*b[col*4]+a[4+row]*b[col*4+1]+a[8+row]*b[col*4+2]+a[12+row]*b[col*4+3];
  return out;
}
function translation(x,y,z) { const m=identity();m[12]=x;m[13]=y;m[14]=z;return m; }
function scaling(x,y,z) { const m=identity();m[0]=x;m[5]=y;m[10]=z;return m; }
function rotationX(a) { const c=Math.cos(a),s=Math.sin(a);return new Float32Array([1,0,0,0,0,c,s,0,0,-s,c,0,0,0,0,1]); }
function rotationY(a) { const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,0,-s,0,0,1,0,0,s,0,c,0,0,0,0,1]); }
function rotationZ(a) { const c=Math.cos(a),s=Math.sin(a);return new Float32Array([c,s,0,0,-s,c,0,0,0,0,1,0,0,0,0,1]); }
function model(x,y,z,sx,sy,sz,rx=0,ry=0,rz=0) {
  let m=translation(x,y,z);m=multiply(m,rotationY(ry));m=multiply(m,rotationX(rx));m=multiply(m,rotationZ(rz));return multiply(m,scaling(sx,sy,sz));
}
function perspective(fov,aspect,near,far) {
  const f=1/Math.tan(fov/2),nf=1/(near-far);
  return new Float32Array([f/aspect,0,0,0,0,f,0,0,0,0,(far+near)*nf,-1,0,0,(2*far*near)*nf,0]);
}

export function mountHomeScene(root) {
  if (!(root instanceof HTMLElement) || root.dataset.webglMounted === "true") return;
  root.dataset.webglMounted = "true";
  const canvas = document.createElement("canvas");
  canvas.className = "home-scene-webgl";
  canvas.setAttribute("aria-hidden","true");
  root.append(canvas);
  try {
    const gl = canvas.getContext("webgl",{alpha:true,antialias:true,depth:true,powerPreference:"low-power"});
    if (!gl) throw new Error("WebGL unavailable");
    const program=createProgram(gl), box=boxMesh(gl), quad=quadMesh(gl), sphere=sphereMesh(gl), triangle=triangleMesh(gl);
    const loc={
      position:gl.getAttribLocation(program,"aPosition"),normal:gl.getAttribLocation(program,"aNormal"),
      uv:gl.getAttribLocation(program,"aUv"),mvp:gl.getUniformLocation(program,"uMvp"),
      model:gl.getUniformLocation(program,"uModel"),color:gl.getUniformLocation(program,"uColor"),
      mode:gl.getUniformLocation(program,"uMode")
    };
    gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(program);
    let projectionMatrix=perspective(43*Math.PI/180,1,.1,40);
    let frameId=0,visible=true,pageVisible=!document.hidden,lastFrame=0;
    const reduceMotion=window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    function resize() {
      const rect=root.getBoundingClientRect(),dpr=Math.min(window.devicePixelRatio||1,1.25);
      const width=Math.max(1,Math.round(rect.width*dpr)),height=Math.max(1,Math.round(rect.height*dpr));
      if(canvas.width!==width||canvas.height!==height) {
        canvas.width=width;canvas.height=height;gl.viewport(0,0,width,height);
        projectionMatrix=perspective(43*Math.PI/180,Math.max(.45,width/height),.1,40);
      }
      draw(0);
    }
    function drawObject(geometry,color,transform,mode=0,parent=null) {
      const world=parent?multiply(parent,transform):transform;
      const view=translation(0,0,-5.15),mvp=multiply(projectionMatrix,multiply(view,world));
      gl.bindBuffer(gl.ARRAY_BUFFER,geometry.buffer);
      const stride=32;
      gl.enableVertexAttribArray(loc.position);gl.vertexAttribPointer(loc.position,3,gl.FLOAT,false,stride,0);
      gl.enableVertexAttribArray(loc.normal);gl.vertexAttribPointer(loc.normal,3,gl.FLOAT,false,stride,12);
      gl.enableVertexAttribArray(loc.uv);gl.vertexAttribPointer(loc.uv,2,gl.FLOAT,false,stride,24);
      if(geometry.indexed) gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,geometry.indexBuffer);
      gl.uniformMatrix4fv(loc.mvp,false,mvp);gl.uniformMatrix4fv(loc.model,false,world);
      gl.uniform3fv(loc.color,color);gl.uniform1i(loc.mode,mode);
      if(geometry.indexed) gl.drawElements(gl.TRIANGLES,geometry.count,gl.UNSIGNED_SHORT,0);
      else gl.drawArrays(gl.TRIANGLES,0,geometry.count);
    }
    function draw(time) {
      gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
      const t=reduceMotion?0:time*.00035,tilt=Math.sin(t)*.035;
      const frame=model(-.04,-.02,.12,1.28,.91,.075,.045,-.13+tilt,-.035);
      const back=model(.25,.15,-.38,1.15,.78,.045,.04,.18,-.04);
      drawObject(box,[.19,.18,.25],back);
      drawObject(quad,[.25,.24,.32],multiply(multiply(back,translation(0,0,.047)),scaling(1.72,1.55,1)));
      drawObject(box,[.20,.19,.26],frame);
      drawObject(quad,[.4,.34,.53],multiply(frame,translation(0,0,.077)));
      drawObject(quad,[1,1,1],multiply(multiply(frame,translation(0,0,.085)),scaling(1.76,1.54,1)),1);
      drawObject(sphere,[.88,.77,.69],model(.75,.48,.25,.115,.115,.115));
      drawObject(sphere,[.86,.81,.95],model(0,0,.255,.19,.19,.12));
      drawObject(triangle,[.20,.18,.27],model(.025,0,.455,.105,.15,.02));
      drawObject(sphere,[.68,.57,.92],model(-1.10,-.69,.28,.15,.15,.13));
      drawObject(sphere,[.91,.65,.55],model(-.79,-.82,.31,.13,.13,.12));
      drawObject(sphere,[.53,.76,.70],model(-.47,-.91,.31,.115,.115,.105));
      drawObject(sphere,[.70,.60,.96],model(1.22,.95,-.05,.07,.07,.07));
      drawObject(sphere,[.96,.72,.58],model(-1.30,.70,-.10,.05,.05,.05));
    }
    const tick=(now)=>{
      frameId=0;if(!visible||!pageVisible)return;
      if(reduceMotion||now-lastFrame>=50){draw(now);lastFrame=now;}
      if(!reduceMotion)frameId=requestAnimationFrame(tick);
    };
    const start=()=>{if(!frameId&&visible&&pageVisible&&!reduceMotion)frameId=requestAnimationFrame(tick);else if(reduceMotion&&visible&&pageVisible)draw(0);};
    const stop=()=>{if(frameId)cancelAnimationFrame(frameId);frameId=0;};
    const observer=new IntersectionObserver(entries=>{visible=Boolean(entries[0]?.isIntersecting);if(visible)start();else stop();},{threshold:.08});
    observer.observe(root);
    document.addEventListener("visibilitychange",()=>{pageVisible=!document.hidden;if(pageVisible)start();else stop();});
    const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(root);
    window.addEventListener("resize",resize,{passive:true});
    canvas.addEventListener("webglcontextlost",event=>{event.preventDefault();stop();root.classList.remove("webgl-ready");});
    root.classList.add("webgl-ready");resize();start();
  } catch(error) {
    canvas.remove();root.classList.remove("webgl-ready");
    console.info("[SyncTube] Using the lightweight CSS scene:",error.message);
  }
}
