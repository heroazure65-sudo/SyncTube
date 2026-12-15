/* SyncTube Sakura: independently authored, isolated WebGL scene. */
(() => {
 const canvas=document.getElementById("sakuraCanvas"),stage=document.getElementById("sakuraStage");
 if(!canvas||!stage)return;
 const reduced=matchMedia("(prefers-reduced-motion: reduce)");
 const gl=canvas.getContext("webgl",{alpha:true,antialias:true,depth:true,powerPreference:"low-power",preserveDrawingBuffer:false});
 if(!gl){stage.classList.add("sakura-fallback");return;}
 const vertex=[
 "attribute vec3 aPosition; attribute vec3 aColor;",
 "uniform mat4 uProjection; uniform mat4 uView; uniform float uTime; uniform float uWind; uniform float uPointSize;",
 "varying vec3 vColor;",
 "void main(){vec3 p=aPosition; float sway=sin(uTime*.62+p.y*1.35+p.z*1.7)*uWind;",
 "p.x+=sway*(.018+p.y*.018); p.z+=cos(uTime*.38+p.y)*uWind*.018;",
 "gl_Position=uProjection*uView*vec4(p,1.0); gl_PointSize=uPointSize; vColor=aColor;}"
 ].join("\n");
 const fragment=["precision mediump float; varying vec3 vColor;","void main(){gl_FragColor=vec4(vColor,1.0);}"].join("\n");
 function compile(type,src){const s=gl.createShader(type);gl.shaderSource(s,src);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)){console.warn("[Sakura] shader:",gl.getShaderInfoLog(s));gl.deleteShader(s);return null;}return s;}
 const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment);
 if(!vs||!fs){stage.classList.add("sakura-fallback");return;}
 const program=gl.createProgram();gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);
 if(!gl.getProgramParameter(program,gl.LINK_STATUS)){stage.classList.add("sakura-fallback");return;}
 const loc={p:gl.getAttribLocation(program,"aPosition"),c:gl.getAttribLocation(program,"aColor"),projection:gl.getUniformLocation(program,"uProjection"),view:gl.getUniformLocation(program,"uView"),time:gl.getUniformLocation(program,"uTime"),wind:gl.getUniformLocation(program,"uWind"),size:gl.getUniformLocation(program,"uPointSize")};
 let seed=827361;const rnd=()=>((seed=(seed*1664525+1013904223)>>>0)/4294967296),range=(a,b)=>a+(b-a)*rnd();
 const P=[],C=[],browns=[[.19,.12,.10],[.27,.16,.12],[.35,.22,.16]],pinks=[[1,.72,.80],[.98,.82,.86],[.91,.49,.63],[1,.91,.92],[.82,.35,.52]],greens=[[.30,.43,.28],[.42,.53,.34],[.53,.59,.39]];
 function tri(a,b,c,col){for(const p of [a,b,c]){P.push(...p);C.push(...col);}}
 function cylinder(a,b,r1,r2,n=7){
  const d=[b[0]-a[0],b[1]-a[1],b[2]-a[2]],l=Math.hypot(...d)||1,axis=d.map(x=>x/l);
  let u=[axis[2],0,-axis[0]];if(Math.hypot(...u)<.001)u=[1,0,0];let ul=Math.hypot(...u);u=u.map(x=>x/ul);
  const v=[axis[1]*u[2]-axis[2]*u[1],axis[2]*u[0]-axis[0]*u[2],axis[0]*u[1]-axis[1]*u[0]],col=browns[Math.floor(rnd()*browns.length)];
  for(let i=0;i<n;i++){const t=i/n*Math.PI*2,q=(i+1)/n*Math.PI*2;
   const point=(base,r,ang)=>[base[0]+(u[0]*Math.cos(ang)+v[0]*Math.sin(ang))*r,base[1]+(u[1]*Math.cos(ang)+v[1]*Math.sin(ang))*r,base[2]+(u[2]*Math.cos(ang)+v[2]*Math.sin(ang))*r];
   const p=point(a,r1,t),p2=point(a,r1,q),q1=point(b,r2,t),q2=point(b,r2,q);tri(p,p2,q1,col);tri(p2,q2,q1,col);
  }
 }
 function flower(c,scale){
  const base=pinks[Math.floor(rnd()*pinks.length)],offset=range(-.12,.12);
  for(let k=0;k<5;k++){const a=k/5*Math.PI*2+offset,inner=.035*scale,outer=range(.13,.18)*scale;
   const center=[c[0]+Math.cos(a)*inner,c[1]+Math.sin(a)*inner,c[2]+range(-.025,.025)],side=[-Math.sin(a),Math.cos(a),0],forward=[Math.cos(a),Math.sin(a),range(-.12,.12)];
   const tip=[center[0]+forward[0]*outer,center[1]+forward[1]*outer,center[2]+forward[2]*outer];
   const left=[center[0]+side[0]*.055*scale,center[1]+side[1]*.055*scale,center[2]+.012*scale],right=[center[0]-side[0]*.055*scale,center[1]-side[1]*.055*scale,center[2]+.012*scale];
   const col=base.map(x=>Math.min(1,x*range(.94,1.05)));tri(center,left,tip,col);tri(center,tip,right,col);
  }
  for(let i=0;i<6;i++){const a=i/6*Math.PI*2,b=(i+1)/6*Math.PI*2;tri(c,[c[0]+Math.cos(a)*.025*scale,c[1]+Math.sin(a)*.025*scale,c[2]+.018],[c[0]+Math.cos(b)*.025*scale,c[1]+Math.sin(b)*.025*scale,c[2]+.018],[.95,.72,.42]);}
 }
 function branch(start,dir,len,r,depth){
  const end=[start[0]+dir[0]*len,start[1]+dir[1]*len,start[2]+dir[2]*len];cylinder(start,end,r,r*.68,depth>1?7:6);
  if(depth<=0){flower(end,range(.78,1.12));return;}
  const count=depth===4?3:2+(rnd()>.48?1:0);
  for(let i=0;i<count;i++){const side=(i-(count-1)/2)*.78+range(-.28,.28),d=[dir[0]*.48+Math.sin(side)*.78,dir[1]*.45+range(.28,.72),dir[2]*.35+Math.cos(side)*.48],dl=Math.hypot(...d);branch(end,d.map(x=>x/dl),len*range(.62,.79),r*.67,depth-1);}
  if(depth===2&&rnd()>.42)flower(end,.72);
 }
 function leaf(at,angle,size){const tip=[at[0]+Math.cos(angle)*size,at[1]+Math.sin(angle)*size,at[2]+range(-.04,.04)],mid=[(at[0]+tip[0])/2,(at[1]+tip[1])/2+size*.12,(at[2]+tip[2])/2+.025];tri(at,mid,tip,greens[Math.floor(rnd()*greens.length)]);}
 const root=[0,-2.35,0],top=[-.12,.15,.02];cylinder(root,[-.08,-.95,0],.20,.16,10);cylinder([-.08,-.95,0],top,.16,.095,9);
 branch(top,[-.88,.42,.12],2.05,.105,4);branch(top,[.74,.60,-.08],2.22,.105,4);branch([-.04,-.55,.02],[.10,.95,.08],1.95,.11,4);
 branch([-.06,-.25,.02],[-.42,.70,-.62],1.65,.075,3);branch([-.02,-.18,.02],[.46,.65,.62],1.72,.075,3);
 for(let i=0;i<24;i++){const x=range(-2.35,2.35),y=range(.3,2.9);if(x*x/5.6+(y-1.65)*(y-1.65)/2.9<1.15)leaf([x,y,range(-.5,.5)],range(0,Math.PI*2),range(.12,.23));}
 const staticP=new Float32Array(P),staticC=new Float32Array(C),staticBuffer=gl.createBuffer(),colorBuffer=gl.createBuffer();
 gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.bufferData(gl.ARRAY_BUFFER,staticP,gl.STATIC_DRAW);
 gl.bindBuffer(gl.ARRAY_BUFFER,colorBuffer);gl.bufferData(gl.ARRAY_BUFFER,staticC,gl.STATIC_DRAW);
 const falling=Array.from({length:26},()=>({x:range(-2.7,2.7),y:range(-2.3,2.9),z:range(-.8,.8),speed:range(.12,.27),phase:range(0,6.28)}));
 const dynamicP=new Float32Array(falling.length*3),dynamicC=new Float32Array(falling.length*3);
 falling.forEach((_,i)=>dynamicC.set([1,.68,.78],i*3));
 const dynamicBuffer=gl.createBuffer(),dynamicColor=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,dynamicColor);gl.bufferData(gl.ARRAY_BUFFER,dynamicC,gl.STATIC_DRAW);
 gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
 const projection=new Float32Array(16),view=new Float32Array(16);
 function perspective(o,fovy,aspect,near,far){const f=1/Math.tan(fovy/2);o.fill(0);o[0]=f/aspect;o[5]=f;o[10]=(far+near)/(near-far);o[11]=-1;o[14]=2*far*near/(near-far);}
 function lookAt(o,e,c,u){let z=e.map((v,i)=>v-c[i]),l=Math.hypot(...z);z=z.map(v=>v/l);let x=[u[1]*z[2]-u[2]*z[1],u[2]*z[0]-u[0]*z[2],u[0]*z[1]-u[1]*z[0]];l=Math.hypot(...x);x=x.map(v=>v/l);const y=[z[1]*x[2]-z[2]*x[1],z[2]*x[0]-z[0]*x[2],z[0]*x[1]-z[1]*x[0]];o.set([x[0],y[0],z[0],0,x[1],y[1],z[1],0,x[2],y[2],z[2],0,-(x[0]*e[0]+x[1]*e[1]+x[2]*e[2]),-(y[0]*e[0]+y[1]*e[1]+y[2]*e[2]),-(z[0]*e[0]+z[1]*e[1]+z[2]*e[2]),1]);}
 let w=1,h=1,dpr=1,raf=0,last=0,time=0,visible=true,lost=false,tilt=0,targetTilt=0;
 function resize(){const r=stage.getBoundingClientRect();w=Math.max(1,r.width);h=Math.max(1,r.height);dpr=Math.min(innerWidth<700?1.05:1.35,devicePixelRatio||1);canvas.width=Math.floor(w*dpr);canvas.height=Math.floor(h*dpr);gl.viewport(0,0,canvas.width,canvas.height);perspective(projection,Math.PI/4,canvas.width/canvas.height,.1,80);}
 const ro=new ResizeObserver(resize);ro.observe(stage);resize();
 const io=new IntersectionObserver(entries=>{visible=!!entries[0]?.isIntersecting;visible?start():stop();},{threshold:.02});io.observe(stage);
 document.addEventListener("visibilitychange",()=>document.hidden?stop():start(),{passive:true});
 canvas.addEventListener("pointermove",e=>{const r=canvas.getBoundingClientRect();targetTilt=((e.clientX-r.left)/r.width-.5)*.12;},{passive:true});
 canvas.addEventListener("pointerleave",()=>targetTilt=0,{passive:true});
 canvas.addEventListener("webglcontextlost",e=>{e.preventDefault();lost=true;stop();stage.classList.add("sakura-fallback");});
 canvas.addEventListener("webglcontextrestored",()=>{lost=false;stage.classList.remove("sakura-fallback");start();});
 function draw(now){raf=0;if(!visible||document.hidden||lost)return;const dt=Math.min(.05,(now-last)/1000||0);last=now;if(!reduced.matches)time+=dt;tilt+=(targetTilt-tilt)*.035;
  falling.forEach((p,i)=>{if(!reduced.matches){p.y-=p.speed*dt;p.x+=Math.sin(time*.7+p.phase)*dt*.12;if(p.y< -2.65){p.y=3;p.x=range(-2.7,2.7);}}dynamicP.set([p.x,p.y,p.z],i*3);});
  gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);lookAt(view,[tilt*8-.72,1,10.2],[-.72,.2,0],[0,1,0]);gl.useProgram(program);
  gl.uniformMatrix4fv(loc.projection,false,projection);gl.uniformMatrix4fv(loc.view,false,view);gl.uniform1f(loc.time,time);gl.uniform1f(loc.wind,reduced.matches?0:1);gl.uniform1f(loc.size,4.2*dpr);
  gl.bindBuffer(gl.ARRAY_BUFFER,staticBuffer);gl.enableVertexAttribArray(loc.p);gl.vertexAttribPointer(loc.p,3,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ARRAY_BUFFER,colorBuffer);gl.enableVertexAttribArray(loc.c);gl.vertexAttribPointer(loc.c,3,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLES,0,staticP.length/3);
  if(!reduced.matches){gl.bindBuffer(gl.ARRAY_BUFFER,dynamicBuffer);gl.bufferData(gl.ARRAY_BUFFER,dynamicP,gl.DYNAMIC_DRAW);gl.enableVertexAttribArray(loc.p);gl.vertexAttribPointer(loc.p,3,gl.FLOAT,false,0,0);gl.bindBuffer(gl.ARRAY_BUFFER,dynamicColor);gl.enableVertexAttribArray(loc.c);gl.vertexAttribPointer(loc.c,3,gl.FLOAT,false,0,0);gl.drawArrays(gl.POINTS,0,falling.length);}
  if(!reduced.matches)raf=requestAnimationFrame(draw);
 }
 function start(){if(!raf&&visible&&!document.hidden&&!lost){last=performance.now();raf=requestAnimationFrame(draw);}}
 function stop(){if(raf){cancelAnimationFrame(raf);raf=0;}}
 reduced.addEventListener?.("change",()=>{stop();start();});start();
})();