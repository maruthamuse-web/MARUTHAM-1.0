import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { useLanguage } from "../context/LanguageContext";

interface PageHeaderProps {
  title: string;
  subtitle: string;
  backTo?: string;
  backLabel?: string;
}

export function PageHeader({
  title,
  subtitle,
  backTo = "/",
  backLabel,
}: PageHeaderProps) {
  const { t } = useLanguage();
  const resolvedBackLabel =
    !backLabel || backLabel === "All Services" ? t("common.allServices") : backLabel;

  return (
    <div className="mb-8">
      <Link
        to={backTo}
        className="inline-flex items-center gap-2 text-sm font-medium text-[#166534] hover:text-[#14532D] mb-4 min-h-[40px] pr-3"
      >
        <ArrowLeft className="w-4 h-4 shrink-0" />
        <span>{resolvedBackLabel}</span>
      </Link>
      <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#0F1F14] tracking-tight text-balance">
        {title}
      </h1>
      <p className="text-base text-[#4B5E50] mt-2 max-w-2xl leading-relaxed">{subtitle}</p>
    </div>
  );
}
