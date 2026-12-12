import type { PreferredLanguage } from "../types/marutham";
import { EN_DICT, type TranslationKey } from "./locales/en";
import { TA_DICT } from "./locales/ta";
import { HI_DICT } from "./locales/hi";
import { TE_DICT } from "./locales/te";
import { KN_DICT } from "./locales/kn";
import { ML_DICT } from "./locales/ml";
import { MR_DICT } from "./locales/mr";
import { BN_DICT } from "./locales/bn";
import { PA_DICT } from "./locales/pa";
import { GU_DICT } from "./locales/gu";
import { AS_DICT, OR_DICT } from "./locales/extraLocales";
import {
  LANGUAGE_CATALOG,
  type I18nRuntimeConfig,
  type LanguageMetadata,
  type TranslationParams,
} from "./types";

export { LANGUAGE_CATALOG, EN_DICT };
export type { TranslationKey, I18nRuntimeConfig, LanguageMetadata, TranslationParams };

export const LOCALE_DICTIONARIES: Record<PreferredLanguage, Record<TranslationKey, string>> = {
  English: EN_DICT,
  Tamil: TA_DICT,
  Hindi: HI_DICT,
  Telugu: TE_DICT,
  Kannada: KN_DICT,
  Malayalam: ML_DICT,
  Marathi: MR_DICT,
  Bengali: BN_DICT,
  Punjabi: PA_DICT,
  Gujarati: GU_DICT,
  Assamese: AS_DICT,
  Odia: OR_DICT,
};

export const CORE_SUPPORTED_LANGUAGES: PreferredLanguage[] = LANGUAGE_CATALOG.map((item) => item.value);

export function isPreferredLanguage(value: unknown): value is PreferredLanguage {
  return typeof value === "string" && value in LOCALE_DICTIONARIES;
}

export function normalizePreferredLanguage(value?: string | null): PreferredLanguage {
  if (!value) return "English";
  if (isPreferredLanguage(value)) return value;
  const lower = value.trim().toLowerCase();
  const byMeta = LANGUAGE_CATALOG.find(
    (entry) =>
      entry.code.toLowerCase() === lower ||
      entry.englishName.toLowerCase() === lower ||
      entry.nativeName.toLowerCase() === lower,
  );
  return byMeta ? byMeta.value : "English";
}

export function getLanguageMeta(language: PreferredLanguage): LanguageMetadata {
  return LANGUAGE_CATALOG.find((item) => item.value === language) || LANGUAGE_CATALOG[0];
}

export function interpolateTranslation(template: string, params?: TranslationParams): string {
  if (!params) return template;
  let result = template;
  for (const [k, v] of Object.entries(params)) {
    result = result.replaceAll(`{{${k}}}`, String(v));
  }
  return result;
}

export function translateKey(
  language: PreferredLanguage,
  key: string,
  overrides?: Record<string, Record<string, string>>,
  customKeys?: I18nRuntimeConfig["customKeys"],
  params?: TranslationParams,
): string {
  const overrideValue = overrides?.[language]?.[key]?.trim();
  if (overrideValue) {
    return interpolateTranslation(overrideValue, params);
  }

  const dict = LOCALE_DICTIONARIES[language] as Record<string, string> | undefined;
  const direct = dict?.[key]?.trim();
  if (direct) {
    return interpolateTranslation(direct, params);
  }

  const englishOverride = overrides?.English?.[key]?.trim();
  if (englishOverride) {
    return interpolateTranslation(englishOverride, params);
  }

  const englishBuiltIn = (EN_DICT as Record<string, string>)[key];
  if (englishBuiltIn) {
    return interpolateTranslation(englishBuiltIn, params);
  }

  const customEntry = customKeys?.find((item) => item.key === key);
  if (customEntry?.en) {
    return interpolateTranslation(customEntry.en, params);
  }

  return key;
}

export interface TranslationAuditReport {
  language: PreferredLanguage;
  totalKeys: number;
  translatedKeys: number;
  missingKeys: string[];
  coveragePercent: number;
}

export function auditLanguageCoverage(
  language: PreferredLanguage,
  overrides?: Record<string, Record<string, string>>,
  customKeys?: I18nRuntimeConfig["customKeys"],
): TranslationAuditReport {
  const canonicalKeys = [
    ...Object.keys(EN_DICT),
    ...(customKeys || []).map((c) => c.key).filter((k) => !(k in EN_DICT)),
  ];
  const dict = LOCALE_DICTIONARIES[language] as Record<string, string> | undefined;
  const missingKeys: string[] = [];

  for (const key of canonicalKeys) {
    const customOverride = overrides?.[language]?.[key]?.trim();
    const builtIn = dict?.[key]?.trim();
    if (!customOverride && !builtIn) {
      missingKeys.push(key);
    }
  }

  const totalKeys = canonicalKeys.length;
  const translatedKeys = totalKeys - missingKeys.length;
  const coveragePercent = totalKeys > 0 ? Math.round((translatedKeys / totalKeys) * 100) : 100;

  return {
    language,
    totalKeys,
    translatedKeys,
    missingKeys,
    coveragePercent,
  };
}
