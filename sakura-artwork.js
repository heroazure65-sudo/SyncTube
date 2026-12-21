/* SyncTube user-artwork effects: softly drifting fireflies and painted river reflections. */
(() => {
  "use strict";
  const canvas=document.getElementById("sakuraArtworkEffects");
  const image=document.querySelector(".sakura-art-image");
  if(!canvas||!image)return;
  const ctx=canvas.getContext("2d",{alpha:true,desynchronized:true});
  if(!ctx)return;
  const W=960,H=432,TAU=Math.PI*2;
  const reduced=matchMedia("(prefers-reduced-motion: reduce)");
  const coarse=matchMedia("(pointer: coarse)");
  let vw=0,vh=0,dpr=1,scale=1,ox=0,oy=0,raf=0,last=0,time=0,running=false,flies=[];
  const rand=(a,b)=>a+Math.random()*(b-a);

  function fit(){
    const bounds=canvas.parentElement?.getBoundingClientRect();
    vw=Math.max(320,bounds?.width||innerWidth); vh=Math.max(320,bounds?.height||innerHeight);
    const mobile=coarse.matches||vw<720;
    dpr=Math.min(devicePixelRatio||1,mobile?1.12:1.4);
    const targetW=mobile?vh:vw, targetH=mobile?vw:vh;
    canvas.width=Math.round(targetW*dpr); canvas.height=Math.round(targetH*dpr);
    canvas.style.width=targetW+"px"; canvas.style.height=targetH+"px";
    scale=mobile?Math.min(targetW/W,targetH/H):Math.max(targetW/W,targetH/H);
    ox=(targetW-W*scale)/2; oy=(targetH-H*scale)/2;
    image.dataset.fit=mobile?"contain":"cover";
    seedFlies(mobile?10:18);
  }
  function seedFlies(n){
    const zones=[[.10,.22,.08,.20],[.22,.40,.08,.18],[.31,.76,.07,.11],[.86,.70,.07,.12],[.94,.84,.04,.07],[.76,.84,.06,.06],[.43,.08,.06,.05],[.29,.91,.05,.04]];
    flies=Array.from({length:n},(_,i)=>{
      const a=zones[i%zones.length];
      return{x:rand(a[0]-a[2],a[0]+a[2])*W,y:rand(a[1]-a[3],a[1]+a[3])*H,
        phase:rand(0,TAU),dx:rand(-.08,.08),r:rand(1,2.2),glow:rand(10,19),pulse:rand(.75,1.3)};
    });
  }
  function river(g){
    g.beginPath();g.moveTo(535,-12);
    g.bezierCurveTo(558,55,575,105,554,155);
    g.bezierCurveTo(530,207,448,234,410,270);
    g.bezierCurveTo(382,302,396,360,410,448);
    g.lineTo(680,448);
    g.bezierCurveTo(659,370,640,322,653,275);
    g.bezierCurveTo(678,212,698,169,687,119);
    g.bezierCurveTo(678,66,686,24,704,-12);g.closePath();
  }
  function water(g,t){
    g.save();river(g);g.clip();
    let grad=g.createLinearGradient(370,80,710,360);
    grad.addColorStop(0,"rgba(226,144,193,0)");
    grad.addColorStop(.32,"rgba(222,148,195,.19)");
    grad.addColorStop(.58,"rgba(188,220,224,.18)");
    grad.addColorStop(1,"rgba(113,191,197,.08)");
    g.fillStyle=grad;g.fillRect(360,0,380,H);
    g.save();g.globalCompositeOperation="screen";
    const flow=Math.sin(t*.00022)*8;
    const ribbon=g.createLinearGradient(490+flow,0,640-flow,H);
    ribbon.addColorStop(0,"rgba(205,229,236,0)");
    ribbon.addColorStop(.24,"rgba(213,233,235,.10)");
    ribbon.addColorStop(.52,"rgba(228,245,237,.23)");
    ribbon.addColorStop(.78,"rgba(217,190,224,.13)");
    ribbon.addColorStop(1,"rgba(194,223,232,0)");
    g.fillStyle=ribbon;g.beginPath();g.moveTo(510+flow,-10);
    g.bezierCurveTo(568+flow,120,470-flow,265,535+flow,H+20);
    g.lineTo(638+flow,H+20);g.bezierCurveTo(572-flow,275,683+flow,120,606-flow,-10);
    g.closePath();g.fill();g.restore();

    const mobile=coarse.matches||vw<720,count=mobile?30:54;
    for(let i=0;i<count;i++){
      const depth=i/count,y=8+depth*(H-16);
      const cx=548+Math.sin(depth*8.1+t*.00019)*(30+depth*15);
      const x=cx+Math.sin(i*2.31+t*.00013)*(38+depth*74)*.58;
      const len=(8+(i%7)*3.8)*(.56+depth*.95);
      const wave=Math.sin(t*(.001+depth*.00035)+i*1.71);
      const a=.07+.13*(.5+.5*Math.sin(t*.00135+i*1.83));
      g.strokeStyle=i%5===0?"rgba(255,218,180,"+(a*.75)+")":"rgba(215,239,240,"+a+")";
      g.lineWidth=.55+depth+(i%4===0?.45:0);g.lineCap="round";
      g.beginPath();g.moveTo(x-len,y);
      g.quadraticCurveTo(x,y+wave*(1.4+depth*1.7),x+len,y+Math.cos(t*.0013+i)*.8);g.stroke();
    }
    for(let i=0;i<10;i++){
      const y=(i*43+(t*(.010+i*.0003))%432)%432;
      const x=535+Math.sin(i*1.9+t*.00025)*(27+i*3),len=13+(i%4)*8;
      const a=.09+.13*(.5+.5*Math.sin(t*.0018+i));
      g.strokeStyle=i%3===0?"rgba(255,225,199,"+a+")":"rgba(239,250,247,"+a+")";
      g.lineWidth=i%3===0?1.7:1.05;g.beginPath();g.moveTo(x-len,y);
      g.quadraticCurveTo(x,y-2+Math.sin(t*.001+i),x+len,y+1);g.stroke();
    }
    for(let i=0;i<12;i++){
      const x=428+((i*41+t*(.008+i*.0002))%235);
      const y=45+((i*53+Math.sin(t*.0006+i)*12)%335);
      const a=.07+.14*(.5+.5*Math.sin(t*.0014+i*2));
      g.fillStyle="rgba(235,248,247,"+a+")";g.beginPath();
      g.ellipse(x,y,1.5+(i%3),.65+(i%2)*.4,-.08,0,TAU);g.fill();
    }
    g.restore();
  }
  function firefly(g,f,t){
    const pulse=.35+.65*(.5+.5*Math.sin(t*.0021*f.pulse+f.phase));
    const r=f.glow*(.72+pulse*.45);
    const h=g.createRadialGradient(f.x,f.y,0,f.x,f.y,r);
    h.addColorStop(0,"rgba(255,248,191,"+(.34*pulse)+")");
    h.addColorStop(.18,"rgba(255,220,126,"+(.20*pulse)+")");
    h.addColorStop(.55,"rgba(226,199,112,"+(.06*pulse)+")");
    h.addColorStop(1,"rgba(226,199,112,0)");
    g.fillStyle=h;g.beginPath();g.arc(f.x,f.y,r,0,TAU);g.fill();
    g.save();g.globalAlpha=.5+pulse*.48;g.fillStyle="#fff3bb";
    g.beginPath();g.ellipse(f.x,f.y,f.r*1.35,f.r*.78,-.25,0,TAU);g.fill();
    g.fillStyle="#fffde2";g.beginPath();g.arc(f.x,f.y,Math.max(.55,f.r*.48),0,TAU);g.fill();g.restore();
  }
  function draw(t){
    ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);
    ctx.setTransform(dpr*scale,0,0,dpr*scale,dpr*ox,dpr*oy);
    water(ctx,t);
    for(const f of flies){
      f.x+=f.dx*.02+Math.sin(t*.0007+f.phase)*.002;
      f.y+=Math.sin(t*.00065+f.phase*1.4)*.004;
      firefly(ctx,f,t);
    }
  }
  function frame(now){
    if(!running||document.hidden)return;
    const fps=coarse.matches||vw<720?24:30;
    if(now-last<1000/fps){raf=requestAnimationFrame(frame);return;}
    const delta=Math.min(40,now-(last||now));last=now;time+=delta;draw(time);
    raf=requestAnimationFrame(frame);
  }
  function start(){
    if(document.hidden)return;
    if(reduced.matches){stop();draw(0);return;}
    if(running)return;
    running=true;last=0;raf=requestAnimationFrame(frame);
  }
  function stop(){running=false;if(raf)cancelAnimationFrame(raf);raf=0;}
  fit();image.addEventListener("load",fit,{once:true});
  if(typeof ResizeObserver!=="undefined"&&canvas.parentElement){
    const artworkResizeObserver=new ResizeObserver(()=>{fit();if(reduced.matches)draw(0);else last=0;});
    artworkResizeObserver.observe(canvas.parentElement);
  }
  addEventListener("resize",()=>{fit();if(reduced.matches)draw(0);else last=0;},{passive:true});
  document.addEventListener("visibilitychange",()=>document.hidden?stop():start());
  reduced.addEventListener?.("change",()=>{if(reduced.matches){stop();draw(0);}else start();});
  addEventListener("pagehide",stop,{once:true});start();
})();