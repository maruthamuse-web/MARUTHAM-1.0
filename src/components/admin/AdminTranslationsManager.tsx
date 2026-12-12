import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  Globe2,
  Plus,
  RotateCcw,
  Save,
  Search,
} from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { useLanguage } from "../../context/LanguageContext";
import {
  EN_DICT,
  LANGUAGE_CATALOG,
  LOCALE_DICTIONARIES,
} from "../../i18n";
import { apiFetch } from "../../services/apiClient";
import type { PreferredLanguage } from "../../types/marutham";

export function AdminTranslationsManager() {
  const {
    language,
    enabledLanguages,
    overrides,
    customKeys,
    setLanguage,
    t,
    refreshI18nConfig,
    auditCoverage,
  } = useLanguage();

  const [selectedLang, setSelectedLang] = useState<PreferredLanguage>("Tamil");
  const [searchQuery, setSearchQuery] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "overridden" | "custom">("all");
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [togglingLang, setTogglingLang] = useState<PreferredLanguage | null>(null);

  const [newKeyName, setNewKeyName] = useState("");
  const [newKeyEn, setNewKeyEn] = useState("");
  const [newKeyDesc, setNewKeyDesc] = useState("");
  const [addingCustom, setAddingCustom] = useState(false);

  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const coverageReports = useMemo(
    () => LANGUAGE_CATALOG.map((meta) => ({ meta, report: auditCoverage(meta.value) })),
    [auditCoverage]
  );

  const selectedCoverage = useMemo(
    () => auditCoverage(selectedLang),
    [auditCoverage, selectedLang]
  );

  const canonicalRows = useMemo(() => {
    const customMap = new Map(customKeys.map((c) => [c.key, c]));
    const keys = Array.from(
      new Set([...Object.keys(EN_DICT), ...customKeys.map((c) => c.key)])
    );
    const dict = (LOCALE_DICTIONARIES[selectedLang] || {}) as Record<string, string>;
    const langOverrides = overrides[selectedLang] || {};
    const q = searchQuery.trim().toLowerCase();

    return keys
      .map((key) => {
        const customMeta = customMap.get(key);
        const enValue =
          overrides.English?.[key] ||
          (EN_DICT as Record<string, string>)[key] ||
          customMeta?.en ||
          key;
        const builtIn = dict[key] || "";
        const overrideVal = langOverrides[key];
        const effectiveValue = overrideVal !== undefined ? overrideVal : builtIn;
        return {
          key,
          enValue,
          builtIn,
          overrideVal,
          effectiveValue,
          isOverridden: overrideVal !== undefined && overrideVal.trim().length > 0,
          isCustom: Boolean(customMeta),
          description: customMeta?.description,
        };
      })
      .filter((row) => {
        if (filterMode === "overridden" && !row.isOverridden) return false;
        if (filterMode === "custom" && !row.isCustom) return false;
        if (!q) return true;
        return (
          row.key.toLowerCase().includes(q) ||
          row.enValue.toLowerCase().includes(q) ||
          row.effectiveValue.toLowerCase().includes(q)
        );
      });
  }, [selectedLang, overrides, customKeys, searchQuery, filterMode]);

  const handleToggleLanguage = async (target: PreferredLanguage) => {
    if (target === "English") return;
    setError(null);
    setNotice(null);
    setTogglingLang(target);
    try {
      const currentSet = new Set(enabledLanguages);
      if (currentSet.has(target)) {
        currentSet.delete(target);
      } else {
        currentSet.add(target);
      }
      currentSet.add("English");
      await apiFetch("/api/console/i18n/languages", {
        method: "PUT",
        body: JSON.stringify({ enabledLanguages: Array.from(currentSet) }),
      });
      await refreshI18nConfig();
      setNotice(
        `${target} is now ${currentSet.has(target) ? "enabled" : "hidden"} in farmer language selectors.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update language settings.");
    } finally {
      setTogglingLang(null);
    }
  };

  const handlePreviewLanguage = async (target: PreferredLanguage) => {
    await setLanguage(target, { syncProfile: false });
    setNotice(`Live platform preview switched to ${target}.`);
  };

  const handleSaveTranslation = async (key: string, nextValue: string) => {
    setError(null);
    setNotice(null);
    setSavingKey(key);
    try {
      await apiFetch("/api/console/i18n/translations", {
        method: "PUT",
        body: JSON.stringify({
          language: selectedLang,
          key,
          value: nextValue,
        }),
      });
      await refreshI18nConfig();
      setDraftValues((prev) => {
        const clone = { ...prev };
        delete clone[`${selectedLang}:${key}`];
        return clone;
      });
      setNotice(
        nextValue.trim()
          ? `Saved ${selectedLang} translation for "${key}".`
          : `Reverted "${key}" for ${selectedLang} to built-in translation.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save translation.");
    } finally {
      setSavingKey(null);
    }
  };

  const handleAddCustomKey = async (e: FormEvent) => {
    e.preventDefault();
    const cleanedKey = newKeyName.trim().replace(/\s+/g, ".");
    const cleanedEn = newKeyEn.trim();
    if (!cleanedKey || !cleanedEn) {
      setError("Key identifier and English text are required.");
      return;
    }
    setError(null);
    setNotice(null);
    setAddingCustom(true);
    try {
      await apiFetch("/api/console/i18n/translations", {
        method: "PUT",
        body: JSON.stringify({
          language: "English",
          key: cleanedKey,
          value: cleanedEn,
          customKeyMeta: {
            en: cleanedEn,
            description: newKeyDesc.trim(),
          },
        }),
      });
      await refreshI18nConfig();
      setNewKeyName("");
      setNewKeyEn("");
      setNewKeyDesc("");
      setFilterMode("custom");
      setNotice(`Added custom translation key "${cleanedKey}" and published live.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create translation key.");
    } finally {
      setAddingCustom(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-[#EAF5EC] text-[#0f4c29] flex items-center justify-center shrink-0">
            <Globe2 className="w-5 h-5" />
          </div>
          <div>
            <h2 className="font-display text-lg font-bold text-[#0F1F14]">
              {t("admin.i18n.heading")}
            </h2>
            <p className="text-xs text-[#4B5E50] mt-0.5 max-w-2xl">
              {t("admin.i18n.subtitle")}
            </p>
          </div>
        </div>
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold whitespace-nowrap self-start lg:self-center"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          <span>Open Farmer Portal ({language})</span>
        </Link>
      </div>

      {notice && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-xs sm:text-sm text-[#166534] flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-xs sm:text-sm text-[#991B1B] flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* 1. Supported Languages Matrix & Live Preview */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display text-base font-bold text-[#0F1F14]">
            {t("admin.i18n.supportedHeading")} ({LANGUAGE_CATALOG.length})
          </h3>
          <span className="text-xs font-mono text-[#5E7263]">
            Active Preview: <strong className="text-[#0f4c29]">{language}</strong>
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {coverageReports.map(({ meta, report }) => {
            const isEnabled = meta.value === "English" || enabledLanguages.includes(meta.value);
            const isPreviewing = language === meta.value;
            return (
              <div
                key={meta.value}
                className={`rounded-xl border p-3.5 space-y-3 transition-colors ${
                  isPreviewing
                    ? "border-[#0f4c29] bg-[#F4F9F4]"
                    : "border-[#E2ECE2] bg-[#FAFDFA]"
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm text-[#0F1F14] truncate">
                      {meta.nativeName}
                    </p>
                    <p className="text-[11px] text-[#5E7263]">
                      {meta.englishName} · <span className="font-mono">{meta.speechLocale}</span>
                    </p>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono font-bold shrink-0 ${
                      report.coveragePercent === 100
                        ? "bg-[#DCFCE7] text-[#166534]"
                        : "bg-[#FEF3C7] text-[#92400E]"
                    }`}
                  >
                    {report.coveragePercent}%
                  </span>
                </div>

                <div className="text-[11px] font-mono text-[#4B5E50] tabular-nums">
                  {report.translatedKeys} / {report.totalKeys} keys
                </div>

                <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2ECE2]">
                  <button
                    type="button"
                    disabled={meta.value === "English" || togglingLang === meta.value}
                    onClick={() => void handleToggleLanguage(meta.value)}
                    className={`px-2.5 py-1.5 rounded-lg text-[11px] font-semibold border transition-colors ${
                      meta.value === "English"
                        ? "border-[#CBD8CB] bg-white text-[#64748B] cursor-not-allowed"
                        : isEnabled
                        ? "border-[#BBF7D0] bg-white text-[#166534] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                        : "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B] hover:bg-[#F0FDF4] hover:text-[#166534]"
                    }`}
                  >
                    {meta.value === "English"
                      ? "Default"
                      : togglingLang === meta.value
                      ? "..."
                      : isEnabled
                      ? "Enabled"
                      : "Disabled"}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handlePreviewLanguage(meta.value)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-semibold transition-colors ${
                      isPreviewing
                        ? "bg-[#0f4c29] text-white"
                        : "border border-[#CBD8CB] bg-white text-[#14532D] hover:bg-[#EAF5EC]"
                    }`}
                  >
                    <Eye className="w-3 h-3" />
                    <span>{t("admin.i18n.previewBtn")}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* 2. Missing Translations Audit + 3. Add New Feature Translation Key */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-bold text-[#0F1F14]">
              {t("admin.i18n.missingHeading")}
            </h3>
            <select
              aria-label="Audit language"
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value as PreferredLanguage)}
              className="px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-xs font-semibold"
            >
              {LANGUAGE_CATALOG.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.nativeLabel}
                </option>
              ))}
            </select>
          </div>

          {selectedCoverage.missingKeys.length === 0 ? (
            <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-xs text-[#166534] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>
                {t("admin.i18n.allTranslated")} ({selectedCoverage.translatedKeys}/
                {selectedCoverage.totalKeys})
              </span>
            </div>
          ) : (
            <div className="space-y-2 max-h-56 overflow-y-auto">
              <p className="text-xs text-[#92400E] font-semibold">
                {selectedCoverage.missingKeys.length} key(s) still need translation in {selectedLang}:
              </p>
              <div className="flex flex-wrap gap-1.5">
                {selectedCoverage.missingKeys.map((mk) => (
                  <button
                    key={mk}
                    type="button"
                    onClick={() => {
                      setSearchQuery(mk);
                      setFilterMode("all");
                    }}
                    className="px-2.5 py-1 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] text-[11px] font-mono text-[#92400E] hover:bg-[#FEF3C7]"
                  >
                    {mk}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        <form
          onSubmit={handleAddCustomKey}
          className="lg:col-span-6 rounded-2xl border border-[#DCE8DC] bg-white p-5 sm:p-6 space-y-3"
        >
          <h3 className="font-display text-base font-bold text-[#0F1F14] flex items-center gap-2">
            <Plus className="w-4 h-4 text-[#0f4c29]" />
            <span>{t("admin.i18n.addKeyHeading")}</span>
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={newKeyName}
              onChange={(e) => setNewKeyName(e.target.value)}
              placeholder="e.g., harvest.subsidyBanner"
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs font-mono min-h-[40px]"
            />
            <input
              type="text"
              value={newKeyDesc}
              onChange={(e) => setNewKeyDesc(e.target.value)}
              placeholder="Context note (optional)"
              className="px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
            />
          </div>
          <input
            type="text"
            required
            value={newKeyEn}
            onChange={(e) => setNewKeyEn(e.target.value)}
            placeholder="Default English text for this feature key *"
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px]"
          />
          <button
            type="submit"
            disabled={addingCustom}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white text-xs font-semibold min-h-[40px]"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{addingCustom ? t("common.saving") : t("admin.i18n.addKeyBtn")}</span>
          </button>
        </form>
      </div>

      {/* 4. Translation Dictionary Editor */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
        <div className="p-5 border-b border-[#EEF4EE] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold text-[#0F1F14]">
              {t("admin.i18n.editorHeading")} — {selectedLang} ({canonicalRows.length})
            </h3>
            <p className="text-xs text-[#5E7263]">
              Edit any label below to override built-in wording immediately across every farmer page.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[220px]">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={`${t("common.search")} key / text...`}
                className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs min-h-[38px]"
              />
            </div>

            <select
              aria-label="Dictionary target language"
              value={selectedLang}
              onChange={(e) => setSelectedLang(e.target.value as PreferredLanguage)}
              className="px-3 py-1.5 rounded-xl border border-[#CBD8CB] text-xs bg-white font-semibold min-h-[38px]"
            >
              {LANGUAGE_CATALOG.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.nativeLabel}
                </option>
              ))}
            </select>

            <div className="inline-flex rounded-xl border border-[#CBD8CB] p-0.5 bg-[#F7FAF7]">
              {(["all", "overridden", "custom"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFilterMode(mode)}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold capitalize ${
                    filterMode === mode
                      ? "bg-[#0f4c29] text-white"
                      : "text-[#475569] hover:text-[#0F1F14]"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="divide-y divide-[#EEF4EE] max-h-[540px] overflow-y-auto">
          {canonicalRows.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#5E7263]">
              {t("common.noData")}
            </div>
          ) : (
            canonicalRows.slice(0, 120).map((row) => {
              const draftKey = `${selectedLang}:${row.key}`;
              const currentValue =
                draftValues[draftKey] !== undefined ? draftValues[draftKey] : row.effectiveValue;
              const isDirty =
                draftValues[draftKey] !== undefined &&
                draftValues[draftKey] !== row.effectiveValue;

              return (
                <div
                  key={row.key}
                  className="p-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center text-xs"
                >
                  <div className="lg:col-span-4 min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-mono font-bold text-[#14532D] break-all">
                        {row.key}
                      </span>
                      {row.isOverridden && (
                        <span className="px-1.5 py-0.5 rounded bg-[#FEF3C7] text-[#92400E] text-[10px] font-semibold">
                          Override
                        </span>
                      )}
                      {row.isCustom && (
                        <span className="px-1.5 py-0.5 rounded bg-[#E0F2FE] text-[#0369A1] text-[10px] font-semibold">
                          Custom
                        </span>
                      )}
                    </div>
                    <p className="text-[#4B5E50] line-clamp-2">{row.enValue}</p>
                  </div>

                  <div className="lg:col-span-6">
                    <input
                      type="text"
                      value={currentValue}
                      onChange={(e) =>
                        setDraftValues((prev) => ({
                          ...prev,
                          [draftKey]: e.target.value,
                        }))
                      }
                      aria-label={`Translation for ${row.key} in ${selectedLang}`}
                      className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] bg-[#FAFDFA] focus:bg-white focus:border-[#0f4c29] outline-none text-xs min-h-[38px]"
                    />
                  </div>

                  <div className="lg:col-span-2 flex items-center justify-end gap-1.5">
                    <button
                      type="button"
                      disabled={savingKey === row.key || (!isDirty && currentValue === row.effectiveValue)}
                      onClick={() => void handleSaveTranslation(row.key, currentValue)}
                      className="inline-flex items-center gap-1 px-3 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-45 text-white text-[11px] font-semibold whitespace-nowrap"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{savingKey === row.key ? t("common.saving") : t("admin.i18n.saveBtn")}</span>
                    </button>
                    {row.isOverridden && (
                      <button
                        type="button"
                        disabled={savingKey === row.key}
                        onClick={() => void handleSaveTranslation(row.key, "")}
                        title="Revert to built-in translation"
                        className="p-2 rounded-xl border border-[#CBD8CB] text-[#475569] hover:bg-[#FEF2F2] hover:text-[#991B1B]"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </section>
    </div>
  );
}
