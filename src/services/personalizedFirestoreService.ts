import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Unsubscribe,
} from "firebase/firestore";
import { deleteObject, getDownloadURL, ref, uploadBytes } from "firebase/storage";
import {
  ADDITIONAL_CALENDAR_CROPS,
  CROP_CALENDAR_TEMPLATES,
} from "../data/cropCalendarCatalog";
import {
  CURATED_CROP_CATALOG,
  CURATED_CROP_RECOMMENDATIONS,
  CURATED_SCHEME_ELIGIBILITY,
  CURATED_VERIFIED_SCHEMES,
  INITIAL_NOTIFICATIONS,
} from "../data/curatedAgriCatalog";
import { findDistrictGeo } from "../data/indiaLocations";
import type {
  AuthUser,
  CropCatalogItem,
  CropGrowthStage,
  CropImageRecord,
  CropRecommendationRule,
  FarmerCropRecord,
  FarmerProfileRecord,
  FarmerSchemeMatch,
  FarmRecord,
  LandOwnershipType,
  NotificationItem,
  PreferredLanguage,
  RationCardCategory,
  SchemeEligibilityRule,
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
  return `${prefix}-${crypto.randomUUID()}`;
}

function sanitizeSafeFileName(originalName: string): string {
  const base = originalName.split(/[/\\]/).pop() || "image.jpg";
  return base.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 140) || "crop_photo.jpg";
}

function sanitizeHttpUrl(raw: unknown): string {
  if (typeof raw !== "string" || !raw.trim()) return "";
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed.toString().slice(0, 500);
    }
    return "";
  } catch {
    return "";
  }
}

function handleSnapErr(
  err: unknown,
  op: OperationType,
  path: string,
  onError?: (err: Error) => void
) {
  try {
    handleFirestoreError(err, op, path);
  } catch (structuredErr) {
    if (onError) {
      onError(structuredErr instanceof Error ? structuredErr : new Error(String(structuredErr)));
    }
  }
}

export interface FarmerProfileInput {
  fullName: string;
  phone?: string;
  state: string;
  district: string;
  taluk?: string;
  village?: string;
  pinCode?: string;
  preferredLanguage: PreferredLanguage;
  totalFarmlandArea: number;
  soilType?: string;
  irrigationAvailability?: string;
  mainCrops: string[];
  farmingType: string;
  farmerCategory?: string;
  incomeBracket?: string;
  landOwnershipType?: LandOwnershipType;
  rationCardCategory?: RationCardCategory;
}

export async function logPersonalizedAdminActivity(
  actorEmail: string,
  action: string,
  entityType: string,
  entityId: string,
  details: string
): Promise<void> {
  const id = makeSafeId("log");
  try {
    await setDoc(doc(db, "adminActivityLogs", id), {
      id,
      actorEmail: sanitizeText(actorEmail, 200) || "admin",
      action: sanitizeText(action, 80),
      entityType: sanitizeText(entityType, 60),
      entityId: sanitizeText(entityId, 128),
      details: sanitizeText(details, 500),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    console.warn("Activity log skipped:", err);
  }
}

let personalizedSeedInFlight: Promise<void> | null = null;

export async function ensurePersonalizedCatalogSeeded(): Promise<void> {
  if (personalizedSeedInFlight) return personalizedSeedInFlight;
  personalizedSeedInFlight = (async () => {
    try {
      const catSnap = await getDocs(query(collection(db, "crop_catalog"), limit(1)));
      if (catSnap.empty) {
        await Promise.all(
          [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS].map((item) =>
            setDoc(doc(db, "crop_catalog", item.id), {
              ...item,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const recSnap = await getDocs(query(collection(db, "crop_recommendations"), limit(1)));
      if (recSnap.empty) {
        await Promise.all(
          CURATED_CROP_RECOMMENDATIONS.map((rule) =>
            setDoc(doc(db, "crop_recommendations", rule.id), {
              ...rule,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const eligSnap = await getDocs(query(collection(db, "scheme_eligibility"), limit(1)));
      if (eligSnap.empty) {
        await Promise.all(
          CURATED_SCHEME_ELIGIBILITY.map((rule) =>
            setDoc(doc(db, "scheme_eligibility", rule.id), {
              ...rule,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      // Ensure verified state & central schemes exist without overwriting admin edits
      await Promise.all(
        CURATED_VERIFIED_SCHEMES.map(async (sch) => {
          const refDoc = doc(db, "schemes", sch.id);
          const existing = await getDoc(refDoc);
          if (!existing.exists()) {
            await setDoc(refDoc, {
              ...sch,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        })
      );

      const notifSnap = await getDocs(query(collection(db, "notifications"), limit(1)));
      if (notifSnap.empty) {
        await Promise.all(
          INITIAL_NOTIFICATIONS.map((n) =>
            setDoc(doc(db, "notifications", n.id), {
              ...n,
              createdAt: serverTimestamp(),
            })
          )
        );
      }
    } catch (err) {
      console.warn("Personalized catalog seeding skipped:", err);
    } finally {
      personalizedSeedInFlight = null;
    }
  })();
  return personalizedSeedInFlight;
}

export async function syncFarmerProfileAndFarmInFirebase(
  uid: string,
  email: string,
  input: FarmerProfileInput
): Promise<FarmerProfileRecord> {
  const geo = findDistrictGeo(input.state, input.district);
  const cleanCrops = input.mainCrops
    .map((c) => sanitizeText(c, 60))
    .filter(Boolean)
    .slice(0, 20);
  const totalAcres = Math.max(0, Math.min(100000, Number(input.totalFarmlandArea) || 0));
  const fullName = sanitizeText(input.fullName, 120) || "MARUTHAM Farmer";
  const state = sanitizeText(input.state || geo.state, 100);
  const district = sanitizeText(input.district || geo.name, 100);
  const taluk = sanitizeText(input.taluk || "", 120);
  const village = sanitizeText(input.village || "", 120);
  const pinCode = sanitizeText(input.pinCode || "", 16);
  const phone = sanitizeText(input.phone || "", 32);
  const soilType = sanitizeText(input.soilType || "Not Sure / Prefer Not to Specify", 100);
  const irrigationAvailability = sanitizeText(
    input.irrigationAvailability || "Rainfed Only",
    120
  );
  const farmingType = sanitizeText(
    input.farmingType || "Conventional / Mixed Farming",
    120
  );
  const farmerCategory = sanitizeText(
    input.farmerCategory ||
      (totalAcres < 2.5
        ? "Marginal (< 2.5 acres / < 1 ha)"
        : totalAcres <= 5
        ? "Small (2.5 to 5 acres / 1 to 2 ha)"
        : "Semi-Medium (5 to 10 acres / 2 to 4 ha)"),
    100
  );
  const incomeBracket = sanitizeText(input.incomeBracket || "Prefer not to say", 100);
  const agroClimaticZone = sanitizeText(geo.agroClimaticZone, 160);
  const landOwnershipType: LandOwnershipType = input.landOwnershipType || "Owner";
  const rationCardCategory: RationCardCategory = input.rationCardCategory || "Prefer not to say";
  const profileCompleted = Boolean(state && district && fullName);

  const farmerRef = doc(db, "farmers", uid);
  const existingFarmerSnap = await getDoc(farmerRef).catch(() => null);

  const farmerPayload: Record<string, unknown> = {
    uid,
    email: sanitizeText(email, 200),
    fullName,
    phone,
    state,
    district,
    taluk,
    village,
    pinCode,
    preferredLanguage: input.preferredLanguage || "English",
    totalFarmlandArea: totalAcres,
    soilType,
    irrigationAvailability,
    mainCrops: cleanCrops,
    farmingType,
    farmerCategory,
    incomeBracket,
    agroClimaticZone,
    landOwnershipType,
    rationCardCategory,
    accountStatus: "active",
    profileCompleted,
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingFarmerSnap?.exists()) {
      await updateDoc(farmerRef, farmerPayload);
    } else {
      await setDoc(farmerRef, {
        ...farmerPayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `farmers/${uid}`);
  }

  try {
    await updateDoc(doc(db, "users", uid), {
      fullName,
      phone,
      state,
      district,
      taluk,
      village,
      pinCode,
      preferredLanguage: input.preferredLanguage || "English",
      primaryCrops: cleanCrops,
      farmSizeAcres: totalAcres,
      soilType,
      irrigationAvailability,
      farmingType,
      farmerCategory,
      incomeBracket,
      agroClimaticZone,
      landOwnershipType,
      rationCardCategory,
      profileCompleted,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }

  const farmId = `farm-${uid}`;
  const farmRef = doc(db, "farms", farmId);
  const existingFarmSnap = await getDoc(farmRef).catch(() => null);
  const farmPayload: Record<string, unknown> = {
    id: farmId,
    ownerUid: uid,
    farmName: sanitizeText(`${fullName.split(" ")[0]}'s Farm (${district})`, 160),
    state,
    district,
    village,
    pinCode,
    totalAreaAcres: totalAcres,
    soilType,
    irrigationAvailability,
    farmingType,
    agroClimaticZone,
    updatedAt: serverTimestamp(),
  };

  try {
    if (existingFarmSnap?.exists()) {
      await updateDoc(farmRef, farmPayload);
    } else {
      await setDoc(farmRef, {
        ...farmPayload,
        createdAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `farms/${farmId}`);
  }

  return {
    uid,
    email,
    fullName,
    phone,
    state,
    district,
    taluk,
    village,
    pinCode,
    preferredLanguage: input.preferredLanguage || "English",
    totalFarmlandArea: totalAcres,
    soilType,
    irrigationAvailability,
    mainCrops: cleanCrops,
    farmingType,
    farmerCategory,
    incomeBracket,
    agroClimaticZone,
    landOwnershipType,
    rationCardCategory,
    accountStatus: "active",
    profileCompleted,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

export function subscribeFarmerProfile(
  uid: string,
  onData: (profile: FarmerProfileRecord | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, "farmers", uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      const raw = snap.data();
      onData({
        uid: String(raw.uid || uid),
        email: String(raw.email || ""),
        fullName: String(raw.fullName || ""),
        phone: String(raw.phone || ""),
        state: String(raw.state || ""),
        district: String(raw.district || ""),
        taluk: String(raw.taluk || ""),
        village: String(raw.village || ""),
        pinCode: String(raw.pinCode || ""),
        preferredLanguage: (raw.preferredLanguage as PreferredLanguage) || "English",
        totalFarmlandArea: Number(raw.totalFarmlandArea) || 0,
        soilType: String(raw.soilType || ""),
        irrigationAvailability: String(raw.irrigationAvailability || ""),
        mainCrops: Array.isArray(raw.mainCrops) ? raw.mainCrops.map(String) : [],
        farmingType: String(raw.farmingType || ""),
        farmerCategory: String(raw.farmerCategory || ""),
        incomeBracket: String(raw.incomeBracket || ""),
        agroClimaticZone: String(raw.agroClimaticZone || ""),
        landOwnershipType: (raw.landOwnershipType as LandOwnershipType) || "Owner",
        rationCardCategory: (raw.rationCardCategory as RationCardCategory) || "Prefer not to say",
        accountStatus: raw.accountStatus === "disabled" ? "disabled" : "active",
        lastLoginAt: raw.lastLoginAt ? String(raw.lastLoginAt) : undefined,
        lastLogoutAt: raw.lastLogoutAt ? String(raw.lastLogoutAt) : undefined,
        profileCompleted: Boolean(raw.profileCompleted),
        createdAt: timestampToIso(raw.createdAt),
        updatedAt: timestampToIso(raw.updatedAt),
      });
    },
    (err) => handleSnapErr(err, OperationType.GET, `farmers/${uid}`, onError)
  );
}

export function subscribeFarmerFarms(
  ownerUid: string,
  onData: (farms: FarmRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "farms"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            farmName: String(raw.farmName || ""),
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            village: String(raw.village || ""),
            pinCode: String(raw.pinCode || ""),
            totalAreaAcres: Number(raw.totalAreaAcres) || 0,
            soilType: String(raw.soilType || ""),
            irrigationAvailability: String(raw.irrigationAvailability || ""),
            farmingType: String(raw.farmingType || ""),
            agroClimaticZone: String(raw.agroClimaticZone || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          };
        })
      );
    },
    (err) => handleSnapErr(err, OperationType.LIST, "farms", onError)
  );
}

// ---------------------------------------------------------------------------
// FARMER CROPS & MULTI-PHOTO STORAGE
// ---------------------------------------------------------------------------

export function subscribeFarmerCrops(
  ownerUid: string,
  onData: (crops: FarmerCropRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "farmer_crops"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            farmId: String(raw.farmId || ""),
            cropName: String(raw.cropName || ""),
            variety: String(raw.variety || ""),
            areaAcres: Number(raw.areaAcres) || 0,
            plantingDate: String(raw.plantingDate || ""),
            growthStage: (raw.growthStage as CropGrowthStage) || "Vegetative",
            expectedHarvestDate: String(raw.expectedHarvestDate || ""),
            status: raw.status === "harvested" ? "harvested" : "active",
            soilType: String(raw.soilType || ""),
            irrigationType: String(raw.irrigationType || ""),
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies FarmerCropRecord;
        })
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(items);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "farmer_crops", onError)
  );
}

export async function createFarmerCropInFirebase(payload: {
  farmId?: string;
  cropName: string;
  variety?: string;
  areaAcres: number;
  plantingDate: string;
  growthStage: CropGrowthStage;
  expectedHarvestDate: string;
  soilType?: string;
  irrigationType?: string;
  notes?: string;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in with a verified farmer account to add crops.");
  const id = makeSafeId("fcrop");
  try {
    await setDoc(doc(db, "farmer_crops", id), {
      id,
      ownerUid: uid,
      farmId: sanitizeText(payload.farmId || `farm-${uid}`, 128),
      cropName: sanitizeText(payload.cropName, 140),
      variety: sanitizeText(payload.variety || "", 140),
      areaAcres: Math.max(0.01, Math.min(100000, Number(payload.areaAcres) || 1)),
      plantingDate: sanitizeText(payload.plantingDate || new Date().toISOString().slice(0, 10), 32),
      growthStage: sanitizeText(payload.growthStage || "Sowing / Planting", 80),
      expectedHarvestDate: sanitizeText(payload.expectedHarvestDate || "", 32),
      status: payload.growthStage === "Harvested" ? "harvested" : "active",
      soilType: sanitizeText(payload.soilType || "", 100),
      irrigationType: sanitizeText(payload.irrigationType || "", 120),
      notes: sanitizeText(payload.notes || "", 1000),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `farmer_crops/${id}`);
  }
  return id;
}

export async function updateFarmerCropInFirebase(
  crop: FarmerCropRecord,
  patch: Partial<{
    cropName: string;
    variety: string;
    areaAcres: number;
    plantingDate: string;
    growthStage: CropGrowthStage;
    expectedHarvestDate: string;
    status: "active" | "harvested";
    soilType: string;
    irrigationType: string;
    notes: string;
  }>
): Promise<void> {
  const nextStage = patch.growthStage ?? crop.growthStage;
  const nextStatus =
    patch.status ?? (nextStage === "Harvested" ? "harvested" : crop.status);

  try {
    await updateDoc(doc(db, "farmer_crops", crop.id), {
      cropName: sanitizeText(patch.cropName ?? crop.cropName, 140),
      variety: sanitizeText(patch.variety ?? crop.variety, 140),
      areaAcres: Math.max(0.01, Math.min(100000, Number(patch.areaAcres ?? crop.areaAcres) || 1)),
      plantingDate: sanitizeText(patch.plantingDate ?? crop.plantingDate, 32),
      growthStage: sanitizeText(nextStage, 80),
      expectedHarvestDate: sanitizeText(patch.expectedHarvestDate ?? crop.expectedHarvestDate, 32),
      status: nextStatus,
      soilType: sanitizeText(patch.soilType ?? crop.soilType, 100),
      irrigationType: sanitizeText(patch.irrigationType ?? crop.irrigationType, 120),
      notes: sanitizeText(patch.notes ?? crop.notes, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `farmer_crops/${crop.id}`);
  }
}

export async function deleteFarmerCropFromFirebase(
  cropId: string,
  linkedImages: CropImageRecord[] = []
): Promise<void> {
  for (const img of linkedImages) {
    await deleteCropImageFromFirebase(img).catch(() => {});
  }
  try {
    await deleteDoc(doc(db, "farmer_crops", cropId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `farmer_crops/${cropId}`);
  }
}

export function subscribeFarmerCropImages(
  ownerUid: string,
  onData: (images: CropImageRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "crop_images"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            farmerCropId: String(raw.farmerCropId || ""),
            cropName: String(raw.cropName || ""),
            storagePath: String(raw.storagePath || ""),
            downloadUrl: String(raw.downloadUrl || ""),
            fileName: String(raw.fileName || ""),
            caption: String(raw.caption || ""),
            visibility: raw.visibility === "public" ? "public" : "private",
            createdAt: timestampToIso(raw.createdAt),
          } satisfies CropImageRecord;
        })
        .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "crop_images", onError)
  );
}

export async function uploadFarmerCropPhotosInFirebase(params: {
  farmerCropId: string;
  cropName: string;
  files: File[];
  caption?: string;
}): Promise<CropImageRecord[]> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to upload crop photographs.");

  const uploaded: CropImageRecord[] = [];
  for (const file of params.files) {
    if (!file.type.startsWith("image/")) {
      throw new Error(`"${file.name}" is not a supported image format.`);
    }
    if (file.size > 10 * 1024 * 1024) {
      throw new Error(`"${file.name}" exceeds the 10 MB photo size limit.`);
    }

    const safeName = sanitizeSafeFileName(file.name);
    const storagePath = `farmer-crops/${uid}/${Date.now()}_${safeName}`;
    const sRef = ref(storage, storagePath);
    await uploadBytes(sRef, file, { contentType: file.type || "image/jpeg" });
    const downloadUrl = await getDownloadURL(sRef);

    const imageId = makeSafeId("cimg");
    try {
      await setDoc(doc(db, "crop_images", imageId), {
        id: imageId,
        ownerUid: uid,
        farmerCropId: sanitizeText(params.farmerCropId, 128),
        cropName: sanitizeText(params.cropName, 140),
        storagePath: sanitizeText(storagePath, 400),
        downloadUrl: sanitizeText(downloadUrl, 1500),
        fileName: sanitizeText(file.name, 240),
        caption: sanitizeText(params.caption || "", 400),
        visibility: "private",
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `crop_images/${imageId}`);
    }

    uploaded.push({
      id: imageId,
      ownerUid: uid,
      farmerCropId: params.farmerCropId,
      cropName: params.cropName,
      storagePath,
      downloadUrl,
      fileName: file.name,
      caption: params.caption || "",
      visibility: "private",
      createdAt: new Date().toISOString(),
    });
  }
  return uploaded;
}

export async function deleteCropImageFromFirebase(image: CropImageRecord): Promise<void> {
  if (image.storagePath) {
    try {
      await deleteObject(ref(storage, image.storagePath));
    } catch {
      // ignore if storage file already absent
    }
  }
  try {
    await deleteDoc(doc(db, "crop_images", image.id));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `crop_images/${image.id}`);
  }
}

// ---------------------------------------------------------------------------
// CROP CATALOG & STATE/DISTRICT RECOMMENDATIONS
// ---------------------------------------------------------------------------

export function subscribeCropCatalog(
  onData: (items: CropCatalogItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "crop_catalog"),
    (snap) => {
      const now = new Date().toISOString();
      const allFallback = [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS].map((c) => ({
        ...c,
        updatedAt: now,
      }));
      if (snap.empty) {
        onData(allFallback);
        return;
      }
      const list: CropCatalogItem[] = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            cropName: String(raw.cropName || ""),
            scientificName: String(raw.scientificName || ""),
            category: String(raw.category || "Cereal"),
            imageUrl: String(raw.imageUrl || ""),
            suitableSeasons: Array.isArray(raw.suitableSeasons)
              ? raw.suitableSeasons.map(String)
              : ["Kharif"],
            soilRequirements: String(raw.soilRequirements || ""),
            waterRequirements: String(raw.waterRequirements || ""),
            rainfallRange: raw.rainfallRange ? String(raw.rainfallRange) : undefined,
            temperatureRange: raw.temperatureRange ? String(raw.temperatureRange) : undefined,
            sowingMonths: raw.sowingMonths ? String(raw.sowingMonths) : undefined,
            harvestMonths: raw.harvestMonths ? String(raw.harvestMonths) : undefined,
            growingDurationDays: Number(raw.growingDurationDays) || 110,
            cultivationGuidance: String(raw.cultivationGuidance || ""),
            fertilizerGuidance: String(raw.fertilizerGuidance || ""),
            officialResourceName: String(raw.officialResourceName || ""),
            officialResourceUrl: String(raw.officialResourceUrl || ""),
            officialSource: raw.officialSource ? String(raw.officialSource) : undefined,
            lastVerifiedDate: raw.lastVerifiedDate ? String(raw.lastVerifiedDate) : undefined,
            status: (raw.status as CropCatalogItem["status"]) || "published",
            localNames:
              raw.localNames && typeof raw.localNames === "object"
                ? (raw.localNames as Record<string, string>)
                : undefined,
            climateNotes: String(raw.climateNotes || ""),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies CropCatalogItem;
        })
        .sort((a, b) => a.cropName.localeCompare(b.cropName));
      // Append any curated calendar crops not yet added to Firestore so all 20 crops remain discoverable
      for (const fallback of allFallback) {
        if (!list.some((item) => item.id === fallback.id)) {
          list.push(fallback);
        }
      }
      onData(list.sort((a, b) => a.cropName.localeCompare(b.cropName)));
    },
    (err) => handleSnapErr(err, OperationType.LIST, "crop_catalog", onError)
  );
}

export function subscribeCropRecommendations(
  onData: (rules: CropRecommendationRule[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "crop_recommendations"),
    (snap) => {
      if (snap.empty) {
        const now = new Date().toISOString();
        onData(CURATED_CROP_RECOMMENDATIONS.map((r) => ({ ...r, updatedAt: now })));
        return;
      }
      const rows = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          cropId: String(raw.cropId || ""),
          cropName: String(raw.cropName || ""),
          state: String(raw.state || ""),
          districts: Array.isArray(raw.districts) ? raw.districts.map(String) : [],
          agroClimaticZones: Array.isArray(raw.agroClimaticZones)
            ? raw.agroClimaticZones.map(String)
            : [],
          seasons: Array.isArray(raw.seasons) ? raw.seasons.map(String) : [],
          soilTypes: Array.isArray(raw.soilTypes) ? raw.soilTypes.map(String) : [],
          waterAvailability: Array.isArray(raw.waterAvailability)
            ? raw.waterAvailability.map(String)
            : [],
          minRainfallMm: Number(raw.minRainfallMm) || 0,
          maxRainfallMm: Number(raw.maxRainfallMm) || 4000,
          suitabilitySummary: String(raw.suitabilitySummary || ""),
          districtSpecificNote: String(raw.districtSpecificNote || ""),
          priorityWeight: Number(raw.priorityWeight) || 75,
          updatedAt: timestampToIso(raw.updatedAt),
        } satisfies CropRecommendationRule;
      });
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "crop_recommendations", onError)
  );
}

export async function saveCropCatalogItemInFirebase(params: {
  item: Omit<CropCatalogItem, "updatedAt">;
  imageFile?: File | null;
  actor: AuthUser;
}): Promise<void> {
  let imageUrl = params.item.imageUrl || "";
  if (params.imageFile) {
    const safeName = sanitizeSafeFileName(params.imageFile.name);
    const sRef = ref(storage, `crop-images/${Date.now()}_${safeName}`);
    await uploadBytes(sRef, params.imageFile, {
      contentType: params.imageFile.type || "image/jpeg",
    });
    imageUrl = await getDownloadURL(sRef);
  }

  const id = params.item.id || makeSafeId("cat-crop");
  const cleanPayload: Record<string, unknown> = {
    id,
    cropName: sanitizeText(params.item.cropName, 140),
    scientificName: sanitizeText(params.item.scientificName, 160),
    category: sanitizeText(params.item.category || "Cereal", 100),
    imageUrl: sanitizeText(imageUrl, 1500),
    suitableSeasons: params.item.suitableSeasons.slice(0, 10),
    soilRequirements: sanitizeText(params.item.soilRequirements, 600),
    waterRequirements: sanitizeText(params.item.waterRequirements, 600),
    growingDurationDays: Math.min(1000, Math.max(1, Number(params.item.growingDurationDays) || 110)),
    cultivationGuidance: sanitizeText(params.item.cultivationGuidance, 1500),
    fertilizerGuidance: sanitizeText(params.item.fertilizerGuidance, 600),
    officialResourceName: sanitizeText(params.item.officialResourceName, 200),
    officialResourceUrl: sanitizeHttpUrl(params.item.officialResourceUrl),
    officialSource: sanitizeText(params.item.officialSource || params.item.officialResourceName || "", 300),
    lastVerifiedDate: sanitizeText(
      params.item.lastVerifiedDate || new Date().toISOString().slice(0, 10),
      40
    ),
    status: params.item.status || "published",
    climateNotes: sanitizeText(params.item.climateNotes, 600),
    updatedAt: serverTimestamp(),
  };
  if (params.item.localNames) cleanPayload.localNames = params.item.localNames;
  if (params.item.rainfallRange) cleanPayload.rainfallRange = sanitizeText(params.item.rainfallRange, 120);
  if (params.item.temperatureRange) cleanPayload.temperatureRange = sanitizeText(params.item.temperatureRange, 120);
  if (params.item.sowingMonths) cleanPayload.sowingMonths = sanitizeText(params.item.sowingMonths, 160);
  if (params.item.harvestMonths) cleanPayload.harvestMonths = sanitizeText(params.item.harvestMonths, 160);

  try {
    await setDoc(doc(db, "crop_catalog", id), cleanPayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `crop_catalog/${id}`);
  }

  await logPersonalizedAdminActivity(
    params.actor.email,
    "crop_catalog.saved",
    "crop_catalog",
    id,
    `Saved crop catalog entry "${params.item.cropName}"`
  );
}

export async function deleteCropCatalogItemInFirebase(
  cropId: string,
  actor: AuthUser
): Promise<void> {
  try {
    await deleteDoc(doc(db, "crop_catalog", cropId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `crop_catalog/${cropId}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "crop_catalog.deleted",
    "crop_catalog",
    cropId,
    `Deleted crop catalog entry ${cropId}`
  );
}

export async function saveCropRecommendationRuleInFirebase(
  rule: Omit<CropRecommendationRule, "updatedAt">,
  actor: AuthUser
): Promise<void> {
  const id = rule.id || makeSafeId("rec");
  try {
    await setDoc(doc(db, "crop_recommendations", id), {
      id,
      cropId: sanitizeText(rule.cropId, 128),
      cropName: sanitizeText(rule.cropName, 140),
      state: sanitizeText(rule.state, 100),
      districts: rule.districts.slice(0, 40),
      agroClimaticZones: rule.agroClimaticZones.slice(0, 20),
      seasons: rule.seasons.slice(0, 10),
      soilTypes: rule.soilTypes.slice(0, 20),
      waterAvailability: rule.waterAvailability.slice(0, 20),
      minRainfallMm: Math.max(0, Number(rule.minRainfallMm) || 0),
      maxRainfallMm: Math.max(0, Number(rule.maxRainfallMm) || 3500),
      suitabilitySummary: sanitizeText(rule.suitabilitySummary, 1000),
      districtSpecificNote: sanitizeText(rule.districtSpecificNote, 600),
      priorityWeight: Math.max(0, Math.min(100, Number(rule.priorityWeight) || 80)),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `crop_recommendations/${id}`);
  }

  await logPersonalizedAdminActivity(
    actor.email,
    "crop_recommendation.saved",
    "crop_recommendations",
    id,
    `Mapped ${rule.cropName} for ${rule.state} (${rule.districts.slice(0, 3).join(", ")})`
  );
}

export async function deleteCropRecommendationRuleInFirebase(
  ruleId: string,
  actor: AuthUser
): Promise<void> {
  try {
    await deleteDoc(doc(db, "crop_recommendations", ruleId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `crop_recommendations/${ruleId}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "crop_recommendation.deleted",
    "crop_recommendations",
    ruleId,
    `Removed crop recommendation mapping ${ruleId}`
  );
}

// ---------------------------------------------------------------------------
// SCHEME ELIGIBILITY RULES, FARMER MATCHES & NOTIFICATIONS
// ---------------------------------------------------------------------------

export function subscribeSchemeEligibilityRules(
  onData: (rules: SchemeEligibilityRule[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "scheme_eligibility"),
    (snap) => {
      if (snap.empty) {
        const now = new Date().toISOString();
        onData(CURATED_SCHEME_ELIGIBILITY.map((r) => ({ ...r, updatedAt: now })));
        return;
      }
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            schemeId: String(raw.schemeId || ""),
            schemeTitle: String(raw.schemeTitle || ""),
            applicableStates: Array.isArray(raw.applicableStates)
              ? raw.applicableStates.map(String)
              : ["All India"],
            applicableDistricts: Array.isArray(raw.applicableDistricts)
              ? raw.applicableDistricts.map(String)
              : [],
            minLandAcres: Number(raw.minLandAcres) || 0,
            maxLandAcres: Number(raw.maxLandAcres) || 500,
            eligibleCrops: Array.isArray(raw.eligibleCrops) ? raw.eligibleCrops.map(String) : [],
            farmerCategories: Array.isArray(raw.farmerCategories)
              ? raw.farmerCategories.map(String)
              : [],
            maxAnnualIncomeInr: Number(raw.maxAnnualIncomeInr) || 0,
            requiresIrrigation:
              raw.requiresIrrigation === "yes" || raw.requiresIrrigation === "no"
                ? raw.requiresIrrigation
                : "any",
            notes: String(raw.notes || ""),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies SchemeEligibilityRule;
        })
      );
    },
    (err) => handleSnapErr(err, OperationType.LIST, "scheme_eligibility", onError)
  );
}

export async function saveSchemeEligibilityRuleInFirebase(
  rule: Omit<SchemeEligibilityRule, "updatedAt">,
  actor: AuthUser
): Promise<void> {
  const id = rule.id || `elig-${rule.schemeId}`;
  try {
    await setDoc(doc(db, "scheme_eligibility", id), {
      id,
      schemeId: sanitizeText(rule.schemeId, 128),
      schemeTitle: sanitizeText(rule.schemeTitle, 200),
      applicableStates: rule.applicableStates.slice(0, 40),
      applicableDistricts: rule.applicableDistricts.slice(0, 60),
      minLandAcres: Math.max(0, Number(rule.minLandAcres) || 0),
      maxLandAcres: Math.max(0, Number(rule.maxLandAcres) || 500),
      eligibleCrops: rule.eligibleCrops.slice(0, 30),
      farmerCategories: rule.farmerCategories.slice(0, 15),
      maxAnnualIncomeInr: Math.max(0, Number(rule.maxAnnualIncomeInr) || 0),
      requiresIrrigation: rule.requiresIrrigation || "any",
      notes: sanitizeText(rule.notes, 600),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `scheme_eligibility/${id}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "scheme_eligibility.saved",
    "scheme_eligibility",
    id,
    `Updated eligibility criteria for "${rule.schemeTitle}"`
  );
}

export async function saveFarmerSchemeMatchesInFirebase(
  uid: string,
  matches: Array<{
    schemeId: string;
    schemeTitle: string;
    status: FarmerSchemeMatch["status"];
    reasons: string[];
  }>
): Promise<void> {
  if (!uid || !auth.currentUser?.emailVerified) return;
  await Promise.all(
    matches.slice(0, 25).map(async (m) => {
      const cleanSchemeId = m.schemeId.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 48);
      const id = `match-${uid.slice(0, 28)}-${cleanSchemeId}`;
      try {
        await setDoc(doc(db, "farmer_scheme_matches", id), {
          id,
          ownerUid: uid,
          schemeId: sanitizeText(m.schemeId, 128),
          schemeTitle: sanitizeText(m.schemeTitle, 200),
          status: m.status,
          reasons: m.reasons.map((r) => sanitizeText(r, 240)).slice(0, 15),
          evaluatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `farmer_scheme_matches/${id}`);
      }
    })
  );
}

export function subscribeFarmerSchemeMatches(
  ownerUid: string,
  onData: (matches: FarmerSchemeMatch[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "farmer_scheme_matches"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      onData(
        snap.docs.map((d) => {
          const raw = d.data();
          const rawStatus = String(raw.status || "");
          const normalizedStatus: FarmerSchemeMatch["status"] =
            rawStatus === "partially_eligible"
              ? "likely_eligible"
              : (rawStatus as FarmerSchemeMatch["status"]) || "verification_required";
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            schemeId: String(raw.schemeId || ""),
            schemeTitle: String(raw.schemeTitle || ""),
            status: normalizedStatus,
            reasons: Array.isArray(raw.reasons) ? raw.reasons.map(String) : [],
            evaluatedAt: timestampToIso(raw.evaluatedAt),
          };
        })
      );
    },
    (err) => handleSnapErr(err, OperationType.LIST, "farmer_scheme_matches", onError)
  );
}

export function subscribeNotifications(
  uid: string | null,
  farmerState: string,
  farmerDistrict: string,
  onData: (items: NotificationItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let broadcastRows: NotificationItem[] = [];
  let personalRows: NotificationItem[] = [];

  const emit = () => {
    const merged = [...personalRows, ...broadcastRows].filter((item) => {
      if (item.targetUid && item.targetUid !== "all" && item.targetUid !== uid) {
        return false;
      }
      const stateOk =
        !farmerState ||
        item.targetState === "All" ||
        item.targetState.toLowerCase() === farmerState.toLowerCase();
      const districtOk =
        !farmerDistrict ||
        item.targetDistrict === "All" ||
        item.targetDistrict.toLowerCase() === farmerDistrict.toLowerCase();
      return stateOk && districtOk;
    });

    if (merged.length === 0) {
      const now = new Date().toISOString();
      onData(
        INITIAL_NOTIFICATIONS.filter(
          (n) =>
            n.targetState === "All" ||
            !farmerState ||
            n.targetState.toLowerCase() === farmerState.toLowerCase()
        ).map((n) => ({ ...n, createdAt: now }))
      );
      return;
    }

    merged.sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));
    onData(merged);
  };

  const mapDoc = (raw: Record<string, unknown>, id: string): NotificationItem => ({
    id: String(raw.id || id),
    targetUid: String(raw.targetUid || "all"),
    targetState: String(raw.targetState || "All"),
    targetDistrict: String(raw.targetDistrict || "All"),
    title: String(raw.title || ""),
    message: String(raw.message || ""),
    category: (raw.category as NotificationItem["category"]) || "crop_advisory",
    actionPath: String(raw.actionPath || "/"),
    readByUids: Array.isArray(raw.readByUids) ? raw.readByUids.map(String) : [],
    createdAt: timestampToIso(raw.createdAt),
  });

  const unsubAll = onSnapshot(
    query(collection(db, "notifications"), where("targetUid", "==", "all")),
    (snap) => {
      broadcastRows = snap.docs.map((d) => mapDoc(d.data(), d.id));
      emit();
    },
    (err) => handleSnapErr(err, OperationType.LIST, "notifications", onError)
  );

  let unsubPersonal: Unsubscribe | null = null;
  if (uid && auth.currentUser?.emailVerified) {
    unsubPersonal = onSnapshot(
      query(collection(db, "notifications"), where("targetUid", "==", uid)),
      (snap) => {
        personalRows = snap.docs.map((d) => mapDoc(d.data(), d.id));
        emit();
      },
      (err) => handleSnapErr(err, OperationType.LIST, "notifications", onError)
    );
  }

  return () => {
    unsubAll();
    if (unsubPersonal) unsubPersonal();
  };
}

export async function markNotificationReadInFirebase(
  notif: NotificationItem,
  uid: string
): Promise<void> {
  if (!uid || !auth.currentUser?.emailVerified) return;
  if (notif.readByUids.includes(uid)) return;
  const nextRead = [...notif.readByUids, uid].slice(0, 500);
  try {
    await updateDoc(doc(db, "notifications", notif.id), {
      readByUids: nextRead,
    });
  } catch {
    // fallback if notification came from local curated template before seeding
  }
}

export async function createNotificationInFirebase(
  payload: {
    targetState: string;
    targetDistrict: string;
    title: string;
    message: string;
    category: NotificationItem["category"];
    actionPath: string;
  },
  actor: AuthUser
): Promise<void> {
  const id = makeSafeId("notif");
  try {
    await setDoc(doc(db, "notifications", id), {
      id,
      targetUid: "all",
      targetState: sanitizeText(payload.targetState || "All", 100),
      targetDistrict: sanitizeText(payload.targetDistrict || "All", 100),
      title: sanitizeText(payload.title, 180),
      message: sanitizeText(payload.message, 1000),
      category: payload.category || "crop_advisory",
      actionPath: sanitizeText(payload.actionPath || "/", 160),
      readByUids: [],
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `notifications/${id}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "notification.published",
    "notifications",
    id,
    `Published "${payload.title}" for ${payload.targetState}`
  );
}

export async function updateDatasetVerificationStatusInFirebase(
  datasetId: string,
  status: "parsed_ready_for_ml" | "verified" | "failed",
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "datasets", datasetId), {
      processingStatus: status,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `datasets/${datasetId}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "dataset.status_updated",
    "dataset",
    datasetId,
    `Marked dataset ${datasetId} as ${status}`
  );
}

export async function bulkImportJsonRowsToCollection(params: {
  target:
    | "crop_catalog"
    | "crop_recommendations"
    | "schemes"
    | "state_crop_mapping"
    | "district_crop_mapping"
    | "crop_calendar_templates";
  rows: Array<Record<string, unknown>>;
  actor: AuthUser;
}): Promise<number> {
  let imported = 0;
  for (const row of params.rows.slice(0, 50)) {
    if (params.target === "crop_catalog") {
      const cropName = sanitizeText(row.cropName || row.crop_name || row.name, 140);
      if (!cropName) continue;
      const id = sanitizeText(row.id, 128).replace(/[^a-zA-Z0-9_-]/g, "-") || makeSafeId("cat-crop");
      await saveCropCatalogItemInFirebase({
        item: {
          id,
          cropName,
          scientificName: sanitizeText(row.scientificName || row.scientific_name || "", 160),
          category: sanitizeText(row.category || "Cereal", 100),
          imageUrl: sanitizeHttpUrl(row.imageUrl) || "/src/assets/images/hero_marutham_field_1796187732251.jpg",
          suitableSeasons: Array.isArray(row.suitableSeasons)
            ? row.suitableSeasons.map(String)
            : String(row.suitableSeasons || row.season || "Kharif")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
          soilRequirements: sanitizeText(row.soilRequirements || row.soilType || "Well-drained loamy soil", 600),
          waterRequirements: sanitizeText(row.waterRequirements || row.waterRequirement || "Moderate", 600),
          rainfallRange: sanitizeText(row.rainfallRange || "", 120),
          temperatureRange: sanitizeText(row.temperatureRange || "", 120),
          sowingMonths: sanitizeText(row.sowingMonths || "", 160),
          harvestMonths: sanitizeText(row.harvestMonths || "", 160),
          growingDurationDays: Number(row.growingDurationDays || row.durationDays) || 110,
          cultivationGuidance: sanitizeText(row.cultivationGuidance || row.sowingGuide || "Follow regional agricultural university spacing.", 1500),
          fertilizerGuidance: sanitizeText(row.fertilizerGuidance || row.recommendedFertilizer || "Soil-test guided NPK", 600),
          officialResourceName: sanitizeText(row.officialResourceName || "ICAR / State Agriculture Department", 200),
          officialResourceUrl: sanitizeHttpUrl(row.officialResourceUrl || ""),
          officialSource: sanitizeText(row.officialSource || "ICAR / State Agriculture Department", 300),
          lastVerifiedDate: sanitizeText(row.lastVerifiedDate || new Date().toISOString().slice(0, 10), 40),
          status:
            row.status === "draft" || row.status === "approved" || row.status === "archived"
              ? row.status
              : "published",
          climateNotes: sanitizeText(row.climateNotes || "", 600),
        },
        actor: params.actor,
      });
      imported++;
    } else if (params.target === "crop_recommendations") {
      const cropName = sanitizeText(row.cropName || row.crop_name, 140);
      const state = sanitizeText(row.state, 100);
      if (!cropName || !state) continue;
      const id = sanitizeText(row.id, 128).replace(/[^a-zA-Z0-9_-]/g, "-") || makeSafeId("rec");
      await saveCropRecommendationRuleInFirebase(
        {
          id,
          cropId: sanitizeText(row.cropId || `cat-crop-${cropName.toLowerCase().replace(/[^a-z0-9]/g, "-")}`, 128),
          cropName,
          state,
          districts: Array.isArray(row.districts)
            ? row.districts.map(String)
            : String(row.districts || "")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
          agroClimaticZones: Array.isArray(row.agroClimaticZones)
            ? row.agroClimaticZones.map(String)
            : [],
          seasons: Array.isArray(row.seasons)
            ? row.seasons.map(String)
            : String(row.seasons || row.season || "Kharif")
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
          soilTypes: Array.isArray(row.soilTypes)
            ? row.soilTypes.map(String)
            : ["Not Sure / Prefer Not to Specify"],
          waterAvailability: Array.isArray(row.waterAvailability)
            ? row.waterAvailability.map(String)
            : ["Mixed (Rainfed + Supplemental Borewell)"],
          minRainfallMm: Number(row.minRainfallMm) || 400,
          maxRainfallMm: Number(row.maxRainfallMm) || 3000,
          suitabilitySummary: sanitizeText(row.suitabilitySummary || `Regional recommendation for ${cropName} in ${state}.`, 1000),
          districtSpecificNote: sanitizeText(row.districtSpecificNote || "", 600),
          priorityWeight: Number(row.priorityWeight) || 85,
        },
        params.actor
      );
      imported++;
    } else if (params.target === "schemes") {
      const title = sanitizeText(row.title || row.schemeName, 200);
      if (!title) continue;
      const id = sanitizeText(row.id, 128).replace(/[^a-zA-Z0-9_-]/g, "-") || makeSafeId("sch");
      await setDoc(doc(db, "schemes", id), {
        id,
        title,
        ministryOrState: sanitizeText(row.ministryOrState || row.department || "Department of Agriculture", 200),
        department: sanitizeText(row.department || row.ministryOrState || "Department of Agriculture", 220),
        level: row.level === "State" || row.level === "District" ? row.level : "Central",
        stateApplicability: sanitizeText(row.stateApplicability || "All India", 200),
        districtApplicability: Array.isArray(row.districtApplicability)
          ? row.districtApplicability.map(String)
          : [],
        category: sanitizeText(row.category || "Financial Assistance", 100),
        benefitSummary: sanitizeText(row.benefitSummary || row.benefits || row.description || "Verified farmer support scheme.", 1500),
        eligibility: sanitizeText(row.eligibility || "Refer to official guidelines.", 1500),
        applicationProcedure: sanitizeText(row.applicationProcedure || "Apply through official portal or local Krishi Kendra.", 1500),
        documentsRequired: Array.isArray(row.documentsRequired)
          ? row.documentsRequired.map(String)
          : ["Aadhaar Card", "Land Record"],
        officialUrl: sanitizeHttpUrl(row.officialUrl || ""),
        documentStoragePath: "",
        documentFileName: "",
        documentDownloadUrl: "",
        deadline: sanitizeText(row.deadline || "Check official notification", 140),
        lastVerifiedDate: sanitizeText(row.lastVerifiedDate || new Date().toISOString().slice(0, 10), 40),
        verificationStatus: row.verificationStatus === "verified" ? "verified" : "district_unverified",
        isActive: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      imported++;
    } else if (params.target === "state_crop_mapping") {
      const state = sanitizeText(row.state, 100);
      if (!state) continue;
      const id =
        sanitizeText(row.id, 128).replace(/[^a-zA-Z0-9_-]/g, "-") ||
        `state-map-${state.toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
      await setDoc(doc(db, "state_crop_mapping", id), {
        id,
        state,
        crops: Array.isArray(row.crops)
          ? row.crops.map(String)
          : String(row.crops || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
        seasonsSummary: sanitizeText(row.seasonsSummary || "Kharif & Rabi cropping seasons", 600),
        agroClimaticSummary: sanitizeText(row.agroClimaticSummary || `${state} regional agricultural zones.`, 800),
        officialSource: sanitizeText(row.officialSource || "State Agriculture Dept. / ICAR", 300),
        lastVerifiedDate: sanitizeText(row.lastVerifiedDate || new Date().toISOString().slice(0, 10), 40),
        updatedAt: serverTimestamp(),
      });
      imported++;
    } else if (params.target === "district_crop_mapping") {
      const state = sanitizeText(row.state, 100);
      const district = sanitizeText(row.district, 100);
      if (!state || !district) continue;
      const id = sanitizeText(row.id, 128).replace(/[^a-zA-Z0-9_-]/g, "-") || makeSafeId("dist-map");
      await setDoc(doc(db, "district_crop_mapping", id), {
        id,
        state,
        district,
        agroClimaticZone: sanitizeText(row.agroClimaticZone || `${district} Agro-Climatic Zone`, 200),
        suitableCrops: Array.isArray(row.suitableCrops)
          ? row.suitableCrops.map(String)
          : String(row.suitableCrops || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
        excludedOrLimitedCrops: Array.isArray(row.excludedOrLimitedCrops)
          ? row.excludedOrLimitedCrops.map(String)
          : String(row.excludedOrLimitedCrops || "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
        preferredSeasons: Array.isArray(row.preferredSeasons)
          ? row.preferredSeasons.map(String)
          : ["Kharif", "Rabi"],
        sowingWindowNotes: sanitizeText(row.sowingWindowNotes || "", 600),
        soilAndIrrigationNotes: sanitizeText(row.soilAndIrrigationNotes || "", 600),
        officialSource: sanitizeText(row.officialSource || "District KVK / State Agriculture University", 300),
        lastVerifiedDate: sanitizeText(row.lastVerifiedDate || new Date().toISOString().slice(0, 10), 40),
        updatedAt: serverTimestamp(),
      });
      imported++;
    } else if (params.target === "crop_calendar_templates") {
      const cropName = sanitizeText(row.cropName || row.crop_name, 140);
      if (!cropName) continue;
      const id = sanitizeText(row.id, 128).replace(/[^a-zA-Z0-9_-]/g, "-") || makeSafeId("tpl");
      const fallbackSteps = CROP_CALENDAR_TEMPLATES[0].steps;
      const rawSteps = Array.isArray(row.steps) && row.steps.length > 0 ? row.steps : fallbackSteps;
      await setDoc(doc(db, "crop_calendar_templates", id), {
        id,
        cropId: sanitizeText(row.cropId || `cat-crop-${cropName.toLowerCase().replace(/[^a-z0-9]/g, "-")}`, 128),
        cropName,
        applicableStates: Array.isArray(row.applicableStates)
          ? row.applicableStates.map(String)
          : ["All India"],
        applicableDistricts: Array.isArray(row.applicableDistricts)
          ? row.applicableDistricts.map(String)
          : [],
        season: sanitizeText(row.season || "Kharif", 80),
        durationDays: Math.min(1000, Math.max(1, Number(row.durationDays) || 120)),
        steps: rawSteps.slice(0, 40),
        officialSource: sanitizeText(row.officialSource || "ICAR / SAU Package of Practices", 300),
        lastVerifiedDate: sanitizeText(row.lastVerifiedDate || new Date().toISOString().slice(0, 10), 40),
        status:
          row.status === "draft" || row.status === "approved" || row.status === "archived"
            ? row.status
            : "published",
        updatedAt: serverTimestamp(),
      });
      imported++;
    }
  }
  return imported;
}
