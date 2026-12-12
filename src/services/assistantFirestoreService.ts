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
  AiAttachmentMeta,
  AiConversationRecord,
  AiFeedbackRecord,
  AiRuntimeConfig,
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

function sanitizeAttachmentList(items?: AiAttachmentMeta[]): AiAttachmentMeta[] {
  if (!Array.isArray(items) || items.length === 0) return [];
  return items.slice(0, 4).map((a) => ({
    id: sanitizeText(a.id || makeSafeId("att"), 64),
    name: sanitizeText(a.name || "attachment", 120),
    mimeType: sanitizeText(a.mimeType || "application/octet-stream", 100),
    sizeBytes: Math.max(0, Number(a.sizeBytes) || 0),
    kind: a.kind === "image" ? "image" : "document",
  }));
}

export const DEFAULT_AI_RUNTIME_CONFIG: AiRuntimeConfig = {
  id: "runtime",
  enabled: true,
  primaryProvider: "gemini",
  primaryModel: "gemini-4-hydrogen",
  fallbackProvider: "none",
  fallbackModel: "gpt-4o-mini",
  rateLimitPerMinute: 30,
  systemGuidanceNote: "",
  updatedByEmail: "system",
  updatedAt: "",
};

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
          const attachRaw = Array.isArray(raw.attachments) ? raw.attachments : [];
          return {
            id: String(raw.id || d.id),
            conversationId: String(raw.conversationId || conversationId),
            ownerUid: String(raw.ownerUid || ownerUid),
            role: raw.role === "user" ? "user" : "assistant",
            content: String(raw.content || ""),
            language: raw.language ? (String(raw.language) as PreferredLanguage) : undefined,
            modelVersion: typeof raw.modelVersion === "string" ? raw.modelVersion : undefined,
            provider: typeof raw.provider === "string" ? raw.provider : undefined,
            toolsUsed: Array.isArray(raw.toolsUsed) ? raw.toolsUsed.map(String) : undefined,
            citations: Array.isArray(raw.citations) ? raw.citations.map(String) : undefined,
            suggestedLinks: linksRaw
              .filter((l): l is Record<string, unknown> => Boolean(l) && typeof l === "object")
              .map((l) => ({
                label: String(l.label || "Open"),
                path: String(l.path || "/"),
                reason: typeof l.reason === "string" ? l.reason : undefined,
              })),
            attachments: attachRaw
              .filter((a): a is Record<string, unknown> => Boolean(a) && typeof a === "object")
              .map((a) => ({
                id: String(a.id || makeSafeId("att")),
                name: String(a.name || "attachment"),
                mimeType: String(a.mimeType || "application/octet-stream"),
                sizeBytes: Number(a.sizeBytes) || 0,
                kind: a.kind === "image" ? "image" : "document",
              })),
            latencyMs: typeof raw.latencyMs === "number" ? raw.latencyMs : undefined,
            tokenCount: typeof raw.tokenCount === "number" ? raw.tokenCount : undefined,
            editedAt: typeof raw.editedAt === "string" ? raw.editedAt : undefined,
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
      content: sanitizeText(input.greetingText, 24000),
      language: input.language,
      modelVersion: "gemini-4-hydrogen",
      provider: "marutham",
      toolsUsed: [],
      citations: [],
      suggestedLinks: [],
      attachments: [],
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
  provider?: string;
  toolsUsed?: string[];
  citations?: string[];
  suggestedLinks?: Array<{ label: string; path: string; reason?: string }>;
  attachments?: AiAttachmentMeta[];
  latencyMs?: number;
  tokenCount?: number;
  nextTitleIfFirstUserMsg?: string;
  nextMessageCount?: number;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Sign in to save messages.");
  const msgId = makeSafeId("msg");

  const payload: Record<string, unknown> = {
    id: msgId,
    conversationId: sanitizeText(input.conversationId, 128),
    ownerUid: uid,
    role: input.role,
    content: sanitizeText(input.content, 24000),
    language: input.language,
    modelVersion: sanitizeText(input.modelVersion || "gemini-4-hydrogen", 80),
    provider: sanitizeText(input.provider || "gemini", 60),
    toolsUsed: (input.toolsUsed || []).slice(0, 14).map((t) => sanitizeText(t, 80)),
    citations: (input.citations || []).slice(0, 14).map((c) => sanitizeText(c, 200)),
    suggestedLinks: (input.suggestedLinks || []).slice(0, 8).map((l) => ({
      label: sanitizeText(l.label, 80),
      path: sanitizeText(l.path, 120),
      reason: sanitizeText(l.reason || "", 200),
    })),
    attachments: sanitizeAttachmentList(input.attachments),
    feedback: null,
    createdAt: serverTimestamp(),
  };

  if (typeof input.latencyMs === "number" && Number.isFinite(input.latencyMs)) {
    payload.latencyMs = Math.max(0, Math.min(600000, Math.round(input.latencyMs)));
  }
  if (typeof input.tokenCount === "number" && Number.isFinite(input.tokenCount)) {
    payload.tokenCount = Math.max(0, Math.min(1000000, Math.round(input.tokenCount)));
  }

  try {
    await setDoc(doc(db, "ai_messages", msgId), payload);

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

export async function renameAiConversationInFirebase(
  conversationId: string,
  newTitle: string
): Promise<void> {
  const cleanTitle = sanitizeText(newTitle, 160);
  if (!cleanTitle) throw new Error("Conversation title cannot be empty.");
  try {
    await updateDoc(doc(db, "ai_conversations", conversationId), {
      title: cleanTitle,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ai_conversations/${conversationId}`);
  }
}

export async function editUserMessageAndTruncateAfterInFirebase(
  ownerUid: string,
  conversationId: string,
  messageId: string,
  newContent: string,
  language: PreferredLanguage
): Promise<number> {
  const cleanContent = sanitizeText(newContent, 24000);
  if (!cleanContent) throw new Error("Message cannot be empty.");

  try {
    const snap = await getDocs(
      query(
        collection(db, "ai_messages"),
        where("ownerUid", "==", ownerUid),
        where("conversationId", "==", conversationId)
      )
    );
    const ordered = snap.docs
      .map((d) => ({
        id: d.id,
        ref: d.ref,
        createdAt: timestampToIso(d.data().createdAt),
      }))
      .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));

    const targetIdx = ordered.findIndex((m) => m.id === messageId);
    const toDelete = targetIdx >= 0 ? ordered.slice(targetIdx + 1) : [];
    const remainingCount = targetIdx >= 0 ? targetIdx + 1 : ordered.length;

    const batch = writeBatch(db);
    if (!messageId.startsWith("local-")) {
      batch.update(doc(db, "ai_messages", messageId), {
        content: cleanContent,
        editedAt: new Date().toISOString(),
        language,
      });
    }
    for (const item of toDelete) {
      batch.delete(item.ref);
    }
    batch.update(doc(db, "ai_conversations", conversationId), {
      lastMessagePreview: sanitizeText(cleanContent, 160),
      language,
      messageCount: remainingCount,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return remainingCount;
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `ai_messages/${messageId}`);
    return 0;
  }
}

export async function truncateConversationMessagesAfterInFirebase(
  ownerUid: string,
  conversationId: string,
  targetMessageId: string,
  inclusive: boolean = true
): Promise<number> {
  try {
    const snap = await getDocs(
      query(
        collection(db, "ai_messages"),
        where("ownerUid", "==", ownerUid),
        where("conversationId", "==", conversationId)
      )
    );
    const ordered = snap.docs
      .map((d) => ({
        id: d.id,
        ref: d.ref,
        createdAt: timestampToIso(d.data().createdAt),
      }))
      .sort((a, b) => (a.createdAt > b.createdAt ? 1 : -1));

    const idx = ordered.findIndex((m) => m.id === targetMessageId);
    if (idx < 0) return ordered.length;

    const deleteStart = inclusive ? idx : idx + 1;
    const toDelete = ordered.slice(deleteStart);
    if (toDelete.length === 0) return ordered.length;

    const batch = writeBatch(db);
    for (const item of toDelete) {
      batch.delete(item.ref);
    }
    batch.update(doc(db, "ai_conversations", conversationId), {
      messageCount: deleteStart,
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return deleteStart;
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `ai_messages/${targetMessageId}`);
    return 0;
  }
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
      toolsUsed: (input.toolsUsed || []).slice(0, 14).map((t) => sanitizeText(t, 80)),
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

export function subscribeAiRuntimeConfig(
  onData: (config: AiRuntimeConfig) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, "ai_settings", "runtime"),
    (snap) => {
      if (!snap.exists()) {
        onData({ ...DEFAULT_AI_RUNTIME_CONFIG });
        return;
      }
      const raw = snap.data();
      onData({
        id: "runtime",
        enabled: typeof raw.enabled === "boolean" ? raw.enabled : true,
        primaryProvider:
          raw.primaryProvider === "openai_compatible" ? "openai_compatible" : "gemini",
        primaryModel: String(raw.primaryModel || "gemini-4-hydrogen"),
        fallbackProvider:
          raw.fallbackProvider === "gemini" || raw.fallbackProvider === "openai_compatible"
            ? raw.fallbackProvider
            : "none",
        fallbackModel: String(raw.fallbackModel || "gpt-4o-mini"),
        rateLimitPerMinute: Math.max(1, Math.min(600, Number(raw.rateLimitPerMinute) || 30)),
        systemGuidanceNote: String(raw.systemGuidanceNote || ""),
        updatedByEmail: String(raw.updatedByEmail || "admin"),
        updatedAt: timestampToIso(raw.updatedAt),
      });
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error("Could not read AI runtime config."));
    }
  );
}

export async function saveAiRuntimeConfigInFirebase(
  config: Omit<AiRuntimeConfig, "id" | "updatedAt">,
  actorEmail: string
): Promise<void> {
  try {
    await setDoc(doc(db, "ai_settings", "runtime"), {
      id: "runtime",
      enabled: Boolean(config.enabled),
      primaryProvider:
        config.primaryProvider === "openai_compatible" ? "openai_compatible" : "gemini",
      primaryModel: sanitizeText(config.primaryModel || "gemini-4-hydrogen", 100),
      fallbackProvider:
        config.fallbackProvider === "gemini" || config.fallbackProvider === "openai_compatible"
          ? config.fallbackProvider
          : "none",
      fallbackModel: sanitizeText(config.fallbackModel || "", 100),
      rateLimitPerMinute: Math.max(1, Math.min(600, Number(config.rateLimitPerMinute) || 30)),
      systemGuidanceNote: sanitizeText(config.systemGuidanceNote || "", 1000),
      updatedByEmail: sanitizeText(actorEmail || "admin", 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, "ai_settings/runtime");
  }
}
