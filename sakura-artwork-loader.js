/* Loads Gemini's compressed Sakura WebGL scene and mounts its canvas as a Home-only viewport background. */
(() => {
  "use strict";
  const PARTS = Array.from({length:8},(_,i)=>"./assets/sakura-artwork-part-"+String(i+1).padStart(2,"0")+".b64");
  const getBackdrop = () => document.getElementById("sakuraArtworkBackdrop");

  function waitForHome() {
    return new Promise(resolve => {
      const ready=()=>getBackdrop()?.parentElement?.id==="homeView";
      if(ready()) return resolve(true);
      const observer=new MutationObserver(()=>{if(ready()){observer.disconnect();resolve(true);}});
      observer.observe(document.documentElement,{childList:true,subtree:true});
      window.setTimeout(()=>{observer.disconnect();resolve(ready());},12000);
    });
  }

  function isHomeActive() {
    const home=document.getElementById("homeView");
    return document.body?.dataset.gate==="app" && Boolean(home && !home.hidden) && !document.hidden;
  }

  function waitForActiveHome() {
    return new Promise(resolve => {
      if(isHomeActive()) return resolve(true);
      const observer=new MutationObserver(check);
      function check() {
        if(!isHomeActive()) return;
        observer.disconnect();
        document.removeEventListener("visibilitychange",check);
        resolve(true);
      }
      observer.observe(document.documentElement,{attributes:true,childList:true,subtree:true,attributeFilter:["hidden","class","data-gate"]});
      document.addEventListener("visibilitychange",check);
    });
  }

  function waitForThree(timeoutMs=10000) {
    return new Promise((resolve,reject) => {
      if(window.THREE) return resolve();
      const start=Date.now();
      const poll=()=>{
        if(window.THREE) return resolve();
        if(Date.now()-start>=timeoutMs) return reject(new Error("Local Three.js did not become available."));
        window.setTimeout(poll,100);
      };
      poll();
    });
  }

  function fitCanvasToBackdrop(canvas,backdrop) {
    const set=(name,value)=>canvas.style.setProperty(name,value,"important");
    set("position","absolute");
    set("inset","0");
    set("width","100%");
    set("height","100%");
    set("min-width","100%");
    set("min-height","100%");
    set("max-width","none");
    set("max-height","none");
    set("display","block");
    set("object-fit","cover");
    set("z-index","0");
    set("pointer-events","auto");
    // Keep page scrolling vertical while the scene handles its own two-finger zoom.
    set("touch-action","pan-y");
    canvas.setAttribute("aria-hidden","true");
    canvas.classList.add("sakura-scene-canvas");
    if(canvas.parentElement!==backdrop) backdrop.appendChild(canvas);
  }


  function patchConcurrentWaterRipples(source) {
    const replaceOnce = (needle, replacement, label) => {
      const first = source.indexOf(needle);
      if (first < 0 || source.indexOf(needle, first + needle.length) >= 0) {
        throw new Error("Sakura water-ripple patch could not safely find " + label + ".");
      }
      source = source.slice(0, first) + replacement + source.slice(first + needle.length);
    };

    replaceOnce(
      "          uniform vec2 uTapPos;\n          uniform float uTapAge;",
      "          uniform vec4 uTapRipples[4];",
      "water shader ripple uniforms"
    );
    replaceOnce(
      "            if (uTapAge >= 0.0 && uTapAge < 3.4) {\n" +
      "              vec2 dp = p - uTapPos;\n" +
      "              float d = length(dp) + 0.001;\n" +
      "              float front = uTapAge * 5.0;\n" +
      "              float amp = cos((d - front) * 5.2) * exp(-abs(d - front) * 0.95) * exp(-uTapAge * 1.0) * 0.22;\n" +
      "              grad += (dp / d) * amp;\n" +
      "            }",
      "            for (int rippleIndex = 0; rippleIndex < 4; rippleIndex++) {\n" +
      "              vec4 ripple = uTapRipples[rippleIndex];\n" +
      "              float rippleAge = ripple.z;\n" +
      "              if (ripple.w > 0.5 && rippleAge >= 0.0 && rippleAge < 3.4) {\n" +
      "                vec2 dp = p - ripple.xy;\n" +
      "                float d = length(dp) + 0.001;\n" +
      "                float front = rippleAge * 5.0;\n" +
      "                float amp = cos((d - front) * 5.2) * exp(-abs(d - front) * 0.95) * exp(-rippleAge * 1.0) * 0.22;\n" +
      "                grad += (dp / d) * amp;\n" +
      "              }\n" +
      "            }",
      "single water ripple shader block"
    );
    replaceOnce(
      "        uTapPos: { value: state.tapPos },\n        uTapAge: { value: 99.0 },",
      "        uTapRipples: { value: Array.from({ length: 4 }, () => new THREE.Vector4(0, 0, 99, 0)) },",
      "water shader uniforms object"
    );
    replaceOnce(
      "        uWaterNormal: { value: waterNormalTex }\n      };",
      "        uWaterNormal: { value: waterNormalTex }\n      };\n\n" +
      "      // Four independent slots let ripples overlap instead of replacing one another.\n" +
      "      const waterTapRippleSlots = Array.from({ length: 4 }, () => ({ x: 0, z: 0, time: -99 }));\n" +
      "      let nextWaterTapRippleSlot = 0;\n" +
      "      function triggerWaterTapRipple(x, z) {\n" +
      "        state.tapPos.set(x, z);\n" +
      "        state.tapTime = state.simTime;\n" +
      "        const slotIndex = nextWaterTapRippleSlot;\n" +
      "        const slot = waterTapRippleSlots[slotIndex];\n" +
      "        slot.x = x;\n" +
      "        slot.z = z;\n" +
      "        slot.time = state.simTime;\n" +
      "        waterUniforms.uTapRipples.value[slotIndex].set(x, z, 0, 1);\n" +
      "        nextWaterTapRippleSlot = (slotIndex + 1) % waterTapRippleSlots.length;\n" +
      "      }",
      "concurrent ripple slot manager"
    );
    replaceOnce(
      "          waterUniforms.uTapAge.value = state.simTime - state.tapTime;",
      "          for (let rippleIndex = 0; rippleIndex < waterTapRippleSlots.length; rippleIndex++) {\n" +
      "            const ripple = waterTapRippleSlots[rippleIndex];\n" +
      "            const age = state.simTime - ripple.time;\n" +
      "            waterUniforms.uTapRipples.value[rippleIndex].set(\n" +
      "              ripple.x, ripple.z, age, age >= 0 && age < 3.4 ? 1 : 0\n" +
      "            );\n" +
      "          }",
      "render-loop ripple ages"
    );
    replaceOnce(
      "          state.tapPos.set(mooredBoat.position.x, mooredBoat.position.z);\n          state.tapTime = state.simTime;",
      "          triggerWaterTapRipple(mooredBoat.position.x, mooredBoat.position.z);",
      "boat water-ripple trigger"
    );
    replaceOnce(
      "          state.tapPos.set(hitPoint.x, hitPoint.z);\n          state.tapTime = state.simTime;",
      "          triggerWaterTapRipple(hitPoint.x, hitPoint.z);",
      "water touch ripple trigger"
    );

    const requiredMarkers = [
      "uniform vec4 uTapRipples[4]",
      "triggerWaterTapRipple(hitPoint.x, hitPoint.z)",
      "waterTapRippleSlots.length"
    ];
    if (requiredMarkers.some(marker => !source.includes(marker))) {
      throw new Error("The overlapping water-ripple patch did not apply completely.");
    }
    return source;
  }

  async function start() {
    const homeReady=await waitForHome();
    const backdrop=getBackdrop();
    if(!homeReady || !backdrop || backdrop.parentElement?.id!=="homeView") {
      backdrop?.classList.add("sakura-fallback");
      console.warn("[SyncTube] Home background did not mount; using the artwork fallback.");
      return;
    }

    await waitForActiveHome();
    if(!isHomeActive()) return;
    window.__SYNCTUBE_SAKURA_VIEW_ACTIVE=true;

    const effectCanvas=backdrop.querySelector("#sakuraArtworkEffects");
    const knownCanvases=new WeakSet(Array.from(document.querySelectorAll("canvas")));
    const sceneCanvases=new Set();
    let fitFrame=0, sceneObserver=null, resizeObserver=null, fallbackTimer=0;

    const fitScene=()=>{
      if(fitFrame) return;
      fitFrame=requestAnimationFrame(()=>{
        fitFrame=0;
        const rect=backdrop.getBoundingClientRect();
        if(rect.width<=0 || rect.height<=0) return;
        sceneCanvases.forEach(canvas=>fitCanvasToBackdrop(canvas,backdrop));
        // The scene bundle listens for resize and recalculates its WebGL drawing buffer.
        window.dispatchEvent(new Event("resize"));
      });
    };
    const fitSoon=()=>{
      requestAnimationFrame(()=>requestAnimationFrame(fitScene));
    };
    let lastSceneActive=null;
    const syncSceneVisibility=()=>{
      const active=isHomeActive();
      window.__SYNCTUBE_SAKURA_VIEW_ACTIVE=active;
      if(active!==lastSceneActive){
        lastSceneActive=active;
        let prefs={};
        try { prefs=JSON.parse(localStorage.getItem("synctube-sakura-prefs")||"{}")||{}; } catch {}
        const clamp=(value,min,max,fallback)=>{const n=Number(value);return Number.isFinite(n)?Math.max(min,Math.min(max,n)):fallback;};
        const detail={
          quality:["high","mobile","eco"].includes(prefs.quality)?prefs.quality:"high",
          breeze:clamp(prefs.breeze,.2,2,1),
          lanternGlow:clamp(prefs.lanternGlow,.4,1.6,1),
          paused:!active||prefs.paused===true,
          soundEnabled:active&&prefs.soundEnabled===true,
          soundVolume:clamp(prefs.soundVolume,0,1,.55),
          touchSensitivity:clamp(prefs.touchSensitivity,.5,2,1)
        };
        window.dispatchEvent(new CustomEvent("synctube:sakura-settings",{detail}));
      }
      if(active) fitSoon();
    };

    const activateCanvas=(canvas)=>{
      if(!canvas || canvas===effectCanvas || knownCanvases.has(canvas)) return false;
      knownCanvases.add(canvas);
      sceneCanvases.add(canvas);
      fitCanvasToBackdrop(canvas,backdrop);
      backdrop.classList.add("sakura-scene-active");
      backdrop.classList.remove("sakura-fallback");
      backdrop.dataset.sceneStatus="ready";
      fitSoon();
      return true;
    };
    const scanCanvases=()=>{
      document.querySelectorAll("canvas").forEach(canvas=>activateCanvas(canvas));
    };
    sceneObserver=new MutationObserver(scanCanvases);
    sceneObserver.observe(document.documentElement,{childList:true,subtree:true});

    const showFallback=(error)=>{
      if(sceneCanvases.size) return;
      backdrop.classList.remove("sakura-scene-active");
      backdrop.classList.add("sakura-fallback");
      backdrop.dataset.sceneStatus="fallback";
      if(error) console.warn("[SyncTube] Gemini Sakura scene unavailable; using the full-screen fallback.",error);
    };

    try {
      await waitForThree();
      if(typeof DecompressionStream!=="function") throw new Error("This browser cannot decompress the Sakura scene bundle.");
      const responses=await Promise.all(PARTS.map(url=>fetch(url,{cache:"force-cache",credentials:"same-origin"})));
      responses.forEach((response,index)=>{if(!response.ok)throw new Error("Scene asset "+(index+1)+" failed: "+response.status);});
      const encoded=(await Promise.all(responses.map(response=>response.text()))).join("").replace(/\s/g,"");
      if(!encoded || encoded.length%4!==0) throw new Error("Scene bundle encoding is invalid.");
      const binary=atob(encoded),bytes=new Uint8Array(binary.length);
      for(let i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
      let source=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      if(!source.includes("synctube:sakura-settings") || !source.includes("new THREE.WebGLRenderer")) {
        throw new Error("Scene bundle validation failed.");
      }
      source=patchConcurrentWaterRipples(source);

      const blobUrl=URL.createObjectURL(new Blob([source],{type:"text/javascript"}));
      const script=document.createElement("script");
      script.src=blobUrl;
      script.onload=()=>{
        URL.revokeObjectURL(blobUrl);
        scanCanvases();
        fitSoon();
        // Keep looking briefly in case the renderer creates its canvas on the next frame.
        fallbackTimer=window.setTimeout(()=>{
          scanCanvases();
          if(!sceneCanvases.size) showFallback(new Error("The scene script loaded but did not create a WebGL canvas."));
        },8000);
        if(typeof ResizeObserver==="function"){
          resizeObserver=new ResizeObserver(fitSoon);
          resizeObserver.observe(backdrop);
        }
        window.addEventListener("resize",fitSoon,{passive:true});
        window.visualViewport?.addEventListener?.("resize",fitSoon,{passive:true});
        window.addEventListener("orientationchange",fitSoon,{passive:true});
        const activityObserver=new MutationObserver(syncSceneVisibility);
        activityObserver.observe(document.documentElement,{attributes:true,childList:true,subtree:true,attributeFilter:["hidden","class","data-gate"]});
        document.addEventListener("visibilitychange",syncSceneVisibility);
        window.addEventListener("pagehide",syncSceneVisibility);
        window.addEventListener("pageshow",syncSceneVisibility);
        syncSceneVisibility();
        fitSoon();
      };
      script.onerror=()=>{
        URL.revokeObjectURL(blobUrl);
        showFallback(new Error("The bundled Sakura scene script could not be executed."));
      };
      document.head.append(script);
    } catch(error) {
      showFallback(error);
    }

    // If a canvas appears after the initial scan, adopt and fit it immediately.
    scanCanvases();
  }

  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded",()=>void start(),{once:true});
  else void start();
})();
