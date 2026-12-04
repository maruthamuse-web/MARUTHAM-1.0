import { ShieldAlert } from "lucide-react";
import React from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

export function AdminRouteGuard({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();

  if (loading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm text-[#4B5E50]">
        Verifying administrator permissions...
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/console/login" replace />;
  }

  if (user.emailVerified === false || (user.role !== "admin" && user.role !== "super_admin")) {
    return (
      <div className="max-w-lg mx-auto px-4 py-16">
        <div className="rounded-2xl border border-[#FECACA] bg-white p-8 text-center space-y-4">
          <div className="w-12 h-12 rounded-2xl bg-[#FEF2F2] text-[#DC2626] flex items-center justify-center mx-auto">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0F1F14]">
            Administrator Access Required
          </h1>
          <p className="text-sm text-[#4B5E50] leading-relaxed">
            You are signed in as <span className="font-semibold text-[#0F1F14]">{user.email}</span> with farmer permissions. Ordinary farmer accounts cannot access the administrator console.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <Link
              to="/"
              className="px-4 py-2.5 rounded-xl bg-[#14532D] text-white text-sm font-semibold min-h-[44px] flex items-center"
            >
              Return to Farmer Homepage
            </Link>
            <button
              type="button"
              onClick={() => void logout()}
              className="px-4 py-2.5 rounded-xl border border-[#CBD8CB] text-sm font-semibold text-[#334438] min-h-[44px]"
            >
              Sign Out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
