/* Lazy-load and suspend the isolated 3D Sakura scene outside the Home view. */
(() => {
  "use strict";
  const PARTS = [
    "./assets/sakura-lake-3d-part-01.b64",
    "./assets/sakura-lake-3d-part-02.b64",
    "./assets/sakura-lake-3d-part-03.b64",
    "./assets/sakura-lake-3d-part-04.b64",
    "./assets/sakura-lake-3d-part-05.b64",
    "./assets/sakura-lake-3d-part-06.b64",
    "./assets/sakura-lake-3d-part-07.b64",
    "./assets/sakura-lake-3d-part-08.b64"
  ];
  let frame = null, home = null, appShell = null, backdrop = null, lastActive = null;

  function sceneState(active) {
    backdrop?.classList.toggle("sakura-3d-active", active);
    frame?.classList.toggle("sakura-3d-active", active);
  }
  function post(active) {
    if (!frame?.contentWindow || lastActive === active) return;
    lastActive = active;
    frame.contentWindow.postMessage({ type: "synctube-sakura-visibility", active }, "*");
  }
  function isActive() {
    return Boolean(home && appShell && !home.hidden
      && !appShell.classList.contains("hidden") && !document.hidden);
  }
  async function loadScene() {
    if (!frame || frame.dataset.loading === "true" || frame.dataset.loaded) return;
    frame.dataset.loading = "true";
    try {
      const responses = await Promise.all(PARTS.map((url) =>
        fetch(url, { cache: "force-cache", credentials: "same-origin" })
      ));
      for (let i = 0; i < responses.length; i++) {
        if (!responses[i].ok) throw new Error("Scene data part " + (i + 1) + " failed (" + responses[i].status + ")");
      }
      const chunks = await Promise.all(responses.map((response) => response.text()));
      const base64 = chunks.join("").replace(/\s/g, "");
      if (base64.length !== 52928 || base64.length % 4 !== 0) throw new Error("Scene data length or encoding is invalid");
      const binary = atob(base64);
      const compressed = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) compressed[i] = binary.charCodeAt(i);
      if (compressed[0] !== 0x1f || compressed[1] !== 0x8b) throw new Error("Scene archive is not valid gzip data");
      if (typeof DecompressionStream !== "function") throw new Error("Gzip decompression is unavailable in this browser");
      const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
      const html = await new Response(stream).text();
      if (!html.includes("synctube-sakura-visibility") || !html.includes("THREE")) throw new Error("Scene content validation failed");
      const objectUrl = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
      frame.addEventListener("load", () => {
        URL.revokeObjectURL(objectUrl);
        delete frame.dataset.loading;
        frame.dataset.loaded = "true";
        lastActive = null;
        const active = isActive();
        post(active);
        sceneState(active);
      }, { once: true });
      frame.src = objectUrl;
    } catch (error) {
      delete frame.dataset.loading;
      frame.dataset.loaded = "failed";
      frame.hidden = true;
      sceneState(false);
      console.warn("SyncTube 3D Sakura scene unavailable; retaining the static artwork.", error);
    }
  }
  function sync() {
    if (!frame || !home || !appShell) return;
    const active = isActive();
    if (active && !frame.dataset.loaded && frame.dataset.loaded !== "failed") {
      void loadScene();
      return;
    }
    if (frame.dataset.loaded === "true") {
      post(active);
      if (!active) sceneState(false);
    }
  }
  function attach() {
    frame = document.getElementById("sakuraLakeScene");
    home = document.getElementById("homeView");
    appShell = document.getElementById("appShell");
    backdrop = document.getElementById("sakuraArtworkBackdrop");
    if (!frame || !home || !appShell) return false;
    new MutationObserver(sync).observe(home, { attributes: true, attributeFilter: ["hidden"] });
    new MutationObserver(sync).observe(appShell, { attributes: true, attributeFilter: ["class"] });
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("pagehide", () => { post(false); sceneState(false); });
    window.addEventListener("pageshow", sync);
    sync();
    return true;
  }
  if (!attach()) {
    const observer = new MutationObserver(() => { if (attach()) observer.disconnect(); });
    observer.observe(document.documentElement, { childList: true, subtree: true });
  }
})();
