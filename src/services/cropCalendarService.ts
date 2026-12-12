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
import { safeRandomId } from "../utils/runtimeHelpers";
import {
  ADDITIONAL_CALENDAR_CROPS,
  ALL_STATE_CROP_MAPPINGS,
  CROP_CALENDAR_TEMPLATES,
  DISTRICT_CROP_MAPPINGS,
} from "../data/cropCalendarCatalog";
import { CURATED_CROP_CATALOG } from "../data/curatedAgriCatalog";
import { findDistrictGeo } from "../data/indiaLocations";
import type {
  AuthUser,
  CropActivityRecord,
  CropCalendarTemplate,
  CropCatalogStatus,
  CropGrowthStage,
  CropHistoryRecord,
  DistrictCropMapping,
  FarmerCropRecord,
  FarmerReminderRecord,
  StateCropMapping,
  WeatherRecord,
} from "../types/marutham";
import {
  buildScheduleForCrop,
  generateRemindersFromActivities,
  getTodayIsoDate,
} from "./calendarScheduleEngine";
import {
  auth,
  db,
  handleFirestoreError,
  hasFirebaseSessionForUid,
  OperationType,
  sanitizeText,
  timestampToIso,
} from "./firebase";
import { notifyFarmersOnAdminContentChange } from "./notificationService";
import { logPersonalizedAdminActivity } from "./personalizedFirestoreService";

function makeSafeId(prefix: string): string {
  return safeRandomId(prefix);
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

let calendarSeedInFlight: Promise<void> | null = null;

export async function ensureCropCalendarCatalogSeeded(isAdminActor = false): Promise<void> {
  if (!isAdminActor) return;
  if (calendarSeedInFlight) return calendarSeedInFlight;
  calendarSeedInFlight = (async () => {
    try {
      // Ensure all 20 curated crops (13 + 7 calendar crops) exist in crop_catalog
      await Promise.all(
        [...CURATED_CROP_CATALOG, ...ADDITIONAL_CALENDAR_CROPS].map(async (crop) => {
          const refDoc = doc(db, "crop_catalog", crop.id);
          const snap = await getDoc(refDoc);
          if (!snap.exists()) {
            await setDoc(refDoc, {
              ...crop,
              updatedAt: serverTimestamp(),
            });
          }
        })
      );

      const stateSnap = await getDocs(query(collection(db, "state_crop_mapping"), limit(1)));
      if (stateSnap.empty) {
        await Promise.all(
          ALL_STATE_CROP_MAPPINGS.map((st) =>
            setDoc(doc(db, "state_crop_mapping", st.id), {
              ...st,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const distSnap = await getDocs(query(collection(db, "district_crop_mapping"), limit(1)));
      if (distSnap.empty) {
        await Promise.all(
          DISTRICT_CROP_MAPPINGS.map((d) =>
            setDoc(doc(db, "district_crop_mapping", d.id), {
              ...d,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }

      const tplSnap = await getDocs(query(collection(db, "crop_calendar_templates"), limit(1)));
      if (tplSnap.empty) {
        await Promise.all(
          CROP_CALENDAR_TEMPLATES.map((tpl) =>
            setDoc(doc(db, "crop_calendar_templates", tpl.id), {
              ...tpl,
              updatedAt: serverTimestamp(),
            })
          )
        );
      }
    } catch (err) {
      console.warn("Calendar catalog seeding skipped:", err);
    } finally {
      calendarSeedInFlight = null;
    }
  })();
  return calendarSeedInFlight;
}

// ---------------------------------------------------------------------------
// REAL-TIME REFERENCE SUBSCRIPTIONS (State, District, Calendar Templates)
// ---------------------------------------------------------------------------

export function subscribeStateCropMappings(
  onData: (rows: StateCropMapping[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "state_crop_mapping"),
    (snap) => {
      if (snap.empty) {
        const now = new Date().toISOString();
        onData(ALL_STATE_CROP_MAPPINGS.map((s) => ({ ...s, updatedAt: now })));
        return;
      }
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            state: String(raw.state || ""),
            crops: Array.isArray(raw.crops) ? raw.crops.map(String) : [],
            seasonsSummary: String(raw.seasonsSummary || ""),
            agroClimaticSummary: String(raw.agroClimaticSummary || ""),
            officialSource: String(raw.officialSource || ""),
            lastVerifiedDate: String(raw.lastVerifiedDate || ""),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies StateCropMapping;
        })
        .sort((a, b) => a.state.localeCompare(b.state));
      onData(list);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "state_crop_mapping", onError)
  );
}

export function subscribeDistrictCropMappings(
  onData: (rows: DistrictCropMapping[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "district_crop_mapping"),
    (snap) => {
      if (snap.empty) {
        const now = new Date().toISOString();
        onData(DISTRICT_CROP_MAPPINGS.map((d) => ({ ...d, updatedAt: now })));
        return;
      }
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            agroClimaticZone: String(raw.agroClimaticZone || ""),
            suitableCrops: Array.isArray(raw.suitableCrops) ? raw.suitableCrops.map(String) : [],
            excludedOrLimitedCrops: Array.isArray(raw.excludedOrLimitedCrops)
              ? raw.excludedOrLimitedCrops.map(String)
              : [],
            preferredSeasons: Array.isArray(raw.preferredSeasons)
              ? raw.preferredSeasons.map(String)
              : [],
            sowingWindowNotes: String(raw.sowingWindowNotes || ""),
            soilAndIrrigationNotes: String(raw.soilAndIrrigationNotes || ""),
            officialSource: String(raw.officialSource || ""),
            lastVerifiedDate: String(raw.lastVerifiedDate || ""),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies DistrictCropMapping;
        })
        .sort((a, b) => `${a.state}-${a.district}`.localeCompare(`${b.state}-${b.district}`));
      onData(list);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "district_crop_mapping", onError)
  );
}

export function subscribeCropCalendarTemplates(
  onData: (rows: CropCalendarTemplate[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    collection(db, "crop_calendar_templates"),
    (snap) => {
      if (snap.empty) {
        const now = new Date().toISOString();
        onData(CROP_CALENDAR_TEMPLATES.map((t) => ({ ...t, updatedAt: now })));
        return;
      }
      const list = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            cropId: String(raw.cropId || ""),
            cropName: String(raw.cropName || ""),
            applicableStates: Array.isArray(raw.applicableStates)
              ? raw.applicableStates.map(String)
              : [],
            applicableDistricts: Array.isArray(raw.applicableDistricts)
              ? raw.applicableDistricts.map(String)
              : [],
            season: String(raw.season || "Kharif"),
            durationDays: Number(raw.durationDays) || 120,
            steps: Array.isArray(raw.steps) ? raw.steps : [],
            officialSource: String(raw.officialSource || ""),
            lastVerifiedDate: String(raw.lastVerifiedDate || ""),
            status: (raw.status as CropCatalogStatus) || "published",
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies CropCalendarTemplate;
        })
        .sort((a, b) => a.cropName.localeCompare(b.cropName));
      onData(list);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "crop_calendar_templates", onError)
  );
}

// ---------------------------------------------------------------------------
// REAL-TIME FARMER CALENDAR ACTIVITIES, REMINDERS, WEATHER & HISTORY
// (Single where("ownerUid", "==", ownerUid) + JS sort -> zero composite indexes)
// ---------------------------------------------------------------------------

export function subscribeFarmerCropActivities(
  ownerUid: string,
  onData: (rows: CropActivityRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "crop_activities"), where("ownerUid", "==", ownerUid));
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
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            activityName: String(raw.activityName || ""),
            category: raw.category || "crop_growth",
            growthStage: (raw.growthStage as CropGrowthStage) || "Vegetative",
            scheduledDate: String(raw.scheduledDate || ""),
            scheduledEndDate: String(raw.scheduledEndDate || raw.scheduledDate || ""),
            explanation: String(raw.explanation || ""),
            instructions: String(raw.instructions || ""),
            priority: raw.priority || "Medium",
            status: raw.status || "pending",
            reminderEnabled: Boolean(raw.reminderEnabled),
            weatherSensitive: Boolean(raw.weatherSensitive),
            weatherRiskType: raw.weatherRiskType || "none",
            completedAt: String(raw.completedAt || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies CropActivityRecord;
        })
        .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "crop_activities", onError)
  );
}

export function subscribeFarmerReminders(
  ownerUid: string,
  onData: (rows: FarmerReminderRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "farmer_reminders"), where("ownerUid", "==", ownerUid));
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
            activityId: String(raw.activityId || ""),
            cropName: String(raw.cropName || ""),
            reminderType: raw.reminderType || "crop_inspection",
            title: String(raw.title || ""),
            message: String(raw.message || ""),
            dueDate: String(raw.dueDate || ""),
            priority: raw.priority || "Medium",
            status: raw.status || "pending",
            snoozedUntil: String(raw.snoozedUntil || ""),
            createdAt: timestampToIso(raw.createdAt),
            updatedAt: timestampToIso(raw.updatedAt),
          } satisfies FarmerReminderRecord;
        })
        .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "farmer_reminders", onError)
  );
}

export function subscribeFarmerCropHistory(
  ownerUid: string,
  onData: (rows: CropHistoryRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "crop_history"), where("ownerUid", "==", ownerUid));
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
            variety: String(raw.variety || ""),
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            areaAcres: Number(raw.areaAcres) || 1,
            plantingDate: String(raw.plantingDate || ""),
            harvestedDate: String(raw.harvestedDate || ""),
            totalActivitiesCount: Number(raw.totalActivitiesCount) || 0,
            completedActivitiesCount: Number(raw.completedActivitiesCount) || 0,
            notes: String(raw.notes || ""),
            createdAt: timestampToIso(raw.createdAt),
          } satisfies CropHistoryRecord;
        })
        .sort((a, b) => b.harvestedDate.localeCompare(a.harvestedDate));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "crop_history", onError)
  );
}

export function subscribeFarmerWeatherRecords(
  ownerUid: string,
  onData: (rows: WeatherRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  if (!hasFirebaseSessionForUid(ownerUid)) {
    onData([]);
    return () => {};
  }
  const q = query(collection(db, "weather_records"), where("ownerUid", "==", ownerUid));
  return onSnapshot(
    q,
    (snap) => {
      const rows = snap.docs
        .map((d) => {
          const raw = d.data();
          return {
            id: String(raw.id || d.id),
            ownerUid: String(raw.ownerUid || ownerUid),
            state: String(raw.state || ""),
            district: String(raw.district || ""),
            latitude: Number(raw.latitude) || 0,
            longitude: Number(raw.longitude) || 0,
            temperatureC: Number(raw.temperatureC) || 0,
            humidityPct: Number(raw.humidityPct) || 0,
            windKmh: Number(raw.windKmh) || 0,
            rainTodayMm: Number(raw.rainTodayMm) || 0,
            rainProbTodayPct: Number(raw.rainProbTodayPct) || 0,
            rain7DayMm: Number(raw.rain7DayMm) || 0,
            advisoryAlertType: raw.advisoryAlertType || "normal",
            advisoryMessage: String(raw.advisoryMessage || ""),
            sourceName: String(raw.sourceName || "Open-Meteo Meteorological API"),
            fetchedAt: timestampToIso(raw.fetchedAt),
          } satisfies WeatherRecord;
        })
        .sort((a, b) => (b.fetchedAt > a.fetchedAt ? 1 : -1));
      onData(rows);
    },
    (err) => handleSnapErr(err, OperationType.LIST, "weather_records", onError)
  );
}

// ---------------------------------------------------------------------------
// AUTOMATIC CROP SCHEDULING & ENROLLMENT (Deterministic IDs — No Duplicates)
// ---------------------------------------------------------------------------

async function persistActivitiesAndReminders(
  activities: CropActivityRecord[],
  reminders: FarmerReminderRecord[]
): Promise<void> {
  for (const act of activities) {
    const actRef = doc(db, "crop_activities", act.id);
    const existing = await getDoc(actRef).catch(() => null);
    if (existing?.exists()) continue; // Idempotent: preserve completed/custom status if re-run
    try {
      await setDoc(actRef, {
        id: act.id,
        ownerUid: act.ownerUid,
        farmerCropId: act.farmerCropId,
        cropName: sanitizeText(act.cropName, 140),
        state: sanitizeText(act.state, 100),
        district: sanitizeText(act.district, 100),
        activityName: sanitizeText(act.activityName, 200),
        category: act.category,
        growthStage: sanitizeText(act.growthStage, 80),
        scheduledDate: sanitizeText(act.scheduledDate, 32),
        scheduledEndDate: sanitizeText(act.scheduledEndDate, 32),
        explanation: sanitizeText(act.explanation, 800),
        instructions: sanitizeText(act.instructions, 1000),
        priority: act.priority,
        status: act.status,
        reminderEnabled: act.reminderEnabled,
        weatherSensitive: act.weatherSensitive,
        weatherRiskType: act.weatherRiskType,
        completedAt: act.completedAt || "",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `crop_activities/${act.id}`);
    }
  }

  for (const rem of reminders) {
    const remRef = doc(db, "farmer_reminders", rem.id);
    const existing = await getDoc(remRef).catch(() => null);
    if (existing?.exists()) continue;
    try {
      await setDoc(remRef, {
        id: rem.id,
        ownerUid: rem.ownerUid,
        farmerCropId: rem.farmerCropId,
        activityId: rem.activityId,
        cropName: sanitizeText(rem.cropName, 140),
        reminderType: rem.reminderType,
        title: sanitizeText(rem.title, 200),
        message: sanitizeText(rem.message, 600),
        dueDate: sanitizeText(rem.dueDate, 32),
        priority: rem.priority,
        status: rem.status,
        snoozedUntil: rem.snoozedUntil || "",
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `farmer_reminders/${rem.id}`);
    }
  }
}

export async function enrollCropWithScheduleInFirebase(params: {
  farmerCropId?: string;
  farmId?: string;
  cropName: string;
  variety?: string;
  state: string;
  district: string;
  areaAcres: number;
  plantingDate: string;
  growthStage?: CropGrowthStage;
  expectedHarvestDate?: string;
  soilType?: string;
  irrigationType?: string;
  notes?: string;
  templates?: CropCalendarTemplate[];
}): Promise<{
  farmerCropId: string;
  activitiesCount: number;
  remindersCount: number;
  expectedHarvestDate: string;
}> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in with a verified account to schedule a crop.");

  const safePlant = (params.plantingDate || getTodayIsoDate()).slice(0, 10);
  let targetCropId = params.farmerCropId || "";

  // Check for existing active crop with identical name + plantingDate to avoid duplicate schedules
  if (!targetCropId) {
    const existingSnap = await getDocs(
      query(collection(db, "farmer_crops"), where("ownerUid", "==", uid))
    );
    const matchedDoc = existingSnap.docs.find((d) => {
      const raw = d.data();
      return (
        raw.status === "active" &&
        String(raw.cropName || "").toLowerCase() === params.cropName.toLowerCase() &&
        String(raw.plantingDate || "").slice(0, 10) === safePlant
      );
    });
    if (matchedDoc) {
      targetCropId = matchedDoc.id;
    }
  }

  const schedule = buildScheduleForCrop({
    ownerUid: uid,
    farmerCropId: targetCropId || "pending",
    cropName: params.cropName,
    state: params.state,
    district: params.district,
    plantingDate: safePlant,
    soilType: params.soilType,
    irrigationType: params.irrigationType,
    templates: params.templates,
  });

  const finalHarvest = params.expectedHarvestDate || schedule.expectedHarvestDate;

  if (!targetCropId) {
    targetCropId = makeSafeId("fcrop");
    const stage = params.growthStage || "Sowing / Planting";
    try {
      await setDoc(doc(db, "farmer_crops", targetCropId), {
        id: targetCropId,
        ownerUid: uid,
        farmId: sanitizeText(params.farmId || `farm-${uid}`, 128),
        cropName: sanitizeText(params.cropName, 140),
        variety: sanitizeText(params.variety || "", 140),
        areaAcres: Math.max(0.01, Math.min(100000, Number(params.areaAcres) || 1)),
        plantingDate: safePlant,
        growthStage: sanitizeText(stage, 80),
        expectedHarvestDate: sanitizeText(finalHarvest, 32),
        status: stage === "Harvested" ? "harvested" : "active",
        soilType: sanitizeText(params.soilType || "", 100),
        irrigationType: sanitizeText(params.irrigationType || "", 120),
        notes: sanitizeText(params.notes || "", 1000),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `farmer_crops/${targetCropId}`);
    }
  }

  // Rebuild activities with finalized targetCropId
  const finalSchedule = buildScheduleForCrop({
    ownerUid: uid,
    farmerCropId: targetCropId,
    cropName: params.cropName,
    state: params.state,
    district: params.district,
    plantingDate: safePlant,
    soilType: params.soilType,
    irrigationType: params.irrigationType,
    templates: params.templates,
  });
  const reminders = generateRemindersFromActivities(finalSchedule.activities);

  await persistActivitiesAndReminders(finalSchedule.activities, reminders);

  return {
    farmerCropId: targetCropId,
    activitiesCount: finalSchedule.activities.length,
    remindersCount: reminders.length,
    expectedHarvestDate: finalHarvest,
  };
}

export async function generateScheduleForExistingCropInFirebase(
  crop: FarmerCropRecord,
  state: string,
  district: string,
  templates?: CropCalendarTemplate[]
): Promise<{ activitiesCount: number; remindersCount: number }> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to generate your crop calendar.");

  const schedule = buildScheduleForCrop({
    ownerUid: uid,
    farmerCropId: crop.id,
    cropName: crop.cropName,
    state,
    district,
    plantingDate: crop.plantingDate || getTodayIsoDate(),
    soilType: crop.soilType,
    irrigationType: crop.irrigationType,
    templates,
  });
  const reminders = generateRemindersFromActivities(schedule.activities);
  await persistActivitiesAndReminders(schedule.activities, reminders);
  return {
    activitiesCount: schedule.activities.length,
    remindersCount: reminders.length,
  };
}

// ---------------------------------------------------------------------------
// ACTIVITY COMPLETION, RESCHEDULING & REMINDER MANAGEMENT
// ---------------------------------------------------------------------------

export async function toggleCropActivityCompletionInFirebase(
  activity: CropActivityRecord,
  relatedReminders: FarmerReminderRecord[] = []
): Promise<void> {
  const nextStatus = activity.status === "completed" ? "pending" : "completed";
  const nextCompletedAt = nextStatus === "completed" ? new Date().toISOString().slice(0, 10) : "";
  try {
    await updateDoc(doc(db, "crop_activities", activity.id), {
      status: nextStatus,
      completedAt: nextCompletedAt,
      updatedAt: serverTimestamp(),
    });
    for (const rem of relatedReminders) {
      if (rem.activityId === activity.id) {
        await updateDoc(doc(db, "farmer_reminders", rem.id), {
          status: nextStatus === "completed" ? "completed" : "pending",
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `crop_activities/${activity.id}`);
  }
}

export async function updateCropActivityInFirebase(
  activityId: string,
  patch: Partial<{
    scheduledDate: string;
    scheduledEndDate: string;
    reminderEnabled: boolean;
    status: "pending" | "completed" | "skipped";
    instructions: string;
  }>
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.scheduledDate !== undefined) payload.scheduledDate = sanitizeText(patch.scheduledDate, 32);
  if (patch.scheduledEndDate !== undefined)
    payload.scheduledEndDate = sanitizeText(patch.scheduledEndDate, 32);
  if (patch.reminderEnabled !== undefined) payload.reminderEnabled = patch.reminderEnabled;
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.instructions !== undefined) payload.instructions = sanitizeText(patch.instructions, 1000);

  try {
    await updateDoc(doc(db, "crop_activities", activityId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `crop_activities/${activityId}`);
  }
}

export async function rescheduleCropActivitiesInFirebase(
  updates: Array<{
    activityId: string;
    newScheduledDate: string;
    newScheduledEndDate: string;
    relatedReminderId?: string;
  }>
): Promise<void> {
  for (const item of updates) {
    try {
      await updateDoc(doc(db, "crop_activities", item.activityId), {
        scheduledDate: sanitizeText(item.newScheduledDate, 32),
        scheduledEndDate: sanitizeText(item.newScheduledEndDate, 32),
        updatedAt: serverTimestamp(),
      });
      if (item.relatedReminderId) {
        await updateDoc(doc(db, "farmer_reminders", item.relatedReminderId), {
          dueDate: sanitizeText(item.newScheduledDate, 32),
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `crop_activities/${item.activityId}`);
    }
  }
}

export async function deleteCropActivityFromFirebase(activityId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "crop_activities", activityId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `crop_activities/${activityId}`);
  }
}

export async function createCustomFarmerReminderInFirebase(payload: {
  cropName?: string;
  farmerCropId?: string;
  reminderType: FarmerReminderRecord["reminderType"];
  title: string;
  message: string;
  dueDate: string;
  priority: FarmerReminderRecord["priority"];
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to create a farm reminder.");
  const id = makeSafeId("rem");
  try {
    await setDoc(doc(db, "farmer_reminders", id), {
      id,
      ownerUid: uid,
      farmerCropId: sanitizeText(payload.farmerCropId || "", 128),
      activityId: "",
      cropName: sanitizeText(payload.cropName || "", 140),
      reminderType: payload.reminderType,
      title: sanitizeText(payload.title, 200),
      message: sanitizeText(payload.message, 600),
      dueDate: sanitizeText(payload.dueDate, 32),
      priority: payload.priority,
      status: "pending",
      snoozedUntil: "",
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `farmer_reminders/${id}`);
  }
  return id;
}

export async function updateFarmerReminderInFirebase(
  reminderId: string,
  patch: Partial<{
    status: "pending" | "completed" | "snoozed" | "dismissed";
    dueDate: string;
    snoozedUntil: string;
  }>
): Promise<void> {
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.status !== undefined) payload.status = patch.status;
  if (patch.dueDate !== undefined) payload.dueDate = sanitizeText(patch.dueDate, 32);
  if (patch.snoozedUntil !== undefined) payload.snoozedUntil = sanitizeText(patch.snoozedUntil, 40);

  try {
    await updateDoc(doc(db, "farmer_reminders", reminderId), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `farmer_reminders/${reminderId}`);
  }
}

export async function deleteFarmerReminderFromFirebase(reminderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, "farmer_reminders", reminderId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `farmer_reminders/${reminderId}`);
  }
}

// ---------------------------------------------------------------------------
// LIVE WEATHER (OPEN-METEO) + FIREBASE CACHE
// ---------------------------------------------------------------------------

export async function fetchAndCacheDistrictWeather(params: {
  ownerUid?: string;
  state: string;
  district: string;
}): Promise<WeatherRecord> {
  const geo = findDistrictGeo(params.state, params.district);
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${geo.lat}&longitude=${geo.lon}&current=temperature_2m,relative_humidity_2m,wind_speed_10m&daily=precipitation_sum,precipitation_probability_max&timezone=Asia%2FKolkata&forecast_days=7`;

  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Open-Meteo weather request returned status ${response.status}`);
  }
  const data = (await response.json()) as {
    current?: {
      temperature_2m?: number;
      relative_humidity_2m?: number;
      wind_speed_10m?: number;
    };
    daily?: {
      precipitation_sum?: number[];
      precipitation_probability_max?: number[];
    };
  };

  const temperatureC = Math.round((data.current?.temperature_2m ?? 28) * 10) / 10;
  const humidityPct = Math.round(data.current?.relative_humidity_2m ?? 65);
  const windKmh = Math.round((data.current?.wind_speed_10m ?? 8) * 10) / 10;
  const rainArr = data.daily?.precipitation_sum ?? [0];
  const probArr = data.daily?.precipitation_probability_max ?? [0];
  const rainTodayMm = Math.round((rainArr[0] ?? 0) * 10) / 10;
  const rainProbTodayPct = Math.round(probArr[0] ?? 0);
  const rain7DayMm =
    Math.round(rainArr.reduce((acc, v) => acc + (Number(v) || 0), 0) * 10) / 10;

  let advisoryAlertType: WeatherRecord["advisoryAlertType"] = "normal";
  let advisoryMessage = `Moderate conditions in ${geo.name} (${temperatureC}°C, ${rain7DayMm} mm 7-day rain forecast). Standard field work can proceed.`;

  if (rainTodayMm >= 25 || rain7DayMm >= 90) {
    advisoryAlertType = "heavy_rain";
    advisoryMessage = `Heavy rain alert for ${geo.name}: ${rainTodayMm} mm today / ${rain7DayMm} mm over 7 days. Postpone fertilizer top-dressing, spraying, and open harvesting.`;
  } else if (windKmh >= 35) {
    advisoryAlertType = "high_wind";
    advisoryMessage = `High wind alert (${windKmh} km/h) in ${geo.name}. Avoid foliar pesticide spraying until winds subside.`;
  } else if (rain7DayMm < 5 && temperatureC >= 35) {
    advisoryAlertType = "dry_spell";
    advisoryMessage = `Warm dry spell (${temperatureC}°C, ${rain7DayMm} mm 7-day rain) in ${geo.name}. Prioritize early morning or evening root-zone irrigation.`;
  }

  const uid = params.ownerUid || auth.currentUser?.uid || "";
  const cleanDistrict = geo.name.toLowerCase().replace(/[^a-z0-9]/g, "_").slice(0, 48);
  const recordId = uid
    ? `weather_${uid.slice(0, 24)}_${cleanDistrict}`
    : `weather_public_${cleanDistrict}`;

  const result: WeatherRecord = {
    id: recordId,
    ownerUid: uid,
    state: geo.state,
    district: geo.name,
    latitude: geo.lat,
    longitude: geo.lon,
    temperatureC,
    humidityPct,
    windKmh,
    rainTodayMm,
    rainProbTodayPct,
    rain7DayMm,
    advisoryAlertType,
    advisoryMessage,
    sourceName: "Open-Meteo Meteorological API",
    fetchedAt: new Date().toISOString(),
  };

  if (uid && auth.currentUser?.emailVerified) {
    try {
      await setDoc(doc(db, "weather_records", recordId), {
        id: recordId,
        ownerUid: uid,
        state: sanitizeText(geo.state, 100),
        district: sanitizeText(geo.name, 100),
        latitude: geo.lat,
        longitude: geo.lon,
        temperatureC,
        humidityPct,
        windKmh,
        rainTodayMm,
        rainProbTodayPct,
        rain7DayMm,
        advisoryAlertType,
        advisoryMessage: sanitizeText(advisoryMessage, 600),
        sourceName: "Open-Meteo Meteorological API",
        fetchedAt: serverTimestamp(),
      });
    } catch {
      // ignore if user cache write skipped
    }
  }

  return result;
}

// ---------------------------------------------------------------------------
// HARVEST ARCHIVING INTO CROP HISTORY (Preserves Completed Activities)
// ---------------------------------------------------------------------------

export async function harvestAndArchiveCropInFirebase(params: {
  crop: FarmerCropRecord;
  state: string;
  district: string;
  activities: CropActivityRecord[];
  harvestedDate?: string;
  notes?: string;
}): Promise<string> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error("Please sign in to archive harvested crops.");

  const harvestedDate = (params.harvestedDate || getTodayIsoDate()).slice(0, 10);
  const cropActs = params.activities.filter((a) => a.farmerCropId === params.crop.id);
  const completedCount = cropActs.filter((a) => a.status === "completed").length;

  try {
    await updateDoc(doc(db, "farmer_crops", params.crop.id), {
      status: "harvested",
      growthStage: "Harvested",
      expectedHarvestDate: harvestedDate,
      notes: sanitizeText(params.notes ?? params.crop.notes, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `farmer_crops/${params.crop.id}`);
  }

  const historyId = `hist-${params.crop.id.replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 96)}`;
  try {
    await setDoc(doc(db, "crop_history", historyId), {
      id: historyId,
      ownerUid: uid,
      farmerCropId: params.crop.id,
      cropName: sanitizeText(params.crop.cropName, 140),
      variety: sanitizeText(params.crop.variety || "", 140),
      state: sanitizeText(params.state, 100),
      district: sanitizeText(params.district, 100),
      areaAcres: Math.max(0.01, Number(params.crop.areaAcres) || 1),
      plantingDate: sanitizeText(params.crop.plantingDate, 32),
      harvestedDate,
      totalActivitiesCount: cropActs.length,
      completedActivitiesCount: completedCount,
      notes: sanitizeText(params.notes ?? params.crop.notes, 1000),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `crop_history/${historyId}`);
  }

  return historyId;
}

// ---------------------------------------------------------------------------
// ADMIN CRUD: STATE MAPPING, DISTRICT MAPPING, CALENDAR TEMPLATES & WORKFLOW
// ---------------------------------------------------------------------------

export async function saveStateCropMappingInFirebase(
  mapping: Omit<StateCropMapping, "updatedAt">,
  actor: AuthUser
): Promise<void> {
  const id = mapping.id || `state-map-${mapping.state.toLowerCase().replace(/[^a-z0-9]/g, "-")}`;
  try {
    await setDoc(doc(db, "state_crop_mapping", id), {
      id,
      state: sanitizeText(mapping.state, 100),
      crops: mapping.crops.map((c) => sanitizeText(c, 120)).filter(Boolean).slice(0, 40),
      seasonsSummary: sanitizeText(mapping.seasonsSummary, 600),
      agroClimaticSummary: sanitizeText(mapping.agroClimaticSummary, 800),
      officialSource: sanitizeText(mapping.officialSource, 300),
      lastVerifiedDate: sanitizeText(mapping.lastVerifiedDate || getTodayIsoDate(), 40),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `state_crop_mapping/${id}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "state_crop_mapping.saved",
    "state_crop_mapping",
    id,
    `Updated crop calendar mapping for ${mapping.state}`
  );
  void notifyFarmersOnAdminContentChange(
    {
      category: "crop_calendar_updates",
      title: `Crop Calendar Updated for ${mapping.state}`,
      message: `${mapping.seasonsSummary.slice(0, 160)} (${mapping.crops.slice(0, 5).join(", ")}).`,
      targetState: mapping.state,
      actionPath: "/crop-calendar",
      relatedContentType: "state_crop_mapping",
      relatedContentId: id,
    },
    actor
  );
}

export async function saveDistrictCropMappingInFirebase(
  mapping: Omit<DistrictCropMapping, "updatedAt">,
  actor: AuthUser
): Promise<void> {
  const id =
    mapping.id ||
    `dist-${mapping.state.toLowerCase().replace(/[^a-z0-9]/g, "-").slice(0, 20)}-${mapping.district
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "-")
      .slice(0, 32)}`;
  try {
    await setDoc(doc(db, "district_crop_mapping", id), {
      id,
      state: sanitizeText(mapping.state, 100),
      district: sanitizeText(mapping.district, 100),
      agroClimaticZone: sanitizeText(mapping.agroClimaticZone, 200),
      suitableCrops: mapping.suitableCrops.map((c) => sanitizeText(c, 120)).filter(Boolean).slice(0, 40),
      excludedOrLimitedCrops: mapping.excludedOrLimitedCrops
        .map((c) => sanitizeText(c, 120))
        .filter(Boolean)
        .slice(0, 40),
      preferredSeasons: mapping.preferredSeasons.slice(0, 10),
      sowingWindowNotes: sanitizeText(mapping.sowingWindowNotes, 600),
      soilAndIrrigationNotes: sanitizeText(mapping.soilAndIrrigationNotes, 600),
      officialSource: sanitizeText(mapping.officialSource, 300),
      lastVerifiedDate: sanitizeText(mapping.lastVerifiedDate || getTodayIsoDate(), 40),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `district_crop_mapping/${id}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "district_crop_mapping.saved",
    "district_crop_mapping",
    id,
    `Saved district crop mapping for ${mapping.district}, ${mapping.state}`
  );
  void notifyFarmersOnAdminContentChange(
    {
      category: "crop_calendar_updates",
      title: `District Sowing Advisory: ${mapping.district}`,
      message: `${mapping.sowingWindowNotes.slice(0, 170)}`,
      targetState: mapping.state,
      targetDistrict: mapping.district,
      actionPath: "/crop-calendar",
      relatedContentType: "district_crop_mapping",
      relatedContentId: id,
    },
    actor
  );
}

export async function saveCropCalendarTemplateInFirebase(
  tpl: Omit<CropCalendarTemplate, "updatedAt">,
  actor: AuthUser
): Promise<void> {
  const id = tpl.id || makeSafeId("tpl");
  try {
    await setDoc(doc(db, "crop_calendar_templates", id), {
      id,
      cropId: sanitizeText(tpl.cropId, 128),
      cropName: sanitizeText(tpl.cropName, 140),
      applicableStates: tpl.applicableStates.slice(0, 40),
      applicableDistricts: tpl.applicableDistricts.slice(0, 60),
      season: sanitizeText(tpl.season || "Kharif", 80),
      durationDays: Math.min(1000, Math.max(1, Number(tpl.durationDays) || 120)),
      steps: tpl.steps.slice(0, 40),
      officialSource: sanitizeText(tpl.officialSource, 300),
      lastVerifiedDate: sanitizeText(tpl.lastVerifiedDate || getTodayIsoDate(), 40),
      status: tpl.status || "published",
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `crop_calendar_templates/${id}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "crop_calendar_template.saved",
    "crop_calendar_templates",
    id,
    `Saved calendar template "${tpl.cropName}" (${tpl.steps.length} activities)`
  );
  if ((tpl.status || "published") === "published") {
    void notifyFarmersOnAdminContentChange(
      {
        category: "crop_calendar_updates",
        title: `New ${tpl.season || "Seasonal"} Crop Calendar: ${tpl.cropName}`,
        message: `${tpl.steps.length}-stage seasonal schedule (${tpl.durationDays} days) is now available in Smart Crop Calendar.`,
        targetState: tpl.applicableStates.length === 1 ? tpl.applicableStates[0] : "All",
        targetCrop: tpl.cropName,
        actionPath: "/crop-calendar",
        relatedContentType: "crop_calendar_template",
        relatedContentId: id,
      },
      actor
    );
  }
}

export async function deleteCropCalendarTemplateInFirebase(
  templateId: string,
  actor: AuthUser
): Promise<void> {
  try {
    await deleteDoc(doc(db, "crop_calendar_templates", templateId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `crop_calendar_templates/${templateId}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    "crop_calendar_template.deleted",
    "crop_calendar_templates",
    templateId,
    `Deleted calendar template ${templateId}`
  );
}

export async function updateCropCatalogStatusInFirebase(
  cropId: string,
  status: CropCatalogStatus,
  actor: AuthUser
): Promise<void> {
  try {
    await updateDoc(doc(db, "crop_catalog", cropId), {
      status,
      lastVerifiedDate: getTodayIsoDate(),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `crop_catalog/${cropId}`);
  }
  await logPersonalizedAdminActivity(
    actor.email,
    `crop_catalog.${status}`,
    "crop_catalog",
    cropId,
    `Updated crop catalog entry ${cropId} status to ${status}`
  );
}
