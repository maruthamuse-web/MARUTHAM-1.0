import React from "react";
import { useAuth } from "../context/AuthContext";
import { useLanguage } from "../context/LanguageContext";

export function FarmerRouteGuard({ children }: { children: React.ReactNode }) {
  const { loading } = useAuth();
  const { t } = useLanguage();

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm text-[#4B5E50]">
        {t("common.pleaseWait")}
      </div>
    );
  }

  return <>{children}</>;
}
