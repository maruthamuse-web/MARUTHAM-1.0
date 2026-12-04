import {
  collection,
  deleteDoc,
  doc,
  increment,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import type {
  AuthUser,
  CommunityPost,
  CommunityReportRecord,
  InsuranceRecord,
  LivestockHealthRecord,
  LivestockRecord,
  MachineryBooking,
  MachineryListing,
  PostHarvestRecord,
  SavedSchemeRecord,
  SchemeApplicationRecord,
  SchemeApplicationStatus,
} from "../types/marutham";
import {
  auth,
  db,
  handleFirestoreError,
  hasFirebaseSessionForUid,
  OperationType,
  sanitizeText,
  storage,
  timestampToIso,
} from "./firebase";

function makeSafeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function sanitizeFileName(name: string): string {
  return (name || "file").replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
}

function handleSnapErr(
  error: unknown,
  op: OperationType,
  path: string,
  onError?: (err: Error) => void
) {
  try {
    handleFirestoreError(error, op, path);
  } catch (structuredErr) {
    if (onError) {
      onError(structuredErr instanceof Error ? structuredErr : new Error(String(structuredErr)));
    }
  }
}

// ---------------------------------------------------------------------------
// SAVED SCHEMES & APPLICATION TRACKER
// ---------------------------------------------------------------------------

export function subscribeSavedSchemes(
  ownerUid: string,
  onData: (items: SavedSchemeRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "scheme_saved"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            schemeId: String(raw.schemeId || ""),
            schemeTitle: String(raw.schemeTitle || ""),
            ministryOrState: String(raw.ministryOrState || ""),
            officialUrl: String(raw.officialUrl || ""),
            createdAt: timestampToIso(raw.createdAt),
          } satisfies SavedSchemeRecord;
        })
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "scheme_saved", onError)
  );
}

export async function toggleSavedSchemeInFirebase(params: {
  ownerUid: string;
  schemeId: string;
  schemeTitle: string;
  ministryOrState: string;
  officialUrl: string;
  currentlySavedId?: string;
}): Promise<boolean> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified farmer account to bookmark schemes.");
  }
  if (params.currentlySavedId) {
    try {
      await deleteDoc(doc(db, "scheme_saved", params.currentlySavedId));
      return false;
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `scheme_saved/${params.currentlySavedId}`);
    }
  }
  const cleanScheme = params.schemeId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const id = `sav-${params.ownerUid.slice(0, 28)}-${cleanScheme}`;
  try {
    await setDoc(doc(db, "scheme_saved", id), {
      id,
      ownerUid: params.ownerUid,
      schemeId: sanitizeText(params.schemeId, 128),
      schemeTitle: sanitizeText(params.schemeTitle, 200),
      ministryOrState: sanitizeText(params.ministryOrState, 200),
      officialUrl: sanitizeText(params.officialUrl, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `scheme_saved/${id}`);
  }
  return true;
}

export function subscribeSchemeApplications(
  ownerUid: string,
  onData: (items: SchemeApplicationRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "scheme_applications"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            schemeId: String(raw.schemeId || ""),
            schemeTitle: String(raw.schemeTitle || ""),
            officialUrl: String(raw.officialUrl || ""),
            referenceNumber: String(raw.referenceNumber || ""),
            submissionDate: String(raw.submissionDate || ""),
            reminderDate: String(raw.reminderDate || ""),
            status: (raw.status as SchemeApplicationStatus) || "draft",
            checklistCompleted: Array.isArray(raw.checklistCompleted)
              ? raw.checklistCompleted.map(String)
              : [],
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies SchemeApplicationRecord;
        })
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "scheme_applications", onError)
  );
}

export async function saveSchemeApplicationInFirebase(params: {
  existing?: SchemeApplicationRecord;
  ownerUid: string;
  schemeId: string;
  schemeTitle: string;
  officialUrl: string;
  referenceNumber: string;
  submissionDate: string;
  reminderDate: string;
  status: SchemeApplicationStatus;
  checklistCompleted: string[];
  notes: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified farmer account to track applications.");
  }
  const cleanScheme = params.schemeId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
  const id = params.existing?.id || `app-${params.ownerUid.slice(0, 28)}-${cleanScheme}`;

  if (params.existing) {
    try {
      await updateDoc(doc(db, "scheme_applications", id), {
        officialUrl: sanitizeText(params.officialUrl, 500),
        referenceNumber: sanitizeText(params.referenceNumber, 120),
        submissionDate: sanitizeText(params.submissionDate, 40),
        reminderDate: sanitizeText(params.reminderDate, 40),
        status: params.status,
        checklistCompleted: params.checklistCompleted.map((c) => sanitizeText(c, 160)).slice(0, 30),
        notes: sanitizeText(params.notes, 1000),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `scheme_applications/${id}`);
    }
    return;
  }

  try {
    await setDoc(doc(db, "scheme_applications", id), {
      id,
      ownerUid: params.ownerUid,
      schemeId: sanitizeText(params.schemeId, 128),
      schemeTitle: sanitizeText(params.schemeTitle, 200),
      officialUrl: sanitizeText(params.officialUrl, 500),
      referenceNumber: sanitizeText(params.referenceNumber, 120),
      submissionDate: sanitizeText(params.submissionDate, 40),
      reminderDate: sanitizeText(params.reminderDate, 40),
      status: params.status,
      checklistCompleted: params.checklistCompleted.map((c) => sanitizeText(c, 160)).slice(0, 30),
      notes: sanitizeText(params.notes, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `scheme_applications/${id}`);
  }
}

export async function deleteSchemeApplicationInFirebase(applicationId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "scheme_applications", applicationId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `scheme_applications/${applicationId}`);
  }
}

export async function uploadSchemeChecklistDocInFirebase(
  ownerUid: string,
  file: File
): Promise<{ fileName: string; downloadUrl: string }> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Verified farmer sign-in required before uploading supporting files.");
  }
  const isAllowed =
    file.type.startsWith("image/") || file.type === "application/pdf";
  if (!isAllowed) {
    throw new Error("Only JPG, PNG, WEBP images or PDF files up to 10 MB are accepted.");
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error("Selected document exceeds 10 MB limit.");
  }
  const safeName = sanitizeFileName(file.name);
  const path = `scheme-docs/${ownerUid}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, path);
  await uploadBytes(storageRef, file, { contentType: file.type });
  const downloadUrl = await getDownloadURL(storageRef);
  return { fileName: safeName, downloadUrl };
}

// ---------------------------------------------------------------------------
// FARMER COMMUNITY MEDIA & MODERATION REPORTS
// ---------------------------------------------------------------------------

export async function uploadCommunityImagesInFirebase(
  uid: string,
  files: File[]
): Promise<string[]> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified farmer account to upload photos.");
  }
  const selected = files.slice(0, 4);
  const urls: string[] = [];
  for (const file of selected) {
    if (!file.type.startsWith("image/")) {
      throw new Error(`"${file.name}" is not a supported image format (JPG, PNG, WEBP).`);
    }
    if (file.size > 8 * 1024 * 1024) {
      throw new Error(`"${file.name}" exceeds the 8 MB limit per photo.`);
    }
    const safeName = sanitizeFileName(file.name);
    const storagePath = `community-posts/${uid}/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, storagePath);
    await uploadBytes(storageRef, file, { contentType: file.type });
    urls.push(await getDownloadURL(storageRef));
  }
  return urls;
}

export async function createCommunityReportInFirebase(params: {
  post: CommunityPost;
  reporterUid: string;
  reporterName: string;
  reason: string;
  details: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to report a post.");
  }
  const id = makeSafeId("rep");
  try {
    await setDoc(doc(db, "community_reports", id), {
      id,
      postId: sanitizeText(params.post.id, 128),
      postTitle: sanitizeText(params.post.title, 200),
      postAuthorUid: sanitizeText(params.post.authorUid || "", 128),
      reporterUid: params.reporterUid,
      reporterName: sanitizeText(params.reporterName, 120),
      reason: sanitizeText(params.reason, 140),
      details: sanitizeText(params.details, 1000),
      status: "open",
      reviewedByEmail: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await updateDoc(doc(db, "communityPosts", params.post.id), {
      reportCount: increment(1),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `community_reports/${id}`);
  }
}

export function subscribeCommunityReports(
  onData: (reports: CommunityReportRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "community_reports"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            postId: String(raw.postId || ""),
            postTitle: String(raw.postTitle || ""),
            postAuthorUid: String(raw.postAuthorUid || ""),
            reporterUid: String(raw.reporterUid || ""),
            reporterName: String(raw.reporterName || ""),
            reason: String(raw.reason || ""),
            details: String(raw.details || ""),
            status: (raw.status as CommunityReportRecord["status"]) || "open",
            reviewedByEmail: String(raw.reviewedByEmail || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
      );
    },
    (err) => handleSnapErr(err, OperationType.LIST, "community_reports", onError)
  );
}

export async function updateCommunityReportStatusInFirebase(
  reportId: string,
  status: CommunityReportRecord["status"],
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "community_reports", reportId), {
      status,
      reviewedByEmail: sanitizeText(actor.email, 200),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `community_reports/${reportId}`);
  }
}

// ---------------------------------------------------------------------------
// FARM MACHINERY & EQUIPMENT RENTAL HUB
// ---------------------------------------------------------------------------

export function subscribeMachineryListings(
  onData: (listings: MachineryListing[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "machinery_listings"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ""),
            ownerName: String(raw.ownerName || ""),
            equipmentName: String(raw.equipmentName || ""),
            category: (raw.category as MachineryListing["category"]) || "Tractor",
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            ratePerHourInr: Number(raw.ratePerHourInr) || 0,
            ratePerDayInr: Number(raw.ratePerDayInr) || 0,
            contactPhone: String(raw.contactPhone || ""),
            availabilityStatus:
              (raw.availabilityStatus as MachineryListing["availabilityStatus"]) || "available",
            description: String(raw.description || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
      );
    },
    (err) => handleSnapErr(err, OperationType.LIST, "machinery_listings", onError)
  );
}

export async function saveMachineryListingInFirebase(params: {
  ownerUid: string;
  ownerName: string;
  equipmentName: string;
  category: MachineryListing["category"];
  state: string;
  district: string;
  ratePerHourInr: number;
  ratePerDayInr: number;
  contactPhone: string;
  availabilityStatus: MachineryListing["availabilityStatus"];
  description: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Verified farmer sign-in required to list machinery.");
  }
  const id = makeSafeId("mach");
  try {
    await setDoc(doc(db, "machinery_listings", id), {
      id,
      ownerUid: params.ownerUid,
      ownerName: sanitizeText(params.ownerName, 120),
      equipmentName: sanitizeText(params.equipmentName, 160),
      category: params.category,
      state: sanitizeText(params.state, 100),
      district: sanitizeText(params.district, 100),
      ratePerHourInr: Math.max(0, Number(params.ratePerHourInr) || 0),
      ratePerDayInr: Math.max(0, Number(params.ratePerDayInr) || 0),
      contactPhone: sanitizeText(params.contactPhone, 60),
      availabilityStatus: params.availabilityStatus,
      description: sanitizeText(params.description, 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `machinery_listings/${id}`);
  }
}

export async function updateMachineryAvailabilityInFirebase(
  listingId: string,
  availabilityStatus: MachineryListing["availabilityStatus"]
): Promise<void> {
  try {
    await updateDoc(doc(db, "machinery_listings", listingId), {
      availabilityStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `machinery_listings/${listingId}`);
  }
}

export async function deleteMachineryListingInFirebase(listingId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "machinery_listings", listingId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `machinery_listings/${listingId}`);
  }
}

export function subscribeMachineryBookings(
  farmerUid: string,
  onData: (bookings: MachineryBooking[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(farmerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "machinery_bookings"), where("farmerUid", "==", farmerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            farmerUid: String(raw.farmerUid || farmerUid),
            farmerName: String(raw.farmerName || ""),
            listingId: String(raw.listingId || ""),
            equipmentName: String(raw.equipmentName || ""),
            bookingDate: String(raw.bookingDate || ""),
            durationDays: Number(raw.durationDays) || 1,
            totalEstimatedInr: Number(raw.totalEstimatedInr) || 0,
            district: String(raw.district || ""),
            notes: String(raw.notes || ""),
            status: (raw.status as MachineryBooking["status"]) || "requested",
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies MachineryBooking;
        })
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "machinery_bookings", onError)
  );
}

export async function createMachineryBookingInFirebase(params: {
  farmerUid: string;
  farmerName: string;
  listingId: string;
  equipmentName: string;
  bookingDate: string;
  durationDays: number;
  totalEstimatedInr: number;
  district: string;
  notes: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to submit a booking request.");
  }
  const id = makeSafeId("mbook");
  try {
    await setDoc(doc(db, "machinery_bookings", id), {
      id,
      farmerUid: params.farmerUid,
      farmerName: sanitizeText(params.farmerName, 120),
      listingId: sanitizeText(params.listingId, 128),
      equipmentName: sanitizeText(params.equipmentName, 160),
      bookingDate: sanitizeText(params.bookingDate, 32),
      durationDays: Math.min(365, Math.max(1, Math.round(Number(params.durationDays) || 1))),
      totalEstimatedInr: Math.max(0, Number(params.totalEstimatedInr) || 0),
      district: sanitizeText(params.district, 100),
      notes: sanitizeText(params.notes, 600),
      status: "requested",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `machinery_bookings/${id}`);
  }
}

export async function updateMachineryBookingStatusInFirebase(
  bookingId: string,
  status: MachineryBooking["status"]
): Promise<void> {
  try {
    await updateDoc(doc(db, "machinery_bookings", bookingId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `machinery_bookings/${bookingId}`);
  }
}

// ---------------------------------------------------------------------------
// DAIRY & LIVESTOCK MANAGEMENT
// ---------------------------------------------------------------------------

export function subscribeLivestockRecords(
  ownerUid: string,
  onData: (rows: LivestockRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "livestock_records"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            tagNumber: String(raw.tagNumber || ""),
            animalName: String(raw.animalName || ""),
            species: (raw.species as LivestockRecord["species"]) || "Cow",
            breed: String(raw.breed || ""),
            ageMonths: Number(raw.ageMonths) || 0,
            dailyMilkLitres: Number(raw.dailyMilkLitres) || 0,
            feedPerDayKg: Number(raw.feedPerDayKg) || 0,
            healthStatus: (raw.healthStatus as LivestockRecord["healthStatus"]) || "Healthy",
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies LivestockRecord;
        })
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "livestock_records", onError)
  );
}

export async function createLivestockRecordInFirebase(params: {
  ownerUid: string;
  tagNumber: string;
  animalName: string;
  species: LivestockRecord["species"];
  breed: string;
  ageMonths: number;
  dailyMilkLitres: number;
  feedPerDayKg: number;
  healthStatus: LivestockRecord["healthStatus"];
  notes: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to save livestock records.");
  }
  const id = makeSafeId("liv");
  try {
    await setDoc(doc(db, "livestock_records", id), {
      id,
      ownerUid: params.ownerUid,
      tagNumber: sanitizeText(params.tagNumber, 60),
      animalName: sanitizeText(params.animalName, 120),
      species: params.species,
      breed: sanitizeText(params.breed, 120),
      ageMonths: Math.max(0, Number(params.ageMonths) || 0),
      dailyMilkLitres: Math.max(0, Number(params.dailyMilkLitres) || 0),
      feedPerDayKg: Math.max(0, Number(params.feedPerDayKg) || 0),
      healthStatus: params.healthStatus,
      notes: sanitizeText(params.notes, 600),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `livestock_records/${id}`);
  }
}

export async function deleteLivestockRecordInFirebase(recordId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "livestock_records", recordId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `livestock_records/${recordId}`);
  }
}

export function subscribeLivestockHealthRecords(
  ownerUid: string,
  onData: (rows: LivestockHealthRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "livestock_health_records"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            livestockId: String(raw.livestockId || ""),
            animalLabel: String(raw.animalLabel || ""),
            recordType: (raw.recordType as LivestockHealthRecord["recordType"]) || "Vaccination",
            date: String(raw.date || ""),
            nextDueDate: String(raw.nextDueDate || ""),
            milkLitresLogged: Number(raw.milkLitresLogged) || 0,
            expenseInr: Number(raw.expenseInr) || 0,
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
          } satisfies LivestockHealthRecord;
        })
        .sort((a, b) => (b.date > a.date ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "livestock_health_records", onError)
  );
}

export async function createLivestockHealthRecordInFirebase(params: {
  ownerUid: string;
  livestockId: string;
  animalLabel: string;
  recordType: LivestockHealthRecord["recordType"];
  date: string;
  nextDueDate: string;
  milkLitresLogged: number;
  expenseInr: number;
  notes: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to log livestock care.");
  }
  const id = makeSafeId("lhlth");
  try {
    await setDoc(doc(db, "livestock_health_records", id), {
      id,
      ownerUid: params.ownerUid,
      livestockId: sanitizeText(params.livestockId, 128),
      animalLabel: sanitizeText(params.animalLabel, 140),
      recordType: params.recordType,
      date: sanitizeText(params.date, 32),
      nextDueDate: sanitizeText(params.nextDueDate, 32),
      milkLitresLogged: Math.max(0, Number(params.milkLitresLogged) || 0),
      expenseInr: Math.max(0, Number(params.expenseInr) || 0),
      notes: sanitizeText(params.notes, 600),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `livestock_health_records/${id}`);
  }
}

export async function deleteLivestockHealthRecordInFirebase(recordId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "livestock_health_records", recordId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `livestock_health_records/${recordId}`);
  }
}

// ---------------------------------------------------------------------------
// CROP INSURANCE & LOSS ASSISTANCE RECORDS
// ---------------------------------------------------------------------------

export function subscribeInsuranceRecords(
  ownerUid: string,
  onData: (rows: InsuranceRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "insurance_records"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            schemeName: String(raw.schemeName || ""),
            cropName: String(raw.cropName || ""),
            season: (raw.season as InsuranceRecord["season"]) || "Kharif",
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            areaAcres: Number(raw.areaAcres) || 1,
            sumInsuredInr: Number(raw.sumInsuredInr) || 0,
            estimatedFarmerPremiumInr: Number(raw.estimatedFarmerPremiumInr) || 0,
            policyNumber: String(raw.policyNumber || ""),
            claimStatus: (raw.claimStatus as InsuranceRecord["claimStatus"]) || "preparing_docs",
            checklistCompleted: Array.isArray(raw.checklistCompleted)
              ? raw.checklistCompleted.map(String)
              : [],
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies InsuranceRecord;
        })
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "insurance_records", onError)
  );
}

export async function saveInsuranceRecordInFirebase(params: {
  existing?: InsuranceRecord;
  ownerUid: string;
  schemeName: string;
  cropName: string;
  season: InsuranceRecord["season"];
  state: string;
  district: string;
  areaAcres: number;
  sumInsuredInr: number;
  estimatedFarmerPremiumInr: number;
  policyNumber: string;
  claimStatus: InsuranceRecord["claimStatus"];
  checklistCompleted: string[];
  notes: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to save insurance records.");
  }
  const id = params.existing?.id || makeSafeId("ins");
  const payload = {
    schemeName: sanitizeText(params.schemeName, 160),
    cropName: sanitizeText(params.cropName, 140),
    season: params.season,
    state: sanitizeText(params.state, 100),
    district: sanitizeText(params.district, 100),
    areaAcres: Math.max(0.1, Number(params.areaAcres) || 1),
    sumInsuredInr: Math.max(0, Number(params.sumInsuredInr) || 0),
    estimatedFarmerPremiumInr: Math.max(0, Number(params.estimatedFarmerPremiumInr) || 0),
    policyNumber: sanitizeText(params.policyNumber, 120),
    claimStatus: params.claimStatus,
    checklistCompleted: params.checklistCompleted.map((c) => sanitizeText(c, 160)).slice(0, 20),
    notes: sanitizeText(params.notes, 600),
    updatedAt: serverTimestamp(),
  };

  if (params.existing) {
    try {
      await updateDoc(doc(db, "insurance_records", id), payload);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `insurance_records/${id}`);
    }
    return;
  }

  try {
    await setDoc(doc(db, "insurance_records", id), {
      id,
      ownerUid: params.ownerUid,
      ...payload,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `insurance_records/${id}`);
  }
}

export async function deleteInsuranceRecordInFirebase(recordId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "insurance_records", recordId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `insurance_records/${recordId}`);
  }
}

// ---------------------------------------------------------------------------
// POST-HARVEST STORAGE & LOSS PREVENTION
// ---------------------------------------------------------------------------

export function subscribePostHarvestRecords(
  ownerUid: string,
  onData: (rows: PostHarvestRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "post_harvest_records"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            cropName: String(raw.cropName || ""),
            quantityQuintals: Number(raw.quantityQuintals) || 0,
            moisturePct: Number(raw.moisturePct) || 0,
            storageMethod:
              (raw.storageMethod as PostHarvestRecord["storageMethod"]) || "Hermetic Bags",
            gradeQuality: (raw.gradeQuality as PostHarvestRecord["gradeQuality"]) || "Grade A",
            packagingType: String(raw.packagingType || ""),
            spoilageRiskPct: Number(raw.spoilageRiskPct) || 0,
            storageLocation: String(raw.storageLocation || ""),
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies PostHarvestRecord;
        })
        .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "post_harvest_records", onError)
  );
}

export async function createPostHarvestRecordInFirebase(params: {
  ownerUid: string;
  cropName: string;
  quantityQuintals: number;
  moisturePct: number;
  storageMethod: PostHarvestRecord["storageMethod"];
  gradeQuality: PostHarvestRecord["gradeQuality"];
  packagingType: string;
  spoilageRiskPct: number;
  storageLocation: string;
  notes: string;
}): Promise<void> {
  if (!auth.currentUser?.emailVerified) {
    throw new Error("Please sign in with a verified account to save post-harvest lots.");
  }
  const id = makeSafeId("posth");
  try {
    await setDoc(doc(db, "post_harvest_records", id), {
      id,
      ownerUid: params.ownerUid,
      cropName: sanitizeText(params.cropName, 140),
      quantityQuintals: Math.max(0, Number(params.quantityQuintals) || 0),
      moisturePct: Math.min(100, Math.max(0, Number(params.moisturePct) || 0)),
      storageMethod: params.storageMethod,
      gradeQuality: params.gradeQuality,
      packagingType: sanitizeText(params.packagingType, 120),
      spoilageRiskPct: Math.min(100, Math.max(0, Number(params.spoilageRiskPct) || 0)),
      storageLocation: sanitizeText(params.storageLocation, 160),
      notes: sanitizeText(params.notes, 600),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `post_harvest_records/${id}`);
  }
}

export async function deletePostHarvestRecordInFirebase(recordId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "post_harvest_records", recordId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `post_harvest_records/${recordId}`);
  }
}
