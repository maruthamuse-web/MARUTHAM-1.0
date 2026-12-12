import { getInMemoryAuthToken, resolveApiUrl } from "./apiClient";
import type {
  AiAssistantSuggestedLink,
  AiAttachmentMeta,
  FarmerReminderRecord,
  PreferredLanguage,
} from "../types/marutham";

export interface PendingReminderAction {
  title: string;
  cropName: string;
  reminderType: FarmerReminderRecord["reminderType"];
  dueDate: string;
  priority: FarmerReminderRecord["priority"];
  message: string;
}

export interface StreamAttachmentPayload {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  kind: "image" | "document";
  base64Data?: string;
  textContent?: string;
  previewDataUrl?: string;
}

export interface AssistantStreamDonePayload {
  reply: string;
  modelVersion: string;
  provider?: string;
  toolsUsed: string[];
  citations: string[];
  suggestedLinks: AiAssistantSuggestedLink[];
  pendingReminderAction?: PendingReminderAction | null;
  latencyMs?: number;
  tokenCount?: number;
  fallbackUsed?: boolean;
}

export interface AssistantStreamRequest {
  question: string;
  language: PreferredLanguage;
  history: Array<{ role: "user" | "assistant"; text: string }>;
  contextSummary?: string;
  farmerContext?: Record<string, unknown>;
  attachments?: StreamAttachmentPayload[];
  model?: string;
}

export interface AssistantStreamCallbacks {
  onStatus?: (message: string) => void;
  onToolStart?: (tool: string) => void;
  onToolDone?: (tool: string) => void;
  onDelta?: (delta: string) => void;
}

export interface OfflineQueuedPrompt {
  id: string;
  question: string;
  language: PreferredLanguage;
  createdAt: string;
}

const OFFLINE_QUEUE_KEY = "marutham_ai_offline_queue_v1";

export function loadOfflinePromptQueue(): OfflineQueuedPrompt[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function enqueueOfflinePrompt(
  question: string,
  language: PreferredLanguage
): OfflineQueuedPrompt[] {
  const next: OfflineQueuedPrompt[] = [
    ...loadOfflinePromptQueue().slice(-14),
    {
      id: `q_${Date.now().toString(36)}`,
      question,
      language,
      createdAt: new Date().toISOString(),
    },
  ];
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function removeOfflinePrompt(id: string): OfflineQueuedPrompt[] {
  const next = loadOfflinePromptQueue().filter((item) => item.id !== id);
  try {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
]);

const ALLOWED_TEXT_EXTENSIONS = new Set(["txt", "csv", "json"]);
const MAX_ASSISTANT_FILE_BYTES = 6 * 1024 * 1024; // 6 MB

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const commaIdx = result.indexOf(",");
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      resolve(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => reject(new Error(`Could not read ${file.name}.`));
    reader.readAsDataURL(file);
  });
}

export async function prepareAssistantAttachment(file: File): Promise<StreamAttachmentPayload> {
  if (file.size > MAX_ASSISTANT_FILE_BYTES) {
    throw new Error(`"${file.name}" exceeds the 6 MB per-file upload limit.`);
  }

  const ext = (file.name.split(".").pop() || "").toLowerCase();
  const mime = (file.type || "").toLowerCase();

  if (ALLOWED_IMAGE_MIME_TYPES.has(mime) || ["jpg", "jpeg", "png", "webp"].includes(ext)) {
    const dataUrl = await fileToDataUrl(file);
    const commaIdx = dataUrl.indexOf(",");
    const base64Data = commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl;
    const normalizedMime = mime === "image/jpg" || ext === "jpg" || ext === "jpeg"
      ? "image/jpeg"
      : ext === "png"
      ? "image/png"
      : ext === "webp"
      ? "image/webp"
      : mime;

    return {
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      mimeType: normalizedMime,
      sizeBytes: file.size,
      kind: "image",
      base64Data,
      previewDataUrl: dataUrl,
    };
  }

  if (mime === "application/pdf" || ext === "pdf") {
    const base64Data = await fileToBase64(file);
    return {
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      mimeType: "application/pdf",
      sizeBytes: file.size,
      kind: "document",
      base64Data,
    };
  }

  if (
    ALLOWED_TEXT_EXTENSIONS.has(ext) ||
    mime === "text/plain" ||
    mime === "text/csv" ||
    mime === "application/json"
  ) {
    const rawText = await file.text();
    const boundedText = rawText.slice(0, 18000);
    return {
      id: `att_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
      name: file.name,
      mimeType:
        ext === "csv"
          ? "text/csv"
          : ext === "json"
          ? "application/json"
          : "text/plain",
      sizeBytes: file.size,
      kind: "document",
      textContent: boundedText,
    };
  }

  throw new Error(
    `Unsupported file "${file.name}". Please upload JPG, PNG, WEBP, PDF, TXT, CSV, or JSON files.`
  );
}

export function toAttachmentMeta(items: StreamAttachmentPayload[]): AiAttachmentMeta[] {
  return items.map(({ id, name, mimeType, sizeBytes, kind, previewDataUrl }) => ({
    id,
    name,
    mimeType,
    sizeBytes,
    kind,
    ...(previewDataUrl ? { previewDataUrl } : {}),
  }));
}

export async function streamMaruthamAssistantClient(
  payload: AssistantStreamRequest,
  callbacks: AssistantStreamCallbacks,
  signal?: AbortSignal
): Promise<AssistantStreamDonePayload> {
  const token = getInMemoryAuthToken();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "text/event-stream",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const controller = new AbortController();
  const timeoutHandle = window.setTimeout(() => {
    controller.abort();
  }, 60000);
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    signal.addEventListener("abort", onParentAbort, { once: true });
  }

  let res: Response;
  try {
    res = await fetch(resolveApiUrl("/api/ai/assistant/stream"), {
      method: "POST",
      headers,
      body: JSON.stringify({
        ...payload,
        attachments: (payload.attachments || []).map(({ previewDataUrl: _omit, ...rest }) => rest),
      }),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timeoutHandle);
    signal?.removeEventListener("abort", onParentAbort);
  }

  if (!res.ok) {
    const errJson = await res.json().catch(() => ({}));
    const msg =
      typeof errJson?.error === "string" && errJson.error.trim()
        ? errJson.error
        : `Assistant request failed (${res.status}).`;
    throw new Error(msg);
  }

  if (!res.body) {
    throw new Error("Streaming response stream unavailable.");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let donePayload: AssistantStreamDonePayload | null = null;

  const processEventBlock = (block: string) => {
    const lines = block.split("\n");
    let eventName = "message";
    const dataLines: string[] = [];

    for (const rawLine of lines) {
      const line = rawLine.trimEnd();
      if (line.startsWith("event:")) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith("data:")) {
        dataLines.push(line.slice(5).trim());
      }
    }

    if (dataLines.length === 0) return;
    const rawData = dataLines.join("\n");
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(rawData) as Record<string, unknown>;
    } catch {
      return;
    }

    if (eventName === "status" && typeof parsed.message === "string") {
      callbacks.onStatus?.(parsed.message);
    } else if (eventName === "tool_start" && typeof parsed.tool === "string") {
      callbacks.onToolStart?.(parsed.tool);
    } else if (eventName === "tool_done" && typeof parsed.tool === "string") {
      callbacks.onToolDone?.(parsed.tool);
    } else if (eventName === "delta" && typeof parsed.text === "string") {
      callbacks.onDelta?.(parsed.text);
    } else if (eventName === "done") {
      donePayload = parsed as unknown as AssistantStreamDonePayload;
    } else if (eventName === "aborted") {
      const err = new Error("Generation stopped by user.");
      err.name = "AbortError";
      throw err;
    } else if (eventName === "error") {
      throw new Error(
        typeof parsed.error === "string" ? parsed.error : "Marutham AI encountered an error."
      );
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let sepIdx = buffer.indexOf("\n\n");
    while (sepIdx !== -1) {
      const block = buffer.slice(0, sepIdx);
      buffer = buffer.slice(sepIdx + 2);
      if (block.trim()) {
        processEventBlock(block);
      }
      sepIdx = buffer.indexOf("\n\n");
    }
  }

  if (buffer.trim()) {
    processEventBlock(buffer);
  }

  if (!donePayload) {
    throw new Error("Assistant response ended unexpectedly without completion.");
  }

  return donePayload;
}
