import { AlertCircle, CheckCircle2, Plus, Trash2, Wallet } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { DEMO_EXPENSES } from "../../data/publicDemoData";
import {
  createExpenseInFirebase,
  deleteExpenseFromFirebase,
  subscribeExpenses,
} from "../../services/firestoreService";
import type { FarmExpense } from "../../types/marutham";

export function ExpenseTrackerPage() {
  const { user, resendVerificationEmail, reloadCurrentUser } = useAuth();
  const { t } = useLanguage();
  const isPublicDemo = !user;
  const [entries, setEntries] = useState<FarmExpense[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    cropName: "Paddy (ADT-43)",
    type: "expense" as "expense" | "income",
    category: "Fertilizer & Manure",
    amountInr: "",
    notes: "",
  });

  useEffect(() => {
    if (!user) {
      setEntries(DEMO_EXPENSES);
      return;
    }
    if (!user.emailVerified) {
      setEntries([]);
      return;
    }
    const unsubscribe = subscribeExpenses(
      user.id,
      setEntries,
      (err) => setError(err.message)
    );
    return () => unsubscribe();
  }, [user]);

  const summary = useMemo(() => {
    const totalIncome = entries
      .filter((e) => e.type === "income")
      .reduce((s, e) => s + e.amountInr, 0);
    const totalExpense = entries
      .filter((e) => e.type === "expense")
      .reduce((s, e) => s + e.amountInr, 0);
    return { totalIncome, totalExpense, net: totalIncome - totalExpense };
  }, [entries]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!form.amountInr) return;
    if (isPublicDemo) {
      setEntries((prev) => [
        {
          id: `demo-exp-${Date.now()}`,
          ownerUid: "public-demo",
          ...form,
          amountInr: Number(form.amountInr),
          notes: form.notes || "Simulated locally in Public Demo Mode.",
        },
        ...prev,
      ]);
      setForm((f) => ({ ...f, amountInr: "", notes: "" }));
      setNotice("Simulated transaction added locally in Demo Mode (live database unchanged).");
      return;
    }
    if (!user || !user.emailVerified) {
      setError("Please sign in with a verified farmer account to record farm expenses.");
      return;
    }
    setError(null);
    try {
      await createExpenseInFirebase({
        ...form,
        amountInr: Number(form.amountInr),
      });
      setForm((f) => ({ ...f, amountInr: "", notes: "" }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to add transaction.");
    }
  };

  const handleDelete = async (id: string) => {
    if (isPublicDemo) {
      setEntries((prev) => prev.filter((item) => item.id !== id));
      setNotice("Simulated removing sample entry locally in Demo Mode.");
      return;
    }
    setError(null);
    try {
      await deleteExpenseFromFirebase(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to remove transaction.");
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t("expense.title")}
        subtitle={t("expense.subtitle")}
      />

      {isPublicDemo ? (
        <div className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 mb-6 flex flex-wrap items-center justify-between gap-3 text-xs sm:text-sm text-[#14532D]">
          <div>
            <strong>Read-Only Demo · Sample Ledger:</strong> Exploring sample crop &amp; dairy cashflows. Test logging or deleting rows locally — changes stay in your browser only.
          </div>
          <Link
            to="/sign-in"
            className="shrink-0 inline-flex items-center px-4 py-2 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-xs font-semibold"
          >
            {t("nav.signIn")}
          </Link>
        </div>
      ) : !user.emailVerified ? (
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-3 mb-6">
          <h2 className="font-display text-lg font-bold text-[#14532D]">
            Verify your email to access your private ledger
          </h2>
          <p className="text-sm text-[#4B5E50]">
            A verification link was sent to {user.email}. Click it, then refresh your status below.
          </p>
          {notice && <p className="text-xs text-[#166534]">{notice}</p>}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                void reloadCurrentUser()
                  .then((updated) => {
                    if (updated?.emailVerified) {
                      setNotice("Email verified! Your private expense ledger is unlocked.");
                    } else {
                      setNotice("Not verified yet. Open the verification link in your inbox first.");
                    }
                  })
                  .catch((err) =>
                    setError(err instanceof Error ? err.message : "Could not check verification status.")
                  );
              }}
              className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold min-h-[40px]"
            >
              I Verified My Email
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                void resendVerificationEmail()
                  .then(() => setNotice("Verification email resent."))
                  .catch((err) =>
                    setError(err instanceof Error ? err.message : "Could not resend verification email.")
                  );
              }}
              className="px-4 py-2 rounded-xl border border-[#CBD8CB] text-xs font-semibold text-[#14532D] min-h-[40px]"
            >
              Resend Verification Link
            </button>
          </div>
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

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs font-medium text-[#4B5E50]">Total Input Expenses</p>
          <p className="text-2xl font-display font-bold text-[#0F1F14] mt-1 font-mono tabular-nums">
            Rs. {summary.totalExpense.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs font-medium text-[#4B5E50]">Total Harvest Income</p>
          <p className="text-2xl font-display font-bold text-[#166534] mt-1 font-mono tabular-nums">
            Rs. {summary.totalIncome.toLocaleString()}
          </p>
        </div>
        <div className="rounded-2xl border border-[#DCE8DC] bg-white p-5">
          <p className="text-xs font-medium text-[#4B5E50]">Net Farm Balance</p>
          <p
            className={`text-2xl font-display font-bold mt-1 font-mono tabular-nums ${
              summary.net >= 0 ? "text-[#14532D]" : "text-[#DC2626]"
            }`}
          >
            {summary.net >= 0 ? "+" : "-"}Rs. {Math.abs(summary.net).toLocaleString()}
          </p>
        </div>
      </div>

      {(isPublicDemo || (user && user.emailVerified)) && (
        <form onSubmit={handleSubmit} className="rounded-2xl border border-[#DCE8DC] bg-white p-5 mb-6 space-y-4">
          <div className="flex items-center gap-2 text-[#14532D]">
            <Wallet className="w-5 h-5 text-[#16A34A]" />
            <h2 className="font-display text-base font-bold">
              {isPublicDemo ? "Simulate New Transaction (Local Sandbox)" : "Log New Transaction"}
            </h2>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
            <select
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value as "expense" | "income" })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
            >
              <option value="expense">Expense (-)</option>
              <option value="income">Income (+)</option>
            </select>
            <input
              type="text"
              required
              placeholder="Crop Name"
              value={form.cropName}
              onChange={(e) => setForm({ ...form, cropName: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <input
              type="text"
              required
              placeholder="Category (Seeds, Labor, Sale)"
              value={form.category}
              onChange={(e) => setForm({ ...form, category: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <input
              type="number"
              required
              placeholder="Amount (Rs.)"
              value={form.amountInr}
              onChange={(e) => setForm({ ...form, amountInr: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
            />
            <input
              type="date"
              value={form.date}
              onChange={(e) => setForm({ ...form, date: e.target.value })}
              className="px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-mono min-h-[44px]"
            />
          </div>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              placeholder="Notes (optional)"
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              className="flex-1 px-3 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white text-sm font-semibold min-h-[44px] whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{t("expense.addEntry")}</span>
            </button>
          </div>
        </form>
      )}

      <div className="rounded-2xl border border-[#DCE8DC] bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#F7FAF7] text-[#14532D] text-xs">
              <tr>
                <th className="px-5 py-3 font-semibold">Date</th>
                <th className="px-5 py-3 font-semibold">Crop & Category</th>
                <th className="px-5 py-3 font-semibold">Notes</th>
                <th className="px-5 py-3 font-semibold text-right">Amount</th>
                <th className="px-5 py-3 font-semibold text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEF4EE]">
              {entries.map((item) => (
                <tr key={item.id}>
                  <td className="px-5 py-3 font-mono text-xs text-[#4B5E50]">{item.date}</td>
                  <td className="px-5 py-3">
                    <p className="font-semibold text-[#0F1F14]">{item.cropName}</p>
                    <p className="text-xs text-[#5E7263]">{item.category}</p>
                  </td>
                  <td className="px-5 py-3 text-[#4B5E50]">{item.notes || "—"}</td>
                  <td
                    className={`px-5 py-3 text-right font-mono tabular-nums font-semibold ${
                      item.type === "income" ? "text-[#166534]" : "text-[#991B1B]"
                    }`}
                  >
                    {item.type === "income" ? "+" : "-"}Rs. {item.amountInr.toLocaleString()}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => void handleDelete(item.id)}
                      aria-label="Delete ledger entry"
                      className="inline-flex items-center justify-center min-h-[36px] min-w-[36px] rounded-lg text-[#64748B] hover:text-[#DC2626]"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
