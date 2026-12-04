import { GoogleGenAI, Type, type Content } from "@google/genai";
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
  uncertaintyExplanation: string;
  imageQualityAdequate: boolean;
  retakePhotoGuidance: string;
  alternativeExplanations: CropDoctorAlternativeExplanation[];
  symptomsObserved: string[];
  organicTreatment: string[];
  chemicalTreatment: string[];
  preventionChecklist: string[];
  whenToCallExpert: string;
  modelVersion: string;
}

export const MARUTHAM_GEMINI_MODEL = "gemini-4-hydrogen";

export async function analyzeCropHealth(input: CropDoctorInput): Promise<CropDoctorAnalysisOutput> {
  const ai = getAiClient();
  const lang = input.language || "English";

  const imageList: CropDoctorImagePart[] = [];
  if (Array.isArray(input.images) && input.images.length > 0) {
    for (const img of input.images.slice(0, 4)) {
      if (img?.imageBase64 && img?.mimeType) {
        imageList.push({ imageBase64: img.imageBase64, mimeType: img.mimeType });
      }
    }
  } else if (input.imageBase64 && input.mimeType) {
    imageList.push({ imageBase64: input.imageBase64, mimeType: input.mimeType });
  }

  const locationLine =
    input.district || input.state
      ? `Farm Location: ${[input.district, input.state].filter(Boolean).join(", ")}, India`
      : "";

  const promptText = [
    `You are MARUTHAM AI Crop Doctor, an evidence-grounded agricultural plant pathologist and entomologist assisting Indian farmers.`,
    `Respond in ${lang} using clear, practical, farmer-friendly language.`,
    input.cropName ? `Reported Crop: ${input.cropName}` : "Crop: Identify only if clearly visible from photo(s); otherwise state 'Unconfirmed Crop'.",
    input.growthStage ? `Crop Growth Stage: ${input.growthStage}` : "",
    locationLine,
    input.symptoms ? `Farmer Observed Symptoms: ${input.symptoms}` : "",
    imageList.length > 0
      ? `Attached Images: ${imageList.length} field photograph(s). Inspect visual lesions, chlorosis, necrosis, mosaic patterns, fungal structures, or visible insect pests.`
      : "No image attached — rely only on the reported crop and symptoms, and mark visual confirmation as incomplete.",
    input.datasetContext
      ? `Relevant Verified Agricultural Knowledge / Reference Context (PlantVillage covers foliar plant diseases; IP102 covers agricultural insect pests only):\n${input.datasetContext}`
      : "",
    `CRITICAL CALIBRATION RULES:`,
    `1. NEVER invent or guess a disease, pathogen, confidence score, or chemical spray when evidence is missing.`,
    `2. If the uploaded photograph is blurry, dark, poorly framed, too far away, or does not show clear plant tissue/symptoms, set imageQualityAdequate to false, set confidenceScore to null, explain clearly in retakePhotoGuidance how to take a sharper daylight close-up photo, and keep chemicalTreatment empty.`,
    `3. If evidence is partial or ambiguous, provide an honest confidenceScore between 0 and 100 (or null if impossible to estimate reliably), explain uncertainty honestly in uncertaintyExplanation, and list plausible differential diagnoses in alternativeExplanations.`,
    `4. Recommend organic/IPM steps and prevention clearly, and include safe KVK / SAU expert consultation guidance.`,
  ]
    .filter(Boolean)
    .join("\n\n");

  const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
  for (const img of imageList) {
    parts.push({
      inlineData: {
        mimeType: img.mimeType,
        data: img.imageBase64,
      },
    });
  }
  parts.push({ text: promptText });

  const response = await ai.models.generateContent({
    model: MARUTHAM_GEMINI_MODEL,
    contents: { parts },
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          identifiedCrop: { type: Type.STRING },
          diagnosisTitle: { type: Type.STRING },
          pathogenCategory: { type: Type.STRING },
          severityLevel: { type: Type.STRING },
          confidenceScore: {
            type: Type.INTEGER,
            nullable: true,
            description: "Calibrated confidence percentage 0-100, or null if photo is unclear or evidence is insufficient",
          },
          uncertaintyExplanation: {
            type: Type.STRING,
            description: "Honest statement of diagnostic certainty or limitations",
          },
          imageQualityAdequate: {
            type: Type.BOOLEAN,
            description: "False if image is blurry, dark, obstructed, or missing when visual inspection is needed",
          },
          retakePhotoGuidance: {
            type: Type.STRING,
            description: "Actionable guidance for taking a clearer photo when imageQualityAdequate is false, or empty string if clear",
          },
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
          symptomsObserved: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          organicTreatment: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          chemicalTreatment: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          preventionChecklist: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          whenToCallExpert: { type: Type.STRING },
        },
        required: [
          "identifiedCrop",
          "diagnosisTitle",
          "pathogenCategory",
          "severityLevel",
          "confidenceScore",
          "uncertaintyExplanation",
          "imageQualityAdequate",
          "retakePhotoGuidance",
          "alternativeExplanations",
          "symptomsObserved",
          "organicTreatment",
          "chemicalTreatment",
          "preventionChecklist",
          "whenToCallExpert",
        ],
      },
    },
  });

  const text = (response.text || "{}").trim();
  const parsed = JSON.parse(text) as Partial<CropDoctorAnalysisOutput>;
  const rawScore = parsed.confidenceScore;
  const normalizedScore =
    typeof rawScore === "number" && Number.isFinite(rawScore)
      ? Math.max(0, Math.min(100, Math.round(rawScore)))
      : null;

  return {
    identifiedCrop: parsed.identifiedCrop || input.cropName || "Unconfirmed Crop",
    diagnosisTitle: parsed.diagnosisTitle || "Needs Closer Inspection",
    pathogenCategory: parsed.pathogenCategory || "Undetermined",
    severityLevel: parsed.severityLevel || "Undetermined",
    confidenceScore: normalizedScore,
    uncertaintyExplanation: parsed.uncertaintyExplanation || "",
    imageQualityAdequate: parsed.imageQualityAdequate !== false,
    retakePhotoGuidance: parsed.retakePhotoGuidance || "",
    alternativeExplanations: Array.isArray(parsed.alternativeExplanations)
      ? parsed.alternativeExplanations
      : [],
    symptomsObserved: Array.isArray(parsed.symptomsObserved) ? parsed.symptomsObserved : [],
    organicTreatment: Array.isArray(parsed.organicTreatment) ? parsed.organicTreatment : [],
    chemicalTreatment: Array.isArray(parsed.chemicalTreatment) ? parsed.chemicalTreatment : [],
    preventionChecklist: Array.isArray(parsed.preventionChecklist) ? parsed.preventionChecklist : [],
    whenToCallExpert:
      parsed.whenToCallExpert ||
      "Consult your nearest Krishi Vigyan Kendra (KVK) or State Agricultural University plant clinic if symptoms progress.",
    modelVersion: MARUTHAM_GEMINI_MODEL,
  };
}

export interface AssistantMessageInput {
  question: string;
  history?: Array<{ role: "user" | "assistant"; text: string }>;
  language?: string;
  contextSummary?: string;
  farmerContext?: AssistantFarmerContext;
}

export interface AssistantResponseOutput {
  reply: string;
  modelVersion: string;
  toolsUsed: string[];
  citations: string[];
  suggestedLinks: SuggestedModuleLink[];
  pendingReminderAction: PendingReminderAction | null;
}

export async function askMaruthamAssistant(
  input: AssistantMessageInput
): Promise<AssistantResponseOutput> {
  const ai = getAiClient();
  const lang = input.language || "English";

  const systemInstruction = [
    `You are MARUTHAM AI, an intelligent, honest, practical farming advisor for Indian farmers.`,
    `Always respond in ${lang} with clear structured steps, realistic quantities (kg/acre, ml/litre, days after sowing), and practical safety notes.`,
    `You have access to 16 MARUTHAM tools covering verified schemes, scheme eligibility, live Open-Meteo weather, mandi rates, crop knowledge, PlantVillage & IP102 disease/pest library, crop calendar, farm profile, soil reference, fertilizer calculator, expenses, income, experts, crop image diagnosis links, farm reminders, and module navigation.`,
    `CRITICAL RULES:`,
    `1. Call appropriate tools whenever the farmer asks about schemes, weather, mandi prices, pests/diseases, fertilizer dosages, soil, crop calendar, or their farm records.`,
    `2. NEVER fabricate government schemes, URLs, subsidy amounts, weather readings, mandi prices, or farm expenses.`,
    `3. If asked to identify a crop disease or pest from a symptom without an image, also call analyse_crop_image so the farmer gets a direct link to AI Crop Doctor.`,
    `4. When creating a reminder, pass confirmed=false unless the user explicitly confirmed the reminder details.`,
    input.contextSummary
      ? `Current Farmer & Platform Context:\n${input.contextSummary}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");

  const contents: Content[] = [];
  for (const h of (input.history || []).slice(-8)) {
    if (!h?.text?.trim()) continue;
    contents.push({
      role: h.role === "assistant" ? "model" : "user",
      parts: [{ text: h.text.trim() }],
    });
  }
  contents.push({
    role: "user",
    parts: [{ text: input.question.trim() }],
  });

  const toolCtx: ToolExecutionContext = {
    farmerContext: input.farmerContext,
    citations: new Set<string>(),
    suggestedLinks: new Map<string, SuggestedModuleLink>(),
    toolsUsed: [],
    pendingReminderAction: null,
  };

  let finalText = "";
  const maxLoops = 5;

  for (let step = 0; step < maxLoops; step += 1) {
    const response = await ai.models.generateContent({
      model: MARUTHAM_GEMINI_MODEL,
      contents,
      config: {
        systemInstruction,
        tools: [{ functionDeclarations: MARUTHAM_TOOL_DECLARATIONS }],
      },
    });

    const modelContent = response.candidates?.[0]?.content;
    if (modelContent) {
      // Preserve raw candidate content including any model thoughtSignature tokens
      contents.push(modelContent);
    }

    const functionCalls = response.functionCalls;
    if (functionCalls && functionCalls.length > 0) {
      const responseParts: Array<{
        functionResponse: {
          id?: string;
          name: string;
          response: { output: Record<string, unknown> };
        };
      }> = [];

      for (const call of functionCalls) {
        const callName = call.name || "navigate_to_module";
        const callArgs =
          call.args && typeof call.args === "object"
            ? (call.args as Record<string, unknown>)
            : {};
        const output = await executeMaruthamTool(callName, callArgs, toolCtx);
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

    finalText = (response.text || "").trim();
    break;
  }

  if (!finalText) {
    throw new Error("MARUTHAM AI could not synthesize a response. Please try again.");
  }

  return {
    reply: finalText,
    modelVersion: MARUTHAM_GEMINI_MODEL,
    toolsUsed: Array.from(new Set(toolCtx.toolsUsed)),
    citations: Array.from(toolCtx.citations),
    suggestedLinks: Array.from(toolCtx.suggestedLinks.values()),
    pendingReminderAction: toolCtx.pendingReminderAction,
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
  datasetContext?: string;
}

export async function analyzeSoilWithAi(input: SoilAdvisoryInput) {
  const ai = getAiClient();

  const prompt = [
    `Analyze this Indian farm soil test and recommend practical nutrient & soil conditioning steps:`,
    `Target Crop: ${input.crop}`,
    `Soil Type: ${input.soilType}`,
    `pH: ${input.ph}, Nitrogen (N): ${input.nitrogen} kg/ha, Phosphorus (P): ${input.phosphorus} kg/ha, Potassium (K): ${input.potassium} kg/ha, Organic Carbon: ${input.organicCarbon}%`,
    input.datasetContext ? `Regional Soil Dataset Context:\n${input.datasetContext}` : "",
  ]
    .filter(Boolean)
    .join("\n");

  const response = await ai.models.generateContent({
    model: "gemini-4-hydrogen",
    contents: prompt,
    config: {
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

  return JSON.parse((response.text || "{}").trim());
}
