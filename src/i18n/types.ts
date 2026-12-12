import type { PreferredLanguage } from "../types/marutham";

export interface LanguageMetadata {
  value: PreferredLanguage;
  code: string;
  speechLocale: string;
  englishName: string;
  nativeName: string;
  nativeLabel: string;
}

export const LANGUAGE_CATALOG: LanguageMetadata[] = [
  {
    value: "English",
    code: "en",
    speechLocale: "en-IN",
    englishName: "English",
    nativeName: "English",
    nativeLabel: "English",
  },
  {
    value: "Tamil",
    code: "ta",
    speechLocale: "ta-IN",
    englishName: "Tamil",
    nativeName: "தமிழ்",
    nativeLabel: "தமிழ் (Tamil)",
  },
  {
    value: "Hindi",
    code: "hi",
    speechLocale: "hi-IN",
    englishName: "Hindi",
    nativeName: "हिन्दी",
    nativeLabel: "हिन्दी (Hindi)",
  },
  {
    value: "Telugu",
    code: "te",
    speechLocale: "te-IN",
    englishName: "Telugu",
    nativeName: "తెలుగు",
    nativeLabel: "తెలుగు (Telugu)",
  },
  {
    value: "Kannada",
    code: "kn",
    speechLocale: "kn-IN",
    englishName: "Kannada",
    nativeName: "ಕನ್ನಡ",
    nativeLabel: "ಕನ್ನಡ (Kannada)",
  },
  {
    value: "Malayalam",
    code: "ml",
    speechLocale: "ml-IN",
    englishName: "Malayalam",
    nativeName: "മലയാളം",
    nativeLabel: "മലയാളം (Malayalam)",
  },
  {
    value: "Marathi",
    code: "mr",
    speechLocale: "mr-IN",
    englishName: "Marathi",
    nativeName: "मराठी",
    nativeLabel: "मराठी (Marathi)",
  },
  {
    value: "Bengali",
    code: "bn",
    speechLocale: "bn-IN",
    englishName: "Bengali",
    nativeName: "বাংলা",
    nativeLabel: "বাংলা (Bengali)",
  },
  {
    value: "Punjabi",
    code: "pa",
    speechLocale: "pa-IN",
    englishName: "Punjabi",
    nativeName: "ਪੰਜਾਬੀ",
    nativeLabel: "ਪੰਜਾਬੀ (Punjabi)",
  },
  {
    value: "Gujarati",
    code: "gu",
    speechLocale: "gu-IN",
    englishName: "Gujarati",
    nativeName: "ગુજરાતી",
    nativeLabel: "ગુજરાતી (Gujarati)",
  },
  {
    value: "Assamese",
    code: "as",
    speechLocale: "as-IN",
    englishName: "Assamese",
    nativeName: "অসমীয়া",
    nativeLabel: "অসমীয়া (Assamese)",
  },
  {
    value: "Odia",
    code: "or",
    speechLocale: "or-IN",
    englishName: "Odia",
    nativeName: "ଓଡ଼ିଆ",
    nativeLabel: "ଓଡ଼ିଆ (Odia)",
  },
];

export type TranslationParams = Record<string, string | number>;
export type TranslationDict = Record<string, string>;

export interface I18nRuntimeConfig {
  enabledLanguages: PreferredLanguage[];
  overrides: Record<string, Record<string, string>>;
  customKeys: Array<{
    key: string;
    description?: string;
    en: string;
    createdAt: string;
    updatedBy?: string;
  }>;
}
