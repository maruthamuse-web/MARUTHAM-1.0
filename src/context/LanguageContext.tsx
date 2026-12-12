import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { resolveApiUrl } from "../services/apiClient";
import {
  auditLanguageCoverage,
  CORE_SUPPORTED_LANGUAGES,
  getLanguageMeta,
  LANGUAGE_CATALOG,
  normalizePreferredLanguage,
  translateKey,
  type I18nRuntimeConfig,
  type LanguageMetadata,
  type TranslationAuditReport,
  type TranslationParams,
} from "../i18n";
import type { PreferredLanguage } from "../types/marutham";
import { useAuth } from "./AuthContext";

const STORAGE_KEY = "marutham_preferred_language";

function readStoredLanguage(): PreferredLanguage | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw ? normalizePreferredLanguage(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredLanguage(language: PreferredLanguage): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, language);
  } catch {
    // ignore storage quota
  }
}

interface LanguageContextValue {
  language: PreferredLanguage;
  languageMeta: LanguageMetadata;
  speechLocale: string;
  availableLanguages: LanguageMetadata[];
  enabledLanguages: PreferredLanguage[];
  overrides: Record<string, Record<string, string>>;
  customKeys: I18nRuntimeConfig["customKeys"];
  setLanguage: (next: PreferredLanguage | string, options?: { syncProfile?: boolean }) => Promise<void>;
  t: (key: string, params?: TranslationParams, fallback?: string) => string;
  refreshI18nConfig: () => Promise<void>;
  auditCoverage: (targetLang: PreferredLanguage) => TranslationAuditReport;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const { user, updatePreferredLanguage } = useAuth();
  const [language, setLanguageState] = useState<PreferredLanguage>(() => {
    return readStoredLanguage() || "English";
  });
  const [i18nConfig, setI18nConfig] = useState<I18nRuntimeConfig>({
    enabledLanguages: [...CORE_SUPPORTED_LANGUAGES],
    overrides: {},
    customKeys: [],
  });
  const lastUserIdRef = useRef<string | null>(null);
  const manualOverrideOnGuestRef = useRef(false);

  const refreshI18nConfig = useCallback(async () => {
    try {
      const res = await fetch(resolveApiUrl("/api/i18n/config"));
      if (!res.ok) return;
      const json = (await res.json()) as Partial<I18nRuntimeConfig>;
      setI18nConfig({
        enabledLanguages:
          Array.isArray(json.enabledLanguages) && json.enabledLanguages.length > 0
            ? json.enabledLanguages.map((l) => normalizePreferredLanguage(String(l)))
            : [...CORE_SUPPORTED_LANGUAGES],
        overrides: json.overrides && typeof json.overrides === "object" ? json.overrides : {},
        customKeys: Array.isArray(json.customKeys) ? json.customKeys : [],
      });
    } catch {
      // keep built-in catalog offline
    }
  }, []);

  useEffect(() => {
    void refreshI18nConfig();
  }, [refreshI18nConfig]);

  // Restore user's saved database language when logging in / reloading session
  useEffect(() => {
    if (!user?.id) {
      lastUserIdRef.current = null;
      return;
    }

    const isNewSessionUser = lastUserIdRef.current !== user.id;
    lastUserIdRef.current = user.id;

    if (isNewSessionUser) {
      if (user.preferredLanguage) {
        const profileLang = normalizePreferredLanguage(user.preferredLanguage);
        // If user just changed guest language before signing in and profile was default English, keep or sync;
        // otherwise honor their saved account language on fresh login/re-login!
        if (profileLang !== "English" || !manualOverrideOnGuestRef.current) {
          setLanguageState(profileLang);
          writeStoredLanguage(profileLang);
        } else {
          const guestChosen = readStoredLanguage() || language;
          setLanguageState(guestChosen);
          writeStoredLanguage(guestChosen);
          void updatePreferredLanguage(guestChosen);
        }
      }
      manualOverrideOnGuestRef.current = false;
    }
  }, [user?.id, user?.preferredLanguage, language, updatePreferredLanguage]);

  // Sync HTML lang attribute for typography, Indic fonts, and accessibility
  useEffect(() => {
    if (typeof document === "undefined") return;
    const meta = getLanguageMeta(language);
    document.documentElement.lang = meta.code;
  }, [language]);

  // Listen for cross-tab storage changes
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onStorage = (event: StorageEvent) => {
      if (event.key === STORAGE_KEY && event.newValue) {
        setLanguageState(normalizePreferredLanguage(event.newValue));
      }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const setLanguage = useCallback(
    async (next: PreferredLanguage | string, options?: { syncProfile?: boolean }) => {
      const normalized = normalizePreferredLanguage(String(next));
      setLanguageState(normalized);
      writeStoredLanguage(normalized);
      if (!user) {
        manualOverrideOnGuestRef.current = true;
      }
      if (options?.syncProfile !== false && user) {
        await updatePreferredLanguage(normalized);
      }
    },
    [user, updatePreferredLanguage]
  );

  const t = useCallback(
    (key: string, params?: TranslationParams, fallback?: string): string => {
      const translated = translateKey(
        language,
        key,
        i18nConfig.overrides,
        i18nConfig.customKeys,
        params
      );
      if (translated === key && fallback) {
        return fallback;
      }
      return translated;
    },
    [language, i18nConfig.overrides, i18nConfig.customKeys]
  );

  const auditCoverage = useCallback(
    (targetLang: PreferredLanguage) => {
      return auditLanguageCoverage(targetLang, i18nConfig.overrides, i18nConfig.customKeys);
    },
    [i18nConfig.overrides, i18nConfig.customKeys]
  );

  const languageMeta = useMemo(() => getLanguageMeta(language), [language]);

  const availableLanguages = useMemo(() => {
    const enabledSet = new Set(i18nConfig.enabledLanguages);
    enabledSet.add("English");
    enabledSet.add(language);
    return LANGUAGE_CATALOG.filter((item) => enabledSet.has(item.value));
  }, [i18nConfig.enabledLanguages, language]);

  return (
    <LanguageContext.Provider
      value={{
        language,
        languageMeta,
        speechLocale: languageMeta.speechLocale,
        availableLanguages,
        enabledLanguages: i18nConfig.enabledLanguages,
        overrides: i18nConfig.overrides,
        customKeys: i18nConfig.customKeys,
        setLanguage,
        t,
        refreshI18nConfig,
        auditCoverage,
      }}
    >
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error("useLanguage must be used inside LanguageProvider");
  }
  return ctx;
}
