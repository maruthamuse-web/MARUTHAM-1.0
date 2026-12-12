import { Database, Pencil, Plus, Search, Trash2, TrendingUp, X } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import {
  deleteMandiPriceInFirebase,
  saveMandiPriceInFirebase,
  seedInitialMandiPricesInFirebase,
} from "../../services/adminRealtimeService";
import type { AuthUser, MandiPriceEntry } from "../../types/marutham";

interface MandiPricesManagerProps {
  rates: MandiPriceEntry[];
  actor: AuthUser;
  onNotice: (msg: string) => void;
  onError: (msg: string) => void;
}

const EMPTY_FORM = {
  commodity: "",
  variety: "",
  state: "Tamil Nadu",
  district: "",
  market: "",
  unit: "Quintal",
  minPrice: "",
  modalPrice: "",
  maxPrice: "",
  trend: "Up",
};

export function MandiPricesManager({
  rates,
  actor,
  onNotice,
  onError,
}: MandiPricesManagerProps) {
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("All");
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const states = useMemo(
    () => ["All", ...Array.from(new Set(rates.map((r) => r.state).filter(Boolean))).sort()],
    [rates]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rates.filter((r) => {
      const stateOk = stateFilter === "All" || r.state === stateFilter;
      const searchOk =
        !q ||
        r.commodity.toLowerCase().includes(q) ||
        r.market.toLowerCase().includes(q) ||
        r.district.toLowerCase().includes(q) ||
        r.variety.toLowerCase().includes(q);
      return stateOk && searchOk;
    });
  }, [rates, search, stateFilter]);

  const openAddForm = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
  };

  const openEditForm = (row: MandiPriceEntry) => {
    setEditingId(row.id);
    setForm({
      commodity: row.commodity,
      variety: row.variety,
      state: row.state,
      district: row.district,
      market: row.market,
      unit: row.unit,
      minPrice: String(row.minPrice),
      modalPrice: String(row.modalPrice),
      maxPrice: String(row.maxPrice),
      trend: row.trend,
    });
    setShowForm(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.commodity.trim() || !form.market.trim() || !form.district.trim()) {
      onError("Commodity, APMC market name, and district are required.");
      return;
    }
    const min = Number(form.minPrice) || 0;
    const modal = Number(form.modalPrice) || 0;
    const max = Number(form.maxPrice) || 0;

    if (modal <= 0) {
      onError("Please specify a valid modal price greater than 0.");
      return;
    }

    setSaving(true);
    try {
      await saveMandiPriceInFirebase(
        {
          id: editingId || undefined,
          commodity: form.commodity.trim(),
          variety: form.variety.trim() || "FAQ",
          state: form.state,
          district: form.district.trim(),
          market: form.market.trim(),
          unit: form.unit || "Quintal",
          minPrice: min,
          modalPrice: modal,
          maxPrice: max || modal,
          trend: form.trend,
        },
        actor
      );
      onNotice(`Successfully saved mandi price for ${form.commodity} (${form.market}).`);
      setShowForm(false);
      setForm(EMPTY_FORM);
      setEditingId(null);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to save Mandi price entry.");
    } finally {
      setSaving(false);
    }
  };

  const handleSeedBenchmarks = async () => {
    setSeeding(true);
    try {
      const count = await seedInitialMandiPricesInFirebase(actor.email);
      onNotice(`Successfully seeded ${count} regional APMC wholesale benchmark prices.`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to seed Mandi benchmarks.");
    } finally {
      setSeeding(false);
    }
  };

  const handleDelete = async (row: MandiPriceEntry) => {
    try {
      await deleteMandiPriceInFirebase(row, actor);
      setConfirmDeleteId(null);
      onNotice(`Removed mandi price record for ${row.commodity} (${row.market}).`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Failed to delete Mandi rate.");
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#EEF4EE] pb-4">
        <div>
          <h2 className="font-display text-lg font-bold text-[#0F1F14]">
            APMC Mandi Wholesale Market Prices &amp; Trends
          </h2>
          <p className="text-xs sm:text-sm text-[#4B5E50]">
            Manage live commodity wholesale rates, modal arrival prices, and regional agricultural market benchmarks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {rates.length === 0 && (
            <button
              type="button"
              disabled={seeding}
              onClick={() => void handleSeedBenchmarks()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#0f4c29] hover:bg-[#f5f9f6] min-h-[42px]"
            >
              <Database className="w-3.5 h-3.5" />
              <span>{seeding ? "Publishing..." : "Load Regional Benchmarks"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={openAddForm}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold min-h-[42px] whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>Add Mandi Rate</span>
          </button>
        </div>
      </div>

      {showForm && (
        <div className="rounded-2xl border border-[#DCE8DC] bg-[#FAFDFA] p-6 space-y-4 shadow-sm">
          <div className="flex items-center justify-between border-b border-[#EEF4EE] pb-3">
            <h3 className="font-display text-base font-bold text-[#0F1F14]">
              {editingId ? "Edit Mandi Rate Entry" : "Publish New Mandi Rate Entry"}
            </h3>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="p-1.5 rounded-lg text-[#5E7263] hover:bg-[#EAF5EC]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Commodity Name *</label>
              <input
                type="text"
                required
                value={form.commodity}
                onChange={(e) => setForm({ ...form, commodity: e.target.value })}
                placeholder="e.g. Paddy (Ponni)"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Variety / Grade</label>
              <input
                type="text"
                value={form.variety}
                onChange={(e) => setForm({ ...form, variety: e.target.value })}
                placeholder="e.g. ADT-43"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">State</label>
              <select
                value={form.state}
                onChange={(e) => setForm({ ...form, state: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="Tamil Nadu">Tamil Nadu</option>
                <option value="Karnataka">Karnataka</option>
                <option value="Maharashtra">Maharashtra</option>
                <option value="Andhra Pradesh">Andhra Pradesh</option>
                <option value="Punjab">Punjab</option>
                <option value="Other">Other</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">District *</label>
              <input
                type="text"
                required
                value={form.district}
                onChange={(e) => setForm({ ...form, district: e.target.value })}
                placeholder="e.g. Thanjavur"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">APMC Market Name *</label>
              <input
                type="text"
                required
                value={form.market}
                onChange={(e) => setForm({ ...form, market: e.target.value })}
                placeholder="e.g. Thanjavur APMC"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Unit</label>
              <select
                value={form.unit}
                onChange={(e) => setForm({ ...form, unit: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="Quintal">Quintal (100 kg)</option>
                <option value="Kg">Kg</option>
                <option value="Ton">Metric Ton</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Min Price (₹)</label>
              <input
                type="number"
                value={form.minPrice}
                onChange={(e) => setForm({ ...form, minPrice: e.target.value })}
                placeholder="2180"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Modal Price (₹) *</label>
              <input
                type="number"
                required
                value={form.modalPrice}
                onChange={(e) => setForm({ ...form, modalPrice: e.target.value })}
                placeholder="2340"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Max Price (₹)</label>
              <input
                type="number"
                value={form.maxPrice}
                onChange={(e) => setForm({ ...form, maxPrice: e.target.value })}
                placeholder="2490"
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-[#0F1F14] mb-1">Price Trend</label>
              <select
                value={form.trend}
                onChange={(e) => setForm({ ...form, trend: e.target.value })}
                className="w-full px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
              >
                <option value="Up">Up (Bullish)</option>
                <option value="Steady">Steady</option>
                <option value="Down">Down (Bearish)</option>
              </select>
            </div>

            <div className="md:col-span-3 flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowForm(false)}
                className="px-4 py-2.5 rounded-xl border border-[#CBD8CB] text-xs font-medium text-[#475569] min-h-[40px]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2.5 rounded-xl bg-[#0f4c29] text-white text-xs font-semibold min-h-[40px]"
              >
                {saving ? "Saving..." : "Save Mandi Rate"}
              </button>
            </div>
          </form>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            placeholder="Search commodity, APMC market or district..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white min-h-[40px]"
          />
        </div>

        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-[#5E7263]">State:</span>
          <select
            value={stateFilter}
            onChange={(e) => setStateFilter(e.target.value)}
            className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-xs bg-white font-medium min-h-[40px]"
          >
            {states.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[#EEF4EE] bg-[#F7FAF7] text-[#5E7263] font-semibold">
                <th className="p-3.5">Commodity &amp; Variety</th>
                <th className="p-3.5">Market Location</th>
                <th className="p-3.5">Min (₹)</th>
                <th className="p-3.5">Modal Price (₹)</th>
                <th className="p-3.5">Max (₹)</th>
                <th className="p-3.5">Trend</th>
                <th className="p-3.5">Updated</th>
                <th className="p-3.5 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4EE] text-[#0F1F14]">
              {filtered.map((row) => (
                <tr key={row.id} className="hover:bg-[#FAFDFA] transition-colors">
                  <td className="p-3.5">
                    <p className="font-bold text-[#0F1F14]">{row.commodity}</p>
                    <p className="text-[11px] text-[#5E7263]">Variety: {row.variety} · per {row.unit}</p>
                  </td>
                  <td className="p-3.5">
                    <p className="font-semibold text-[#334438]">{row.market}</p>
                    <p className="text-[11px] text-[#5E7263]">{row.district}, {row.state}</p>
                  </td>
                  <td className="p-3.5 font-mono">₹{row.minPrice.toLocaleString("en-IN")}</td>
                  <td className="p-3.5 font-mono font-bold text-[#0f4c29]">₹{row.modalPrice.toLocaleString("en-IN")}</td>
                  <td className="p-3.5 font-mono">₹{row.maxPrice.toLocaleString("en-IN")}</td>
                  <td className="p-3.5">
                    <span
                      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${
                        row.trend === "Up"
                          ? "bg-[#F0FDF4] text-[#166534]"
                          : row.trend === "Down"
                            ? "bg-[#FEF2F2] text-[#991B1B]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      <TrendingUp className="w-3 h-3" />
                      <span>{row.trend}</span>
                    </span>
                  </td>
                  <td className="p-3.5 text-[11px] text-[#5E7263]">
                    {row.updatedAt ? new Date(row.updatedAt).toLocaleDateString() : "Just now"}
                  </td>
                  <td className="p-3.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditForm(row)}
                        className="p-1.5 rounded-lg border border-[#DCE8DC] text-[#0f4c29] hover:bg-[#EFF7F0]"
                        title="Edit rate"
                        aria-label={`Edit ${row.commodity}`}
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {confirmDeleteId === row.id ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleDelete(row)}
                            className="px-2 py-1 rounded-lg bg-[#DC2626] text-white text-[11px] font-semibold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1 rounded-lg border border-[#CBD8CB] text-[11px]"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(row.id)}
                          className="p-1.5 rounded-lg border border-[#FECACA] text-[#DC2626] hover:bg-[#FEF2F2]"
                          title="Delete rate"
                          aria-label={`Delete ${row.commodity}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}

              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="p-12 text-center text-sm text-[#5E7263]">
                    No mandi market price records found.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
