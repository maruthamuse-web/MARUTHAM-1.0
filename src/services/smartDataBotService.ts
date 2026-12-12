import { doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import {
  containsSensitiveKeyOrValue,
  SMART_DATA_BOT_QUESTIONS,
  type SmartBotQuestion,
} from "../data/smartDataBotQuestions";
import { apiFetch } from "./apiClient";
import { db, hasFirebaseSessionForUid } from "./firebase";
import { isSupabaseConfigured, supabase } from "./supabaseClient";

export interface SmartFarmerDataProfile {
  uid: string;
  consentGiven: boolean;
  consentTimestamp: string | null;
  answers: Record<string, string | string[] | number>;
  skippedFields: string[];
  updatedAt: string;
}

const STORAGE_PREFIX = "marutham_smart_data_bot_v1:";

export function createEmptySmartProfile(uid: string): SmartFarmerDataProfile {
  return {
    uid,
    consentGiven: false,
    consentTimestamp: null,
    answers: {},
    skippedFields: [],
    updatedAt: new Date().toISOString(),
  };
}

export function sanitizeSmartAnswers(
  raw: Record<string, unknown> | undefined | null
): Record<string, string | string[] | number> {
  const clean: Record<string, string | string[] | number> = {};
  if (!raw || typeof raw !== "object") return clean;

  for (const [k, v] of Object.entries(raw)) {
    if (!k || k.length > 80) continue;
    if (containsSensitiveKeyOrValue(k, v)) continue;

    if (typeof v === "string") {
      const trimmed = v.trim().slice(0, 400);
      if (trimmed && !containsSensitiveKeyOrValue(k, trimmed)) {
        clean[k] = trimmed;
      }
    } else if (typeof v === "number" && Number.isFinite(v)) {
      clean[k] = v;
    } else if (Array.isArray(v)) {
      const cleanArr = v
        .map((item) => String(item).trim().slice(0, 120))
        .filter((item) => Boolean(item) && !containsSensitiveKeyOrValue(k, item))
        .slice(0, 15);
      if (cleanArr.length > 0) {
        clean[k] = cleanArr;
      }
    }
  }
  return clean;
}

export function loadLocalSmartProfile(uid: string): SmartFarmerDataProfile {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${uid}`);
    if (!raw) return createEmptySmartProfile(uid);
    const parsed = JSON.parse(raw) as Partial<SmartFarmerDataProfile>;
    return {
      uid,
      consentGiven: Boolean(parsed.consentGiven),
      consentTimestamp: typeof parsed.consentTimestamp === "string" ? parsed.consentTimestamp : null,
      answers: sanitizeSmartAnswers(parsed.answers as Record<string, unknown>),
      skippedFields: Array.isArray(parsed.skippedFields)
        ? parsed.skippedFields.map(String).slice(0, 30)
        : [],
      updatedAt: typeof parsed.updatedAt === "string" ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createEmptySmartProfile(uid);
  }
}

export function saveLocalSmartProfile(profile: SmartFarmerDataProfile): void {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${profile.uid}`, JSON.stringify(profile));
  } catch {
    // ignore storage quota errors
  }
}

export async function loadSmartFarmerProfile(uid: string): Promise<SmartFarmerDataProfile> {
  const local = loadLocalSmartProfile(uid);

  // Try server API first when authenticated
  try {
    const res = await apiFetch<{ profile?: Partial<SmartFarmerDataProfile> | null }>(
      "/api/smart-data-bot/profile"
    );
    if (res?.profile && res.profile.uid === uid) {
      const merged: SmartFarmerDataProfile = {
        uid,
        consentGiven: Boolean(res.profile.consentGiven),
        consentTimestamp: res.profile.consentTimestamp || null,
        answers: sanitizeSmartAnswers(res.profile.answers as Record<string, unknown>),
        skippedFields: Array.isArray(res.profile.skippedFields)
          ? res.profile.skippedFields.map(String)
          : [],
        updatedAt: res.profile.updatedAt || new Date().toISOString(),
      };
      saveLocalSmartProfile(merged);
      return merged;
    }
  } catch {
    // fallback cleanly to Firestore or local
  }

  if (hasFirebaseSessionForUid(uid)) {
    try {
      const snap = await getDoc(doc(db, "farmer_data_profiles", uid));
      if (snap.exists()) {
        const data = snap.data();
        const remote: SmartFarmerDataProfile = {
          uid,
          consentGiven: Boolean(data.consentGiven),
          consentTimestamp: typeof data.consentTimestamp === "string" ? data.consentTimestamp : null,
          answers: sanitizeSmartAnswers(data.answers as Record<string, unknown>),
          skippedFields: Array.isArray(data.skippedFields) ? data.skippedFields.map(String) : [],
          updatedAt: typeof data.updatedAt === "string" ? data.updatedAt : new Date().toISOString(),
        };
        saveLocalSmartProfile(remote);
        return remote;
      }
    } catch {
      // keep local
    }
  }

  return local;
}

export async function saveSmartFarmerProfile(profile: SmartFarmerDataProfile): Promise<SmartFarmerDataProfile> {
  const sanitized: SmartFarmerDataProfile = {
    uid: profile.uid,
    consentGiven: Boolean(profile.consentGiven),
    consentTimestamp: profile.consentGiven
      ? profile.consentTimestamp || new Date().toISOString()
      : null,
    answers: sanitizeSmartAnswers(profile.answers),
    skippedFields: Array.from(new Set(profile.skippedFields)).slice(0, 30),
    updatedAt: new Date().toISOString(),
  };

  saveLocalSmartProfile(sanitized);

  // Sync with backend Express API
  try {
    await apiFetch("/api/smart-data-bot/profile", {
      method: "PUT",
      body: JSON.stringify(sanitized),
    });
  } catch {
    // non-fatal if offline or guest mode
  }

  // Sync with Cloud Firestore under owner UID
  if (hasFirebaseSessionForUid(profile.uid)) {
    try {
      await setDoc(doc(db, "farmer_data_profiles", profile.uid), sanitized, { merge: true });
    } catch {
      // non-fatal
    }
  }

  // Sync with Supabase RLS table if authenticated via Supabase
  if (supabase && isSupabaseConfigured) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.user?.id === profile.uid) {
        await supabase.from("farmer_data_profiles").upsert({
          user_id: profile.uid,
          consent_given: sanitized.consentGiven,
          consent_timestamp: sanitized.consentTimestamp,
          answers: sanitized.answers,
          skipped_fields: sanitized.skippedFields,
          updated_at: sanitized.updatedAt,
        });
      }
    } catch {
      // non-fatal if table not yet migrated
    }
  }

  return sanitized;
}

export async function deleteSmartFarmerProfile(uid: string): Promise<SmartFarmerDataProfile> {
  const fresh = createEmptySmartProfile(uid);
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${uid}`);
  } catch {
    // ignore
  }
  try {
    await apiFetch("/api/smart-data-bot/profile", { method: "DELETE" });
  } catch {
    // non-fatal
  }
  if (hasFirebaseSessionForUid(uid)) {
    try {
      await deleteDoc(doc(db, "farmer_data_profiles", uid));
    } catch {
      // non-fatal
    }
  }
  if (supabase && isSupabaseConfigured) {
    try {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session?.user?.id === uid) {
        await supabase.from("farmer_data_profiles").delete().eq("user_id", uid);
      }
    } catch {
      // non-fatal
    }
  }
  return fresh;
}

export function isQuestionAnswered(
  profile: SmartFarmerDataProfile,
  questionId: string
): boolean {
  const val = profile.answers[questionId];
  if (Array.isArray(val)) return val.length > 0;
  if (typeof val === "number") return Number.isFinite(val);
  return typeof val === "string" && val.trim().length > 0;
}

export function calculateSmartProfileProgress(profile: SmartFarmerDataProfile): {
  answeredCount: number;
  skippedCount: number;
  totalQuestions: number;
  percentComplete: number;
} {
  const totalQuestions = SMART_DATA_BOT_QUESTIONS.length;
  let answeredCount = 0;
  let skippedCount = 0;
  for (const q of SMART_DATA_BOT_QUESTIONS) {
    if (isQuestionAnswered(profile, q.id)) {
      answeredCount += 1;
    } else if (profile.skippedFields.includes(q.id)) {
      skippedCount += 1;
    }
  }
  const percentComplete = Math.round((answeredCount / Math.max(1, totalQuestions)) * 100);
  return { answeredCount, skippedCount, totalQuestions, percentComplete };
}

export function selectNextSmartQuestion(
  profile: SmartFarmerDataProfile,
  activeQuestionId?: string
): SmartBotQuestion | null {
  if (activeQuestionId) {
    const direct = SMART_DATA_BOT_QUESTIONS.find((q) => q.id === activeQuestionId);
    if (direct) return direct;
  }
  return (
    SMART_DATA_BOT_QUESTIONS.find(
      (q) => !isQuestionAnswered(profile, q.id) && !profile.skippedFields.includes(q.id)
    ) || null
  );
}

export function buildSmartBotGroundingSummary(uid?: string): string {
  if (!uid) return "";
  const profile = loadLocalSmartProfile(uid);
  if (!profile.consentGiven || Object.keys(profile.answers).length === 0) return "";

  const lines: string[] = [];
  for (const q of SMART_DATA_BOT_QUESTIONS) {
    const val = profile.answers[q.id];
    if (!val) continue;
    const formatted = Array.isArray(val) ? val.join(", ") : String(val);
    if (formatted.trim()) {
      lines.push(`- ${q.categoryLabel}: ${formatted}`);
    }
  }
  return lines.length > 0 ? `Smart Data Bot Farm Profile:\n${lines.join("\n")}` : "";
}
