// SyncTube ambient soundtrack. Browsers may block audible autoplay until the
// visitor interacts with the page; playback retries on the first interaction.
const TRACKS = [
  "https://raw.githubusercontent.com/heroazure65-sudo/SchoolFriends/main/dance_in_the_bamboo_grove.mp3",
  "https://raw.githubusercontent.com/heroazure65-sudo/SchoolFriends/main/dhoop_ka_ek_pal.mp3",
  "https://raw.githubusercontent.com/heroazure65-sudo/SchoolFriends/main/light_through_the_grove.mp3"
];

const audio = new Audio();
audio.preload = "auto";
audio.volume = 0.24;
audio.loop = false;
let roomActive = false;
let userInteracted = false;
let currentTrack = 0;
let waitingForGesture = false;

function chooseTrack() {
  if (TRACKS.length <= 1) return 0;
  let next = currentTrack;
  while (next === currentTrack) next = Math.floor(Math.random() * TRACKS.length);
  return next;
}

const LYRICS_DHOOP = [[11.3,"Dhoop aayi khidki pe dabi paon si"],[17,"Lakdi ke farsh pe dhoor ke sitaare"],[22.6,"Chup chap betha hoon main yahaan pe"],[28.2,"Zindagi ruki hai is ek mod pe"],[33.9,"Sab kuch shaant hai"],[39.5,"Bas ye subah hai"],[45.2,"Kuch na maangoon main"],[50.8,"Bas ye pal mera hai"],[56.5,"Hawa mein tairte chhote se tinke"],[62.1,"Meri hi tarah thode be-parwaah hain"],[67.8,"Koi jaldi nahi koi fikar nahi"],[73.4,"Ye thahra sa pal mera rasta hai"],[79.1,"Sab kuch shaant hai"],[84.8,"Bas ye subah hai"],[90.4,"Kuch na maangoon main"],[96.1,"Bas ye pal mera hai"],[112.9,"Bas ye subah hai..."],[118.8,"Mera hi pal hai..."],[124.7,"(Shaant hai sab kuch)"],[130,"Khidki ki dhoop ki tarah..."]];
function publishTrackState() {
  window.dispatchEvent(new CustomEvent("synctube:ambient-track", { detail: { trackIndex: currentTrack } }));
}
function loadNextTrack() {
  currentTrack = chooseTrack();
  audio.src = TRACKS[currentTrack];
  audio.load();
  publishTrackState();
}

async function playAmbient() {
  if (roomActive || !appVisible || document.hidden || !audio.src) return;
  try {
    await audio.play();
    waitingForGesture = false;
  } catch {
    waitingForGesture = true;
  }
}

function syncRoomState(active) {
  roomActive = active === true;
  if (roomActive) {
    audio.pause();
    return;
  }
  void playAmbient();
}

let lastLyricTick = 0;
audio.addEventListener("timeupdate", () => {
  const now = performance.now();
  if (now - lastLyricTick < 180) return;
  lastLyricTick = now;
  window.dispatchEvent(new CustomEvent("synctube:ambient-time", { detail: { trackIndex: currentTrack, currentTime: audio.currentTime || 0 } }));
});

audio.addEventListener("ended", () => {
  if (roomActive) return;
  loadNextTrack();
  void playAmbient();
});

function unlockPlayback() {
  userInteracted = true;
  if (!roomActive && waitingForGesture) void playAmbient();
  if (userInteracted) {
    window.removeEventListener("pointerdown", unlockPlayback, true);
    window.removeEventListener("keydown", unlockPlayback, true);
    window.removeEventListener("touchstart", unlockPlayback, true);
  }
}

window.addEventListener("pointerdown", unlockPlayback, true);
window.addEventListener("keydown", unlockPlayback, true);
window.addEventListener("touchstart", unlockPlayback, true);

window.addEventListener("synctube:room-state", (event) => {
  syncRoomState(event.detail?.active === true);
});

// Never keep ambient audio running while the app is backgrounded or closing.
// Android TWA fires visibilitychange/pagehide when its activity is left.
let appVisible = !document.hidden;
function stopForBackground() {
  appVisible = false;
  audio.pause();
}
function resumeFromForeground() {
  appVisible = !document.hidden;
  if (appVisible && !roomActive) void playAmbient();
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopForBackground();
  else resumeFromForeground();
});
window.addEventListener("pagehide", stopForBackground);
window.addEventListener("freeze", stopForBackground);
window.addEventListener("pageshow", resumeFromForeground);

loadNextTrack();
void playAmbient();
