import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { INITIAL_NOTIFICATIONS } from "../data/curatedAgriCatalog";
import type {
  AuthUser,
  NotificationCategory,
  NotificationItem,
  NotificationPreference,
  NotificationPriority,
  PushSubscriptionRecord,
  UserNotificationState,
} from "../types/marutham";
import {
  auth,
  db,
  OperationType,
  sanitizeText,
  timestampToIso,
} from "./firebase";
import {
  getNotificationCategoryMeta,
  isSafetyCriticalCategory,
  normalizeNotificationCategory,
} from "./notificationCatalog";
import { isSupabaseConfigured, supabase } from "./supabaseClient";
import { getInMemoryAuthToken, subscribeAuthTokenChange } from "./apiClient";
import {
  deleteCommunityNotification,
  fetchMyCommunityNotifications,
  markAllCommunityNotificationsRead,
  markCommunityNotificationRead,
  maybeShowBrowserCommunityNotification,
  subscribeCommunityEvents,
} from "./communityService";
import type { CommunityNotificationItem } from "../types/community";

const LOCAL_STATE_STORAGE_PREFIX = "marutham_notif_state_v1_";

// Shared Supabase Realtime singleton to eliminate duplicate listeners and prevent "cannot add postgres_changes after subscribe"
let sharedSupabaseRows: NotificationItem[] = [];
let sharedSupabaseFetched = false;
let sharedSupabaseFetching = false;
const sharedNotificationListeners = new Set<() => void>();
let sharedRealtimeChannel: ReturnType<NonNullable<typeof supabase>["channel"]> | null = null;
let sharedRealtimeChannelTopic = "";

// Shared Community real-time notification store (WS + REST, strictly deduplicated by ID)
let sharedCommunityRows: CommunityNotificationItem[] = [];
let sharedCommunityBrowserPushEnabled = false;
let sharedCommunityFetchedToken: string | null = null;
let sharedCommunityFetching = false;
let sharedCommunityHooksInitialized = false;
let sharedCommunityActiveUid: string | null = null;
const sharedCommunityListeners = new Set<() => void>();

function notifyCommunityListeners(): void {
  for (const listener of sharedCommunityListeners) {
    try {
      listener();
    } catch {
      // ignore listener errors
    }
  }
}

async function refreshSharedCommunityNotifications(force = false): Promise<void> {
  const token = getInMemoryAuthToken();
  if (!token) {
    sharedCommunityRows = [];
    sharedCommunityFetchedToken = null;
    notifyCommunityListeners();
    return;
  }
  if (!force && (sharedCommunityFetching || sharedCommunityFetchedToken === token)) return;
  sharedCommunityFetching = true;
  try {
    const res = await fetchMyCommunityNotifications();
    sharedCommunityRows = Array.isArray(res.notifications) ? res.notifications : [];
    sharedCommunityBrowserPushEnabled = Boolean(res.preferences?.browserPushEnabled);
    sharedCommunityFetchedToken = token;
    notifyCommunityListeners();
  } catch {
    // non-fatal if offline or unauthenticated
  } finally {
    sharedCommunityFetching = false;
  }
}

function initSharedCommunityNotifications(uid?: string | null): void {
  sharedCommunityActiveUid = uid || null;
  if (!sharedCommunityHooksInitialized && typeof window !== "undefined") {
    sharedCommunityHooksInitialized = true;
    subscribeAuthTokenChange((token) => {
      if (!token) {
        sharedCommunityRows = [];
        sharedCommunityFetchedToken = null;
        notifyCommunityListeners();
      } else {
        void refreshSharedCommunityNotifications(true);
      }
    });
    subscribeCommunityEvents((ev) => {
      if (ev.type === "notification:created") {
        const incoming = ev.notification;
        if (
          sharedCommunityActiveUid &&
          incoming.recipientUid &&
          incoming.recipientUid !== sharedCommunityActiveUid
        ) {
          return;
        }
        const alreadyExists = sharedCommunityRows.some((item) => item.id === incoming.id);
        sharedCommunityRows = [
          incoming,
          ...sharedCommunityRows.filter((item) => item.id !== incoming.id),
        ].slice(0, 120);
        if (!alreadyExists && sharedCommunityBrowserPushEnabled) {
          maybeShowBrowserCommunityNotification(incoming);
        }
        notifyCommunityListeners();
      }
    });
  }
  void refreshSharedCommunityNotifications(false);
}

function mapCommunityNotificationToItem(item: CommunityNotificationItem): NotificationItem {
  const isAdminNotice = item.eventType === "admin_community_notice";
  return {
    id: item.id,
    targetUid: item.recipientUid,
    targetState: "All",
    targetDistrict: "All",
    targetCrop: "All",
    targetFarmerCategory: "All",
    title: item.title,
    message: item.message,
    category: isAdminNotice ? "important_admin_messages" : "community_updates",
    priority: isAdminNotice ? "high" : "normal",
    actionPath: item.actionPath || "/community",
    relatedContentType: "community",
    relatedContentId:
      item.relatedPostId || item.relatedGroupId || item.relatedConversationId || "",
    createdByEmail: item.actorName || "",
    readByUids: item.isRead ? [item.recipientUid] : [],
    createdAt: item.createdAt,
    isRead: item.isRead,
    readAt: item.readAt,
  };
}

function initSharedSupabaseRealtime(): void {
  if (!isSupabaseConfigured || !supabase) return;

  if (!sharedSupabaseFetched && !sharedSupabaseFetching) {
    sharedSupabaseFetching = true;
    void supabase
      .from("notifications")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(100)
      .then(
        ({ data }) => {
          sharedSupabaseFetched = true;
          sharedSupabaseFetching = false;
          if (Array.isArray(data) && data.length > 0) {
            sharedSupabaseRows = data.map((row) =>
              mapSupabaseNotificationRow(row as Record<string, unknown>)
            );
            for (const notify of sharedNotificationListeners) {
              try {
                notify();
              } catch {}
            }
          }
        },
        () => {
          sharedSupabaseFetched = true;
          sharedSupabaseFetching = false;
        }
      );
  }

  if (sharedRealtimeChannel) return;

  try {
    const topic = "marutham_shared_notifications_v3";
    sharedRealtimeChannelTopic = topic;

    // Check if an existing channel with this topic is already active
    const active = supabase.getChannels().find((c) => c.topic === `realtime:${topic}`);
    if (active) {
      sharedRealtimeChannel = active;
      return;
    }

    const ch = supabase.channel(topic);
    ch.on(
      "postgres_changes",
      { event: "*", schema: "public", table: "notifications" },
      (payload) => {
        if (payload.eventType === "DELETE" && payload.old?.id) {
          sharedSupabaseRows = sharedSupabaseRows.filter((r) => r.id !== String(payload.old.id));
        } else if (payload.new) {
          const mapped = mapSupabaseNotificationRow(payload.new as Record<string, unknown>);
          sharedSupabaseRows = [mapped, ...sharedSupabaseRows.filter((r) => r.id !== mapped.id)];
        }
        for (const notify of sharedNotificationListeners) {
          try {
            notify();
          } catch {}
        }
      }
    );
    ch.subscribe();
    sharedRealtimeChannel = ch;
  } catch (err) {
    // Non-fatal fallback: Firestore onSnapshot remains authoritative
    console.warn("Shared Supabase notifications realtime init fallback:", err);
  }
}

type LocalUserNotifMap = Record<
  string,
  { isRead: boolean; readAt: string | null; isDeleted: boolean; deletedAt: string | null }
>;

function makeNotifId(prefix = "notif"): string {
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 24) || "notif";
  const rand = Math.random().toString(36).slice(2, 8);
  return `${safePrefix}_${Date.now().toString(36)}_${rand}`.slice(0, 120);
}

function makeUserStateDocId(uid: string, notificationId: string): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const cleanNotif = notificationId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 75);
  return `${cleanUid}_${cleanNotif}`.slice(0, 128);
}

function makePushSubDocId(uid: string): string {
  const cleanUid = uid.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 96);
  return `webpush_${cleanUid}`.slice(0, 128);
}

function readLocalState(uid: string | null | undefined): LocalUserNotifMap {
  if (!uid) return {};
  try {
    const raw = localStorage.getItem(`${LOCAL_STATE_STORAGE_PREFIX}${uid}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as LocalUserNotifMap) : {};
  } catch {
    return {};
  }
}

function writeLocalState(uid: string | null | undefined, map: LocalUserNotifMap): void {
  if (!uid) return;
  try {
    localStorage.setItem(`${LOCAL_STATE_STORAGE_PREFIX}${uid}`, JSON.stringify(map));
  } catch {
    // ignore storage quota
  }
}

function emitLocalStateChanged(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("marutham:notif-state-updated"));
  }
}

function defaultNotificationPreference(uid: string): NotificationPreference {
  return {
    ownerUid: uid,
    nonEssentialEnabled: true,
    marketplaceUpdatesEnabled: true,
    disabledCategories: [],
    updatedAt: new Date().toISOString(),
  };
}

function mapNotificationDoc(raw: Record<string, unknown>, id: string): NotificationItem {
  const category = (raw.category as NotificationCategory) || "general_announcement";
  const priorityRaw = String(raw.priority || "");
  const priority: NotificationPriority =
    priorityRaw === "critical" || priorityRaw === "high" || priorityRaw === "normal"
      ? priorityRaw
      : isSafetyCriticalCategory(category)
      ? "high"
      : "normal";

  return {
    id: String(raw.id || id),
    targetUid: String(raw.targetUid || "all"),
    targetState: String(raw.targetState || "All"),
    targetDistrict: String(raw.targetDistrict || "All"),
    targetCrop: raw.targetCrop ? String(raw.targetCrop) : "All",
    targetFarmerCategory: raw.targetFarmerCategory ? String(raw.targetFarmerCategory) : "All",
    title: String(raw.title || ""),
    message: String(raw.message || ""),
    category,
    priority,
    actionPath: String(
      raw.actionPath || getNotificationCategoryMeta(category).defaultActionPath || "/"
    ),
    relatedContentType: raw.relatedContentType ? String(raw.relatedContentType) : "",
    relatedContentId: raw.relatedContentId ? String(raw.relatedContentId) : "",
    createdByEmail: raw.createdByEmail ? String(raw.createdByEmail) : "",
    readByUids: Array.isArray(raw.readByUids) ? raw.readByUids.map(String) : [],
    createdAt: timestampToIso(raw.createdAt),
  };
}

function mapSupabaseNotificationRow(row: Record<string, unknown>): NotificationItem {
  return mapNotificationDoc(
    {
      id: row.id,
      targetUid: row.target_uid || "all",
      targetState: row.target_state || "All",
      targetDistrict: row.target_district || "All",
      targetCrop: row.target_crop || "All",
      targetFarmerCategory: row.target_farmer_category || "All",
      title: row.title,
      message: row.message,
      category: row.category,
      priority: row.priority,
      actionPath: row.action_path || row.related_url || "/",
      relatedContentType: row.related_content_type || "",
      relatedContentId: row.related_content_id || "",
      createdByEmail: row.created_by_email || "",
      readByUids: [],
      createdAt: row.created_at,
    },
    String(row.id || "")
  );
}

export interface NotificationAudienceContext {
  uid?: string | null;
  state?: string;
  district?: string;
  mainCrops?: string[];
  farmerCategory?: string;
}

export function doesNotificationMatchFarmer(
  item: NotificationItem,
  farmer: NotificationAudienceContext,
  prefs?: NotificationPreference | null
): boolean {
  const uid = farmer.uid || null;
  if (item.targetUid && item.targetUid !== "all" && item.targetUid !== uid) {
    return false;
  }

  const targetState = (item.targetState || "All").trim();
  const farmerState = (farmer.state || "").trim();
  if (
    targetState &&
    targetState.toLowerCase() !== "all" &&
    farmerState &&
    targetState.toLowerCase() !== farmerState.toLowerCase()
  ) {
    return false;
  }

  const targetDistrict = (item.targetDistrict || "All").trim();
  const farmerDistrict = (farmer.district || "").trim();
  if (
    targetDistrict &&
    targetDistrict.toLowerCase() !== "all" &&
    farmerDistrict &&
    targetDistrict.toLowerCase() !== farmerDistrict.toLowerCase()
  ) {
    return false;
  }

  const targetCrop = (item.targetCrop || "All").trim();
  if (
    targetCrop &&
    targetCrop.toLowerCase() !== "all" &&
    farmer.mainCrops &&
    farmer.mainCrops.length > 0
  ) {
    const cropMatched = farmer.mainCrops.some(
      (c) =>
        c.toLowerCase().includes(targetCrop.toLowerCase()) ||
        targetCrop.toLowerCase().includes(c.toLowerCase())
    );
    if (!cropMatched) return false;
  }

  const targetFarmerCategory = (item.targetFarmerCategory || "All").trim();
  const farmerCategory = (farmer.farmerCategory || "").trim();
  if (
    targetFarmerCategory &&
    targetFarmerCategory.toLowerCase() !== "all" &&
    farmerCategory &&
    targetFarmerCategory.toLowerCase() !== farmerCategory.toLowerCase()
  ) {
    return false;
  }

  // Respect farmer notification preferences while NEVER blocking safety-critical advisories
  if (prefs) {
    const canonical = normalizeNotificationCategory(item.category);
    if (!isSafetyCriticalCategory(canonical)) {
      if (canonical === "marketplace_updates" && !prefs.marketplaceUpdatesEnabled) {
        return false;
      }
      if (!prefs.nonEssentialEnabled) {
        return false;
      }
      const disabledSet = new Set(
        (prefs.disabledCategories || []).map((c) => normalizeNotificationCategory(c))
      );
      if (disabledSet.has(canonical)) {
        return false;
      }
    }
  }

  return true;
}

export function subscribeFarmerNotifications(
  audience: NotificationAudienceContext,
  onData: (items: NotificationItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const uid = audience.uid || null;
  let isDisposed = false;
  let broadcastRows: NotificationItem[] = [];
  let personalRows: NotificationItem[] = [];
  const stateMap = new Map<string, UserNotificationState>();
  let prefs: NotificationPreference | null = null;
  let firestoreLoaded = false;

  const emit = () => {
    if (isDisposed) return;
    const localMap = readLocalState(uid);
    const byId = new Map<string, NotificationItem>();

    // Supabase rows first, Firestore overrides/enriches, Community alerts merged by id
    for (const row of sharedSupabaseRows) {
      byId.set(row.id, row);
    }
    for (const row of [...broadcastRows, ...personalRows]) {
      byId.set(row.id, row);
    }
    if (uid) {
      for (const cItem of sharedCommunityRows) {
        if (cItem.recipientUid === uid) {
          byId.set(cItem.id, mapCommunityNotificationToItem(cItem));
        }
      }
    }

    let rawList = Array.from(byId.values());

    // Curated fallback only before any live notifications exist
    if (rawList.length === 0 && firestoreLoaded) {
      const now = new Date().toISOString();
      rawList = INITIAL_NOTIFICATIONS.map((n) => ({
        ...n,
        createdAt: now,
      }));
    }

    const filtered: NotificationItem[] = [];
    for (const item of rawList) {
      if (!doesNotificationMatchFarmer(item, audience, prefs)) continue;

      const remoteState = stateMap.get(item.id);
      const localState = localMap[item.id];
      const isDeleted = Boolean(remoteState?.isDeleted || localState?.isDeleted);
      if (isDeleted) continue;

      const isRead = Boolean(
        remoteState?.isRead ||
          localState?.isRead ||
          (uid ? item.readByUids.includes(uid) : false)
      );
      const readAt = remoteState?.readAt || localState?.readAt || null;

      filtered.push({
        ...item,
        isRead,
        readAt,
        isDeleted: false,
      });
    }

    filtered.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
    onData(filtered);
  };

  const handleErr = (err: unknown, path: string) => {
    const message = err instanceof Error ? err.message : String(err);
    if (!message.includes("permission-denied")) {
      onError?.(err instanceof Error ? err : new Error(`${OperationType.LIST} ${path}: ${message}`));
    }
  };

  const unsubAll = onSnapshot(
    query(collection(db, "notifications"), where("targetUid", "==", "all")),
    (snap) => {
      firestoreLoaded = true;
      broadcastRows = snap.docs.map((d) => mapNotificationDoc(d.data(), d.id));
      emit();
    },
    (err) => {
      firestoreLoaded = true;
      handleErr(err, "notifications");
    }
  );

  let unsubPersonal: Unsubscribe | null = null;
  let unsubUserState: Unsubscribe | null = null;
  let unsubPrefs: Unsubscribe | null = null;

  const activeUid = uid && auth.currentUser?.uid === uid ? uid : null;

  if (activeUid) {
    unsubPersonal = onSnapshot(
      query(collection(db, "notifications"), where("targetUid", "==", activeUid)),
      (snap) => {
        personalRows = snap.docs.map((d) => mapNotificationDoc(d.data(), d.id));
        emit();
      },
      (err) => handleErr(err, "notifications/personal")
    );

    unsubUserState = onSnapshot(
      query(collection(db, "user_notifications"), where("ownerUid", "==", activeUid)),
      (snap) => {
        stateMap.clear();
        snap.docs.forEach((d) => {
          const raw = d.data();
          const notificationId = String(raw.notificationId || "");
          if (!notificationId) return;
          stateMap.set(notificationId, {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || activeUid),
            notificationId,
            isRead: Boolean(raw.isRead),
            readAt: raw.readAt ? String(raw.readAt) : null,
            isDeleted: Boolean(raw.isDeleted),
            deletedAt: raw.deletedAt ? String(raw.deletedAt) : null,
            updatedAt: timestampToIso(raw.updatedAt),
          });
        });
        emit();
      },
      (err) => handleErr(err, "user_notifications")
    );

    unsubPrefs = onSnapshot(
      doc(db, "notification_preferences", activeUid),
      (snap) => {
        if (snap.exists()) {
          const raw = snap.data();
          prefs = {
            ownerUid: String(raw.ownerUid || activeUid),
            nonEssentialEnabled: raw.nonEssentialEnabled !== false,
            marketplaceUpdatesEnabled: raw.marketplaceUpdatesEnabled !== false,
            disabledCategories: Array.isArray(raw.disabledCategories)
              ? (raw.disabledCategories.map(String) as NotificationCategory[])
              : [],
            updatedAt: timestampToIso(raw.updatedAt),
          };
        } else {
          prefs = defaultNotificationPreference(activeUid);
        }
        emit();
      },
      (err) => handleErr(err, "notification_preferences")
    );
  }

  // Connect to shared Supabase notifications
  const onSharedSupabaseUpdate = () => {
    if (isDisposed) return;
    emit();
  };
  sharedNotificationListeners.add(onSharedSupabaseUpdate);
  initSharedSupabaseRealtime();

  // Connect to shared Community real-time notifications
  const onSharedCommunityUpdate = () => {
    if (isDisposed) return;
    emit();
  };
  sharedCommunityListeners.add(onSharedCommunityUpdate);
  if (uid) {
    initSharedCommunityNotifications(uid);
  }

  const onLocalEvent = () => emit();
  if (typeof window !== "undefined") {
    window.addEventListener("marutham:notif-state-updated", onLocalEvent);
  }

  return () => {
    isDisposed = true;
    unsubAll();
    if (unsubPersonal) unsubPersonal();
    if (unsubUserState) unsubUserState();
    if (unsubPrefs) unsubPrefs();
    sharedNotificationListeners.delete(onSharedSupabaseUpdate);
    sharedCommunityListeners.delete(onSharedCommunityUpdate);
    if (typeof window !== "undefined") {
      window.removeEventListener("marutham:notif-state-updated", onLocalEvent);
    }
  };
}

export function subscribeAllNotificationsForAdmin(
  onData: (items: NotificationItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "notifications"),
    (snap) => {
      const items = snap.docs.map((d) => mapNotificationDoc(d.data(), d.id));
      items.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(items);
    },
    (err) => {
      onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  );
}

export interface PublishNotificationPayload {
  targetUid?: string;
  targetState?: string;
  targetDistrict?: string;
  targetCrop?: string;
  targetFarmerCategory?: string;
  title: string;
  message: string;
  category: NotificationCategory;
  priority?: NotificationPriority;
  actionPath?: string;
  relatedContentType?: string;
  relatedContentId?: string;
}

export async function publishNotificationFromAdmin(
  payload: PublishNotificationPayload,
  actor?: AuthUser | null
): Promise<string> {
  const id = makeNotifId("notif");
  const canonicalCategory = normalizeNotificationCategory(payload.category);
  const categoryMeta = getNotificationCategoryMeta(canonicalCategory);
  const priority: NotificationPriority =
    payload.priority || (categoryMeta.safetyCritical ? "high" : "normal");

  const docData = {
    id,
    targetUid: sanitizeText(payload.targetUid || "all", 128) || "all",
    targetState: sanitizeText(payload.targetState || "All", 100) || "All",
    targetDistrict: sanitizeText(payload.targetDistrict || "All", 100) || "All",
    targetCrop: sanitizeText(payload.targetCrop || "All", 100) || "All",
    targetFarmerCategory: sanitizeText(payload.targetFarmerCategory || "All", 100) || "All",
    title: sanitizeText(payload.title, 180) || categoryMeta.label,
    message: sanitizeText(payload.message, 1200) || "New update available in Marutham.",
    category: canonicalCategory,
    priority,
    actionPath:
      sanitizeText(payload.actionPath || categoryMeta.defaultActionPath || "/", 240) || "/",
    relatedContentType: sanitizeText(payload.relatedContentType || "", 80),
    relatedContentId: sanitizeText(payload.relatedContentId || "", 160),
    createdByEmail: sanitizeText(actor?.email || auth.currentUser?.email || "admin@marutham", 200),
    readByUids: [] as string[],
    createdAt: serverTimestamp(),
  };

  await setDoc(doc(db, "notifications", id), docData);

  // Best-effort sync to Supabase Edge Function if Supabase session exists
  if (isSupabaseConfigured && supabase) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        await supabase.functions.invoke("publish-notification", {
          body: {
            id,
            title: docData.title,
            message: docData.message,
            category: docData.category,
            priority: docData.priority,
            targetUid: docData.targetUid,
            targetState: docData.targetState,
            targetDistrict: docData.targetDistrict,
            targetCrop: docData.targetCrop,
            targetFarmerCategory: docData.targetFarmerCategory,
            actionPath: docData.actionPath,
            relatedContentType: docData.relatedContentType,
            relatedContentId: docData.relatedContentId,
          },
        });
      }
    } catch {
      // Firestore remains authoritative if Supabase session is absent
    }
  }

  return id;
}

/**
 * Non-blocking helper invoked automatically when admins publish, upload, or update content.
 * Never throws so primary admin save operations succeed cleanly even if notification dispatch has a transient error.
 */
export async function notifyFarmersOnAdminContentChange(
  payload: PublishNotificationPayload,
  actor?: AuthUser | null
): Promise<void> {
  if (!auth.currentUser) return;
  try {
    await publishNotificationFromAdmin(payload, actor);
  } catch (err) {
    console.warn("Auto farmer notification skipped:", err);
  }
}

export async function deleteAdminNotificationFromFirebase(notifId: string): Promise<void> {
  if (!notifId) return;
  await deleteDoc(doc(db, "notifications", notifId));

  if (isSupabaseConfigured && supabase) {
    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.access_token) {
        await supabase.functions.invoke(`publish-notification?id=${encodeURIComponent(notifId)}`, {
          method: "DELETE",
        });
      }
    } catch {
      // ignore optional Supabase mirror delete failure
    }
  }
}

async function upsertUserNotificationState(
  uid: string,
  notificationId: string,
  patch: { isRead?: boolean; isDeleted?: boolean }
): Promise<void> {
  const nowIso = new Date().toISOString();
  const localMap = readLocalState(uid);
  const prevLocal = localMap[notificationId] || {
    isRead: false,
    readAt: null,
    isDeleted: false,
    deletedAt: null,
  };
  localMap[notificationId] = {
    isRead: patch.isRead !== undefined ? patch.isRead : prevLocal.isRead,
    readAt:
      patch.isRead === true
        ? prevLocal.readAt || nowIso
        : patch.isRead === false
        ? null
        : prevLocal.readAt,
    isDeleted: patch.isDeleted !== undefined ? patch.isDeleted : prevLocal.isDeleted,
    deletedAt:
      patch.isDeleted === true
        ? prevLocal.deletedAt || nowIso
        : patch.isDeleted === false
        ? null
        : prevLocal.deletedAt,
  };
  writeLocalState(uid, localMap);
  emitLocalStateChanged();

  if (!auth.currentUser || auth.currentUser.uid !== uid) return;
  if (!/^[a-zA-Z0-9_-]{1,128}$/.test(notificationId)) return;

  const stateId = makeUserStateDocId(uid, notificationId);
  const stateRef = doc(db, "user_notifications", stateId);
  const nextLocal = localMap[notificationId];

  try {
    const existingSnap = await getDoc(stateRef);
    if (existingSnap.exists()) {
      await updateDoc(stateRef, {
        isRead: nextLocal.isRead,
        readAt: nextLocal.readAt || "",
        isDeleted: nextLocal.isDeleted,
        deletedAt: nextLocal.deletedAt || "",
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(stateRef, {
        id: stateId,
        ownerUid: uid,
        notificationId,
        isRead: nextLocal.isRead,
        readAt: nextLocal.readAt || "",
        isDeleted: nextLocal.isDeleted,
        deletedAt: nextLocal.deletedAt || "",
        updatedAt: serverTimestamp(),
      });
    }
  } catch {
    // Handles unseeded preview notifications cleanly via local state
  }
}

export async function markNotificationRead(
  notif: NotificationItem,
  uid: string
): Promise<void> {
  if (!uid) return;

  if (notif.id.startsWith("cnotif-")) {
    const nowIso = new Date().toISOString();
    sharedCommunityRows = sharedCommunityRows.map((item) =>
      item.id === notif.id ? { ...item, isRead: true, readAt: item.readAt || nowIso } : item
    );
    notifyCommunityListeners();
    try {
      await markCommunityNotificationRead(notif.id);
    } catch {
      // ignore transient offline failure
    }
    return;
  }

  await upsertUserNotificationState(uid, notif.id, { isRead: true });

  if (
    auth.currentUser &&
    auth.currentUser.uid === uid &&
    !notif.readByUids.includes(uid)
  ) {
    const nextRead = [...notif.readByUids, uid].slice(0, 500);
    try {
      await updateDoc(doc(db, "notifications", notif.id), {
        readByUids: nextRead,
      });
    } catch {
      // Fallback if notification is from preview seed or readByUids reached cap
    }
  }
}

export async function markAllNotificationsRead(
  notifications: NotificationItem[],
  uid: string
): Promise<void> {
  if (!uid || notifications.length === 0) return;
  const unread = notifications.filter((n) => !n.isRead && !n.readByUids.includes(uid));
  const communityUnread = unread.filter((n) => n.id.startsWith("cnotif-"));
  const standardUnread = unread.filter((n) => !n.id.startsWith("cnotif-"));

  if (communityUnread.length > 0) {
    const nowIso = new Date().toISOString();
    sharedCommunityRows = sharedCommunityRows.map((item) =>
      item.recipientUid === uid && !item.isRead
        ? { ...item, isRead: true, readAt: item.readAt || nowIso }
        : item
    );
    notifyCommunityListeners();
    void markAllCommunityNotificationsRead().catch(() => {});
  }

  if (standardUnread.length > 0) {
    await Promise.all(standardUnread.map((n) => markNotificationRead(n, uid)));
  }
}

export async function deleteUserNotification(
  notif: NotificationItem,
  uid: string
): Promise<void> {
  if (!uid) return;
  if (notif.id.startsWith("cnotif-")) {
    sharedCommunityRows = sharedCommunityRows.filter((item) => item.id !== notif.id);
    notifyCommunityListeners();
    try {
      await deleteCommunityNotification(notif.id);
    } catch {
      // ignore transient error
    }
    return;
  }
  await upsertUserNotificationState(uid, notif.id, { isDeleted: true });
}

export function subscribeNotificationPreferences(
  uid: string | null | undefined,
  onData: (prefs: NotificationPreference) => void
): Unsubscribe {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    onData(defaultNotificationPreference(uid || "guest"));
    return () => {};
  }

  return onSnapshot(
    doc(db, "notification_preferences", uid),
    (snap) => {
      if (snap.exists()) {
        const raw = snap.data();
        onData({
          ownerUid: String(raw.ownerUid || uid),
          nonEssentialEnabled: raw.nonEssentialEnabled !== false,
          marketplaceUpdatesEnabled: raw.marketplaceUpdatesEnabled !== false,
          disabledCategories: Array.isArray(raw.disabledCategories)
            ? (raw.disabledCategories.map(String) as NotificationCategory[])
            : [],
          updatedAt: timestampToIso(raw.updatedAt),
        });
      } else {
        onData(defaultNotificationPreference(uid));
      }
    },
    () => {
      onData(defaultNotificationPreference(uid));
    }
  );
}

export async function saveNotificationPreferences(
  uid: string,
  prefs: Omit<NotificationPreference, "ownerUid" | "updatedAt">
): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Sign in as a farmer to save notification preferences.");
  }

  // Never allow safety-critical categories into disabledCategories
  const safeDisabled = (prefs.disabledCategories || [])
    .map((c) => normalizeNotificationCategory(c))
    .filter((c) => !isSafetyCriticalCategory(c))
    .slice(0, 10);

  await setDoc(doc(db, "notification_preferences", uid), {
    ownerUid: uid,
    nonEssentialEnabled: Boolean(prefs.nonEssentialEnabled),
    marketplaceUpdatesEnabled: Boolean(prefs.marketplaceUpdatesEnabled),
    disabledCategories: Array.from(new Set(safeDisabled)),
    updatedAt: serverTimestamp(),
  });
}

export function subscribePushSubscriptionStatus(
  uid: string | null | undefined,
  onData: (record: PushSubscriptionRecord | null) => void
): Unsubscribe {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    onData(null);
    return () => {};
  }

  const subId = makePushSubDocId(uid);
  return onSnapshot(
    doc(db, "push_subscriptions", subId),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const raw = snap.data();
      const perm = String(raw.permissionStatus || "default");
      onData({
        id: String(raw.id || snap.id),
        ownerUid: String(raw.ownerUid || uid),
        endpoint: String(raw.endpoint || ""),
        permissionStatus:
          perm === "granted" || perm === "denied" ? perm : "default",
        enabled: Boolean(raw.enabled),
        deviceLabel: raw.deviceLabel ? String(raw.deviceLabel) : "",
        updatedAt: timestampToIso(raw.updatedAt),
      });
    },
    () => {
      onData(null);
    }
  );
}

export async function enableBrowserPushNotifications(uid: string): Promise<{
  permission: NotificationPermission;
  webPushKeyConfigured: boolean;
  message: string;
}> {
  if (typeof window === "undefined" || !("Notification" in window)) {
    throw new Error("This browser does not support desktop or mobile Web Notifications.");
  }
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) {
    throw new Error("Please sign in to enable browser push notifications.");
  }

  const permission = await window.Notification.requestPermission();
  const subId = makePushSubDocId(uid);
  const deviceLabel = sanitizeText(
    `${navigator.platform || "Browser"} • ${navigator.userAgent.slice(0, 80)}`,
    150
  );

  let endpoint = "";
  let p256dh = "";
  let authSecret = "";
  const vapidPublicKey = (import.meta.env.VITE_VAPID_PUBLIC_KEY as string | undefined)?.trim() || "";
  const webPushKeyConfigured = Boolean(vapidPublicKey);

  if (permission === "granted" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const existingSub = await reg.pushManager.getSubscription();
      let sub = existingSub;
      if (!sub && vapidPublicKey) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: vapidPublicKey,
        });
      }
      if (sub) {
        endpoint = sanitizeText(sub.endpoint, 500);
        const json = sub.toJSON();
        p256dh = sanitizeText(json.keys?.p256dh || "", 250);
        authSecret = sanitizeText(json.keys?.auth || "", 120);
      }
    } catch {
      // Service worker push registration optional when VAPID is absent
    }
  }

  await setDoc(doc(db, "push_subscriptions", subId), {
    id: subId,
    ownerUid: uid,
    endpoint,
    p256dh,
    auth: authSecret,
    permissionStatus: permission === "granted" || permission === "denied" ? permission : "default",
    enabled: permission === "granted",
    deviceLabel,
    updatedAt: serverTimestamp(),
  });

  if (permission !== "granted") {
    return {
      permission,
      webPushKeyConfigured,
      message:
        permission === "denied"
          ? "Browser notifications were blocked. Enable notifications in browser site settings to opt in later."
          : "Notification permission prompt was dismissed.",
    };
  }

  return {
    permission,
    webPushKeyConfigured,
    message: webPushKeyConfigured
      ? "Browser push notifications enabled and subscription saved."
      : "Browser permission granted & saved. Background Web Push delivery activates once server VAPID keys are configured; real-time in-app notifications are live now.",
  };
}

export async function disableBrowserPushNotifications(uid: string): Promise<void> {
  if (!uid || !auth.currentUser || auth.currentUser.uid !== uid) return;
  const subId = makePushSubDocId(uid);

  if (typeof navigator !== "undefined" && "serviceWorker" in navigator) {
    try {
      const reg = await navigator.serviceWorker.ready;
      const existingSub = await reg.pushManager.getSubscription();
      if (existingSub) {
        await existingSub.unsubscribe();
      }
    } catch {
      // ignore SW unsubscribe failure
    }
  }

  await setDoc(doc(db, "push_subscriptions", subId), {
    id: subId,
    ownerUid: uid,
    endpoint: "",
    p256dh: "",
    auth: "",
    permissionStatus:
      typeof window !== "undefined" && "Notification" in window
        ? window.Notification.permission === "granted" ||
          window.Notification.permission === "denied"
          ? window.Notification.permission
          : "default"
        : "default",
    enabled: false,
    deviceLabel: "",
    updatedAt: serverTimestamp(),
  });
}
