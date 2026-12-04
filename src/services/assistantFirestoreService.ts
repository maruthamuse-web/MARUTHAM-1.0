import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import type {
  AiAssistantMessageRecord,
  AiConversationRecord,
  AiFeedbackRecord,
  PreferredLanguage,
} from "../types/marutham";
import {
  auth,
  db,
  handleFirestoreError,
  hasFirebaseSessionForUid,
  OperationType,
  sanitizeText,
  timestampToIso,
} from "./firebase";

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, "").slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

export function subscribeAiConversations(
  ownerUid: string,
  onData: (rows: AiConversationRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "ai_conversations"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            title: String(raw.title || "Farming Conversation"),
            language: (raw.language as PreferredLanguage) || "English",
            lastMessagePreview: String(raw.lastMessagePreview || ""),
            messageCount: Number(raw.messageCount) || 0,
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies AiConversationRecord;
        })
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "ai_conversations");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export function subscribeAiMessages(
  ownerUid: string,
  conversationId: string,
  onData: (rows: AiAssistantMessageRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(
    collection(db, "ai_messages"),
    where("ownerUid", "==", ownerUid),
    where("conversationId", "==", conversationId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const raw = d.data();
          const linksRaw = Array.isArray(raw.suggestedLinks) ? raw.suggestedLinks : [];
          return {
            id: String(raw.id || d.id),
            conversationId: String(raw.conversationId || conversationId),
            ownerUid: String(raw.ownerUid || ownerUid),
            role: raw.role === "user" ? "user" : "assistant",
            content: String(raw.content || ""),
            language: raw.language ? (String(raw.language) as PreferredLanguage) : undefined,
            modelVersion: typeof raw.modelVersion === "string" ? raw.modelVersion : undefined,
            toolsUsed: Array.isArray(raw.toolsUsed) ? raw.toolsUsed.map(String) : undefined,
            citations: Array.isArray(raw.citations) ? raw.citations.map(String) : undefined,
            suggestedLinks: linksRaw
              .filter((l): l is Record<string, unknown> => Boolean(l) && typeof l === "object")
              .map((l) => ({
                label: String(l.label || "Open"),
                path: String(l.path || "/"),
                reason: typeof l.reason === "string" ? l.reason : undefined,
              })),
            feedback:
              raw.feedback === "helpful" || raw.feedback === "needs_improvement"
                ? raw.feedback
                : null,
            createdAt: timestampToIso(raw.createdAt),
          } satisfies AiAssistantMessageRecord;
        })
        .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "ai_messages");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function createAiConversationInFirebase(input: {
  title: string;
  language: PreferredLanguage;
  greetingText: string;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in to persist conversations.");
  const convId = makeSafeId("conv");
  const greetId = makeSafeId("msg");

  try {
    await setDoc(doc(db, "ai_conversations", convId), {
      id: convId,
      ownerUid: uid,
      title: sanitizeText(input.title, 160) || "New Farming Session",
      language: input.language,
      lastMessagePreview: sanitizeText(input.greetingText, 160),
      messageCount: 1,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await setDoc(doc(db, "ai_messages", greetId), {
      id: greetId,
      conversationId: convId,
      ownerUid: uid,
      role: "assistant",
      content: sanitizeText(input.greetingText, 5000),
      language: input.language,
      modelVersion: "gemini-4-hydrogen",
      toolsUsed: [],
      citations: [],
      suggestedLinks: [],
      feedback: null,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ai_conversations/${convId}`);
  }
  return convId;
}

export async function appendAiMessageInFirebase(input: {
  conversationId: string;
  role: "user" | "assistant";
  content: string;
  language: PreferredLanguage;
  modelVersion?: string;
  toolsUsed?: string[];
  citations?: string[];
  suggestedLinks?: Array<{ label: string; path: string; reason?: string }>;
  nextTitleIfFirstUserMsg?: string;
  nextMessageCount?: number;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in to save messages.");
  const msgId = makeSafeId("msg");

  try {
    await setDoc(doc(db, "ai_messages", msgId), {
      id: msgId,
      conversationId: sanitizeText(input.conversationId, 128),
      ownerUid: uid,
      role: input.role,
      content: sanitizeText(input.content, 8000),
      language: input.language,
      modelVersion: sanitizeText(input.modelVersion || "gemini-4-hydrogen", 80),
      toolsUsed: (input.toolsUsed || []).slice(0, 12).map((t) => sanitizeText(t, 80)),
      citations: (input.citations || []).slice(0, 12).map((c) => sanitizeText(c, 200)),
      suggestedLinks: (input.suggestedLinks || []).slice(0, 8).map((l) => ({
        label: sanitizeText(l.label, 80),
        path: sanitizeText(l.path, 120),
        reason: sanitizeText(l.reason || "", 200),
      })),
      feedback: null,
      createdAt: serverTimestamp(),
    });

    const convPatch: Record<string, unknown> = {
      lastMessagePreview: sanitizeText(input.content, 160),
      language: input.language,
      updatedAt: serverTimestamp(),
    };
    if (typeof input.nextMessageCount === "number") {
      convPatch.messageCount = input.nextMessageCount;
    }
    if (input.nextTitleIfFirstUserMsg) {
      convPatch.title = sanitizeText(input.nextTitleIfFirstUserMsg, 120);
    }
    await updateDoc(doc(db, "ai_conversations", input.conversationId), convPatch);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ai_messages/${msgId}`);
  }
  return msgId;
}

export async function deleteAiConversationInFirebase(
  ownerUid: string,
  conversationId: string
): Promise<void> {
  try {
    const msgsSnap = await getDocs(
      query(
        collection(db, "ai_messages"),
        where("ownerUid", "==", ownerUid),
        where("conversationId", "==", conversationId)
      )
    );
    const batch = writeBatch(db);
    msgsSnap.docs.forEach((d) => batch.delete(d.ref));
    batch.delete(doc(db, "ai_conversations", conversationId));
    await batch.commit();
  } catch (err) {
    try {
      await deleteDoc(doc(db, "ai_conversations", conversationId));
    } catch {
      handleFirestoreError(err, OperationType.DELETE, `ai_conversations/${conversationId}`);
    }
  }
}

export async function submitAiFeedbackInFirebase(input: {
  conversationId: string;
  messageId: string;
  rating: "helpful" | "needs_improvement";
  module: "ai_assistant" | "crop_doctor";
  language: PreferredLanguage;
  toolsUsed?: string[];
}): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in to submit AI feedback.");
  const feedbackId = makeSafeId("fb");

  try {
    await setDoc(doc(db, "ai_feedback", feedbackId), {
      id: feedbackId,
      ownerUid: uid,
      conversationId: sanitizeText(input.conversationId, 128),
      messageId: sanitizeText(input.messageId, 128),
      rating: input.rating,
      module: input.module,
      language: input.language,
      toolsUsed: (input.toolsUsed || []).slice(0, 12).map((t) => sanitizeText(t, 80)),
      createdAt: serverTimestamp(),
    });
    if (input.messageId && !input.messageId.startsWith("local-")) {
      await updateDoc(doc(db, "ai_messages", input.messageId), {
        feedback: input.rating,
      }).catch(() => {});
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `ai_feedback/${feedbackId}`);
  }
}

export function subscribeAllAiFeedbackForAdmin(
  onData: (rows: AiFeedbackRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "ai_feedback"),
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ""),
            conversationId: String(raw.conversationId || ""),
            messageId: String(raw.messageId || ""),
            rating: raw.rating === "needs_improvement" ? "needs_improvement" : "helpful",
            module: raw.module === "crop_doctor" ? "crop_doctor" : "ai_assistant",
            language: (raw.language as PreferredLanguage) || "English",
            toolsUsed: Array.isArray(raw.toolsUsed) ? raw.toolsUsed.map(String) : [],
            createdAt: timestampToIso(raw.createdAt),
          } satisfies AiFeedbackRecord;
        })
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "ai_feedback");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}
