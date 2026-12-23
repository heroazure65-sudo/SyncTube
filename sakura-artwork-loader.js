/* Loads the compressed high-detail Gemini Sakura WebGL scene after Home is mounted. */
(() => {
  "use strict";
  const PARTS = Array.from({length:8},(_,i)=>"./assets/sakura-artwork-part-"+String(i+1).padStart(2,"0")+".b64");
  const getBackdrop = () => document.getElementById("sakuraArtworkBackdrop");
  function waitForHome() {
    return new Promise(resolve => {
      const ready=()=>getBackdrop()?.parentElement?.id==="homeView";
      if(ready()) return resolve();
      const observer=new MutationObserver(()=>{if(ready()){observer.disconnect();resolve();}});
      observer.observe(document.documentElement,{childList:true,subtree:true});
      window.setTimeout(()=>{observer.disconnect();resolve();},12000);
    });
  }
  async function start() {
    await waitForHome();
    const backdrop=getBackdrop();
    if(!backdrop || backdrop.parentElement?.id!=="homeView") {
      backdrop?.classList.add("sakura-fallback");
      console.warn("[SyncTube] Home background was not mounted; using fallback.");
      return;
    }
    try {
      if(!window.THREE) throw new Error("Three.js CDN did not load.");
      if(typeof DecompressionStream!=="function") throw new Error("This browser cannot decompress the scene bundle.");
      const responses=await Promise.all(PARTS.map(url=>fetch(url,{cache:"force-cache",credentials:"same-origin"})));
      responses.forEach((response,index)=>{if(!response.ok)throw new Error("Scene asset "+(index+1)+" failed: "+response.status);});
      const encoded=(await Promise.all(responses.map(response=>response.text()))).join("").replace(/\s/g,"");
      if(!encoded || encoded.length%4!==0) throw new Error("Scene bundle encoding is invalid.");
      const binary=atob(encoded), bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
      const source=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      if(!source.includes("synctube:sakura-settings") || !source.includes("new THREE.WebGLRenderer")) throw new Error("Scene bundle validation failed.");
      const blobUrl=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
      const script=document.createElement("script");
      script.src=blobUrl;
      script.onload=()=>{
        URL.revokeObjectURL(blobUrl);
        // The app shell is initially hidden while authentication resolves. The
        // renderer can therefore measure a short/zero-height Home container.
        // Re-dispatch resize after it is visible and whenever Home changes size.
        const fitScene=()=>{
          const rect=backdrop.getBoundingClientRect();
          if(rect.width>0&&rect.height>0) window.dispatchEvent(new Event("resize"));
        };
        const fitSoon=()=>requestAnimationFrame(()=>requestAnimationFrame(fitScene));
        fitSoon();
        if(typeof ResizeObserver==="function"){
          const observer=new ResizeObserver(fitSoon);
          observer.observe(backdrop);
          document.addEventListener("visibilitychange",()=>{if(!document.hidden)fitSoon();});
        }
        const sceneCanvasObserver=new MutationObserver(()=>{
          backdrop.querySelectorAll("canvas:not(#sakuraArtworkEffects)").forEach(canvas=>{
            canvas.style.setProperty("position","absolute","important");
            canvas.style.setProperty("inset","0","important");
            canvas.style.setProperty("width","100%","important");
            canvas.style.setProperty("height","100%","important");
            canvas.style.setProperty("display","block","important");
          });
        });
        sceneCanvasObserver.observe(backdrop,{childList:true,subtree:true});
        fitSoon();
      };
      script.onerror=()=>{URL.revokeObjectURL(blobUrl);backdrop.classList.add("sakura-fallback");};
      document.head.append(script);
    } catch(error) {
      backdrop.classList.add("sakura-fallback");
      console.warn("[SyncTube] 3D Sakura scene unavailable; showing fallback artwork.",error);
    }
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",()=>void start(),{once:true});
  else void start();
})();
