// SyncTube Firebase configuration.
// Keep Vercel/GitHub preview deployments isolated from production data.
// Only the official production hostname connects to the live schoolfriends-dev project.
const isProductionHost =
  typeof window !== "undefined" &&
  window.location.hostname === "synctube.pntr.dev";

const productionConfig = {
  apiKey: "AIzaSyBkHqLMsR_UR_NeRaaGb-0c5MRrWzy3w6Y",
  authDomain: "schoolfriends-dev.firebaseapp.com",
  databaseURL: "https://schoolfriends-dev-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "schoolfriends-dev",
  storageBucket: "schoolfriends-dev.firebasestorage.app",
  messagingSenderId: "807033346729",
  appId: "1:807033346729:web:72531d797a9b8f3308e7b8",
  measurementId: "G-V8RBNKK725"
};

const previewConfig = {
  apiKey: "AIzaSyBFt8qwcYj4oQNiDgKV5zAVy5Js4YNMqX4",
  authDomain: "synctube-security-lab.firebaseapp.com",
  databaseURL: "https://synctube-security-lab-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "synctube-security-lab",
  storageBucket: "synctube-security-lab.firebasestorage.app",
  messagingSenderId: "756654853693",
  appId: "1:756654853693:web:896d420a0d74e848fae454"
};

export const firebaseConfig = isProductionHost ? productionConfig : previewConfig;
