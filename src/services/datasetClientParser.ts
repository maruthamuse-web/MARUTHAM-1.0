import JSZip from "jszip";
import * as XLSX from "xlsx";

export interface ClientParsedDataset {
  fileType: string;
  rowCount: number;
  duplicateRowsSkipped: number;
  contentHash: string;
  schemaColumns: string[];
  previewRows: Array<Record<string, unknown>>;
  archiveEntries?: string[];
}

const IMAGE_EXTENSIONS = new Set(["jpg", "jpeg", "png", "webp"]);
export const ALLOWED_DATASET_EXTENSIONS = new Set([
  "csv",
  "xlsx",
  "xls",
  "json",
  "zip",
  "jpg",
  "jpeg",
  "png",
  "webp",
]);

function sanitizePreviewRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(row).slice(0, 20)) {
    const cleanKey = String(k).slice(0, 80);
    if (typeof v === "string") {
      out[cleanKey] = v.slice(0, 240);
    } else if (typeof v === "number" || typeof v === "boolean" || v === null) {
      out[cleanKey] = v;
    } else if (v !== undefined) {
      out[cleanKey] = String(v).slice(0, 240);
    }
  }
  return out;
}

async function computeSha256Hex(buffer: ArrayBuffer): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .slice(0, 64);
  }
  return `len-${buffer.byteLength}`;
}

function deduplicateRows(rows: Array<Record<string, unknown>>): {
  uniqueRows: Array<Record<string, unknown>>;
  duplicateRowsSkipped: number;
} {
  const seen = new Set<string>();
  const uniqueRows: Array<Record<string, unknown>> = [];
  let duplicateRowsSkipped = 0;
  for (const row of rows) {
    const keys = Object.keys(row).sort();
    const signature = keys
      .map((k) => `${k}:${String(row[k] ?? "").trim().toLowerCase()}`)
      .join("|");
    if (seen.has(signature)) {
      duplicateRowsSkipped += 1;
      continue;
    }
    seen.add(signature);
    uniqueRows.push(row);
  }
  return { uniqueRows, duplicateRowsSkipped };
}

export async function parseDatasetFileInBrowser(file: File): Promise<ClientParsedDataset> {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!ALLOWED_DATASET_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file type ".${ext}". Supported formats: CSV, XLSX, XLS, JSON, ZIP, JPG, PNG, WEBP.`
    );
  }

  const buffer = await file.arrayBuffer();
  const contentHash = await computeSha256Hex(buffer);

  if (IMAGE_EXTENSIONS.has(ext)) {
    return {
      fileType: ext,
      rowCount: 1,
      duplicateRowsSkipped: 0,
      contentHash,
      schemaColumns: ["file_name", "mime_type", "file_size_bytes"],
      previewRows: [
        {
          file_name: file.name.slice(0, 200),
          mime_type: (file.type || `image/${ext}`).slice(0, 120),
          file_size_bytes: file.size,
        },
      ],
    };
  }

  if (ext === "json") {
    const text = new TextDecoder("utf-8").decode(buffer);
    const parsed = JSON.parse(text);
    const rawRows: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? parsed.map((item) =>
          typeof item === "object" && item !== null ? (item as Record<string, unknown>) : { value: item }
        )
      : typeof parsed === "object" && parsed !== null
      ? [parsed as Record<string, unknown>]
      : [{ value: parsed }];

    const { uniqueRows, duplicateRowsSkipped } = deduplicateRows(rawRows);
    const columns = uniqueRows.length > 0 ? Object.keys(uniqueRows[0]).slice(0, 100) : [];
    return {
      fileType: "json",
      rowCount: uniqueRows.length,
      duplicateRowsSkipped,
      contentHash,
      schemaColumns: columns,
      previewRows: uniqueRows.slice(0, 10).map(sanitizePreviewRow),
    };
  }

  if (ext === "csv" || ext === "xlsx" || ext === "xls") {
    const workbook = XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error("Uploaded spreadsheet has no readable worksheet.");
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    const { uniqueRows, duplicateRowsSkipped } = deduplicateRows(rawRows);
    const columns = uniqueRows.length > 0 ? Object.keys(uniqueRows[0]).slice(0, 100) : [];
    return {
      fileType: ext,
      rowCount: uniqueRows.length,
      duplicateRowsSkipped,
      contentHash,
      schemaColumns: columns,
      previewRows: uniqueRows.slice(0, 10).map(sanitizePreviewRow),
    };
  }

  if (ext === "zip") {
    const zip = await JSZip.loadAsync(buffer);
    const entriesSet = new Set<string>();
    let duplicateEntries = 0;
    zip.forEach((relativePath, entry) => {
      if (!entry.dir) {
        const clean = relativePath.slice(0, 200);
        if (entriesSet.has(clean)) duplicateEntries += 1;
        else entriesSet.add(clean);
      }
    });
    const entries = Array.from(entriesSet);
    return {
      fileType: "zip",
      rowCount: entries.length,
      duplicateRowsSkipped: duplicateEntries,
      contentHash,
      schemaColumns: ["archive_entry"],
      previewRows: entries.slice(0, 10).map((name) => ({ archive_entry: name })),
      archiveEntries: entries.slice(0, 200),
    };
  }

  return {
    fileType: ext || "binary",
    rowCount: 1,
    duplicateRowsSkipped: 0,
    contentHash,
    schemaColumns: ["file_name", "size_bytes"],
    previewRows: [{ file_name: file.name.slice(0, 200), size_bytes: file.size }],
  };
}
