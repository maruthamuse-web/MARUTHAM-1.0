import {
  collection,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import type {
  AuthActivityEventType,
  AuthActivityLogRecord,
  AuthUser,
  UserRole,
  UserSessionRecord,
} from "../types/marutham";
import {
  auth,
  db,
  handleFirestoreError,
  OperationType,
  sanitizeText,
  timestampToIso,
} from "./firebase";
import { safeRandomId } from "../utils/runtimeHelpers";

const SESSION_ID_KEY = "marutham_active_session_id";
const SESSION_UID_KEY = "marutham_active_session_uid";
const SESSION_START_MS_KEY = "marutham_active_session_start_ms";
const STALE_SESSION_HOURS = 12;

let lastHeartbeatMs = 0;

function getSafeDeviceSummary(): string {
  if (typeof navigator === "undefined" || typeof window === "undefined") {
    return "Web Browser";
  }
  const width = window.innerWidth || 0;
  const formFactor = width > 0 && width < 768 ? "Mobile Web" : "Desktop Web";
  const lang = sanitizeText(navigator.language || "en", 20);
  return sanitizeText(`${formFactor} · ${width || "?"}px · ${lang}`, 160);
}

export function getActiveSessionStorage(): {
  sessionId: string | null;
  uid: string | null;
  startMs: number | null;
} {
  try {
    const sessionId = sessionStorage.getItem(SESSION_ID_KEY);
    const uid = sessionStorage.getItem(SESSION_UID_KEY);
    const startRaw = sessionStorage.getItem(SESSION_START_MS_KEY);
    const startMs = startRaw ? Number(startRaw) : null;
    return {
      sessionId: sessionId || null,
      uid: uid || null,
      startMs: startMs && Number.isFinite(startMs) ? startMs : null,
    };
  } catch {
    return { sessionId: null, uid: null, startMs: null };
  }
}

function setActiveSessionStorage(sessionId: string, uid: string, startMs: number) {
  try {
    sessionStorage.setItem(SESSION_ID_KEY, sessionId);
    sessionStorage.setItem(SESSION_UID_KEY, uid);
    sessionStorage.setItem(SESSION_START_MS_KEY, String(startMs));
  } catch {
    // ignore storage limits
  }
}

export function clearActiveSessionStorage() {
  try {
    sessionStorage.removeItem(SESSION_ID_KEY);
    sessionStorage.removeItem(SESSION_UID_KEY);
    sessionStorage.removeItem(SESSION_START_MS_KEY);
  } catch {
    // ignore
  }
}

export async function logAuthActivityEventInFirebase(params: {
  userId: string;
  userEmail: string;
  userName: string;
  userRole: UserRole;
  state?: string;
  district?: string;
  eventType: AuthActivityEventType;
  eventSource?: "firebase_auth" | "session_guard" | "admin_action";
  success: boolean;
  safeMetadata?: string;
}): Promise<void> {
  if (!auth.currentUser) return;
  const id = safeRandomId("authlog");
  try {
    await setDoc(doc(db, "auth_activity_logs", id), {
      id,
      userId: sanitizeText(params.userId, 128),
      userEmail: sanitizeText(params.userEmail, 200),
      userName: sanitizeText(params.userName || "MARUTHAM User", 120),
      userRole: params.userRole,
      state: sanitizeText(params.state || "", 100),
      district: sanitizeText(params.district || "", 100),
      eventType: params.eventType,
      eventTimestamp: serverTimestamp(),
      eventSource: params.eventSource || "firebase_auth",
      success: Boolean(params.success),
      safeMetadata: sanitizeText(params.safeMetadata || "", 380),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Auth activity log skipped:", err);
  }
}

export async function startUserSessionInFirebase(params: {
  user: AuthUser;
  portal: "farmer" | "admin";
  isNewRegistration?: boolean;
  authProvider?: "email" | "google";
}): Promise<string | null> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== params.user.id) {
    return null;
  }

  const existing = getActiveSessionStorage();
  if (existing.sessionId && existing.uid === params.user.id) {
    return existing.sessionId;
  }

  const sessionId = safeRandomId("sess");
  const sessionReference = `REF-${sessionId.slice(5, 13).toUpperCase()}`;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  try {
    await setDoc(doc(db, "user_sessions", sessionId), {
      id: sessionId,
      userId: params.user.id,
      userEmail: sanitizeText(params.user.email, 200),
      userName: sanitizeText(params.user.fullName || "MARUTHAM User", 120),
      userRole: params.user.role,
      state: sanitizeText(params.user.state || "", 100),
      district: sanitizeText(params.user.district || "", 100),
      portal: params.portal,
      sessionReference,
      deviceSummary: getSafeDeviceSummary(),
      loginAt: serverTimestamp(),
      logoutAt: "",
      lastActivityAt: serverTimestamp(),
      sessionDurationSeconds: null,
      sessionStatus: "active",
      logoutReason: "",
      createdAt: serverTimestamp(),
    });

    setActiveSessionStorage(sessionId, params.user.id, nowMs);
  } catch (err) {
    console.warn("Session creation skipped:", err);
    return null;
  }

  await logAuthActivityEventInFirebase({
    userId: params.user.id,
    userEmail: params.user.email,
    userName: params.user.fullName,
    userRole: params.user.role,
    state: params.user.state,
    district: params.user.district,
    eventType: params.isNewRegistration ? "registration_created" : "login_success",
    eventSource: "firebase_auth",
    success: true,
    safeMetadata: `${params.portal === "admin" ? "Admin Console" : "Farmer Portal"} (${
      params.authProvider || "firebase"
    }) · ${sessionReference}`,
  });

  try {
    await updateDoc(doc(db, "users", params.user.id), {
      lastLoginAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal metadata update
  }

  if (params.user.role === "farmer") {
    try {
      await updateDoc(doc(db, "farmers", params.user.id), {
        lastLoginAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // farmers doc may not exist yet for uncompleted Google profile
    }
  }

  return sessionId;
}

export async function touchActiveSessionHeartbeat(uid: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || fbUser.uid !== uid) return;
  const now = Date.now();
  if (now - lastHeartbeatMs < 30 * 1000) return;
  const { sessionId, uid: activeUid } = getActiveSessionStorage();
  if (!sessionId || activeUid !== uid) return;

  lastHeartbeatMs = now;
  try {
    await updateDoc(doc(db, "user_sessions", sessionId), {
      lastActivityAt: serverTimestamp(),
    });
    await updateDoc(doc(db, "users", uid), {
      lastLoginAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // ignore transient heartbeat failure
  }
}

export async function recordConfirmedLogoutInFirebase(
  user: AuthUser | null,
  reason = "Confirmed sign-out by user"
): Promise<void> {
  const fbUser = auth.currentUser;
  const { sessionId, uid, startMs } = getActiveSessionStorage();

  if (!user || !fbUser || fbUser.uid !== user.id) {
    clearActiveSessionStorage();
    return;
  }

  const nowIso = new Date().toISOString();
  const durationSeconds =
    startMs && Number.isFinite(startMs) ? Math.max(0, Math.round((Date.now() - startMs) / 1000)) : 0;

  if (sessionId && uid === user.id) {
    try {
      await updateDoc(doc(db, "user_sessions", sessionId), {
        logoutAt: serverTimestamp(),
        lastActivityAt: serverTimestamp(),
        sessionDurationSeconds: durationSeconds,
        sessionStatus: "confirmed_logout",
        logoutReason: sanitizeText(reason, 140),
      });
    } catch (err) {
      console.warn("Confirmed logout session update skipped:", err);
    }
  }

  await logAuthActivityEventInFirebase({
    userId: user.id,
    userEmail: user.email,
    userName: user.fullName,
    userRole: user.role,
    state: user.state,
    district: user.district,
    eventType: "logout_confirmed",
    eventSource: "firebase_auth",
    success: true,
    safeMetadata: `${sanitizeText(reason, 100)} · Duration ${durationSeconds}s`,
  });

  try {
    await updateDoc(doc(db, "users", user.id), {
      lastLogoutAt: nowIso,
      updatedAt: serverTimestamp(),
    });
  } catch {
    // non-fatal metadata update
  }

  if (user.role === "farmer") {
    try {
      await updateDoc(doc(db, "farmers", user.id), {
        lastLogoutAt: nowIso,
        updatedAt: serverTimestamp(),
      });
    } catch {
      // ignore if absent
    }
  }

  clearActiveSessionStorage();
}

export async function revokeUserSessionInFirebase(
  session: UserSessionRecord,
  actor: AuthUser
): Promise<void> {
  if (actor.role !== "super_admin") {
    throw new Error("Only Super Administrators can revoke active sessions.");
  }
  try {
    await updateDoc(doc(db, "user_sessions", session.id), {
      sessionStatus: "revoked",
      logoutReason: `Revoked by Super Admin (${actor.email})`,
      lastActivityAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `user_sessions/${session.id}`);
  }

  await logAuthActivityEventInFirebase({
    userId: session.userId,
    userEmail: session.userEmail,
    userName: session.userName,
    userRole: session.userRole,
    state: session.state,
    district: session.district,
    eventType: "session_revoked",
    eventSource: "admin_action",
    success: true,
    safeMetadata: `Session ${session.sessionReference} revoked by ${actor.email}`,
  });
}

function deriveEffectiveSessionStatus(
  storedStatus: UserSessionRecord["sessionStatus"],
  lastActivityIso: string
): UserSessionRecord["sessionStatus"] {
  if (storedStatus !== "active") return storedStatus;
  const lastMs = Date.parse(lastActivityIso);
  if (Number.isFinite(lastMs) && Date.now() - lastMs > STALE_SESSION_HOURS * 3600 * 1000) {
    return "expired";
  }
  return "active";
}

export function subscribeUserSessions(
  isSuperAdmin: boolean,
  onData: (sessions: UserSessionRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = isSuperAdmin
    ? collection(db, "user_sessions")
    : query(collection(db, "user_sessions"), where("userRole", "==", "farmer"));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          const lastActivityAt = timestampToIso(raw.lastActivityAt);
          const storedStatus =
            (raw.sessionStatus as UserSessionRecord["sessionStatus"]) || "active";
          return {
            id: String(raw.id || d.id),
            userId: String(raw.userId || ""),
            userEmail: String(raw.userEmail || ""),
            userName: String(raw.userName || ""),
            userRole: (raw.userRole as UserRole) || "farmer",
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            portal: raw.portal === "admin" ? "admin" : "farmer",
            sessionReference: String(raw.sessionReference || ""),
            deviceSummary: String(raw.deviceSummary || ""),
            loginAt: timestampToIso(raw.loginAt),
            logoutAt: raw.logoutAt ? timestampToIso(raw.logoutAt) : "",
            lastActivityAt,
            sessionDurationSeconds:
              typeof raw.sessionDurationSeconds === "number" ? raw.sessionDurationSeconds : null,
            sessionStatus: deriveEffectiveSessionStatus(storedStatus, lastActivityAt),
            logoutReason: String(raw.logoutReason || ""),
            createdAt: timestampToIso(raw.createdAt),
          } satisfies UserSessionRecord;
        })
        .sort((a, b) => (b.loginAt > a.loginAt ? 1 : -1));
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "user_sessions");
      } catch (structuredErr) {
        if (onError) {
          onError(structuredErr instanceof Error ? structuredErr : new Error(String(structuredErr)));
        }
      }
    }
  );
}

export function subscribeAuthActivityLogs(
  isSuperAdmin: boolean,
  onData: (logs: AuthActivityLogRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = isSuperAdmin
    ? collection(db, "auth_activity_logs")
    : query(collection(db, "auth_activity_logs"), where("userRole", "==", "farmer"));

  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            userId: String(raw.userId || ""),
            userEmail: String(raw.userEmail || ""),
            userName: String(raw.userName || ""),
            userRole: (raw.userRole as UserRole) || "farmer",
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            eventType: (raw.eventType as AuthActivityEventType) || "login_success",
            eventTimestamp: timestampToIso(raw.eventTimestamp),
            eventSource:
              raw.eventSource === "session_guard" || raw.eventSource === "admin_action"
                ? raw.eventSource
                : "firebase_auth",
            success: Boolean(raw.success),
            safeMetadata: String(raw.safeMetadata || ""),
            createdAt: timestampToIso(raw.createdAt),
          } satisfies AuthActivityLogRecord;
        })
        .sort((a, b) => (b.eventTimestamp > a.eventTimestamp ? 1 : -1));
      onData(rows);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "auth_activity_logs");
      } catch (structuredErr) {
        if (onError) {
          onError(structuredErr instanceof Error ? structuredErr : new Error(String(structuredErr)));
        }
      }
    }
  );
}
