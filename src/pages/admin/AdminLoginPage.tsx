import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  ShieldCheck,
  Sprout,
} from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { BOOTSTRAP_ADMIN_EMAIL } from "../../services/firebase";

export function AdminLoginPage() {
  const navigate = useNavigate();
  const { user, login, loginWithGoogle, requestPasswordReset } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [forgotMode, setForgotMode] = useState(false);

  if (user && (user.role === "admin" || user.role === "super_admin")) {
    return <Navigate to="/console/dashboard" replace />;
  }

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await login(email, password, "admin");
      navigate("/console/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Administrator authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleGoogleAdminSignIn = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      await loginWithGoogle("admin");
      navigate("/console/dashboard", { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Google administrator sign-in failed.");
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await requestPasswordReset(email, "admin");
      setNotice(res.message);
      setForgotMode(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Password recovery failed.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 py-12 bg-[#f5f9f6]">
      <div className="w-full max-w-md rounded-3xl border border-[#DCE8DC] bg-white p-7 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <Link to="/" className="flex items-center gap-2 text-[#0f4c29] font-display font-bold text-lg">
            <span className="w-8 h-8 rounded-xl bg-[#0f4c29] text-white flex items-center justify-center">
              <Sprout className="w-4 h-4 text-[#f59e0b]" />
            </span>
            <span>MARUTHAM</span>
          </Link>
          <span className="text-xs font-semibold text-[#4B5E50]">Firebase Auth Console</span>
        </div>

        <div className="mb-6">
          <div className="w-11 h-11 rounded-2xl bg-[#EAF5EC] text-[#0f4c29] flex items-center justify-center mb-3">
            {forgotMode ? <KeyRound className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
          </div>
          <h1 className="font-display text-2xl font-bold text-[#0f172a]">
            {forgotMode ? "Reset Administrator Password" : "Administrator Sign In"}
          </h1>
          <p className="text-sm text-[#4B5E50] mt-1">
            {forgotMode
              ? "Enter your administrator email address to receive a Firebase password reset link."
              : "Authorized administrators only. Farmer accounts cannot sign in here."}
          </p>
        </div>

        {error && (
          <div className="mb-4 rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3.5 text-sm text-[#991B1B] space-y-2.5">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
            {!forgotMode && (
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogleAdminSignIn()}
                className="w-full py-2 rounded-lg bg-[#0f4c29] hover:bg-[#14532D] text-white text-xs font-semibold transition-colors"
              >
                Sign In with Google Instead
              </button>
            )}
          </div>
        )}

        {notice && (
          <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-3.5 text-sm text-[#166534]">
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{notice}</span>
          </div>
        )}

        {forgotMode ? (
          <form onSubmit={handleForgotSubmit} className="space-y-4">
            <div>
              <label htmlFor="reset-email" className="block text-xs font-semibold text-[#0f172a] mb-1">
                Administrator Email Address
              </label>
              <input
                id="reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={BOOTSTRAP_ADMIN_EMAIL}
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
              />
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] text-white font-semibold text-sm min-h-[48px]"
            >
              {loading ? "Sending..." : "Send Reset Link"}
            </button>

            <button
              type="button"
              onClick={() => {
                setForgotMode(false);
                setError(null);
              }}
              className="w-full py-2 text-sm font-medium text-[#0f4c29] hover:underline"
            >
              Back to Administrator Login
            </button>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="rounded-2xl border border-[#DCE8DC] bg-[#f5f9f6] p-4 space-y-3">
              <div className="flex items-start gap-2.5 text-xs text-[#334155]">
                <ShieldCheck className="w-4 h-4 text-[#0f4c29] shrink-0 mt-0.5" />
                <p className="leading-relaxed">
                  Use <span className="font-semibold text-[#0f172a]">Google Sign-In</span> with{" "}
                  <span className="font-mono font-semibold text-[#0f4c29]">{BOOTSTRAP_ADMIN_EMAIL}</span>{" "}
                  to open the MARUTHAM Admin Dashboard.
                </p>
              </div>

              <button
                type="button"
                disabled={loading}
                onClick={() => void handleGoogleAdminSignIn()}
                className="w-full py-3.5 px-4 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-60 text-white font-semibold text-sm min-h-[50px] flex items-center justify-center gap-2.5 transition-colors shadow-sm"
              >
                <span className="w-5 h-5 rounded-full bg-white flex items-center justify-center shrink-0">
                  <svg className="w-3.5 h-3.5" viewBox="0 0 24 24" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                </span>
                <span>{loading ? "Signing In..." : "Continue with Google (Admin)"}</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                setShowEmailForm((prev) => !prev);
                setError(null);
              }}
              className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border border-[#E2ECE2] text-xs font-semibold text-[#4B5E50] hover:text-[#0f4c29] hover:bg-[#f5f9f6] transition-colors"
            >
              <span>Sign in with Email & Password (password-enabled admins)</span>
              {showEmailForm ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
            </button>

            {showEmailForm && (
              <form onSubmit={handleLogin} className="space-y-4 pt-1">
                <div>
                  <label htmlFor="admin-email" className="block text-xs font-semibold text-[#0f172a] mb-1">
                    Admin Email Address
                  </label>
                  <input
                    id="admin-email"
                    type="email"
                    required
                    autoComplete="off"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="admin@marutham.org"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="admin-password" className="block text-xs font-semibold text-[#0f172a]">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setForgotMode(true);
                        setError(null);
                        setNotice(null);
                      }}
                      className="text-xs font-medium text-[#0f4c29] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="admin-password"
                      type={showPassword ? "text" : "password"}
                      required
                      autoComplete="off"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter administrator password"
                      className="w-full px-3.5 py-2.5 pr-11 rounded-xl border border-[#CBD8CB] text-sm min-h-[44px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? "Hide password" : "Show password"}
                      className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center text-[#5E7263] hover:text-[#0f172a]"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 rounded-xl border border-[#0f4c29] text-[#0f4c29] hover:bg-[#EAF5EC] disabled:opacity-60 font-semibold text-sm min-h-[46px] transition-colors"
                >
                  {loading ? "Verifying..." : "Sign In with Email & Password"}
                </button>
              </form>
            )}
          </div>
        )}

        <div className="mt-6 pt-4 border-t border-[#EEF4EE] flex items-center justify-between text-xs text-[#5E7263]">
          <Link to="/" className="hover:text-[#0f4c29] hover:underline">
            Return to Farmer Site
          </Link>
          <Link to="/farmer-auth" className="hover:text-[#0f4c29] hover:underline">
            Farmer Login
          </Link>
        </div>
      </div>
    </div>
  );
}
