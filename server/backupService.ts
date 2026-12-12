import crypto from "crypto";
import fs from "fs";
import path from "path";
import { DATA_DIR, readDb, writeDb, type DatabaseState } from "./store.ts";

export const BACKUPS_ROOT = path.resolve(DATA_DIR, "backups");
const BACKUP_INDEX_FILE = path.resolve(BACKUPS_ROOT, "index.json");
const SCHEMA_FILE = path.resolve(process.cwd(), "supabase/schema.sql");

export interface BackupFileHash {
  relativeName: string;
  sizeBytes: number;
  sha256: string;
}

export interface BackupSnapshotMetadata {
  id: string;
  createdAt: string;
  trigger: "scheduled" | "manual" | "pre_repair_checkpoint" | "pre_restore_checkpoint";
  createdBy: string;
  note: string;
  status: "verified" | "tampered" | "incomplete";
  lastVerifiedAt: string;
  totalSizeBytes: number;
  files: BackupFileHash[];
  recordCounts: {
    users: number;
    datasets: number;
    schemes: number;
    communityPosts: number;
    expertQuestions: number;
    smartDataProfiles: number;
  };
}

export interface SchemaMigrationStatus {
  fileName: string;
  sha256: string;
  lineCount: number;
  detectedTables: string[];
  lastCheckedAt: string;
}

function ensureBackupDir() {
  if (!fs.existsSync(BACKUPS_ROOT)) {
    fs.mkdirSync(BACKUPS_ROOT, { recursive: true });
  }
}

function sha256Buffer(buf: Buffer): string {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function loadBackupIndex(): BackupSnapshotMetadata[] {
  ensureBackupDir();
  if (!fs.existsSync(BACKUP_INDEX_FILE)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(BACKUP_INDEX_FILE, "utf-8"));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveBackupIndex(list: BackupSnapshotMetadata[]): void {
  ensureBackupDir();
  const tmp = `${BACKUP_INDEX_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(list.slice(0, 40), null, 2), "utf-8");
  fs.renameSync(tmp, BACKUP_INDEX_FILE);
}

export function createBackupSnapshot(params: {
  trigger: BackupSnapshotMetadata["trigger"];
  createdBy: string;
  note?: string;
}): BackupSnapshotMetadata {
  ensureBackupDir();
  const db = readDb();
  const now = new Date().toISOString();
  const id = `bkp-${Date.now()}-${crypto.randomBytes(3).toString("hex")}`;
  const snapDir = path.resolve(BACKUPS_ROOT, id);
  fs.mkdirSync(snapDir, { recursive: true });

  const files: BackupFileHash[] = [];

  // 1. Primary application database snapshot
  const dbJsonBuf = Buffer.from(JSON.stringify(db, null, 2), "utf-8");
  fs.writeFileSync(path.resolve(snapDir, "db.json"), dbJsonBuf);
  files.push({
    relativeName: "db.json",
    sizeBytes: dbJsonBuf.length,
    sha256: sha256Buffer(dbJsonBuf),
  });

  // 2. Supabase SQL schema snapshot
  if (fs.existsSync(SCHEMA_FILE)) {
    const schemaBuf = fs.readFileSync(SCHEMA_FILE);
    fs.writeFileSync(path.resolve(snapDir, "supabase_schema.sql"), schemaBuf);
    files.push({
      relativeName: "supabase_schema.sql",
      sizeBytes: schemaBuf.length,
      sha256: sha256Buffer(schemaBuf),
    });
  }

  // 3. Firestore rules & blueprint snapshot
  const rulesPath = path.resolve(process.cwd(), "firestore.rules");
  if (fs.existsSync(rulesPath)) {
    const rulesBuf = fs.readFileSync(rulesPath);
    fs.writeFileSync(path.resolve(snapDir, "firestore.rules"), rulesBuf);
    files.push({
      relativeName: "firestore.rules",
      sizeBytes: rulesBuf.length,
      sha256: sha256Buffer(rulesBuf),
    });
  }

  const totalSizeBytes = files.reduce((sum, f) => sum + f.sizeBytes, 0);
  const metadata: BackupSnapshotMetadata = {
    id,
    createdAt: now,
    trigger: params.trigger,
    createdBy: params.createdBy || "system",
    note: (params.note || "Verified MARUTHAM recovery snapshot").slice(0, 240),
    status: "verified",
    lastVerifiedAt: now,
    totalSizeBytes,
    files,
    recordCounts: {
      users: db.users.length,
      datasets: db.datasets.length,
      schemes: db.schemes.length,
      communityPosts: db.communityPosts.length,
      expertQuestions: db.expertQuestions.length,
      smartDataProfiles: Object.keys((db as unknown as { smartDataProfiles?: Record<string, unknown> }).smartDataProfiles || {}).length,
    },
  };

  fs.writeFileSync(
    path.resolve(snapDir, "manifest.json"),
    JSON.stringify(metadata, null, 2),
    "utf-8"
  );

  const existing = loadBackupIndex();
  existing.unshift(metadata);
  saveBackupIndex(existing);

  return metadata;
}

export function verifyBackupSnapshot(backupId: string): {
  ok: boolean;
  status: "verified" | "tampered" | "incomplete";
  backup?: BackupSnapshotMetadata;
  details: string;
} {
  const index = loadBackupIndex();
  const entry = index.find((b) => b.id === backupId);
  if (!entry) {
    return { ok: false, status: "incomplete", details: "Backup ID not found." };
  }

  const snapDir = path.resolve(BACKUPS_ROOT, path.basename(backupId));
  if (!fs.existsSync(snapDir)) {
    entry.status = "incomplete";
    entry.lastVerifiedAt = new Date().toISOString();
    saveBackupIndex(index);
    return { ok: false, status: "incomplete", backup: entry, details: "Backup directory is missing on disk." };
  }

  for (const fileMeta of entry.files) {
    const filePath = path.resolve(snapDir, path.basename(fileMeta.relativeName));
    if (!fs.existsSync(filePath)) {
      entry.status = "incomplete";
      entry.lastVerifiedAt = new Date().toISOString();
      saveBackupIndex(index);
      return { ok: false, status: "incomplete", backup: entry, details: `Missing file: ${fileMeta.relativeName}` };
    }
    const currentHash = sha256Buffer(fs.readFileSync(filePath));
    if (currentHash !== fileMeta.sha256) {
      entry.status = "tampered";
      entry.lastVerifiedAt = new Date().toISOString();
      saveBackupIndex(index);
      return {
        ok: false,
        status: "tampered",
        backup: entry,
        details: `SHA-256 checksum mismatch detected on ${fileMeta.relativeName}.`,
      };
    }
  }

  entry.status = "verified";
  entry.lastVerifiedAt = new Date().toISOString();
  saveBackupIndex(index);
  return {
    ok: true,
    status: "verified",
    backup: entry,
    details: `All ${entry.files.length} backup files verified via SHA-256 checksum.`,
  };
}

export function restoreBackupSnapshot(
  backupId: string,
  actorEmail: string
): {
  ok: boolean;
  message: string;
  safetyCheckpointId?: string;
} {
  const verification = verifyBackupSnapshot(backupId);
  if (!verification.ok || !verification.backup) {
    return {
      ok: false,
      message: `Cannot restore: ${verification.details}`,
    };
  }

  const snapDir = path.resolve(BACKUPS_ROOT, path.basename(backupId));
  const dbSnapshotPath = path.resolve(snapDir, "db.json");
  if (!fs.existsSync(dbSnapshotPath)) {
    return { ok: false, message: "Database snapshot missing inside verified backup." };
  }

  const parsedDb = JSON.parse(fs.readFileSync(dbSnapshotPath, "utf-8")) as DatabaseState;
  if (!Array.isArray(parsedDb.users) || !Array.isArray(parsedDb.schemes)) {
    return { ok: false, message: "Backup payload failed structural database validation." };
  }

  // Always preserve current live state in an automatic pre-restore checkpoint before applying rollback
  const preRestoreCheckpoint = createBackupSnapshot({
    trigger: "pre_restore_checkpoint",
    createdBy: actorEmail,
    note: `Automatic safety snapshot taken prior to restoring ${backupId}`,
  });

  writeDb(parsedDb);

  return {
    ok: true,
    message: `Database restored cleanly from verified snapshot ${backupId}. Pre-restore safety checkpoint ${preRestoreCheckpoint.id} preserved.`,
    safetyCheckpointId: preRestoreCheckpoint.id,
  };
}

export function getSchemaMigrationStatus(): SchemaMigrationStatus {
  const now = new Date().toISOString();
  if (!fs.existsSync(SCHEMA_FILE)) {
    return {
      fileName: "supabase/schema.sql",
      sha256: "missing",
      lineCount: 0,
      detectedTables: [],
      lastCheckedAt: now,
    };
  }
  const buf = fs.readFileSync(SCHEMA_FILE);
  const text = buf.toString("utf-8");
  const matches = Array.from(text.matchAll(/CREATE TABLE IF NOT EXISTS\s+public\.([a-zA-Z0-9_]+)/gi));
  const tables = Array.from(new Set(matches.map((m) => m[1])));
  return {
    fileName: "supabase/schema.sql",
    sha256: sha256Buffer(buf),
    lineCount: text.split(/\r?\n/).length,
    detectedTables: tables,
    lastCheckedAt: now,
  };
}

export function listBackupSnapshots(): {
  backups: BackupSnapshotMetadata[];
  lastVerifiedBackupAt: string | null;
  schemaStatus: SchemaMigrationStatus;
} {
  const backups = loadBackupIndex();
  const lastVerified = backups.find((b) => b.status === "verified")?.createdAt || null;
  return {
    backups,
    lastVerifiedBackupAt: lastVerified,
    schemaStatus: getSchemaMigrationStatus(),
  };
}

let backupIntervalStarted = false;

export function startScheduledBackupLoop(): void {
  if (backupIntervalStarted) return;
  backupIntervalStarted = true;

  // Ensure at least one initial baseline verified backup exists on startup
  const existing = loadBackupIndex();
  if (existing.length === 0) {
    try {
      createBackupSnapshot({
        trigger: "scheduled",
        createdBy: "system_startup",
        note: "Initial baseline verified MARUTHAM backup",
      });
    } catch {
      // non-fatal
    }
  }

  // Run automated backup every 6 hours
  setInterval(() => {
    try {
      createBackupSnapshot({
        trigger: "scheduled",
        createdBy: "automated_scheduler",
        note: "Scheduled 6-hour MARUTHAM platform backup",
      });
    } catch {
      // non-fatal
    }
  }, 6 * 60 * 60 * 1000).unref?.();
}
