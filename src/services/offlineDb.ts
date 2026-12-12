export interface OfflineCropScanRecord {
  queueId: string;
  cropName: string;
  growthStage: string;
  state: string;
  district: string;
  symptoms: string;
  language: string;
  lat: number | null;
  lon: number | null;
  images: Array<{ imageBase64: string; mimeType: string; fileName: string }>;
  outbreakOptIn: boolean;
  syncStatus: "pending" | "synced" | "failed";
  createdAt: string;
  lastError?: string;
}

type CacheStoreName = "cropGuides" | "schemes" | "cropCalendar" | "mandiRates";

const DB_NAME = "marutham_offline_db";
const DB_VERSION = 1;
const ALL_STORES = [
  "cropGuides",
  "schemes",
  "cropCalendar",
  "mandiRates",
  "offlineCropScans",
] as const;

function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable in this environment."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const store of ALL_STORES) {
        if (!db.objectStoreNames.contains(store)) {
          const keyPath = store === "offlineCropScans" ? "queueId" : "id";
          db.createObjectStore(store, { keyPath });
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Failed to open IndexedDB"));
  });
}

export async function cacheOfflineRecords<T extends { id?: string }>(
  storeName: CacheStoreName,
  records: T[]
): Promise<void> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    store.clear();
    for (const item of records.slice(0, 400)) {
      if (item && item.id) {
        store.put(item);
      }
    }
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // Graceful no-op in restricted/private mode
  }
}

export async function readOfflineCachedRecords<T>(storeName: CacheStoreName): Promise<T[]> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction(storeName, "readonly");
    const req = tx.objectStore(storeName).getAll();
    const items = await new Promise<T[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as T[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return items;
  } catch {
    return [];
  }
}

export async function enqueueOfflineCropScan(
  scan: Omit<OfflineCropScanRecord, "queueId" | "syncStatus" | "createdAt">
): Promise<OfflineCropScanRecord> {
  const record: OfflineCropScanRecord = {
    ...scan,
    queueId: `scanq-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    syncStatus: "pending",
    createdAt: new Date().toISOString(),
  };
  const db = await openOfflineDb();
  const tx = db.transaction("offlineCropScans", "readwrite");
  tx.objectStore("offlineCropScans").put(record);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  return record;
}

export async function listOfflineCropScans(): Promise<OfflineCropScanRecord[]> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction("offlineCropScans", "readonly");
    const req = tx.objectStore("offlineCropScans").getAll();
    const rows = await new Promise<OfflineCropScanRecord[]>((resolve, reject) => {
      req.onsuccess = () => resolve((req.result as OfflineCropScanRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch {
    return [];
  }
}

export async function removeOfflineCropScan(queueId: string): Promise<void> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction("offlineCropScans", "readwrite");
    tx.objectStore("offlineCropScans").delete(queueId);
    await new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export async function updateOfflineCropScanStatus(
  queueId: string,
  syncStatus: OfflineCropScanRecord["syncStatus"],
  lastError?: string
): Promise<void> {
  try {
    const db = await openOfflineDb();
    const tx = db.transaction("offlineCropScans", "readwrite");
    const store = tx.objectStore("offlineCropScans");
    const getReq = store.get(queueId);
    await new Promise<void>((resolve) => {
      getReq.onsuccess = () => {
        const current = getReq.result as OfflineCropScanRecord | undefined;
        if (current) {
          store.put({ ...current, syncStatus, lastError });
        }
        resolve();
      };
      getReq.onerror = () => resolve();
    });
    db.close();
  } catch {
    // ignore
  }
}
