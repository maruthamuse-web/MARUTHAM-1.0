import { initializeApp } from "firebase/app";
import { initializeAppCheck, ReCaptchaV3Provider } from "firebase/app-check";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getDatabase, type Database } from "firebase/database";
import { doc, getDocFromServer, getFirestore, Timestamp } from "firebase/firestore";
import { getStorage } from "firebase/storage";
import firebaseConfig from "../../firebase-applet-config.json";

export const app = initializeApp(firebaseConfig);

const recaptchaSiteKey = (
  ((import.meta as { env?: Record<string, string | undefined> })?.env?.VITE_FIREBASE_RECAPTCHA_SITE_KEY ||
    (firebaseConfig as { recaptchaSiteKey?: string }).recaptchaSiteKey ||
    "")
).trim();

export let appCheckInitialized = false;
if (typeof window !== "undefined" && recaptchaSiteKey) {
  try {
    initializeAppCheck(app, {
      provider: new ReCaptchaV3Provider(recaptchaSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
    appCheckInitialized = true;
  } catch {
    appCheckInitialized = false;
  }
}

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);

const configuredRtdbUrl = (firebaseConfig as { databaseURL?: string }).databaseURL?.trim() || "";
export const FIREBASE_RTDB_URL = configuredRtdbUrl;
export const rtdb: Database | null = configuredRtdbUrl ? getDatabase(app, configuredRtdbUrl) : null;

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIREBASE_STORAGE_BUCKET = firebaseConfig.storageBucket;
export const FIREBASE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write",
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export interface ConnectionStatusResult {
  connected: boolean;
  projectId: string;
  databaseId: string;
  storageBucket: string;
  message: string;
}

export async function testConnection(): Promise<ConnectionStatusResult> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
    return {
      connected: true,
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      storageBucket: FIREBASE_STORAGE_BUCKET,
      message: `Connected to Firestore (${FIREBASE_PROJECT_ID})`,
    };
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : String(error);
    if (rawMsg.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
    return {
      connected: false,
      projectId: FIREBASE_PROJECT_ID,
      databaseId: FIREBASE_DATABASE_ID,
      storageBucket: FIREBASE_STORAGE_BUCKET,
      message: rawMsg,
    };
  }
}

export function timestampToIso(value: unknown): string {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof (value as { toDate: () => Date }).toDate === "function"
  ) {
    return (value as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof value === "string" && value.trim()) {
    return value;
  }
  return new Date().toISOString();
}

export function sanitizeText(value: unknown, maxLen: number): string {
  return String(value ?? "").trim().slice(0, maxLen);
}

export function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString().slice(0, 500);
    }
    return "";
  } catch {
    return "";
  }
}

export function hasFirebaseSessionForUid(uid?: string): boolean {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) return false;
  return uid ? fbUser.uid === uid : true;
}
