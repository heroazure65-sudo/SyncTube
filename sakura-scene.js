/*
 * SyncTube Sakura Garden — full-screen Three.js environment.
 * Remote CC0 1.0 GLB/HDR assets are pinned to v1; see README for source links.
 */
(() => {
  const root = document.getElementById("sakuraBackdrop");
  const canvas = document.getElementById("sakuraCanvas");
  if (!root || !canvas) return;

  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const connection = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  const mobile = matchMedia("(max-width: 760px)").matches;
  const saveData = Boolean(connection && connection.saveData);
  const memory = Number(navigator.deviceMemory || 4);
  const cores = Number(navigator.hardwareConcurrency || 4);
  const treeLod = saveData || memory <= 2 || cores <= 4 ? 2 : mobile ? 1 : 0;
  const VERSION = "0.186.1";
  const CDN = "https://cdn.jsdelivr.net/npm/three@" + VERSION;
  const ASSET = "https://tevy.dev";
  let renderer, scene, camera, treeRig, petals, fireflies, fireflyData = [];
  let raf = 0, active = !document.hidden, lost = false, elapsed = 0, previous = 0;
  let pointerX = 0, pointerY = 0, aimX = 0, aimY = 0;

  function fallback() {
    root.dataset.state = "fallback";
    canvas.style.opacity = "0";
  }

  function patchWind(object, clock) {
    const done = new WeakSet();
    object.traverse((part) => {
      if (!part.isMesh || !part.geometry.attributes._wind) return;
      const materials = Array.isArray(part.material) ? part.material : [part.material];
      materials.forEach((material) => {
        if (!material || done.has(material)) return;
        done.add(material);
        const original = material.onBeforeCompile;
        material.onBeforeCompile = (shader, gl) => {
          if (original) original.call(material, shader, gl);
          shader.uniforms.sakuraWindTime = clock;
          shader.vertexShader = shader.vertexShader
            .replace("#include <common>", "#include <common>\nattribute vec4 _wind;\nuniform float sakuraWindTime;")
            .replace("#include <begin_vertex>", "#include <begin_vertex>\nfloat phase = _wind.g * 6.2832;\nfloat sway = _wind.r * 0.105 * sin(sakuraWindTime * 1.35 + phase);\nfloat flutter = _wind.b * 0.018 * sin(sakuraWindTime * 8.5 + phase * 6.0);\ntransformed.x += sway + flutter;\ntransformed.z += 0.58 * sway - flutter;");
        };
        material.customProgramCacheKey = () => "synctube-sakura-wind-v1";
        material.needsUpdate = true;
      });
    });
  }

  async function init() {
    try {
      const [THREE, gltf, ktx, meshopt, hdr] = await Promise.all([
        import("three"),
        import("three/addons/loaders/GLTFLoader.js"),
        import("three/addons/loaders/KTX2Loader.js"),
        import("three/addons/libs/meshopt_decoder.module.js"),
        import("three/addons/loaders/UltraHDRLoader.js")
      ]);
      renderer = new THREE.WebGLRenderer({
        canvas, alpha: true, antialias: !mobile && memory >= 4,
        powerPreference: "low-power", stencil: false, depth: true
      });
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.AgXToneMapping;
      renderer.toneMappingExposure = 0.92;
      renderer.shadowMap.enabled = !mobile && memory >= 4;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 0.82 : 1.35));
      renderer.setSize(innerWidth, innerHeight, false);

      scene = new THREE.Scene();
      scene.background = new THREE.Color(0xd7e3e9);
      scene.fog = new THREE.Fog(0xd8e2e6, 34, 105);
      camera = new THREE.PerspectiveCamera(mobile ? 51 : 43, innerWidth / innerHeight, 0.1, 150);
      camera.position.set(mobile ? 0.15 : 0.25, mobile ? 5.5 : 5.4, mobile ? 21.5 : 22.5);
      camera.lookAt(mobile ? 0.3 : 0.6, mobile ? 4.7 : 4.8, -4.5);

      scene.add(new THREE.HemisphereLight(0xfff4f2, 0x63745b, 2.05));
      scene.add(new THREE.AmbientLight(0xffe9e0, 0.72));
      const moon = new THREE.DirectionalLight(0xffedda, 2.15);
      moon.position.set(-7, 11, 8);
      moon.castShadow = !mobile && memory >= 4;
      moon.shadow.mapSize.set(768, 768);
      Object.assign(moon.shadow.camera, { left: -19, right: 19, top: 17, bottom: -11, near: 0.5, far: 48 });
      moon.shadow.bias = -0.00018;
      moon.shadow.normalBias = 0.025;
      scene.add(moon);
      const roseRim = new THREE.DirectionalLight(0xffdce4, 0.95);
      roseRim.position.set(8, 8, -8);
      scene.add(roseRim);

      const ground = new THREE.Mesh(
        new THREE.PlaneGeometry(260, 260),
        new THREE.MeshStandardMaterial({ color: 0x657b5c, roughness: 0.98 })
      );
      ground.rotation.x = -Math.PI / 2;
      ground.position.set(0, -0.14, -18);
      ground.receiveShadow = !mobile && memory >= 4;
      scene.add(ground);

      const ktx2 = new ktx.KTX2Loader()
        .setTranscoderPath(CDN + "/examples/jsm/libs/basis/")
        .detectSupport(renderer);
      const loader = new gltf.GLTFLoader()
        .setKTX2Loader(ktx2)
        .setMeshoptDecoder(meshopt.MeshoptDecoder);
      const model = (slug, lod) => loader.loadAsync(ASSET + "/models/" + slug + "/v1/lod" + lod + ".glb").then((v) => v.scene);

      const jobs = await Promise.all([
        model("cherry-blossom-tree", treeLod),
        new hdr.UltraHDRLoader().loadAsync(ASSET + "/skies/overcast/v1/2k.jpg").catch(() => null),
        mobile ? Promise.resolve([]) : Promise.allSettled([
          model("snow-viewing-stone-lantern", 2),
          model("mossy-rocks", 2),
          model("moss-tufts", 2),
          model("granite-stepping-stone-3", 2)
        ])
      ]);
      const source = jobs[0], sky = jobs[1], props = jobs[2].map((v) => v.status === "fulfilled" ? v.value : null);
      if (sky) {
        sky.mapping = THREE.EquirectangularReflectionMapping;
        scene.background = sky;
        scene.environment = sky;
        scene.environmentIntensity = 0.82;
        scene.backgroundIntensity = 0.86;
      }

      const bounds = new THREE.Box3().setFromObject(source);
      const size = bounds.getSize(new THREE.Vector3());
      const scale = (mobile ? 9.2 : 10.2) / Math.max(size.y, 0.001);
      const tree = source.clone(true);
      tree.scale.setScalar(scale);
      tree.position.y = -bounds.min.y * scale;
      tree.traverse((part) => { if (part.isMesh) { part.castShadow = !mobile && memory >= 4; part.receiveShadow = !mobile && memory >= 4; } });
      const clock = { value: 0 };
      patchWind(tree, clock);
      treeRig = new THREE.Group();
      treeRig.add(tree);
      treeRig.position.set(mobile ? 2.25 : 2.8, 0, -5.2);
      scene.add(treeRig);

      if (!mobile && memory >= 4) {
        const distant = source.clone(true);
        distant.scale.setScalar(scale * 0.58);
        distant.position.set(-10.8, -bounds.min.y * scale * 0.58, -12.5);
        distant.rotation.y = -0.24;
        distant.traverse((part) => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
        scene.add(distant);
      }

      const [lanternModel, rockModel, mossModel, stoneModel] = props;
      if (lanternModel) {
        const lantern = lanternModel.clone(true);
        lantern.traverse((part) => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
        const box = new THREE.Box3().setFromObject(lantern);
        const x = mobile ? 2.3 : 6.2;
        lantern.position.set(x, -box.min.y, 0.7);
        scene.add(lantern);
        const glow = new THREE.PointLight(0xffb97d, mobile ? 6 : 8, 11, 2);
        glow.position.set(x, 1.1, 0.65);
        scene.add(glow);
      }

      if (rockModel) {
        const spots = mobile ? [[-2, 0, 0, .78], [2, 0, .1, .7]] : [[1, 0, 0, .9], [5.1, 0, 1, .8], [-3.6, 0, -2.4, .75]];
        spots.forEach(([x,y,z,s]) => {
          const rock = rockModel.clone(true);
          rock.position.set(x, y - .03, z);
          rock.scale.setScalar(s);
          rock.rotation.y = x * .37;
          rock.traverse((part) => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
          scene.add(rock);
        });
      }
      if (mossModel) {
        const spots = mobile ? [[-1.6,.02,.18], [1.85,.02,.24]] : [[.7,.02,.2], [4.9,.02,1.15], [-3.7,.02,-2.25]];
        spots.forEach(([x,y,z]) => {
          const moss = mossModel.clone(true);
          moss.position.set(x,y,z);
          moss.rotation.y = x * .7;
          moss.traverse((part) => { if (part.isMesh) part.receiveShadow = true; });
          scene.add(moss);
        });
      }
      if (stoneModel) {
        let seed = 93461;
        const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
        for (let i = 0; i < 9; i++) {
          const stone = stoneModel.clone(true);
          stone.position.set(.25 + Math.sin(i / 8 * 2.8) * .78 + (random() - .5) * .22, -.055, 10.4 - i * 1.52);
          stone.rotation.y = (random() - .5) * .65;
          stone.scale.setScalar(.9 + random() * .3);
          stone.traverse((part) => { if (part.isMesh) { part.castShadow = true; part.receiveShadow = true; } });
          scene.add(stone);
        }
      }

      const shape = new THREE.Shape();
      shape.moveTo(0, 0);
      shape.bezierCurveTo(.045,.045,.11,.085,.16,.025);
      shape.bezierCurveTo(.19,-.02,.105,-.09,.035,-.055);
      shape.bezierCurveTo(.005,-.035,-.01,-.015,0,0);
      const petalGeometry = new THREE.ShapeGeometry(shape, 7);
      const petalMaterial = new THREE.MeshStandardMaterial({
        color: 0xf3b3c7, roughness: .68, side: THREE.DoubleSide,
        transparent: true, opacity: .92, depthWrite: false
      });
      const petalCount = saveData ? 7 : mobile ? 12 : 42;
      petals = new THREE.InstancedMesh(petalGeometry, petalMaterial, petalCount);
      petals.frustumCulled = false;
      const dummy = new THREE.Object3D();
      const palette = [0xffd8e5,0xf5b2c8,0xe99ab8,0xffe4ea];
      const rand = (() => { let n=17017; return () => ((n=(n*1664525+1013904223)>>>0)/4294967296); })();
      const petalData = [];
      for (let i=0;i<petalCount;i++) {
        const p = { x:(rand()-.5)*(mobile?8:18), y:rand()*10-1, z:rand()*13-6, speed:.3+rand()*.38, drift:.18+rand()*.35, phase:rand()*6.28, spin:(rand()-.5)*1.5, scale:1.05+rand()*1.05 };
        petalData.push(p);
        dummy.position.set(p.x,p.y,p.z);
        dummy.rotation.set(rand()*3,rand()*3,rand()*3);
        dummy.scale.setScalar(p.scale);
        dummy.updateMatrix();
        petals.setMatrixAt(i,dummy.matrix);
        petals.setColorAt(i,new THREE.Color(palette[Math.floor(rand()*palette.length)]));
      }
      petals.instanceMatrix.needsUpdate = true;
      scene.add(petals);

      const fireflyCount = mobile ? 0 : saveData ? 4 : 12;
      const fireflyPositions = new Float32Array(fireflyCount * 3);
      const fireflyRand = (() => { let n=78123; return () => ((n=(n*1664525+1013904223)>>>0)/4294967296); })();
      for (let i=0;i<fireflyCount;i++) {
        fireflyData.push({ x:(fireflyRand()-.5)*15, y:.4+fireflyRand()*3.2, z:-5+fireflyRand()*12, phase:fireflyRand()*6.28, speed:.14+fireflyRand()*.2 });
      }
      fireflyData.forEach((p,i) => fireflyPositions.set([p.x,p.y,p.z],i*3));
      const fireflyGeo = new THREE.BufferGeometry();
      fireflyGeo.setAttribute("position",new THREE.BufferAttribute(fireflyPositions,3));
      fireflies = new THREE.Points(fireflyGeo,new THREE.PointsMaterial({
        color:0xffd79e,size:mobile?.055:.07,transparent:true,opacity:.72,
        depthWrite:false,blending:THREE.AdditiveBlending,sizeAttenuation:true
      }));
      scene.add(fireflies);

      function resize() {
        if (!renderer || !camera) return;
        renderer.setPixelRatio(Math.min(devicePixelRatio || 1, mobile ? 0.82 : 1.35));
        renderer.setSize(innerWidth,innerHeight,false);
        camera.aspect=innerWidth/innerHeight;
        camera.fov=innerWidth<=760?51:innerHeight<620?46:43;
        camera.position.set(innerWidth<=760?.15:.25,innerWidth<=760?5.5:5.4,innerWidth<=760?21.5:22.5);
        camera.lookAt(innerWidth<=760?.3:.6,innerWidth<=760?4.7:4.8,-4.5);
        camera.updateProjectionMatrix();
      }
      function render(now) {
        raf=0;
        if (!active || document.hidden || lost) return;
        const interval=mobile?1000/24:1000/40;
        if (now-previous<interval) { raf=requestAnimationFrame(render); return; }
        const dt=Math.min(.045,(now-(previous||now))/1000);
        previous=now;
        if (!motion.matches) elapsed+=dt;
        clock.value=elapsed;
        pointerX+=(aimX-pointerX)*.025;
        pointerY+=(aimY-pointerY)*.025;
        if (treeRig && !motion.matches) {
          treeRig.rotation.y=Math.sin(elapsed*.22)*.012;
          treeRig.rotation.z=Math.sin(elapsed*.36)*.003;
        }
        camera.position.x+=(pointerX*(mobile?.12:.28)-camera.position.x+(mobile?.2:.25))*.018;
        camera.position.y+=(5.4+pointerY*.08-camera.position.y)*.012;
        if (!motion.matches) {
          const d=new THREE.Object3D();
          for (let i=0;i<petalData.length;i++) {
            const p=petalData[i];
            p.y-=p.speed*dt;
            p.x+=(Math.sin(elapsed*.7+p.phase)*p.drift+.025)*dt;
            p.z+=Math.cos(elapsed*.42+p.phase)*dt*.08;
            if (p.y < -1.5) { p.y=8.8+Math.random()*2.8; p.x=(Math.random()-.5)*(mobile?8:18); }
            d.position.set(p.x,p.y,p.z);
            d.rotation.set(Math.sin(elapsed+p.phase)*.55,Math.cos(elapsed*.75+p.phase)*.8,elapsed*p.spin+p.phase);
            d.scale.setScalar(p.scale);
            d.updateMatrix();
            petals.setMatrixAt(i,d.matrix);
          }
          petals.instanceMatrix.needsUpdate=true;
          const arr=fireflies.geometry.attributes.position.array;
          fireflyData.forEach((p,i) => {
            arr[i*3]=p.x+Math.sin(elapsed*p.speed+p.phase)*.26;
            arr[i*3+1]=p.y+Math.sin(elapsed*.8+p.phase)*.18;
            arr[i*3+2]=p.z+Math.cos(elapsed*p.speed+p.phase)*.2;
          });
          fireflies.geometry.attributes.position.needsUpdate=true;
          fireflies.material.opacity=.4+(Math.sin(elapsed*1.7)+1)*.2;
        }
        renderer.render(scene,camera);
        if (!motion.matches) raf=requestAnimationFrame(render);
      }
      function start() {
        if (!active || document.hidden || lost) return;
        if (!motion.matches && !raf) { previous=0; raf=requestAnimationFrame(render); }
        else if (motion.matches) renderer.render(scene,camera);
      }
      function stop() { if (raf) cancelAnimationFrame(raf); raf=0; }

      window.addEventListener("resize",resize,{passive:true});
      window.visualViewport?.addEventListener("resize",resize,{passive:true});
      window.addEventListener("pointermove",(event) => {
        if (mobile || motion.matches) return;
        aimX=Math.max(-1,Math.min(1,event.clientX/Math.max(1,innerWidth)-.5));
        aimY=Math.max(-1,Math.min(1,event.clientY/Math.max(1,innerHeight)-.5));
      },{passive:true});
      document.addEventListener("visibilitychange",() => {
        active=!document.hidden;
        if (active) start(); else stop();
      });
      motion.addEventListener?.("change",() => { stop(); start(); });
      canvas.addEventListener("webglcontextlost",(event) => { event.preventDefault(); lost=true; stop(); fallback(); });
      canvas.addEventListener("webglcontextrestored",() => { lost=false; root.dataset.state="ready"; canvas.style.opacity="1"; start(); });
      resize();
      root.dataset.state="ready";
      canvas.style.opacity="1";
      start();
    } catch (error) {
      console.warn("[SyncTube Sakura] Falling back to the lightweight garden artwork.",error);
      fallback();
    }
  }
  init();
})();