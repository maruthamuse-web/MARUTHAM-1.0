import {
  AlertCircle,
  Calculator,
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import {
  deleteInsuranceRecordInFirebase,
  saveInsuranceRecordInFirebase,
  subscribeInsuranceRecords,
} from "../../services/modulesFirestoreService";
import type { InsuranceRecord } from "../../types/marutham";

const SEASONS: InsuranceRecord["season"][] = [
  "Kharif",
  "Rabi",
  "Annual / Horticultural",
];

const CLAIM_STATUS_LABELS: Record<InsuranceRecord["claimStatus"], string> = {
  not_applied: "Not Applied",
  preparing_docs: "Preparing Documents",
  policy_active: "Policy Active",
  claim_submitted: "Loss Claim Submitted",
  settled: "Claim Settled",
};

const PMFBY_CHECKLIST_DOCS = [
  "State Land Ownership Record (RTC / Patta / Khata / Lease)",
  "Sowing Declaration / Patwari / VAO Certificate",
  "DBT-Linked Bank Passbook Copy",
  "Previous Season Loanee Sanction / KCC Details (if applicable)",
];

function getPmfbyCapRate(season: InsuranceRecord["season"]): number {
  if (season === "Rabi") return 0.015;
  if (season === "Annual / Horticultural") return 0.05;
  return 0.02;
}

export function CropInsurancePage() {
  const { user } = useAuth();
  const [records, setRecords] = useState<InsuranceRecord[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [schemeName, setSchemeName] = useState("Pradhan Mantri Fasal Bima Yojana (PMFBY)");
  const [cropName, setCropName] = useState(user?.mainCrops?.[0] || "Paddy");
  const [season, setSeason] = useState<InsuranceRecord["season"]>("Kharif");
  const [areaAcres, setAreaAcres] = useState(String(user?.farmSizeAcres || 2));
  const [sumInsuredPerAcre, setSumInsuredPerAcre] = useState("32000");
  const [policyNumber, setPolicyNumber] = useState("");
  const [claimStatus, setClaimStatus] = useState<InsuranceRecord["claimStatus"]>("preparing_docs");
  const [checklistCompleted, setChecklistCompleted] = useState<string[]>([]);
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!user?.id || !user.emailVerified) {
      setRecords([]);
      return;
    }
    const unsub = subscribeInsuranceRecords(user.id, setRecords, (err) => setError(err.message));
    return () => unsub();
  }, [user?.id, user?.emailVerified]);

  const calculation = useMemo(() => {
    const acres = Math.max(0.1, Number(areaAcres) || 1);
    const perAcre = Math.max(0, Number(sumInsuredPerAcre) || 0);
    const totalSumInsured = Math.round(acres * perAcre);
    const capRate = getPmfbyCapRate(season);
    const estimatedFarmerPremium = Math.round(totalSumInsured * capRate);
    return { acres, totalSumInsured, capRate, estimatedFarmerPremium };
  }, [areaAcres, sumInsuredPerAcre, season]);

  const toggleDoc = (docName: string) => {
    setChecklistCompleted((prev) =>
      prev.includes(docName) ? prev.filter((d) => d !== docName) : [...prev, docName]
    );
  };

  const handleSavePolicy = async (e: FormEvent) => {
    e.preventDefault();
    if (!user?.id || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to save insurance records.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await saveInsuranceRecordInFirebase({
        ownerUid: user.id,
        schemeName,
        cropName,
        season,
        state: user.state || "India",
        district: user.district || "",
        areaAcres: calculation.acres,
        sumInsuredInr: calculation.totalSumInsured,
        estimatedFarmerPremiumInr: calculation.estimatedFarmerPremium,
        policyNumber,
        claimStatus,
        checklistCompleted,
        notes,
      });
      setNotice(`Saved crop insurance record for ${cropName} (${season}).`);
      setPolicyNumber("");
      setNotes("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save insurance record.");
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title="Crop Insurance & Loss Assistance"
        subtitle="Estimate PMFBY farmer premium caps (2% Kharif, 1.5% Rabi, 5% Commercial/Horticultural), track document readiness, and log policies or crop loss claims."
      />

      <div className="mb-6 rounded-2xl border border-[#DCE8DC] bg-[#F4F9F4] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#334438]">
        <p>
          Official Note: Farmer share under PMFBY is capped at 2% (Kharif), 1.5% (Rabi), and 5% (Annual Commercial/Horticultural). Exact District Scale of Finance and cut-off dates are notified by your State Agriculture Department on{" "}
          <strong>pmfby.gov.in</strong>.
        </p>
        <a
          href="https://pmfby.gov.in/"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#0f4c29] text-white font-semibold shrink-0"
        >
          <span>Open PMFBY Official Portal</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>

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
              Sign In
            </Link>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8">
        <form
          onSubmit={handleSavePolicy}
          className="lg:col-span-7 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4"
        >
          <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
            <Calculator className="w-5 h-5" />
            <span>PMFBY Premium Estimator &amp; Policy Tracker</span>
          </h2>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={schemeName}
              onChange={(e) => setSchemeName(e.target.value)}
              placeholder="Scheme / Insurer Name *"
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <input
              type="text"
              required
              value={cropName}
              onChange={(e) => setCropName(e.target.value)}
              placeholder="Insured Crop (e.g., Paddy, Cotton) *"
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[42px]"
            />
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">Season</label>
              <select
                value={season}
                onChange={(e) => setSeason(e.target.value as InsuranceRecord["season"])}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
              >
                {SEASONS.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Insured Area (Acres)
              </label>
              <input
                type="number"
                step="0.25"
                min="0.1"
                value={areaAcres}
                onChange={(e) => setAreaAcres(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Scale of Finance / Acre (Rs.)
              </label>
              <input
                type="number"
                min="0"
                value={sumInsuredPerAcre}
                onChange={(e) => setSumInsuredPerAcre(e.target.value)}
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-[#4B5E50] mb-1">
                Application / Claim Status
              </label>
              <select
                value={claimStatus}
                onChange={(e) =>
                  setClaimStatus(e.target.value as InsuranceRecord["claimStatus"])
                }
                className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[42px]"
              >
                {Object.entries(CLAIM_STATUS_LABELS).map(([k, lbl]) => (
                  <option key={k} value={k}>
                    {lbl}
                  </option>
                ))}
              </select>
            </div>
            <input
              type="text"
              value={policyNumber}
              onChange={(e) => setPolicyNumber(e.target.value)}
              placeholder="Policy / Application Reference No. (optional)"
              className="sm:col-span-2 px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[42px]"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-xl bg-[#F4F9F4] p-4 border border-[#DCE8DC]">
            <div>
              <p className="text-[11px] text-[#5E7263]">Total Sum Insured</p>
              <p className="font-display text-lg font-bold text-[#0F1F14] tabular-nums">
                Rs. {calculation.totalSumInsured.toLocaleString()}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5E7263]">Max Farmer Premium Cap</p>
              <p className="font-display text-lg font-bold text-[#166534] tabular-nums">
                {(calculation.capRate * 100).toFixed(1)}%
              </p>
            </div>
            <div>
              <p className="text-[11px] text-[#5E7263]">Est. Farmer Share</p>
              <p className="font-display text-lg font-bold text-[#0f4c29] tabular-nums">
                Rs. {calculation.estimatedFarmerPremium.toLocaleString()}
              </p>
            </div>
          </div>

          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Loss intimation notes (must be reported within 72 hours for localized hailstorm/inundation)..."
            className="w-full px-3 py-2 rounded-xl border border-[#CBD8CB] text-sm"
          />

          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-sm font-semibold min-h-[44px]"
          >
            Save Policy / Claim Record
          </button>
        </form>

        <div className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4">
          <h2 className="font-display text-lg font-bold text-[#14532D] flex items-center gap-2">
            <ShieldCheck className="w-5 h-5" />
            <span>PMFBY &amp; Loss Claim Checklist</span>
          </h2>
          <div className="space-y-2">
            {PMFBY_CHECKLIST_DOCS.map((docName) => {
              const checked = checklistCompleted.includes(docName);
              return (
                <label
                  key={docName}
                  className="flex items-center gap-2.5 p-2.5 rounded-xl border border-[#E2ECE2] bg-[#FAFDFA] cursor-pointer text-xs sm:text-sm"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDoc(docName)}
                    className="w-4 h-4 accent-[#0f4c29]"
                  />
                  <span className={checked ? "line-through text-[#5E7263]" : "text-[#0F1F14]"}>
                    {docName}
                  </span>
                </label>
              );
            })}
          </div>
          <div className="rounded-xl bg-[#FFFBEB] border border-[#FDE68A] p-3.5 text-xs text-[#92400E] space-y-1">
            <p className="font-semibold">72-Hour Localized Calamity Rule</p>
            <p>
              For hailstorm, landslide, or inundation damage, intimate your crop insurance provider via PMFBY Crop Insurance App, helpline 14447, or your bank branch within 72 hours.
            </p>
          </div>
        </div>
      </div>

      {/* Saved Policies */}
      <section className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3">
        <h2 className="font-display text-lg font-bold text-[#0F1F14]">
          My Tracked Insurance Policies &amp; Claims ({records.length})
        </h2>
        {records.length === 0 ? (
          <p className="text-sm text-[#4B5E50]">
            No crop insurance policies tracked yet. Save an estimate or active policy above.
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
                    {rec.cropName} ({rec.season}) — {CLAIM_STATUS_LABELS[rec.claimStatus]}
                  </p>
                  <p className="text-xs text-[#4B5E50] font-mono tabular-nums">
                    {rec.areaAcres} acres · Sum Insured Rs. {rec.sumInsuredInr.toLocaleString()} ·
                    Est. Premium Rs. {rec.estimatedFarmerPremiumInr.toLocaleString()}
                    {rec.policyNumber ? ` · Policy #${rec.policyNumber}` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void deleteInsuranceRecordInFirebase(rec.id)}
                  aria-label={`Delete ${rec.cropName} policy`}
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
