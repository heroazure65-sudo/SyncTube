import { cert, initializeApp } from "firebase-admin/app";
import { getDatabase } from "firebase-admin/database";

const uid = String(process.argv[2] || "").trim();
const confirmedProject = String(process.argv[3] || "").trim();
const projectId = process.env.FIREBASE_PROJECT_ID;
const databaseURL = process.env.FIREBASE_DATABASE_URL;
const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
const LAB_PROJECT_ID = "synctube-security-lab";
const LAB_DATABASE_URL = "https://synctube-security-lab-default-rtdb.asia-southeast1.firebasedatabase.app";

if (!/^[A-Za-z0-9_-]{10,128}$/.test(uid)) {
  console.error("Usage: npm run grant-owner -- <FIREBASE_UID> <PROJECT_ID>");
  process.exit(1);
}
if (projectId !== LAB_PROJECT_ID || databaseURL !== LAB_DATABASE_URL || confirmedProject !== LAB_PROJECT_ID) {
  console.error("Refusing to continue. This helper is restricted to the isolated synctube-security-lab project.");
  process.exit(1);
}
if (!databaseURL || !rawServiceAccount) {
  console.error("Set FIREBASE_DATABASE_URL and FIREBASE_SERVICE_ACCOUNT_JSON in your trusted local environment.");
  process.exit(1);
}

let serviceAccount;
try {
  serviceAccount = JSON.parse(rawServiceAccount);
} catch {
  console.error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON.");
  process.exit(1);
}
if (serviceAccount.project_id !== projectId) {
  console.error("Refusing to grant an owner: the service-account project does not match FIREBASE_PROJECT_ID.");
  process.exit(1);
}

const app = initializeApp({
  credential: cert(serviceAccount),
  projectId,
  databaseURL
}, "synctube-owner-provisioning");
const memberRef = getDatabase(app).ref(`members/${uid}`);
const existing = (await memberRef.get()).val() || {};
await memberRef.set({
  ...existing,
  active: true,
  role: "owner",
  displayName: String(existing.displayName || "SyncTube Owner").slice(0, 32),
  addedBy: String(existing.addedBy || "trusted-admin").slice(0, 128),
  createdAt: Number(existing.createdAt) || Date.now()
});
console.log(`Granted owner role to UID ${uid} in Firebase project ${projectId}.`);
await app.delete();
