import { GoogleGenAI, Type, ThinkingLevel, type Content } from "@google/genai";
import {
  executeMaruthamTool,
  MARUTHAM_TOOL_DECLARATIONS,
  type AssistantFarmerContext,
  type PendingReminderAction,
  type SuggestedModuleLink,
  type ToolExecutionContext,
} from "./geminiToolHandlers.ts";

let cachedAi: GoogleGenAI | null = null;

function getAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || !apiKey.trim()) {
    throw new Error("GEMINI_API_KEY is not configured in Settings > Secrets.");
  }
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: apiKey.trim(),
      httpOptions: {
        headers: {
          "User-Agent": "aistudio-build",
        },
      },
    });
  }
  return cachedAi;
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function isTransientGeminiError(err: unknown): boolean {
  if (!err) return false;
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes("503") ||
    msg.includes("429") ||
    msg.includes("UNAVAILABLE") ||
    msg.includes("RESOURCE_EXHAUSTED") ||
    msg.includes("high demand") ||
    msg.includes("Spikes in demand") ||
    msg.includes("temporarily unavailable") ||
    msg.includes("try again later") ||
    msg.includes("overloaded") ||
    msg.includes("fetch failed") ||
    msg.includes("ECONNRESET") ||
    msg.includes("ETIMEDOUT") ||
    msg.includes("socket hang up")
  );
}

export function formatGeminiErrorMessage(err: unknown): string {
  if (!err) return "An unexpected error occurred while communicating with the AI service.";
  const rawMsg = err instanceof Error ? err.message : String(err);

  try {
    const parsed = JSON.parse(rawMsg) as { error?: { code?: number; message?: string; status?: string }; message?: string };
    const innerMsg = parsed.error?.message || parsed.message;
    if (innerMsg) {
      if (
        parsed.error?.code === 503 ||
        parsed.error?.status === "UNAVAILABLE" ||
        innerMsg.includes("high demand") ||
        innerMsg.includes("Spikes in demand")
      ) {
        return "The AI model is experiencing a temporary surge in demand. Please try again in a few moments.";
      }
      if (
        parsed.error?.code === 429 ||
        parsed.error?.status === "RESOURCE_EXHAUSTED" ||
        innerMsg.includes("quota") ||
        innerMsg.includes("rate limit")
      ) {
        return "AI usage rate limit reached. Please wait a moment before trying again.";
      }
      return innerMsg;
    }
  } catch {
    const jsonMatch = rawMsg.match(/\{[\s\S]*"message"[\s\S]*\}/);
    if (jsonMatch) {
      try {
        const sub = JSON.parse(jsonMatch[0]) as { error?: { message?: string }; message?: string };
        const inner = sub.error?.message || sub.message;
        if (inner) {
          if (
            inner.includes("high demand") ||
            inner.includes("503") ||
            inner.includes("UNAVAILABLE") ||
            inner.includes("Spikes in demand")
          ) {
            return "The AI model is experiencing a temporary surge in demand. Please try again in a few moments.";
          }
          return inner;
        }
      } catch {
        // ignore
      }
    }
  }

  if (
    rawMsg.includes("503") ||
    rawMsg.includes("high demand") ||
    rawMsg.includes("UNAVAILABLE") ||
    rawMsg.includes("Spikes in demand")
  ) {
    return "The AI model is experiencing a temporary surge in demand. Please try again in a few moments.";
  }
  if (rawMsg.includes("429") || rawMsg.includes("RESOURCE_EXHAUSTED")) {
    return "AI usage rate limit reached. Please wait a moment before trying again.";
  }
  if (rawMsg.includes("GEMINI_API_KEY")) {
    return "GEMINI_API_KEY is not configured in Settings > Secrets.";
  }

  return rawMsg;
}

export interface CropDoctorImagePart {
  imageBase64: string;
  mimeType: string;
}

export interface CropDoctorInput {
  images?: CropDoctorImagePart[];
  imageBase64?: string;
  mimeType?: string;
  cropName?: string;
  growthStage?: string;
  state?: string;
  district?: string;
  symptoms?: string;
  language?: string;
  datasetContext?: string;
  weatherSummary?: string;
  soilSummary?: string;
}

export interface CropDoctorAlternativeExplanation {
  title: string;
  category: string;
  reason: string;
}

export interface CropDoctorAnalysisOutput {
  identifiedCrop: string;
  diagnosisTitle: string;
  pathogenCategory: string;
  severityLevel: string;
  confidenceScore: number | null;
  expertVerificationRequired: boolean;
  uncertaintyExplanation: string;
  imageQualityAdequate: boolean;
  retakePhotoGuidance: string;
  weatherInteractionNote: string;
  possibleCauses: string[];
  alternativeExplanations: CropDoctorAlternativeExplanation[];
  symptomsObserved: string[];
  organicTreatment: string[];
  chemicalTreatment: string[];
  preventionChecklist: string[];
  whenToCallExpert: string;
  referenceSources: string[];
  modelVersion: string;
}

export const CROP_DOCTOR_PRIMARY_MODEL = "gemini-3.1-flash-lite";
export const CROP_DOCTOR_FALLBACK_MODEL = "gemini-4-hydrogen";

export const MARUTHAM_GEMINI_MODEL = "gemini-4-hydrogen";
export const MARUTHAM_BACKUP_MODEL = "gemini-3.1-flash-lite";
export const SUPPORTED_GEMINI_MODELS = new Set(["gemini-4-hydrogen", "gemini-3.1-flash-lite"]);

const PERSONALIZED_OR_LIVE_RE =
  /\b(my|mine|me|our|weather|rain|forecast|temperature|today|price|mandi|rate|market|expense|income|profit|reminder|schedule|eligible|eligibility|scheme|plot|soil\s*card|profile|this\s*week|tomorrow)\b/i;

interface CachedAssistantEntry {
  output: AssistantResponseOutput;
  expiresAt: number;
}

const GENERAL_RESPONSE_CACHE = new Map<string, CachedAssistantEntry>();
const CACHE_TTL_MS = 15 * 60 * 1000;
const CACHE_MAX_ENTRIES = 120;

export function clearAssistantCache(): number {
  const count = GENERAL_RESPONSE_CACHE.size;
  GENERAL_RESPONSE_CACHE.clear();
  return count;
}

export function getAssistantCacheStats() {
  const now = Date.now();
  let activeEntries = 0;
  for (const entry of GENERAL_RESPONSE_CACHE.values()) {
    if (entry.expiresAt > now) activeEntries += 1;
  }
  return {
    totalCachedEntries: GENERAL_RESPONSE_CACHE.size,
    activeEntries,
    ttlMinutes: Math.round(CACHE_TTL_MS / 60000),
    maxEntries: CACHE_MAX_ENTRIES,
  };
}

function getCacheKey(question: string, language: string, model: string): string {
  return `${model}::${language.toLowerCase()}::${question.trim().toLowerCase().replace(/\s+/g, " ")}`;
}

function canUseResponseCache(input: AssistantMessageInput): boolean {
  if ((input.attachments || []).length > 0) return false;
  if ((input.history || []).length > 2) return false;
  if (input.question.length > 220) return false;
  if (PERSONALIZED_OR_LIVE_RE.test(input.question)) return false;
  return true;
}

function getThinkingConfigForModel(_modelId: string) {
  return { thinkingLevel: ThinkingLevel.HIGH };
}

function summarizeConversationTurns(
  history: Array<{ role: "user" | "assistant"; text: string }>
): { summaryNote: string; recentTurns: Array<{ role: "user" | "assistant"; text: string }> } {
  const valid = history.filter((h) => h?.text?.trim());
  if (valid.length <= 6) {
    return { summaryNote: "", recentTurns: valid };
  }
  const older = valid.slice(0, valid.length - 6);
  const recentTurns = valid.slice(-6);
  const compactLines = older
    .slice(-8)
    .map((turn) => {
      const clean = turn.text.replace(/\s+/g, " ").trim().slice(0, 140);
      return `${turn.role === "assistant" ? "AI" : "Farmer"}: ${clean}${turn.text.length > 140 ? "..." : ""}`;
    });
  return {
    summaryNote: `Earlier Conversation Summary (${older.length} prior turns):\n${compactLines.join("\n")}`,
    recentTurns,
  };
}

export async function generateContentWithRetryAndFallback(params: {
  primaryModel: string;
  fallbackModel?: string;
  contents: Parameters<GoogleGenAI["models"]["generateContent"]>[0]["contents"];
  config?: Parameters<GoogleGenAI["models"]["generateContent"]>[0]["config"];
  onModelSwitch?: (model: string) => void;
}) {
  const ai = getAiClient();
  const primary = params.primaryModel;
  const fallback = params.fallbackModel && params.fallbackModel !== primary ? params.fallbackModel : undefined;
  const delays = [350, 900];

  const attemptModel = async (modelId: string, baseConfig?: Parameters<GoogleGenAI["models"]["generateContent"]>[0]["config"]) => {
    const cfg = {
      ...baseConfig,
      thinkingConfig: baseConfig?.thinkingConfig || getThinkingConfigForModel(modelId),
    };
    let lastErr: unknown = null;
    for (let attempt = 0; attempt <= delays.length; attempt += 1) {
      try {
        return await ai.models.generateContent({
          model: modelId,
          contents: params.contents,
          config: cfg,
        });
      } catch (err) {
        lastErr = err;
        if (!isTransientGeminiError(err) || attempt === delays.length) {
          throw err;
        }
        const jitter = Math.floor(Math.random() * 180);
        await sleep(delays[attempt] + jitter);
      }
    }
    throw lastErr;
  };

  try {
    return await attemptModel(primary, params.config);
  } catch (err1) {
    if (!isTransientGeminiError(err1) || !fallback) {
      throw new Error(formatGeminiErrorMessage(err1));
    }
    params.onModelSwitch?.(fallback);
    try {
      return await attemptModel(fallback, params.config);
    } catch (err2) {
      throw new Error(formatGeminiErrorMessage(err2));
    }
  }
}

export interface AiAttachmentInput {
  name: string;
  mimeType: string;
  dataBase64?: string;
  textContent?: string;
}

export interface AssistantMessageInput {
  question: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  language?: string;
  contextSummary?: string;
  farmerContext?: AssistantFarmerContext;
  attachments?: AiAttachmentInput[];
  modelOverride?: string;
  providerOverride?: "gemini" | "openai_compatible";
  fallbackProvider?: "none" | "gemini" | "openai_compatible";
  fallbackModel?: string;
  systemGuidanceNote?: string;
}

export interface AssistantResponseOutput {
  reply: string;
  modelVersion: string;
  provider: string;
  fallbackUsed: boolean;
  cached?: boolean;
  toolsUsed: string[];
  citations: string[];
  suggestedLinks: SuggestedModuleLink[];
  pendingReminderAction: PendingReminderAction | null;
  tokenCount?: number;
  latencyMs?: number;
}

export interface AssistantStreamCallbacks {
  onStatus?: (message: string) => void;
  onToolStart?: (toolName: string) => void;
  onToolDone?: (toolName: string) => void;
  onDelta?: (chunkText: string) => void;
}

function buildAssistantSystemInstruction(input: AssistantMessageInput, historySummaryNote = ""): string {
  const lang = input.language || "English";
  return [
    `You are Marutham AI, an intelligent, honest, practical agricultural advisor assisting Indian farmers.`,
    `STRICT LANGUAGE RULE: Always respond completely and naturally in ${lang} (native script when applicable, e.g., Tamil, Hindi, Telugu, Kannada, Malayalam, Marathi, Bengali, Punjabi, Gujarati, Assamese, Odia, or English) using clean Markdown formatting (headings, concise bullet points, comparison tables when helpful).`,
    `SCIENTIFIC ACCURACY RULE: Even when answering in ${lang}, keep scientific botanical names (e.g., Oryza sativa, Solanum lycopersicum), active chemical ingredients / formulations (e.g., Tricyclazole 75 WP, Mancozeb 75 WP, Azoxystrobin 23 SC, NPK ratios), and official scheme codes/URLs technically accurate and recognizable alongside clear farmer-friendly explanations in ${lang}.`,
    `Understand regional Indian farming terminology across languages (such as Kharif, Rabi, Zaid, Kuruvai, Samba, Thaladi, Bigha, Guntha, Cent, Acre, Borewell, Drip, Vermicompost, Jeevamrutham, Panchagavya, Neem Cake, KVK, FPO, MSP, APMC).`,
    `Provide realistic, region-grounded quantities (kg/acre, ml/litre, days after sowing) and practical safety notes tailored to the farmer's location, soil, irrigation, and crops whenever provided.`,
    `You have access to 18 Marutham tools covering verified schemes, scheme eligibility, live Open-Meteo weather, mandi rates, crop knowledge, PlantVillage & IP102 disease/pest library, crop calendar, farm profile, soil reference, fertilizer calculator, profit calculator, irrigation advisor, expenses, income, experts, crop image diagnosis links, farm reminders, and module navigation.`,
    `CRITICAL RULES:`,
    `1. Call appropriate tools whenever the farmer asks about schemes, weather, mandi prices, pests/diseases, fertilizer dosages, farm profitability, irrigation scheduling, soil, crop calendar, or their farm records.`,
    `2. NEVER fabricate government schemes, URLs, subsidy amounts, weather readings, mandi prices, or farm expenses.`,
    `3. When images or documents (crop photos, soil test PDFs, scheme notices, CSVs) are attached, inspect them carefully and answer directly based on their visible/extracted contents.`,
    `4. If asked to identify a crop disease or pest from symptoms without clear images, also call analyse_crop_image so the farmer gets a direct link to AI Crop Doctor.`,
    `5. When creating a reminder, pass confirmed=false unless the user explicitly confirmed the reminder details.`,
    input.systemGuidanceNote?.trim()
      ? `Administrator Guidance:\n${input.systemGuidanceNote.trim().slice(0, 800)}`
      : "",
    historySummaryNote || "",
    input.contextSummary
      ? `Current Farmer & Platform Context:\n${input.contextSummary}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}

function buildUserTurnParts(
  question: string,
  attachments?: AiAttachmentInput[]
): Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> {
  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  for (const att of (attachments || []).slice(0, 4)) {
    if (!att) continue;
    if (att.dataBase64 && (att.mimeType.startsWith("image/") || att.mimeType === "application/pdf")) {
      parts.push({
        inlineData: {
          mimeType: att.mimeType,
          data: att.dataBase64,
        },
      });
    } else if (att.textContent) {
      parts.push({
        text: `[Attached Document: ${att.name} (${att.mimeType})]\n${att.textContent.slice(0, 18000)}`,
      });
    }
  }
  parts.push({ text: question.trim() });
  return parts;
}

async function runGeminiAssistantStream(
  input: AssistantMessageInput,
  modelId: string,
  callbacks: AssistantStreamCallbacks,
  abortSignal?: AbortSignal
): Promise<AssistantResponseOutput> {
  const startTime = Date.now();
  const ai = getAiClient();
  let resolvedModel = SUPPORTED_GEMINI_MODELS.has(modelId) ? modelId : MARUTHAM_GEMINI_MODEL;
  const backupModel = resolvedModel === MARUTHAM_BACKUP_MODEL ? MARUTHAM_GEMINI_MODEL : MARUTHAM_BACKUP_MODEL;

  const { summaryNote, recentTurns } = summarizeConversationTurns(input.history || []);
  const systemInstruction = buildAssistantSystemInstruction(input, summaryNote);

  const contents: Content[] = [];
  for (const h of recentTurns) {
    if (!h?.text?.trim()) continue;
    contents.push({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.text.trim() }],
    });
  }
  contents.push({
    role: "user",
    parts: buildUserTurnParts(input.question, input.attachments),
  });

  const toolCtx: ToolExecutionContext = {
    farmerContext: input.farmerContext,
    citations: new Set<string>(),
    suggestedLinks: new Map<string, SuggestedModuleLink>(),
    toolsUsed: [],
    pendingReminderAction: null,
  };

  let finalText = "";
  let totalTokens = 0;
  let switchedModel = false;
  const maxLoops = 5;

  for (let step = 0; step < maxLoops; step += 1) {
    if (abortSignal?.aborted) {
      throw new DOMException("Generation stopped by user.", "AbortError");
    }

    callbacks.onStatus?.(
      step === 0 ? "Analyzing question & agricultural context..." : "Synthesizing grounded response..."
    );

    const candidatePlan: Array<{ model: string; waitMs: number }> = [
      { model: resolvedModel, waitMs: 0 },
      { model: resolvedModel, waitMs: 350 + Math.floor(Math.random() * 150) },
      { model: backupModel, waitMs: 200 },
      { model: backupModel, waitMs: 800 + Math.floor(Math.random() * 200) },
    ];

    let collectedParts: Array<Record<string, unknown>> = [];
    let collectedFunctionCalls: Array<{ id?: string; name?: string; args?: unknown }> = [];
    let stepText = "";
    let stepSucceeded = false;
    let lastStepErr: unknown = null;

    for (let idx = 0; idx < candidatePlan.length; idx += 1) {
      const candidate = candidatePlan[idx];
      if (abortSignal?.aborted) {
        throw new DOMException("Generation stopped by user.", "AbortError");
      }
      if (candidate.waitMs > 0) {
        await sleep(candidate.waitMs);
      }

      const activeModel = candidate.model;
      if (activeModel !== resolvedModel) {
        switchedModel = true;
        resolvedModel = activeModel;
        callbacks.onStatus?.("Switching to high-availability AI engine...");
      }

      collectedParts = [];
      collectedFunctionCalls = [];
      let emittedDeltaCount = 0;
      const timeoutMs = 42000;
      const timeoutController = new AbortController();
      const timeoutHandle = setTimeout(() => timeoutController.abort(), timeoutMs);
      const onParentAbort = () => timeoutController.abort();
      abortSignal?.addEventListener("abort", onParentAbort, { once: true });

      try {
        const streamResult = await ai.models.generateContentStream({
          model: activeModel,
          contents,
          config: {
            systemInstruction,
            thinkingConfig: getThinkingConfigForModel(activeModel),
            tools: [{ functionDeclarations: MARUTHAM_TOOL_DECLARATIONS }],
            abortSignal: timeoutController.signal,
          },
        });

        for await (const chunk of streamResult) {
          if (abortSignal?.aborted) {
            throw new DOMException("Generation stopped by user.", "AbortError");
          }

          if (chunk.usageMetadata?.totalTokenCount) {
            totalTokens = Math.max(totalTokens, chunk.usageMetadata.totalTokenCount);
          }

          const candidateParts = chunk.candidates?.[0]?.content?.parts;
          if (Array.isArray(candidateParts) && candidateParts.length > 0) {
            for (const p of candidateParts) {
              collectedParts.push(p as Record<string, unknown>);
            }
          }

          if (chunk.functionCalls && chunk.functionCalls.length > 0) {
            for (const fc of chunk.functionCalls) {
              collectedFunctionCalls.push(fc);
            }
          }

          const delta = chunk.text || "";
          if (delta && collectedFunctionCalls.length === 0) {
            stepText += delta;
            emittedDeltaCount += 1;
            callbacks.onDelta?.(delta);
          }
        }

        stepSucceeded = true;
        break;
      } catch (err) {
        if (abortSignal?.aborted) {
          throw new DOMException("Generation stopped by user.", "AbortError");
        }
        lastStepErr = err;
        // Never duplicate text if partial chunks were already streamed to client; preserve partial text if substantial
        if (emittedDeltaCount > 0 && stepText.trim().length > 80) {
          stepSucceeded = true;
          break;
        }
        stepText = "";
        if (!isTransientGeminiError(err) && idx < candidatePlan.length - 1) {
          // Allow fallback model try even on unexpected model errors
          if (candidatePlan[idx + 1].model === activeModel) {
            continue;
          }
        }
      } finally {
        clearTimeout(timeoutHandle);
        abortSignal?.removeEventListener("abort", onParentAbort);
      }
    }

    if (!stepSucceeded) {
      throw new Error(formatGeminiErrorMessage(lastStepErr));
    }

    if (collectedParts.length > 0) {
      contents.push({
        role: "model",
        parts: collectedParts as Content["parts"],
      });
    } else if (stepText) {
      contents.push({
        role: "model",
        parts: [{ text: stepText }],
      });
    }

    if (collectedFunctionCalls.length > 0) {
      const responseParts: Array<{
        functionResponse: {
          id?: string;
          name: string;
          response: { output: Record<string, unknown> };
        };
      }> = [];

      for (const call of collectedFunctionCalls) {
        if (abortSignal?.aborted) {
          throw new DOMException("Generation stopped by user.", "AbortError");
        }
        const callName = call.name || "navigate_to_module";
        callbacks.onToolStart?.(callName);
        const callArgs =
          call.args && typeof call.args === "object"
            ? (call.args as Record<string, unknown>)
            : {};
        const output = await executeMaruthamTool(callName, callArgs, toolCtx);
        callbacks.onToolDone?.(callName);
        responseParts.push({
          functionResponse: {
            ...(call.id ? { id: call.id } : {}),
            name: callName,
            response: { output },
          },
        });
      }

      contents.push({
        role: "user",
        parts: responseParts,
      });
      continue;
    }

    finalText = stepText.trim();
    break;
  }

  if (!finalText) {
    throw new Error("Marutham AI could not synthesize a response. Please try again.");
  }

  return {
    reply: finalText,
    modelVersion: resolvedModel,
    provider: "gemini",
    fallbackUsed: switchedModel,
    toolsUsed: Array.from(new Set(toolCtx.toolsUsed)),
    citations: Array.from(toolCtx.citations),
    suggestedLinks: Array.from(toolCtx.suggestedLinks.values()),
    pendingReminderAction: toolCtx.pendingReminderAction,
    tokenCount: totalTokens || undefined,
    latencyMs: Date.now() - startTime,
  };
}

async function runOpenAiCompatibleStream(
  input: AssistantMessageInput,
  modelId: string,
  callbacks: AssistantStreamCallbacks,
  abortSignal?: AbortSignal
): Promise<AssistantResponseOutput> {
  const startTime = Date.now();
  const apiKey = process.env.OPENAI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("OPENAI_API_KEY is not configured in server environment variables.");
  }
  const baseUrl = (process.env.OPENAI_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
  const resolvedModel = modelId?.trim() || "gpt-4o-mini";
  const systemInstruction = buildAssistantSystemInstruction(input);

  const userContentParts: Array<Record<string, unknown>> = [];
  let textBuffer = input.question.trim();

  for (const att of (input.attachments || []).slice(0, 4)) {
    if (att.dataBase64 && att.mimeType.startsWith("image/")) {
      userContentParts.push({
        type: "image_url",
        image_url: { url: `data:${att.mimeType};base64,${att.dataBase64}` },
      });
    } else if (att.textContent) {
      textBuffer = `[Attached Document: ${att.name}]\n${att.textContent.slice(0, 14000)}\n\n${textBuffer}`;
    }
  }

  const messages: Array<{ role: string; content: string | Array<Record<string, unknown>> }> = [
    { role: "system", content: systemInstruction },
    ...(input.history || [])
      .slice(-10)
      .filter((h) => h?.text?.trim())
      .map((h) => ({
        role: h.role === "assistant" ? "assistant" : "user",
        content: h.text.trim(),
      })),
  ];

  if (userContentParts.length > 0) {
    messages.push({
      role: "user",
      content: [{ type: "text", text: textBuffer }, ...userContentParts],
    });
  } else {
    messages.push({ role: "user", content: textBuffer });
  }

  callbacks.onStatus?.("Connecting to configured backup AI provider...");

  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    signal: abortSignal,
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: resolvedModel,
      messages,
      stream: true,
    }),
  });

  if (!response.ok || !response.body) {
    const errText = await response.text().catch(() => "");
    throw new Error(
      `OpenAI-compatible provider returned HTTP ${response.status}${errText ? `: ${errText.slice(0, 200)}` : ""}`
    );
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let fullReply = "";

  while (true) {
    if (abortSignal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException("Generation stopped by user.", "AbortError");
    }
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() || "";

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        const parsed = JSON.parse(payload) as {
          choices?: Array<{ delta?: { content?: string } }>;
        };
        const delta = parsed.choices?.[0]?.delta?.content || "";
        if (delta) {
          fullReply += delta;
          callbacks.onDelta?.(delta);
        }
      } catch {
        // ignore partial JSON chunks
      }
    }
  }

  if (!fullReply.trim()) {
    throw new Error("Configured OpenAI-compatible provider returned an empty response.");
  }

  return {
    reply: fullReply.trim(),
    modelVersion: resolvedModel,
    provider: "openai_compatible",
    fallbackUsed: false,
    toolsUsed: [],
    citations: [],
    suggestedLinks: [],
    pendingReminderAction: null,
    latencyMs: Date.now() - startTime,
  };
}

export async function streamMaruthamAssistant(
  input: AssistantMessageInput,
  callbacks: AssistantStreamCallbacks = {},
  abortSignal?: AbortSignal
): Promise<AssistantResponseOutput> {
  const primaryProvider = input.providerOverride || "gemini";
  const primaryModel = input.modelOverride || MARUTHAM_GEMINI_MODEL;
  const fallbackProvider = input.fallbackProvider || "none";
  const fallbackModel = input.fallbackModel || MARUTHAM_BACKUP_MODEL;
  const lang = input.language || "English";

  // Serve cached non-personalized general agronomy knowledge responses immediately when eligible
  if (primaryProvider === "gemini" && canUseResponseCache(input)) {
    const cacheKey = getCacheKey(input.question, lang, primaryModel);
    const hit = GENERAL_RESPONSE_CACHE.get(cacheKey);
    if (hit && Date.now() < hit.expiresAt) {
      callbacks.onStatus?.("Serving verified cached agronomy response...");
      if (hit.output.reply) {
        callbacks.onDelta?.(hit.output.reply);
      }
      return {
        ...hit.output,
        cached: true,
        latencyMs: 12,
      };
    }
  }

  try {
    const result =
      primaryProvider === "openai_compatible"
        ? await runOpenAiCompatibleStream(input, primaryModel, callbacks, abortSignal)
        : await runGeminiAssistantStream(input, primaryModel, callbacks, abortSignal);

    if (
      primaryProvider === "gemini" &&
      canUseResponseCache(input) &&
      result.toolsUsed.length === 0 &&
      result.reply.length > 40
    ) {
      if (GENERAL_RESPONSE_CACHE.size >= CACHE_MAX_ENTRIES) {
        const oldestKey = GENERAL_RESPONSE_CACHE.keys().next().value;
        if (oldestKey) GENERAL_RESPONSE_CACHE.delete(oldestKey);
      }
      GENERAL_RESPONSE_CACHE.set(getCacheKey(input.question, lang, primaryModel), {
        output: result,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
    }

    return result;
  } catch (primaryErr) {
    if (primaryErr instanceof Error && primaryErr.name === "AbortError") {
      throw primaryErr;
    }

    if (fallbackProvider !== "none" && fallbackProvider !== primaryProvider) {
      callbacks.onStatus?.("Primary AI endpoint unavailable. Switching to configured backup provider...");
      const fallbackResult =
        fallbackProvider === "openai_compatible"
          ? await runOpenAiCompatibleStream(input, fallbackModel, callbacks, abortSignal)
          : await runGeminiAssistantStream(input, fallbackModel, callbacks, abortSignal);
      return {
        ...fallbackResult,
        fallbackUsed: true,
      };
    }

    throw new Error(formatGeminiErrorMessage(primaryErr));
  }
}

export async function askMaruthamAssistant(
  input: AssistantMessageInput
): Promise<AssistantResponseOutput> {
  return streamMaruthamAssistant(input, {});
}

export async function analyzeCropHealth(
  input: CropDoctorInput
): Promise<CropDoctorAnalysisOutput> {
  const lang = input.language || "English";

  const imageList: CropDoctorImagePart[] = [];
  if (Array.isArray(input.images) && input.images.length > 0) {
    for (const img of input.images.slice(0, 4)) {
      if (img?.imageBase64 && img?.mimeType) {
        imageList.push(img);
      }
    }
  } else if (input.imageBase64 && input.mimeType) {
    imageList.push({ imageBase64: input.imageBase64, mimeType: input.mimeType });
  }

  const promptText = [
    `You are MARUTHAM's Indian Agronomy AI Crop Doctor specialist.`,
    `STRICT LANGUAGE RULE: Write all descriptive text fields (diagnosisTitle, pathogenCategory, severityLevel, uncertaintyExplanation, retakePhotoGuidance, weatherInteractionNote, possibleCauses, alternativeExplanations, symptomsObserved, organicTreatment, chemicalTreatment, preventionChecklist, whenToCallExpert) strictly and naturally in ${lang}. Keep scientific botanical/pathogen names and chemical active ingredient formulations technically accurate.`,
    `Evaluate the crop issue directly from the farmer's data, reported symptoms, and uploaded photo against PlantVillage (foliar crop diseases), IP102 (agricultural insect pests), and ICAR/KVK crop health management guidelines.`,
    `Focus directly on providing the exact, clear, actionable diagnosis and treatment steps.`,
    `Farmer Crop: ${input.cropName || "Not specified"}`,
    `Growth Stage: ${input.growthStage || "Not specified"}`,
    `Location: ${[input.district, input.state].filter(Boolean).join(", ") || "India"}`,
    input.weatherSummary ? `Local Weather Context:\n${input.weatherSummary}` : "",
    input.soilSummary ? `Farmer Soil Context:\n${input.soilSummary}` : "",
    `Reported Symptoms: ${input.symptoms || "Inspect attached crop image(s) directly"}`,
    input.datasetContext ? `Grounded Dataset Reference:\n${input.datasetContext}` : "",
    `CALIBRATION & SAFETY RULES:`,
    `1. If attached photos are blurry, too dark, overexposed, or do not clearly show plant symptoms, set imageQualityAdequate=false, confidenceScore=null, expertVerificationRequired=true, and provide practical retakePhotoGuidance.`,
    `2. Supply a calibrated numeric confidenceScore (0-100) when clear symptoms support it; otherwise use null. Set expertVerificationRequired=true whenever confidenceScore is null or below 75.`,
    `3. Provide practical, concise organicTreatment, chemicalTreatment (mentioning approved, safe active ingredients and dosages), preventionChecklist, possibleCauses, weatherInteractionNote, and referenceSources.`,
  ]
    .filter(Boolean)
    .join("\n");

  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> =
    imageList.map((img) => ({
      inlineData: {
        mimeType: img.mimeType,
        data: img.imageBase64,
      },
    }));
  parts.push({ text: promptText });

  let usedModel = CROP_DOCTOR_PRIMARY_MODEL;
  const response = await generateContentWithRetryAndFallback({
    primaryModel: CROP_DOCTOR_PRIMARY_MODEL,
    fallbackModel: CROP_DOCTOR_FALLBACK_MODEL,
    contents: [{ role: "user", parts }],
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          identifiedCrop: { type: Type.STRING },
          diagnosisTitle: { type: Type.STRING },
          pathogenCategory: { type: Type.STRING },
          severityLevel: { type: Type.STRING },
          confidenceScore: { type: Type.NUMBER, nullable: true },
          expertVerificationRequired: { type: Type.BOOLEAN },
          uncertaintyExplanation: { type: Type.STRING },
          imageQualityAdequate: { type: Type.BOOLEAN },
          retakePhotoGuidance: { type: Type.STRING },
          weatherInteractionNote: { type: Type.STRING },
          possibleCauses: { type: Type.ARRAY, items: { type: Type.STRING } },
          alternativeExplanations: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                category: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ["title", "category", "reason"],
            },
          },
          symptomsObserved: { type: Type.ARRAY, items: { type: Type.STRING } },
          organicTreatment: { type: Type.ARRAY, items: { type: Type.STRING } },
          chemicalTreatment: { type: Type.ARRAY, items: { type: Type.STRING } },
          preventionChecklist: { type: Type.ARRAY, items: { type: Type.STRING } },
          whenToCallExpert: { type: Type.STRING },
          referenceSources: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          "identifiedCrop",
          "diagnosisTitle",
          "pathogenCategory",
          "severityLevel",
          "confidenceScore",
          "expertVerificationRequired",
          "uncertaintyExplanation",
          "imageQualityAdequate",
          "retakePhotoGuidance",
          "weatherInteractionNote",
          "possibleCauses",
          "alternativeExplanations",
          "symptomsObserved",
          "organicTreatment",
          "chemicalTreatment",
          "preventionChecklist",
          "whenToCallExpert",
          "referenceSources",
        ],
      },
    },
    onModelSwitch: (m) => {
      usedModel = m;
    },
  });

  const parsed = JSON.parse((response?.text || "{}").trim()) as Omit<
    CropDoctorAnalysisOutput,
    "modelVersion"
  >;
  const calibratedConfidence =
    typeof parsed.confidenceScore === "number" && Number.isFinite(parsed.confidenceScore)
      ? Math.max(0, Math.min(100, Math.round(parsed.confidenceScore)))
      : null;
  const expertRequired =
    calibratedConfidence === null || calibratedConfidence < 75 || Boolean(parsed.expertVerificationRequired);

  return {
    ...parsed,
    confidenceScore: calibratedConfidence,
    expertVerificationRequired: expertRequired,
    referenceSources:
      Array.isArray(parsed.referenceSources) && parsed.referenceSources.length > 0
        ? parsed.referenceSources
        : ["PlantVillage Reference", "ICAR / KVK Crop Advisory Guidelines"],
    modelVersion: usedModel,
  };
}

export interface SoilAdvisoryInput {
  crop: string;
  soilType: string;
  ph: number;
  nitrogen: number;
  phosphorus: number;
  potassium: number;
  organicCarbon: number;
  language?: string;
  datasetContext?: string;
}

export async function analyzeSoilWithAi(input: SoilAdvisoryInput) {
  const lang = input.language || "English";
  const prompt = [
    `Analyze this Indian farm soil test and recommend practical nutrient & soil conditioning steps.`,
    `STRICT LANGUAGE RULE: Write every descriptive JSON string (overallStatus, phAdvice, nutrientGaps, organicAmendments, fertilizerPlanPerAcre) naturally and clearly in ${lang}, while keeping chemical fertilizer formulations (Urea, DAP, MOP, Gypsum, Zinc Sulphate, kg/acre) technically accurate.`,
    `Target Crop: ${input.crop}`,
    `Soil Type: ${input.soilType}`,
    `pH: ${input.ph}, Nitrogen (N): ${input.nitrogen} kg/ha, Phosphorus (P): ${input.phosphorus} kg/ha, Potassium (K): ${input.potassium} kg/ha, Organic Carbon: ${input.organicCarbon}%`,
    input.datasetContext ? `Regional Soil Dataset Context:\n${input.datasetContext}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const response = await generateContentWithRetryAndFallback({
    primaryModel: CROP_DOCTOR_PRIMARY_MODEL,
    fallbackModel: CROP_DOCTOR_FALLBACK_MODEL,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          overallStatus: { type: Type.STRING },
          phAdvice: { type: Type.STRING },
          nutrientGaps: { type: Type.ARRAY, items: { type: Type.STRING } },
          organicAmendments: { type: Type.ARRAY, items: { type: Type.STRING } },
          fertilizerPlanPerAcre: { type: Type.ARRAY, items: { type: Type.STRING } },
        },
        required: [
          "overallStatus",
          "phAdvice",
          "nutrientGaps",
          "organicAmendments",
          "fertilizerPlanPerAcre",
        ],
      },
    },
  });

  return JSON.parse((response?.text || "{}").trim());
}

export interface SoilCardOcrOutput {
  nitrogenKgHa: number | null;
  phosphorusKgHa: number | null;
  potassiumKgHa: number | null;
  ph: number | null;
  organicCarbonPct: number | null;
  ecDsM: number | null;
  sulphurPpm: number | null;
  zincPpm: number | null;
  boronPpm: number | null;
  testDate: string | null;
  labName: string | null;
  unreadableFields: string[];
  extractionNotes: string;
}

export async function extractSoilHealthCardWithOcr(input: {
  imageBase64: string;
  mimeType: string;
}): Promise<SoilCardOcrOutput> {
  const response = await generateContentWithRetryAndFallback({
    primaryModel: CROP_DOCTOR_PRIMARY_MODEL,
    fallbackModel: CROP_DOCTOR_FALLBACK_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          { inlineData: { mimeType: input.mimeType, data: input.imageBase64 } },
          {
            text: [
              "You are an OCR extraction specialist reading an Indian Government or Lab Soil Health Card photo.",
              "Extract ONLY clearly legible numeric/text values printed on the card.",
              "CRITICAL INTEGRITY RULE: NEVER guess, estimate, or fill defaults for blurry, occluded, or missing fields. Set any unreadable or absent field strictly to null and list its label inside unreadableFields.",
              "Convert N/P/K to numeric kg/ha if shown in kg/ha, Organic Carbon to %, EC to dS/m, and S/Zn/B to ppm.",
            ].join("\n"),
          },
        ],
      },
    ],
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          nitrogenKgHa: { type: Type.NUMBER, nullable: true },
          phosphorusKgHa: { type: Type.NUMBER, nullable: true },
          potassiumKgHa: { type: Type.NUMBER, nullable: true },
          ph: { type: Type.NUMBER, nullable: true },
          organicCarbonPct: { type: Type.NUMBER, nullable: true },
          ecDsM: { type: Type.NUMBER, nullable: true },
          sulphurPpm: { type: Type.NUMBER, nullable: true },
          zincPpm: { type: Type.NUMBER, nullable: true },
          boronPpm: { type: Type.NUMBER, nullable: true },
          testDate: { type: Type.STRING, nullable: true },
          labName: { type: Type.STRING, nullable: true },
          unreadableFields: { type: Type.ARRAY, items: { type: Type.STRING } },
          extractionNotes: { type: Type.STRING },
        },
        required: [
          "nitrogenKgHa",
          "phosphorusKgHa",
          "potassiumKgHa",
          "ph",
          "organicCarbonPct",
          "ecDsM",
          "sulphurPpm",
          "zincPpm",
          "boronPpm",
          "testDate",
          "labName",
          "unreadableFields",
          "extractionNotes",
        ],
      },
    },
  });

  return JSON.parse((response?.text || "{}").trim()) as SoilCardOcrOutput;
}

const COMMUNITY_TRANSLATION_CACHE = new Map<string, { title: string; body: string; targetLanguage: string }>();

export async function translateCommunityPostText(input: {
  title: string;
  body: string;
  targetLanguage: string;
}): Promise<{ title: string; body: string; targetLanguage: string }> {
  const cleanTitle = input.title.trim().slice(0, 300);
  const cleanBody = input.body.trim().slice(0, 5000);
  const targetLang = input.targetLanguage.trim().slice(0, 40) || "English";
  const cacheKey = `${targetLang.toLowerCase()}::${cleanTitle}::${cleanBody}`;
  const cached = COMMUNITY_TRANSLATION_CACHE.get(cacheKey);
  if (cached) return cached;

  const response = await generateContentWithRetryAndFallback({
    primaryModel: CROP_DOCTOR_PRIMARY_MODEL,
    fallbackModel: CROP_DOCTOR_FALLBACK_MODEL,
    contents: [
      {
        role: "user",
        parts: [
          {
            text: [
              `Translate the following farmer community post naturally and accurately into ${targetLang}.`,
              "Preserve crop names, chemical/organic input names, dosages, and farming context accurately.",
              `Headline: ${cleanTitle}`,
              `Body: ${cleanBody}`,
            ].join("\n\n"),
          },
        ],
      },
    ],
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.HIGH },
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          body: { type: Type.STRING },
        },
        required: ["title", "body"],
      },
    },
  });

  const parsed = JSON.parse((response?.text || "{}").trim()) as { title?: string; body?: string };
  const result = {
    title: (parsed.title || cleanTitle).trim(),
    body: (parsed.body || cleanBody).trim(),
    targetLanguage: targetLang,
  };
  if (COMMUNITY_TRANSLATION_CACHE.size > 300) {
    COMMUNITY_TRANSLATION_CACHE.clear();
  }
  COMMUNITY_TRANSLATION_CACHE.set(cacheKey, result);
  return result;
}

