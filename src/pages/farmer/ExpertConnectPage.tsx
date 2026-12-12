import { AlertCircle, CheckCircle2, Send, UserCheck } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import { DEMO_EXPERT_QUESTIONS_FALLBACK } from "../../data/publicDemoData";
import {
  createExpertQuestionInFirebase,
  subscribeExpertQuestions,
} from "../../services/firestoreService";
import type { ExpertQuestion } from "../../types/marutham";

export function ExpertConnectPage() {
  const { user } = useAuth();
  const { t } = useLanguage();
  const [questions, setQuestions] = useState<ExpertQuestion[]>([]);
  const [form, setForm] = useState({
    farmerName: "",
    crop: "",
    district: "",
    question: "",
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = subscribeExpertQuestions(
      (items) => {
        setQuestions(items.length > 0 ? items : DEMO_EXPERT_QUESTIONS_FALLBACK);
      },
      (err) => {
        setQuestions(DEMO_EXPERT_QUESTIONS_FALLBACK);
        setError(err.message);
      }
    );
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (user) {
      setForm((f) => ({
        ...f,
        farmerName: f.farmerName || user.fullName,
        district: f.district || user.district || "",
      }));
    }
  }, [user]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setQuestions((prev) => [
        {
          id: `demo-expq-${Date.now()}`,
          farmerName: `${form.farmerName.trim() || "Demo Visitor"} (Sample)`,
          crop: form.crop.trim(),
          district: form.district.trim() || "Mandya",
          question: form.question.trim(),
          expertName: "KVK Agronomy Desk (Demo Preview)",
          status: "Open",
          answer: "",
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
      setForm({ farmerName: "", crop: "", district: "", question: "" });
      setNotice("Simulated submitting your question locally in Public Demo Mode (live database unchanged).");
      return;
    }
    if (!user.emailVerified) {
      setError("Please sign in with a verified farmer account to submit an expert question.");
      return;
    }
    setError(null);
    setNotice(null);
    try {
      await createExpertQuestionInFirebase(form);
      setForm({
        farmerName: user.fullName || "",
        crop: "",
        district: user.district || "",
        question: "",
      });
      setNotice("Your question has been logged in Firestore for our agricultural specialist team.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to submit question.");
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <PageHeader
        title={t("expertConnect.title")}
        subtitle={t("expertConnect.subtitle")}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 rounded-2xl border border-[#DCE8DC] bg-white p-6 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between gap-2 text-[#14532D]">
            <div className="flex items-center gap-2">
              <UserCheck className="w-5 h-5 text-[#16A34A]" />
              <h2 className="font-display text-lg font-bold">{t("expertConnect.title")}</h2>
            </div>
            {(!user || !user.emailVerified) && (
              <Link to="/farmer-auth" className="text-xs font-semibold underline text-[#166534]">
                {t("nav.signIn")}
              </Link>
            )}
          </div>

          <input
            type="text"
            required
            placeholder={t("auth.fullNameLabel")}
            value={form.farmerName}
            onChange={(e) => setForm({ ...form, farmerName: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
          />
          <div className="grid grid-cols-2 gap-3">
            <input
              type="text"
              required
              placeholder={t("common.crop")}
              value={form.crop}
              onChange={(e) => setForm({ ...form, crop: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
            <input
              type="text"
              placeholder={t("common.district")}
              value={form.district}
              onChange={(e) => setForm({ ...form, district: e.target.value })}
              className="px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
            />
          </div>
          <textarea
            rows={4}
            required
            placeholder={t("cropDoctor.symptomsPlaceholder")}
            value={form.question}
            onChange={(e) => setForm({ ...form, question: e.target.value })}
            className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm"
          />

          {error && (
            <div className="flex items-center gap-2 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-3">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="flex items-center gap-2 text-xs text-[#166534] bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl p-3">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}

          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] text-white font-semibold text-sm flex items-center justify-center gap-2 min-h-[44px]"
          >
            <Send className="w-4 h-4" />
            <span>{t("common.submit")}</span>
          </button>
        </form>

        <div className="lg:col-span-7 space-y-4">
          {questions.length === 0 ? (
            <div className="rounded-2xl border border-[#DCE8DC] bg-white p-8 text-sm text-[#4B5E50]">
              {t("common.noData")}
            </div>
          ) : (
            questions.map((q) => (
              <article key={q.id} className="rounded-2xl border border-[#DCE8DC] bg-white p-6">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-[#166534]">
                    {q.farmerName} · {q.crop} · {q.district}
                  </span>
                  <span className="font-semibold text-[#0F1F14]">{q.status}</span>
                </div>
                <p className="text-base font-semibold text-[#0F1F14] mt-2">{q.question}</p>

                {q.answer ? (
                  <div className="mt-4 rounded-xl bg-[#F4F9F4] border border-[#DCE8DC] p-4">
                    <p className="text-xs font-semibold text-[#14532D]">{q.expertName}</p>
                    <p className="text-sm text-[#334438] mt-1 leading-relaxed">{q.answer}</p>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-[#5E7263]">
                    Assigned to: {q.expertName} · Awaiting specialist response
                  </p>
                )}
              </article>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
