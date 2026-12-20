/* SyncTube Sakura Garden — procedural 2D scene. No image/video assets, no WebGL. */
(() => {
  "use strict";
  const canvas = document.getElementById("sakuraGardenCanvas");
  if (!canvas) return;
  const ctx = canvas.getContext("2d", { alpha: false, desynchronized: true });
  if (!ctx) return;

  const TAU = Math.PI * 2;
  const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const coarsePointer = window.matchMedia("(pointer: coarse)");
  const base = document.createElement("canvas");
  const baseCtx = base.getContext("2d", { alpha: false });
  const palette = ["#f8cde1", "#f5b9d5", "#ed9fc6", "#ffe0ec", "#d98db9", "#f6d5e2", "#e8a9cd"];
  let width = 0, height = 0, dpr = 1, raf = 0, lastFrame = 0, elapsed = 0;
  let petals = [], stars = [], lanterns = [], clouds = [], bloomSprites = [];
  let pointerX = 0, pointerY = 0, targetX = 0, targetY = 0;
  let running = false, disposed = false;
  const rand = (seed) => {
    let value = seed >>> 0;
    return () => {
      value = (value * 1664525 + 1013904223) >>> 0;
      return value / 4294967296;
    };
  };

  function pathPond(g, w, h) {
    g.beginPath();
    g.moveTo(w * 0.405, h * 0.635);
    g.bezierCurveTo(w * 0.465, h * 0.615, w * 0.545, h * 0.615, w * 0.604, h * 0.65);
    g.bezierCurveTo(w * 0.69, h * 0.725, w * 0.81, h * 0.86, w * 0.94, h * 1.04);
    g.lineTo(w * 0.06, h * 1.04);
    g.bezierCurveTo(w * 0.19, h * 0.86, w * 0.30, h * 0.72, w * 0.405, h * 0.635);
    g.closePath();
  }

  function drawCloud(g, x, y, scale, alpha) {
    g.save();
    g.translate(x, y);
    g.scale(scale, scale);
    g.globalAlpha = alpha;
    const grad = g.createLinearGradient(0, -22, 0, 25);
    grad.addColorStop(0, "rgba(205,220,244,.24)");
    grad.addColorStop(1, "rgba(103,132,173,.015)");
    g.fillStyle = grad;
    g.beginPath();
    g.moveTo(-150, 12);
    g.bezierCurveTo(-128, -8, -104, -7, -83, 1);
    g.bezierCurveTo(-56, -40, -18, -39, 5, -8);
    g.bezierCurveTo(37, -31, 69, -15, 83, 4);
    g.bezierCurveTo(119, -5, 147, 3, 160, 18);
    g.bezierCurveTo(103, 34, 23, 29, -36, 29);
    g.bezierCurveTo(-88, 30, -128, 27, -150, 12);
    g.fill();
    g.restore();
  }

  function drawMoon(g, w, h) {
    const x = w * 0.415, y = h * 0.105, r = Math.min(w, h) * 0.047;
    const halo = g.createRadialGradient(x, y, r * 0.25, x, y, r * 4.1);
    halo.addColorStop(0, "rgba(224,235,255,.29)");
    halo.addColorStop(.38, "rgba(170,202,242,.10)");
    halo.addColorStop(1, "rgba(130,170,226,0)");
    g.fillStyle = halo;
    g.fillRect(x - r * 4.2, y - r * 4.2, r * 8.4, r * 8.4);
    const moon = g.createRadialGradient(x - r * .34, y - r * .36, r * .04, x + r * .12, y + r * .15, r * 1.25);
    moon.addColorStop(0, "#fffef0");
    moon.addColorStop(.66, "#e7edf3");
    moon.addColorStop(1, "#bdccdf");
    g.fillStyle = moon;
    g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    g.save();
    g.globalAlpha = .17;
    g.fillStyle = "#8a9cb6";
    [[-.34,-.10,.13],[.26,-.30,.09],[.16,.31,.16],[-.17,.37,.07]].forEach(([dx,dy,rr]) => {
      g.beginPath(); g.arc(x + dx*r, y + dy*r, rr*r*2.4, 0, TAU); g.fill();
    });
    g.restore();
  }

  function drawStars(g, w, h, random) {
    stars = [];
    const count = Math.max(35, Math.min(90, Math.round(w * h / 17000)));
    for (let i = 0; i < count; i++) {
      const star = { x: random() * w, y: random() * h * .48, r: .35 + random() * 1.05, phase: random() * TAU, alpha: .2 + random() * .58 };
      stars.push(star);
      g.fillStyle = "rgba(230,239,255," + (star.alpha * .55) + ")";
      g.beginPath(); g.arc(star.x, star.y, star.r, 0, TAU); g.fill();
    }
  }

  function drawDistantLandscape(g, w, h) {
    g.fillStyle = "#101d31";
    g.beginPath();
    g.moveTo(0, h * .56);
    g.bezierCurveTo(w*.15,h*.47,w*.19,h*.51,w*.31,h*.55);
    g.bezierCurveTo(w*.44,h*.49,w*.57,h*.49,w*.70,h*.55);
    g.bezierCurveTo(w*.82,h*.50,w*.91,h*.48,w,h*.56);
    g.lineTo(w,h); g.lineTo(0,h); g.closePath(); g.fill();
    g.fillStyle = "rgba(24,47,59,.72)";
    g.beginPath();
    g.moveTo(0,h*.63); g.bezierCurveTo(w*.21,h*.56,w*.31,h*.60,w*.46,h*.62);
    g.bezierCurveTo(w*.65,h*.57,w*.81,h*.60,w,h*.63);
    g.lineTo(w,h*.77); g.lineTo(0,h*.77); g.closePath(); g.fill();
    const random = rand(42);
    for (let i=0;i<70;i++) {
      const x = random()*w, y = h*(.53 + random()*.13), r = 3 + random()*12;
      g.fillStyle = random()>.5 ? "rgba(10,29,38,.78)" : "rgba(19,42,48,.78)";
      g.beginPath();
      g.moveTo(x-r,y+r); g.lineTo(x-r*.6,y-r*.7); g.lineTo(x-r*.2,y-r*1.8);
      g.lineTo(x+r*.28,y-r*.85); g.lineTo(x+r,y+r); g.closePath(); g.fill();
    }
  }

  function drawPondAndBanks(g, w, h) {
    g.fillStyle = "#10251f";
    g.beginPath();
    g.moveTo(0,h*.62); g.bezierCurveTo(w*.19,h*.58,w*.28,h*.64,w*.39,h*.67);
    g.bezierCurveTo(w*.58,h*.63,w*.77,h*.57,w,h*.63); g.lineTo(w,h); g.lineTo(0,h); g.closePath(); g.fill();

    g.save();
    pathPond(g,w,h);
    const water = g.createLinearGradient(0,h*.62,0,h);
    water.addColorStop(0,"#1b3548");
    water.addColorStop(.35,"#1d3a4d");
    water.addColorStop(.72,"#193246");
    water.addColorStop(1,"#101e31");
    g.fillStyle = water; g.fill();
    g.strokeStyle = "rgba(190,207,219,.35)"; g.lineWidth = Math.max(1.3,h*.002);
    g.stroke();
    g.restore();

    const path = (side) => {
      g.save();
      g.strokeStyle = "#53606a";
      g.lineCap = "round";
      g.lineWidth = Math.max(13,h*.026);
      g.beginPath();
      if (side < 0) {
        g.moveTo(w*.02,h*.96); g.bezierCurveTo(w*.10,h*.82,w*.19,h*.75,w*.34,h*.66);
      } else {
        g.moveTo(w*.98,h*.96); g.bezierCurveTo(w*.90,h*.82,w*.81,h*.75,w*.66,h*.66);
      }
      g.stroke();
      g.strokeStyle = "#8a9290"; g.lineWidth = Math.max(1,h*.002);
      g.stroke();
      g.restore();
    };
    path(-1); path(1);

    const stones = rand(120);
    for (const side of [-1,1]) {
      for (let i=0;i<27;i++) {
        const t = i/26;
        const x = side < 0 ? w*(.34 - .30*t + (stones()-.5)*.014) : w*(.66 + .30*t + (stones()-.5)*.014);
        const y = h*(.655 + t*.32 + (stones()-.5)*.012);
        const r = (3.5 + stones()*8.5) * Math.min(1.25,h/838);
        g.fillStyle = ["#374653","#59616a","#293b49","#6a6e70"][Math.floor(stones()*4)];
        g.beginPath(); g.ellipse(x,y,r*1.45,r*.72,stones()*.7,0,TAU); g.fill();
        g.strokeStyle = "rgba(202,211,214,.19)"; g.lineWidth=1;
        g.beginPath(); g.ellipse(x-r*.16,y-r*.12,r*.75,r*.28,-.2,Math.PI,TAU); g.stroke();
      }
    }
  }

  function drawBranch(g, x, y, angle, length, thickness, depth, random) {
    const ex = x + Math.cos(angle)*length;
    const ey = y + Math.sin(angle)*length;
    const bend = (random()-.5)*length*.18;
    g.beginPath();
    g.moveTo(x,y);
    g.quadraticCurveTo((x+ex)*.5 - Math.sin(angle)*bend, (y+ey)*.5 + Math.cos(angle)*bend, ex,ey);
    g.strokeStyle = depth > 2 ? "#211b27" : "#30232a";
    g.lineWidth = thickness;
    g.lineCap = "round";
    g.stroke();
    if (depth > 0) {
      const next = length * (.66 + random()*.08);
      drawBranch(g, ex,ey, angle-.48-random()*.24, next, thickness*.67, depth-1, random);
      drawBranch(g, ex,ey, angle+.50+random()*.22, next*.90, thickness*.63, depth-1, random);
      if (depth > 2 && random() > .48) drawBranch(g, ex,ey, angle+(random()-.5)*.28, length*.58, thickness*.48, depth-2, random);
    }
  }

  function drawBlossom(g, x, y, size, color, alpha) {
    g.save();
    g.globalAlpha = alpha;
    g.fillStyle = color;
    for (let i=0;i<5;i++) {
      const a = i*TAU/5 - Math.PI/2;
      g.beginPath();
      g.ellipse(x+Math.cos(a)*size*.58,y+Math.sin(a)*size*.58,size*.52,size*.34,a,0,TAU);
      g.fill();
    }
    g.fillStyle = "#ffe9bc";
    g.beginPath(); g.arc(x,y,Math.max(.55,size*.18),0,TAU); g.fill();
    g.restore();
  }

  function drawBlossomMass(g, cx, cy, rx, ry, count, random, scale) {
    const mass = g.createRadialGradient(cx-rx*.22,cy-ry*.32,1,cx,cy,Math.max(rx,ry)*1.12);
    mass.addColorStop(0,"rgba(231,153,194,.42)");
    mass.addColorStop(.72,"rgba(119,68,105,.18)");
    mass.addColorStop(1,"rgba(71,50,78,0)");
    g.fillStyle = mass;
    g.beginPath(); g.ellipse(cx,cy,rx,ry,0,0,TAU); g.fill();
    for (let i=0;i<count;i++) {
      const a = random()*TAU, radius = Math.sqrt(random());
      const x = cx + Math.cos(a)*rx*radius;
      const y = cy + Math.sin(a)*ry*radius;
      const s = (.75 + random()*1.5) * scale;
      drawBlossom(g,x,y,s,palette[Math.floor(random()*palette.length)],.67+random()*.32);
    }
  }

  function drawTrees(g, w, h) {
    const scale = Math.max(.72,Math.min(1.35,h/838));
    const left = rand(2026), right = rand(8812);
    g.save();
    g.shadowColor = "rgba(0,0,0,.25)"; g.shadowBlur = 10*scale;
    drawBranch(g,w*.015,h*.91,-1.06, h*.91, 25*scale,5,left);
    drawBranch(g,w*.10,h*.74,-.70,h*.50,11*scale,4,left);
    drawBranch(g,w*.02,h*.62,-1.48,h*.46,9*scale,4,left);
    drawBranch(g,w*.93,h*.94,-2.06,h*.94,24*scale,5,right);
    drawBranch(g,w*.90,h*.70,-2.48,h*.50,11*scale,4,right);
    drawBranch(g,w*.98,h*.62,-1.67,h*.45,9*scale,4,right);
    g.restore();

    const clusters = [
      [.025,.12,.25,.22,270],[.17,.055,.22,.16,210],[.30,.16,.17,.13,150],
      [.065,.34,.19,.16,170],[.25,.30,.15,.13,120],[.40,.29,.10,.11,72],
      [.98,.12,.25,.22,270],[.83,.055,.22,.16,210],[.70,.16,.17,.13,150],
      [.94,.34,.19,.16,170],[.75,.30,.15,.13,120],[.60,.29,.10,.11,72],
      [.015,.47,.12,.12,88],[.985,.47,.12,.12,88]
    ];
    const massRandom = rand(55291);
    for (const item of clusters) {
      drawBlossomMass(g,w*item[0],h*item[1],w*item[2],h*item[3],item[4],massRandom,scale);
    }
  }

  function drawLantern(g, x, y, size) {
    g.save();
    g.translate(x,y); g.scale(size,size);
    g.fillStyle = "#5d6065";
    g.beginPath(); g.moveTo(-12,0); g.lineTo(12,0); g.lineTo(8,5); g.lineTo(-8,5); g.closePath(); g.fill();
    g.fillRect(-3,5,6,24);
    g.fillStyle="#6d7073"; g.fillRect(-8,10,16,14);
    g.fillStyle="#ead8a6"; g.fillRect(-6,12,12,10);
    g.fillStyle="#f9e5b2"; g.fillRect(-4,13,8,8);
    g.fillStyle="#62656a"; g.beginPath(); g.moveTo(-14,10);g.lineTo(-9,4);g.lineTo(9,4);g.lineTo(14,10);g.lineTo(11,12);g.lineTo(-11,12);g.closePath();g.fill();
    g.beginPath();g.moveTo(-17,4);g.lineTo(-11,-2);g.lineTo(11,-2);g.lineTo(17,4);g.lineTo(11,7);g.lineTo(-11,7);g.closePath();g.fill();
    g.fillStyle="#74777b";g.fillRect(-8,29,16,4);
    g.beginPath();g.moveTo(-11,33);g.lineTo(11,33);g.lineTo(8,38);g.lineTo(-8,38);g.closePath();g.fill();
    g.restore();
  }

  function drawRocks(g,w,h) {
    const random=rand(77);
    const positions=[[.06,.83],[.17,.88],[.25,.80],[.79,.81],[.89,.86],[.96,.77],[.38,.72],[.61,.73],[.43,.68],[.57,.69]];
    for (const p of positions) {
      const x=w*p[0],y=h*p[1],s=(.018+random()*.018)*Math.min(w,h);
      g.fillStyle=["#263947","#354653","#43505a","#202f3b"][Math.floor(random()*4)];
      g.beginPath();g.moveTo(x-s,y);g.lineTo(x-s*.72,y-s*.65);g.lineTo(x+s*.1,y-s*.95);g.lineTo(x+s,y-s*.28);g.lineTo(x+s*.82,y+s*.28);g.lineTo(x-s*.6,y+s*.34);g.closePath();g.fill();
      g.strokeStyle="rgba(201,211,214,.17)";g.lineWidth=1;g.beginPath();g.moveTo(x-s*.58,y-s*.45);g.lineTo(x+s*.08,y-s*.74);g.lineTo(x+s*.60,y-s*.32);g.stroke();
    }
  }

  function drawStatic(g,w,h) {
    const random=rand(3471);
    const sky=g.createLinearGradient(0,0,0,h);
    sky.addColorStop(0,"#101b35");sky.addColorStop(.28,"#203b5b");sky.addColorStop(.53,"#243e55");sky.addColorStop(.70,"#182b3c");sky.addColorStop(1,"#101b2b");
    g.fillStyle=sky;g.fillRect(0,0,w,h);
    const horizonGlow=g.createRadialGradient(w*.51,h*.50,3,w*.51,h*.50,w*.58);
    horizonGlow.addColorStop(0,"rgba(137,163,192,.22)");horizonGlow.addColorStop(1,"rgba(94,126,164,0)");
    g.fillStyle=horizonGlow;g.fillRect(0,0,w,h);
    drawStars(g,w,h,random);
    drawMoon(g,w,h);
    drawCloud(g,w*.28,h*.19,Math.max(.55,w/1536),.52);
    drawCloud(g,w*.70,h*.25,Math.max(.5,w/1536),.42);
    drawCloud(g,w*.52,h*.42,Math.max(.45,w/1536),.20);
    drawDistantLandscape(g,w,h);
    drawPondAndBanks(g,w,h);
    drawRocks(g,w,h);
    drawTrees(g,w,h);

    lanterns=[
      {x:w*.115,y:h*.79,s:Math.max(.62,Math.min(1.12,h/838))},
      {x:w*.325,y:h*.715,s:Math.max(.44,Math.min(.78,h/838))},
      {x:w*.695,y:h*.715,s:Math.max(.44,Math.min(.78,h/838))},
      {x:w*.885,y:h*.76,s:Math.max(.58,Math.min(1.02,h/838))},
      {x:w*.12,y:h*.955,s:Math.max(.78,Math.min(1.38,h/838))},
      {x:w*.88,y:h*.96,s:Math.max(.72,Math.min(1.24,h/838))}
    ];
    for(const l of lanterns) drawLantern(g,l.x,l.y,l.s);
    const vignette=g.createRadialGradient(w*.5,h*.45,Math.min(w,h)*.22,w*.5,h*.48,Math.max(w,h)*.78);
    vignette.addColorStop(.55,"rgba(4,9,18,0)");vignette.addColorStop(1,"rgba(4,8,18,.36)");
    g.fillStyle=vignette;g.fillRect(0,0,w,h);
    const lower=g.createLinearGradient(0,h*.72,0,h);
    lower.addColorStop(0,"rgba(4,10,20,0)");lower.addColorStop(1,"rgba(4,9,18,.20)");
    g.fillStyle=lower;g.fillRect(0,h*.72,w,h*.28);
  }

  function initPetals() {
    const random=rand(9081);
    const mobile=coarsePointer.matches || width<720;
    const count=mobile?23:43;
    petals=[];
    for(let i=0;i<count;i++){
      petals.push({x:random()*width,y:random()*height,vx:(random()-.5)*.30,vy:.20+random()*.48,size:(1.5+random()*3.6)*(mobile?.9:1),rot:random()*TAU,spin:(random()-.5)*.0010,sway:random()*TAU,depth:.3+random()*.7,alpha:.36+random()*.5});
    }
  }


  function initBloomSprites() {
    const random = rand(7301);
    bloomSprites = [];
    const anchors = [
      [.045,.17,1],[.14,.07,.88],[.25,.16,.78],[.34,.25,.62],[.075,.36,.68],[.94,.17,1],[.86,.07,.88],[.75,.16,.78],[.66,.25,.62],[.925,.36,.68]
    ];
    for (const anchor of anchors) {
      const sprite = document.createElement("canvas");
      sprite.width = 88; sprite.height = 62;
      const sg = sprite.getContext("2d");
      for (let i=0;i<19;i++) {
        const x=10+random()*68, y=8+random()*46;
        const size=1.8+random()*2.8;
        drawBlossom(sg,x,y,size,palette[Math.floor(random()*palette.length)],.68+random()*.28);
      }
      bloomSprites.push({
        image:sprite,x:width*anchor[0],y:height*anchor[1],
        scale:anchor[2]*Math.max(.72,Math.min(1.15,height/838)),
        phase:random()*TAU,amplitude:.009+random()*.012
      });
    }
  }

  function drawBloomSway(g,t) {
    for (const bloom of bloomSprites) {
      g.save();
      g.translate(bloom.x,bloom.y);
      g.rotate(Math.sin(t*.00048+bloom.phase)*bloom.amplitude);
      g.globalAlpha=.68;
      g.drawImage(bloom.image,-44*bloom.scale,-31*bloom.scale,88*bloom.scale,62*bloom.scale);
      g.restore();
    }
  }

  function drawPetal(g,p) {
    g.save();g.translate(p.x,p.y);g.rotate(p.rot);g.globalAlpha=p.alpha;
    const s=p.size;
    const grad=g.createLinearGradient(-s,0,s,0);
    grad.addColorStop(0,"#d980ae");grad.addColorStop(.55,"#ffe3ed");grad.addColorStop(1,"#efabc9");
    g.fillStyle=grad;g.beginPath();
    g.moveTo(0,-s*.9);g.bezierCurveTo(s*.9,-s*.72,s*1.05,s*.38,0,s);
    g.bezierCurveTo(-s*.9,s*.38,-s*.85,-s*.7,0,-s*.9);g.fill();
    g.restore();
  }

  function drawWater(g,t) {
    g.save();pathPond(g,width,height);g.clip();
    const mobile=coarsePointer.matches||width<720;
    const count=mobile?22:42;
    for(let i=0;i<count;i++){
      const y=height*(.665+i/count*.36);
      const spread=(y/height-.62)*width*.82;
      const center=width*.5+Math.sin(t*.00012+i*.21)*width*.008;
      const x=center+(Math.sin(i*3.17)*.5)*spread;
      const len=(7+((i*17)%25))*(.45+y/height);
      const shimmer=(.10+.12*(.5+.5*Math.sin(t*.0011+i*1.7)));
      g.strokeStyle="rgba(210,222,235,"+shimmer+")";g.lineWidth=.55+(i%3)*.22;
      g.beginPath();g.moveTo(x-len,y);g.quadraticCurveTo(x,y+Math.sin(t*.001+i)*.5,x+len,y+Math.cos(t*.0013+i)*.7);g.stroke();
    }
    const moonX=width*.415;
    const reflect=g.createLinearGradient(moonX,0,moonX+width*.04,0);
    reflect.addColorStop(0,"rgba(219,230,248,0)");reflect.addColorStop(.5,"rgba(226,231,242,.13)");reflect.addColorStop(1,"rgba(219,230,248,0)");
    g.fillStyle=reflect;g.fillRect(moonX-width*.03,height*.67,width*.07,height*.35);
    for(let i=0;i<12;i++){
      const y=height*(.70+i*.023), pulse=.5+.5*Math.sin(t*.0016+i);
      g.strokeStyle="rgba(239,232,220,"+(.035+pulse*.07)+")";g.lineWidth=.7;
      g.beginPath();g.ellipse(moonX+Math.sin(i*.5)*width*.012,y,width*(.012+pulse*.009),height*.002,0,0,TAU);g.stroke();
    }
    g.restore();
  }

  function drawLanternGlows(g,t) {
    for(let i=0;i<lanterns.length;i++){
      const l=lanterns[i],flicker=.88+.12*Math.sin(t*.002+i*1.9)+.025*Math.sin(t*.007+i);
      const r=(34+i%3*10)*l.s;
      const halo=g.createRadialGradient(l.x,l.y-13*l.s,1,l.x,l.y-13*l.s,r);
      halo.addColorStop(0,"rgba(255,219,150,"+(.17*flicker)+")");
      halo.addColorStop(.42,"rgba(255,191,118,"+(.08*flicker)+")");
      halo.addColorStop(1,"rgba(255,175,104,0)");
      g.fillStyle=halo;g.beginPath();g.arc(l.x,l.y-13*l.s,r,0,TAU);g.fill();
    }
  }

  function drawMovingClouds(g,t) {
    g.save();
    const x1=((t*.004)%(width+420))-210;
    const x2=width-(((t*.0028)%(width+360))-180);
    drawCloud(g,x1,height*.20,Math.max(.55,width/1536),.14);
    drawCloud(g,x2,height*.34,Math.max(.5,width/1536),.09);
    g.restore();
  }

  function render(now) {
    if(disposed||!running)return;
    const fps=coarsePointer.matches||width<720?24:30;
    if(now-lastFrame<1000/fps){raf=requestAnimationFrame(render);return;}
    const dt=Math.min(42,now-(lastFrame||now));lastFrame=now;elapsed+=dt;
    const t=elapsed;
    pointerX+=(targetX-pointerX)*.025;pointerY+=(targetY-pointerY)*.025;
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.drawImage(base,0,0,base.width,base.height,0,0,width,height);
    ctx.save();ctx.translate(pointerX,pointerY);
    drawMovingClouds(ctx,t);
    drawBloomSway(ctx,t);
    drawWater(ctx,t);
    drawLanternGlows(ctx,t);
    for(const p of petals){
      p.sway+=dt*.001;
      p.x+=p.vx+Math.sin(p.sway)*.22*p.depth;
      p.y+=p.vy*dt*.045;
      p.rot+=p.spin*dt;
      if(p.y>height+20){p.y=-20;p.x=Math.random()*width;}
      if(p.x<-25)p.x=width+20;if(p.x>width+25)p.x=-20;
      drawPetal(ctx,p);
    }
    ctx.restore();
    raf=requestAnimationFrame(render);
  }

  function start() {
    if(running||disposed||document.hidden)return;
    running=true;
    if(reducedMotion.matches){renderStaticFrame();return;}
    lastFrame=0;
    raf=requestAnimationFrame(render);
  }

  function renderStaticFrame() {
    ctx.setTransform(dpr,0,0,dpr,0,0);
    ctx.clearRect(0,0,width,height);
    ctx.drawImage(base,0,0,base.width,base.height,0,0,width,height);
    drawWater(ctx,0);
    drawLanternGlows(ctx,0);
  }

  function stop() {
    running=false;
    if(raf)cancelAnimationFrame(raf);
    raf=0;
  }

  function resize() {
    if(disposed)return;
    width=Math.max(320,window.innerWidth);
    height=Math.max(320,window.innerHeight);
    const mobile=coarsePointer.matches||width<720;
    dpr=Math.min(window.devicePixelRatio||1,mobile?1.05:1.28);
    const pixelWidth=Math.round(width*dpr),pixelHeight=Math.round(height*dpr);
    canvas.width=pixelWidth;canvas.height=pixelHeight;
    base.width=pixelWidth;base.height=pixelHeight;
    baseCtx.setTransform(dpr,0,0,dpr,0,0);
    drawStatic(baseCtx,width,height);
    initPetals();
    initBloomSprites();
    if(reducedMotion.matches)renderStaticFrame();
    else if(running){lastFrame=0;}
  }

  const onVisibility=()=>{if(document.hidden)stop();else start();};
  const onMotion=()=>{if(reducedMotion.matches){stop();renderStaticFrame();}else start();};
  const onPointer=(event)=>{
    if(coarsePointer.matches)return;
    const nx=(event.clientX/Math.max(1,width)-.5),ny=(event.clientY/Math.max(1,height)-.5);
    targetX=nx*7;targetY=ny*5;
  };
  const onPointerLeave=()=>{targetX=0;targetY=0;};
  document.addEventListener("visibilitychange",onVisibility);
  reducedMotion.addEventListener?.("change",onMotion);
  window.addEventListener("resize",resize,{passive:true});
  window.addEventListener("pointermove",onPointer,{passive:true});
  window.addEventListener("pointerleave",onPointerLeave,{passive:true});
  window.addEventListener("pagehide",()=>{stop();disposed=true;},{once:true});
  resize();
  start();
})();