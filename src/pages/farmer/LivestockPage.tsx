import {
  AlertCircle,
  CheckCircle2,
  HeartPulse,
  Milk,
  Plus,
  Syringe,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { DEMO_LIVESTOCK, DEMO_LIVESTOCK_LOGS } from "../../data/publicDemoData";
import {
  createLivestockHealthRecordInFirebase,
  createLivestockRecordInFirebase,
  deleteLivestockHealthRecordInFirebase,
  deleteLivestockRecordInFirebase,
  subscribeLivestockHealthRecords,
  subscribeLivestockRecords,
} from "../../services/modulesFirestoreService";
import type { LivestockHealthRecord, LivestockRecord } from "../../types/marutham";

const SPECIES_OPTIONS: LivestockRecord["species"][] = [
  "Cow",
  "Buffalo",
  "Goat",
  "Sheep",
  "Poultry Flock",
];

const HEALTH_STATUS_OPTIONS: LivestockRecord["healthStatus"][] = [
  "Healthy",
  "Under Observation",
  "Vaccination Due",
];

const LOG_TYPE_OPTIONS: LivestockHealthRecord["recordType"][] = [
  "Vaccination",
  "Deworming",
  "Vet Checkup",
  "Milk Yield Log",
];

export function LivestockPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [animals, setAnimals] = useState<LivestockRecord[]>([]);
  const [healthLogs, setHealthLogs] = useState<LivestockHealthRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [animalForm, setAnimalForm] = useState({
    tagNumber: "",
    animalName: "",
    species: "Cow" as LivestockRecord["species"],
    breed: "",
    ageMonths: "24",
    dailyMilkLitres: "8",
    feedPerDayKg: "18",
    healthStatus: "Healthy" as LivestockRecord["healthStatus"],
    notes: "",
  });

  const [logForm, setLogForm] = useState({
    livestockId: "",
    recordType: "Vaccination" as LivestockHealthRecord["recordType"],
    date: new Date().toISOString().slice(0, 10),
    nextDueDate: "",
    milkLitresLogged: "0",
    expenseInr: "0",
    notes: "",
  });

  const isPublicDemo = !user;

  useEffect(() => {
    if (!user) {
      setAnimals(DEMO_LIVESTOCK);
      setHealthLogs(DEMO_LIVESTOCK_LOGS);
      return;
    }
    if (!user.id || !user.emailVerified) {
      setAnimals([]);
      setHealthLogs([]);
      return;
    }
    const unsubs = [
      subscribeLivestockRecords(user.id, setAnimals, (err) => setError(err.message)),
      subscribeLivestockHealthRecords(user.id, setHealthLogs, (err) => setError(err.message)),
    ];
    return () => unsubs.forEach((u) => u());
  }, [user]);

  useEffect(() => {
    if (animals.length > 0 && !logForm.livestockId) {
      setLogForm((p) => ({ ...p, livestockId: animals[0].id }));
    }
  }, [animals, logForm.livestockId]);

  const summary = useMemo(() => {
    const totalAnimals = animals.length;
    const dailyMilk = animals.reduce((acc, a) => acc + (a.dailyMilkLitres || 0), 0);
    const dailyFeed = animals.reduce((acc, a) => acc + (a.feedPerDayKg || 0), 0);
    const vaccinationDue = animals.filter((a) => a.healthStatus === "Vaccination Due").length;
    return { totalAnimals, dailyMilk, dailyFeed, vaccinationDue };
  }, [animals]);

  const handleAddAnimal = async (e: FormEvent) => {
    e.preventDefault();
    if (isPublicDemo) {
      const now = new Date().toISOString();
      const sim: LivestockRecord = {
        id: `demo-anim-${Date.now()}`,
        ownerUid: "public-demo",
        tagNumber: animalForm.tagNumber,
        animalName: animalForm.animalName,
        species: animalForm.species,
        breed: animalForm.breed,
        ageMonths: Number(animalForm.ageMonths) || 0,
        dailyMilkLitres: Number(animalForm.dailyMilkLitres) || 0,
        feedPerDayKg: Number(animalForm.feedPerDayKg) || 0,
        healthStatus: animalForm.healthStatus,
        notes: animalForm.notes || "Simulated locally in Public Demo Mode.",
        createdAt: now,
        updatedAt: now,
      };
      setAnimals((prev) => [sim, ...prev]);
      setNotice(`Simulated adding "${animalForm.animalName}" locally in Demo Mode (live database unchanged).`);
      setAnimalForm((p) => ({ ...p, tagNumber: "", animalName: "", breed: "", notes: "" }));
      return;
    }
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to register livestock.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await createLivestockRecordInFirebase({
        ownerUid: user.id,
        tagNumber: animalForm.tagNumber,
        animalName: animalForm.animalName,
        species: animalForm.species,
        breed: animalForm.breed,
        ageMonths: Number(animalForm.ageMonths) || 0,
        dailyMilkLitres: Number(animalForm.dailyMilkLitres) || 0,
        feedPerDayKg: Number(animalForm.feedPerDayKg) || 0,
        healthStatus: animalForm.healthStatus,
        notes: animalForm.notes,
      });
      setNotice(`Registered "${animalForm.animalName}" to your livestock ledger.`);
      setAnimalForm((p) => ({ ...p, tagNumber: "", animalName: "", breed: "", notes: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save animal record.");
    }
  };

  const handleAddLog = async (e: FormEvent) => {
    e.preventDefault();
    const chosen = animals.find((a) => a.id === logForm.livestockId) || animals[0];
    if (!chosen) {
      setError("Register at least one animal or flock before logging health or milk entries.");
      return;
    }
    if (isPublicDemo) {
      setHealthLogs((prev) => [
        {
          id: `demo-lvlog-${Date.now()}`,
          ownerUid: "public-demo",
          livestockId: chosen.id,
          animalLabel: `${chosen.animalName} (${chosen.tagNumber})`,
          recordType: logForm.recordType,
          date: logForm.date,
          nextDueDate: logForm.nextDueDate,
          milkLitresLogged: Number(logForm.milkLitresLogged) || 0,
          expenseInr: Number(logForm.expenseInr) || 0,
          notes: logForm.notes || "Simulated locally in Public Demo Mode.",
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setNotice(`Simulated ${logForm.recordType} log for ${chosen.animalName} in Demo Mode.`);
      setLogForm((p) => ({ ...p, nextDueDate: "", milkLitresLogged: "0", expenseInr: "0", notes: "" }));
      return;
    }
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to log livestock care.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await createLivestockHealthRecordInFirebase({
        ownerUid: user.id,
        livestockId: chosen.id,
        animalLabel: `${chosen.animalName} (${chosen.tagNumber})`,
        recordType: logForm.recordType,
        date: logForm.date,
        nextDueDate: logForm.nextDueDate,
        milkLitresLogged: Number(logForm.milkLitresLogged) || 0,
        expenseInr: Number(logForm.expenseInr) || 0,
        notes: logForm.notes,
      });
      setNotice(`Recorded ${logForm.recordType} entry for ${chosen.animalName}.`);
      setLogForm((p) => ({ ...p, nextDueDate: "", milkLitresLogged: "0", expenseInr: "0", notes: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save livestock log.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t("livestock.title")}
        subtitle={t("livestock.subtitle")}
      />

      {isPublicDemo ? (
        <div className="mb-6 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#14532D]">
          <span>
            <strong>Read-Only Demo · Sample Dairy &amp; Herd Registry:</strong> Exploring sample Hallikar &amp; Murrah livestock records. Edits stay local in your browser.
          </span>
          <Link to="/sign-in" className="font-semibold underline text-[#14532D]">
            {t("nav.signIn")} →
          </Link>
        </div>
      ) : !user?.emailVerified ? (
        <div className="mb-6 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-4 flex flex-wrap items-center justify-between gap-2 text-sm text-[#92400E]">
          <span>{t("auth.guardSignInDesc")}</span>
          <Link to="/farmer-auth" className="font-semibold underline text-[#14532D]">
            {t("nav.signIn")} →
          </Link>
        </div>
      ) : null}

      {notice && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Herd Summary Metrics */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs text-[#4B5E50]">Registered Animals / Flocks</p>
          <p className="font-display text-2xl font-bold text-[#0F1F14] mt-1 tabular-nums">
            {summary.totalAnimals}
          </p>
        </div>
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs text-[#4B5E50]">Estimated Daily Milk</p>
          <p className="font-display text-2xl font-bold text-[#0f4c29] mt-1 tabular-nums">
            {summary.dailyMilk.toFixed(1)} L
          </p>
        </div>
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs text-[#4B5E50]">Daily Feed Requirement</p>
          <p className="font-display text-2xl font-bold text-[#0F1F14] mt-1 tabular-nums">
            {summary.dailyFeed.toFixed(1)} kg
          </p>
        </div>
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs text-[#4B5E50]">Vaccination Due</p>
          <p className="font-display text-2xl font-bold text-[#D97706] mt-1 tabular-nums">
            {summary.vaccinationDue}
          </p>
        </div>
      </div>

      {/* Forms */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <form
          onSubmit={handleAddAnimal}
          className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
            <Plus className="w-4 h-4" />
            <span>Register Animal / Poultry Flock</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder="Ear Tag / Batch ID (e.g., IN-TN-402) *"
              value={animalForm.tagNumber}
              onChange={(e) => setAnimalForm({ ...animalForm, tagNumber: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              required
              placeholder="Name / Label (e.g., Lakshmi HF) *"
              value={animalForm.animalName}
              onChange={(e) => setAnimalForm({ ...animalForm, animalName: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <select
              value={animalForm.species}
              onChange={(e) =>
                setAnimalForm({ ...animalForm, species: e.target.value as LivestockRecord["species"] })
              }
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {SPECIES_OPTIONS.map((sp) => (
                <option key={sp} value={sp}>
                  {sp}
                </option>
              ))}
            </select>
            <input
              type="text"
              placeholder="Breed (e.g., Gir, Murrah, Kangayam)"
              value={animalForm.breed}
              onChange={(e) => setAnimalForm({ ...animalForm, breed: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Age (Months)
              </label>
              <input
                type="number"
                min="0"
                value={animalForm.ageMonths}
                onChange={(e) => setAnimalForm({ ...animalForm, ageMonths: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Daily Milk (Litres)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={animalForm.dailyMilkLitres}
                onChange={(e) => setAnimalForm({ ...animalForm, dailyMilkLitres: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Feed / Day (kg)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={animalForm.feedPerDayKg}
                onChange={(e) => setAnimalForm({ ...animalForm, feedPerDayKg: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Health Status
              </label>
              <select
                value={animalForm.healthStatus}
                onChange={(e) =>
                  setAnimalForm({
                    ...animalForm,
                    healthStatus: e.target.value as LivestockRecord["healthStatus"],
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
              >
                {HEALTH_STATUS_OPTIONS.map((hs) => (
                  <option key={hs} value={hs}>
                    {hs}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px]"
          >
            {t("common.save")}
          </button>
        </form>

        <form
          onSubmit={handleAddLog}
          className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
            <Syringe className="w-4 h-4" />
            <span>Log Vaccination, Vet Visit, or Milk Yield</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              value={logForm.livestockId}
              onChange={(e) => setLogForm({ ...logForm, livestockId: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {animals.length === 0 ? (
                <option value="">Register an animal first</option>
              ) : (
                animals.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.animalName} ({a.tagNumber})
                  </option>
                ))
              )}
            </select>
            <select
              value={logForm.recordType}
              onChange={(e) =>
                setLogForm({
                  ...logForm,
                  recordType: e.target.value as LivestockHealthRecord["recordType"],
                })
              }
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
            >
              {LOG_TYPE_OPTIONS.map((lt) => (
                <option key={lt} value={lt}>
                  {lt}
                </option>
              ))}
            </select>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Entry Date
              </label>
              <input
                type="date"
                required
                value={logForm.date}
                onChange={(e) => setLogForm({ ...logForm, date: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Next Booster / Due Date
              </label>
              <input
                type="date"
                value={logForm.nextDueDate}
                onChange={(e) => setLogForm({ ...logForm, nextDueDate: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Milk Yield (Litres)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                value={logForm.milkLitresLogged}
                onChange={(e) => setLogForm({ ...logForm, milkLitresLogged: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Vet / Feed Expense (Rs.)
              </label>
              <input
                type="number"
                min="0"
                value={logForm.expenseInr}
                onChange={(e) => setLogForm({ ...logForm, expenseInr: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
          </div>
          <input
            type="text"
            placeholder="Notes (e.g., FMD vaccination dose, mineral mixture started)"
            value={logForm.notes}
            onChange={(e) => setLogForm({ ...logForm, notes: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
          />
          <button
            type="submit"
            disabled={animals.length === 0}
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-sm font-semibold min-h-[44px]"
          >
            {t("common.add")}
          </button>
        </form>
      </div>

      {/* Herd List & Care Logs */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
            <Milk className="w-5 h-5 text-[#16A34A]" />
            <span>My Herd &amp; Flock Registry ({animals.length})</span>
          </h2>
          {animals.length === 0 ? (
            <p className="text-sm text-[#4B5E50]">{t("common.noData")}</p>
          ) : (
            <div className="divide-y divide-[#EEF4EE]">
              {animals.map((a) => (
                <div key={a.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold text-[#0F1F14]">
                      {a.animalName} · Tag {a.tagNumber}
                    </p>
                    <p className="text-xs text-[#4B5E50] font-mono tabular-nums">
                      {a.species} {a.breed ? `(${a.breed})` : ""} · {a.dailyMilkLitres} L/day ·{" "}
                      {a.feedPerDayKg} kg feed · {a.healthStatus}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isPublicDemo) {
                        setAnimals((prev) => prev.filter((row) => row.id !== a.id));
                        setNotice(`Simulated removing "${a.animalName}" locally in Demo Mode.`);
                        return;
                      }
                      void deleteLivestockRecordInFirebase(a.id);
                    }}
                    aria-label={`Remove ${a.animalName}`}
                    className="p-1.5 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-[#0F1F14] flex items-center gap-2">
            <HeartPulse className="w-5 h-5 text-[#16A34A]" />
            <span>Vaccination &amp; Health History ({healthLogs.length})</span>
          </h2>
          {healthLogs.length === 0 ? (
            <p className="text-sm text-[#4B5E50]">{t("common.noData")}</p>
          ) : (
            <div className="divide-y divide-[#EEF4EE]">
              {healthLogs.map((l) => (
                <div key={l.id} className="py-3 flex items-start justify-between gap-3 text-sm">
                  <div>
                    <p className="font-semibold text-[#0F1F14]">
                      {l.recordType} — {l.animalLabel}
                    </p>
                    <p className="text-xs text-[#4B5E50] font-mono tabular-nums">
                      Date: {l.date}
                      {l.nextDueDate ? ` · Next Due: ${l.nextDueDate}` : ""}
                      {l.milkLitresLogged > 0 ? ` · Milk: ${l.milkLitresLogged} L` : ""}
                      {l.expenseInr > 0 ? ` · Cost: Rs. ${l.expenseInr}` : ""}
                    </p>
                    {l.notes && <p className="text-xs text-[#334438] mt-0.5">{l.notes}</p>}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (isPublicDemo) {
                        setHealthLogs((prev) => prev.filter((row) => row.id !== l.id));
                        setNotice("Simulated removing care log locally in Demo Mode.");
                        return;
                      }
                      void deleteLivestockHealthRecordInFirebase(l.id);
                    }}
                    aria-label="Delete livestock log"
                    className="p-1.5 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2]"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
