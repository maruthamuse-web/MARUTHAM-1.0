import { deleteApp, initializeApp } from "firebase/app";
import {
  createUserWithEmailAndPassword,
  getAuth,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser,
} from "firebase/auth";
import { doc, getDoc, getDocFromServer, serverTimestamp, setDoc, updateDoc } from "firebase/firestore";
import type { User as SupabaseUser } from "@supabase/supabase-js";
import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import firebaseConfig from "../../firebase-applet-config.json";
import { findDistrictGeo } from "../data/indiaLocations";
import { setInMemoryAuthToken } from "../services/apiClient";
import {
  auth,
  BOOTSTRAP_ADMIN_EMAIL,
  db,
  FIREBASE_PROJECT_ID,
  googleProvider,
  handleFirestoreError,
  hasFirebaseSessionForUid,
  OperationType,
  sanitizeText,
  testConnection,
  timestampToIso,
  type ConnectionStatusResult,
} from "../services/firebase";
import { ensureInitialCatalogSeeded, logAdminActivityInFirebase } from "../services/firestoreService";
import {
  syncFarmerProfileAndFarmInFirebase,
  type FarmerProfileInput,
} from "../services/personalizedFirestoreService";
import {
  clearActiveSessionStorage,
  logAuthActivityEventInFirebase,
  recordConfirmedLogoutInFirebase,
  startUserSessionInFirebase,
} from "../services/sessionService";
import { isSupabaseConfigured, supabase } from "../services/supabaseClient";
import type {
  AuthUser,
  LandOwnershipType,
  PreferredLanguage,
  RationCardCategory,
  UserRole,
} from "../types/marutham";

export interface RegisterFarmerPayload {
  fullName: string;
  email: string;
  password: string;
  state: string;
  district: string;
  preferredLanguage: PreferredLanguage;
}

export interface RegisterFarmerResult {
  user: AuthUser | null;
  signedIn: boolean;
  needsEmailVerification: boolean;
  message: string;
}

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  supabaseReady: boolean;
  passwordRecoveryActive: boolean;
  connectionStatus: ConnectionStatusResult;
  refreshConnectionStatus: () => Promise<ConnectionStatusResult>;
  login: (email: string, password: string, portal: "farmer" | "admin") => Promise<AuthUser>;
  loginWithGoogle: (portal: "farmer" | "admin") => Promise<AuthUser>;
  registerFarmer: (payload: RegisterFarmerPayload) => Promise<RegisterFarmerResult>;
  updateFarmerProfile: (payload: FarmerProfileInput) => Promise<AuthUser>;
  createAdminAccount: (payload: {
    email: string;
    password: string;
    fullName: string;
    role: "admin" | "super_admin";
  }) => Promise<void>;
  requestPasswordReset: (email: string, portal?: "farmer" | "admin") => Promise<{ message: string }>;
  updatePassword: (newPassword: string) => Promise<{ message: string }>;
  resendVerificationEmail: () => Promise<void>;
  reloadCurrentUser: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface SupabaseProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  district: string | null;
  state: string | null;
  taluk: string | null;
  village: string | null;
  pin_code: string | null;
  preferred_language: string | null;
  primary_crops: string[] | null;
  farm_size_acres: number | string | null;
  soil_type: string | null;
  irrigation_availability: string | null;
  land_ownership_type: string | null;
  ration_card_category: string | null;
  account_status: string | null;
  created_at: string | null;
}

function formatSupabaseAuthError(err: unknown, mode: "signin" | "signup" | "reset" | "update"): string {
  const message = err instanceof Error ? err.message : String(err || "Authentication failed.");
  const lower = message.toLowerCase();

  if (lower.includes("invalid login credentials")) {
    return "Incorrect email address or password.";
  }
  if (lower.includes("email not confirmed")) {
    return "Please confirm your email address using the verification link sent to your inbox before signing in.";
  }
  if (lower.includes("already registered") || lower.includes("already exists") || lower.includes("user_already_exists")) {
    return "An account with this email address already exists. Please sign in instead.";
  }
  if (lower.includes("invalid format") || lower.includes("unable to validate email") || lower.includes("invalid email")) {
    return "Please enter a valid email address.";
  }
  if (lower.includes("password should be at least") || lower.includes("weak password")) {
    return "Password must be at least 6 characters long.";
  }
  if (lower.includes("rate limit") || lower.includes("too many requests") || lower.includes("email rate limit")) {
    return "Too many attempts right now. Please wait a minute and try again.";
  }
  if (mode === "signin" && lower.includes("user not found")) {
    return "Incorrect email address or password.";
  }
  return message;
}

function mapSupabaseRowToAuthUser(
  sbUser: SupabaseUser,
  row: SupabaseProfileRow | null,
  roleRow?: { role?: string; permissions?: string[] } | null
): AuthUser {
  const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
  const email = (row?.email || sbUser.email || "").trim().toLowerCase();
  const fullName = sanitizeText(
    row?.full_name || (typeof meta.full_name === "string" ? meta.full_name : "") || email.split("@")[0] || "Farmer",
    120
  );
  const state = sanitizeText(
    row?.state || (typeof meta.state === "string" ? meta.state : ""),
    100
  );
  const district = sanitizeText(
    row?.district || (typeof meta.district === "string" ? meta.district : ""),
    100
  );
  const preferredLanguage = (
    row?.preferred_language ||
    (typeof meta.preferred_language === "string" ? meta.preferred_language : "English")
  ) as PreferredLanguage;

  const geo = state && district ? findDistrictGeo(state, district) : null;
  const resolvedRole: UserRole =
    roleRow?.role === "super_admin" || roleRow?.role === "admin" ? roleRow.role : "farmer";
  const resolvedPermissions = Array.isArray(roleRow?.permissions) && roleRow.permissions.length > 0
    ? roleRow.permissions.map(String)
    : ["farmer:read", "farmer:write_own"];

  return {
    id: sbUser.id,
    email,
    fullName,
    role: resolvedRole,
    permissions: resolvedPermissions,
    emailVerified: Boolean(sbUser.email_confirmed_at || sbUser.confirmed_at || true),
    state,
    district,
    taluk: row?.taluk || "",
    village: row?.village || "",
    pinCode: row?.pin_code || "",
    preferredLanguage,
    phone: row?.phone || "",
    farmSizeAcres: Number(row?.farm_size_acres) || 0,
    soilType: row?.soil_type || "",
    irrigationAvailability: row?.irrigation_availability || "",
    mainCrops: Array.isArray(row?.primary_crops) ? row.primary_crops.map(String) : [],
    farmingType: "",
    farmerCategory: "",
    incomeBracket: "",
    agroClimaticZone: geo?.agroClimaticZone || "",
    landOwnershipType: (row?.land_ownership_type as LandOwnershipType) || "Owner",
    rationCardCategory: (row?.ration_card_category as RationCardCategory) || "Prefer not to say",
    accountStatus: row?.account_status === "disabled" ? "disabled" : "active",
    profileCompleted: Boolean(state && district),
    authSource: "supabase",
    createdAt: row?.created_at || sbUser.created_at || new Date().toISOString(),
  };
}

async function fetchOrEnsureSupabaseProfile(sbUser: SupabaseUser): Promise<AuthUser> {
  if (!supabase) {
    throw new Error("Supabase Authentication is not configured.");
  }

  const { data: existingProfile, error: selectErr } = await supabase
    .from("profiles")
    .select(
      "id, email, full_name, phone, district, state, taluk, village, pin_code, preferred_language, primary_crops, farm_size_acres, soil_type, irrigation_availability, land_ownership_type, ration_card_category, account_status, created_at"
    )
    .eq("id", sbUser.id)
    .maybeSingle<SupabaseProfileRow>();

  if (selectErr) {
    throw new Error(selectErr.message || "Unable to load farmer profile.");
  }

  let profileRow = existingProfile;
  if (!profileRow) {
    const meta = (sbUser.user_metadata || {}) as Record<string, unknown>;
    const insertPayload = {
      id: sbUser.id,
      email: (sbUser.email || "").trim().toLowerCase(),
      full_name: sanitizeText(typeof meta.full_name === "string" ? meta.full_name : "", 120),
      state: sanitizeText(typeof meta.state === "string" ? meta.state : "", 100),
      district: sanitizeText(typeof meta.district === "string" ? meta.district : "", 100),
      preferred_language: sanitizeText(
        typeof meta.preferred_language === "string" ? meta.preferred_language : "English",
        40
      ) || "English",
    };

    const { data: createdRow, error: upsertErr } = await supabase
      .from("profiles")
      .upsert(insertPayload, { onConflict: "id" })
      .select(
        "id, email, full_name, phone, district, state, taluk, village, pin_code, preferred_language, primary_crops, farm_size_acres, soil_type, irrigation_availability, land_ownership_type, ration_card_category, account_status, created_at"
      )
      .single<SupabaseProfileRow>();

    if (!upsertErr && createdRow) {
      profileRow = createdRow;
    }
  }

  const { data: roleData } = await supabase
    .from("user_roles")
    .select("role, permissions")
    .eq("user_id", sbUser.id)
    .maybeSingle<{ role: string; permissions: string[] }>();

  return mapSupabaseRowToAuthUser(sbUser, profileRow, roleData);
}

function formatFirebaseAuthError(err: unknown, portal?: "farmer" | "admin"): string {
  const code = (err as { code?: string })?.code || "";
  const currentHost = typeof window !== "undefined" ? window.location.hostname : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
      return portal === "admin"
        ? 'No matching password login found for this email. Your administrator account (maruthamuse@gmail.com) uses Google Sign-In — please click "Continue with Google (Admin)" above.'
        : "Invalid email address or password.";
    case "auth/email-already-in-use":
      return "An account with this email address already exists.";
    case "auth/weak-password":
      return "Password must be at least 6 characters (8+ recommended for administrators).";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is not enabled in Firebase Console. Please use Continue with Google instead.";
    case "auth/popup-blocked":
      return "Sign-in popup was blocked by your browser. Please allow popups for this site and try again.";
    case "auth/cancelled-popup-request":
      return "A sign-in window is already open. Please finish or close it and try again.";
    case "auth/popup-closed-by-user":
      return "Google sign-in popup was closed before completing.";
    case "auth/too-many-requests":
      return "Too many attempts right now. Please wait 1–2 minutes before trying again.";
    case "auth/unauthorized-domain":
      return currentHost
        ? `Domain "${currentHost}" is not authorized yet in Firebase Console → Authentication → Settings → Authorized domains.`
        : "This domain needs to be added to Firebase Console → Authentication → Settings → Authorized domains.";
    default:
      return err instanceof Error ? err.message : "Authentication failed.";
  }
}

async function resolveFirebaseAdminUser(fbUser: FirebaseUser): Promise<AuthUser | null> {
  const uid = fbUser.uid;
  const email = (fbUser.email || "").trim().toLowerCase();
  const isBootstrappedAdmin = fbUser.emailVerified && email === BOOTSTRAP_ADMIN_EMAIL;
  const defaultDisplayName = sanitizeText(fbUser.displayName || email.split("@")[0] || "MARUTHAM Admin", 120);

  if (!fbUser.emailVerified || !auth.currentUser || auth.currentUser.uid !== uid) {
    return null;
  }

  try {
    const tokenRes = await fbUser.getIdTokenResult();
    if (tokenRes.claims.email_verified !== true) {
      const freshToken = await fbUser.getIdToken(true);
      setInMemoryAuthToken(freshToken);
      const refreshedRes = await fbUser.getIdTokenResult();
      if (refreshedRes.claims.email_verified !== true) return null;
    }
  } catch {
    return null;
  }

  let role: UserRole = "farmer";
  let permissions = ["farmer:read", "farmer:write_own"];

  if (isBootstrappedAdmin) {
    role = "super_admin";
    permissions = ["datasets:manage", "schemes:manage", "content:manage", "users:manage", "admins:manage"];
    const adminRef = doc(db, "admins", uid);
    try {
      let adminSnap;
      try {
        adminSnap = await getDocFromServer(adminRef);
      } catch {
        adminSnap = await getDoc(adminRef);
      }
      if (!adminSnap.exists()) {
        await setDoc(adminRef, {
          uid,
          email,
          fullName: defaultDisplayName,
          role: "super_admin",
          permissions,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `admins/${uid}`);
    }
  } else {
    try {
      const adminSnap = await getDoc(doc(db, "admins", uid));
      if (adminSnap.exists()) {
        const adminData = adminSnap.data();
        role = (adminData.role as UserRole) || "admin";
        permissions = Array.isArray(adminData.permissions)
          ? adminData.permissions.map(String)
          : ["datasets:manage", "schemes:manage", "content:manage", "users:manage"];
      }
    } catch {
      return null;
    }
  }

  if (role !== "admin" && role !== "super_admin") {
    return null;
  }

  const userRef = doc(db, "users", uid);
  try {
    const userSnap = await getDoc(userRef);
    if (!userSnap.exists()) {
      await setDoc(userRef, {
        uid,
        email,
        fullName: defaultDisplayName,
        phone: "",
        district: "Bengaluru Rural",
        state: "Karnataka",
        preferredLanguage: "English",
        primaryCrops: [],
        farmSizeAcres: 0,
        role,
        permissions,
        profileCompleted: true,
        accountStatus: "active",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // non-fatal
  }

  void ensureInitialCatalogSeeded();

  return {
    id: uid,
    email,
    fullName: defaultDisplayName,
    role,
    permissions,
    emailVerified: fbUser.emailVerified,
    district: "Bengaluru Rural",
    state: "Karnataka",
    preferredLanguage: "English",
    accountStatus: "active",
    profileCompleted: true,
    authSource: "firebase",
    createdAt: new Date().toISOString(),
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [passwordRecoveryActive, setPasswordRecoveryActive] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatusResult>({
    connected: true,
    projectId: FIREBASE_PROJECT_ID,
    databaseId: firebaseConfig.firestoreDatabaseId,
    storageBucket: firebaseConfig.storageBucket,
    message: `Connecting to Firestore (${FIREBASE_PROJECT_ID})...`,
  });

  const refreshConnectionStatus = useCallback(async () => {
    const status = await testConnection();
    setConnectionStatus(status);
    return status;
  }, []);

  useEffect(() => {
    void refreshConnectionStatus();

    let mounted = true;
    let supabaseSettled = !isSupabaseConfigured || !supabase;
    let firebaseSettled = false;

    const finishIfReady = () => {
      if (mounted && supabaseSettled && firebaseSettled) {
        setLoading(false);
      }
    };

    // 1. Primary Farmer Auth Session via Supabase Authentication
    let unsubSupabase: (() => void) | null = null;
    if (isSupabaseConfigured && supabase) {
      void supabase.auth
        .getSession()
        .then(async ({ data }) => {
          if (!mounted) return;
          const session = data.session;
          if (session?.user) {
            setInMemoryAuthToken(session.access_token);
            try {
              const hydrated = await fetchOrEnsureSupabaseProfile(session.user);
              if (!mounted) return;
              if (hydrated.accountStatus === "disabled") {
                await supabase?.auth.signOut();
                setInMemoryAuthToken(null);
                setUser(null);
              } else {
                setUser(hydrated);
              }
            } catch (err) {
              console.error("Supabase profile hydration error:", err);
              setUser(mapSupabaseRowToAuthUser(session.user, null));
            }
          }
        })
        .catch((err) => {
          console.error("Supabase getSession error:", err);
        })
        .finally(() => {
          supabaseSettled = true;
          finishIfReady();
        });

      const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
        if (!mounted) return;
        if (event === "PASSWORD_RECOVERY") {
          setPasswordRecoveryActive(true);
        }

        if (event === "SIGNED_OUT" || !session?.user) {
          if (!hasFirebaseSessionForUid()) {
            setInMemoryAuthToken(null);
            setUser((prev) => (prev?.authSource === "firebase" ? prev : null));
          }
          return;
        }

        setInMemoryAuthToken(session.access_token);
        void fetchOrEnsureSupabaseProfile(session.user)
          .then((hydrated) => {
            if (!mounted) return;
            if (hydrated.accountStatus === "disabled") {
              void supabase?.auth.signOut();
              setInMemoryAuthToken(null);
              setUser(null);
            } else {
              setUser(hydrated);
            }
          })
          .catch((err) => {
            console.error("Supabase auth change profile error:", err);
          });
      });

      unsubSupabase = () => authListener.subscription.unsubscribe();
    }

    // 2. Administrator Console Auth via Firebase Auth (only hydrates admins/super_admins)
    const unsubFirebase = onAuthStateChanged(auth, async (fbUser) => {
      try {
        if (fbUser) {
          const resolvedAdmin = await resolveFirebaseAdminUser(fbUser);
          if (resolvedAdmin && mounted) {
            const token = await fbUser.getIdToken();
            setInMemoryAuthToken(token);
            setUser(resolvedAdmin);
            void startUserSessionInFirebase({
              user: resolvedAdmin,
              portal: "admin",
              authProvider: "email",
            });
          }
        } else if (mounted) {
          setUser((prev) => (prev?.authSource === "supabase" ? prev : null));
        }
      } catch (err) {
        console.error("Admin auth sync error:", err);
      } finally {
        firebaseSettled = true;
        finishIfReady();
      }
    });

    return () => {
      mounted = false;
      unsubFirebase();
      if (unsubSupabase) unsubSupabase();
    };
  }, [refreshConnectionStatus]);

  const login = useCallback(
    async (email: string, password: string, portal: "farmer" | "admin"): Promise<AuthUser> => {
      const normalizedEmail = email.trim();
      if (!normalizedEmail || !password) {
        throw new Error("Please enter both your email address and password.");
      }

      if (portal === "farmer") {
        if (!isSupabaseConfigured || !supabase) {
          throw new Error(
            "Supabase Authentication is not configured yet. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to sign in."
          );
        }

        const { data, error } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        });

        if (error) {
          throw new Error(formatSupabaseAuthError(error, "signin"));
        }
        if (!data.user || !data.session) {
          throw new Error("Could not establish a session. Please try signing in again.");
        }

        setInMemoryAuthToken(data.session.access_token);
        const hydrated = await fetchOrEnsureSupabaseProfile(data.user);

        if (hydrated.accountStatus === "disabled") {
          await supabase.auth.signOut();
          setInMemoryAuthToken(null);
          setUser(null);
          throw new Error("This account has been disabled by an administrator.");
        }

        setPasswordRecoveryActive(false);
        setUser(hydrated);
        return hydrated;
      }

      // Admin portal login (Firebase Auth)
      let cred;
      try {
        cred = await signInWithEmailAndPassword(auth, normalizedEmail, password);
      } catch (err) {
        throw new Error(formatFirebaseAuthError(err, "admin"));
      }

      if (!cred.user.emailVerified) {
        await signOut(auth);
        setInMemoryAuthToken(null);
        setUser(null);
        throw new Error(
          "Please verify your email address before signing into the Administrator Console, or use Continue with Google."
        );
      }

      const token = await cred.user.getIdToken();
      setInMemoryAuthToken(token);
      const resolvedAdmin = await resolveFirebaseAdminUser(cred.user);

      if (!resolvedAdmin) {
        await signOut(auth);
        clearActiveSessionStorage();
        setInMemoryAuthToken(null);
        setUser(null);
        throw new Error(
          "Access denied. Ordinary farmer accounts cannot access the administrator console."
        );
      }

      await startUserSessionInFirebase({
        user: resolvedAdmin,
        portal: "admin",
        authProvider: "email",
      });
      void logAdminActivityInFirebase(
        resolvedAdmin.email,
        "admin.login",
        "session",
        resolvedAdmin.id,
        "Administrator signed in via Firebase Auth"
      );

      setUser(resolvedAdmin);
      return resolvedAdmin;
    },
    []
  );

  const loginWithGoogle = useCallback(async (portal: "farmer" | "admin"): Promise<AuthUser> => {
    if (portal === "farmer") {
      throw new Error("Please use standard email and password sign-in for farmer accounts.");
    }

    let cred;
    try {
      cred = await signInWithPopup(auth, googleProvider);
    } catch (err) {
      throw new Error(formatFirebaseAuthError(err, "admin"));
    }

    const token = await cred.user.getIdToken();
    setInMemoryAuthToken(token);
    const resolvedAdmin = await resolveFirebaseAdminUser(cred.user);

    if (!resolvedAdmin) {
      await signOut(auth);
      clearActiveSessionStorage();
      setInMemoryAuthToken(null);
      setUser(null);
      throw new Error(
        "Access denied. Ordinary farmer accounts cannot access the administrator console."
      );
    }

    await startUserSessionInFirebase({
      user: resolvedAdmin,
      portal: "admin",
      authProvider: "google",
    });
    void logAdminActivityInFirebase(
      resolvedAdmin.email,
      "admin.login",
      "session",
      resolvedAdmin.id,
      "Administrator signed in with Google"
    );

    setUser(resolvedAdmin);
    return resolvedAdmin;
  }, []);

  const registerFarmer = useCallback(
    async (payload: RegisterFarmerPayload): Promise<RegisterFarmerResult> => {
      if (!isSupabaseConfigured || !supabase) {
        throw new Error(
          "Supabase Authentication is not configured yet. Please add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to register."
        );
      }

      const fullName = sanitizeText(payload.fullName, 120);
      const email = payload.email.trim();
      const state = sanitizeText(payload.state, 100);
      const district = sanitizeText(payload.district, 100);
      const preferredLanguage = payload.preferredLanguage || "English";

      if (!fullName || !email || !payload.password || !state || !district) {
        throw new Error("Please fill in all required registration fields.");
      }

      const redirectOrigin = typeof window !== "undefined" ? window.location.origin : "";
      const { data, error } = await supabase.auth.signUp({
        email,
        password: payload.password,
        options: {
          ...(redirectOrigin ? { emailRedirectTo: `${redirectOrigin}/sign-in` } : {}),
          data: {
            full_name: fullName,
            state,
            district,
            preferred_language: preferredLanguage,
          },
        },
      });

      if (error) {
        throw new Error(formatSupabaseAuthError(error, "signup"));
      }

      // Supabase returns an empty identities array when email confirmations are active and email is already registered
      if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
        throw new Error("An account with this email address already exists. Please sign in instead.");
      }

      if (!data.user) {
        throw new Error("Could not create farmer account. Please try again.");
      }

      // If Supabase returned an active session immediately (email verification disabled),
      // write the profile linked to auth.users.id via RLS and sign the farmer in automatically.
      if (data.session) {
        setInMemoryAuthToken(data.session.access_token);
        const { data: savedRow, error: profileError } = await supabase
          .from("profiles")
          .upsert(
            {
              id: data.user.id,
              email: (data.user.email || email).trim().toLowerCase(),
              full_name: fullName,
              state,
              district,
              preferred_language: preferredLanguage,
            },
            { onConflict: "id" }
          )
          .select(
            "id, email, full_name, phone, district, state, taluk, village, pin_code, preferred_language, primary_crops, farm_size_acres, soil_type, irrigation_availability, land_ownership_type, ration_card_category, account_status, created_at"
          )
          .maybeSingle<SupabaseProfileRow>();

        if (profileError) {
          throw new Error(profileError.message || "Account created, but saving your farmer profile failed.");
        }

        const hydrated = mapSupabaseRowToAuthUser(data.user, savedRow);
        setUser(hydrated);
        return {
          user: hydrated,
          signedIn: true,
          needsEmailVerification: false,
          message: "Registration successful! Welcome to MARUTHAM.",
        };
      }

      // Email confirmation required by Supabase Auth settings: handle_new_user() trigger saves public.profiles row
      return {
        user: null,
        signedIn: false,
        needsEmailVerification: true,
        message:
          "Registration successful! Please check your email inbox to confirm your email address, then sign in.",
      };
    },
    []
  );

  const updateFarmerProfile = useCallback(
    async (payload: FarmerProfileInput): Promise<AuthUser> => {
      if (!user) {
        throw new Error("Please sign in first.");
      }

      if (user.authSource === "supabase" || (!hasFirebaseSessionForUid(user.id) && isSupabaseConfigured && supabase)) {
        if (!supabase) {
          throw new Error("Supabase is not configured.");
        }
        const {
          data: { user: sbUser },
        } = await supabase.auth.getUser();
        if (!sbUser) {
          throw new Error("Your session has expired. Please sign in again.");
        }

        const state = sanitizeText(payload.state, 100);
        const district = sanitizeText(payload.district, 100);
        const fullName = sanitizeText(payload.fullName, 120);
        const geo = state && district ? findDistrictGeo(state, district) : null;

        const { data: updatedRow, error: updateErr } = await supabase
          .from("profiles")
          .update({
            full_name: fullName,
            phone: sanitizeText(payload.phone || "", 32),
            state,
            district,
            taluk: sanitizeText(payload.taluk || "", 120),
            village: sanitizeText(payload.village || "", 120),
            pin_code: sanitizeText(payload.pinCode || "", 16),
            preferred_language: payload.preferredLanguage || "English",
            farm_size_acres: Math.max(0, Math.min(100000, Number(payload.totalFarmlandArea) || 0)),
            soil_type: sanitizeText(payload.soilType || "", 100),
            irrigation_availability: sanitizeText(payload.irrigationAvailability || "", 120),
            land_ownership_type: payload.landOwnershipType || "Owner",
            ration_card_category: payload.rationCardCategory || "Prefer not to say",
            primary_crops: (payload.mainCrops || [])
              .slice(0, 20)
              .map((c) => sanitizeText(c, 120))
              .filter(Boolean),
          })
          .eq("id", sbUser.id)
          .select(
            "id, email, full_name, phone, district, state, taluk, village, pin_code, preferred_language, primary_crops, farm_size_acres, soil_type, irrigation_availability, land_ownership_type, ration_card_category, account_status, created_at"
          )
          .single<SupabaseProfileRow>();

        if (updateErr) {
          throw new Error(updateErr.message || "Failed to update farmer profile.");
        }

        await supabase.auth
          .updateUser({
            data: {
              full_name: fullName,
              state,
              district,
              preferred_language: payload.preferredLanguage || "English",
            },
          })
          .catch(() => {});

        const nextUser: AuthUser = {
          ...mapSupabaseRowToAuthUser(sbUser, updatedRow),
          farmingType: payload.farmingType || user.farmingType || "",
          farmerCategory: payload.farmerCategory || user.farmerCategory || "",
          incomeBracket: payload.incomeBracket || user.incomeBracket || "",
          agroClimaticZone: geo?.agroClimaticZone || user.agroClimaticZone || "",
        };
        setUser(nextUser);
        return nextUser;
      }

      // Firebase profile update fallback for Firebase-authenticated users
      const fbUser = auth.currentUser;
      if (!fbUser || !fbUser.emailVerified) {
        throw new Error("Please sign in with an active verified account.");
      }

      const synced = await syncFarmerProfileAndFarmInFirebase(
        fbUser.uid,
        fbUser.email || user.email,
        payload
      );

      const updatedUser: AuthUser = {
        ...user,
        fullName: synced.fullName,
        phone: synced.phone,
        state: synced.state,
        district: synced.district,
        taluk: synced.taluk,
        village: synced.village,
        pinCode: synced.pinCode,
        preferredLanguage: synced.preferredLanguage,
        farmSizeAcres: synced.totalFarmlandArea,
        soilType: synced.soilType,
        irrigationAvailability: synced.irrigationAvailability,
        mainCrops: synced.mainCrops,
        farmingType: synced.farmingType,
        farmerCategory: synced.farmerCategory,
        incomeBracket: synced.incomeBracket,
        agroClimaticZone: synced.agroClimaticZone,
        landOwnershipType: synced.landOwnershipType,
        rationCardCategory: synced.rationCardCategory,
        profileCompleted: true,
      };
      void logAuthActivityEventInFirebase({
        userId: updatedUser.id,
        userEmail: updatedUser.email,
        userName: updatedUser.fullName,
        userRole: updatedUser.role,
        state: updatedUser.state,
        district: updatedUser.district,
        eventType: "profile_updated",
        eventSource: "firebase_auth",
        success: true,
        safeMetadata: `Updated farm profile (${updatedUser.district}, ${updatedUser.state})`,
      });
      setUser(updatedUser);
      return updatedUser;
    },
    [user]
  );

  const createAdminAccount = useCallback(
    async (payload: {
      email: string;
      password: string;
      fullName: string;
      role: "admin" | "super_admin";
    }): Promise<void> => {
      const currentAdmin = user;
      if (!currentAdmin || currentAdmin.role !== "super_admin") {
        throw new Error("Only Super Administrators can create new administrator accounts.");
      }

      const secondaryApp = initializeApp(firebaseConfig, `admin-creator-${Date.now()}`);
      const secondaryAuth = getAuth(secondaryApp);
      try {
        const cred = await createUserWithEmailAndPassword(
          secondaryAuth,
          payload.email.trim(),
          payload.password
        );
        if (payload.fullName.trim()) {
          await updateProfile(cred.user, { displayName: payload.fullName.trim() });
        }
        try {
          await sendEmailVerification(cred.user);
        } catch {
          // ignore email dispatch warning
        }

        const newUid = cred.user.uid;
        const email = payload.email.trim().toLowerCase();
        const fullName = sanitizeText(payload.fullName, 120) || "MARUTHAM Administrator";
        const permissions =
          payload.role === "super_admin"
            ? ["datasets:manage", "schemes:manage", "content:manage", "users:manage", "admins:manage"]
            : ["datasets:manage", "schemes:manage", "content:manage", "users:manage"];

        await setDoc(doc(db, "admins", newUid), {
          uid: newUid,
          email,
          fullName,
          role: payload.role,
          permissions,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await setDoc(doc(db, "users", newUid), {
          uid: newUid,
          email,
          fullName,
          phone: "",
          district: "Bengaluru Rural",
          state: "Karnataka",
          primaryCrops: [],
          farmSizeAcres: 0,
          role: payload.role,
          permissions,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        await logAdminActivityInFirebase(
          currentAdmin.email,
          "admin.created",
          "user",
          newUid,
          `Created ${payload.role} account for ${email}`
        );
      } catch (err) {
        throw new Error(formatFirebaseAuthError(err));
      } finally {
        await signOut(secondaryAuth).catch(() => {});
        await deleteApp(secondaryApp).catch(() => {});
      }
    },
    [user]
  );

  const requestPasswordReset = useCallback(
    async (email: string, portal: "farmer" | "admin" = "farmer") => {
      const normalized = email.trim();
      if (!normalized) {
        throw new Error("Please enter your registered email address.");
      }

      if (portal === "admin") {
        try {
          await sendPasswordResetEmail(auth, normalized);
          return {
            message: "Password reset email sent via Firebase Authentication. Please check your inbox.",
          };
        } catch (err) {
          throw new Error(formatFirebaseAuthError(err, "admin"));
        }
      }

      if (!isSupabaseConfigured || !supabase) {
        throw new Error(
          "Supabase Authentication is not configured yet. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to reset your password."
        );
      }

      const redirectOrigin = typeof window !== "undefined" ? window.location.origin : "";
      const { error } = await supabase.auth.resetPasswordForEmail(normalized, {
        ...(redirectOrigin ? { redirectTo: `${redirectOrigin}/reset-password` } : {}),
      });
      if (error) {
        throw new Error(formatSupabaseAuthError(error, "reset"));
      }
      return {
        message: "If an account exists for that email, a password reset link has been sent to your inbox.",
      };
    },
    []
  );

  const updatePassword = useCallback(async (newPassword: string) => {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error("Supabase Authentication is not configured.");
    }
    if (!newPassword || newPassword.length < 6) {
      throw new Error("New password must be at least 6 characters long.");
    }
    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) {
      throw new Error(formatSupabaseAuthError(error, "update"));
    }
    setPasswordRecoveryActive(false);
    return {
      message: "Your password has been updated successfully.",
    };
  }, []);

  const resendVerificationEmail = useCallback(async () => {
    const fbUser = auth.currentUser;
    if (fbUser && !fbUser.emailVerified) {
      await sendEmailVerification(fbUser);
      return;
    }
    throw new Error("Please sign in first.");
  }, []);

  const reloadCurrentUser = useCallback(async (): Promise<AuthUser | null> => {
    if (supabase && isSupabaseConfigured) {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) {
        const hydrated = await fetchOrEnsureSupabaseProfile(data.session.user);
        setUser(hydrated);
        return hydrated;
      }
    }
    const fbUser = auth.currentUser;
    if (fbUser) {
      await fbUser.reload();
      const admin = await resolveFirebaseAdminUser(fbUser);
      setUser(admin);
      return admin;
    }
    return null;
  }, []);

  const logout = useCallback(async () => {
    if (user?.authSource === "firebase" && auth.currentUser) {
      await recordConfirmedLogoutInFirebase(user, "User signed out").catch(() => {});
      await signOut(auth).catch(() => {});
    } else if (auth.currentUser) {
      await signOut(auth).catch(() => {});
    }

    if (supabase && isSupabaseConfigured) {
      await supabase.auth.signOut().catch(() => {});
    }

    clearActiveSessionStorage();
    setPasswordRecoveryActive(false);
    setInMemoryAuthToken(null);
    setUser(null);
  }, [user]);

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        supabaseReady: isSupabaseConfigured,
        passwordRecoveryActive,
        connectionStatus,
        refreshConnectionStatus,
        login,
        loginWithGoogle,
        registerFarmer,
        updateFarmerProfile,
        createAdminAccount,
        requestPasswordReset,
        updatePassword,
        resendVerificationEmail,
        reloadCurrentUser,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
