/* Local SyncTube UI sound layer. No audio assets, trackers, or third-party requests. */
(() => {
  "use strict";
  const STORAGE_KEY = "synctube-ui-sound-preferences";
  const PRESETS = ["soft", "glass", "arcade", "mechanical"];
  const defaults = { enabled: true, volume: 28, preset: "glass" };
  let prefs = { ...defaults };
  let audioContext = null;
  let lastToast = "";
  let lastTapAt = 0;

  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    if (saved && typeof saved === "object") {
      prefs = {
        enabled: typeof saved.enabled === "boolean" ? saved.enabled : defaults.enabled,
        volume: Number.isFinite(Number(saved.volume)) ? Math.max(0, Math.min(100, Number(saved.volume))) : defaults.volume,
        preset: PRESETS.includes(saved.preset) ? saved.preset : defaults.preset
      };
    }
  } catch (_) {}

  function save() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs)); } catch (_) {}
  }

  function context() {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    if (!audioContext) audioContext = new AudioContextClass();
    if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
    return audioContext;
  }

  function note(ctx, frequency, start, duration, wave, peak, endFrequency) {
    const oscillator = ctx.createOscillator();
    const envelope = ctx.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency, start);
    if (endFrequency) oscillator.frequency.exponentialRampToValueAtTime(Math.max(1, endFrequency), start + duration);
    envelope.gain.setValueAtTime(0.0001, start);
    envelope.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + Math.min(0.012, duration * 0.25));
    envelope.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(envelope);
    envelope.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.015);
  }

  function play(kind) {
    if (!prefs.enabled || prefs.volume <= 0) return;
    const ctx = context();
    if (!ctx) return;
    const now = ctx.currentTime + 0.005;
    const level = (prefs.volume / 100) * 0.055;
    const preset = prefs.preset;
    const wave = preset === "arcade" ? "square" : preset === "mechanical" ? "sawtooth" : preset === "glass" ? "triangle" : "sine";
    const set = {
      tap: [[520, 0, .055, wave, level * .42, 470]],
      send: [[440, 0, .07, wave, level * .52, 570], [680, .065, .075, wave, level * .48, 740]],
      navigate: [[380, 0, .045, wave, level * .32, 500]],
      success: [[520, 0, .09, wave, level * .46, 640], [690, .075, .12, wave, level * .5, 880]],
      notify: [[620, 0, .12, wave, level * .42, 760]],
      error: [[250, 0, .12, preset === "glass" ? "sine" : wave, level * .42, 180]]
    }[kind] || [[520, 0, .06, wave, level * .4, 500]];
    set.forEach(([freq, offset, duration, type, peak, end]) => note(ctx, freq, now + offset, duration, type, peak, end));
    if (preset === "mechanical" && kind === "tap") note(ctx, 115, now, .04, "square", level * .24, 78);
    if (preset === "glass" && kind === "success") note(ctx, 1040, now + .13, .17, "sine", level * .14, 1300);
  }

  function mountSettings() {
    const profile = document.getElementById("profileView");
    if (!profile || profile.querySelector("#syncSoundSettings")) return;
    const card = document.createElement("section");
    card.id = "syncSoundSettings";
    card.className = "feature-card sound-preferences-card";
    card.innerHTML =
      '<div class="sound-preferences-head">' +
        '<div><span class="eyebrow">PERSONAL EXPERIENCE</span><h2>Interface sounds</h2>' +
        '<p>Small, optional sounds for taps, navigation, messages and successful actions.</p></div>' +
        '<span id="soundStatusPill" class="sound-status-pill">OFF</span>' +
      '</div>' +
      '<div class="sound-control-grid">' +
        '<div class="sound-control">' +
          '<div class="sound-control-top"><div><strong>UI sound effects</strong><br><small>Generated locally in your browser.</small></div>' +
            '<label class="sound-switch" aria-label="Enable interface sounds"><input id="syncSoundsEnabled" type="checkbox"><span class="sound-switch-track"></span></label></div>' +
          '<div class="sound-range-row"><input id="syncSoundsVolume" type="range" min="0" max="100" step="1" aria-label="Sound volume"><span id="syncSoundsVolumeValue" class="sound-range-value">28%</span></div>' +
          '<button id="syncSoundsPreview" class="btn btn-outline sound-preview-btn" type="button">▶ Preview sound</button>' +
        '</div>' +
        '<div class="sound-control"><div><strong>Sound character</strong><br><small>Choose the feel of the interface feedback.</small></div>' +
          '<select id="syncSoundsPreset" class="sound-select" aria-label="Sound character">' +
            '<option value="soft">Soft · gentle</option><option value="glass">Glass · crisp</option>' +
            '<option value="arcade">Arcade · playful</option><option value="mechanical">Mechanical · tactile</option>' +
          '</select>' +
          '<p class="sound-local-note">No audio files are downloaded. Sound is created on-device and only plays after an interaction.</p>' +
        '</div>' +
      '</div>' +
      '<details class="sound-resource-details"><summary>UI component and sound inspiration libraries</summary>' +
        '<div class="sound-resource-links">' +
          '<a href="https://21st.dev/" target="_blank" rel="noopener noreferrer">21st.dev ↗</a>' +
          '<a href="https://ui.aceternity.com/" target="_blank" rel="noopener noreferrer">Aceternity UI ↗</a>' +
          '<a href="https://magicui.design/" target="_blank" rel="noopener noreferrer">Magic UI ↗</a>' +
          '<a href="https://reactbits.dev/" target="_blank" rel="noopener noreferrer">React Bits ↗</a>' +
          '<a href="https://uisfx.com/" target="_blank" rel="noopener noreferrer">UI SFX ↗</a>' +
          '<a href="https://usefoley.dev/" target="_blank" rel="noopener noreferrer">Foley ↗</a>' +
          '<a href="https://soundcn.xyz/" target="_blank" rel="noopener noreferrer">soundcn ↗</a>' +
        '</div>' +
      '</details>';
    const profileCard = profile.querySelector(".profile-card");
    if (profileCard) profileCard.after(card);
    else profile.append(card);

    const enabled = card.querySelector("#syncSoundsEnabled");
    const volume = card.querySelector("#syncSoundsVolume");
    const volumeValue = card.querySelector("#syncSoundsVolumeValue");
    const preset = card.querySelector("#syncSoundsPreset");
    enabled.checked = prefs.enabled;
    volume.value = String(prefs.volume);
    volumeValue.textContent = String(prefs.volume) + "%";
    preset.value = prefs.preset;
    updateStatus();

    enabled.addEventListener("change", () => {
      prefs.enabled = enabled.checked;
      save();
      updateStatus();
      if (prefs.enabled) play("success");
    });
    volume.addEventListener("input", () => {
      prefs.volume = Number(volume.value);
      volumeValue.textContent = String(prefs.volume) + "%";
      save();
    });
    preset.addEventListener("change", () => {
      prefs.preset = PRESETS.includes(preset.value) ? preset.value : defaults.preset;
      save();
      play("tap");
    });
    card.querySelector("#syncSoundsPreview").addEventListener("click", () => play("success"));
  }

  function updateStatus() {
    const pill = document.getElementById("soundStatusPill");
    if (!pill) return;
    pill.textContent = prefs.enabled ? "ON" : "OFF";
    pill.classList.toggle("is-on", prefs.enabled);
  }

  function handleClick(event) {
    const target = event.target && event.target.closest ? event.target.closest("button, [role='button'], .nav-item, .bottom-nav-item") : null;
    if (!target || target.disabled || target.getAttribute("aria-disabled") === "true") return;
    if (target.id === "syncSoundsPreview") return;
    const now = Date.now();
    if (now - lastTapAt < 55) return;
    lastTapAt = now;
    if (target.matches("[data-app-view], [data-open-view]")) play("navigate");
    else if (target.closest("#chatForm") || target.id === "chatForm") play("send");
    else if (target.id === "hostPlayPauseBtn") play("tap");
    else play("tap");
  }

  function watchToasts() {
    const toastNode = document.getElementById("toast");
    if (!toastNode || toastNode.dataset.soundObserver) return;
    toastNode.dataset.soundObserver = "true";
    const observer = new MutationObserver(() => {
      const message = (toastNode.textContent || "").trim();
      if (!message || message === lastToast) return;
      lastToast = message;
      if (/(could not|failed|error|not sent|permission_denied|denied)/i.test(message)) play("error");
      else if (/(approved|created|joined|invited|copied|saved|loaded|installed|sent|added|removed)/i.test(message)) play("success");
      else play("notify");
    });
    observer.observe(toastNode, { childList:true, subtree:true, characterData:true });
  }

  function start() {
    mountSettings();
    watchToasts();
    const workspace = document.querySelector(".workspace");
    if (workspace) {
      const observer = new MutationObserver(() => {
        mountSettings();
        watchToasts();
      });
      observer.observe(workspace, { childList:true, subtree:true });
    } else {
      const observer = new MutationObserver(() => {
        mountSettings();
        watchToasts();
        if (document.getElementById("profileView")) observer.disconnect();
      });
      observer.observe(document.documentElement, { childList:true, subtree:true });
    }
    document.addEventListener("click", handleClick, true);
    document.addEventListener("submit", (event) => {
      if (event.target && event.target.id === "chatForm") play("send");
    }, true);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start, { once:true });
  else start();
})();
