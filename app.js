import { firebaseConfig } from "./firebase-config.js";
import "./ambient-music.js";
import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword,
  createUserWithEmailAndPassword, updateProfile, sendEmailVerification, signOut,
  GoogleAuthProvider, signInWithPopup
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import {
  getDatabase, ref, get, set, update, push, onValue, query,
  limitToLast, onDisconnect, remove, runTransaction, serverTimestamp
} from "https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
function setAmbientMusicRoomState(active) {
  window.dispatchEvent(new CustomEvent("synctube:room-state", { detail: { active: active === true } }));
}
// Bind defensively: one missing optional control must never abort the entire app module.
function bind(selector, eventName, handler, options) {
  const element = $(selector);
  if (!element) {
    console.warn(`[SyncTube] Skipped missing control: ${selector}`);
    return null;
  }
  element.addEventListener(eventName, handler, options);
  return element;
}
const requiredFirebaseValues = [firebaseConfig.apiKey, firebaseConfig.authDomain, firebaseConfig.databaseURL, firebaseConfig.projectId, firebaseConfig.appId];
const configReady = requiredFirebaseValues.every((value) => typeof value === "string" && value && !value.includes("YOUR_"));
let app = null, auth = null, db = null, currentUser = null, memberProfile = null;
let isOwner = false, activeRoomCode = null, roomMeta = null, sharedPlayback = null;
let pendingIncomingShare = null, incomingShareImportBusy = false, currentVideoId = "", currentVideoMeta = null, currentPlaylistId = "", currentQueueIds = [], currentPlaylistIndex = 0, ytPlayer = null, playerReady = false, currentInstagramUrl = "";
let roomUnsubs = [], ownerMembersUnsub = null, ownerRequestsUnsub = null, ownMembershipUnsub = null, serverTimeOffset = 0, lastPublishAt = 0;
const PLAYER_PREFS_KEY = "synctube-player-preferences";
let localPlayerPrefs = { speed: 1, volume: 100, muted: false, captionSize: 0 };
let instagramSizingObserver = null;
try {
  const savedPlayerPrefs = JSON.parse(localStorage.getItem(PLAYER_PREFS_KEY) || "null");
  if (savedPlayerPrefs && typeof savedPlayerPrefs === "object") {
    localPlayerPrefs = {
      speed: Number.isFinite(Number(savedPlayerPrefs.speed)) ? Math.max(0.25, Math.min(2, Number(savedPlayerPrefs.speed))) : 1,
      volume: Number.isFinite(Number(savedPlayerPrefs.volume)) ? Math.max(0, Math.min(100, Number(savedPlayerPrefs.volume))) : 100,
      muted: savedPlayerPrefs.muted === true,
      captionSize: Number.isFinite(Number(savedPlayerPrefs.captionSize)) ? Math.max(-1, Math.min(3, Math.round(Number(savedPlayerPrefs.captionSize)))) : 0
    };
  }
} catch { /* private browsing may disable storage */ }
function saveLocalPlayerPrefs() {
  try { localStorage.setItem(PLAYER_PREFS_KEY, JSON.stringify(localPlayerPrefs)); } catch {}
}

let publicRoomsUnsub = null, privateRoomsUnsub = null, memberDirectoryUnsub = null;
let ownerPendingApprovalIds = new Set(), ownerApprovalInitialised = false;
let latestPublicRooms = {}, latestPrivateRooms = {}, latestMemberDirectory = {}, latestOwnerPresence = {}, latestPrivateRoomAccess = {};
let ownedRoomIndexMigratedFor = "";
let activePresenceRef = null, activePresenceRoomCode = null, activePresenceSessionKey = null, activeOwnerPresenceRef = null, activeOwnerPresenceRoomCode = null;
let ownerOfflineTimer = null, ownerOfflineCountdownInterval = null, ownerOfflineRoomCode = null, ownerOfflineStartAt = 0;
let roomActionBusy = false, leaveRoomInFlight = null, lastChatSentAt = 0, lastDmSentAt = 0;
let activeDmUid = null, dmUnsub = null;
let settingsReturnFocus = null, accountReturnFocus = null;
let toastTimer = null, authMode = "signin";
let pendingVideoRating = 0, currentVideoRating = 0, currentVideoRatingKey = "";

function toast(message) {
  const node = $("#toast");
  node.textContent = message;
  node.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove("show"), 2600);
}
function setMessage(selector, message, type = "") {
  const node = $(selector);
  if (!node) return;
  node.textContent = message;
  node.className = `form-message${type ? ` ${type}` : ""}`;
}
function initials(value) {
  const name = (value || "S").trim();
  return name.split(/[\s._-]+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "S";
}
function boundedText(value, maxLength, fallback) { return String(value ?? "").trim().slice(0, maxLength) || fallback; }
function normalizeDisplayName(value, maxLength = 32) {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, maxLength);
}
function safeAvatarUrl(value) {
  try {
    const url = new URL(String(value || ""));
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return url.href;
  } catch { return ""; }
}
function showGate(which) {
  // Set the page-level gate first. CSS uses this as a second, fail-safe
  // visibility boundary so stale app markup can never sit below login.
  document.body.dataset.gate = which;
  $("#bootLoader")?.classList.toggle("hidden", which !== "loading" && which !== "error");
  const loaderMessage = $("#bootLoaderMessage");
  if (loaderMessage) loaderMessage.textContent = which === "error"
    ? "SyncTube couldn't finish checking your session. Check your connection and retry."
    : "Checking your session…";
  $("#bootLoaderRetry")?.classList.toggle("hidden", which !== "error");
  $("#authGate").classList.toggle("hidden", which !== "auth");
  $("#pendingGate").classList.toggle("hidden", which !== "pending");
  $("#appShell").classList.toggle("hidden", which !== "app");

  // The mobile navigation sits outside #appShell for fixed positioning.
  // Hide it explicitly until the account is approved and the app is available.
  const mobileNav = document.querySelector(".mobile-bottom-nav");
  if (mobileNav) {
    const appAvailable = which === "app";
    mobileNav.classList.toggle("hidden", !appAvailable);
    mobileNav.setAttribute("aria-hidden", String(!appAvailable));
    mobileNav.querySelectorAll("button").forEach((button) => {
      button.tabIndex = appAvailable ? 0 : -1;
    });
  }
}
function withTimeout(promise, timeoutMs, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(message)), timeoutMs);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
bind("#bootLoaderRetry", "click", () => window.location.reload());

function setBusy(button, busy, label = "Working…") {
  if (!button) return;
  if (busy) { button.dataset.originalHtml = button.innerHTML; button.textContent = label; button.disabled = true; }
  else { if (button.dataset.originalHtml) button.innerHTML = button.dataset.originalHtml; button.disabled = false; }
}
function formatTime(timestamp) {
  if (!timestamp) return "now";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "now";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
function userName() { return String(memberProfile?.displayName || currentUser?.displayName || currentUser?.email?.split("@")[0] || "Member").trim().slice(0, 32) || "Member"; }
function activeMember() { return Boolean(currentUser && memberProfile?.active === true); }
function hasStaffPrivileges() { return activeMember() && ["owner","staff","admin"].includes(memberProfile?.role); }
function roomIsHost() { return Boolean(activeRoomCode && roomMeta?.ownerUid === currentUser?.uid); }
function safeVideoId(value) { return /^[A-Za-z0-9_-]{11}$/.test(value || "") ? value : ""; }
function safePlaylistId(value) { return /^[A-Za-z0-9_-]{10,80}$/.test(value || "") ? value : ""; }
function parseInstagramLink(input) {
  const raw = String(input || "").trim();
  if (!raw) return null;
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    if (host !== "instagram.com") return null;
    const match = url.pathname.match(/^\/(reel|reels|p|tv)\/([A-Za-z0-9_-]+)\/?$/i);
    if (!match) return null;
    return { kind: "instagram", mediaType: match[1].toLowerCase(), instagramUrl: `https://www.instagram.com/${match[1].toLowerCase()}/${match[2]}/` };
  } catch { return null; }
}
function parseSharedMediaLink(input) {
  return parseYouTubeLink(input) || parseInstagramLink(input);
}
function parseYouTubeLink(input) {
  const raw = String(input || "").trim();
  if (safeVideoId(raw)) return { kind: "video", videoId: raw };
  try {
    const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    if (!(host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com") || host === "youtube-nocookie.com" || host.endsWith(".youtube-nocookie.com"))) return null;
    const playlistId = safePlaylistId(url.searchParams.get("list") || "");
    if (playlistId) return { kind: "playlist", playlistId };
    let videoId = "";
    if (host === "youtu.be") videoId = url.pathname.split("/").filter(Boolean)[0] || "";
    else if (url.pathname === "/watch") videoId = url.searchParams.get("v") || "";
    else if (/^\/(embed|shorts|live)\//.test(url.pathname)) videoId = url.pathname.split("/")[2] || "";
    return safeVideoId(videoId) ? { kind: "video", videoId: safeVideoId(videoId) } : null;
  } catch { return null; }
}

function extractYouTubeUrl(value) {
  const text = String(value || "");
  const match = text.match(/https?:\/\/(?:www\.|m\.|music\.)?(?:youtube\.com|youtu\.be)\/[^\s<>"']+/i);
  return match ? match[0].replace(/[),.;!?]+$/, "") : "";
}
function extractInstagramUrl(value) {
  const text = String(value || "");
  const match = text.match(/https?:\/\/(?:www\.|m\.)?instagram\.com\/(?:reel|reels|p|tv)\/[A-Za-z0-9_-]+\/?(?:\?[^\s<>"']*)?/i);
  return match ? match[0].replace(/[),.;!?]+$/, "") : "";
}
function persistPendingIncomingShare(resource) {
  pendingIncomingShare = resource;
  try { sessionStorage.setItem("synctube-pending-incoming-share", JSON.stringify(resource)); } catch {}
}
function restorePendingIncomingShare() {
  if (pendingIncomingShare) return pendingIncomingShare;
  try {
    const stored = JSON.parse(sessionStorage.getItem("synctube-pending-incoming-share") || "null");
    if (stored?.kind === "video") {
      const videoId = safeVideoId(stored.videoId);
      if (videoId) pendingIncomingShare = { kind: "video", videoId };
    } else if (stored?.kind === "playlist") {
      const playlistId = safePlaylistId(stored.playlistId);
      if (playlistId) pendingIncomingShare = { kind: "playlist", playlistId };
    } else if (stored?.kind === "instagram") {
      pendingIncomingShare = parseInstagramLink(stored.instagramUrl);
    }
  } catch {}
  return pendingIncomingShare;
}
function clearPendingIncomingShare() {
  pendingIncomingShare = null;
  try { sessionStorage.removeItem("synctube-pending-incoming-share"); } catch {}
}
function processIncomingShare() {
  const params = new URLSearchParams(window.location.search);
  const rawShare = params.get("url") || params.get("text") || params.get("title") || "";
  const sharedLink = extractYouTubeUrl(rawShare) || extractInstagramUrl(rawShare) || (parseSharedMediaLink(rawShare) ? rawShare : "");
  if (sharedLink) {
    const resource = parseSharedMediaLink(sharedLink);
    window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.hash}`);
    if (!resource) return toast("The shared link was not a supported YouTube or Instagram link");
    persistPendingIncomingShare(resource);
  } else {
    restorePendingIncomingShare();
  }
  if (!pendingIncomingShare) return;
  const resource = pendingIncomingShare;
  if (activeRoomCode && roomIsHost()) importIncomingShare();
  else if (!activeRoomCode) {
    const kind = resource.kind === "instagram" ? "Instagram post" : resource.kind === "playlist" ? "YouTube playlist" : "YouTube video";
    toast(`${kind} received. Create or join a room; the host can add it to the shared playlist.`);
  } else toast("Only the room host can add videos to the shared playlist.");
}

async function importIncomingShare() {
  if (!pendingIncomingShare || incomingShareImportBusy) return false;
  if (!activeRoomCode) { toast("Create or join a room before loading shared content."); return false; }
  if (!roomIsHost()) { toast("Only the room host can add videos to the shared playlist."); return false; }
  const resource = pendingIncomingShare;
  incomingShareImportBusy = true;
  try {
    let imported = false;
    if (resource.kind === "playlist") imported = await setSharedPlaylist(resource);
    else if (resource.kind === "instagram") imported = await setSharedInstagram(resource);
    else imported = await appendVideoToSharedQueue(resource.videoId);
    if (imported && pendingIncomingShare === resource) clearPendingIncomingShare();
    return Boolean(imported);
  } finally {
    incomingShareImportBusy = false;
  }
}



function makeAppView(id, title, description) {
  const view = document.createElement("section");
  view.className = "app-view";
  view.id = id + "View";
  view.dataset.appViewPanel = id;
  const head = document.createElement("header");
  head.className = "view-heading";
  const h = document.createElement("h1");
  h.textContent = title;
  const p = document.createElement("p");
  p.textContent = description;
  head.append(h, p);
  view.append(head);
  return view;
}
function setupAppScreens() {
  const workspace = $(".workspace"), discover = $(".discover-column"), watch = $(".watch-column");
  if (!workspace || !discover || !watch || $("#homeView")) return;
  const socialHeader = document.createElement("header");
  socialHeader.className = "social-mobile-header";
  socialHeader.innerHTML = '<button class="social-header-notifications" type="button" aria-label="Notifications" title="Notifications"><svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path stroke="none" d="M0 0h24v24H0z" fill="none" /><path d="M10 5a2 2 0 0 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6" /><path d="M9 17v1a3 3 0 0 0 6 0v-1" /><path d="M21 6.727a11.05 11.05 0 0 0 -2.794 -3.727" /><path d="M3 6.727a11.05 11.05 0 0 1 2.792 -3.727" /></svg></button><a class="brand" href="#top" aria-label="SyncTube home"><span class="brand-mark"><img src="./assets/synctube-orbit-mark.webp" alt="" width="104" height="104"></span><span class="brand-word"><span class="brand-sync">Sync</span><span class="brand-tube">Tube</span></span></a><span class="social-header-room" id="socialHeaderRoomStatus" hidden><i aria-hidden="true"></i><span id="socialHeaderRoomName"></span></span><span class="social-header-actions"><button class="social-header-settings" id="globalSettingsBtn" type="button" aria-label="Open app settings" title="App settings">⚙</button></span>';
  workspace.before(socialHeader);
  const desktopTopbarRight = document.querySelector(".topbar-right");
  if (desktopTopbarRight && !$("#desktopSettingsBtn")) {
    const desktopSettingsButton = document.createElement("button");
    desktopSettingsButton.type = "button";
    desktopSettingsButton.id = "desktopSettingsBtn";
    desktopSettingsButton.className = "icon-btn";
    desktopSettingsButton.textContent = "⚙";
    desktopSettingsButton.setAttribute("aria-label", "Open app settings");
    desktopSettingsButton.title = "App settings";
    desktopTopbarRight.insertBefore(desktopSettingsButton, $("#topAvatar"));
    const notificationButton = document.createElement("button");
    notificationButton.type = "button";
    notificationButton.className = "icon-btn notification-bell-btn";
    notificationButton.setAttribute("aria-label", "Notifications");
    notificationButton.title = "Notifications";
    notificationButton.innerHTML = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"24\" height=\"24\" viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.25\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path stroke=\"none\" d=\"M0 0h24v24H0z\" fill=\"none\" /><path d=\"M10 5a2 2 0 0 1 4 0a7 7 0 0 1 4 6v3a4 4 0 0 0 2 3h-16a4 4 0 0 0 2 -3v-3a7 7 0 0 1 4 -6\" /><path d=\"M9 17v1a3 3 0 0 0 6 0v-1\" /><path d=\"M21 6.727a11.05 11.05 0 0 0 -2.794 -3.727\" /><path d=\"M3 6.727a11.05 11.05 0 0 1 2.792 -3.727\" /></svg>";
    const desktopTopbar = document.querySelector(".topbar");
    if (desktopTopbar) desktopTopbar.insertBefore(notificationButton, desktopTopbar.firstChild);
  }
  const welcome = discover.querySelector(".welcome-row");
  const importCard = discover.querySelector(".playlist-intro");
  const bulkBuilder = $("#bulkQueueBuilder"), queuePanel = $("#queuePanel");
  const footer = discover.querySelector(".content-footer");
  const sakuraStage = $("#sakuraStage");
  const playerCard = $("#playerCard"), roomPanel = $("#roomPanel"), ownerPanel = $("#ownerPanel");
  const playlistForm = $("#playlistForm");
  const roomMetrics = $("#roomActive .room-metrics"), roomPeople = $("#roomPeople"), chatBox = $(".chat-box");
  const home = makeAppView("home", "Home", "");
  home.querySelector(".view-heading")?.remove();
  const homeLyrics = document.createElement("div");
  homeLyrics.className = "home-lyrics hidden";
  homeLyrics.id = "homeAmbientLyrics";
  homeLyrics.setAttribute("role", "status");
  homeLyrics.setAttribute("aria-live", "off");
  homeLyrics.innerHTML = '<span class="home-lyrics-track">DHOOP KA EK PAL</span><span class="home-lyrics-line"></span>';
  home.append(homeLyrics);
  const lyricsLine = homeLyrics.querySelector(".home-lyrics-line");
  let lyricsTrackIndex = -1;
  // Per-line windows from the audio review. Explicit end times clear the overlay during pauses.
  const dhoopLyrics = [
    { start: 11.00, end: 16.50, text: "Dhoop aayi khidki pe dabi paon si" },
    { start: 16.80, end: 22.00, text: "Lagdi ke farsh pe dhoor ke sitaare" },
    { start: 22.40, end: 27.00, text: "Chup chap baitha hoon main yahaan pe" },
    { start: 27.50, end: 33.50, text: "Zindagi ruki hai is ek mod pe" },
    { start: 35.50, end: 38.50, text: "Sab kuch shaant hai" },
    { start: 38.80, end: 43.80, text: "Bas ye subah hai" },
    { start: 46.20, end: 49.00, text: "Kuch na maangoon main" },
    { start: 49.30, end: 54.50, text: "Bas ye pal mera hai" },
    { start: 56.00, end: 61.00, text: "Hawa mein tairte chhote se tinke" },
    { start: 61.30, end: 66.20, text: "Meri hi tarah thode be-parwaah hain" },
    { start: 67.00, end: 71.80, text: "Koi jaldi nahi koi fikar nahi" },
    { start: 72.20, end: 77.80, text: "Ye thahra sa pal mera rasta hai" },
    { start: 80.00, end: 83.00, text: "Sab kuch shaant hai" },
    { start: 83.20, end: 88.50, text: "Bas ye subah hai" },
    { start: 90.60, end: 93.60, text: "Kuch na maangoon main" },
    { start: 93.80, end: 98.50, text: "Bas ye pal mera hai" },
    { start: 124.00, end: 126.90, text: "Sab kuch shaant hai" },
    { start: 127.00, end: 129.00, text: "Mera hi pal hai" },
    { start: 129.20, end: 131.00, text: "Shaant hai sab kuch" },
    { start: 131.30, end: 133.80, text: "Khidki ki dhoop ki tarah" }
  ];
  const updateHomeLyrics = (trackIndex, currentTime = 0) => {
    if (trackIndex !== 1) {
      homeLyrics.classList.add("hidden");
      lyricsTrackIndex = trackIndex;
      return;
    }
    const active = dhoopLyrics.find(({ start, end }) => currentTime >= start && currentTime < end);
    const nextText = active?.text || "";
    if (lyricsTrackIndex !== trackIndex) lyricsLine.textContent = "";
    lyricsTrackIndex = trackIndex;
    if (lyricsLine.textContent !== nextText) {
      homeLyrics.classList.remove("is-visible");
      window.setTimeout(() => {
        lyricsLine.textContent = nextText;
        homeLyrics.classList.toggle("hidden", !nextText);
        requestAnimationFrame(() => homeLyrics.classList.toggle("is-visible", Boolean(nextText)));
      }, 160);
    }
  };
  window.addEventListener("synctube:ambient-track", (event) => updateHomeLyrics(event.detail?.trackIndex ?? -1, 0));
  window.addEventListener("synctube:ambient-time", (event) => updateHomeLyrics(event.detail?.trackIndex ?? -1, event.detail?.currentTime ?? 0));
  // Home uses a plain black background; no WebGL scene is mounted.
  const watchView = makeAppView("watch", "Rooms", "Discover a public watch party or return to a room you have joined.");
  const roomsSearch = document.createElement("label");
  roomsSearch.className = "rooms-google-search";
  roomsSearch.setAttribute("role", "search");
  roomsSearch.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.5"></circle><path d="m16 16 4.2 4.2"></path></svg><input id="roomsGoogleSearchInput" type="search" placeholder="Search SyncTube" aria-label="Search SyncTube" autocomplete="off" enterkeyhint="search">';

  const rooms = document.createElement("section");
  rooms.id = "watchRoomsGate";
  rooms.className = "watch-rooms-gate";
  const roomsHeading = document.createElement("div");
  roomsHeading.className = "watch-rooms-heading";
  roomsHeading.innerHTML = '<span class="eyebrow">WATCH TOGETHER</span><h2>Find a room</h2><p>Join a public watch party or open a private invitation.</p>';
  rooms.append(roomsHeading);
  const watchSession = document.createElement("section");
  watchSession.id = "watchSession";
  watchSession.className = "watch-session";
  watchSession.hidden = true;
  const chat = makeAppView("chat", "Messages", "Private conversations with approved SyncTube members.");
  const members = makeAppView("members", "People", "See who is in your room and who is here right now.");
  const profile = makeAppView("profile", "Profile", "Your account and room preferences.");
  const admin = makeAppView("admin", "Owner console", "Manage SyncTube membership and room operations. These controls are available only to the owner.");
  admin.querySelector(".view-heading")?.remove();
  const roomTabs = document.createElement("nav");
  roomTabs.className = "room-context-nav";
  roomTabs.setAttribute("aria-label", "Current room");
  for (const [id, label, symbol] of [
    ["watch","Watch",'<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.8v14.4L19 12 7 4.8Z"/></svg>'],
    ["members","People",'<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="8" r="3"/><path d="M3.5 19a5.5 5.5 0 0 1 11 0M16 5.5a3 3 0 0 1 0 5.8M17 14a4.5 4.5 0 0 1 3.5 4.4"/></svg>']
  ]) {
    const tab = document.createElement("button");
    tab.type = "button"; tab.dataset.openView = id;
    tab.innerHTML = `<span aria-hidden="true">${symbol}</span> ${label}`;
    roomTabs.append(tab);
  }
  [watchView, chat, members].forEach((view) => {
    const tabs = roomTabs.cloneNode(true);
    view.querySelector(".view-heading")?.after(tabs);
  });
  const adminIntro = document.createElement("section");
  adminIntro.className = "admin-console-hero";
  adminIntro.innerHTML = '<div><span class="eyebrow">OWNER WORKSPACE</span><h2>Manage your community</h2><p>Review access requests and manage approved accounts. These tools are available only to the SyncTube owner.</p></div><span class="owner-console-access">OWNER ACCESS</span>';
  if (ownerPanel) {
    ownerPanel.classList.add("owner-console-board");
    const ownerHeader = ownerPanel.querySelector(".owner-card-head");
    const requestList = ownerPanel.querySelector("#approvalRequestList");
    const memberList = ownerPanel.querySelector("#memberList");
    const ownerMessage = ownerPanel.querySelector("#ownerMessage");
    const makeOwnerHeading = (index, kicker, title, description) => {
      const heading = document.createElement("div");
      heading.className = "owner-section-heading";
      heading.innerHTML = `<div><span class="eyebrow">${kicker}</span><h3>${title}</h3><p>${description}</p></div><span class="owner-section-index">${index}</span>`;
      return heading;
    };
    const requestSection = document.createElement("section");
    requestSection.className = "owner-console-section";
    requestSection.append(makeOwnerHeading("01", "MEMBERSHIP", "Access requests", "Approve people you want to invite into SyncTube."));
    if (ownerMessage) requestSection.append(ownerMessage);
    if (requestList) requestSection.append(requestList);
    const memberSection = document.createElement("section");
    memberSection.className = "owner-console-section";
    memberSection.append(makeOwnerHeading("02", "DIRECTORY", "Approved members", "Accounts currently allowed to enter the community."));
    const memberSearch = document.createElement("label");
    memberSearch.className = "owner-member-search";
    memberSearch.innerHTML = '<span aria-hidden="true">⌕</span><input id="ownerMemberSearch" type="search" placeholder="Search approved members" aria-label="Search approved members" autocomplete="off">';
    memberSection.append(memberSearch);
    if (memberList) memberSection.append(memberList);
    const addMemberForm = document.createElement("form");
    addMemberForm.id = "addMemberForm";
    addMemberForm.className = "owner-add-member-form";
    addMemberForm.innerHTML = '<label for="memberUidInput"><strong>Approve by account UID</strong><small>Use this only when a member has shared their Firebase account UID with you.</small></label><div><input id="memberUidInput" name="uid" type="text" inputmode="text" autocomplete="off" maxlength="128" placeholder="Paste member UID"><button class="btn btn-primary btn-small" type="submit">Approve</button></div>';
    memberSection.append(addMemberForm);
    memberSection.querySelector("#ownerMemberSearch")?.addEventListener("input", (event) => {
      const query = event.target.value.trim().toLocaleLowerCase();
      memberSection.querySelectorAll("#memberList > .member-item").forEach((row) => {
        row.hidden = Boolean(query) && !row.textContent.toLocaleLowerCase().includes(query);
      });
    });
    const ownerGrid = document.createElement("div");
    ownerGrid.className = "owner-console-grid";
    ownerGrid.append(requestSection, memberSection);
    ownerPanel.replaceChildren(...[ownerHeader, ownerGrid].filter(Boolean));
  }
  admin.append(adminIntro);
  const primaryNav = document.querySelector(".app-primary-nav");
  if (primaryNav) {
    primaryNav.replaceChildren();
    const destinations = [
      ["home", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1V10Z"/></svg>', "Home"],
      ["watch", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7.5h16M4 12h16M4 16.5h16"/></svg>', "Rooms"],
      ["chat", '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.5 11.5a8 8 0 0 1-8 8H5l-1.5 1.5v-5.2a8 8 0 1 1 17-4.3Z"/></svg>', "Messages"],
      ["profile", '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="3.5"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>', "Profile"]
    ];
    for (const [id, icon, label] of destinations) {
      const button = document.createElement("button");
      button.type = "button"; button.className = "nav-item"; button.dataset.appView = id;
      button.innerHTML = `<span class="nav-icon">${icon}</span><span class="nav-label">${label}</span>`;
      button.title = label;
      button.setAttribute("aria-label", label);
      primaryNav.append(button);
    }
  }
  // Home intentionally starts as an empty, pure-black canvas.
  const publicRoomsCard = document.createElement("section");
  publicRoomsCard.className = "room-directory-section";
  publicRoomsCard.id = "publicRoomsPanel";
  publicRoomsCard.setAttribute("role","tabpanel");
  publicRoomsCard.innerHTML = '<div class="section-head"><h2>Public rooms</h2></div><div id="publicRoomList" class="room-directory-list"><p class="directory-empty">Loading public rooms…</p></div>';
  const privateRoomsCard = document.createElement("section");
  privateRoomsCard.className = "room-directory-section";
  privateRoomsCard.id = "myRoomsPanel";
  privateRoomsCard.setAttribute("role","tabpanel");
  privateRoomsCard.innerHTML = '<div class="section-head"><h2>My rooms and invitations</h2><button type="button" class="text-button" id="legacyRoomJoinBtn">Open with a room code</button></div><div id="privateRoomList" class="room-directory-list"><p class="directory-empty">Loading your rooms…</p></div>';
  const roomsToolbar = document.createElement("section");
  roomsToolbar.className = "rooms-toolbar";
  roomsToolbar.innerHTML = '<label class="rooms-search" for="roomDirectorySearch"><svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="10.8" cy="10.8" r="6.5"></circle><path d="m16 16 4.2 4.2"></path></svg><input id="roomDirectorySearch" type="search" placeholder="Search rooms" aria-label="Search rooms or hosts" autocomplete="off"></label><button class="btn btn-primary rooms-create-button" id="createRoomFromRoomsBtn" type="button">Create room</button>';
  const roomsTabs = document.createElement("div");
  roomsTabs.className = "rooms-switcher";
  roomsTabs.setAttribute("role","tablist");
  roomsTabs.setAttribute("aria-label","Room lists");
  roomsTabs.innerHTML = '<button type="button" role="tab" aria-controls="publicRoomsPanel" aria-selected="true" class="active" data-room-tab="discover">Discover rooms</button><button type="button" role="tab" aria-controls="myRoomsPanel" aria-selected="false" data-room-tab="mine">My rooms</button>';
  rooms.append(roomsToolbar, roomsTabs, publicRoomsCard, privateRoomsCard);
  const watchTabs = document.createElement("nav");
  watchTabs.className = "watch-content-tabs";
  watchTabs.setAttribute("aria-label", "Watch content");
  watchTabs.innerHTML = '<button type="button" class="active" aria-selected="true" data-watch-content="live">Room chat</button><button type="button" aria-selected="false" data-watch-content="queue">Queue <span id="watchQueueTabCount"></span></button>';
  const liveChatPanel = document.createElement("section");
  liveChatPanel.className = "watch-live-panel";
  liveChatPanel.id = "watchLiveChatPanel";
  if (chatBox) liveChatPanel.append(chatBox);
  const watchQueuePanel = document.createElement("section");
  watchQueuePanel.className = "watch-queue-panel";
  watchQueuePanel.id = "watchQueuePanel";
  watchQueuePanel.hidden = true;
  if (importCard) watchQueuePanel.append(importCard);
  if (playlistForm) watchQueuePanel.append(playlistForm);
  if (bulkBuilder) watchQueuePanel.append(bulkBuilder);
  if (queuePanel) watchQueuePanel.append(queuePanel);
  if (footer) watchQueuePanel.append(footer);
  watchSession.append(playerCard, watchTabs, liveChatPanel, watchQueuePanel, roomPanel);
  watchView.append(roomsSearch, rooms, watchSession);

  // Hide SyncTube's own bottom navigation while the mobile search keyboard is open.
  const roomsSearchInput = roomsSearch.querySelector("#roomsGoogleSearchInput");
  if (roomsSearchInput) {
    const visualViewport = window.visualViewport;
    let roomsViewportBaseline = Math.max(window.innerHeight, visualViewport?.height || 0);
    const updateRoomsKeyboardState = () => {
      const focused = document.activeElement === roomsSearchInput;
      const currentHeight = visualViewport?.height || window.innerHeight;
      if (!focused) {
        document.body.classList.remove("rooms-keyboard-open");
        roomsViewportBaseline = Math.max(window.innerHeight, currentHeight);
        return;
      }
      const keyboardOpen = window.matchMedia("(max-width: 760px)").matches
        && (roomsViewportBaseline - currentHeight > 110);
      document.body.classList.toggle("rooms-keyboard-open", keyboardOpen);
    };
    roomsSearchInput.addEventListener("focus", () => {
      roomsViewportBaseline = Math.max(window.innerHeight, visualViewport?.height || 0);
      requestAnimationFrame(updateRoomsKeyboardState);
      window.setTimeout(updateRoomsKeyboardState, 180);
      window.setTimeout(updateRoomsKeyboardState, 420);
    });
    roomsSearchInput.addEventListener("blur", () => window.setTimeout(updateRoomsKeyboardState, 80));
    visualViewport?.addEventListener("resize", updateRoomsKeyboardState);
    window.addEventListener("resize", updateRoomsKeyboardState);
    document.addEventListener("visibilitychange", updateRoomsKeyboardState);
  }
  const setWatchContent = (tab) => {
    const showQueue = tab === "queue";
    liveChatPanel.hidden = showQueue;
    watchQueuePanel.hidden = !showQueue;
    watchTabs.querySelectorAll("[data-watch-content]").forEach((button) => {
      const active = button.dataset.watchContent === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
  };
  watchTabs.addEventListener("click", (event) => {
    const button = event.target.closest("[data-watch-content]");
    if (button) setWatchContent(button.dataset.watchContent);
  });
  const chatLayout = document.createElement("section");
  chatLayout.className = "dm-layout";
  chatLayout.innerHTML = '<aside class="dm-contact-pane"><div class="dm-pane-heading"><h2>Direct messages</h2><span>Approved members</span></div><div id="dmContactList" class="dm-contact-list"><p class="dm-empty">Loading members…</p></div></aside><section class="dm-thread"><header class="dm-thread-head"><div><strong id="dmThreadName">Choose a conversation</strong><small id="dmThreadHint">Your private messages stay between you and the selected member.</small></div></header><div id="dmMessages" class="dm-messages"><p class="dm-empty">Select an approved member to start a private conversation.</p></div><form id="dmForm" class="dm-form"><input id="dmInput" type="text" maxlength="500" placeholder="Write a private message…" autocomplete="off" aria-label="Private message" disabled><button type="submit" aria-label="Send private message" disabled>↑</button></form></section>';
  chat.append(chatLayout);

  const memberContent = document.createElement("div");
  memberContent.id = "membersPageContent";
  memberContent.className = "room-page-content";
  const membersEmpty = document.createElement("div");
  membersEmpty.id = "membersPageEmpty";
  membersEmpty.className = "feature-card room-page-empty";
  membersEmpty.innerHTML = "<h2>No room members yet</h2><p>Join or create a room to see its participants.</p>";
  if (roomMetrics) memberContent.append(roomMetrics);
  if (roomPeople) {
    const peopleCard = document.createElement("section");
    peopleCard.className = "feature-card members-card";
    const peopleTitle = document.createElement("h2");
    peopleTitle.textContent = "People in this room";
    peopleCard.append(peopleTitle, roomPeople);
    memberContent.append(peopleCard);
  }
  members.append(membersEmpty, memberContent);

  const accountCard = document.createElement("section");
  accountCard.className = "feature-card profile-card social-profile-card";
  accountCard.innerHTML = '<div class="social-profile-top"><div class="social-profile-avatar-wrap"><div class="account-avatar social-account-avatar" id="profileAvatar">S</div></div><div class="social-profile-identity"><h2 id="profileDisplayName">SyncTube member</h2><p id="profileEmail">Google account</p><span class="social-member-label" id="profileRoleLabel">APPROVED MEMBER</span></div></div><div class="profile-name-editor"><div class="profile-name-editor-head"><span><strong>Display name</strong><small>This is the name other members see.</small></span><button class="btn btn-outline btn-small" id="editDisplayNameBtn" type="button">Edit name</button></div><form id="profileNameForm" class="profile-name-form hidden"><label for="profileNameInput">Your SyncTube name</label><input id="profileNameInput" name="displayName" type="text" maxlength="32" minlength="2" autocomplete="nickname" required placeholder="Enter a display name"><div class="profile-name-form-actions"><button class="btn btn-outline btn-small" id="cancelDisplayNameBtn" type="button">Cancel</button><button class="btn btn-primary btn-small" id="saveDisplayNameBtn" type="submit">Save name</button></div><p id="profileNameMessage" class="form-message" role="status" aria-live="polite"></p></form></div><div class="social-profile-actions"><button class="btn btn-outline btn-small" id="profileAccountDetailsBtn" type="button">Account details</button><button class="btn btn-outline btn-small" id="profileMyRoomsBtn" type="button">My rooms</button></div><div class="social-profile-settings"><div class="profile-setting-row social-instagram-row"><div><strong>Instagram embeds</strong><small>Supported public Reels and posts can appear in rooms. Playback remains controlled by Instagram.</small></div><span class="social-coming-soon">Embed only</span></div><section class="sakura-settings-section" id="sakuraSettingsSection" aria-labelledby="sakuraSettingsTitle"><div class="sakura-settings-head"><div><span class="eyebrow">BACKGROUND &amp; AUDIO</span><h3 id="sakuraSettingsTitle">Cherry blossom scene</h3></div><button class="btn btn-outline btn-small" id="sakuraSoundToggle" type="button" aria-pressed="false">Sound: Off</button></div><div class="sakura-range-row"><div class="sakura-range-label"><span>Wind chimes volume</span><span id="sakuraSoundVolVal">55%</span></div><input id="sakuraSoundVolume" type="range" min="0" max="1" step="0.05" value="0.55" aria-label="Wind chimes volume"></div><div class="sakura-settings-row"><div><strong>Scene quality</strong><small>Balances sharpness and battery usage.</small></div><select id="sakuraQualitySelect" aria-label="Cherry blossom scene quality"><option value="high">High</option><option value="mobile">Mobile</option><option value="eco">Eco</option></select></div><div class="sakura-range-row"><div class="sakura-range-label"><span>Breeze</span><span id="sakuraBreezeVal">1.0×</span></div><input id="sakuraBreezeRange" type="range" min="0.2" max="2.0" step="0.1" value="1.0" aria-label="Cherry blossom breeze"></div><div class="sakura-range-row"><div class="sakura-range-label"><span>Lantern glow</span><span id="sakuraLanternVal">1.00×</span></div><input id="sakuraLanternRange" type="range" min="0.4" max="1.6" step="0.05" value="1.0" aria-label="Cherry blossom lantern glow"></div><div class="sakura-range-row"><div class="sakura-range-label"><span>Touch sensitivity</span><span id="sakuraTouchSensitivityVal">1.0×</span></div><input id="sakuraTouchSensitivity" type="range" min="0.5" max="2" step="0.1" value="1" aria-label="Background touch sensitivity"></div><div class="sakura-settings-actions"><button class="btn btn-outline btn-small" id="sakuraMotionToggle" type="button">Pause motion</button><button class="btn btn-outline btn-small" id="sakuraResetBtn" type="button">Reset view</button></div><p class="sakura-settings-note">Sound is off by default. Turn it on when you want the scene audio.</p></section><button class="btn btn-outline btn-wide" id="profileOwnerConsoleBtn" type="button" hidden>Owner console</button><button class="btn btn-outline social-signout" id="profileSignOutBtn" type="button">Sign out</button><button class="btn btn-quiet social-close-app" id="profileCloseAppBtn" type="button" aria-label="Close SyncTube"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18l6-6-6-6"/><path d="M4 12h11"/><path d="M20 4v16"/></svg><span>Close SyncTube</span></button></div>';
  const sakuraSettings = accountCard.querySelector("#sakuraSettingsSection");
  if (sakuraSettings) {
    const settingsDisclosure = document.createElement("details");
    settingsDisclosure.className = "sakura-settings-disclosure";
    const settingsSummary = document.createElement("summary");
    settingsSummary.innerHTML = '<span><strong>Home scene controls</strong><small>Sound, motion and visual quality</small></span><span class="disclosure-chevron" aria-hidden="true">⌄</span>';
    sakuraSettings.before(settingsDisclosure);
    settingsDisclosure.append(settingsSummary, sakuraSettings);
  }
  profile.append(accountCard);

  // A small in-app exit action keeps normal navigation inside SyncTube.
  // In a Trusted Web Activity, window.close() can close the Chrome-owned TWA tab.
  const closeAppSheet = document.createElement("div");
  closeAppSheet.id = "closeAppSheet";
  closeAppSheet.className = "settings-backdrop hidden";
  closeAppSheet.setAttribute("role", "dialog");
  closeAppSheet.setAttribute("aria-modal", "true");
  closeAppSheet.setAttribute("aria-labelledby", "closeAppTitle");
  closeAppSheet.innerHTML = '<section class="settings-sheet close-app-sheet"><div class="sheet-grabber" aria-hidden="true"></div><div class="settings-sheet-head"><div><span class="eyebrow">SYNC TUBE</span><h2 id="closeAppTitle">Close SyncTube?</h2></div><button class="sheet-close" id="dismissCloseAppBtn" type="button" aria-label="Keep SyncTube open">×</button></div><p class="close-app-copy">Your room and account will stay saved. You can open SyncTube again anytime.</p><p class="close-app-fallback" id="closeAppFallback" role="status" aria-live="polite" hidden>Chrome kept SyncTube open. Use your phone’s Back gesture once to leave.</p><div class="close-app-actions"><button class="btn btn-outline" id="keepSyncTubeOpenBtn" type="button">Keep open</button><button class="btn btn-primary" id="confirmCloseAppBtn" type="button">Close app</button></div></section>';
  document.body.append(closeAppSheet);

  let closeAppReturnFocus = null;
  const openCloseAppSheet = () => {
    closeAppReturnFocus = document.activeElement;
    $("#closeAppFallback").hidden = true;
    $("#confirmCloseAppBtn").disabled = false;
    $("#confirmCloseAppBtn").textContent = "Close app";
    closeAppSheet.classList.remove("hidden");
    closeAppSheet.setAttribute("aria-hidden", "false");
    document.body.classList.add("sheet-open");
    $("#keepSyncTubeOpenBtn").focus();
  };
  const dismissCloseAppSheet = () => {
    closeAppSheet.classList.add("hidden");
    closeAppSheet.setAttribute("aria-hidden", "true");
    if ($("#playerSettingsSheet")?.classList.contains("hidden")
        && $("#accountSheet")?.classList.contains("hidden")
        && $("#videoRatingSheet")?.classList.contains("hidden")) {
      document.body.classList.remove("sheet-open");
    }
    closeAppReturnFocus?.focus?.();
    closeAppReturnFocus = null;
  };
  $("#profileCloseAppBtn")?.addEventListener("click", openCloseAppSheet);
  $("#dismissCloseAppBtn")?.addEventListener("click", dismissCloseAppSheet);
  $("#keepSyncTubeOpenBtn")?.addEventListener("click", dismissCloseAppSheet);
  closeAppSheet.addEventListener("click", (event) => {
    if (event.target === closeAppSheet) dismissCloseAppSheet();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !closeAppSheet.classList.contains("hidden")) {
      dismissCloseAppSheet();
    }
  });
  $("#confirmCloseAppBtn")?.addEventListener("click", () => {
    const button = $("#confirmCloseAppBtn");
    const fallback = $("#closeAppFallback");
    button.disabled = true;
    button.textContent = "Closing…";
    // Call synchronously from the user's tap so Chrome retains user activation.
    try { window.close(); } catch { /* The fallback below remains available. */ }
    window.setTimeout(() => {
      if (!document.hidden && document.visibilityState === "visible") {
        fallback.hidden = false;
        button.disabled = false;
        button.textContent = "Try again";
      }
    }, 700);
  });

  if (ownerPanel) admin.append(ownerPanel);

  workspace.replaceChildren(home, watchView, chat, members, profile, admin);
  applyTheme();
  const setRoomsTab = (tab) => {
    const showMine = tab === "mine";
    publicRoomsCard.hidden = showMine;
    privateRoomsCard.hidden = !showMine;
    roomsTabs.querySelectorAll("[data-room-tab]").forEach((button) => {
      const active = button.dataset.roomTab === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
  };
  roomsTabs.querySelectorAll("[data-room-tab]").forEach((button) => button.addEventListener("click", () => setRoomsTab(button.dataset.roomTab)));
  setRoomsTab("discover");
  const filterRooms = () => {
    const query = ($("#roomDirectorySearch")?.value || "").trim().toLocaleLowerCase();
    [$("#publicRoomList"), $("#privateRoomList")].forEach((list) => {
      if (!list) return;
      [...list.children].forEach((card) => {
        card.hidden = Boolean(query) && !card.textContent.toLocaleLowerCase().includes(query);
      });
    });
  };
  $("#roomDirectorySearch")?.addEventListener("input", filterRooms);
  $("#roomsGoogleSearchInput")?.addEventListener("input", (event) => { const field = $("#roomDirectorySearch"); if (field) { field.value = event.target.value; filterRooms(); } });
  [$("#publicRoomList"), $("#privateRoomList")].filter(Boolean).forEach((list) => {
    new MutationObserver(filterRooms).observe(list, { childList: true, subtree: true });
  });



  bind("#createRoomFromRoomsBtn", "click", () => openRoomModal("create"));
  bind("#legacyRoomJoinBtn", "click", () => openRoomModal("legacy"));
  bind("#profileAccountDetailsBtn", "click", openAccountSheet);
  bind("#playerPlaybackSettingsBtn", "click", openPlayerSettings);
  bind("#globalSettingsBtn", "click", () => navigateAppView("profile"));
  bind("#desktopSettingsBtn", "click", () => navigateAppView("profile"));
  bind("#editDisplayNameBtn", "click", () => {
    const form = $("#profileNameForm");
    $("#profileNameInput").value = userName();
    setMessage("#profileNameMessage", "");
    form.classList.remove("hidden");
    $("#profileNameInput").focus();
  });
  bind("#cancelDisplayNameBtn", "click", () => {
    $("#profileNameForm").classList.add("hidden");
    setMessage("#profileNameMessage", "");
  });
  bind("#profileNameForm", "submit", async (event) => {
    event.preventDefault();
    if (!currentUser || !activeMember()) return setMessage("#profileNameMessage", "Sign in with an approved account to change your name.", "error");
    const displayName = normalizeDisplayName($("#profileNameInput").value);
    if (displayName.length < 2) return setMessage("#profileNameMessage", "Use at least 2 characters.", "error");
    const button = $("#saveDisplayNameBtn");
    setBusy(button, true, "Saving…");
    try {
      const profileRef=ref(db,`memberDirectory/${currentUser.uid}`),profileSnap=await get(profileRef),previous=profileSnap.val()||{};
      const changed=previous.displayName!==displayName,last=Number(previous.nameChangedAt)||0,remaining=1800000-(Date.now()+serverTimeOffset-last);
      if(changed&&last&&remaining>0&&!hasStaffPrivileges())throw new Error(`You can change your name again in about ${Math.ceil(remaining/60000)} minutes.`);
      await set(profileRef,{displayName,updatedAt:serverTimestamp(),nameChangedAt:changed||!last?serverTimestamp():last});
      memberProfile={...(memberProfile||{}),displayName,nameChangedAt:changed?Date.now()+serverTimeOffset:last};
      memberProfile = { ...(memberProfile || {}), displayName };
      try { await updateProfile(currentUser, { displayName }); }
      catch (profileError) { console.warn("Firebase Auth display name could not be refreshed; SyncTube profile is saved.", profileError); }
      const name = userName();
      $("#profileDisplayName").textContent = name;
      $("#sidebarName").textContent = name;
      $("#accountDisplayName").textContent = name;
      ["profileAvatar","sidebarAvatar","topAvatar","homeStoryAvatar","bottomProfileAvatar"].forEach((id) => {
        const node = document.getElementById(id);
        if (node && !node.classList.contains("has-photo")) node.textContent = initials(name);
      });
      if (activePresenceRef) {
        try { await update(activePresenceRef, { name }); }
        catch (presenceError) { console.warn("Could not refresh active room presence name", presenceError); }
      }
      $("#profileNameForm").classList.add("hidden");
      setMessage("#profileNameMessage", "Your display name has been updated.");
      toast("Display name updated.");
    } catch (error) {
      setMessage("#profileNameMessage", `Could not save your name: ${error.message || "Please try again."}`, "error");
    } finally { setBusy(button, false); }
  });
  bind("#profileMyRoomsBtn", "click", () => { setRoomsTab("mine"); navigateAppView("watch"); });
  bind("#profileOwnerConsoleBtn", "click", () => navigateAppView("admin"));
  bind("#profileSignOutBtn", "click", handleSignOut);
  (() => {
    const PREFS_KEY = "synctube-sakura-prefs";
    const defaults = { quality:"high", breeze:1, lanternGlow:1, paused:false, soundEnabled:false, soundVolume:0.55, touchSensitivity:1 };
    let prefs = { ...defaults };
    try { const saved = JSON.parse(localStorage.getItem(PREFS_KEY) || "{}"); if (saved && typeof saved === "object") prefs = { ...defaults, ...saved }; } catch {}
    prefs.quality = ["high","mobile","eco"].includes(prefs.quality) ? prefs.quality : "high";
    prefs.breeze = Math.max(.2,Math.min(2,Number(prefs.breeze)||1));
    prefs.lanternGlow = Math.max(.4,Math.min(1.6,Number(prefs.lanternGlow)||1));
    prefs.soundVolume = Math.max(0,Math.min(1,Number.isFinite(Number(prefs.soundVolume))?Number(prefs.soundVolume):.55));
    prefs.touchSensitivity = Math.max(.5,Math.min(2,Number(prefs.touchSensitivity)||1));
    const save = () => { try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch {} };
    const emit = patch => {
      const home=document.getElementById("homeView");
      const active=document.body?.dataset.gate==="app" && Boolean(home && !home.hidden) && !document.hidden;
      const detail=active?patch:{...patch,paused:true,soundEnabled:false};
      window.dispatchEvent(new CustomEvent("synctube:sakura-settings",{detail}));
    };
    const $id = id => document.getElementById(id);
    const soundBtn=$id("sakuraSoundToggle"), soundRange=$id("sakuraSoundVolume"), soundVal=$id("sakuraSoundVolVal");
    const quality=$id("sakuraQualitySelect"), breeze=$id("sakuraBreezeRange"), breezeVal=$id("sakuraBreezeVal");
    const lantern=$id("sakuraLanternRange"), lanternVal=$id("sakuraLanternVal");
    const sensitivity=$id("sakuraTouchSensitivity"), sensitivityVal=$id("sakuraTouchSensitivityVal");
    const motion=$id("sakuraMotionToggle"), reset=$id("sakuraResetBtn");
    const sync=()=>{
      if(soundBtn){soundBtn.textContent=prefs.soundEnabled?"Sound: On":"Sound: Off";soundBtn.setAttribute("aria-pressed",String(Boolean(prefs.soundEnabled)));}
      if(soundRange)soundRange.value=String(prefs.soundVolume);
      if(soundVal)soundVal.textContent=String(Math.round(prefs.soundVolume*100))+"%";
      if(quality)quality.value=prefs.quality;
      if(breeze)breeze.value=String(prefs.breeze);
      if(breezeVal)breezeVal.textContent=prefs.breeze.toFixed(1)+"×";
      if(lantern)lantern.value=String(prefs.lanternGlow);
      if(lanternVal)lanternVal.textContent=prefs.lanternGlow.toFixed(2)+"×";
      if(sensitivity)sensitivity.value=String(prefs.touchSensitivity);
      if(sensitivityVal)sensitivityVal.textContent=prefs.touchSensitivity.toFixed(1)+"×";
      if(motion)motion.textContent=prefs.paused?"Resume motion":"Pause motion";
    };
    sync(); save();
    soundBtn?.addEventListener("click",()=>{prefs.soundEnabled=!prefs.soundEnabled;save();sync();emit({soundEnabled:prefs.soundEnabled,soundVolume:prefs.soundVolume});});
    soundRange?.addEventListener("input",e=>{prefs.soundVolume=Number(e.target.value);save();sync();emit({soundVolume:prefs.soundVolume});});
    quality?.addEventListener("change",e=>{prefs.quality=e.target.value;save();emit({quality:prefs.quality});});
    breeze?.addEventListener("input",e=>{prefs.breeze=Number(e.target.value);save();sync();emit({breeze:prefs.breeze});});
    lantern?.addEventListener("input",e=>{prefs.lanternGlow=Number(e.target.value);save();sync();emit({lanternGlow:prefs.lanternGlow});});
    sensitivity?.addEventListener("input",e=>{prefs.touchSensitivity=Number(e.target.value);save();sync();emit({touchSensitivity:prefs.touchSensitivity});});
    motion?.addEventListener("click",()=>{prefs.paused=!prefs.paused;save();sync();emit({paused:prefs.paused});});
    reset?.addEventListener("click",()=>emit({reset:true}));
  })();
  document.querySelectorAll("[data-open-view]").forEach((button) => button.addEventListener("click", () => navigateAppView(button.dataset.openView)));
  updateRoomPageAvailability();
}
function navigateAppView(view) {
  const aliases = { explore: "watch", rooms: "watch", more: "profile" };
  const requested = aliases[view] || view;
  const allowed = ["home","watch","chat","members","profile","admin"];
  const next = allowed.includes(requested) && (requested !== "admin" || isOwner) ? requested : "home";
  document.querySelectorAll("[data-app-view-panel]").forEach((panel) => {
    const active = panel.dataset.appViewPanel === next;
    panel.hidden = !active;
    panel.classList.toggle("active", active);
  });
  const bottomNavView = ["home", "watch", "chat", "profile"].includes(next) ? next :
    (["members"].includes(next) ? "watch" : (next === "admin" ? "profile" : "home"));
  document.body.classList.toggle("home-screen-active", next === "home");
  document.body.classList.toggle("rooms-screen-active", next === "watch");
  document.querySelectorAll("[data-app-view]").forEach((button) => {
    const active = button.dataset.appView === (button.classList.contains("owner-nav-item") && next === "admin" ? "admin" : bottomNavView);
    button.classList.toggle("active", active);
    if (button.classList.contains("nav-item")) button.classList.toggle("selected", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
  document.querySelectorAll(".room-context-nav [data-open-view]").forEach((button) => {
    const active = button.dataset.openView === next;
    button.classList.toggle("active", active);
    button.setAttribute("aria-current", active ? "page" : "false");
  });
  if (activeMember()) {
    try { sessionStorage.setItem("synctube-active-view", next); } catch {}
  }
  if (next === "watch" && activeRoomCode) {
    if (!ytPlayer) loadYouTubeApi();
    else resizeYouTubePlayer();
  }
  window.scrollTo({ top: 0, behavior: "auto" });
}
function updateRoomPageAvailability() {
  const joined = Boolean(activeRoomCode);
  const roomsGate = $("#watchRoomsGate");
  const watchSession = $("#watchSession");
  if (roomsGate) roomsGate.hidden = joined;
  if (watchSession) watchSession.hidden = !joined;
  const watchHeading = $("#watchView .view-heading h1");
  const watchDescription = $("#watchView .view-heading p");
  if (watchHeading) watchHeading.textContent = joined ? "Watch" : "Rooms";
  if (watchDescription) watchDescription.textContent = joined
    ? "Your shared screen, room chat and queue — together in one place."
    : "Discover a public watch party or return to a room you have joined.";
  const membersContent = document.getElementById("membersPageContent");
  const membersEmpty = document.getElementById("membersPageEmpty");
  if (membersContent) membersContent.classList.toggle("hidden", !joined);
  if (membersEmpty) membersEmpty.classList.toggle("hidden", joined);
  document.querySelectorAll(".room-context-nav").forEach((nav) => { nav.hidden = !joined; });
  updateHomeCurrentRoom();
}
function updateHomeCurrentRoom() {
  const joined = Boolean(activeRoomCode && roomMeta);
  const headerStatus = $("#socialHeaderRoomStatus");
  const headerName = $("#socialHeaderRoomName");
  if (headerStatus) headerStatus.hidden = !joined;
  if (headerName) headerName.textContent = joined ? (roomMeta.name || "In a room") : "";
  const title = $("#homeCurrentRoomTitle"), copy = $("#homeCurrentRoomText");
  if (!title || !copy) return;
  const currentRoom = $("#homeView .home-current-room");
  currentRoom?.classList.toggle("is-active", joined);
  if (joined) {
    title.textContent = roomMeta.name || "Your current room";
    copy.textContent = roomMeta.visibility === "private"
      ? "Private room · You are connected. Continue watching or open the conversation."
      : "Public room · You are connected. Continue watching or open the conversation.";
  } else {
    title.textContent = "No room open yet";
    copy.textContent = "Find a public watch party or create a room. Your active room will appear here.";
  }
  const watch = $("#homeCurrentRoomWatch"), chat = $("#homeCurrentRoomChat");
  if (watch) watch.textContent = joined ? "Open Watch" : "Find a room";
  if (chat) chat.textContent = joined ? "Open live chat" : "Browse rooms";
}
function applyTheme() {
  document.documentElement.dataset.theme = "dark";
  document.documentElement.dataset.themePreference = "dark";
  try { localStorage.setItem("synctube-theme", "dark"); } catch {}
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = "#0b111b";
}
document.querySelectorAll("[data-app-view]").forEach((button) => button.addEventListener("click", () => navigateAppView(button.dataset.appView)));
try {
  setupAppScreens();
  navigateAppView("home");
} catch (error) {
  // Keep the authentication and core controls alive even if an optional screen fails to mount.
  console.error("[SyncTube] Screen setup failed:", error);
  setMessage("#authMessage", "Some screens could not initialise. Reload SyncTube; sign-in is still available.", "error");
}

// Firebase is initialized only after the user adds their own public web-app configuration.
if (configReady) {
  app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  db = getDatabase(app);
  onValue(ref(db, ".info/serverTimeOffset"), (snapshot) => { serverTimeOffset = snapshot.val() || 0; });
} else {
  setMessage("#authMessage", "Setup required: add your Firebase web-app values in firebase-config.js, then reload.", "error");
  $("#authSubmit").disabled = true;
  $("#signUpTab").disabled = true;
  $("#googleSignInBtn").disabled = true;
  showGate("auth");
}

// Cloudflare Turnstile: client widget + same-origin Vercel Siteverify endpoint.
// The public sitekey is intentionally empty until a real preview widget is configured.
// The private secret is never placed in browser code.
const TURNSTILE_SITE_KEY = String(window.SYNCTUBE_TURNSTILE_SITE_KEY || "").trim();
let authTurnstileWidgetId = null;
let authTurnstileToken = "";
let authTurnstileLoadPromise = null;

function resetAuthTurnstile() {
  authTurnstileToken = "";
  if (window.turnstile && authTurnstileWidgetId !== null) {
    try { window.turnstile.reset(authTurnstileWidgetId); } catch {}
  }
  const hint = $("#turnstileAuthHint");
  if (hint) hint.textContent = "Complete the security check to continue.";
}

async function initialiseAuthTurnstile() {
  const wrap = $("#turnstileAuthWrap");
  if (!TURNSTILE_SITE_KEY || !wrap) {
    wrap?.classList.add("hidden");
    return false;
  }
  wrap.classList.remove("hidden");

  if (!window.turnstile) {
    if (!authTurnstileLoadPromise) {
      authTurnstileLoadPromise = new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        script.onload = resolve;
        script.onerror = () => reject(new Error("The security check could not load. Check your connection and try again."));
        document.head.append(script);
      });
    }
    try { await authTurnstileLoadPromise; }
    catch (error) {
      const hint = $("#turnstileAuthHint");
      if (hint) hint.textContent = error.message;
      throw error;
    }
  }

  if (authTurnstileWidgetId === null) {
    authTurnstileWidgetId = window.turnstile.render("#turnstileAuthWidget", {
      sitekey: TURNSTILE_SITE_KEY,
      theme: "dark",
      action: "synctube_auth",
      callback: (token) => {
        authTurnstileToken = token;
        const hint = $("#turnstileAuthHint");
        if (hint) hint.textContent = "Security check complete.";
      },
      "expired-callback": () => {
        authTurnstileToken = "";
        const hint = $("#turnstileAuthHint");
        if (hint) hint.textContent = "Security check expired. Please complete it again.";
      },
      "error-callback": () => {
        authTurnstileToken = "";
        const hint = $("#turnstileAuthHint");
        if (hint) hint.textContent = "The security check had a problem. Please retry.";
      }
    });
  }
  return true;
}

async function verifyAuthTurnstile() {
  // Safe rollout: existing sign-in remains available until the preview sitekey
  // and Vercel-only secret are configured. Once enabled, failures are fail-closed.
  if (!TURNSTILE_SITE_KEY) return true;

  try {
    await initialiseAuthTurnstile();
    if (!authTurnstileToken) {
      setMessage("#authMessage", "Complete the security check before continuing.", "error");
      return false;
    }

    const token = authTurnstileToken;
    authTurnstileToken = "";
    const response = await fetch("/api/turnstile/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "same-origin",
      cache: "no-store",
      body: JSON.stringify({ token })
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok || result.success !== true) {
      const message = response.status === 503
        ? "The security check is not configured yet. Please try again later."
        : "Security verification failed. Please complete the check again.";
      setMessage("#authMessage", message, "error");
      resetAuthTurnstile();
      return false;
    }
    resetAuthTurnstile();
    return true;
  } catch (error) {
    console.warn("[SyncTube] Turnstile verification failed.", error);
    setMessage("#authMessage", "The security check could not be verified. Please retry.", "error");
    resetAuthTurnstile();
    return false;
  }
}

if (TURNSTILE_SITE_KEY) {
  initialiseAuthTurnstile().catch((error) => console.warn("[SyncTube] Turnstile did not initialise.", error));
}

// Authentication / invite-only membership gate.
function updateAuthMode(mode) {
  authMode = mode;
  const signIn = mode === "signin";
  $("#signInTab").classList.toggle("active", signIn);
  $("#signUpTab").classList.toggle("active", !signIn);
  $("#signInTab").setAttribute("aria-selected", String(signIn));
  $("#signUpTab").setAttribute("aria-selected", String(!signIn));
  $("#displayNameField").classList.toggle("hidden", signIn);
  $("#passwordInput").autocomplete = signIn ? "current-password" : "new-password";
  $("#authSubmit").innerHTML = signIn ? 'Sign in <span aria-hidden="true">↗</span>' : 'Create account <span aria-hidden="true">↗</span>';
  $("#authTitle").innerHTML = signIn ? 'Your people.<br><span>Your watch party.</span>' : 'Make it a<br><span>shared moment.</span>';
  setMessage("#authMessage", "");
}
bind("#signInTab", "click", () => updateAuthMode("signin"));
bind("#signUpTab", "click", () => updateAuthMode("signup"));
bind("#authForm", "submit", async (event) => {
  event.preventDefault();
  if (!auth) return setMessage("#authMessage", "Firebase is not configured yet. See README.md.", "error");
  const email = $("#emailInput").value.trim();
  const password = $("#passwordInput").value;
  const button = $("#authSubmit");
  setBusy(button, true);
  try {
    if (!(await verifyAuthTurnstile())) return;
    if (authMode === "signin") {
      await signInWithEmailAndPassword(auth, email, password);
    } else {
      const displayName = normalizeDisplayName($("#displayNameInput").value || email.split("@")[0]);
      if (displayName.length < 2) {
        setMessage("#authMessage", "Use a display name between 2 and 32 characters.", "error");
        return;
      }
      const credential = await createUserWithEmailAndPassword(auth, email, password);
      await updateProfile(credential.user, { displayName });
      await sendEmailVerification(credential.user);
      await signOut(auth);
      setMessage("#authMessage", "Verification email sent. Verify your address, then sign in again to request SyncTube approval.", "success");
    }
  } catch (error) {
    const friendly = ({
      "auth/invalid-credential": "Email or password is incorrect.",
      "auth/email-already-in-use": "An account already exists for this email.",
      "auth/weak-password": "Choose a password with at least 6 characters.",
      "auth/invalid-email": "Enter a valid email address.",
      "auth/network-request-failed": "Network error. Check your internet connection."
    })[error.code] || error.message || "Authentication failed.";
    setMessage("#authMessage", friendly, "error");
  } finally { setBusy(button, false); }
});

// Google sign-in follows the proven live-site flow: Firebase popup on all browsers.
// Keep the newer defensive event binding and visible error reporting.
const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
bind("#googleSignInBtn", "click", async () => {
  if (!auth) return setMessage("#authMessage", "Firebase is not configured yet. See README.md.", "error");
  const button = $("#googleSignInBtn");
  setBusy(button, true, "Connecting to Google…");
  try {
    if (!(await verifyAuthTurnstile())) return;
    await signInWithPopup(auth, googleProvider);
  } catch (error) {
    const friendly = ({
      "auth/popup-closed-by-user": "Google sign-in was closed before it finished.",
      "auth/popup-blocked": "Your browser blocked the Google sign-in window. Allow pop-ups and try again.",
      "auth/unauthorized-domain": "This website domain is not authorised in Firebase Authentication settings.",
      "auth/account-exists-with-different-credential": "An account already exists with this email. Sign in using its original method.",
      "auth/network-request-failed": "Network error. Check your internet connection.",
      "auth/operation-not-allowed": "Google sign-in is disabled in Firebase Authentication → Sign-in method."
    })[error.code] || error.message || "Google sign-in failed.";
    setMessage("#authMessage", friendly, "error");
  } finally {
    setBusy(button, false);
  }
});
bind("#pendingProfileForm", "submit", async (event) => {
  event.preventDefault();
  if (!auth || !currentUser) return;
  const displayName = $("#pendingDisplayNameInput").value.trim().replace(/\s+/g, " ").slice(0, 32);
  if (displayName.length < 2) {
    setMessage("#pendingMessage", "Choose a display name with at least 2 characters.", "error");
    return;
  }
  const button = $("#savePendingProfileBtn");
  setBusy(button, true, "Saving name…");
  try {
    await updateProfile(currentUser, { displayName });
    memberProfile = { ...(memberProfile || {}), displayName };
    $("#sidebarName").textContent = displayName;
    setMessage("#pendingMessage", "Display name saved. You can now request approval.");
  } catch (error) {
    setMessage("#pendingMessage", `Could not save your display name: ${error.message}`, "error");
  } finally { setBusy(button, false); }
});
bind("#pendingSignOut", "click", () => auth && signOut(auth));
async function handleSignOut() {
  if (!auth) return;
  try {
    if (activeRoomCode) await leaveRoom(false);
  } catch (error) {
    console.warn("Room cleanup failed during sign-out; disconnect cleanup will handle presence.", error);
  }
  await signOut(auth);
}
bind("#topSignOutBtn", "click", handleSignOut);
let ownApprovalUnsub = null;
function watchOwnApprovalRequest() {
  if (!currentUser) return;
  if (ownApprovalUnsub) ownApprovalUnsub();
  ownApprovalUnsub = onValue(ref(db, `approvalRequests/${currentUser.uid}`), (snap) => {
    const request = snap.val();
    const status = $("#approvalStatus");
    const button = $("#requestApprovalBtn");
    if (!status || !button) return;
    if (request?.status === "pending") { status.textContent = "Request sent · Waiting for the owner to review it."; button.disabled = true; button.textContent = "Request submitted"; }
    else if (request?.status === "rejected") { status.textContent = "Your previous request was declined. You can submit a new request."; button.disabled = false; button.textContent = "Request approval again"; }
    else { status.textContent = "Approval has not been requested yet."; button.disabled = false; button.textContent = "Request account approval"; }
  }, (error) => setMessage("#pendingMessage", `Could not load request status: ${error.message}`, "error"));
}
bind("#requestApprovalBtn", "click", async () => {
  if (!currentUser || !memberProfile?.displayName) return setMessage("#pendingMessage", "Save your display name first.", "error");
  if (currentUser.email && currentUser.emailVerified !== true) {
    return setMessage("#pendingMessage", "Verify your email address first. Open the verification link, then sign in again.", "error");
  }
  const button = $("#requestApprovalBtn"); setBusy(button, true, "Sending request…");
  try {
    const requestRef = ref(db, `approvalRequests/${currentUser.uid}`);
    const existing = await get(requestRef);
    if (existing.val()?.status === "pending") return toast("Your request is already waiting for review.");
    await set(requestRef, { uid: currentUser.uid, displayName: boundedText(memberProfile.displayName, 32, "Member"), email: boundedText(currentUser.email, 254, ""), status: "pending", createdAt: serverTimestamp() });
    toast("Approval request sent to the owner.");
  } catch (error) { setMessage("#pendingMessage", `Could not send request: ${error.message}`, "error"); }
  finally { setBusy(button, false); }
});

if (auth) onAuthStateChanged(auth, async (user) => {
  currentUser = user;
  if (!user) {
    cleanupRoomListeners();
    clearOwnerOfflineTimer();
    if (publicRoomsUnsub) { publicRoomsUnsub(); publicRoomsUnsub = null; }
    if (privateRoomsUnsub) { privateRoomsUnsub(); privateRoomsUnsub = null; }
    if (memberDirectoryUnsub) { memberDirectoryUnsub(); memberDirectoryUnsub = null; }
    if (dmUnsub) { dmUnsub(); dmUnsub = null; }
    activeDmUid = null;
    if ($("#dmInput")) { $("#dmInput").value = ""; $("#dmInput").disabled = true; }
    if ($("#dmForm button[type=submit]")) $("#dmForm button[type=submit]").disabled = true;
    if ($("#dmThreadName")) $("#dmThreadName").textContent = "Choose a conversation";
    if ($("#dmThreadHint")) $("#dmThreadHint").textContent = "Your private messages stay between you and the selected member.";
    if ($("#dmMessages")) $("#dmMessages").textContent = "Select an approved member to start a private conversation.";
    latestPublicRooms = {}; latestPrivateRooms = {}; latestMemberDirectory = {}; latestOwnerPresence = {}; latestPrivateRoomAccess = {};
    ownerPendingApprovalIds = new Set(); ownerApprovalInitialised = false;
    updateOwnerApprovalBadge(0);
    activeOwnerPresenceRef = null; activeOwnerPresenceRoomCode = null;
    if (ownerMembersUnsub) { ownerMembersUnsub(); ownerMembersUnsub = null; }
    if (ownApprovalUnsub) { ownApprovalUnsub(); ownApprovalUnsub = null; }
    if (ownMembershipUnsub) { ownMembershipUnsub(); ownMembershipUnsub = null; }
    if (ownerRequestsUnsub) { ownerRequestsUnsub(); ownerRequestsUnsub = null; }
    activeRoomCode = null; roomMeta = null; sharedPlayback = null; memberProfile = null;
    setAmbientMusicRoomState(false);
    activePresenceRef = null; activePresenceRoomCode = null; isOwner = false; latestParticipants = {}; latestPresence = {};
    showGate("auth");
    return;
  }
  showGate("loading");
  
  try {
    const snapshot = await withTimeout(
      get(ref(db, `members/${user.uid}`)),
      15000,
      "Session check timed out."
    );
    memberProfile = snapshot.exists() ? snapshot.val() : null;
    if (!memberProfile || memberProfile.active !== true) {
      $("#pendingDisplayNameInput").value = user.displayName || "";
      setMessage("#pendingMessage", user.email && user.emailVerified !== true
        ? "Your email address is not verified yet. Verify it, then sign in again before requesting approval."
        : (user.displayName
          ? `Signed in as ${user.displayName}. Save your display name, then request approval.`
          : "Choose a display name, save it, then request approval."));
      watchOwnApprovalRequest();
      if (ownMembershipUnsub) ownMembershipUnsub();
      ownMembershipUnsub = onValue(ref(db, `members/${user.uid}`), async (memberSnap) => {
        const approvedProfile = memberSnap.val();
        if (!approvedProfile || approvedProfile.active !== true || currentUser?.uid !== user.uid) return;
        if (ownMembershipUnsub) { ownMembershipUnsub(); ownMembershipUnsub = null; }
        if (ownApprovalUnsub) { ownApprovalUnsub(); ownApprovalUnsub = null; }
        memberProfile = approvedProfile;
        memberProfile.displayName = memberProfile.displayName || user.displayName || user.email?.split("@")[0] || "Member";
        isOwner = memberProfile.role === "owner";
        await openApp();
        toast("Your account is approved. Welcome to SyncTube.");
      }, (error) => setMessage("#pendingMessage", `Could not monitor approval: ${error.message}`, "error"));
      showGate("pending");
      return;
    }
    isOwner = memberProfile.role === "owner";
    memberProfile.displayName = memberProfile.displayName || user.displayName || user.email?.split("@")[0] || "Member";
    await openApp();
  } catch (error) {
    console.warn("[SyncTube] Session check failed.", error);
    showGate("error");
  }
});

async function openApp() {
  showGate("app");
  const name = userName();
  $("#sidebarName").textContent = name;
  if ($("#profileDisplayName")) $("#profileDisplayName").textContent = name;
  if ($("#profileEmail")) $("#profileEmail").textContent = currentUser?.email || "Signed-in account";
  if ($("#profileAvatar")) $("#profileAvatar").textContent = initials(name);
  updateHomePet();
  const profileRole = $("#profileRoleLabel");
  if (profileRole) profileRole.textContent = isOwner ? "ROOM OWNER" : "APPROVED MEMBER";
  $("#profileOwnerConsoleBtn")?.toggleAttribute("hidden", !isOwner);
  $("#sidebarRole").textContent = isOwner ? "ROOM OWNER" : "MEMBER";
  $("#sidebarAvatar").textContent = initials(name);
  $("#topAvatar").textContent = initials(name);
  const avatarUrl = safeAvatarUrl(currentUser?.photoURL || "");
  ["profileAvatar","sidebarAvatar","topAvatar","homeStoryAvatar","bottomProfileAvatar"].forEach((id) => {
    const node = document.getElementById(id);
    if (!node) return;
    node.textContent = initials(name);
    node.style.backgroundImage = avatarUrl ? `url(${JSON.stringify(avatarUrl)})` : "";
    node.classList.toggle("has-photo", Boolean(avatarUrl));
  });
  $("#ownerPanel").classList.toggle("hidden", !isOwner);
  if (isOwner) listenOwnerMembers();
  listenRoomDirectoryAndMembers();
  updateHostControls();
  setRoomControlsBusy(true);
  try { await restoreSavedRoom(); }
  finally { setRoomControlsBusy(false); }
  processIncomingShare();
  // Every fresh authenticated launch starts on Home, not a previously open panel.
  navigateAppView("home");
}


function updateHomePet(){
 const bar=$("#homePetEnergyBar"),value=$("#homePetEnergyValue"),mood=$("#homePetMood");if(!bar||!value||!mood||!currentUser)return;
 const today=(()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;})();
 const key=`synctube-home-pup:${currentUser.uid}`;let pet={energy:75,lastLogin:""};
 try{const saved=JSON.parse(localStorage.getItem(key)||"null");if(saved&&typeof saved==="object")pet={...pet,...saved};}catch{}
 if(pet.lastLogin!==today){if(pet.lastLogin){const [y,m,d]=String(pet.lastLogin).split("-").map(Number),prev=new Date(y,(m||1)-1,d||1),now=new Date();const days=Math.max(1,Math.round((new Date(now.getFullYear(),now.getMonth(),now.getDate())-prev)/86400000));pet.energy=Math.max(0,Math.min(100,(Number(pet.energy)||0)-Math.max(0,days-1)*12+15));}pet.lastLogin=today;try{localStorage.setItem(key,JSON.stringify(pet));}catch{}}
 const energy=Math.max(0,Math.min(100,Math.round(Number(pet.energy)||0)));bar.style.width=`${energy}%`;value.textContent=`${energy}%`;mood.textContent=energy>=75?"Full of energy. Let's play!":energy>=35?"A little sleepy. Come back tomorrow.":"Your pup misses you. Daily visits help.";
}

function listenRoomDirectory() {
  if (!currentUser) return;
  if (publicRoomsUnsub) publicRoomsUnsub();
  if (privateRoomsUnsub) privateRoomsUnsub();
  publicRoomsUnsub = onValue(ref(db, "publicRooms"), (snapshot) => {
    latestPublicRooms = snapshot.val() || {};
    renderRoomDirectory();
  }, (error) => {
    console.warn("Public room directory unavailable", error);
    const list = $("#publicRoomList");
    if (list) list.textContent = "Public rooms could not be loaded. Check your connection and room rules.";
  });
  privateRoomsUnsub = onValue(ref(db, `memberRooms/${currentUser.uid}`), (snapshot) => {
    latestPrivateRooms = snapshot.val() || {};
    if (ownedRoomIndexMigratedFor !== currentUser.uid) {
      ownedRoomIndexMigratedFor = currentUser.uid;
      const legacyOwned=Object.entries(latestPrivateRooms)
        .filter(([,room])=>room&&room.ownerUid===currentUser.uid&&room.status!=="closed"&&!room.ownedSlot)
        .sort((a,b)=>(Number(a[1].createdAt)||0)-(Number(b[1].createdAt)||0));
      if(legacyOwned.length){
        (async()=>{
          const ownedRef=ref(db,`ownedRooms/${currentUser.uid}`);
          const snapshot=await get(ownedRef),existing=snapshot.val()||{};
          const patches={};
          for(const [roomId,room] of legacyOwned){
            let chosen=Object.entries(existing).find(([,value])=>value===roomId)?.[0]||"";
            if(!chosen){
              chosen=["slot1","slot2","slot3"].find(slot=>!existing[slot]);
              if(!chosen&&hasStaffPrivileges())chosen=`extra_${roomId}`;
              if(!chosen)continue;
              const reservation=await runTransaction(ref(db,`ownedRooms/${currentUser.uid}/${chosen}`),current=>{
                if(current===null||current===roomId)return roomId;
                return;
              });
              if(!reservation.committed||reservation.snapshot.val()!==roomId)continue;
              existing[chosen]=roomId;
            }
            patches[`rooms/${roomId}/meta/ownedSlot`]=chosen;
            patches[`memberRooms/${currentUser.uid}/${roomId}/ownedSlot`]=chosen;
            if(room.visibility==="public")patches[`publicRooms/${roomId}/ownedSlot`]=chosen;
          }
          if(Object.keys(patches).length)await update(ref(db),patches);
        })().catch(error=>console.warn("Could not migrate existing room ownership slots.",error));
      }
    }
    renderRoomDirectory();
  }, (error) => {
    console.warn("Your rooms could not be loaded", error);
    const list = $("#privateRoomList");
    if (list) list.textContent = "Your rooms and invitations could not be loaded.";
  });
}
function listenMemberDirectory() {
  if (!currentUser) return;
  if (memberDirectoryUnsub) memberDirectoryUnsub();
  memberDirectoryUnsub = onValue(ref(db, "memberDirectory"), (snapshot) => {
    latestMemberDirectory = snapshot.val() || {};
    renderPrivateInvitePickers();
    renderPrivateRoomAccess(latestPrivateRoomAccess);
    renderDmContacts();
  }, (error) => {
    console.warn("Approved member directory unavailable", error);
    const picker = $("#privateInvitePicker");
    if (picker) picker.textContent = "Approved accounts could not be loaded.";
  });
}
async function ensureMemberDirectoryEntry() {
  if (!currentUser || !activeMember()) return;
  const displayName = boundedText(userName(), 32, "Member");
  const profileRef = ref(db, `memberDirectory/${currentUser.uid}`);
  try {
    const snapshot = await get(profileRef);
    const existing=snapshot.val()||{};
    if(existing.displayName!==displayName||!Number(existing.nameChangedAt))await set(profileRef,{displayName,updatedAt:serverTimestamp(),nameChangedAt:Number(existing.nameChangedAt)||serverTimestamp()});
  } catch (error) {
    console.warn("Could not refresh approved member profile", error);
  }
}
function renderPrivateInvitePickers() {
  const directory = Object.entries(latestMemberDirectory || {})
    .filter(([uid, member]) => uid !== currentUser?.uid && member && typeof member.displayName === "string")
    .sort((a, b) => a[1].displayName.localeCompare(b[1].displayName));
  const picker = $("#privateInvitePicker");
  if (picker) {
    picker.replaceChildren();
    if (!directory.length) {
      const empty = document.createElement("p");
      empty.className = "directory-empty";
      empty.textContent = "No other approved accounts are available yet.";
      picker.append(empty);
    } else {
      directory.slice(0, 100).forEach(([uid, member]) => {
        const label = document.createElement("label");
        label.className = "invite-person";
        const input = document.createElement("input");
        input.type = "checkbox";
        input.value = uid;
        const name = document.createElement("span");
        name.textContent = member.displayName;
        label.append(input, name);
        picker.append(label);
      });
    }
  }
  const select = $("#roomAccessMemberSelect");
  if (select) {
    const previous = select.value;
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = "Choose an approved account";
    select.append(placeholder);
    directory.forEach(([uid, member]) => {
      const option = document.createElement("option");
      option.value = uid;
      option.textContent = member.displayName;
      select.append(option);
    });
    if (directory.some(([uid]) => uid === previous)) select.value = previous;
  }
}
function listenRoomDirectoryAndMembers() {
  listenRoomDirectory();
  listenMemberDirectory();
  void ensureMemberDirectoryEntry();
}
const roomCardUnsubs = new Map();
function stopRoomCardListeners(roomId) {
  const listeners = roomCardUnsubs.get(roomId);
  if (listeners) listeners.forEach((unsub) => unsub());
  roomCardUnsubs.delete(roomId);
}
function makeRoomDirectoryCard(room, visibility) {
  const card = document.createElement("article");
  card.className = "room-directory-card";
  card.dataset.roomId = room.roomId;
  const title = document.createElement("h3");
  title.className = "room-card-title";
  title.textContent = boundedText(room.name, 40, "Watch room");
  const kind = ["live","chatting","scheduled"].includes(room.roomType) ? room.roomType : "live";
  const startsAt = Number(room.scheduledAt) || 0;
  const waiting = kind === "scheduled" && room.status === "scheduled" && startsAt > Date.now() + serverTimeOffset;
  const poster = document.createElement("div");
  poster.className = "room-card-poster";
  const posterImage = document.createElement("img");
  posterImage.alt = "";
  posterImage.loading = "lazy";
  posterImage.hidden = true;
  const fallback = document.createElement("div");
  fallback.className = "room-card-poster-fallback";
  fallback.innerHTML = '<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M17 10.5 37 24 17 37.5v-27Z"/></svg><span>Waiting for the host to choose a video</span>';
  poster.append(posterImage, fallback);
  const footer = document.createElement("div");
  footer.className = "room-card-footer";
  const host = document.createElement("div");
  host.className = "room-card-host";
  const avatar = document.createElement("span");
  avatar.className = "room-card-avatar";
  const hostCopy = document.createElement("span");
  hostCopy.className = "room-card-host-copy";
  const hostName = document.createElement("strong");
  const profile = latestMemberDirectory?.[room.ownerUid] || {};
  hostName.textContent = boundedText(profile.displayName || room.ownerName, 32, "SyncTube member");
  const hostLabel = document.createElement("small");
  hostLabel.textContent = "HOST";
  hostCopy.append(hostName, hostLabel);
  host.append(avatar, hostCopy);
  const avatarUrl = safeAvatarUrl(profile.photoURL || profile.avatarUrl || profile.photoUrl || "");
  avatar.textContent = initials(profile.displayName || room.ownerName);
  if (avatarUrl) { avatar.style.backgroundImage = `url("${avatarUrl}")`; avatar.classList.add("has-photo"); }
  const online = document.createElement("span");
  online.className = "room-card-online";
  online.innerHTML = '<i aria-hidden="true"></i><span>Checking…</span>';
  footer.append(host, online);
  const actions = document.createElement("div");
  actions.className = "room-card-actions";
  const tag = document.createElement("span");
  tag.className = "room-privacy-tag";
  tag.textContent = waiting ? "SCHEDULED" : visibility === "private" ? "PRIVATE" : kind.toUpperCase();
  const join = document.createElement("button");
  join.type = "button";
  join.className = "btn btn-primary btn-small";
  const alreadyInside = activeRoomCode === room.roomId;
  join.textContent = alreadyInside ? "You're here" : waiting && room.ownerUid !== currentUser?.uid ? "Not open yet" : "Join room";
  join.disabled = alreadyInside || (waiting && room.ownerUid !== currentUser?.uid);
  join.addEventListener("click", async () => {
    join.disabled = true;
    const oldLabel = join.textContent;
    join.textContent = "Joining…";
    try { await joinRoom(room.roomId); }
    catch (error) {
      if (/closed|no longer available|not found/i.test(error.message || "")) {
        try { await remove(ref(db, `memberRooms/${currentUser.uid}/${room.roomId}`)); } catch {}
      }
      toast(error.message || "Could not open this room.");
      join.disabled = false;
      join.textContent = oldLabel;
    }
  });
  actions.append(tag, join);
  card.append(title, poster, footer, actions);
  const playbackUnsub = onValue(ref(db, `rooms/${room.roomId}/playback`), (snapshot) => {
    const playback = snapshot.val() || {};
    const videoId = safeVideoId(playback.videoId);
    if (playback.provider === "youtube" && videoId) {
      posterImage.src = `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
      posterImage.hidden = false;
      fallback.hidden = true;
    } else {
      posterImage.hidden = true;
      fallback.hidden = false;
      fallback.querySelector("span").textContent = playback.provider === "instagram" ? "Instagram video shared" : "Waiting for the host to choose a video";
    }
  }, () => { fallback.hidden = false; });
  const presenceUnsub = onValue(ref(db, `rooms/${room.roomId}/presence`), (snapshot) => {
    const sessions = snapshot.val() || {};
    const count = Object.values(sessions).reduce((total, userSessions) => total + Object.values(userSessions || {}).filter((session) => session?.online === true).length, 0);
    online.querySelector("span").textContent = `${count} online`;
  }, () => { online.querySelector("span").textContent = "Online count unavailable"; });
  roomCardUnsubs.set(`${visibility}:${room.roomId}`, [playbackUnsub, presenceUnsub]);
  return card;
}
function renderRoomDirectory() {
  for (const roomId of [...roomCardUnsubs.keys()]) stopRoomCardListeners(roomId);
  const publicList = $("#publicRoomList"), privateList = $("#privateRoomList");
  const publicRooms = Object.values(latestPublicRooms || {}).filter((room) => room && room.visibility === "public" && room.roomId).sort((a,b) => Number(b.createdAt||0)-Number(a.createdAt||0));
  const privateRooms = Object.values(latestPrivateRooms || {}).filter((room) => room && (room.visibility === "private" || room.visibility === "public") && room.roomId).sort((a,b) => Number(b.createdAt||0)-Number(a.createdAt||0));
  const fill = (list, rooms, visibility, emptyText) => {
    if (!list) return;
    list.replaceChildren();
    if (!rooms.length) {
      const empty = document.createElement("div");
      empty.className = "directory-empty";
      empty.textContent = emptyText;
      list.append(empty);
    } else rooms.forEach((room) => list.append(makeRoomDirectoryCard(room, visibility)));
  };
  fill(publicList, publicRooms, "public", "No public rooms are live right now. Start a watch party and invite your friends.");
  fill(privateList, privateRooms, "private", "Your private rooms and invitations will appear here.");
}
function renderPrivateRoomAccess(access) {
  latestPrivateRoomAccess = access || {};
  const list = $("#roomAccessList");
  if (!list) return;
  list.replaceChildren();
  const uids = Object.keys(latestPrivateRoomAccess);
  if (!uids.length) {
    const empty = document.createElement("span");
    empty.className = "room-access-person";
    empty.textContent = "No invited accounts yet";
    list.append(empty);
    return;
  }
  uids.slice(0, 30).forEach((uid) => {
    const item = document.createElement("span");
    item.className = "room-access-person";
    item.textContent = uid === currentUser?.uid ? "You (owner)" : (latestMemberDirectory?.[uid]?.displayName || "Approved member");
    list.append(item);
  });
}
async function deleteScheduledRoom(roomCode,roomInfo){
 if(!currentUser||!roomInfo||roomInfo.roomType!=="scheduled"||(!hasStaffPrivileges()&&roomInfo.ownerUid!==currentUser.uid))throw new Error("Only the host or SyncTube staff can delete this scheduled room.");
 await update(ref(db,`rooms/${roomCode}/meta`),{status:"closed",closedAt:serverTimestamp()});
 if(roomInfo.visibility==="public"){try{await remove(ref(db,`publicRooms/${roomCode}`));}catch(error){console.warn("Public index cleanup failed.",error);}}
 try{await remove(ref(db,`memberRooms/${roomInfo.ownerUid}/${roomCode}`));}catch(error){console.warn("Owner index cleanup failed.",error);}
 if(roomInfo.ownedSlot){try{await remove(ref(db,`ownedRooms/${roomInfo.ownerUid}/${roomInfo.ownedSlot}`));}catch(error){console.warn("Owned-room slot cleanup failed.",error);}}
 toast("Scheduled room deleted.");
}

async function addPrivateRoomMember(uidValue) {
  if (!canHostEditRoom() || roomMeta?.visibility !== "private") throw new Error("Only the owner can manage a private room.");
  const uid = String(uidValue || "").trim();
  if (!/^[A-Za-z0-9_-]{10,128}$/.test(uid)) throw new Error("Choose an approved SyncTube account.");
  if (uid === currentUser.uid) throw new Error("You already own this room.");
  if (!latestMemberDirectory?.[uid]) throw new Error("That account is not in the approved member directory.");
  const entry = roomDirectoryEntry(activeRoomCode, roomMeta);
  await set(ref(db, `rooms/${activeRoomCode}/access/${uid}`), true);
  try { await set(ref(db, `memberRooms/${uid}/${activeRoomCode}`), entry); }
  catch (error) {
    try { await remove(ref(db, `rooms/${activeRoomCode}/access/${uid}`)); } catch {}
    throw error;
  }
}
function roomDirectoryEntry(roomId, meta) {
  return {
    roomId, name: boundedText(meta?.name, 40, "Watch room"),
    ownerUid: meta?.ownerUid || "", ownerName: boundedText(meta?.ownerName, 32, "SyncTube member"),
    createdAt: Number(meta?.createdAt) || Date.now(),
    visibility: meta?.visibility === "public" ? "public" : "private",
    roomType:["live","chatting","scheduled"].includes(meta?.roomType)?meta.roomType:"live",status:meta?.status||"active",
    ...(meta?.ownedSlot?{ownedSlot:String(meta.ownedSlot)}:{}),
    ...(Number(meta?.scheduledAt)>0?{scheduledAt:Number(meta.scheduledAt)}:{})
  };
}
function clearOwnerOfflineTimer(hideDialog = true) {
  if (ownerOfflineTimer) { clearTimeout(ownerOfflineTimer); ownerOfflineTimer = null; }
  if (ownerOfflineCountdownInterval) { clearInterval(ownerOfflineCountdownInterval); ownerOfflineCountdownInterval = null; }
  ownerOfflineRoomCode = null;
  ownerOfflineStartAt = 0;
  if (hideDialog) $("#ownerLeftModal")?.classList.add("hidden");
}
function getOwnerOfflineCoordinator() {
  const candidates = [];
  Object.keys(latestParticipants || {}).sort().forEach((uid) => {
    if (uid === roomMeta?.ownerUid || latestParticipants[uid] !== true) return;
    const presence = latestPresence?.[uid];
    if (!presence || typeof presence !== "object") return;
    if (typeof presence.online === "boolean") {
      if (presence.online) candidates.push({ uid, sessionId: "" });
      return;
    }
    Object.entries(presence).forEach(([sessionId, session]) => {
      if (session?.online === true) candidates.push({ uid, sessionId });
    });
  });
  candidates.sort((a, b) => a.uid.localeCompare(b.uid) || a.sessionId.localeCompare(b.sessionId));
  return candidates[0] || null;
}
function isOwnerOfflineCoordinator(roomCode) {
  if (!currentUser || activeRoomCode !== roomCode || !activePresenceSessionKey) return false;
  const candidate = getOwnerOfflineCoordinator();
  return Boolean(candidate && candidate.uid === currentUser.uid && candidate.sessionId === activePresenceSessionKey);
}
function currentMediaShareLink() {
  const playback = sharedPlayback || {};
  if (playback.provider === "instagram" && playback.instagramUrl) return { url: playback.instagramUrl, label: "Open the last shared Instagram post" };
  const queue = splitSafeQueue(playback.queueIds);
  const queuedVideo = queue[Math.max(0, Math.min(queue.length - 1, Number(playback.playlistIndex) || 0))] || "";
  const videoId = safeVideoId(playback.videoId || "") || safeVideoId(queuedVideo);
  if (videoId) return { url: `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`, label: "Open the last shared YouTube video" };
  if (playback.playlistId) return { url: `https://www.youtube.com/playlist?list=${encodeURIComponent(playback.playlistId)}`, label: "Open the last shared YouTube playlist" };
  return null;
}
function startOwnerOfflineCountdown(roomCode) {
  if (!activeRoomCode || activeRoomCode !== roomCode || roomIsHost() || !roomMeta?.ownerOfflineAt) return;
  ownerOfflineRoomCode = roomCode;
  const startAt = Number(roomMeta.ownerOfflineAt);
  const delay = Math.max(0, 10000 - ((Date.now() + serverTimeOffset) - startAt));
  const seconds = $("#ownerLeftSeconds"), status = $("#ownerLeftStatus");
  const link = $("#ownerLeftMediaLink"), noMedia = $("#ownerLeftNoMedia");
  const media = currentMediaShareLink();
  if (media) {
    link.href = media.url; link.textContent = `${media.label} ↗`;
    link.classList.remove("hidden"); noMedia.classList.add("hidden");
  } else {
    link.classList.add("hidden"); noMedia.classList.remove("hidden");
  }
  seconds.textContent = String(Math.ceil(delay / 1000));
  if (!ownerOfflineCountdownInterval) {
    ownerOfflineCountdownInterval = window.setInterval(() => {
      const startedAt = Number(roomMeta?.ownerOfflineAt);
      const secondsNode = $("#ownerLeftSeconds");
      if (!ownerOfflineRoomCode || ownerOfflineRoomCode !== activeRoomCode || !startedAt || !secondsNode) return;
      const remaining = Math.max(0, 10000 - ((Date.now() + serverTimeOffset) - startedAt));
      secondsNode.textContent = String(Math.ceil(remaining / 1000));
    }, 1000);
  }
  status.textContent = "The owner is offline. This room will close automatically after the 10-second reconnect window.";
  $("#ownerLeftModal").classList.remove("hidden");

  // One elected live session schedules the close; all other participants only observe room state.
  if (!isOwnerOfflineCoordinator(roomCode) || ownerOfflineTimer) return;
  ownerOfflineTimer = window.setTimeout(async () => {
    ownerOfflineTimer = null;
    if (!activeRoomCode || activeRoomCode !== roomCode || roomIsHost()
      || Object.values(latestOwnerPresence || {}).some((session) => session?.online === true)
      || !isOwnerOfflineCoordinator(roomCode)) return;
    status.textContent = "Closing this room…";
    try {
      const result = await runTransaction(ref(db, `rooms/${roomCode}/meta`), (current) => {
        const now = Date.now() + serverTimeOffset;
        if (!current || current.status !== "active" || !Number(current.ownerOfflineAt)
          || now - Number(current.ownerOfflineAt) < 10000
          || Object.values(latestOwnerPresence || {}).some((session) => session?.online === true)) return;
        return { ...current, status: "closed", closedAt: now };
      });
      if (result.committed) {
        const cleanup = {};
        if (roomMeta?.visibility === "public") cleanup[`publicRooms/${roomCode}`] = null;
        cleanup[`memberRooms/${currentUser.uid}/${roomCode}`] = null;
        await update(ref(db), cleanup);
        status.textContent = "The owner did not return. This room has closed.";
      } else {
        status.textContent = "The room is no longer active.";
      }
    } catch (error) {
      console.warn("Could not close owner-offline room", error);
      status.textContent = "The room could not be closed automatically. Leave the room and report this issue.";
    }
  }, delay);
}
function syncOwnerOfflineState(roomCode) {
  if (!activeRoomCode || activeRoomCode !== roomCode || !roomMeta || roomMeta.status !== "active" || roomMeta.roomType === "scheduled") return;
  const ownerOnline = Object.values(latestOwnerPresence || {}).some((session) => session?.online === true);
  if (roomIsHost() || ownerOnline) {
    clearOwnerOfflineTimer();
    return;
  }
  if (Number(roomMeta.ownerOfflineAt) > 0) {
    startOwnerOfflineCountdown(roomCode);
    return;
  }
  // One deterministic session writes the offline marker; others avoid competing transactions.
  if (!isOwnerOfflineCoordinator(roomCode) || ownerOfflineStartAt) return;
  ownerOfflineStartAt = Date.now() + serverTimeOffset;
  runTransaction(ref(db, `rooms/${roomCode}/meta`), (current) => {
    if (!current || current.status !== "active" || current.ownerOfflineAt) return;
    if (Object.values(latestOwnerPresence || {}).some((session) => session?.online === true)) return;
    return { ...current, ownerOfflineAt: Date.now() + serverTimeOffset };
  }).then((result) => {
    if (!activeRoomCode || activeRoomCode !== roomCode) return;
    ownerOfflineStartAt = 0;
    if (result.committed) {
      roomMeta = result.snapshot.val();
      startOwnerOfflineCountdown(roomCode);
    }
  }).catch((error) => {
    if (activeRoomCode === roomCode) ownerOfflineStartAt = 0;
    console.warn("Could not record owner-offline time", error);
  });
}

// Import a YouTube playlist directly. No YouTube Data API key or search quota is used.
function showQueueMessage(title, message) {
  const list = $("#playlistItems");
  list.replaceChildren();
  const empty = document.createElement("div"); empty.className = "queue-empty";
  const mark = document.createElement("span"); mark.className = "queue-empty-mark"; mark.textContent = "♫";
  const heading = document.createElement("strong"); heading.textContent = title;
  const copy = document.createElement("p"); copy.textContent = message;
  empty.append(mark, heading, copy); list.append(empty);
  $("#queueCount").textContent = "0 items";
}
function splitSafeQueue(value) {
  if (Array.isArray(value)) return value.map(safeVideoId).filter(Boolean).slice(0, 100);
  if (typeof value !== "string" || !value) return [];
  return value.split(",").map(safeVideoId).filter(Boolean).slice(0, 100);
}
function hasPlaylistPlayback(playback) {
  return Boolean(playback?.provider === "instagram" && parseInstagramLink(playback.instagramUrl) || safePlaylistId(playback?.playlistId || "") || splitSafeQueue(playback?.queueIds).length || safeVideoId(playback?.videoId || ""));
}
function hasActivePlaylist() { return Boolean(currentPlaylistId || currentQueueIds.length); }
function canHostEditRoom() { return Boolean(activeRoomCode && roomIsHost()); }
function updateHostControls() {
  const canEdit = canHostEditRoom();
  $("#playlistInput").disabled = !canEdit;
  $("#playlistForm button[type=submit]").disabled = !canEdit;
  $("#bulkVideoInput").disabled = !canEdit;
  $("#bulkQueueForm button[type=submit]").disabled = !canEdit;
  $("#bulkQueueBuilder").classList.toggle("host-disabled", !canEdit);
  $("#hostPlaybackControls").classList.toggle("hidden", !canEdit || Boolean(currentInstagramUrl));
  updateMemberStartOverlay();
  if (!canEdit) $("#bulkQueueBuilder").open = false;
  $("#hostNotice").classList.toggle("hidden", !activeRoomCode || roomIsHost());
  $("#hostNotice").textContent = "You are watching the room's shared playlist. Only the host can load videos, change the queue, or control playback.";
  $("#playlistInput").placeholder = canEdit ? "Add a YouTube or Instagram link to the room…" : "Only the room host can load videos";
}
function requestSharedPlayback(resource) {
  if (!activeRoomCode) {
    persistPendingIncomingShare(resource);
    toast("Create or join a room before loading a playlist.");
    navigateAppView("explore");
    return;
  }
  if (!roomIsHost()) return toast("Only the room host can change the shared playlist.");
  if (resource.kind === "playlist") setSharedPlaylist(resource);
  else if (resource.kind === "queue") setSharedQueue(resource);
  else if (resource.kind === "instagram") setSharedInstagram(resource);
  else setSharedVideo({ videoId: resource.videoId, title: "YouTube video", channel: "Added to the shared room" });
}
bind("#playlistForm", "submit", (event) => {
  event.preventDefault();
  if (!canHostEditRoom()) return toast(activeRoomCode ? "Only the room host can load videos." : "Create or join a room first.");
  const value = $("#playlistInput").value.trim();
  if (!value) return toast("Paste a YouTube video, playlist, or public Instagram link first");
  const resource = parseSharedMediaLink(value);
  if (!resource) return toast("That link isn't supported. Paste a YouTube video/playlist or a public Instagram Reel/post URL.");
  $("#playlistInput").value = "";
  requestSharedPlayback(resource);
  toast(resource.kind === "playlist" ? "Loading the shared playlist" : resource.kind === "instagram" ? "Loading the shared Instagram post" : "Loading shared video");
});
bind("#bulkQueueForm", "submit", (event) => {
  event.preventDefault();
  if (!canHostEditRoom()) return toast(activeRoomCode ? "Only the room host can change the shared queue." : "Create or join a room first.");
  const lines = $("#bulkVideoInput").value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (!lines.length) return toast("Add at least one YouTube video link");
  if (lines.length > 100) return toast("A custom queue can contain up to 100 videos");
  const ids = [];
  for (const line of lines) {
    const item = parseYouTubeLink(line);
    if (!item || item.kind !== "video") return toast("Each line must be a single YouTube video link or video ID");
    if (!ids.includes(item.videoId)) ids.push(item.videoId);
  }
  if (!ids.length) return toast("No valid videos found in that list");
  setSharedQueue({ kind: "queue", videoIds: ids, title: "Room playlist queue" });
  $("#bulkVideoInput").value = "";
  $("#bulkQueueBuilder").open = false;
  toast(`Shared ${ids.length} videos with the room`);
});
$("#scrollQueueBtn")?.addEventListener("click", () => { navigateAppView("watch"); document.querySelector('[data-watch-content="queue"]')?.click(); });

// Official YouTube IFrame Player. YouTube hosts the media and owns its playback controls.
function loadYouTubeApi() {
  // Always register the callback, even when another part of the app inserted the API script.
  window.onYouTubeIframeAPIReady = () => createPlayer();
  if (window.YT?.Player) return createPlayer();
  if (document.querySelector('script[data-youtube-iframe-api="1"]')) return;
  const script = document.createElement("script");
  script.src = "https://www.youtube.com/iframe_api";
  script.async = true;
  script.dataset.youtubeIframeApi = "1";
  script.onerror = () => toast("YouTube player could not load. Check your connection.");
  document.head.append(script);
}
function getPlayerFrameSize() {
  const frame = $("#playerFrame");
  if (!frame) return null;
  const rect = frame.getBoundingClientRect();
  if (rect.width < 200 || rect.height < 200) return null;
  if (document.body.classList.contains("player-fullscreen-active")) {
    const videoSurface = $("#player");
    const videoRect = videoSurface?.getBoundingClientRect();
    if (videoRect && videoRect.width >= 200 && videoRect.height >= 120) {
      return { width: Math.round(videoRect.width), height: Math.round(videoRect.height) };
    }
  }
  return { width: Math.round(rect.width), height: Math.round(rect.height) };
}
function resizeYouTubePlayer() {
  if (!ytPlayer || !playerReady) return;
  requestAnimationFrame(() => {
    const size = getPlayerFrameSize();
    if (!size) return;
    try { ytPlayer.setSize?.(size.width, size.height); }
    catch (error) { console.warn("Could not resize the YouTube player", error); }
  });
}
function createPlayer() {
  if (ytPlayer || !window.YT?.Player) return;
  // Match the known-working production player: create it even if its app view
  // is currently hidden. The iframe API replaces #player during construction.
  ytPlayer = new window.YT.Player("player", {
    width: "100%", height: "100%", videoId: "",
    playerVars: { autoplay: 0, controls: 0, disablekb: 1, fs: 0, rel: 0, playsinline: 1, enablejsapi: 1, origin: window.location.origin },
    events: {
      onReady: () => {
        playerReady = true;
        resizeYouTubePlayer();
        syncPlayerSettingsControls();
        applyLocalPlayerPreferences();
        if (activeRoomCode && hasPlaylistPlayback(sharedPlayback)) applyRemotePlayback(sharedPlayback);
        else {
          showPlayerEmpty(true);
          showQueueMessage("No shared playlist yet", activeRoomCode ? "The host can load a YouTube playlist or add videos to the room." : "Create or join a private room to start watching together.");
        }
      },
      onStateChange: onPlayerStateChange,
      onPlaybackRateChange: () => syncPlayerSettingsControls(),
      onPlaybackQualityChange: () => syncPlayerSettingsControls(),
      onApiChange: () => applyLocalPlayerPreferences(),
      onError: onPlayerError
    }
  });
}
function showPlayerEmpty(show) { $("#playerEmpty").classList.toggle("hidden", !show); }
function updateNowPlaying(video) {
  if (!video) return;
  currentVideoMeta = { ...video };
  $("#playingTitle").textContent = video.title || "YouTube video";
  $("#playingChannel").textContent = video.channel || "YouTube";
  $("#playingModeLabel").textContent = "SHARED ROOM PLAYBACK";
  $("#openOnYoutubeBtn").disabled = !(video.videoId || currentPlaylistId || currentInstagramUrl);
  $("#openOnYoutubeBtn").setAttribute("aria-label", currentInstagramUrl ? "Open current post on Instagram" : "Open current video on YouTube");
  $("#openOnYoutubeBtn").title = currentInstagramUrl ? "Open on Instagram" : "Open on YouTube";
  $("#playerStateBadge").classList.remove("playing");
  $("#playerStateBadge").innerHTML = "<span></span> READY";
  showPlayerEmpty(false);
}
function hideInstagramEmbed() {
  currentInstagramUrl = "";
  if (instagramSizingObserver) { instagramSizingObserver.disconnect(); instagramSizingObserver = null; }
  const container = $("#instagramPlayer");
  if (container) {
    container._syncResizeObserver?.disconnect?.();
    container._syncResizeObserver = null;
    delete container.dataset.syncResizeObserved;
    container.replaceChildren();
    container.classList.add("hidden");
    container.style.removeProperty("--instagram-embed-height");
    container.style.height = "";
    container.style.minHeight = "";
    container.style.maxHeight = "";
  }
  $("#playerCard")?.classList.remove("is-instagram");
  const frame = $("#playerFrame");
  if (frame) { frame.style.height = ""; frame.style.aspectRatio = ""; }
  $("#player").classList.remove("hidden");
  $("#hostPlaybackControls").classList.toggle("hidden", !canHostEditRoom());
}
function renderInstagramEmbed(instagramUrl, title = "Instagram video") {
  const resource = parseInstagramLink(instagramUrl);
  if (!resource) return toast("That Instagram link isn't a supported public Reel or post.");
  const container = $("#instagramPlayer");
  if (!container) return toast("Instagram player container is missing. Reload SyncTube.");
  if (currentInstagramUrl === resource.instagramUrl && container.childElementCount) return;
  currentInstagramUrl = resource.instagramUrl;
  $("#playerCard")?.classList.add("is-instagram");
  const playerFrame = $("#playerFrame");
  if (playerFrame) { playerFrame.style.height = "auto"; playerFrame.style.aspectRatio = "auto"; }
  if (instagramSizingObserver) { instagramSizingObserver.disconnect(); instagramSizingObserver = null; }
  container._syncResizeObserver?.disconnect?.();
  container._syncResizeObserver = null;
  delete container.dataset.syncResizeObserved;
  container.classList.toggle("instagram-reel", ["reel", "reels", "tv"].includes(resource.mediaType));
  container.classList.toggle("instagram-post", resource.mediaType === "p");
  if (playerReady && ytPlayer) { try { ytPlayer.stopVideo(); } catch { /* player may not be ready to stop */ } }
  $("#player").classList.add("hidden");
  container.classList.remove("hidden");
  container.replaceChildren();
  const note = document.createElement("p");
  note.className = "instagram-embed-note";
  note.textContent = "Instagram video · Playback is provided by Instagram. Use Instagram's own controls.";
  const embed = document.createElement("blockquote");
  embed.className = "instagram-media";
  embed.setAttribute("data-instgrm-permalink", resource.instagramUrl);
  embed.setAttribute("data-instgrm-version", "14");
  embed.setAttribute("data-instgrm-captioned", "");
  embed.style.cssText = "background:#fff;border:0;border-radius:12px;margin:0 auto;max-width:540px;min-width:0;padding:0;width:100%;";
  container.append(note, embed);
  showPlayerEmpty(false);
  updateNowPlaying({ title, channel: "Instagram · Public post" });
  $("#playerStateBadge").innerHTML = "<span></span> INSTAGRAM";
  $("#hostPlaybackControls").classList.add("hidden");
  $("#memberStartOverlay").classList.add("hidden");
  const fitInstagramEmbed = () => {
    const frameNode = $("#playerFrame");
    const blockquote = container.querySelector("blockquote.instagram-media");
    const iframe = container.querySelector("iframe");
    if (frameNode) {
      frameNode.style.height = "auto";
      frameNode.style.aspectRatio = "auto";
    }
    container.style.height = "auto";
    container.style.minHeight = "0";
    container.style.maxHeight = "none";
    if (blockquote) {
      blockquote.style.setProperty("width", "100%", "important");
      blockquote.style.setProperty("max-width", "540px", "important");
      blockquote.style.setProperty("min-width", "0", "important");
      blockquote.style.setProperty("margin", "0 auto", "important");
    }
    if (iframe) {
      iframe.style.setProperty("display", "block", "important");
      iframe.style.setProperty("width", "100%", "important");
      iframe.style.setProperty("max-width", "540px", "important");
      iframe.style.setProperty("min-width", "0", "important");
      iframe.style.setProperty("margin", "0 auto", "important");
    }
    const measured = Math.ceil(iframe?.getBoundingClientRect().height || blockquote?.getBoundingClientRect().height || 0);
    if (measured > 200) container.style.setProperty("--instagram-embed-height", `${measured}px`);
    // Watch the generated provider frame itself; use its real dimensions instead of forcing 16:9.
    if (container._syncResizeObserver) {
      [container, blockquote, iframe].filter(Boolean).forEach((node) => {
        if (!node.dataset.syncResizeObserved) {
          node.dataset.syncResizeObserved = "true";
          container._syncResizeObserver.observe(node);
        }
      });
    }
  };
  const observeInstagramEmbed = () => {
    fitInstagramEmbed();
    if ("ResizeObserver" in window) {
      container._syncResizeObserver = new ResizeObserver(fitInstagramEmbed);
      container._syncResizeObserver.observe(container);
      fitInstagramEmbed();
    }
    instagramSizingObserver = new MutationObserver(fitInstagramEmbed);
    instagramSizingObserver.observe(container, { childList: true, subtree: true });
    window.setTimeout(fitInstagramEmbed, 250);
    window.setTimeout(fitInstagramEmbed, 900);
    window.setTimeout(fitInstagramEmbed, 1800);
  };
  const processEmbeds = () => {
    if (window.instgrm?.Embeds?.process) window.instgrm.Embeds.process();
    window.setTimeout(observeInstagramEmbed, 80);
  };
  if (window.instgrm?.Embeds?.process) processEmbeds();
  else if (!document.querySelector('script[data-instagram-embed="1"]')) {
    const script = document.createElement("script");
    script.src = "https://www.instagram.com/embed.js";
    script.async = true;
    script.dataset.instagramEmbed = "1";
    script.onload = processEmbeds;
    script.onerror = () => toast("Instagram embed couldn't load. Check your connection and try again.");
    document.body.append(script);
  } else {
    const script = document.querySelector('script[data-instagram-embed="1"]');
    script.addEventListener("load", processEmbeds, { once: true });
  }
}
function setSharedInstagram(resource) {
  if (!activeRoomCode || !roomIsHost()) { toast("Only the room host can load content into the shared room."); return false; }
  const parsed = parseInstagramLink(resource.instagramUrl);
  if (!parsed) { toast("Paste a public Instagram Reel or post link."); return false; }
  currentPlaylistId = ""; currentQueueIds = []; currentPlaylistIndex = 0; currentVideoId = "";
  const payload = {
    provider: "instagram",
    instagramUrl: parsed.instagramUrl,
    videoId: "", videoTitle: "Instagram video", channelTitle: "Instagram · Public post",
    playlistId: "", queueIds: "", playlistIndex: 0,
    state: "embedded", positionSec: 0, updatedAt: serverTimestamp(), updatedBy: currentUser.uid
  };
  return set(ref(db, `rooms/${activeRoomCode}/playback`), payload).then(() => {
    sharedPlayback = { ...payload, updatedAt: Date.now() + serverTimeOffset };
    renderInstagramEmbed(parsed.instagramUrl, payload.videoTitle);
    showQueueMessage("Instagram video shared", "The public Instagram post is embedded above. Instagram controls playback; SyncTube synchronizes the shared link, not the play/pause position.");
    $("#queueCount").textContent = "1 post";
    toast("Instagram post shared with the room");
    return true;
  }).catch((error) => { toast(`Could not share the Instagram link: ${error.message}`); return false; });
}

function setPlayerState(state) {
  const badge = $("#playerStateBadge");
  const playing = state === "playing";
  badge.classList.toggle("playing", playing);
  badge.innerHTML = `<span></span> ${state.toUpperCase()}`;
  syncHostPlaybackControls();
}
function refreshCurrentPlaylistPosition() {
  if (!ytPlayer || !hasActivePlaylist()) return;
  try {
    const ids = ytPlayer.getPlaylist?.() || [];
    const index = Number(ytPlayer.getPlaylistIndex?.());
    if (Number.isInteger(index) && index >= 0) currentPlaylistIndex = index;
    const id = ids[currentPlaylistIndex];
    if (safeVideoId(id)) currentVideoId = id;
    const data = ytPlayer.getVideoData?.() || {};
    if (safeVideoId(data.video_id)) currentVideoId = data.video_id;
    $("#openOnYoutubeBtn").disabled = !(currentVideoId || currentPlaylistId);
    if (data.title) {
      currentVideoMeta = { videoId: currentVideoId, title: data.title, channel: data.author || "YouTube playlist" };
      $("#playingTitle").textContent = data.title;
      $("#playingChannel").textContent = `${data.author || "YouTube"} · Video ${currentPlaylistIndex + 1}`;
    }
    renderPlaylistQueue();
  } catch { /* playlist metadata may not be ready yet */ }
}
function renderPlaylistQueue() {
  const list = $("#playlistItems");
  if (!list) return;
  let ids = [];
  try { ids = hasActivePlaylist() && ytPlayer?.getPlaylist ? (ytPlayer.getPlaylist() || []) : []; } catch { ids = []; }
  list.replaceChildren();
  if (!ids.length) {
    const empty = document.createElement("div"); empty.className = "queue-empty";
    const mark = document.createElement("span"); mark.className = "queue-empty-mark"; mark.textContent = "♫";
    const heading = document.createElement("strong"); heading.textContent = hasActivePlaylist() ? "Loading playlist items…" : "No shared queue yet";
    const copy = document.createElement("p"); copy.textContent = hasActivePlaylist() ? "YouTube is preparing the playlist." : (roomIsHost() ? "Load a playlist or build a queue above." : "The host has not added a playlist yet.");
    empty.append(mark, heading, copy); list.append(empty);
    $("#queueCount").textContent = hasActivePlaylist() ? "Loading" : "0 items";
    return;
  }
  $("#queueCount").textContent = `${ids.length} videos`;
  const tabCount = $("#watchQueueTabCount");
  if (tabCount) tabCount.textContent = ids.length ? `· ${ids.length}` : "";
  ids.slice(0, 100).forEach((id, index) => {
    const item = document.createElement("button"); item.type = "button"; item.className = `queue-item${index === currentPlaylistIndex ? " active" : ""}`;
    item.disabled = !roomIsHost();
    const thumb = document.createElement("img"); thumb.className = "queue-thumb"; thumb.loading = "lazy"; thumb.alt = ""; thumb.src = `https://i.ytimg.com/vi/${encodeURIComponent(id)}/mqdefault.jpg`;
    const text = document.createElement("span"); text.className = "queue-item-copy";
    const title = document.createElement("strong"); title.textContent = `Video ${String(index + 1).padStart(2, "0")}`;
    const sub = document.createElement("small"); sub.textContent = index === currentPlaylistIndex ? "Now playing" : (roomIsHost() ? "Play this video" : "Host controls video selection");
    text.append(title, sub);
    const play = document.createElement("span"); play.className = "queue-play"; play.textContent = index === currentPlaylistIndex ? "●" : "▶";
    item.append(thumb, text, play);
    item.addEventListener("click", () => {
      if (!roomIsHost()) return toast("Only the room host can change the shared video");
      if (!ytPlayer) return;
      ytPlayer.playVideoAt(index); currentPlaylistIndex = index;
    });
    list.append(item);
  });
  if (ids.length > 100) {
    const note = document.createElement("p"); note.className = "queue-note"; note.textContent = "Showing the first 100 videos. Use YouTube's player controls to navigate the full playlist."; list.append(note);
  }
}
function onPlayerStateChange(event) {
  if (currentInstagramUrl) return;
  if (event.data === window.YT.PlayerState.PLAYING) { setPlayerState("playing"); applyLocalPlayerPreferences(); }
  else if (event.data === window.YT.PlayerState.PAUSED) setPlayerState("paused");
  else if (event.data === window.YT.PlayerState.ENDED) setPlayerState("ended");
  else if (event.data === window.YT.PlayerState.BUFFERING) setPlayerState("buffering");
  updateMemberStartOverlay();
  if (hasActivePlaylist()) refreshCurrentPlaylistPosition();
  if (!activeRoomCode || !roomIsHost()) {
    // A viewer may tap the video surface, but local pause/play must not break room sync.
    if (activeRoomCode && sharedPlayback) {
      if (sharedPlayback.state === "playing" && event.data === window.YT.PlayerState.PAUSED) ytPlayer.playVideo();
      else if (sharedPlayback.state !== "playing" && event.data === window.YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
    }
    return;
  }
  const state = event.data === window.YT.PlayerState.PLAYING ? "playing" : event.data === window.YT.PlayerState.ENDED ? "ended" : event.data === window.YT.PlayerState.PAUSED ? "paused" : null;
  if (state) {
    if (hasActivePlaylist()) refreshCurrentPlaylistPosition();
    const data = ytPlayer?.getVideoData?.() || {};
    if (safeVideoId(data.video_id)) currentVideoId = data.video_id;
    if (data.title) currentVideoMeta = { videoId: currentVideoId, title: data.title, channel: data.author || "YouTube" };
    publishPlayback(state, safeCurrentTime());
  }
}
function safeCurrentTime() { try { return Math.max(0, Number(ytPlayer?.getCurrentTime?.() || 0)); } catch { return 0; } }
function safePlayerState() { try { return ytPlayer?.getPlayerState?.(); } catch { return -1; } }
function updateMemberStartOverlay() {
  const needsTap = Boolean(activeRoomCode && !roomIsHost() && sharedPlayback?.state === "playing" && safePlayerState() !== window.YT?.PlayerState?.PLAYING);
  $("#memberStartOverlay").classList.toggle("hidden", !needsTap);
}
bind("#enablePlaybackBtn", "click", () => {
  if (!activeRoomCode || !playerReady || !ytPlayer || !sharedPlayback) return;
  if (sharedPlayback.state === "playing") ytPlayer.playVideo();
  else applyRemotePlayback(sharedPlayback);
  window.setTimeout(updateMemberStartOverlay, 600);
});
function formatPlayerClock(value) {
  const seconds = Math.max(0, Math.floor(Number(value) || 0));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const remainder = seconds % 60;
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${String(remainder).padStart(2, "0")}` : `${minutes}:${String(remainder).padStart(2, "0")}`;
}
function syncHostPlaybackControls() {
  if (!playerReady || !ytPlayer || !canHostEditRoom()) return;
  const duration = Math.max(0, Number(ytPlayer.getDuration?.() || 0));
  const position = Math.max(0, safeCurrentTime());
  $("#currentTimeLabel").textContent = formatPlayerClock(position);
  $("#durationTimeLabel").textContent = formatPlayerClock(duration);
  const seek = $("#playbackSeek");
  if (document.activeElement !== seek && duration > 0) seek.value = String(Math.round(Math.min(1, position / duration) * 1000));
  seek.disabled = duration <= 0;
  const state = safePlayerState();
  const playing = state === window.YT.PlayerState.PLAYING;
  const playButton = $("#hostPlayPauseBtn");
  playButton.innerHTML = `<span class="plyr-icon" aria-hidden="true">${playing ? "Ⅱ" : "▶"}</span>`;
  playButton.setAttribute("aria-label", playing ? "Pause shared video" : "Play shared video");
  playButton.title = playing ? "Pause" : "Play";
  let playlistLength = 0;
  try { playlistLength = hasActivePlaylist() ? (ytPlayer.getPlaylist?.() || []).length : 0; } catch { playlistLength = 0; }
  $("#previousVideoBtn").disabled = playlistLength < 2;
  $("#nextVideoBtn").disabled = playlistLength < 2;
}
bind("#hostPlayPauseBtn", "click", () => {
  if (!canHostEditRoom() || !playerReady || !ytPlayer) return toast("The room host controls shared playback.");
  if (safePlayerState() === window.YT.PlayerState.PLAYING) {
    ytPlayer.pauseVideo();
    setPlayerState("paused");
  } else {
    ytPlayer.playVideo();
    setPlayerState("playing");
  }
});
bind("#previousVideoBtn", "click", () => {
  if (!canHostEditRoom() || !playerReady || !ytPlayer) return;
  if (safeCurrentTime() > 3) {
    ytPlayer.seekTo(0, true);
    window.setTimeout(() => publishPlayback(safePlayerState() === window.YT.PlayerState.PLAYING ? "playing" : "paused", 0), 250);
  } else {
    ytPlayer.previousVideo();
    window.setTimeout(refreshCurrentPlaylistPosition, 500);
  }
});
bind("#nextVideoBtn", "click", () => {
  if (!canHostEditRoom() || !playerReady || !ytPlayer) return;
  ytPlayer.nextVideo();
  window.setTimeout(refreshCurrentPlaylistPosition, 500);
});
bind("#playbackSeek", "change", (event) => {
  if (!canHostEditRoom() || !playerReady || !ytPlayer) return;
  const duration = Math.max(0, Number(ytPlayer.getDuration?.() || 0));
  if (!duration) return;
  const position = duration * (Number(event.target.value) / 1000);
  ytPlayer.seekTo(position, true);
  window.setTimeout(() => publishPlayback(safePlayerState() === window.YT.PlayerState.PLAYING ? "playing" : "paused", position), 250);
  syncHostPlaybackControls();
});
setInterval(() => { if (!document.hidden) syncHostPlaybackControls(); }, 1000);
function onPlayerError(event) {
  const messages = { 2: "Invalid YouTube video or playlist.", 5: "This video cannot be played in the HTML5 player.", 100: "This video is unavailable or was removed.", 101: "The owner does not allow this video to be embedded.", 150: "The owner does not allow this video to be embedded.", 153: "YouTube did not receive the page referrer. Open SyncTube directly in Chrome (not inside another app), then reload. If it still fails, send the error code to the host." };
  toast(messages[event.data] || `YouTube player error (${event.data}).`);
  setPlayerState("unavailable");
}
function setSharedVideo(video) {
  if (!activeRoomCode || !roomIsHost()) return toast("Only the room host can change shared playback");
  const id = safeVideoId(video.videoId);
  if (!id) return toast("That video ID is not valid");
  hideInstagramEmbed();
  currentPlaylistId = ""; currentQueueIds = []; currentPlaylistIndex = 0;
  const payload = { provider: "youtube", videoId: id, videoTitle: boundedText(video.title, 150, "Shared room video"), channelTitle: boundedText(video.channel, 100, "YouTube"), playlistId: "", queueIds: "", playlistIndex: 0, state: "playing", positionSec: 0, updatedAt: serverTimestamp(), updatedBy: currentUser.uid };
  set(ref(db, `rooms/${activeRoomCode}/playback`), payload).then(() => {
    sharedPlayback = { ...payload, updatedAt: Date.now() + serverTimeOffset };
    currentVideoId = id;
    updateNowPlaying(video);
    if (playerReady && ytPlayer) ytPlayer.loadVideoById({ videoId: id });
    renderPlaylistQueue(); toast("Shared video sent to the room");
  }).catch((error) => toast(`Could not update the room: ${error.message}`));
}
function setSharedPlaylist(playlist) {
  if (!activeRoomCode || !roomIsHost()) { toast("Only the room host can change shared playback"); return false; }
  const id = safePlaylistId(playlist.playlistId);
  if (!id) { toast("That YouTube playlist link is not valid"); return false; }
  hideInstagramEmbed();
  currentPlaylistId = id; currentQueueIds = []; currentPlaylistIndex = 0; currentVideoId = "";
  const payload = { provider: "youtube", videoId: "", videoTitle: boundedText(playlist.title, 150, "Shared YouTube playlist"), channelTitle: "YouTube playlist", playlistId: id, queueIds: "", playlistIndex: 0, state: "playing", positionSec: 0, updatedAt: serverTimestamp(), updatedBy: currentUser.uid };
  return set(ref(db, `rooms/${activeRoomCode}/playback`), payload).then(() => {
    sharedPlayback = { ...payload, updatedAt: Date.now() + serverTimeOffset };
    updateNowPlaying({ title: playlist.title || "Shared YouTube playlist", channel: "Loading playlist items from YouTube" });
    if (playerReady && ytPlayer) ytPlayer.loadPlaylist({ listType: "playlist", list: id, index: 0 });
    window.setTimeout(renderPlaylistQueue, 1200);
    toast("Playlist shared with the room");
    return true;
  }).catch((error) => { toast(`Could not share playlist: ${error.message}`); return false; });
}
function setSharedQueue(queue) {
  if (!activeRoomCode || !roomIsHost()) { toast("Only the room host can change shared playback"); return false; }
  const ids = splitSafeQueue(queue.videoIds);
  if (!ids.length) { toast("This custom queue has no valid video IDs"); return false; }
  const playlistIndex = Math.min(ids.length - 1, Math.max(0, Math.floor(Number(queue.playlistIndex) || 0)));
  const positionSec = Math.max(0, Number(queue.positionSec) || 0);
  const playbackState = queue.state === "paused" ? "paused" : "playing";
  hideInstagramEmbed();
  currentPlaylistId = ""; currentQueueIds = ids; currentPlaylistIndex = playlistIndex; currentVideoId = "";
  const payload = { provider: "youtube", videoId: "", videoTitle: boundedText(queue.title, 150, "Shared custom queue"), channelTitle: "SyncTube playlist", playlistId: "", queueIds: ids.join(","), playlistIndex, state: playbackState, positionSec, updatedAt: serverTimestamp(), updatedBy: currentUser.uid };
  return set(ref(db, `rooms/${activeRoomCode}/playback`), payload).then(() => {
    sharedPlayback = { ...payload, updatedAt: Date.now() + serverTimeOffset };
    updateNowPlaying({ title: queue.title || "Shared custom queue", channel: `${ids.length} videos · shared queue` });
    if (playerReady && ytPlayer) {
      ytPlayer.loadPlaylist({ list: ids, index: playlistIndex, startSeconds: positionSec });
      if (playbackState === "paused") window.setTimeout(() => { if (safePlayerState() === window.YT.PlayerState.PLAYING) ytPlayer.pauseVideo(); }, 900);
    }
    window.setTimeout(renderPlaylistQueue, 1200);
    toast("Custom queue shared with the room");
    return true;
  }).catch((error) => { toast(`Could not share queue: ${error.message}`); return false; });
}
function appendVideoToSharedQueue(videoId) {
  if (!roomIsHost()) { toast("Only the room host can add videos to the shared queue"); return false; }
  const id = safeVideoId(videoId);
  if (!id) { toast("That YouTube video link is not valid"); return false; }
  let ids = currentQueueIds.slice();
  if (currentPlaylistId && playerReady && ytPlayer) {
    try {
      ids = (ytPlayer.getPlaylist?.() || []).map(safeVideoId).filter(Boolean);
      if (ids.length > 100) { toast("This YouTube playlist has more than 100 videos. SyncTube cannot convert it to a custom queue without dropping items."); return true; }
    } catch { ids = []; }
  }
  if (!ids.length && currentVideoId) ids = [currentVideoId];
  if (ids.includes(id)) { toast("That video is already in the shared queue"); return true; }
  if (ids.length >= 100) { toast("The shared custom queue is full (100 videos)"); return true; }
  const index = Math.max(0, Math.min(ids.length - 1, currentPlaylistIndex));
  const positionSec = safeCurrentTime();
  ids.push(id);
  const saved = setSharedQueue({ videoIds: ids, playlistIndex: index, positionSec, state: sharedPlayback?.state === "paused" ? "paused" : "playing", title: "Shared room queue" });
  toast("Video added to the end of the shared queue");
  return saved;
}
async function publishPlayback(state, positionSec) {
  if (!activeRoomCode || !roomIsHost() || (!currentVideoId && !currentPlaylistId && !currentQueueIds.length)) return false;
  if (Date.now() - lastPublishAt < 450 && state === "playing") return false;
  lastPublishAt = Date.now();
  const payload = { provider: "youtube", videoId: currentVideoId || "", videoTitle: boundedText(currentVideoMeta?.title || (currentPlaylistId ? "YouTube playlist" : currentQueueIds.length ? "Custom video queue" : "Shared room video"), 150, "Shared room video"), channelTitle: boundedText(currentVideoMeta?.channel || "YouTube", 100, "YouTube"), playlistId: currentPlaylistId || "", queueIds: currentQueueIds.join(","), playlistIndex: hasActivePlaylist() ? Math.max(0, currentPlaylistIndex) : 0, state, positionSec: Math.max(0, Number(positionSec) || 0), updatedAt: serverTimestamp(), updatedBy: currentUser.uid };
  setPlaybackSyncStatus("syncing");
  try {
    await set(ref(db, `rooms/${activeRoomCode}/playback`), payload);
    setPlaybackSyncStatus("synced");
    return true;
  } catch (error) {
    setPlaybackSyncStatus("blocked", error);
    if (error.code === "PERMISSION_DENIED" || /permission_denied|permission denied/i.test(error.message || "")) {
      toast("Playback changed on your device, but Firebase blocked the room sync. Other members may not receive this change.");
    } else {
      toast(`Playback changed here, but room sync failed: ${error.message}`);
    }
    return false;
  }
}
function setPlaybackSyncStatus(status, error = null) {
  const badge = $("#playerSyncBadge");
  const notice = $("#playbackSyncNotice");
  if (badge) {
    const labels = { waiting: "WAITING", syncing: "SYNCING", synced: "SYNCED", blocked: "LOCAL ONLY" };
    badge.textContent = labels[status] || "WAITING";
    badge.dataset.syncState = status;
  }
  if (notice) {
    notice.classList.toggle("hidden", status !== "blocked");
    notice.textContent = status === "blocked"
      ? "Playback is working on this device, but Firebase rules are rejecting updates to the shared room. Other viewers may keep playing until the room rules are updated."
      : "";
  }
  if (error) console.warn("[SyncTube] Playback synchronization was rejected:", error);
}
function applyRemotePlayback(playback) {
  if (!activeRoomCode || !playback) return;
  if (playback.provider === "instagram") {
    const parsed = parseInstagramLink(playback.instagramUrl);
    if (!parsed) return toast("The room has an invalid Instagram link.");
    currentPlaylistId = ""; currentQueueIds = []; currentPlaylistIndex = 0; currentVideoId = "";
    renderInstagramEmbed(parsed.instagramUrl, playback.videoTitle || "Instagram video");
    showQueueMessage("Instagram video shared", "Instagram controls playback inside its official embed. SyncTube shares the post with everyone in the room.");
    $("#queueCount").textContent = "1 post";
    return;
  }
  if (!playerReady || !ytPlayer) return;
  if (currentInstagramUrl) hideInstagramEmbed();
  const nativePlaylistId = safePlaylistId(playback.playlistId || "");
  const remoteQueueIds = splitSafeQueue(playback.queueIds);
  const isQueue = Boolean(nativePlaylistId || remoteQueueIds.length);
  if (!isQueue && !safeVideoId(playback.videoId || "")) return;
  const serverNow = Date.now() + serverTimeOffset;
  const age = Math.max(0, (serverNow - Number(playback.updatedAt || serverNow)) / 1000);
  const expected = Math.max(0, Number(playback.positionSec || 0) + (playback.state === "playing" ? age : 0));
  const currentState = safePlayerState();
  const drift = Math.abs(safeCurrentTime() - expected);
  if (isQueue) {
    const requestedIndex = Math.max(0, Math.floor(Number(playback.playlistIndex || 0)));
    const index = remoteQueueIds.length ? Math.min(remoteQueueIds.length - 1, requestedIndex) : requestedIndex;
    const nextQueue = nativePlaylistId ? [] : remoteQueueIds;
    const nextSignature = nativePlaylistId ? `youtube:${nativePlaylistId}` : `custom:${remoteQueueIds.join(",")}`;
    const currentSignature = currentPlaylistId ? `youtube:${currentPlaylistId}` : currentQueueIds.length ? `custom:${currentQueueIds.join(",")}` : "";
    const changed = currentSignature !== nextSignature || currentPlaylistIndex !== index;
    if (changed) {
      currentPlaylistId = nativePlaylistId; currentQueueIds = nextQueue; currentPlaylistIndex = index; currentVideoId = safeVideoId(playback.videoId || "");
      updateNowPlaying({ videoId: currentVideoId, title: playback.videoTitle || "YouTube playlist", channel: playback.channelTitle || `Video ${index + 1}` });
      const list = nativePlaylistId ? nativePlaylistId : remoteQueueIds;
      ytPlayer.loadPlaylist({ listType: "playlist", list, index, startSeconds: expected });
      if (playback.state !== "playing") window.setTimeout(() => { if (activeRoomCode && safePlayerState() === window.YT.PlayerState.PLAYING) ytPlayer.pauseVideo(); }, 900);
      window.setTimeout(() => { renderPlaylistQueue(); updateMemberStartOverlay(); }, 1300);
      updateMemberStartOverlay();
      return;
    }
    if (safeVideoId(playback.videoId || "") && currentVideoId !== playback.videoId) {
      currentVideoId = playback.videoId;
      const list = nativePlaylistId ? nativePlaylistId : remoteQueueIds;
      ytPlayer.loadPlaylist({ listType: "playlist", list, index, startSeconds: expected });
      return;
    }
  } else {
    if (currentVideoId !== playback.videoId || hasActivePlaylist()) {
      currentPlaylistId = ""; currentQueueIds = []; currentPlaylistIndex = 0; currentVideoId = playback.videoId;
      updateNowPlaying({ videoId: playback.videoId, title: playback.videoTitle || "Shared room video", channel: playback.channelTitle || "Playing in sync" });
      ytPlayer.loadVideoById({ videoId: playback.videoId, startSeconds: expected });
      if (playback.state !== "playing") window.setTimeout(() => { if (activeRoomCode && safePlayerState() === window.YT.PlayerState.PLAYING) ytPlayer.pauseVideo(); }, 600);
      renderPlaylistQueue(); updateMemberStartOverlay(); return;
    }
  }
  if (drift > 2.4) ytPlayer.seekTo(expected, true);
  if (playback.state === "playing" && currentState !== window.YT.PlayerState.PLAYING) ytPlayer.playVideo();
  if (playback.state !== "playing" && currentState === window.YT.PlayerState.PLAYING) ytPlayer.pauseVideo();
  updateMemberStartOverlay();
}
setInterval(() => {
  if (document.hidden || !activeRoomCode || !hasPlaylistPlayback(sharedPlayback) || !playerReady || sharedPlayback?.provider === "instagram") return;
  const serverNow = Date.now() + serverTimeOffset;
  const expected = Math.max(0, Number(sharedPlayback.positionSec || 0) + (sharedPlayback.state === "playing" ? Math.max(0, serverNow - Number(sharedPlayback.updatedAt || serverNow)) / 1000 : 0));
  const actual = safeCurrentTime();
  const drift = Math.abs(actual - expected);
  if (roomIsHost()) {
    if (drift > 3.5 && Date.now() - lastPublishAt > 1800) {
      const stateCode = safePlayerState();
      const state = stateCode === window.YT.PlayerState.PLAYING ? "playing" : stateCode === window.YT.PlayerState.ENDED ? "ended" : "paused";
      if (hasActivePlaylist()) refreshCurrentPlaylistPosition();
      publishPlayback(state, actual);
    }
  } else if (drift > 2.8) applyRemotePlayback(sharedPlayback);
}, 3500);
bind("#openOnYoutubeBtn", "click", () => {
  if (currentInstagramUrl) window.open(currentInstagramUrl, "_blank", "noopener,noreferrer");
  else if (currentPlaylistId) window.open(`https://www.youtube.com/playlist?list=${encodeURIComponent(currentPlaylistId)}`, "_blank", "noopener,noreferrer");
  else if (currentVideoId) window.open(`https://www.youtube.com/watch?v=${encodeURIComponent(currentVideoId)}`, "_blank", "noopener,noreferrer");
});

// Rooms, shared playback, presence and chat.
function roomStorageKey(uid = currentUser?.uid) { return uid ? `synctube:last-room:${uid}` : ""; }
function saveLastRoom(code) {
  // sessionStorage survives reloads but is isolated per browser tab. This prevents
  // two tabs signed in as the same user from overwriting each other's room state.
  try { const key = roomStorageKey(); if (key) sessionStorage.setItem(key, code); } catch { /* storage may be unavailable */ }
}
function clearLastRoom() {
  try { const key = roomStorageKey(); if (key) sessionStorage.removeItem(key); } catch { /* storage may be unavailable */ }
}
function setRoomControlsBusy(busy) {
  ["#createRoomBtn", "#joinRoomBtn", "#roomJoinInline", "#mobileCreateRoomBtn", "#leaveRoomBtn", "#topSignOutBtn", "#accountSignOutBtn"].forEach((selector) => {
    const button = $(selector);
    if (button) button.disabled = Boolean(busy);
  });
}
async function restoreSavedRoom() {
  if (!activeMember() || activeRoomCode || roomActionBusy) return;
  let savedCode = "";
  try { savedCode = sessionStorage.getItem(roomStorageKey()) || ""; } catch { return; }
  if (!/^(?:[A-Z0-9]{6}|[A-Z0-9]{8})$/.test(savedCode)) {
    if (savedCode) clearLastRoom();
    return;
  }
  try {
    await joinRoom(savedCode);
  } catch (error) {
    // Retain the code for temporary network/rules errors; clear only when the room is gone.
    if (/room not found|no longer exists/i.test(error.message || "")) clearLastRoom();
    else toast(`Couldn't reconnect to ${savedCode}: ${error.message || "Check your connection."}`);
  }
}
function makeRoomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols; each character carries 5 random bits.
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => alphabet[byte & 31]).join("");
}
function cleanupRoomListeners() {
  roomUnsubs.forEach((unsubscribe) => { try { unsubscribe(); } catch { /* no-op */ } });
  roomUnsubs = [];
}
function resetRoomUi() {
  clearOwnerOfflineTimer();
  if (document.body.classList.contains("player-fullscreen-active") || fullscreenChatPlaceholder) leaveCustomPlayerFullscreen();
  activeRoomCode = null; roomMeta = null; sharedPlayback = null;
  setAmbientMusicRoomState(false);
  document.body.classList.remove("chatting-room-active");
  activePresenceRef = null; activePresenceRoomCode = null; activePresenceSessionKey = null;
  latestParticipants = {}; latestPresence = {};
  hideInstagramEmbed();
  currentPlaylistId = ""; currentQueueIds = []; currentPlaylistIndex = 0; currentVideoId = ""; currentVideoMeta = null;
  if (playerReady && ytPlayer) { try { ytPlayer.stopVideo(); } catch { /* player may already be unavailable */ } }
  showPlayerEmpty(true);
  $("#playingTitle").textContent = "Join a room to get started";
  $("#playingChannel").textContent = "The host starts one shared playlist for everyone";
  $("#playingModeLabel").textContent = "ROOM PLAYBACK";
  $("#roomActive").classList.add("hidden");
  updateRoomPageAvailability();
  $("#roomEmpty").classList.remove("hidden");
  $("#roomTitle").textContent = "No room active";
  $("#roomChip").classList.remove("active");
  $("#roomChipText").textContent = "No room joined";
  $("#roomStatus").classList.remove("active");
  $("#roomStatus").innerHTML = "<i></i> OFFLINE";
  $("#roomRoleValue").textContent = "—";
  $("#onlineCount").textContent = "0";
  $("#memberCount").textContent = "0";
  $("#roomPeople").replaceChildren();
  $("#chatMessages").replaceChildren();
  updateHostControls();
  renderRoomDirectory();
  showQueueMessage("No shared playlist yet", "Create or join a room to start watching together.");
}
async function removePresenceSession(code) {
  if (activeOwnerPresenceRef && activeOwnerPresenceRoomCode === code) {
    const ownerRef = activeOwnerPresenceRef;
    try { await onDisconnect(ownerRef).cancel(); } catch { /* the socket may already be closing */ }
    try { await remove(ownerRef); } catch { /* onDisconnect is the fallback */ }
    activeOwnerPresenceRef = null;
    activeOwnerPresenceRoomCode = null;
  }
  if (activePresenceRef && activePresenceRoomCode === code) {
    const presenceRef = activePresenceRef;
    try { await onDisconnect(presenceRef).cancel(); } catch { /* connection may already be closing */ }
    try { await remove(presenceRef); } catch { /* onDisconnect is the fallback */ }
    activePresenceRef = null;
    activePresenceRoomCode = null;
    activePresenceSessionKey = null;
  }
}
function handleRoomListenerError(code, error) {
  console.warn("SyncTube room listener error", error);
  if (activeRoomCode !== code) return;
  if (String(error?.code || "").toUpperCase().includes("PERMISSION_DENIED")) {
    const ownerLeftClosure = ownerOfflineRoomCode === code;
    clearLastRoom();
    cleanupRoomListeners();
    clearOwnerOfflineTimer();
    void removePresenceSession(code).finally(async () => {
      try { await remove(ref(db, `rooms/${code}/participants/${currentUser.uid}`)); } catch { /* access may already be revoked */ }
      if (activeRoomCode === code) resetRoomUi();
      toast(ownerLeftClosure ? "The room closed because its owner left." : "Your access to this room has ended.");
    });
  } else {
    toast(`Room connection issue: ${error?.message || "Check your connection."}`);
  }
}
async function enterRoom(code) {
  cleanupRoomListeners();
  sharedPlayback = null;
  latestOwnerPresence = {};
  const base = `rooms/${code}`;
  const metaSnap = await get(ref(db, `${base}/meta`));
  const nextRoomMeta = metaSnap.val() || null;
  if (!nextRoomMeta || (nextRoomMeta.status && nextRoomMeta.status !== "active" && !(nextRoomMeta.status === "scheduled" && nextRoomMeta.ownerUid === currentUser.uid))) throw new Error("This room has closed or is no longer available.");

  // A session per tab means closing one tab does not mark another as offline.
  const sessionKey = push(ref(db, `${base}/presence/${currentUser.uid}`)).key;
  if (!sessionKey) throw new Error("Could not create a presence session. Try again.");
  const presenceRef = ref(db, `${base}/presence/${currentUser.uid}/${sessionKey}`);
  activePresenceRef = presenceRef;
  activePresenceRoomCode = code;
  activePresenceSessionKey = sessionKey;
  await onDisconnect(presenceRef).remove();
  await set(presenceRef, { name: userName(), online: true, seenAt: serverTimestamp() });

  // Clear an expired marker before this owner publishes a fresh presence session.
  if (nextRoomMeta.ownerUid === currentUser.uid) {
    await runTransaction(ref(db, `${base}/meta`), (current) => {
      if (!current || current.ownerUid !== currentUser.uid || current.status !== "active" || !current.ownerOfflineAt) return current;
      const next = { ...current }; delete next.ownerOfflineAt; return next;
    });
    const ownerRef = ref(db, `${base}/ownerPresence/${sessionKey}`);
    activeOwnerPresenceRef = ownerRef;
    activeOwnerPresenceRoomCode = code;
    await onDisconnect(ownerRef).remove();
    await set(ownerRef, { online: true, seenAt: serverTimestamp() });
  }

  activeRoomCode = code;
  setAmbientMusicRoomState(true);
  roomMeta = nextRoomMeta;
  document.body.classList.toggle("chatting-room-active",nextRoomMeta.roomType==="chatting");
  roomUnsubs.push(onValue(ref(db, `${base}/meta`), (snap) => {
    roomMeta = snap.val() || null;
    if (!roomMeta || roomMeta.status === "closed") {
      const ownerLeftClosure = ownerOfflineRoomCode === code || Boolean(roomMeta?.closedAt);
      const closedOwnerUid = roomMeta?.ownerUid || "";
      const closedOwnerSlot = roomMeta?.ownedSlot || "";
      clearLastRoom(); cleanupRoomListeners(); clearOwnerOfflineTimer();
      void removePresenceSession(code).finally(async () => {
        if (closedOwnerUid && closedOwnerSlot) { try { await remove(ref(db, `ownedRooms/${closedOwnerUid}/${closedOwnerSlot}`)); } catch { /* The owner slot can be cleaned by the room owner later. */ } }
        try { await remove(ref(db, `rooms/${code}/participants/${currentUser.uid}`)); } catch { /* Room closure may already have removed this path. */ }
        try { await remove(ref(db, `memberRooms/${currentUser.uid}/${code}`)); } catch { /* The account may not have an index entry. */ }
        if (activeRoomCode === code) resetRoomUi();
      });
      toast(ownerLeftClosure ? "The room closed after its owner left." : "This room is no longer available.");
      return;
    }
    renderRoomMeta();
    syncOwnerOfflineState(code);
  }, (error) => handleRoomListenerError(code, error)));

  // Wait for the first playback snapshot before applying room state.
  try {
    await new Promise((resolve, reject) => {
      let initialSnapshot = true;
      let settled = false;
      let unsubscribe = null;
      let timeoutId = null;
      const fail = (error) => {
        if (settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        if (unsubscribe) {
          unsubscribe();
          const index = roomUnsubs.indexOf(unsubscribe);
          if (index >= 0) roomUnsubs.splice(index, 1);
        }
        reject(error);
      };
      timeoutId = window.setTimeout(() => fail(new Error("Timed out while loading room playback. Check your connection and retry.")), 15000);
      unsubscribe = onValue(ref(db, `${base}/playback`), (snap) => {
        sharedPlayback = snap.val() || null;
        if (hasPlaylistPlayback(sharedPlayback)) applyRemotePlayback(sharedPlayback);
        else if (playerReady) {
          showPlayerEmpty(true);
          $("#playingTitle").textContent = "Waiting for the host";
          $("#playingChannel").textContent = "The host has not started a video yet";
          $("#playingModeLabel").textContent = "SHARED ROOM PLAYBACK";
          showQueueMessage("No shared playlist yet", roomIsHost() ? "Load a YouTube playlist or add videos to the room." : "The host has not added a playlist yet.");
        }
        if (initialSnapshot) {
          initialSnapshot = false;
          settled = true;
          window.clearTimeout(timeoutId);
          resolve();
        }
      }, (error) => {
        if (!settled) fail(error);
        else handleRoomListenerError(code, error);
      });
      roomUnsubs.push(unsubscribe);
    });
  } catch (error) {
    cleanupRoomListeners();
    await removePresenceSession(code);
    if (activeRoomCode === code) resetRoomUi();
    throw error;
  }

  roomUnsubs.push(onValue(ref(db, `${base}/participants`), (snap) => {
    renderParticipants(snap.val() || {});
    syncOwnerOfflineState(code);
  }, (error) => handleRoomListenerError(code, error)));
  roomUnsubs.push(onValue(ref(db, `${base}/presence`), (snap) => {
    renderPresence(snap.val() || {});
    syncOwnerOfflineState(code);
  }, (error) => handleRoomListenerError(code, error)));
  roomUnsubs.push(onValue(ref(db, `${base}/ownerPresence`), (snap) => {
    latestOwnerPresence = snap.val() || {};
    syncOwnerOfflineState(code);
  }, (error) => handleRoomListenerError(code, error)));
  const roomMessageWindow=nextRoomMeta.roomType==="chatting"?50:20;
  roomUnsubs.push(onValue(query(ref(db,`${base}/chat`),limitToLast(roomMessageWindow)),snap=>renderChat(snap.val()||{}),error=>handleRoomListenerError(code,error)));
  if (roomIsHost() && nextRoomMeta.visibility === "private") {
    roomUnsubs.push(onValue(ref(db, `${base}/access`), (snap) => renderPrivateRoomAccess(snap.val() || {}), (error) => toast(`Private room access could not be loaded: ${error.message}`)));
  }

  renderRoomMeta();
  updateHostControls();
  $("#roomEmpty").classList.add("hidden");
  $("#roomActive").classList.remove("hidden");
  updateRoomPageAvailability();
  renderRoomDirectory();
  $("#roomChip").classList.add("active");
  $("#roomChipText").textContent=nextRoomMeta.status==="scheduled"?"Scheduled room":nextRoomMeta.roomType==="chatting"?"Chatting room":nextRoomMeta.visibility==="public"?"Public room":"Private room";
  $("#roomStatus").classList.add("active");
  $("#roomStatus").innerHTML = nextRoomMeta.status === "scheduled" ? "<i></i> SCHEDULED" : "<i></i> LIVE";
  $("#roomFootPrivacy").textContent = nextRoomMeta.visibility === "public" ? "Anyone signed in can join" : "Only invited accounts can join";
  if (playerReady && hasPlaylistPlayback(sharedPlayback)) applyRemotePlayback(sharedPlayback);
  saveLastRoom(code);
  importIncomingShare();
  toast(`Joined ${nextRoomMeta.visibility} room`);
}


async function createRoom(name,visibility="private",invitedUids=[],roomType="live",scheduledAt=null){
  if(!activeMember())throw new Error("Sign in before creating a room.");
  if(roomActionBusy)throw new Error("A room action is already in progress. Please wait.");
  const roomVisibility=visibility==="public"?"public":"private",roomKind=["live","chatting","scheduled"].includes(roomType)?roomType:"live",scheduledTime=Number(scheduledAt)||0;
  if(roomKind==="scheduled"&&(!scheduledTime||scheduledTime<=Date.now()+serverTimeOffset))throw new Error("Choose a future start time for the scheduled room.");
  const roomName = String(name || "The Watch Lounge").trim().replace(/\s+/g, " ").slice(0, 40) || "The Watch Lounge";
  const inviteIds = roomVisibility === "private"
    ? [...new Set(invitedUids.map((uid) => String(uid).trim()).filter(Boolean))].filter((uid) => uid !== currentUser.uid)
    : [];

  if (inviteIds.length > 30) throw new Error("A private room can start with up to 30 invited accounts.");
  for (const uid of inviteIds) {
    if (!/^[A-Za-z0-9_-]{10,128}$/.test(uid) || !latestMemberDirectory?.[uid]) {
      throw new Error("Choose only accounts shown in the approved member list.");
    }
  }

  roomActionBusy = true;
  setRoomControlsBusy(true);
  const code = makeRoomCode(); // Internal room identifier; never displayed or shared as a join code.
  let metaCreated = false;
  let ownedRoomReserved = false;
  let ownedSlotName = "";
  let participantAdded = false;
  let playbackCreated = false;
  const accessAdded = [];
  const indexAdded = [];
  const createdAt = Date.now();
  const entry = {
    roomId: code,
    name: roomName,
    ownerUid: currentUser.uid,
    ownerName: userName(),
    createdAt,
    visibility: roomVisibility, roomType:roomKind, status:roomKind==="scheduled"?"scheduled":"active",
    ...(roomKind==="scheduled"?{scheduledAt:scheduledTime}:{})
  };

  try {
    const fixedSlots=["slot1","slot2","slot3"];
    for (const slotName of fixedSlots) {
      const reservation=await runTransaction(ref(db,`ownedRooms/${currentUser.uid}/${slotName}`),current=>{
        if(current===null || current===code) return code;
        return;
      });
      if(reservation.committed && reservation.snapshot.val()===code){ownedSlotName=slotName;break;}
    }
    if(!ownedSlotName && hasStaffPrivileges()){
      const extraSlot=`extra_${code}`;
      const reservation=await runTransaction(ref(db,`ownedRooms/${currentUser.uid}/${extraSlot}`),current=>{
        if(current===null || current===code) return code;
        return;
      });
      if(reservation.committed && reservation.snapshot.val()===code) ownedSlotName=extraSlot;
    }
    if(!ownedSlotName)throw new Error("Regular accounts can create or own up to 3 rooms. Delete one before creating another.");
    ownedRoomReserved=true;
    entry.ownedSlot=ownedSlotName;

    if(activeRoomCode&&roomKind!=="scheduled")await leaveRoom(false);

    await set(ref(db, `rooms/${code}/meta`), {
      ownerUid: currentUser.uid,
      ownerName: userName(),
      name: roomName,
      createdAt: serverTimestamp(),
      visibility: roomVisibility, status:roomKind==="scheduled"?"scheduled":"active", roomType:roomKind, ownedSlot:ownedSlotName,
      ...(roomKind==="scheduled"?{scheduledAt:scheduledTime}:{})
    });
    metaCreated = true;

    await set(ref(db, `memberRooms/${currentUser.uid}/${code}`), entry);
    indexAdded.push(currentUser.uid);

    if (roomVisibility === "private") {
      for (const uid of inviteIds) {
        await set(ref(db, `rooms/${code}/access/${uid}`), true);
        accessAdded.push(uid);
        await set(ref(db, `memberRooms/${uid}/${code}`), entry);
        indexAdded.push(uid);
      }
    }

    await set(ref(db, `rooms/${code}/participants/${currentUser.uid}`), true);
    participantAdded = true;

    await set(ref(db, `rooms/${code}/playback`), {
      provider: "youtube",
      videoId: "",
      videoTitle: "",
      channelTitle: "",
      playlistId: "",
      queueIds: "",
      playlistIndex: 0,
      state: "paused",
      positionSec: 0,
      updatedAt: serverTimestamp(),
      updatedBy: currentUser.uid
    });
    playbackCreated = true;

    if (roomVisibility === "public") {
      await set(ref(db, `publicRooms/${code}`), entry);
    }

    await enterRoom(code);
    navigateAppView("watch");
    toast(roomKind==="scheduled"?"Scheduled room created. It will stay until you delete it.":`${roomVisibility==="public"?"Public":"Private"} room created`);
  } catch (error) {
    // Roll back only the paths created by this attempt; production data is untouched.
    if (playbackCreated) { try { await remove(ref(db, `rooms/${code}/playback`)); } catch {} }
    if (participantAdded) { try { await remove(ref(db, `rooms/${code}/participants/${currentUser.uid}`)); } catch {} }
    if (roomVisibility === "public") { try { await remove(ref(db, `publicRooms/${code}`)); } catch {} }
    for (const uid of indexAdded) { try { await remove(ref(db, `memberRooms/${uid}/${code}`)); } catch {} }
    for (const uid of accessAdded) { try { await remove(ref(db, `rooms/${code}/access/${uid}`)); } catch {} }
    if (metaCreated) { try { await remove(ref(db, `rooms/${code}/meta`)); } catch {} }
    if (ownedRoomReserved && ownedSlotName) { try { await remove(ref(db, `ownedRooms/${currentUser.uid}/${ownedSlotName}`)); } catch {} }
    throw error;
  } finally {
    roomActionBusy = false;
    setRoomControlsBusy(false);
  }
}


async function joinRoom(roomIdValue) {
  if (!activeMember()) throw new Error("Sign in before joining a room.");
  if (roomActionBusy) throw new Error("A room action is already in progress. Please wait.");
  const code = String(roomIdValue || "").trim();
  if (!/^(?:[A-Z0-9]{6}|[A-Z0-9]{8})$/.test(code)) throw new Error("That older room code is not valid. Open a room from New Rooms or My Rooms.");

  roomActionBusy = true;
  setRoomControlsBusy(true);
  let participantAdded = false;
  try {
    const metaSnap = await get(ref(db, `rooms/${code}/meta`));
    if (!metaSnap.exists()) throw new Error("This room has closed or is no longer available.");
    let meta=metaSnap.val();
    if(meta.status==="scheduled"){
      const scheduledTime=Number(meta.scheduledAt)||0,now=Date.now()+serverTimeOffset;
      if(!scheduledTime)throw new Error("This scheduled room has no valid start time.");
      if(now<scheduledTime&&meta.ownerUid!==currentUser.uid)throw new Error(`This room opens ${new Date(scheduledTime).toLocaleString()}.`);
      if(now>=scheduledTime){
        const activation=await runTransaction(ref(db,`rooms/${code}/meta`),current=>{
          if(!current||current.status!=="scheduled"||Number(current.scheduledAt)>Date.now()+serverTimeOffset)return;
          return {...current,status:"active"};
        });
        if(activation.committed)meta=activation.snapshot.val();else{const fresh=await get(ref(db,`rooms/${code}/meta`));meta=fresh.val()||meta;}
      }
    }
    if(meta.status!=="active"&&!(meta.status==="scheduled"&&meta.ownerUid===currentUser.uid))throw new Error("This room is not open yet or has already closed.");

    if (meta.visibility === "private" && meta.ownerUid !== currentUser.uid) {
      const accessSnap = await get(ref(db, `rooms/${code}/access/${currentUser.uid}`));
      if (!accessSnap.exists() || accessSnap.val() !== true) {
        throw new Error("This is a private room. Ask the owner to add your account.");
      }
    }
    if (activeRoomCode === code) {
      toast("You're already in this room.");
      return;
    }
    if (activeRoomCode) await leaveRoom(false);

    await set(ref(db, `rooms/${code}/participants/${currentUser.uid}`), true);
    participantAdded = true;
    await set(ref(db, `memberRooms/${currentUser.uid}/${code}`), roomDirectoryEntry(code, meta));
    await enterRoom(code);
    navigateAppView("watch");
  } catch (error) {
    if (activeRoomCode === code) cleanupRoomListeners();
    await removePresenceSession(code);
    if (participantAdded) {
      try { await remove(ref(db, `rooms/${code}/participants/${currentUser.uid}`)); }
      catch { /* The room may have been deleted while joining. */ }
    }
    if (activeRoomCode === code) resetRoomUi();
    throw error;
  } finally {
    roomActionBusy = false;
    setRoomControlsBusy(false);
  }
}


function hasAnyOnlinePresence(presence) {
  return Object.values(presence || {}).some((userPresence) => {
    if (!userPresence || typeof userPresence !== "object") return false;
    if (userPresence.online === true) return true; // legacy flat session
    return Object.values(userPresence).some((session) => session && typeof session === "object" && session.online === true);
  });
}

async function leaveRoom(showToast = true) {
  if (!activeRoomCode) return;
  if (leaveRoomInFlight) return leaveRoomInFlight;
  const pendingLeave = performLeaveRoom(showToast);
  leaveRoomInFlight = pendingLeave;
  try { await pendingLeave; }
  finally { if (leaveRoomInFlight === pendingLeave) leaveRoomInFlight = null; }
}
async function performLeaveRoom(showToast = true) {
  if (!activeRoomCode) return;
  const oldCode = activeRoomCode;
  const oldRoomMeta = roomMeta;
  const oldVisibility = oldRoomMeta?.visibility;
  clearLastRoom();
  cleanupRoomListeners();
  await removePresenceSession(oldCode);

  let membershipRemoved = true;
  let anotherTabIsPresent = false;
  let roomClosed = false;
  try {
    // One room-level read checks both this account's other tabs and whether anyone remains.
    const presenceSnap = await get(ref(db, `rooms/${oldCode}/presence`));
    const presence = presenceSnap.val() || {};
    const ownPresence = presence[currentUser.uid];
    if (ownPresence && typeof ownPresence === "object") {
      if (ownPresence.online === true) anotherTabIsPresent = true;
      else anotherTabIsPresent = Object.values(ownPresence).some((session) => session && typeof session === "object" && session.online === true);
    }

    // The last participant closes an empty room immediately instead of leaving an orphan.
    // The RTDB rule independently confirms both presence and owner-presence are empty.
    if (!hasAnyOnlinePresence(presence) && oldRoomMeta?.status === "active" && oldRoomMeta?.roomType !== "scheduled") {
      try {
        const closeResult = await runTransaction(ref(db, `rooms/${oldCode}/meta`), (current) => {
          if (!current || current.status !== "active") return;
          return { ...current, status: "closed", closedAt: Date.now() + serverTimeOffset };
        });
        roomClosed = closeResult.committed;
      } catch (error) {
        console.warn("Last-member room closure was not permitted; the owner-offline timer may still close it.", error);
      }
    }

    if (roomClosed) {
      const cleanup = {};
      if (oldVisibility === "public") cleanup[`publicRooms/${oldCode}`] = null;
      cleanup[`memberRooms/${currentUser.uid}/${oldCode}`] = null;
      try { await update(ref(db), cleanup); }
      catch (error) { console.warn("Room closed, but its discovery index needs cleanup.", error); }
      if (oldRoomMeta?.ownerUid && oldRoomMeta?.ownedSlot) { try { await remove(ref(db, `ownedRooms/${oldRoomMeta.ownerUid}/${oldRoomMeta.ownedSlot}`)); } catch (error) { console.warn("Closed room ownership slot needs cleanup.", error); } }
    }
  } catch (error) {
    membershipRemoved = false;
    console.warn("Could not verify room presence; keeping membership to avoid disconnecting another tab.", error);
  }

  if (membershipRemoved && !anotherTabIsPresent) {
    try { await remove(ref(db, `rooms/${oldCode}/participants/${currentUser.uid}`)); }
    catch (error) { membershipRemoved = false; console.warn("Could not revoke participant record; check the room rules.", error); }
    if ((oldVisibility === "public" && !(oldRoomMeta?.roomType === "scheduled" && oldRoomMeta?.ownerUid === currentUser.uid)) || roomClosed) {
      try { await remove(ref(db, `memberRooms/${currentUser.uid}/${oldCode}`)); } catch { /* The room may have closed. */ }
    }
  }
  resetRoomUi();
  if (showToast) {
    if (roomClosed) toast("Everyone has left. This room is now closed.");
    else if (anotherTabIsPresent) toast(`Closed this tab. Another tab is still in room ${oldCode}.`);
    else toast(membershipRemoved ? `Left room ${oldCode}` : "Left locally. Room membership was kept because its status could not be verified.");
  }
}

function renderRoomMeta() {
  if (!activeRoomCode) return;
  $("#roomTitle").textContent = roomMeta?.name || "Watch room";
  updateHomeCurrentRoom();
  const messagesTitle = $("#messagesRoomTitle");
  const messagesSubtitle = $("#messagesRoomSubtitle");
  if (messagesTitle) messagesTitle.textContent = roomMeta?.name || "Your room chat";
  if (messagesSubtitle) messagesSubtitle.textContent = activeRoomCode ? "Open your current watch-party conversation" : "Join a watch party to start chatting";
  $("#roomVisibilityLabel").textContent=`${(roomMeta?.roomType||"live").toUpperCase()} · ${roomMeta?.visibility==="public"?"PUBLIC ROOM":"PRIVATE ROOM"}`;
  $("#roomStatus").classList.add("active");$("#roomStatus").innerHTML=roomMeta?.status==="scheduled"?"<i></i> SCHEDULED":"<i></i> LIVE";
  $("#deleteScheduledRoomBtn")?.classList.toggle("hidden",!(roomMeta?.roomType==="scheduled"&&(roomIsHost()||hasStaffPrivileges())));
  $("#roomRoleValue").textContent = roomIsHost() ? "HOST" : "MEMBER";
  const accessCard = $("#roomAccessCard");
  if (accessCard) accessCard.classList.toggle("hidden", !(roomIsHost() && roomMeta?.visibility === "private"));
  updateHostControls();
}

let latestParticipants = {}, latestPresence = {};
function renderParticipants(participants) {
  latestParticipants = participants || {};
  const count = Object.keys(latestParticipants).length;
  $("#memberCount").textContent = String(count);
  $("#onlineCount").textContent = String(Object.keys(latestParticipants).filter((uid) => presenceSessions(uid).some((session) => session.online === true)).length);
  renderPeople();
}
function presenceSessions(uid) {
  const value = latestPresence[uid];
  if (!value) return [];
  // Support old presence/{uid} records while new clients use presence/{uid}/{sessionId}.
  if (typeof value === "object" && typeof value.online === "boolean") return [value];
  return Object.values(value).filter((session) => session && typeof session === "object");
}
function bestPresence(uid) {
  return presenceSessions(uid).sort((a, b) => Number(b.seenAt || 0) - Number(a.seenAt || 0))[0] || null;
}
function renderPresence(presence) {
  latestPresence = presence || {};
  const onlineUsers = Object.keys(latestParticipants).filter((uid) => presenceSessions(uid).some((session) => session.online === true)).length;
  $("#onlineCount").textContent = String(onlineUsers);
  renderPeople();
}
function renderPeople() {
  const node = $("#roomPeople"); node.replaceChildren();
  const entries = Object.keys(latestParticipants).slice(0, 16);
  if (!entries.length) return;
  entries.forEach((uid) => {
    const sessions = presenceSessions(uid);
    const online = sessions.some((session) => session.online === true);
    const presence = sessions.filter((session) => session.online === true).sort((a, b) => Number(b.seenAt || 0) - Number(a.seenAt || 0))[0] || bestPresence(uid);
    const pill = document.createElement("span"); pill.className = "person-pill";
    const dot = document.createElement("i");
    if (!online) dot.style.background = "#6d6a80";
    const name = document.createElement("span"); name.textContent = presence?.name || "Member";
    pill.append(dot, name); node.append(pill);
  });
}
function renderChat(messages) {
  const box = $("#chatMessages"); box.replaceChildren();
  const entries = Object.entries(messages).sort((a, b) => (a[1]?.createdAt || 0) - (b[1]?.createdAt || 0));
  if (!entries.length) { const placeholder = document.createElement("div"); placeholder.className = "chat-placeholder"; placeholder.textContent = "Say hello to the room."; box.append(placeholder); return; }
  entries.forEach(([, message]) => {
    const line = document.createElement("div"); line.className = "chat-message";
    const author = document.createElement("strong"); author.textContent = message.name || "Member";
    const body = document.createElement("span"); body.textContent = message.text || "";
    const time = document.createElement("time"); time.textContent = formatTime(message.createdAt);
    line.append(author, body, time); box.append(line);
  });
  box.scrollTop = box.scrollHeight;
}
function directMessagePath(otherUid) {
  const [firstUid, secondUid] = [currentUser.uid, otherUid].sort();
  return `directMessages/${firstUid}/${secondUid}/messages`;
}
function renderDmContacts() {
  const list = $("#dmContactList"); if (!list) return;
  const contacts = Object.entries(latestMemberDirectory || {}).filter(([uid, member]) => uid !== currentUser?.uid && member && typeof member.displayName === "string").sort((a,b) => a[1].displayName.localeCompare(b[1].displayName));
  list.replaceChildren();
  if (!contacts.length) { const empty = document.createElement("p"); empty.className = "dm-empty"; empty.textContent = "No other approved members yet."; list.append(empty); return; }
  contacts.forEach(([uid, member]) => {
    const button = document.createElement("button"); button.type = "button"; button.className = `dm-contact${activeDmUid === uid ? " active" : ""}`;
    const avatar = document.createElement("span"); avatar.className = "dm-contact-avatar"; avatar.textContent = initials(member.displayName);
    const copy = document.createElement("span"); copy.className = "dm-contact-copy";
    const name = document.createElement("strong"); name.textContent = member.displayName;
    const hint = document.createElement("small"); hint.textContent = "Private conversation";
    copy.append(name,hint); button.append(avatar,copy); button.addEventListener("click",()=>openDirectMessage(uid)); list.append(button);
  });
}
function renderDmMessages(messages) {
  const box = $("#dmMessages"); if (!box) return;
  const entries = Object.entries(messages || {}).sort((a,b)=>Number(a[1]?.createdAt||0)-Number(b[1]?.createdAt||0));
  box.replaceChildren();
  if (!entries.length) { const empty=document.createElement("p"); empty.className="dm-empty"; empty.textContent="No messages yet. Start the conversation."; box.append(empty); return; }
  entries.forEach(([,message])=>{
    const bubble=document.createElement("article"); bubble.className=`dm-message${message.uid===currentUser?.uid?" mine":""}`;
    const body=document.createElement("p"); body.textContent=message.text||"";
    const time=document.createElement("time"); time.textContent=formatTime(message.createdAt);
    bubble.append(body,time); box.append(bubble);
  });
  box.scrollTop=box.scrollHeight;
}
function openDirectMessage(otherUid) {
  if (!currentUser || !otherUid || otherUid===currentUser.uid) return;
  const member=latestMemberDirectory?.[otherUid];
  if (!member || typeof member.displayName!=="string") return toast("That member is not available for private messages.");
  if (dmUnsub) { dmUnsub(); dmUnsub=null; }
  activeDmUid=otherUid;
  $("#dmThreadName").textContent=member.displayName;
  $("#dmThreadHint").textContent="Private conversation · only you and this member";
  $("#dmInput").disabled=false; $("#dmForm button[type=submit]").disabled=false;
  renderDmContacts(); $("#dmMessages").textContent="Loading conversation…";
  dmUnsub=onValue(query(ref(db,directMessagePath(otherUid)),limitToLast(70)),snapshot=>renderDmMessages(snapshot.val()||{}),error=>{
    console.warn("Private conversation unavailable",error);
    $("#dmMessages").textContent="Private messages are not enabled yet. The owner must apply the updated Realtime Database rules.";
  });
}
bind("#dmForm","submit",async(event)=>{
  event.preventDefault(); if(!activeDmUid) return toast("Choose a member first.");
  const textValue=$("#dmInput").value.trim().slice(0,500); if(!textValue) return;
  if(Date.now()-lastDmSentAt<900) return toast("Please wait a moment before sending another message.");
  const sendButton=$("#dmForm button[type=submit]"); sendButton.disabled=true;
  try {
    const messageRef=push(ref(db,directMessagePath(activeDmUid)));
    await set(messageRef,{uid:currentUser.uid,name:userName(),text:textValue,createdAt:serverTimestamp()});
    lastDmSentAt=Date.now(); $("#dmInput").value="";
  } catch(error) { toast(`Private message was not sent: ${error.message}`); }
  finally { sendButton.disabled=!activeDmUid; }
});
bind("#chatForm", "submit", async (event) => {
  event.preventDefault();
  if (!activeRoomCode) return toast("Join a room before chatting");
  const textValue = $("#chatInput").value.trim().slice(0, 240);
  if (!textValue) return;
  const remaining = 1200 - (Date.now() - lastChatSentAt);
  if (remaining > 0) return toast("Please wait a moment before sending another message.");
  const sendButton = $("#chatForm button[type=submit]");
  sendButton.disabled = true;
  try {
    const messageRef = push(ref(db, `rooms/${activeRoomCode}/chat`));
    await set(messageRef, { uid: currentUser.uid, name: userName(), text: textValue, createdAt: serverTimestamp() });
    lastChatSentAt = Date.now();
    $("#chatInput").value = "";
  } catch (error) { toast(`Message was not sent: ${error.message}`); }
  finally { sendButton.disabled = false; }
});
bind("#leaveRoomBtn", "click", () => leaveRoom());
bind("#copyRoomCodeBtn", "click", async () => {
  try { await navigator.clipboard.writeText(activeRoomCode || ""); toast("Room code copied"); }
  catch { toast(`Room code: ${activeRoomCode}`); }
});

// Room modal actions.

let roomModalMode = "create";
function openRoomModal(mode = "create") {
  roomModalMode = mode === "legacy" ? "legacy" : "create";
  const legacy = roomModalMode === "legacy";
  $("#roomModalTitle").textContent = legacy ? "Open an older room" : "Create a room";
  $("#roomModalCopy").textContent = legacy
    ? "Room codes are kept only for older watch parties created before the new room directory."
    : "Choose a public room anyone approved can find, or invite selected approved accounts to a private room.";
  $("#roomNameWrap").classList.toggle("hidden", legacy);
  $("#roomNameInput").required = !legacy;
  $("#roomCodeInput").required = legacy;
  if(!legacy){$("#roomTypeSelect").value="live";$("#roomScheduleWrap")?.classList.add("hidden");}
  $("#roomVisibilityWrap").classList.toggle("hidden", legacy);
  $("#privateInviteWrap").classList.toggle("hidden", legacy || $("#roomVisibilitySelect").value !== "private");
  $("#roomCodeWrap").classList.toggle("hidden", !legacy);
  $("#roomModalSubmit").textContent = legacy ? "Open room" : "Create room";
  setMessage("#roomModalMessage", "");
  $("#roomModal").classList.remove("hidden");
  setTimeout(() => (legacy ? $("#roomCodeInput") : $("#roomNameInput")).focus(), 20);
}
function closeRoomModal() { $("#roomModal").classList.add("hidden"); }
bind("#createRoomBtn", "click", () => openRoomModal("create"));
bind("#joinRoomBtn", "click", () => navigateAppView("explore"));
bind("#roomJoinInline", "click", () => navigateAppView("explore"));
bind("#roomVisibilitySelect", "change", () => {
  $("#privateInviteWrap").classList.toggle("hidden", $("#roomVisibilitySelect").value !== "private" || $("#roomTypeSelect").value === "scheduled");
});
bind("#roomTypeSelect", "change", () => {
  const type=$("#roomTypeSelect").value,scheduled=type==="scheduled";
  $("#roomScheduleWrap")?.classList.toggle("hidden",!scheduled);
  $("#privateInviteWrap")?.classList.toggle("hidden",scheduled||$("#roomVisibilitySelect").value!=="private");
  $("#roomModalCopy").textContent=scheduled?"Choose when this room opens. It remains available until you delete it.":type==="chatting"?"A text-first room with a 50-message view. It closes when everyone leaves.":"A temporary watch room that closes when the last viewer leaves.";
});
bind("#deleteScheduledRoomBtn","click",async()=>{if(!activeRoomCode||roomMeta?.roomType!=="scheduled"||(!roomIsHost()&&!hasStaffPrivileges()))return;try{await deleteScheduledRoom(activeRoomCode,roomMeta);}catch(error){toast(error.message||"Could not delete this scheduled room.");}});

bind("#roomAccessForm", "submit", async (event) => {
  event.preventDefault();
  const select = $("#roomAccessMemberSelect");
  const button = $("#roomAccessForm button[type=submit]");
  setBusy(button, true, "Inviting…");
  try {
    await addPrivateRoomMember(select.value);
    select.value = "";
    toast("Approved account invited to this private room.");
  } catch (error) { toast(error.message || "Could not invite this account."); }
  finally { setBusy(button, false); }
});
$$("[data-close-modal]").forEach((button) => button.addEventListener("click", closeRoomModal));
bind("#roomModal", "click", (event) => { if (event.target === $("#roomModal")) closeRoomModal(); });
bind("#roomModalForm", "submit", async (event) => {
  event.preventDefault();
  const button = $("#roomModalSubmit"); setBusy(button, true);
  try {
    if (roomModalMode === "legacy") await joinRoom($("#roomCodeInput").value.trim().toUpperCase());
    else {
      const invited = $$("#privateInvitePicker input[type=checkbox]:checked").map((input) => input.value);
      const roomType=$("#roomTypeSelect")?.value||"live";
      const scheduledAt=roomType==="scheduled"?new Date($("#roomScheduleInput").value).getTime():null;
      await createRoom($("#roomNameInput").value.trim(),$("#roomVisibilitySelect").value,invited,roomType,scheduledAt);
    }
    closeRoomModal();
  } catch (error) { setMessage("#roomModalMessage", error.message || "Room action failed.", "error"); }
  finally { setBusy(button, false); }
});

// Mobile navigation and player settings.
function scrollToSection(id) {
  const target = document.getElementById(id);
  if (!target) return;
  target.scrollIntoView({ behavior: "smooth", block: "start" });
  $$(".bottom-nav-item").forEach((item) => item.classList.toggle("active", item.dataset.scrollTarget === id));
  $$(".category-chip").forEach((item) => item.classList.toggle("active", item.dataset.scrollTarget === id));
}
$$('[data-scroll-target]').forEach((button) => button.addEventListener("click", () => scrollToSection(button.dataset.scrollTarget)));
bind("#mobileCreateRoomBtn", "click", () => openRoomModal("create"));

function openPlayerSettings() {
  settingsReturnFocus = document.activeElement;
  if (document.body.classList.contains("player-fullscreen-active")) revealFullscreenControls();
  $("#settingsHostHint").textContent = roomIsHost()
    ? "You control shared play, pause, video selection and seeking. Speed and volume remain personal settings."
    : "The room host controls shared play, pause, video selection and seeking. Speed and volume remain personal settings.";
  syncPlayerSettingsControls();
  $("#playerSettingsSheet").classList.remove("hidden");
  document.body.classList.add("sheet-open");
  $("#closePlayerSettingsBtn").focus();
}
function applyLocalPlayerPreferences() {
  if (!playerReady || !ytPlayer) return;
  try {
    const rates = ytPlayer.getAvailablePlaybackRates?.() || [1];
    const requested = Number(localPlayerPrefs.speed) || 1;
    const supported = rates.some((rate) => Math.abs(Number(rate) - requested) < 0.001);
    ytPlayer.setPlaybackRate(supported ? requested : 1);
    ytPlayer.setVolume(Math.round(localPlayerPrefs.volume));
    if (localPlayerPrefs.muted) ytPlayer.mute(); else ytPlayer.unMute();
    const captionOptions = ytPlayer.getOptions?.("captions") || [];
    if (captionOptions.includes("fontSize")) ytPlayer.setOption("captions", "fontSize", localPlayerPrefs.captionSize);
  } catch (error) {
    console.warn("[SyncTube] Could not apply local player preferences:", error);
  }
  syncPlayerSettingsControls();
}
function syncPlayerSettingsControls() {
  const speedSelect = $("#playerSpeedSelect");
  const volumeRange = $("#playerVolumeRange");
  const muteButton = $("#playerMuteBtn");
  const captionSelect = $("#playerCaptionSizeSelect");
  if (!speedSelect || !volumeRange || !muteButton || !captionSelect) return;
  const ready = Boolean(playerReady && ytPlayer);
  let hasMedia = false;
  let rates = [1], actualSpeed = 1, actualVolume = localPlayerPrefs.volume, muted = localPlayerPrefs.muted;
  let captionOptions = [], actualCaptionSize = localPlayerPrefs.captionSize;
  try {
    hasMedia = ready && !currentInstagramUrl && safePlayerState() >= 0 && Number(ytPlayer.getDuration?.() || 0) > 0;
    rates = hasMedia ? (ytPlayer.getAvailablePlaybackRates?.() || [1]) : [1];
    if (ready && !currentInstagramUrl) {
      captionOptions = ytPlayer.getOptions?.("captions") || [];
      if (captionOptions.includes("fontSize")) {
        const currentCaptionSize = Number(ytPlayer.getOption?.("captions", "fontSize"));
        if (Number.isFinite(currentCaptionSize)) actualCaptionSize = Math.max(-1, Math.min(3, Math.round(currentCaptionSize)));
      }
    }
    if (ready) {
      actualSpeed = Number(ytPlayer.getPlaybackRate?.() || 1);
      actualVolume = Number(ytPlayer.getVolume?.() ?? localPlayerPrefs.volume);
      muted = Boolean(ytPlayer.isMuted?.());
    }
  } catch {}
  speedSelect.replaceChildren();
  rates.forEach((rate) => {
    const option = document.createElement("option");
    option.value = String(rate);
    option.textContent = Math.abs(Number(rate) - 1) < 0.001 ? "1× · Normal" : `${rate}×`;
    speedSelect.append(option);
  });
  const isRateAvailable = rates.some((rate) => Math.abs(Number(rate) - actualSpeed) < 0.001);
  speedSelect.value = String(isRateAvailable ? actualSpeed : 1);
  speedSelect.disabled = !hasMedia || rates.length <= 1;
  $("#playerSpeedValue").textContent = `${Number(speedSelect.value || 1)}×`;
  $("#playerSpeedHint").textContent = currentInstagramUrl
    ? "Instagram provides its own playback controls inside the post."
    : !hasMedia
      ? "Load a YouTube video to enable speed controls."
    : rates.length <= 1
      ? "This video only supports normal speed."
      : "Choose one of the playback rates offered by YouTube for this video.";
  volumeRange.disabled = !ready || Boolean(currentInstagramUrl);
  muteButton.disabled = !ready || Boolean(currentInstagramUrl);
  volumeRange.value = String(Math.max(0, Math.min(100, Math.round(actualVolume))));
  $("#playerVolumeValue").textContent = `${Math.round(actualVolume)}%`;
  muteButton.textContent = muted ? "Unmute" : "Mute";
  muteButton.setAttribute("aria-pressed", String(muted));
  const captionSupported = ready && !currentInstagramUrl && captionOptions.includes("fontSize");
  captionSelect.disabled = !captionSupported;
  captionSelect.value = String(actualCaptionSize);
  $("#playerCaptionHint").textContent = currentInstagramUrl
    ? "Instagram provides its own playback and subtitle controls."
    : captionSupported
      ? "Subtitle text size is controlled by YouTube."
      : "This video has not exposed caption-size controls in the embedded player.";
}
bind("#playerSpeedSelect", "change", (event) => {
  if (!playerReady || !ytPlayer) return;
  const rate = Number(event.target.value);
  if (!Number.isFinite(rate) || rate <= 0) return;
  try {
    ytPlayer.setPlaybackRate(rate);
    localPlayerPrefs.speed = rate;
    saveLocalPlayerPrefs();
    window.setTimeout(() => {
      syncPlayerSettingsControls();
      const actual = Number(ytPlayer.getPlaybackRate?.() || 1);
      if (Math.abs(actual - rate) > 0.001) {
        localPlayerPrefs.speed = actual;
        saveLocalPlayerPrefs();
        toast(`This video supports ${actual}×, not ${rate}×.`);
      }
    }, 450);
  } catch (error) { toast(`Speed could not be changed: ${error.message}`); }
});
bind("#playerVolumeRange", "input", (event) => {
  if (!playerReady || !ytPlayer) return;
  const volume = Math.max(0, Math.min(100, Number(event.target.value)));
  try {
    ytPlayer.setVolume(volume);
    if (volume > 0 && ytPlayer.isMuted?.()) ytPlayer.unMute();
    localPlayerPrefs.volume = volume;
    localPlayerPrefs.muted = volume === 0;
    saveLocalPlayerPrefs();
    $("#playerVolumeValue").textContent = `${volume}%`;
    $("#playerMuteBtn").textContent = volume === 0 ? "Unmute" : "Mute";
  } catch (error) { toast(`Volume could not be changed: ${error.message}`); }
});
bind("#playerMuteBtn", "click", () => {
  if (!playerReady || !ytPlayer) return;
  try {
    if (ytPlayer.isMuted?.()) {
      ytPlayer.unMute();
      if (Number(ytPlayer.getVolume?.() || 0) === 0) ytPlayer.setVolume(Math.max(35, localPlayerPrefs.volume));
      localPlayerPrefs.muted = false;
    } else {
      ytPlayer.mute();
      localPlayerPrefs.muted = true;
    }
    saveLocalPlayerPrefs();
    syncPlayerSettingsControls();
  } catch (error) { toast(`Mute setting could not be changed: ${error.message}`); }
});
bind("#playerCaptionSizeSelect", "change", (event) => {
  if (!playerReady || !ytPlayer || currentInstagramUrl) return;
  const captionOptions = ytPlayer.getOptions?.("captions") || [];
  if (!captionOptions.includes("fontSize")) return toast("This video has not exposed caption-size controls.");
  const size = Math.max(-1, Math.min(3, Math.round(Number(event.target.value))));
  try {
    ytPlayer.setOption("captions", "fontSize", size);
    localPlayerPrefs.captionSize = size;
    saveLocalPlayerPrefs();
    syncPlayerSettingsControls();
  } catch (error) { toast(`Subtitle size could not be changed: ${error.message}`); }
});
function closePlayerSettings() {
  $("#playerSettingsSheet").classList.add("hidden");
  if ($("#accountSheet").classList.contains("hidden")) document.body.classList.remove("sheet-open");
  if (document.body.classList.contains("player-fullscreen-active")) revealFullscreenControls();
  settingsReturnFocus?.focus?.();
  settingsReturnFocus = null;
}
function openAccountSheet() {
  accountReturnFocus = document.activeElement;
  $("#accountDisplayName").textContent = userName();
  $("#accountEmail").textContent = currentUser?.email || "Signed-in account";
  $("#accountRole").textContent = isOwner ? "Owner" : activeMember() ? "Approved member" : "Guest";
  $("#accountSheet").classList.remove("hidden");
  document.body.classList.add("sheet-open");
  $("#closeAccountSheetBtn").focus();
}
function closeAccountSheet() {
  $("#accountSheet").classList.add("hidden");
  if ($("#playerSettingsSheet").classList.contains("hidden")) document.body.classList.remove("sheet-open");
  accountReturnFocus?.focus?.();
  accountReturnFocus = null;
}

function getCurrentVideoRatingKey() {
  if (currentInstagramUrl) return `instagram:${currentInstagramUrl}`;
  if (currentVideoId) return `youtube:${currentVideoId}`;
  if (currentPlaylistId) return `youtube-playlist:${currentPlaylistId}`;
  return "";
}
function renderVideoRating(value) {
  currentVideoRating = Math.max(0, Math.min(5, Math.round(Number(value) || 0)));
  const stars = $("#videoRatingStars");
  if (!stars) return;
  stars.querySelectorAll("button[data-rating]").forEach((button) => {
    const rating = Number(button.dataset.rating);
    const selected = rating <= currentVideoRating;
    button.textContent = selected ? "★" : "☆";
    button.classList.toggle("selected", selected);
    button.setAttribute("aria-pressed", String(rating === currentVideoRating));
  });
  $("#videoRatingLabel").textContent = currentVideoRating
    ? `${currentVideoRating} out of 5 stars`
    : "Tap a star to rate.";
  $("#saveVideoRatingBtn").disabled = currentVideoRating < 1;
}
function openVideoRatingSheet() {
  const key = getCurrentVideoRatingKey();
  if (!key) return toast("Load a video before rating it.");
  currentVideoRatingKey = key;
  let saved = 0;
  try { saved = Number(localStorage.getItem(`synctube-rating:${encodeURIComponent(key)}`) || 0); } catch {}
  pendingVideoRating = Math.max(0, Math.min(5, Math.round(saved)));
  renderVideoRating(pendingVideoRating);
  $("#videoRatingMediaTitle").textContent = currentVideoMeta?.title || (currentInstagramUrl ? "Instagram post" : "Shared video");
  $("#videoRatingSheet").classList.remove("hidden");
  document.body.classList.add("sheet-open");
  $("#closeVideoRatingBtn").focus();
}
function closeVideoRatingSheet() {
  $("#videoRatingSheet").classList.add("hidden");
  if ($("#playerSettingsSheet").classList.contains("hidden") && $("#accountSheet").classList.contains("hidden")) document.body.classList.remove("sheet-open");
}
bind("#rateCurrentVideoBtn", "click", openVideoRatingSheet);
bind("#closeVideoRatingBtn", "click", closeVideoRatingSheet);
bind("#videoRatingSheet", "click", (event) => { if (event.target === $("#videoRatingSheet")) closeVideoRatingSheet(); });
$("#videoRatingStars")?.querySelectorAll("button[data-rating]").forEach((button) => {
  button.addEventListener("click", () => {
    pendingVideoRating = Number(button.dataset.rating);
    renderVideoRating(pendingVideoRating);
  });
});
bind("#saveVideoRatingBtn", "click", () => {
  if (!currentVideoRatingKey || pendingVideoRating < 1) return;
  try {
    localStorage.setItem(`synctube-rating:${encodeURIComponent(currentVideoRatingKey)}`, String(pendingVideoRating));
    toast("Your rating was saved on this device.");
    closeVideoRatingSheet();
  } catch { toast("This browser could not save your rating."); }
});

bind("#shareCurrentVideoBtn", "click", async () => {
  const url = currentInstagramUrl || (currentPlaylistId
    ? `https://www.youtube.com/playlist?list=${encodeURIComponent(currentPlaylistId)}`
    : currentVideoId ? `https://youtu.be/${encodeURIComponent(currentVideoId)}` : "");
  if (!url) return toast("There is no video to share yet.");
  const title = currentVideoMeta?.title || "Watch with me on SyncTube";
  try {
    if (navigator.share) await navigator.share({ title, text: "Watch this with me on SyncTube", url });
    else {
      await navigator.clipboard.writeText(url);
      toast("Video link copied.");
    }
  } catch (error) {
    if (error?.name !== "AbortError") {
      try { await navigator.clipboard.writeText(url); toast("Video link copied."); }
      catch { toast("Sharing is not available in this browser."); }
    }
  }
});
const playerSettingsSheet = $("#playerSettingsSheet");
function moveSettingsSheetForFullscreen(inFullscreen) {
  if (!playerSettingsSheet) return;
  const destination = inFullscreen ? $("#playerCard") : document.body;
  if (destination && playerSettingsSheet.parentElement !== destination) destination.append(playerSettingsSheet);
}
bind("#closePlayerSettingsBtn", "click", closePlayerSettings);
bind("#playerSettingsSheet", "click", (event) => { if (event.target === $("#playerSettingsSheet")) closePlayerSettings(); });
let fullscreenControlsTimer = null;
let fullscreenChatPlaceholder = null;
function setFullscreenChatOpen(open) {
  const nextOpen = Boolean(open && activeRoomCode);
  document.body.classList.toggle("player-chat-open", nextOpen);
  $("#immersiveChatBtn")?.setAttribute("aria-pressed", String(nextOpen));
  $("#immersiveChatBtn")?.setAttribute("aria-expanded", String(nextOpen));
  if (nextOpen) revealFullscreenControls();
  resizeYouTubePlayer();
}
function closeFullscreenChat() {
  if (!document.body.classList.contains("player-chat-open")) return;
  setFullscreenChatOpen(false);
  revealFullscreenControls();
}
function ensureImmersiveTools() {
  const card = $("#playerCard");
  if (!card || $("#immersivePlayerTools")) return;
  const dismissSurface = document.createElement("button");
  dismissSurface.type = "button";
  dismissSurface.id = "immersiveChatDismiss";
  dismissSurface.className = "immersive-chat-dismiss";
  dismissSurface.setAttribute("aria-label", "Close chat and return to the video");
  const tools = document.createElement("div");
  tools.id = "immersivePlayerTools";
  tools.className = "immersive-player-tools";
  tools.innerHTML = '<button type="button" id="immersiveExitBtn" aria-label="Exit landscape mode">↙ <span>Exit</span></button><button type="button" id="immersiveChatBtn" aria-pressed="false" aria-expanded="false">☰ <span>Chat</span></button><button type="button" id="immersiveSettingsBtn" aria-label="Open playback settings">⚙ <span>Settings</span></button>';
  const chatPanel = document.createElement("aside");
  chatPanel.id = "immersiveChatPanel";
  chatPanel.className = "immersive-chat-panel";
  chatPanel.setAttribute("aria-label", "Live room chat");
  chatPanel.innerHTML = '<div class="immersive-chat-heading"><strong>Live chat</strong><span>Room</span></div>';
  $("#playerFrame")?.append(dismissSurface);
  card.append(tools, chatPanel);
  dismissSurface.addEventListener("click", closeFullscreenChat);
  $("#immersiveExitBtn")?.addEventListener("click", leaveCustomPlayerFullscreen);
  $("#immersiveSettingsBtn")?.addEventListener("click", openPlayerSettings);
  $("#immersiveChatBtn")?.addEventListener("click", () => {
    const open = !document.body.classList.contains("player-chat-open");
    setFullscreenChatOpen(open);
  });
}
function mountFullscreenChat() {
  const chatBox = $(".chat-box"), panel = $("#immersiveChatPanel");
  const chatButton = $("#immersiveChatBtn");
  if (chatButton) chatButton.disabled = !activeRoomCode;
  if (!activeRoomCode || !chatBox || !panel || fullscreenChatPlaceholder) return;
  fullscreenChatPlaceholder = document.createComment("SyncTube room chat position");
  chatBox.parentNode?.insertBefore(fullscreenChatPlaceholder, chatBox);
  panel.append(chatBox);
}
function restoreFullscreenChat() {
  if (!fullscreenChatPlaceholder) return;
  const chatBox = $(".chat-box");
  if (chatBox) fullscreenChatPlaceholder.parentNode?.insertBefore(chatBox, fullscreenChatPlaceholder);
  fullscreenChatPlaceholder.remove();
  fullscreenChatPlaceholder = null;
}
function revealFullscreenControls() {
  document.body.classList.remove("player-controls-idle");
  if (fullscreenControlsTimer) window.clearTimeout(fullscreenControlsTimer);
  fullscreenControlsTimer = window.setTimeout(() => {
    if (document.body.classList.contains("player-fullscreen-active")) {
      document.body.classList.add("player-controls-idle");
    }
  }, 2600);
}
function leaveCustomPlayerFullscreen() {
  document.body.classList.remove("player-fullscreen-active", "player-controls-idle", "player-chat-open", "sheet-open");
  $("#immersiveChatBtn")?.setAttribute("aria-pressed", "false");
  $("#immersiveChatBtn")?.setAttribute("aria-expanded", "false");
  if (playerSettingsSheet) playerSettingsSheet.classList.add("hidden");
  settingsReturnFocus = null;
  moveSettingsSheetForFullscreen(false);
  restoreFullscreenChat();
  if (fullscreenControlsTimer) window.clearTimeout(fullscreenControlsTimer);
  fullscreenControlsTimer = null;
  try { screen.orientation?.unlock?.(); } catch { /* optional API */ }
  if (document.fullscreenElement) {
    document.exitFullscreen?.().catch?.(() => {});
  }
  resizeYouTubePlayer();
}
bind("#playerFullscreenBtn", "click", async () => {
  const active = document.body.classList.contains("player-fullscreen-active");
  if (active) {
    leaveCustomPlayerFullscreen();
    return;
  }
  // Enter real fullscreen from this explicit user tap so Android Chrome can
  // apply the landscape orientation lock and expand the video to the display.
  const surface = $("#playerCard");
  try {
    if (surface?.requestFullscreen && !document.fullscreenElement) {
      await surface.requestFullscreen();
    }
  } catch (error) {
    console.info("Native fullscreen unavailable; using SyncTube immersive mode", error);
  }
  ensureImmersiveTools();
  mountFullscreenChat();
  moveSettingsSheetForFullscreen(true);
  document.body.classList.add("player-fullscreen-active");
  setFullscreenChatOpen(false);
  revealFullscreenControls();
  try {
    if (screen.orientation?.lock) await screen.orientation.lock("landscape");
  } catch (error) {
    console.info("Landscape lock unavailable; rotate the device manually", error);
  }
  resizeYouTubePlayer();
});
document.addEventListener("fullscreenchange", () => {
  if (!document.fullscreenElement && document.body.classList.contains("player-fullscreen-active")) {
    leaveCustomPlayerFullscreen();
  }
  resizeYouTubePlayer();
});
bind("#playerFrame", "click", (event) => {
  if (!document.body.classList.contains("player-fullscreen-active")) return;
  revealFullscreenControls();
});
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && document.body.classList.contains("player-fullscreen-active")) {
    leaveCustomPlayerFullscreen();
  }
});
window.addEventListener("resize", () => {
  if (document.body.classList.contains("player-fullscreen-active")) revealFullscreenControls();
  resizeYouTubePlayer();
}, { passive: true });
bind("#closeAccountSheetBtn", "click", closeAccountSheet);
bind("#accountSheet", "click", (event) => { if (event.target === $("#accountSheet")) closeAccountSheet(); });
bind("#accountSignOutBtn", "click", async () => { closeAccountSheet(); await handleSignOut(); });


// Keep approval requests visible without adding a separate notification service.
function updateOwnerApprovalBadge(count) {
  for (const button of [$("#profileOwnerConsoleBtn")]) {
    if (!button) continue;
    let badge = button.querySelector(".owner-approval-count");
    if (count > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "owner-approval-count";
        button.append(badge);
      }
      badge.textContent = count > 99 ? "99+" : String(count);
      badge.setAttribute("aria-label", `${count} pending approval request${count === 1 ? "" : "s"}`);
      badge.hidden = false;
    } else if (badge) badge.remove();
  }
}

// Owner-only global allowlist management. New users register first, then share their UID.
async function listenOwnerMembers() {
  if (!isOwner) return;
  if (ownerRequestsUnsub) ownerRequestsUnsub();
  ownerPendingApprovalIds = new Set();
  ownerApprovalInitialised = false;
  ownerRequestsUnsub = onValue(ref(db, "approvalRequests"), (snapshot) => {
    const requests = snapshot.val() || {};
    const list = $("#approvalRequestList");
    if (!list) return;
    list.replaceChildren();
    const pending = Object.entries(requests).filter(([, request]) => request?.status === "pending");
    const pendingIds = new Set(pending.map(([uid]) => uid));
    const newlyPending = ownerApprovalInitialised ? pending.filter(([uid]) => !ownerPendingApprovalIds.has(uid)) : [];
    ownerPendingApprovalIds = pendingIds;
    ownerApprovalInitialised = true;
    updateOwnerApprovalBadge(pending.length);
    if (newlyPending.length) {
      const latestRequest = newlyPending[newlyPending.length - 1][1];
      const requester = boundedText(latestRequest?.displayName, 32, "A new member");
      toast(`${requester} requested SyncTube access.`);
    }
    if (!pending.length) { const empty=document.createElement("p"); empty.className="muted"; empty.textContent="No pending approval requests."; list.append(empty); return; }
    pending.forEach(([uid, request]) => {
      const row=document.createElement("div"); row.className="member-item approval-request";
      const identity=document.createElement("div"); identity.className="approval-identity";
      const name=document.createElement("strong"); name.textContent=request.displayName || "New member";
      const email=document.createElement("small"); email.textContent=request.email || "Email unavailable";
      identity.append(name,email);
      const actions=document.createElement("div"); actions.className="approval-actions";
      for (const [label, status] of [["Approve","approved"],["Decline","rejected"]]) {
        const button=document.createElement("button"); button.type="button"; button.className=status==="approved"?"btn btn-primary btn-small":"btn btn-outline btn-small"; button.textContent=label;
        button.addEventListener("click", async () => {
          button.disabled=true;
          try {
            const updates = {
              [`approvalRequests/${uid}`]: {status, reviewedAt:serverTimestamp(), reviewedBy:currentUser.uid}
            };
            if (status === "approved") {
              updates[`members/${uid}`] = {active:true,role:"member",displayName:boundedText(request.displayName,32,"Member"),addedBy:currentUser.uid,createdAt:serverTimestamp()};
            }
            await update(ref(db), updates);
            toast(status==="approved"?"Account approved.":"Request declined.");
          } catch(error) { setMessage("#ownerMessage", `Could not update request: ${error.message}`, "error"); button.disabled=false; }
        });
        actions.append(button);
      }
      row.append(identity,actions); list.append(row);
    });
  }, (error) => setMessage("#ownerMessage", `Approval inbox error: ${error.message}`, "error"));
  if (ownerMembersUnsub) ownerMembersUnsub();
  ownerMembersUnsub = onValue(ref(db, "members"), (snapshot) => {
    const members = snapshot.val() || {};
    const list = $("#memberList"); list.replaceChildren();
    Object.entries(members).slice(0, 30).forEach(([uid, member]) => {
      const row = document.createElement("div"); row.className = "member-item owner-member-item";
      const identity = document.createElement("div"); identity.className = "approval-identity";
      const name = document.createElement("strong"); name.textContent = member.displayName || member.email || "Member";
      const detail = document.createElement("small"); detail.textContent = member.email || (member.role === "owner" ? "Workspace owner" : "Approved SyncTube account");
      identity.append(name, detail);
      const role = document.createElement("span"); role.className = `member-role-status ${member.active ? "is-active" : "is-paused"}`; role.textContent = member.role === "owner" ? "OWNER" : member.active ? "ACTIVE" : "PAUSED";
      row.append(identity, role); list.append(row);
      const query = ($("#ownerMemberSearch")?.value || "").trim().toLocaleLowerCase();
      row.hidden = Boolean(query) && !row.textContent.toLocaleLowerCase().includes(query);
    });
  }, (error) => setMessage("#ownerMessage", `Member list error: ${error.message}`, "error"));
}
bind("#addMemberForm", "submit", async (event) => {
  event.preventDefault();
  if (!isOwner) return;
  const uid = $("#memberUidInput").value.trim();
  if (!/^[A-Za-z0-9_-]{10,128}$/.test(uid)) return setMessage("#ownerMessage", "That UID format does not look valid.", "error");
  if (uid === currentUser.uid) return setMessage("#ownerMessage", "You are already the owner.", "error");
  const button = $("#addMemberForm button[type=submit]"); setBusy(button, true, "Adding…");
  try {
    await set(ref(db, `members/${uid}`), { active: true, role: "member", addedBy: currentUser.uid, createdAt: serverTimestamp() });
    $("#memberUidInput").value = "";
    setMessage("#ownerMessage", "Member approved. They can now sign in and join rooms.", "success");
  } catch (error) { setMessage("#ownerMessage", `Could not approve member: ${error.message}`, "error"); }
  finally { setBusy(button, false); }
});

// PWA install prompt: browsers that support beforeinstallprompt can expose an in-app install button.
let deferredInstallPrompt = null;
window.addEventListener("beforeinstallprompt", (event) => {
  event.preventDefault();
  deferredInstallPrompt = event;
  $("#installAppBtn").classList.remove("hidden");
});
bind("#installAppBtn", "click", async () => {
  if (!deferredInstallPrompt) return toast("Open the browser menu and choose Install app or Add to Home screen");
  deferredInstallPrompt.prompt();
  await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  $("#installAppBtn").classList.add("hidden");
});
window.addEventListener("appinstalled", () => {
  $("#installAppBtn").classList.add("hidden");
  toast("SyncTube installed. You can now share YouTube links to it.");
});

// Initial UI state and basic keyboard conveniences.
showGate(auth ? "loading" : "auth");
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost")) {
  navigator.serviceWorker.register("./sw.js", { updateViaCache: "none" }).catch(() => { /* share-to-app requires an installable PWA; app remains usable without SW */ });
}
showQueueMessage("No shared playlist yet", "Create or join a room. The host can load a playlist or add videos to the room.");
document.addEventListener("keydown", (event) => {
  if (event.key === "Escape") {
    closeRoomModal(); closePlayerSettings(); closeVideoRatingSheet(); closeAccountSheet();
  }
  const activeSheet = [
    $("#roomModal"), $("#playerSettingsSheet"), $("#videoRatingSheet"), $("#accountSheet")
  ].find((sheet) => sheet && !sheet.classList.contains("hidden"));
  if (event.key === "Tab" && activeSheet) {
    const focusable = [...activeSheet.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')].filter((node) => node.offsetParent !== null);
    if (!focusable.length) { event.preventDefault(); return; }
    const first = focusable[0], last = focusable[focusable.length - 1];
    if (!activeSheet.contains(document.activeElement)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    } else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
});
