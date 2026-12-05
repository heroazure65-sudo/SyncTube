(() => {
 const stage=document.querySelector('#stage'),scene=document.querySelector('#scene');
 if(!stage||!scene||!window.matchMedia('(hover:hover) and (pointer:fine)').matches||window.matchMedia('(prefers-reduced-motion: reduce)').matches)return;
 let frame=0,tx=0,ty=0,cx=0,cy=0;
 stage.addEventListener('pointermove',e=>{const r=stage.getBoundingClientRect();tx=((e.clientX-r.left)/r.width-.5)*10;ty=((e.clientY-r.top)/r.height-.5)*-8;if(!frame)frame=requestAnimationFrame(tick);});
 stage.addEventListener('pointerleave',()=>{tx=0;ty=0;if(!frame)frame=requestAnimationFrame(tick);});
 function tick(){cx+=(tx-cx)*.12;cy+=(ty-cy)*.12;scene.style.transform='rotateY('+cx+'deg) rotateX('+cy+'deg)';if(Math.abs(tx-cx)>.02||Math.abs(ty-cy)>.02)frame=requestAnimationFrame(tick);else frame=0;}
})();