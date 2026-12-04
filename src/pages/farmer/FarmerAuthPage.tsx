import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Sprout,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { PageHeader } from "../../components/PageHeader";
import { useAuth } from "../../context/AuthContext";
import {
  getDistrictsForState,
  INDIAN_STATES,
  SUPPORTED_LANGUAGES,
} from "../../data/indiaLocations";
import type { PreferredLanguage } from "../../types/marutham";

export interface FarmerAuthPageProps {
  initialMode?: "signin" | "signup" | "forgot" | "reset";
}

export function FarmerAuthPage({ initialMode }: FarmerAuthPageProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const {
    user,
    loading: authLoading,
    supabaseReady,
    passwordRecoveryActive,
    login,
    registerFarmer,
    requestPasswordReset,
    updatePassword,
  } = useAuth();

  const resolvedInitialMode = (): "signin" | "signup" | "forgot" | "reset" => {
    if (initialMode) return initialMode;
    if (location.pathname === "/sign-up") return "signup";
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
    email: "",
    password: "",
    state: "Karnataka",
    district: "Mandya",
    preferredLanguage: "English" as PreferredLanguage,
  });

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
    } else if (location.pathname === "/reset-password") {
      setMode("reset");
    } else if (location.pathname === "/sign-in") {
      setMode("signin");
    }
  }, [initialMode, location.pathname, passwordRecoveryActive]);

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

    if (!signInEmail.trim() || !signInEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (!signInPassword) {
      setError("Please enter your password.");
      return;
    }

    setSubmitting(true);
    try {
      await login(signInEmail, signInPassword, "farmer");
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
    if (!signUpForm.email.trim() || !signUpForm.email.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }
    if (signUpForm.password.length < 6) {
      setError("Password must be at least 6 characters long.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await registerFarmer(signUpForm);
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

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (!forgotEmail.trim() || !forgotEmail.includes("@")) {
      setError("Please enter a valid email address.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await requestPasswordReset(forgotEmail, "farmer");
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
    setMode(nextMode);
    if (nextMode === "signin" && location.pathname !== "/sign-in") {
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
            ? "Create Farmer Account"
            : mode === "forgot"
            ? "Reset Your Password"
            : mode === "reset"
            ? "Set New Password"
            : "Farmer Sign In"
        }
        subtitle={
          mode === "signup"
            ? "Register with your name, email, password, state, district, and preferred language."
            : mode === "forgot"
            ? "Enter your registered email address to receive a password reset link."
            : mode === "reset"
            ? "Choose a new password for your MARUTHAM farmer account."
            : "Sign in with your registered email address and password to open your farmer dashboard."
        }
      />

      <div className="rounded-2xl border border-[#DCE8DC] bg-white p-6 sm:p-7 space-y-5 shadow-sm">
        {!supabaseReady && (
          <div className="flex items-start gap-2.5 rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs text-[#92400E]">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Supabase connection is not configured in this environment yet. Set{" "}
              <code className="font-mono font-semibold">VITE_SUPABASE_URL</code> and{" "}
              <code className="font-mono font-semibold">VITE_SUPABASE_ANON_KEY</code> to connect live authentication.
            </span>
          </div>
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
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode("signup")}
              className={`py-2.5 rounded-lg text-sm font-semibold transition-colors ${
                mode === "signup" ? "bg-white text-[#14532D] shadow-sm" : "text-[#4B5E50]"
              }`}
            >
              Sign Up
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
                Email Address *
              </label>
              <input
                id="farmer-signin-email"
                type="email"
                required
                autoComplete="email"
                value={signInEmail}
                onChange={(e) => setSignInEmail(e.target.value)}
                placeholder="farmer@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="farmer-signin-password" className="block text-xs font-semibold text-[#0F1F14]">
                  Password *
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setForgotEmail(signInEmail);
                    switchMode("forgot");
                  }}
                  className="text-xs font-medium text-[#166534] hover:underline"
                >
                  Forgot password?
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
                  placeholder="Enter your password"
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
              <span>{submitting ? "Signing In..." : "Sign In"}</span>
            </button>
          </form>
        )}

        {mode === "signup" && (
          <form onSubmit={handleSignUpSubmit} className="space-y-4">
            <div>
              <label htmlFor="farmer-signup-name" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Full Name *
              </label>
              <input
                id="farmer-signup-name"
                type="text"
                required
                autoComplete="name"
                value={signUpForm.fullName}
                onChange={(e) => setSignUpForm({ ...signUpForm, fullName: e.target.value })}
                placeholder="Enter your full name"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="farmer-signup-email" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Email Address *
              </label>
              <input
                id="farmer-signup-email"
                type="email"
                required
                autoComplete="email"
                value={signUpForm.email}
                onChange={(e) => setSignUpForm({ ...signUpForm, email: e.target.value })}
                placeholder="farmer@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <div>
              <label htmlFor="farmer-signup-password" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Password * (minimum 6 characters)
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
                  placeholder="Create a password"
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
                  State *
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
                  District *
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

            <div>
              <label htmlFor="farmer-signup-language" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Preferred Language *
              </label>
              <select
                id="farmer-signup-language"
                required
                value={signUpForm.preferredLanguage}
                onChange={(e) =>
                  setSignUpForm({
                    ...signUpForm,
                    preferredLanguage: e.target.value as PreferredLanguage,
                  })
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm bg-white min-h-[44px]"
              >
                {SUPPORTED_LANGUAGES.map((l) => (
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
              <span>{submitting ? "Creating Account..." : "Sign Up"}</span>
            </button>
          </form>
        )}

        {mode === "forgot" && (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div>
              <label htmlFor="farmer-forgot-email" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                Registered Email Address *
              </label>
              <input
                id="farmer-forgot-email"
                type="email"
                required
                autoComplete="email"
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="farmer@example.com"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 rounded-xl bg-[#14532D] hover:bg-[#166534] disabled:opacity-60 text-white font-semibold text-sm min-h-[48px] flex items-center justify-center gap-2"
            >
              <KeyRound className="w-4 h-4" />
              <span>{submitting ? "Sending Reset Link..." : "Send Password Reset Link"}</span>
            </button>

            <button
              type="button"
              onClick={() => switchMode("signin")}
              className="w-full py-2 text-xs font-semibold text-[#14532D] hover:underline flex items-center justify-center gap-1.5"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Back to Sign In</span>
            </button>
          </form>
        )}

        {mode === "reset" && (
          <form onSubmit={handleResetPasswordSubmit} className="space-y-4">
            <div>
              <label htmlFor="farmer-reset-password" className="block text-xs font-semibold text-[#0F1F14] mb-1">
                New Password *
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
                  placeholder="Enter new password (min 6 characters)"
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
                Confirm New Password *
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
                  placeholder="Re-enter new password"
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
              {submitting ? "Updating Password..." : "Save New Password"}
            </button>
          </form>
        )}

        <div className="pt-3 border-t border-[#EEF4EE] flex items-center justify-between text-xs text-[#5E7263]">
          <span>Platform administrator?</span>
          <Link to="/console/login" className="text-[#14532D] font-semibold hover:underline">
            Administrator Login
          </Link>
        </div>
      </div>
    </div>
  );
}
