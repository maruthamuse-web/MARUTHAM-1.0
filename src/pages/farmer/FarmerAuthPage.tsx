import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  Phone,
  RefreshCw,
  ShieldCheck,
  Sprout,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import { useLanguage } from "../../context/LanguageContext";
import {
  getDistrictsForState,
  INDIAN_STATES,
} from "../../data/indiaLocations";
import { resolveApiUrl } from "../../services/apiClient";
import type { PreferredLanguage } from "../../types/marutham";

export interface FarmerAuthPageProps {
  initialMode?: "signin" | "signup" | "forgot" | "reset";
}

export function FarmerAuthPage({ initialMode }: FarmerAuthPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { language, availableLanguages, setLanguage, t } = useLanguage();
  const {
    user,
    loading: authLoading,
    supabaseReady,
    passwordRecoveryActive,
    login,
    registerFarmer,
    requestPasswordReset,
    updatePassword,
    sendPhoneOtp,
    verifyPhoneOtp,
    resetPasswordWithPhoneToken,
  } = useAuth();

  const resolvedInitialMode = (): "signin" | "signup" | "forgot" | "reset" => {
    if (initialMode) return initialMode;
    if (location.pathname === "/sign-up") return "signup";
    if (location.pathname === "/forgot-password") return "forgot";
    if (location.pathname === "/reset-password" || passwordRecoveryActive) return "reset";
    return "signin";
  };

  const [mode, setMode] = useState<"signin" | "signup" | "forgot" | "reset">(resolvedInitialMode);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [signInEmail, setSignInEmail] = useState("");
  const [signInPassword, setSignInPassword] = useState("");

  const [signUpForm, setSignUpForm] = useState({
    fullName: "",
    phone: "",
    email: "",
    password: "",
    state: "Karnataka",
    district: "Mandya",
    village: "",
    preferredLanguage: language as PreferredLanguage,
    farmSizeAcres: "",
    mainCropsText: "",
  });

  const COMMON_CROPS = [
    "Paddy",
    "Wheat",
    "Sugarcane",
    "Cotton",
    "Maize",
    "Ragi",
    "Tur Dal",
    "Groundnut",
    "Tomato",
  ];

  // Forgot Password state (Mobile OTP primary + Email fallback)
  const [recoveryMethod, setRecoveryMethod] = useState<"phone" | "email">("phone");
  const [otpStep, setOtpStep] = useState<"phone" | "otp" | "new_password" | "success">("phone");
  const [forgotPhone, setForgotPhone] = useState("");
  const [maskedPhoneDisplay, setMaskedPhoneDisplay] = useState("");
  const [otpProviderName, setOtpProviderName] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpCooldown, setOtpCooldown] = useState(0);
  const [resetSessionToken, setResetSessionToken] = useState("");
  const [smsGatewayConfigGuide, setSmsGatewayConfigGuide] = useState<{
    supabaseUrl: string;
    steps: string[];
    registeredEmailMasked?: string;
  } | null>(null);
  const [phoneGatewayStatus, setPhoneGatewayStatus] = useState<{
    gatewayConfigured?: boolean;
    supabasePhoneEnabled?: boolean;
  } | null>(null);

  const [forgotEmail, setForgotEmail] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  useEffect(() => {
    if (passwordRecoveryActive) {
      setMode("reset");
      return;
    }
    if (initialMode) {
      setMode(initialMode);
    } else if (location.pathname === "/sign-up") {
      setMode("signup");
    } else if (location.pathname === "/forgot-password") {
      setMode("forgot");
    } else if (location.pathname === "/reset-password") {
      setMode("reset");
    } else if (location.pathname === "/sign-in") {
      setMode("signin");
    }
  }, [initialMode, location.pathname, passwordRecoveryActive]);

  useEffect(() => {
    if (mode !== "forgot") return;
    let cancelled = false;
    fetch(resolveApiUrl("/api/auth/phone/status"))
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data === "object") {
          setPhoneGatewayStatus(data);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [mode]);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  useEffect(() => {
    if (otpStep !== "success") return;
    const redirectTimer = window.setTimeout(() => {
      setError(null);
      setOtpStep("phone");
      setOtpCode("");
      setResetSessionToken("");
      setNewPassword("");
      setConfirmPassword("");
      setMode("signin");
      navigate("/sign-in", {
        replace: true,
        state: { notice: "Password reset successfully. Sign in with your new password." },
      });
    }, 2600);
    return () => window.clearTimeout(redirectTimer);
  }, [otpStep, navigate]);

  useEffect(() => {
    const stateNotice = (location.state as { notice?: string; email?: string } | null) || null;
    if (stateNotice?.notice) {
      setNotice(stateNotice.notice);
    }
    if (stateNotice?.email) {
      setSignInEmail(stateNotice.email);
    }
  }, [location.state]);

  const rawRedirect = searchParams.get("redirect");
  const safeRedirect =
    rawRedirect && rawRedirect.startsWith("/") && !rawRedirect.startsWith("//")
      ? rawRedirect
      : "/my-farm";

  if (authLoading) {
    return (
      <div className="min-h-[60vh] flex items-center justify-center text-sm text-[#4B5E50]">
        Checking authentication status...
      </div>
    );
  }

  // Redirect already-authenticated users away from Sign In / Sign Up to their dashboard
  if (user && mode !== "reset" && !passwordRecoveryActive) {
    const target =
      user.role === "admin" || user.role === "super_admin" ? "/console/dashboard" : safeRedirect;
    return <Navigate to={target} replace />;
  }

  const regDistricts = getDistrictsForState(signUpForm.state);

  const handleStateChange = (nextState: string) => {
    const districts = getDistrictsForState(nextState);
    setSignUpForm((prev) => ({
      ...prev,
      state: nextState,
      district: districts[0]?.name || "",
    }));
  };

  const handleSignInSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const identifier = signInEmail.trim();
    const digits = identifier.replace(/\D/g, "");
    if (!identifier || (!identifier.includes("@") && digits.length < 10)) {
      setError("Please enter a valid email address or 10-digit mobile number.");
      return;
    }
    if (!signInPassword) {
      setError("Please enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      await login(identifier, signInPassword, "farmer");
      navigate(safeRedirect, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignUpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!signUpForm.fullName.trim()) {
      setError("Please enter your full name.");
      return;
    }
    const phoneDigits = signUpForm.phone.replace(/\D/g, "");
    if (phoneDigits.length < 10) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    if (!signUpForm.email.trim() || !signUpForm.email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (signUpForm.password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    const parsedCrops = signUpForm.mainCropsText
      .split(",")
      .map((c) => c.trim())
      .filter(Boolean)
      .slice(0, 15);
    const parsedAcres = signUpForm.farmSizeAcres ? Math.max(0, Number(signUpForm.farmSizeAcres) || 0) : 0;

    setSubmitting(true);
    try {
      const res = await registerFarmer({
        fullName: signUpForm.fullName,
        phone: signUpForm.phone.trim(),
        email: signUpForm.email,
        password: signUpForm.password,
        state: signUpForm.state,
        district: signUpForm.district,
        village: signUpForm.village.trim(),
        preferredLanguage: signUpForm.preferredLanguage,
        farmSizeAcres: parsedAcres,
        mainCrops: parsedCrops,
      });
      if (res.signedIn) {
        navigate("/my-farm", {
          replace: true,
          state: { notice: res.message },
        });
      } else {
        setSignInEmail(signUpForm.email.trim());
        setMode("signin");
        setNotice(res.message);
        navigate("/sign-in", {
          replace: true,
          state: { notice: res.message, email: signUpForm.email.trim() },
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Registration failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setSmsGatewayConfigGuide(null);

    const digits = forgotPhone.replace(/\D/g, "");
    const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!/^[6-9]\d{9}$/.test(tail10)) {
      setError("Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await sendPhoneOtp(tail10, "+91");
      if (!res.ok) {
        if (res.cooldownSeconds) {
          setOtpCooldown(res.cooldownSeconds);
        }
        if (res.code === "SMS_PROVIDER_NOT_CONFIGURED" && res.supabaseConfigGuide) {
          setSmsGatewayConfigGuide({
            supabaseUrl: res.supabaseConfigGuide.supabaseUrl,
            steps: res.supabaseConfigGuide.steps,
            registeredEmailMasked: res.registeredEmailMasked,
          });
        }
        setError(res.error || "Unable to send verification OTP.");
        return;
      }

      setMaskedPhoneDisplay(res.maskedPhone || `+91 ${tail10.slice(0, 2)}•••• ${tail10.slice(-4)}`);
      setOtpProviderName(res.provider || "SMS OTP");
      setOtpCooldown(res.cooldownSeconds || 45);
      setOtpStep("otp");
      setNotice(res.message || "Verification code sent via SMS.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResendOtp = async () => {
    if (otpCooldown > 0 || submitting) return;
    setError(null);
    setNotice(null);
    const digits = forgotPhone.replace(/\D/g, "");
    const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;
    if (!/^[6-9]\d{9}$/.test(tail10)) {
      setError("Please enter a valid 10-digit mobile number.");
      return;
    }
    setSubmitting(true);
    try {
      const res = await sendPhoneOtp(tail10, "+91");
      if (!res.ok) {
        if (res.cooldownSeconds) setOtpCooldown(res.cooldownSeconds);
        setError(res.error || "Could not resend verification code.");
        return;
      }
      setOtpCooldown(res.cooldownSeconds || 45);
      setNotice(res.message || "A new verification code has been sent.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerifyOtpSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const cleanedCode = otpCode.replace(/\D/g, "");
    if (!/^\d{6}$/.test(cleanedCode)) {
      setError("Please enter the 6-digit OTP verification code sent to your phone.");
      return;
    }

    const digits = forgotPhone.replace(/\D/g, "");
    const tail10 = digits.length >= 10 ? digits.slice(-10) : digits;

    setSubmitting(true);
    try {
      const res = await verifyPhoneOtp(tail10, cleanedCode);
      if (!res.ok || !res.resetSessionToken) {
        setError(res.error || "Invalid or expired OTP code.");
        return;
      }
      setResetSessionToken(res.resetSessionToken);
      setOtpStep("new_password");
      setNewPassword("");
      setConfirmPassword("");
      setNotice(res.message || "Mobile number verified. Set your new password below.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleOtpResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setError("For security, your new password must include at least one letter and one number.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match. Please verify both password fields.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await resetPasswordWithPhoneToken(resetSessionToken, newPassword, confirmPassword);
      if (!res.ok) {
        setError(res.error || "Failed to update password. Please verify your mobile number again.");
        return;
      }
      setNotice(res.message || "Password reset successfully!");
      setOtpStep("success");
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    const identifier = forgotEmail.trim();
    const digits = identifier.replace(/\D/g, "");
    if (!identifier || (!identifier.includes("@") && digits.length < 10)) {
      setError("Please enter a valid registered email address or 10-digit mobile number.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordReset(identifier, "farmer");
      setNotice(res.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to send password reset email.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (newPassword.length < 6) {
      setError("New password must be at least 6 characters long.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await updatePassword(newPassword);
      setNewPassword("");
      setConfirmPassword("");
      setNotice(res.message);
      setMode("signin");
      navigate("/sign-in", {
        replace: true,
        state: { notice: res.message },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to update password.");
    } finally {
      setSubmitting(false);
    }
  };

  const switchMode = (nextMode: "signin" | "signup" | "forgot") => {
    setError(null);
    setNotice(null);
    setSmsGatewayConfigGuide(null);
    setMode(nextMode);
    if (nextMode === "forgot") {
      setOtpStep("phone");
      setOtpCode("");
      setResetSessionToken("");
      if (location.pathname !== "/forgot-password") {
        navigate("/forgot-password");
      }
    } else if (nextMode === "signin" && location.pathname !== "/sign-in") {
      navigate("/sign-in", { replace: true });
    } else if (nextMode === "signup" && location.pathname !== "/sign-up") {
      navigate("/sign-up", { replace: true });
    }
  };

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-10">
      <PageHeader
        title={
          mode === "signup"
            ? t("auth.signUpTitle")
            : mode === "forgot"
            ? t("auth.forgotTitle")
            : mode === "reset"
            ? t("auth.resetTitle")
            : t("auth.signInTitle")
        }
        subtitle={
          mode === "signup"
            ? t("auth.signUpSubtitle")
            : mode === "forgot"
            ? t("auth.forgotSubtitle")
            : mode === "reset"
            ? t("auth.forgotSubtitle")
            : t("auth.signInSubtitle")
        }
      />

      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 sm:p-7 space-y-5 shadow-sm">
        {supabaseReady === false && (
          <p className="text-[11px] text-[#5E7263] bg-[#F4F9F4] rounded-xl px-3.5 py-2.5 border border-[#DCE8DC]">
            Authenticated sessions sync securely with Cloud Firestore. Sign in with your registered farmer account or create a new farm profile below.
          </p>
        )}

        {(mode === "signin" || mode === "signup") && (
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F9F4]">
            <button
              type="button"
              onClick={() => switchMode("signin")}
              className={`py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                mode === "signin" ? "bg-white text-[#14532D] shadow-sm" : "text-[#4B5E50]"
              }`}
            >
              {t("nav.signIn")}
            </button>
            <button
              type="button"
              onClick={() => switchMode("signup")}
              className={`py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                mode === "signup" ? "bg-white text-[#14532D] shadow-sm" : "text-[#4B5E50]"
              }`}
            >
              {t("nav.signUp")}
            </button>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        {notice && (
          <div
            role="status"
            className="flex items-start gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {mode === "signin" && (
          <form onSubmit={handleSignInSubmit} className="space-y-4">
            <div>
              <label htmlFor="farmer-signin-email" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.emailLabel")} *
              </label>
              <input
                id="farmer-signin-email"
                type="text"
                required
                autoComplete="username"
                value={signInEmail}
                onChange={(e) => setSignInEmail(e.target.value)}
                placeholder={t("auth.emailPlaceholder")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="farmer-signin-password" className="block text-xs font-semibold text-[#0F1F14]">
                  {t("auth.passwordLabel")} *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const trimmed = signInEmail.trim();
                    if (trimmed.includes("@")) {
                      setForgotEmail(trimmed);
                    } else if (trimmed.replace(/\D/g, "").length >= 10) {
                      setForgotPhone(trimmed.replace(/\D/g, "").slice(-10));
                    }
                    switchMode("forgot");
                  }}
                  className="text-xs font-medium text-[#166534] hover:underline"
                >
                  {t("auth.forgotPasswordLink")}
                </button>
              </div>
              <div className="relative">
                <input
                  id="farmer-signin-password"
                  type={showPassword ? "text" : "password"}
                  required
                  autoComplete="current-password"
                  value={signInPassword}
                  onChange={(e) => setSignInPassword(e.target.value)}
                  placeholder={t("auth.passwordPlaceholder")}
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263] hover:text-[#0F1F14]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2 transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>{submitting ? t("auth.signingIn") : t("auth.signInBtn")}</span>
            </button>

            <Link
              to="/console/login"
              className="w-full py-3 rounded-xl bg-[#F0FDF4] hover:bg-[#DCFCE7] text-[#14532D] border-2 border-[#14532D] font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2 transition-colors shadow-sm"
            >
              <ShieldCheck className="w-4 h-4 text-[#16A34A]" />
              <span>Admin Sign In</span>
            </Link>
          </form>
        )}

        {mode === "signup" && (
          <form onSubmit={handleSignUpSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="farmer-signup-name" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                  {t("auth.fullNameLabel")} *
                </label>
                <input
                  id="farmer-signup-name"
                  type="text"
                  required
                  autoComplete="name"
                  value={signUpForm.fullName}
                  onChange={(e) => setSignUpForm({ ...signUpForm, fullName: e.target.value })}
                  placeholder={t("auth.fullNameLabel")}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="farmer-signup-phone" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                  {t("auth.phoneLabel")} *
                </label>
                <input
                  id="farmer-signup-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={signUpForm.phone}
                  onChange={(e) => setSignUpForm({ ...signUpForm, phone: e.target.value })}
                  placeholder={t("auth.phonePlaceholder")}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="farmer-signup-email" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.emailLabel")} *
              </label>
              <input
                id="farmer-signup-email"
                type="email"
                required
                autoComplete="email"
                value={signUpForm.email}
                onChange={(e) => setSignUpForm({ ...signUpForm, email: e.target.value })}
                placeholder={t("auth.emailPlaceholder")}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="farmer-signup-password" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.passwordLabel")} * ({t("auth.passwordPlaceholder")})
              </label>
              <div className="relative">
                <input
                  id="farmer-signup-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={signUpForm.password}
                  onChange={(e) => setSignUpForm({ ...signUpForm, password: e.target.value })}
                  placeholder={t("auth.passwordPlaceholder")}
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263] hover:text-[#0F1F14]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="farmer-signup-state" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                  {t("common.state")} *
                </label>
                <select
                  id="farmer-signup-state"
                  required
                  value={signUpForm.state}
                  onChange={(e) => handleStateChange(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {INDIAN_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="farmer-signup-district" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                  {t("common.district")} *
                </label>
                <select
                  id="farmer-signup-district"
                  required
                  value={signUpForm.district}
                  onChange={(e) => setSignUpForm({ ...signUpForm, district: e.target.value })}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
                >
                  {regDistricts.map((d) => (
                    <option key={d.name} value={d.name}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div>
                <label htmlFor="farmer-signup-village" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                  {t("common.village")}
                </label>
                <input
                  id="farmer-signup-village"
                  type="text"
                  value={signUpForm.village}
                  onChange={(e) => setSignUpForm({ ...signUpForm, village: e.target.value })}
                  placeholder="e.g., Maddur"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
              </div>

              <div>
                <label htmlFor="farmer-signup-acres" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                  {t("auth.farmSizeLabel")}
                </label>
                <input
                  id="farmer-signup-acres"
                  type="number"
                  min="0"
                  step="0.1"
                  value={signUpForm.farmSizeAcres}
                  onChange={(e) => setSignUpForm({ ...signUpForm, farmSizeAcres: e.target.value })}
                  placeholder="e.g., 3.5"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
              </div>
            </div>

            <div>
              <label htmlFor="farmer-signup-crops" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.mainCropsLabel")}
              </label>
              <input
                id="farmer-signup-crops"
                type="text"
                value={signUpForm.mainCropsText}
                onChange={(e) => setSignUpForm({ ...signUpForm, mainCropsText: e.target.value })}
                placeholder="e.g., Paddy, Sugarcane, Ragi"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {COMMON_CROPS.map((crop) => {
                  const selected = signUpForm.mainCropsText
                    .split(",")
                    .map((c) => c.trim().toLowerCase())
                    .includes(crop.toLowerCase());
                  return (
                    <button
                      key={crop}
                      type="button"
                      onClick={() => {
                        const current = signUpForm.mainCropsText
                          .split(",")
                          .map((c) => c.trim())
                          .filter(Boolean);
                        const exists = current.some((c) => c.toLowerCase() === crop.toLowerCase());
                        const next = exists
                          ? current.filter((c) => c.toLowerCase() !== crop.toLowerCase())
                          : [...current, crop];
                        setSignUpForm({ ...signUpForm, mainCropsText: next.join(", ") });
                      }}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition-colors ${
                        selected
                          ? "bg-[#14532D] border-[#14532D] text-white"
                          : "bg-[#F7FAF7] border-[#DCE8DC] text-[#334438] hover:border-[#16A34A]"
                      }`}
                    >
                      {selected ? `✓ ${crop}` : `+ ${crop}`}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label htmlFor="farmer-signup-language" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.languageLabel")} *
              </label>
              <select
                id="farmer-signup-language"
                required
                value={signUpForm.preferredLanguage}
                onChange={(e) => {
                  const chosen = e.target.value as PreferredLanguage;
                  setSignUpForm({
                    ...signUpForm,
                    preferredLanguage: chosen,
                  });
                  void setLanguage(chosen, { syncProfile: false });
                }}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {availableLanguages.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.nativeLabel}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2 transition-colors"
            >
              <Sprout className="w-4 h-4" />
              <span>{submitting ? t("auth.creatingAccount") : t("auth.createAccountBtn")}</span>
            </button>
          </form>
        )}

        {mode === "forgot" && (
          <div className="space-y-4">
            {/* Recovery Channel Switcher */}
            <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#F4F9F4] border border-[#DCE8DC]">
              <button
                type="button"
                onClick={() => {
                  setRecoveryMethod("phone");
                  setError(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  recoveryMethod === "phone"
                    ? "bg-white text-[#14532D] shadow-sm"
                    : "text-[#4B5E50]"
                }`}
              >
                <Phone className="w-3.5 h-3.5" />
                <span>{t("auth.mobileOtpTab")}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setRecoveryMethod("email");
                  setError(null);
                  setSmsGatewayConfigGuide(null);
                }}
                className={`py-2 px-3 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  recoveryMethod === "email"
                    ? "bg-white text-[#14532D] shadow-sm"
                    : "text-[#4B5E50]"
                }`}
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{t("auth.emailRecoveryTab")}</span>
              </button>
            </div>

            {recoveryMethod === "phone" && (
              <div className="space-y-4">
                {/* Step Indicator */}
                <div className="grid grid-cols-3 gap-2 text-[11px] font-semibold">
                  <div
                    className={`py-1.5 px-2 rounded-lg text-center border ${
                      otpStep === "phone"
                        ? "bg-[#EAF5EC] border-[#16A34A] text-[#14532D]"
                        : "bg-[#FAFDFA] border-[#DCE8DC] text-[#4B5E50]"
                    }`}
                  >
                    1. Mobile (+91)
                  </div>
                  <div
                    className={`py-1.5 px-2 rounded-lg text-center border ${
                      otpStep === "otp"
                        ? "bg-[#EAF5EC] border-[#16A34A] text-[#14532D]"
                        : "bg-[#FAFDFA] border-[#DCE8DC] text-[#4B5E50]"
                    }`}
                  >
                    2. Verify OTP
                  </div>
                  <div
                    className={`py-1.5 px-2 rounded-lg text-center border ${
                      otpStep === "new_password" || otpStep === "success"
                        ? "bg-[#EAF5EC] border-[#16A34A] text-[#14532D]"
                        : "bg-[#FAFDFA] border-[#DCE8DC] text-[#4B5E50]"
                    }`}
                  >
                    3. New Password
                  </div>
                </div>

                {otpStep === "phone" && (
                  <form onSubmit={handleSendOtpSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="farmer-forgot-phone" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        {t("auth.phoneLabel")} *
                      </label>
                      <div className="flex items-stretch gap-2">
                        <span className="inline-flex items-center px-3.5 rounded-xl border border-[#CBD8CB] bg-[#F4F9F4] text-sm font-semibold text-[#14532D] shrink-0 select-none">
                          +91
                        </span>
                        <input
                          id="farmer-forgot-phone"
                          type="tel"
                          inputMode="numeric"
                          required
                          autoComplete="tel-national"
                          maxLength={14}
                          value={forgotPhone}
                          onChange={(e) => setForgotPhone(e.target.value.replace(/[^\d\s-]/g, ""))}
                          placeholder="9876543210"
                          className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                        />
                      </div>
                    </div>

                    {phoneGatewayStatus && !phoneGatewayStatus.gatewayConfigured && !smsGatewayConfigGuide && (
                      <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E] space-y-1">
                        <p className="font-semibold">Supabase Phone / SMS Gateway Notice</p>
                        <p>
                          Real SMS delivery requires enabling the Phone provider in Supabase Dashboard or configuring an SMS gateway. Submitting will check your registration and show full setup steps or switch to Email Reset.
                        </p>
                      </div>
                    )}

                    {smsGatewayConfigGuide && (
                      <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E] space-y-2.5">
                        <p className="font-semibold text-[#78350F]">
                          Supabase Phone OTP Setup Needed
                        </p>
                        <ul className="space-y-1 text-[11px] list-none">
                          {smsGatewayConfigGuide.steps.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ul>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <a
                            href={smsGatewayConfigGuide.supabaseUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#92400E] text-white text-[11px] font-semibold hover:bg-[#78350F]"
                          >
                            Open Supabase Providers
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setRecoveryMethod("email");
                              setError(null);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D97706] bg-white text-[#92400E] text-[11px] font-semibold hover:bg-[#FEF3C7]"
                          >
                            <Mail className="w-3.5 h-3.5" />
                            <span>
                              {t("auth.emailRecoveryTab")}
                              {smsGatewayConfigGuide.registeredEmailMasked
                                ? ` (${smsGatewayConfigGuide.registeredEmailMasked})`
                                : ""}
                            </span>
                          </button>
                        </div>
                      </div>
                    )}

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2 transition-colors"
                    >
                      <Phone className="w-4 h-4" />
                      <span>{submitting ? t("auth.sendingOtp") : t("auth.sendOtpBtn")}</span>
                    </button>
                  </form>
                )}

                {otpStep === "otp" && (
                  <form onSubmit={handleVerifyOtpSubmit} className="space-y-4">
                    <div className="rounded-xl border border-[#DCE8DC] bg-[#FAFDFA] p-3 text-xs text-[#334155]">
                      <span className="font-semibold text-[#14532D]">{otpProviderName}</span> →{" "}
                      <span className="font-semibold text-[#0F1F14]">{maskedPhoneDisplay}</span>
                    </div>

                    <div>
                      <label htmlFor="farmer-otp-code" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        {t("auth.otpLabel")} *
                      </label>
                      <input
                        id="farmer-otp-code"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        maxLength={6}
                        required
                        value={otpCode}
                        onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                        placeholder="000000"
                        className="w-full px-4 py-3 rounded-xl border border-[#CBD8CB] text-center font-mono text-lg tracking-[0.35em] focus:border-[#14532D] outline-none min-h-[48px]"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={submitting || otpCode.length !== 6}
                      className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2 transition-colors"
                    >
                      <ShieldCheck className="w-4 h-4" />
                      <span>{submitting ? t("auth.verifyingOtp") : t("auth.verifyOtpBtn")}</span>
                    </button>

                    <div className="flex items-center justify-between text-xs pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setOtpStep("phone");
                          setOtpCode("");
                          setError(null);
                        }}
                        className="text-[#4B5E50] hover:text-[#14532D] font-medium"
                      >
                        {t("common.back")}
                      </button>

                      <button
                        type="button"
                        disabled={otpCooldown > 0 || submitting}
                        onClick={() => void handleResendOtp()}
                        className="inline-flex items-center gap-1 text-[#14532D] font-semibold disabled:opacity-50 hover:underline"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{otpCooldown > 0 ? `${t("auth.resendOtp")} (${otpCooldown}s)` : t("auth.resendOtp")}</span>
                      </button>
                    </div>
                  </form>
                )}

                {otpStep === "new_password" && (
                  <form onSubmit={handleOtpResetPasswordSubmit} className="space-y-4">
                    <div>
                      <label htmlFor="farmer-otp-new-password" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        {t("auth.newPasswordLabel")} *
                      </label>
                      <div className="relative">
                        <input
                          id="farmer-otp-new-password"
                          type={showPassword ? "text" : "password"}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder={t("auth.passwordPlaceholder")}
                          className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263]"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="farmer-otp-confirm-password" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                        {t("auth.confirmPasswordLabel")} *
                      </label>
                      <div className="relative">
                        <input
                          id="farmer-otp-confirm-password"
                          type={showConfirmPassword ? "text" : "password"}
                          required
                          minLength={6}
                          autoComplete="new-password"
                          value={confirmPassword}
                          onChange={(e) => setConfirmPassword(e.target.value)}
                          placeholder={t("auth.confirmPasswordLabel")}
                          className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowConfirmPassword((prev) => !prev)}
                          aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                          className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263]"
                        >
                          {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <button
                      type="submit"
                      disabled={submitting}
                      className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2 transition-colors"
                    >
                      <Lock className="w-4 h-4" />
                      <span>{submitting ? t("common.saving") : t("auth.savePasswordBtn")}</span>
                    </button>
                  </form>
                )}

                {otpStep === "success" && (
                  <div className="rounded-2xl border border-[#BBF7D0] bg-[#F0FDF4] p-5 text-center space-y-3">
                    <CheckCircle2 className="w-9 h-9 text-[#16A34A] mx-auto" />
                    <div className="space-y-1">
                      <p className="font-display font-bold text-base text-[#14532D]">
                        {t("auth.passwordResetSuccess")}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => switchMode("signin")}
                      className="px-4 py-2 rounded-xl bg-[#14532D] text-white text-xs font-semibold hover:bg-[#166534]"
                    >
                      {t("auth.backToSignIn")}
                    </button>
                  </div>
                )}
              </div>
            )}

            {recoveryMethod === "email" && (
              <form onSubmit={handleForgotSubmit} className="space-y-4">
                <div>
                  <label htmlFor="farmer-forgot-email" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                    {t("auth.emailLabel")} *
                  </label>
                  <input
                    id="farmer-forgot-email"
                    type="text"
                    required
                    autoComplete="username"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    placeholder={t("auth.emailPlaceholder")}
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2"
                >
                  <KeyRound className="w-4 h-4" />
                  <span>{submitting ? t("common.pleaseWait") : t("auth.emailRecoveryTab")}</span>
                </button>
              </form>
            )}

            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="w-full py-2 text-xs font-semibold text-[#14532D] hover:underline flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>{t("auth.backToSignIn")}</span>
            </button>
          </div>
        )}

        {mode === "reset" && (
          <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
            <div>
              <label htmlFor="farmer-reset-password" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.newPasswordLabel")} *
              </label>
              <div className="relative">
                <input
                  id="farmer-reset-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={t("auth.passwordPlaceholder")}
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263]"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="farmer-reset-confirm" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                {t("auth.confirmPasswordLabel")} *
              </label>
              <div className="relative">
                <input
                  id="farmer-reset-confirm"
                  type={showConfirmPassword ? "text" : "password"}
                  required
                  minLength={6}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t("auth.confirmPasswordLabel")}
                  className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                />
                <button
                  type="button"
                  onClick={() => setShowConfirmPassword((prev) => !prev)}
                  aria-label={showConfirmPassword ? "Hide password" : "Show password"}
                  className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263]"
                >
                  {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px]"
            >
              {submitting ? t("common.saving") : t("auth.savePasswordBtn")}
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-[#EEF4EE] flex items-center justify-between text-xs text-[#5E7263]">
          <span>MARUTHAM Smart Agriculture</span>
          <Link to="/" className="text-[#14532D] font-semibold hover:underline">
            {t("nav.home")}
          </Link>
        </div>
      </div>
    </div>
  );
}
