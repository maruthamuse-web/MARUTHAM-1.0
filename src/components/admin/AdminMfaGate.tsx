import jsQR from "jsqr";
import {
  AlertCircle,
  Camera,
  Check,
  Copy,
  Download,
  Eye,
  EyeOff,
  Fingerprint,
  ImageUp,
  KeyRound,
  Lock,
  LogOut,
  Mail,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import QRCode from "qrcode";
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useAuth } from "../../context/AuthContext";
import {
  apiFetch,
  setInMemoryAdminAal2Token,
  setInMemoryAdminMasterToken,
} from "../../services/apiClient";
import { isSupabaseConfigured, supabase } from "../../services/supabaseClient";

export type AdminAssuranceLevel = "aal1" | "aal2";
export type AdminMfaProvider = "supabase_totp" | "server_totp";
type UnlockMode = "qr_scan" | "passkey" | "totp";

interface AdminSecurityContextValue {
  aalLevel: AdminAssuranceLevel;
  masterUnlocked: boolean;
  mfaProvider: AdminMfaProvider;
  aal2ExpiresAt: string | null;
  downgradeMfaSession: (reason?: string) => Promise<void>;
}

const AdminSecurityContext = createContext<AdminSecurityContextValue | undefined>(undefined);

export function useAdminSecurity() {
  const ctx = useContext(AdminSecurityContext);
  if (!ctx) {
    return {
      aalLevel: "aal1" as AdminAssuranceLevel,
      masterUnlocked: false,
      mfaProvider: "server_totp" as AdminMfaProvider,
      aal2ExpiresAt: null,
      downgradeMfaSession: async () => {},
    };
  }
  return ctx;
}

function bufferToBase64Url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function base64UrlToUint8Array(base64url: string): Uint8Array {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const pad = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(base64 + pad);
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    out[i] = raw.charCodeAt(i);
  }
  return out;
}

export function AdminMfaGate({ children }: { children: React.ReactNode }) {
  const { user, logout } = useAuth();
  const useSupabaseMfa = Boolean(user?.authSource === "supabase" && isSupabaseConfigured && supabase);
  const supportsWebAuthn =
    typeof window !== "undefined" && typeof window.PublicKeyCredential !== "undefined";

  const [checking, setChecking] = useState(true);
  const [aalLevel, setAalLevel] = useState<AdminAssuranceLevel>("aal1");
  const [aal2ExpiresAt, setAal2ExpiresAt] = useState<string | null>(null);
  const [unlockMode, setUnlockMode] = useState<UnlockMode>("qr_scan");

  // Server-Verified Admin Master Key Lock State
  const [masterConfigured, setMasterConfigured] = useState(true);
  const [masterSource, setMasterSource] = useState<"env_secret_manager" | "server_scrypt_hash" | "unconfigured">("unconfigured");
  const [masterUnlocked, setMasterUnlocked] = useState(false);
  const [masterExpiresAt, setMasterExpiresAt] = useState<string | null>(null);
  const [masterKeyInput, setMasterKeyInput] = useState("");
  const [masterKeyConfirm, setMasterKeyConfirm] = useState("");
  const [showMasterKey, setShowMasterKey] = useState(false);
  const [lockoutBanner, setLockoutBanner] = useState<string | null>(null);

  // Email-Bound Passkey QR state
  const [hasEmailPasskey, setHasEmailPasskey] = useState(false);
  const [showEmailQrCard, setShowEmailQrCard] = useState(false);
  const [emailPasskeyToken, setEmailPasskeyToken] = useState<string | null>(null);
  const [emailQrImageUrl, setEmailQrImageUrl] = useState<string | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [manualPasskeyInput, setManualPasskeyInput] = useState("");

  // Camera Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerStatus, setScannerStatus] = useState<string>("");
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Device Passkey (WebAuthn) state
  const [hasDevicePasskey, setHasDevicePasskey] = useState(false);

  // TOTP fallback state
  const [needsTotpSetup, setNeedsTotpSetup] = useState(false);
  const [supabaseFactorId, setSupabaseFactorId] = useState<string | null>(null);
  const [totpQrDataUrl, setTotpQrDataUrl] = useState<string | null>(null);
  const [manualSecret, setManualSecret] = useState<string | null>(null);
  const [secretCopied, setSecretCopied] = useState(false);
  const [totpCode, setTotpCode] = useState("");

  // Shared UI status
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lockNotice, setLockNotice] = useState<string | null>(null);

  const stopCameraScanner = useCallback(() => {
    if (scanTimerRef.current !== null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setScannerOpen(false);
  }, []);

  useEffect(() => {
    return () => {
      stopCameraScanner();
    };
  }, [stopCameraScanner]);

  const buildPasskeyScanUrl = useCallback((token: string) => {
    if (typeof window === "undefined") return token;
    return `${window.location.origin}/console/dashboard?passkey=${encodeURIComponent(token)}`;
  }, []);

  const loadOrIssueEmailPasskeyQr = useCallback(
    async (rotate = false) => {
      setError(null);
      try {
        const res = await apiFetch<{
          qrToken: string;
          keyId: string;
          email: string;
        }>("/api/console/security/passkey/qr", {
          method: "POST",
          body: JSON.stringify({ rotate }),
        });
        const scanUrl = buildPasskeyScanUrl(res.qrToken);
        const qrImg = await QRCode.toDataURL(scanUrl, {
          width: 240,
          margin: 2,
          color: { dark: "#0F1F14", light: "#FFFFFF" },
        });
        setEmailPasskeyToken(res.qrToken);
        setEmailQrImageUrl(qrImg);
        setHasEmailPasskey(true);
        setShowEmailQrCard(true);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not generate Email Passkey QR.");
      }
    },
    [buildPasskeyScanUrl]
  );

  const verifyScannedPasskey = useCallback(
    async (scannedValue: string) => {
      const cleaned = scannedValue.trim();
      if (!cleaned) return;
      setSubmitting(true);
      setError(null);
      setLockNotice(null);
      stopCameraScanner();

      try {
        const verified = await apiFetch<{
          aal: AdminAssuranceLevel;
          aal2Token: string;
          expiresAt: string;
        }>("/api/console/security/passkey/verify-qr", {
          method: "POST",
          body: JSON.stringify({ qrToken: cleaned }),
        });
        setInMemoryAdminAal2Token(verified.aal2Token);
        setAal2ExpiresAt(verified.expiresAt);
        setAalLevel("aal2");
        setManualPasskeyInput("");
      } catch (err) {
        setError(err instanceof Error ? err.message : "Passkey QR could not be verified.");
      } finally {
        setSubmitting(false);
      }
    },
    [stopCameraScanner]
  );

  const startTotpEnrollment = useCallback(async () => {
    setError(null);
    if (useSupabaseMfa && supabase) {
      const { data, error: enrollErr } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        friendlyName: "MARUTHAM Admin Authenticator",
      });
      if (enrollErr || !data) {
        setError(enrollErr?.message || "Failed to initialize authenticator setup.");
        return;
      }
      setSupabaseFactorId(data.id);
      setManualSecret(data.totp.secret);
      const svgText = data.totp.qr_code;
      const uri = svgText.startsWith("data:")
        ? svgText
        : `data:image/svg+xml;utf8,${encodeURIComponent(svgText)}`;
      setTotpQrDataUrl(uri);
      setNeedsTotpSetup(true);
      return;
    }

    const enrolled = await apiFetch<{
      alreadyVerified: boolean;
      otpauthUri: string | null;
      secretBase32?: string;
    }>("/api/console/security/mfa/enroll", { method: "POST" });

    if (enrolled.alreadyVerified || !enrolled.otpauthUri) {
      setNeedsTotpSetup(false);
      setTotpQrDataUrl(null);
      setManualSecret(null);
      return;
    }

    const generatedQr = await QRCode.toDataURL(enrolled.otpauthUri, {
      width: 200,
      margin: 2,
      color: { dark: "#0F1F14", light: "#FFFFFF" },
    });
    setTotpQrDataUrl(generatedQr);
    setManualSecret(enrolled.secretBase32 || null);
    setNeedsTotpSetup(true);
  }, [useSupabaseMfa]);

  const checkMfaAssurance = useCallback(async () => {
    setChecking(true);
    setError(null);
    setLockoutBanner(null);
    try {
      const status = await apiFetch<{
        enrolled: boolean;
        pendingSetup: boolean;
        currentLevel: AdminAssuranceLevel;
        aal2ExpiresAt: string | null;
        hasEmailPasskey?: boolean;
        hasWebAuthnPasskey?: boolean;
        mfaLockout?: { locked: boolean; retryAfterSec: number };
        masterLock?: {
          configured: boolean;
          source: "env_secret_manager" | "server_scrypt_hash" | "unconfigured";
          unlocked: boolean;
          expiresAt: string | null;
          lockout?: { locked: boolean; retryAfterSec: number };
        };
      }>("/api/console/security/mfa-status");

      setHasEmailPasskey(Boolean(status.hasEmailPasskey));
      setHasDevicePasskey(Boolean(status.hasWebAuthnPasskey));
      if (status.masterLock) {
        setMasterConfigured(Boolean(status.masterLock.configured));
        setMasterSource(status.masterLock.source);
        setMasterUnlocked(Boolean(status.masterLock.unlocked));
        setMasterExpiresAt(status.masterLock.expiresAt);
        if (status.masterLock.lockout?.locked) {
          setLockoutBanner(
            `Master Key unlock temporarily locked for ${Math.ceil(
              status.masterLock.lockout.retryAfterSec / 60
            )} minute(s).`
          );
        }
      }
      if (status.mfaLockout?.locked) {
        setLockoutBanner(
          `MFA / Passkey verification temporarily locked for ${Math.ceil(
            status.mfaLockout.retryAfterSec / 60
          )} minute(s).`
        );
      }

      // Check if opened directly via email passkey scan link (?passkey=...)
      if (typeof window !== "undefined") {
        const url = new URL(window.location.href);
        const passkeyParam = url.searchParams.get("passkey");
        if (passkeyParam) {
          url.searchParams.delete("passkey");
          window.history.replaceState({}, "", url.pathname + url.search + url.hash);
          const verified = await apiFetch<{
            aal: AdminAssuranceLevel;
            aal2Token: string;
            expiresAt: string;
          }>("/api/console/security/passkey/verify-qr", {
            method: "POST",
            body: JSON.stringify({ qrToken: passkeyParam }),
          });
          setInMemoryAdminAal2Token(verified.aal2Token);
          setAal2ExpiresAt(verified.expiresAt);
          setAalLevel("aal2");
          setChecking(false);
          return;
        }
      }

      if (useSupabaseMfa && supabase) {
        const { data: aalData, error: aalErr } =
          await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
        if (aalErr) throw aalErr;

        if (aalData?.currentLevel === "aal2") {
          setAalLevel("aal2");
          setNeedsTotpSetup(false);
          return;
        }

        setAalLevel("aal1");
        setUnlockMode("totp");
        const { data: factorsData, error: facErr } = await supabase.auth.mfa.listFactors();
        if (facErr) throw facErr;
        const verifiedTotp = factorsData?.totp?.find((f) => f.status === "verified");
        if (verifiedTotp) {
          setSupabaseFactorId(verifiedTotp.id);
          setNeedsTotpSetup(false);
        } else {
          await startTotpEnrollment();
        }
        return;
      }

      if (status.currentLevel === "aal2") {
        setAalLevel("aal2");
        setAal2ExpiresAt(status.aal2ExpiresAt);
        return;
      }

      setAalLevel("aal1");
      if (!status.hasEmailPasskey && status.masterLock?.unlocked) {
        await loadOrIssueEmailPasskeyQr(false);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to check admin security lock status."
      );
      setAalLevel("aal1");
      setMasterUnlocked(false);
    } finally {
      setChecking(false);
    }
  }, [loadOrIssueEmailPasskeyQr, startTotpEnrollment, useSupabaseMfa]);

  useEffect(() => {
    if (user) {
      void checkMfaAssurance();
    }
  }, [user, checkMfaAssurance]);

  const handleMasterLockSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLockNotice(null);
    const trimmed = masterKeyInput.trim();
    if (trimmed.length < 12) {
      setError("Admin Master Key must be at least 12 characters long.");
      return;
    }
    if (trimmed !== masterKeyConfirm.trim()) {
      setError("Master Key entries do not match.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        masterUnlocked: boolean;
        masterToken: string;
        expiresAt: string;
        source: "env_secret_manager" | "server_scrypt_hash";
      }>("/api/console/security/master-lock/setup", {
        method: "POST",
        body: JSON.stringify({ masterKey: trimmed }),
      });
      setInMemoryAdminMasterToken(res.masterToken);
      setMasterConfigured(true);
      setMasterSource(res.source);
      setMasterUnlocked(true);
      setMasterExpiresAt(res.expiresAt);
      setMasterKeyInput("");
      setMasterKeyConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to initialize Admin Master Key.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMasterLockVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLockNotice(null);
    setLockoutBanner(null);
    const trimmed = masterKeyInput.trim();
    if (!trimmed) {
      setError("Enter your Admin Master Key.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        masterUnlocked: boolean;
        masterToken: string;
        expiresAt: string;
        source: "env_secret_manager" | "server_scrypt_hash";
      }>("/api/console/security/master-lock/verify", {
        method: "POST",
        body: JSON.stringify({ masterKey: trimmed }),
      });
      setInMemoryAdminMasterToken(res.masterToken);
      setMasterSource(res.source);
      setMasterUnlocked(true);
      setMasterExpiresAt(res.expiresAt);
      setMasterKeyInput("");
      if (!useSupabaseMfa && !hasEmailPasskey && aalLevel !== "aal2") {
        void loadOrIssueEmailPasskeyQr(false);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Invalid Admin Master Key.";
      if (msg.toLowerCase().includes("locked")) {
        setLockoutBanner(msg);
      }
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Camera QR Scanner
  const handleStartCameraScanner = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError("Camera access is unavailable in this browser. Upload your Passkey QR image instead.");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" }, width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setScannerOpen(true);
      setScannerStatus("Point your Passkey QR code at the camera...");

      // Wait one tick for video element to mount
      window.setTimeout(() => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas) return;
        video.srcObject = stream;
        void video.play().catch(() => {});

        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return;

        scanTimerRef.current = window.setInterval(() => {
          if (video.readyState < 2 || video.videoWidth === 0) return;
          canvas.width = video.videoWidth;
          canvas.height = video.videoHeight;
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
            inversionAttempts: "dontInvert",
          });
          if (decoded?.data) {
            setScannerStatus("Passkey QR detected — unlocking...");
            void verifyScannedPasskey(decoded.data);
          }
        }, 160);
      }, 60);
    } catch (err) {
      stopCameraScanner();
      setError(
        err instanceof Error
          ? `Camera permission denied or unavailable (${err.message}). You can also upload the QR image from your email.`
          : "Unable to open camera scanner."
      );
    }
  };

  // Upload QR Image from Email / Screenshots
  const handleScanUploadedQrImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;

    setError(null);
    setSubmitting(true);

    try {
      const img = new Image();
      const objectUrl = URL.createObjectURL(file);
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("Could not read the selected image."));
        img.src = objectUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext("2d");
      URL.revokeObjectURL(objectUrl);

      if (!ctx) throw new Error("Image decoding unavailable.");
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imageData.data, imageData.width, imageData.height, {
        inversionAttempts: "attemptBoth",
      });

      if (!decoded?.data) {
        throw new Error("No QR code found in that image. Upload the clear Passkey QR from your email.");
      }

      await verifyScannedPasskey(decoded.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to scan QR image.");
      setSubmitting(false);
    }
  };

  const handleDownloadEmailQrCard = async () => {
    if (!emailQrImageUrl || !user?.email) return;
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error("QR render error"));
        img.src = emailQrImageUrl;
      });

      const card = document.createElement("canvas");
      card.width = 420;
      card.height = 500;
      const ctx = card.getContext("2d");
      if (!ctx) return;

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, card.width, card.height);
      ctx.fillStyle = "#0f4c29";
      ctx.fillRect(0, 0, card.width, 76);

      ctx.fillStyle = "#FFFFFF";
      ctx.font = "bold 20px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("MARUTHAM Admin Passkey", card.width / 2, 38);
      ctx.font = "13px sans-serif";
      ctx.fillStyle = "#DCFCE7";
      ctx.fillText(user.email, card.width / 2, 60);

      ctx.drawImage(img, 90, 105, 240, 240);

      ctx.fillStyle = "#0F1F14";
      ctx.font = "bold 14px sans-serif";
      ctx.fillText("Scan to Unlock Admin Console", card.width / 2, 380);
      ctx.fillStyle = "#4B5E50";
      ctx.font = "12px sans-serif";
      ctx.fillText("Keep private in your email or trusted device.", card.width / 2, 405);
      ctx.fillText("Bound exclusively to " + user.email, card.width / 2, 428);

      const link = document.createElement("a");
      link.download = `marutham-passkey-${user.email.split("@")[0]}.png`;
      link.href = card.toDataURL("image/png");
      link.click();
    } catch {
      const link = document.createElement("a");
      link.download = "marutham-email-passkey-qr.png";
      link.href = emailQrImageUrl;
      link.click();
    }
  };

  const handleCopyEmailPasskeyLink = async () => {
    if (!emailPasskeyToken) return;
    try {
      await navigator.clipboard.writeText(buildPasskeyScanUrl(emailPasskeyToken));
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  // Device Biometric Passkey (WebAuthn)
  const handleDevicePasskeyUnlock = async () => {
    if (!supportsWebAuthn) {
      setError("Device passkeys are not supported in this browser. Use Scan Email Passkey instead.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setLockNotice(null);

    try {
      const challengeData = await apiFetch<{
        challenge: string;
        allowCredentials: string[];
        rpId: string;
        user: { id: string; name: string; displayName: string };
      }>("/api/console/security/passkey/webauthn/challenge", { method: "POST" });

      if (hasDevicePasskey && challengeData.allowCredentials.length > 0) {
        const credential = (await navigator.credentials.get({
          publicKey: {
            challenge: base64UrlToUint8Array(challengeData.challenge) as BufferSource,
            rpId: window.location.hostname,
            allowCredentials: challengeData.allowCredentials.map((id) => ({
              type: "public-key",
              id: base64UrlToUint8Array(id) as BufferSource,
            })),
            userVerification: "preferred",
            timeout: 60000,
          },
        })) as PublicKeyCredential | null;

        if (!credential) throw new Error("Passkey prompt was cancelled.");
        const assertion = credential.response as AuthenticatorAssertionResponse;

        const verified = await apiFetch<{
          aal: AdminAssuranceLevel;
          aal2Token: string;
          expiresAt: string;
        }>("/api/console/security/passkey/webauthn/verify", {
          method: "POST",
          body: JSON.stringify({
            credentialId: bufferToBase64Url(credential.rawId),
            clientDataJSON: bufferToBase64Url(assertion.clientDataJSON),
            authenticatorData: bufferToBase64Url(assertion.authenticatorData),
            signature: bufferToBase64Url(assertion.signature),
          }),
        });

        setInMemoryAdminAal2Token(verified.aal2Token);
        setAal2ExpiresAt(verified.expiresAt);
        setAalLevel("aal2");
        return;
      }

      // First-time device passkey registration
      const created = (await navigator.credentials.create({
        publicKey: {
          challenge: base64UrlToUint8Array(challengeData.challenge) as BufferSource,
          rp: { name: "MARUTHAM Admin", id: window.location.hostname },
          user: {
            id: new TextEncoder().encode(challengeData.user.id),
            name: challengeData.user.name,
            displayName: challengeData.user.displayName,
          },
          pubKeyCredParams: [
            { type: "public-key", alg: -7 }, // ES256
            { type: "public-key", alg: -257 }, // RS256
          ],
          authenticatorSelection: {
            residentKey: "preferred",
            userVerification: "preferred",
          },
          timeout: 60000,
        },
      })) as PublicKeyCredential | null;

      if (!created) throw new Error("Passkey setup was cancelled.");
      const attResponse = created.response as AuthenticatorAttestationResponse & {
        getPublicKey?: () => ArrayBuffer | null;
      };
      const spki = typeof attResponse.getPublicKey === "function" ? attResponse.getPublicKey() : null;
      const publicKeySpkiBase64 = spki
        ? btoa(String.fromCharCode(...new Uint8Array(spki)))
        : undefined;

      const registered = await apiFetch<{
        aal: AdminAssuranceLevel;
        aal2Token: string;
        expiresAt: string;
      }>("/api/console/security/passkey/webauthn/register", {
        method: "POST",
        body: JSON.stringify({
          credentialId: bufferToBase64Url(created.rawId),
          clientDataJSON: bufferToBase64Url(attResponse.clientDataJSON),
          publicKeySpkiBase64,
          label: "Device Passkey",
        }),
      });

      setHasDevicePasskey(true);
      setInMemoryAdminAal2Token(registered.aal2Token);
      setAal2ExpiresAt(registered.expiresAt);
      setAalLevel("aal2");
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Device passkey failed. You can use Email Passkey QR instead."
      );
    } finally {
      setSubmitting(false);
    }
  };

  // TOTP fallback handler
  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = totpCode.replace(/\s+/g, "").trim();
    if (!/^\d{6}$/.test(cleaned)) {
      setError("Enter a valid 6-digit code from your Authenticator app.");
      return;
    }

    setSubmitting(true);
    setError(null);
    setLockNotice(null);

    try {
      if (!useSupabaseMfa || !supabase) {
        const verified = await apiFetch<{
          aal: AdminAssuranceLevel;
          aal2Token: string;
          expiresAt: string;
        }>("/api/console/security/mfa/verify", {
          method: "POST",
          body: JSON.stringify({ code: cleaned }),
        });

        setInMemoryAdminAal2Token(verified.aal2Token);
        setAal2ExpiresAt(verified.expiresAt);
        setAalLevel("aal2");
        setNeedsTotpSetup(false);
        setTotpCode("");
        return;
      }

      if (useSupabaseMfa && supabase) {
        let factorId = supabaseFactorId;
        if (!factorId) {
          const { data: factorsData } = await supabase.auth.mfa.listFactors();
          factorId = factorsData?.totp?.[0]?.id || null;
        }
        if (!factorId) {
          const verified = await apiFetch<{
            aal: AdminAssuranceLevel;
            aal2Token: string;
            expiresAt: string;
          }>("/api/console/security/mfa/verify", {
            method: "POST",
            body: JSON.stringify({ code: cleaned }),
          });
          setInMemoryAdminAal2Token(verified.aal2Token);
          setAal2ExpiresAt(verified.expiresAt);
          setAalLevel("aal2");
          setNeedsTotpSetup(false);
          setTotpCode("");
          return;
        }
        const { error: verifyErr } = await supabase.auth.mfa.challengeAndVerify({
          factorId,
          code: cleaned,
        });
        if (verifyErr) {
          const verified = await apiFetch<{
            aal: AdminAssuranceLevel;
            aal2Token: string;
            expiresAt: string;
          }>("/api/console/security/mfa/verify", {
            method: "POST",
            body: JSON.stringify({ code: cleaned }),
          });
          setInMemoryAdminAal2Token(verified.aal2Token);
          setAal2ExpiresAt(verified.expiresAt);
          setAalLevel("aal2");
          setNeedsTotpSetup(false);
          setTotpCode("");
          return;
        }

        await supabase.auth.refreshSession();
        setAalLevel("aal2");
        setNeedsTotpSetup(false);
        setTotpCode("");
        return;
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Code verification failed.");
    } finally {
      setSubmitting(false);
    }
  };

  const downgradeMfaSession = useCallback(
    async (reason = "Admin session locked") => {
      setInMemoryAdminAal2Token(null);
      setInMemoryAdminMasterToken(null);
      setAalLevel("aal1");
      setMasterUnlocked(false);
      setAal2ExpiresAt(null);
      setMasterExpiresAt(null);
      setMasterKeyInput("");
      setLockNotice(`Admin Dashboard locked (${reason}). Verify Master Key and Passkey/MFA to reopen.`);

      try {
        await Promise.allSettled([
          apiFetch("/api/console/security/mfa/downgrade", {
            method: "POST",
            body: JSON.stringify({ reason }),
          }),
          apiFetch("/api/console/security/master-lock/lock", {
            method: "POST",
          }),
        ]);
      } catch {
        // non-blocking
      }

      if (useSupabaseMfa && supabase) {
        await logout();
      }
    },
    [logout, useSupabaseMfa]
  );

  // Automatic server-token expiration lock
  useEffect(() => {
    if (!masterUnlocked || aalLevel !== "aal2") return;
    const expiryTimestamps = [masterExpiresAt, aal2ExpiresAt]
      .filter((v): v is string => Boolean(v))
      .map((iso) => Date.parse(iso))
      .filter((ms) => Number.isFinite(ms));
    if (expiryTimestamps.length === 0) return;

    const soonestMs = Math.min(...expiryTimestamps);
    const delayMs = soonestMs - Date.now();
    if (delayMs <= 0) {
      void downgradeMfaSession("session token expired");
      return;
    }
    const timer = window.setTimeout(() => {
      void downgradeMfaSession("session token expired");
    }, delayMs);
    return () => window.clearTimeout(timer);
  }, [aal2ExpiresAt, aalLevel, downgradeMfaSession, masterExpiresAt, masterUnlocked]);

  const handleCopySecret = async () => {
    if (!manualSecret) return;
    try {
      await navigator.clipboard.writeText(manualSecret);
      setSecretCopied(true);
      setTimeout(() => setSecretCopied(false), 2000);
    } catch {
      // ignore
    }
  };

  if (checking) {
    return (
      <div className="min-h-screen bg-[#f5f9f6] flex items-center justify-center p-6">
        <div className="rounded-2xl border border-[#DCE8DC] bg-white px-8 py-6 text-center space-y-2 max-w-sm">
          <RefreshCw className="w-6 h-6 text-[#0f4c29] animate-spin mx-auto" />
          <p className="font-display font-bold text-sm text-[#0F1F14]">
            Checking Admin Passkey
          </p>
          <p className="text-xs text-[#4B5E50]">
            Preparing your MARUTHAM admin unlock...
          </p>
        </div>
      </div>
    );
  }

  if (!masterUnlocked || aalLevel !== "aal2") {
    const emailMailtoHref =
      emailPasskeyToken && user?.email
        ? `mailto:${encodeURIComponent(user.email)}?subject=${encodeURIComponent(
            "MARUTHAM Admin Passkey Link"
          )}&body=${encodeURIComponent(
            `Open or scan this link when signing into MARUTHAM Admin (${user.email}):\n\n${buildPasskeyScanUrl(
              emailPasskeyToken
            )}\n\nKeep this link private.`
          )}`
        : "#";

    return (
      <div className="min-h-screen bg-[#f5f9f6] flex items-center justify-center px-4 py-8">
        <div className="w-full max-w-md rounded-3xl border border-[#DCE8DC] bg-white p-6 sm:p-7 shadow-sm space-y-5">
          {/* Header */}
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-2xl bg-[#EAF5EC] text-[#0f4c29] flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-[#16A34A] uppercase tracking-wider">
                {masterUnlocked ? "Step 2 of 2 • MFA Verification" : "Step 1 of 2 • Admin Master Lock"}
              </p>
              <h1 className="font-display text-lg sm:text-xl font-bold text-[#0F1F14] truncate">
                {masterUnlocked
                  ? "Unlock with Passkey or Code"
                  : masterConfigured
                    ? "Admin Security Lock"
                    : "Claim Admin Master Key"}
              </h1>
            </div>
          </div>

          <p className="text-xs sm:text-sm text-[#4B5E50] leading-relaxed">
            Signed in as <span className="font-semibold text-[#0F1F14]">{user?.email}</span>.{" "}
            {masterUnlocked
              ? "Master Key verified. Complete Passkey or Authenticator verification to enter the dashboard."
              : masterConfigured
                ? "Enter the server-verified Admin Master Key before accessing datasets, farmer accounts, or security controls."
                : "Set a private 12+ character Admin Master Key on the server for first-run protection (can also be overridden via ADMIN_MASTER_KEY)."}
          </p>

          {lockNotice && (
            <div className="rounded-xl border border-[#FDE68A] bg-[#FFFBEB] p-3 text-xs text-[#92400E]">
              {lockNotice}
            </div>
          )}

          {lockoutBanner && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs font-medium text-[#991B1B] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{lockoutBanner}</span>
            </div>
          )}

          {error && (
            <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] p-3 text-xs text-[#991B1B] flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {/* STEP 1: ADMIN MASTER KEY GATE */}
          {!masterUnlocked ? (
            !masterConfigured ? (
              <form onSubmit={handleMasterLockSetup} className="space-y-3.5">
                <div>
                  <label htmlFor="master-setup-input" className="block text-xs font-semibold text-[#0F1F14] mb-1.5">
                    Create Admin Master Key (min 12 chars)
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="master-setup-input"
                      type={showMasterKey ? "text" : "password"}
                      required
                      minLength={12}
                      value={masterKeyInput}
                      onChange={(e) => setMasterKeyInput(e.target.value)}
                      placeholder="Enter strong private Master Key"
                      autoComplete="new-password"
                      className="w-full pl-10 pr-10 py-3 rounded-xl border border-[#CBD8CB] text-sm focus:border-[#0f4c29] outline-none min-h-[46px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMasterKey((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5E7263] hover:text-[#0f4c29]"
                      aria-label={showMasterKey ? "Hide key" : "Show key"}
                    >
                      {showMasterKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label htmlFor="master-setup-confirm" className="block text-xs font-semibold text-[#0F1F14] mb-1.5">
                    Confirm Admin Master Key
                  </label>
                  <input
                    id="master-setup-confirm"
                    type={showMasterKey ? "text" : "password"}
                    required
                    minLength={12}
                    value={masterKeyConfirm}
                    onChange={(e) => setMasterKeyConfirm(e.target.value)}
                    placeholder="Re-enter Master Key"
                    autoComplete="new-password"
                    className="w-full px-3.5 py-3 rounded-xl border border-[#CBD8CB] text-sm focus:border-[#0f4c29] outline-none min-h-[46px]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-sm font-semibold min-h-[46px] transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? "Saving & Verifying..." : "Set & Unlock Master Lock"}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleMasterLockVerify} className="space-y-3.5">
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="master-verify-input" className="text-xs font-semibold text-[#0F1F14]">
                      Admin Master Key
                    </label>
                    <span className="text-[11px] font-medium text-[#4B5E50]">
                      {masterSource === "env_secret_manager" ? "Server Secret Active" : "Server Hash Lock"}
                    </span>
                  </div>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="master-verify-input"
                      type={showMasterKey ? "text" : "password"}
                      required
                      value={masterKeyInput}
                      onChange={(e) => setMasterKeyInput(e.target.value)}
                      placeholder="Enter Admin Master Key"
                      autoComplete="current-password"
                      className="w-full pl-10 pr-10 py-3 rounded-xl border border-[#CBD8CB] text-sm focus:border-[#0f4c29] outline-none min-h-[46px]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowMasterKey((v) => !v)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5E7263] hover:text-[#0f4c29]"
                      aria-label={showMasterKey ? "Hide key" : "Show key"}
                    >
                      {showMasterKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || !masterKeyInput.trim()}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-sm font-semibold min-h-[46px] transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? "Verifying Master Key..." : "Verify Master Key"}</span>
                </button>
              </form>
            )
          ) : (
            <>
              <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-3 py-2 text-xs font-semibold text-[#14532D] flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5">
                  <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                  <span>Master Key Verified</span>
                </span>
                <button
                  type="button"
                  onClick={() => void downgradeMfaSession("manual lock")}
                  className="text-[11px] underline hover:text-[#0f4c29]"
                >
                  Re-lock
                </button>
              </div>

          {/* Simple Unlock Method Switcher */}
          {!useSupabaseMfa && (
            <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[#F5F9F6] border border-[#DCE8DC]">
              <button
                type="button"
                onClick={() => {
                  setUnlockMode("qr_scan");
                  setError(null);
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  unlockMode === "qr_scan"
                    ? "bg-[#0f4c29] text-white"
                    : "text-[#334155] hover:bg-white"
                }`}
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>QR Scanner</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCameraScanner();
                  setUnlockMode("passkey");
                  setError(null);
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  unlockMode === "passkey"
                    ? "bg-[#0f4c29] text-white"
                    : "text-[#334155] hover:bg-white"
                }`}
              >
                <Fingerprint className="w-3.5 h-3.5" />
                <span>Passkey</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  stopCameraScanner();
                  setUnlockMode("totp");
                  setError(null);
                  if (!totpQrDataUrl) void startTotpEnrollment();
                }}
                className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors ${
                  unlockMode === "totp"
                    ? "bg-[#0f4c29] text-white"
                    : "text-[#334155] hover:bg-white"
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                <span>6-Digit</span>
              </button>
            </div>
          )}

          {/* MODE 1: EMAIL PASSKEY QR SCANNER */}
          {unlockMode === "qr_scan" && !useSupabaseMfa && (
            <div className="space-y-4">
              {/* Camera Scanner Live Viewport */}
              {scannerOpen ? (
                <div className="rounded-2xl border border-[#0f4c29] bg-[#0F1F14] overflow-hidden relative">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-56 object-cover"
                  />
                  <canvas ref={canvasRef} className="hidden" />
                  <div className="px-3.5 py-2.5 bg-black/75 text-white text-xs flex items-center justify-between gap-2">
                    <span className="truncate">{scannerStatus}</span>
                    <button
                      type="button"
                      onClick={stopCameraScanner}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded bg-white/15 hover:bg-white/25 text-white shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Close</span>
                    </button>
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void handleStartCameraScanner()}
                    className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-xs sm:text-sm font-semibold min-h-[46px] transition-colors"
                  >
                    <Camera className="w-4 h-4 shrink-0" />
                    <span>Scan QR with Camera</span>
                  </button>

                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center justify-center gap-2 py-3 px-4 rounded-xl border border-[#CBD8CB] bg-[#FAFDFA] hover:bg-[#F0FDF4] text-[#0f4c29] text-xs sm:text-sm font-semibold min-h-[46px] transition-colors"
                  >
                    <ImageUp className="w-4 h-4 shrink-0" />
                    <span>Upload Email QR</span>
                  </button>

                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => void handleScanUploadedQrImage(e)}
                  />
                </div>
              )}

              {/* Paste Email Passkey Link */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void verifyScannedPasskey(manualPasskeyInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={manualPasskeyInput}
                  onChange={(e) => setManualPasskeyInput(e.target.value)}
                  placeholder="Or paste email passkey link..."
                  className="flex-1 px-3 py-2 rounded-xl border border-[#CBD8CB] text-xs min-h-[40px] outline-none focus:border-[#0f4c29]"
                />
                <button
                  type="submit"
                  disabled={submitting || !manualPasskeyInput.trim()}
                  className="px-3.5 py-2 rounded-xl bg-[#EEF4EE] hover:bg-[#DCFCE7] disabled:opacity-50 text-[#0f4c29] text-xs font-semibold min-h-[40px]"
                >
                  Open
                </button>
              </form>

              {/* My Email Passkey QR Card Toggle & Viewer */}
              <div className="rounded-2xl border border-[#DCE8DC] bg-[#FAFDFA] p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-[#14532D]">
                    <Mail className="w-4 h-4 text-[#16A34A]" />
                    <span>
                      {hasEmailPasskey ? "My Email Passkey QR" : "Generate Email Passkey QR"}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      if (!emailQrImageUrl) {
                        void loadOrIssueEmailPasskeyQr(false);
                      } else {
                        setShowEmailQrCard((v) => !v);
                      }
                    }}
                    className="text-xs font-semibold text-[#0f4c29] hover:underline"
                  >
                    {showEmailQrCard && emailQrImageUrl ? "Hide QR" : "Show QR"}
                  </button>
                </div>

                {showEmailQrCard && emailQrImageUrl && (
                  <div className="space-y-3 text-center pt-1">
                    <p className="text-[11px] text-[#4B5E50]">
                      Save or email this QR to <span className="font-semibold">{user?.email}</span>. Scanning it from your phone or email opens MARUTHAM Admin immediately.
                    </p>
                    <div className="bg-white p-2.5 rounded-xl border border-[#E2ECE2] inline-block mx-auto">
                      <img
                        src={emailQrImageUrl}
                        alt="MARUTHAM Email Passkey QR"
                        className="w-40 h-40 object-contain"
                      />
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleDownloadEmailQrCard()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f4c29] text-white text-xs font-semibold hover:bg-[#14532D]"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save PNG</span>
                      </button>
                      <a
                        href={emailMailtoHref}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-[#0f4c29] text-xs font-semibold hover:bg-[#F5F9F6]"
                      >
                        <Mail className="w-3.5 h-3.5" />
                        <span>Send to Email</span>
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleCopyEmailPasskeyLink()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#CBD8CB] bg-white text-[#334155] text-xs font-semibold hover:bg-[#F5F9F6]"
                      >
                        {copiedLink ? <Check className="w-3.5 h-3.5 text-[#16A34A]" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{copiedLink ? "Copied" : "Copy Link"}</span>
                      </button>
                    </div>
                    <div>
                      <button
                        type="button"
                        onClick={() => void loadOrIssueEmailPasskeyQr(true)}
                        className="text-[11px] text-[#64748B] hover:text-[#DC2626] underline"
                      >
                        Rotate / Replace QR Key
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* MODE 2: 1-TAP DEVICE PASSKEY (WEBAUTHN) */}
          {unlockMode === "passkey" && !useSupabaseMfa && (
            <div className="rounded-2xl border border-[#DCE8DC] bg-[#FAFDFA] p-5 text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl bg-[#EAF5EC] text-[#0f4c29] flex items-center justify-center mx-auto">
                <Fingerprint className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-bold text-[#0F1F14]">
                  {hasDevicePasskey ? "1-Tap Device Passkey Ready" : "Create a Device Passkey"}
                </p>
                <p className="text-xs text-[#4B5E50]">
                  {hasDevicePasskey
                    ? "Use Fingerprint, Face ID, or Windows Hello bound to your email to unlock instantly."
                    : "Save a passkey on this device so next time you can unlock in one tap."}
                </p>
              </div>
              <button
                type="button"
                disabled={submitting || !supportsWebAuthn}
                onClick={() => void handleDevicePasskeyUnlock()}
                className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-sm font-semibold min-h-[46px]"
              >
                <Fingerprint className="w-4 h-4" />
                <span>
                  {submitting
                    ? "Waiting for Device..."
                    : hasDevicePasskey
                      ? "Unlock with Device Passkey"
                      : "Register & Unlock Passkey"}
                </span>
              </button>
            </div>
          )}

          {/* MODE 3: 6-DIGIT AUTHENTICATOR FALLBACK */}
          {(unlockMode === "totp" || useSupabaseMfa) && (
            <div className="space-y-4">
              {needsTotpSetup && totpQrDataUrl && (
                <div className="rounded-2xl border border-[#DCE8DC] bg-[#FAFDFA] p-4 space-y-3 text-center">
                  <div className="flex items-center justify-center gap-1.5 text-xs font-semibold text-[#14532D]">
                    <Smartphone className="w-4 h-4 text-[#16A34A]" />
                    <span>Scan with Google Authenticator or Authy</span>
                  </div>
                  <div className="bg-white p-2.5 rounded-xl border border-[#E2ECE2] inline-block mx-auto">
                    <img
                      src={totpQrDataUrl}
                      alt="Authenticator Setup QR Code"
                      className="w-36 h-36 object-contain"
                    />
                  </div>
                  {manualSecret && (
                    <div className="text-left bg-white rounded-xl border border-[#E2ECE2] p-2.5 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-[10px] font-semibold uppercase text-[#5E7263]">
                          Manual Key
                        </p>
                        <p className="text-xs font-mono text-[#0F1F14] truncate">{manualSecret}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopySecret()}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#CBD8CB] text-xs font-semibold text-[#14532D] shrink-0"
                      >
                        {secretCopied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                        <span>{secretCopied ? "Copied" : "Copy"}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}

              <form onSubmit={handleVerifyTotp} className="space-y-3">
                <div>
                  <label htmlFor="admin-totp-input" className="block text-xs font-semibold text-[#0F1F14] mb-1.5">
                    6-Digit Authenticator Code
                  </label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-[#5E7263] absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="admin-totp-input"
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                      placeholder="000000"
                      className="w-full pl-10 pr-4 py-3 rounded-xl border border-[#CBD8CB] text-center font-mono text-lg tracking-[0.35em] focus:border-[#0f4c29] outline-none min-h-[46px]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submitting || totpCode.length !== 6}
                  className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-[#0f4c29] hover:bg-[#14532D] disabled:opacity-50 text-white text-sm font-semibold min-h-[46px] transition-colors"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{submitting ? "Verifying..." : "Verify & Open Dashboard"}</span>
                </button>
              </form>
            </div>
          )}

            </>
          )}



          {/* Footer */}
          <div className="pt-3 border-t border-[#EEF4EE] flex items-center justify-between text-xs">
            <button
              type="button"
              onClick={() => void checkMfaAssurance()}
              className="text-[#4B5E50] hover:text-[#0f4c29] font-medium"
            >
              Refresh Status
            </button>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1 text-[#DC2626] hover:underline font-semibold"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <AdminSecurityContext.Provider
      value={{
        aalLevel,
        masterUnlocked,
        mfaProvider: useSupabaseMfa ? "supabase_totp" : "server_totp",
        aal2ExpiresAt,
        downgradeMfaSession,
      }}
    >
      {children}
    </AdminSecurityContext.Provider>
  );
}
