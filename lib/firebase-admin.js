import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getDatabase } from "firebase-admin/database";

const LAB_PROJECT_ID = "synctube-security-lab";
const LAB_DATABASE_URL = "https://synctube-security-lab-default-rtdb.asia-southeast1.firebasedatabase.app";

let cachedServices = null;

export function getFirebaseAdmin() {
  if (cachedServices) return cachedServices;

  const projectId = process.env.FIREBASE_PROJECT_ID;
  const databaseURL = process.env.FIREBASE_DATABASE_URL;
  const rawServiceAccount = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;

  // This isolated hardening branch must never be able to write to production by
  // accidentally inheriting production Vercel environment variables.
  if (projectId !== LAB_PROJECT_ID || databaseURL !== LAB_DATABASE_URL) {
    const error = new Error("The chat API is restricted to the isolated SyncTube security-lab Firebase project.");
    error.code = "LAB_PROJECT_MISMATCH";
    throw error;
  }
  if (!rawServiceAccount) {
    const error = new Error("Firebase Admin credentials are not configured for this preview.");
    error.code = "ADMIN_CREDENTIALS_MISSING";
    throw error;
  }

  let serviceAccount;
  try {
    serviceAccount = JSON.parse(rawServiceAccount);
  } catch {
    const error = new Error("FIREBASE_SERVICE_ACCOUNT_JSON must contain valid service-account JSON.");
    error.code = "ADMIN_CREDENTIALS_INVALID";
    throw error;
  }

  if (
    serviceAccount.project_id !== LAB_PROJECT_ID ||
    typeof serviceAccount.client_email !== "string" ||
    typeof serviceAccount.private_key !== "string"
  ) {
    const error = new Error("The configured service account does not belong to the isolated security-lab project.");
    error.code = "ADMIN_CREDENTIALS_WRONG_PROJECT";
    throw error;
  }

  const app = getApps().find((candidate) => candidate.name === "synctube-security-lab-api")
    || initializeApp({
      credential: cert(serviceAccount),
      projectId: LAB_PROJECT_ID,
      databaseURL: LAB_DATABASE_URL
    }, "synctube-security-lab-api");

  cachedServices = {
    auth: getAuth(app),
    database: getDatabase(app)
  };
  return cachedServices;
}
