import {
  AlertCircle,
  CheckCircle2,
  PackageCheck,
  ShieldAlert,
  Trash2,
  Warehouse,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { DEMO_POST_HARVEST_RECORDS } from "../../data/publicDemoData";
import {
  createPostHarvestRecordInFirebase,
  deletePostHarvestRecordInFirebase,
  subscribePostHarvestRecords,
} from "../../services/modulesFirestoreService";
import type { PostHarvestRecord } from "../../types/marutham";

const STORAGE_METHODS: PostHarvestRecord["storageMethod"][] = [
  "Hermetic Bags",
  "Cold Storage",
  "Warehouse / Godown",
  "Ventilated Silo",
  "Direct Mandi Sale",
];

const GRADE_OPTIONS: PostHarvestRecord["gradeQuality"][] = [
  "Grade A",
  "Grade B",
  "FAQ",
];

const SAFE_MOISTURE_TARGETS: Array<{ cropGroup: string; safePct: number; guidance: string }> = [
  { cropGroup: "Paddy / Rice", safePct: 14, guidance: "Dry in thin layers under sun/mechanical dryer below 14% before bagging." },
  { cropGroup: "Wheat / Maize / Millets", safePct: 12, guidance: "Store <= 12% moisture to prevent weevil and aflatoxin buildup." },
  { cropGroup: "Pulses (Tur, Chana, Moong)", safePct: 10, guidance: "Hermetic triple-layer PICS bags sharply curb bruchid beetle damage." },
  { cropGroup: "Groundnut / Oilseeds", safePct: 8, guidance: "Keep pods <= 8% moisture on raised wooden dunnage away from walls." },
];

function computeSpoilageRiskPct(
  moisturePct: number,
  method: PostHarvestRecord["storageMethod"]
): { riskPct: number; band: string; advice: string } {
  const methodOffset =
    method === "Hermetic Bags" || method === "Cold Storage" || method === "Ventilated Silo"
      ? -12
      : method === "Direct Mandi Sale"
      ? -8
      : 0;
  const excess = Math.max(0, moisturePct - 12);
  const rawRisk = Math.min(95, Math.max(5, Math.round(10 + excess * 7.5 + methodOffset)));
  if (rawRisk >= 50) {
    return {
      riskPct: rawRisk,
      band: "High Spoilage Risk",
      advice: "Dry batch immediately before sealed storage or prioritize near-term mandi dispatch.",
    };
  }
  if (rawRisk >= 25) {
    return {
      riskPct: rawRisk,
      band: "Moderate Risk",
      advice: "Check moisture again after 48 hours and stack sacks on dry pallets with 50 cm wall clearance.",
    };
  }
  return {
    riskPct: rawRisk,
    band: "Low Risk (Safe Range)",
    advice: "Moisture aligns with standard safe storage threshold. Inspect weekly for pests.",
  };
}

export function PostHarvestPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [records, setRecords] = useState<PostHarvestRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [cropName, setCropName] = useState(user?.mainCrops?.[0] || "Paddy");
  const [quantityQuintals, setQuantityQuintals] = useState("25");
  const [moisturePct, setMoisturePct] = useState("13");
  const [storageMethod, setStorageMethod] =
    useState<PostHarvestRecord["storageMethod"]>("Hermetic Bags");
  const [gradeQuality, setGradeQuality] =
    useState<PostHarvestRecord["gradeQuality"]>("Grade A");
  const [packagingType, setPackagingType] = useState("50 kg Jute / PICS Bags");
  const [storageLocation, setStorageLocation] = useState(user?.district || "");
  const [notes, setNotes] = useState("");

  const isPublicDemo = !user;

  useEffect(() => {
    if (!user) {
      setRecords(DEMO_POST_HARVEST_RECORDS);
      return;
    }
    if (!user.id || !user.emailVerified) {
      setRecords([]);
      return;
    }
    const unsub = subscribePostHarvestRecords(user.id, setRecords, (err) =>
      setError(err.message)
    );
    return () => unsub();
  }, [user]);

  const assessment = useMemo(
    () => computeSpoilageRiskPct(Number(moisturePct) || 0, storageMethod),
    [moisturePct, storageMethod]
  );

  const handleSaveBatch = async (e: FormEvent) => {
    e.preventDefault();
    if (isPublicDemo) {
      const now = new Date().toISOString();
      setRecords((prev) => [
        {
          id: `demo-ph-${Date.now()}`,
          ownerUid: "public-demo",
          cropName,
          quantityQuintals: Number(quantityQuintals) || 0,
          moisturePct: Number(moisturePct) || 0,
          storageMethod,
          gradeQuality,
          packagingType,
          spoilageRiskPct: assessment.riskPct,
          storageLocation: storageLocation || "Sample Storage Lot (Demo)",
          notes: notes || "Simulated locally in Public Demo Mode.",
          createdAt: now,
          updatedAt: now,
        },
        ...prev,
      ]);
      setNotice(`Simulated saving "${cropName}" storage lot locally in Demo Mode (live database unchanged).`);
      setNotes("");
      return;
    }
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to record post-harvest batches.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await createPostHarvestRecordInFirebase({
        ownerUid: user.id,
        cropName,
        quantityQuintals: Number(quantityQuintals) || 0,
        moisturePct: Number(moisturePct) || 0,
        storageMethod,
        gradeQuality,
        packagingType,
        spoilageRiskPct: assessment.riskPct,
        storageLocation,
        notes,
      });
      setNotice(`Saved stored lot (${quantityQuintals} quintals of ${cropName}).`);
      setNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save post-harvest lot.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t("postHarvest.title")}
        subtitle={t("postHarvest.subtitle")}
      />

      {isPublicDemo && (
        <div className="mb-5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm text-[#14532D]">
          <span>
            <strong>Read-Only Demo · Sample Storage Inventory:</strong> Test the live moisture spoilage calculator or simulate storing batches locally without touching live records.
          </span>
          <Link to="/sign-in" className="font-semibold underline text-[#14532D]">
            {t("nav.signIn")} →
          </Link>
        </div>
      )}

      {notice && (
        <div className="mb-5 flex items-center gap-2 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          {(!user || !user.emailVerified) && (
            <Link to="/farmer-auth" className="text-xs font-semibold underline text-[#14532D]">
              {t("nav.signIn")}
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8">
        <form
          onSubmit={handleSaveBatch}
          className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
            <Warehouse className="w-5 h-5" />
            <span>Moisture Risk Calculator &amp; Lot Logger</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={cropName}
              onChange={(e) => setCropName(e.target.value)}
              placeholder="Harvested Crop Name *"
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Quantity (Quintals)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                required
                value={quantityQuintals}
                onChange={(e) => setQuantityQuintals(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Measured Moisture (%)
              </label>
              <input
                type="number"
                step="0.5"
                min="0"
                max="100"
                required
                value={moisturePct}
                onChange={(e) => setMoisturePct(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Storage Method
              </label>
              <select
                value={storageMethod}
                onChange={(e) =>
                  setStorageMethod(e.target.value as PostHarvestRecord["storageMethod"])
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
              >
                {STORAGE_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Produce Grade
              </label>
              <select
                value={gradeQuality}
                onChange={(e) =>
                  setGradeQuality(e.target.value as PostHarvestRecord["gradeQuality"])
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
              >
                {GRADE_OPTIONS.map((g) => (
                  <option key={g} value={g}>
                    {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Packaging
              </label>
              <input
                type="text"
                value={packagingType}
                onChange={(e) => setPackagingType(e.target.value)}
                placeholder="e.g., Triple-layer PICS bags"
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
              />
            </div>
            <input
              type="text"
              value={storageLocation}
              onChange={(e) => setStorageLocation(e.target.value)}
              placeholder="Godown / Farm Store Location"
              className="sm:col-span-2 px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
          </div>

          <div
            className={`rounded-xl border p-4 space-y-1 text-xs ${
              assessment.riskPct >= 50
                ? "border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]"
                : assessment.riskPct >= 25
                ? "border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]"
                : "border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]"
            }`}
          >
            <p className="font-bold flex items-center gap-1.5 tabular-nums">
              <ShieldAlert className="w-4 h-4" />
              <span>
                {assessment.band} (Estimated Spoilage Risk Index: {assessment.riskPct}%)
              </span>
            </p>
            <p>{assessment.advice}</p>
          </div>

          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Drying duration, mandi target price, or e-NWR warehouse receipt notes..."
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
          />

          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px]"
          >
            {t("common.save")}
          </button>
        </form>

        <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
          <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
            <PackageCheck className="w-5 h-5" />
            <span>Safe Moisture Threshold Reference</span>
          </h2>
          <div className="divide-y divide-[#EEF4EE]">
            {SAFE_MOISTURE_TARGETS.map((item) => (
              <div key={item.cropGroup} className="py-3 space-y-0.5">
                <div className="flex items-center justify-between text-xs font-bold text-[#0F1F14]">
                  <span>{item.cropGroup}</span>
                  <span className="font-mono text-[#0f4c29] tabular-nums">
                    &lt;= {item.safePct}% moisture
                  </span>
                </div>
                <p className="text-xs text-[#4B5E50] leading-relaxed">{item.guidance}</p>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Stored Lots */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
        <h2 className="font-display text-lg font-bold text-[#0F1F14]">
          Stored Harvest Inventory ({records.length})
        </h2>
        {records.length === 0 ? (
          <p className="text-sm text-[#4B5E50]">
            {t("common.noData")}
          </p>
        ) : (
          <div className="divide-y divide-[#EEF4EE]">
            {records.map((rec) => (
              <div
                key={rec.id}
                className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-sm"
              >
                <div>
                  <p className="font-semibold text-[#0F1F14]">
                    {rec.cropName} — {rec.quantityQuintals} quintals ({rec.gradeQuality})
                  </p>
                  <p className="text-xs text-[#4B5E50] font-mono tabular-nums">
                    Moisture: {rec.moisturePct}% · Method: {rec.storageMethod} · Risk Index:{" "}
                    {rec.spoilageRiskPct}%
                    {rec.storageLocation ? ` · ${rec.storageLocation}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (isPublicDemo) {
                      setRecords((prev) => prev.filter((item) => item.id !== rec.id));
                      setNotice(`Simulated removing "${rec.cropName}" batch locally in Demo Mode.`);
                      return;
                    }
                    void deletePostHarvestRecordInFirebase(rec.id);
                  }}
                  aria-label={`Delete ${rec.cropName} lot`}
                  className="p-2 rounded-lg text-[#991B1B] hover:bg-[#FEF2F2] self-start"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
