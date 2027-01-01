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

function loadNextTrack() {
  currentTrack = chooseTrack();
  audio.src = TRACKS[currentTrack];
  audio.load();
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
