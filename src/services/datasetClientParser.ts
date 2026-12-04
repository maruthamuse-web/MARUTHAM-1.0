import JSZip from "jszip";
import * as XLSX from "xlsx";

export interface ClientParsedDataset {
  fileType: string;
  rowCount: number;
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

export async function parseDatasetFileInBrowser(file: File): Promise<ClientParsedDataset> {
  const ext = (file.name.split(".").pop() || "").toLowerCase();
  if (!ALLOWED_DATASET_EXTENSIONS.has(ext)) {
    throw new Error(
      `Unsupported file type ".${ext}". Supported formats: CSV, XLSX, XLS, JSON, ZIP, JPG, PNG, WEBP.`
    );
  }

  if (IMAGE_EXTENSIONS.has(ext)) {
    return {
      fileType: ext,
      rowCount: 1,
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
    const text = await file.text();
    const parsed = JSON.parse(text);
    const rows: Array<Record<string, unknown>> = Array.isArray(parsed)
      ? parsed.map((item) =>
          typeof item === "object" && item !== null ? (item as Record<string, unknown>) : { value: item }
        )
      : typeof parsed === "object" && parsed !== null
      ? [parsed as Record<string, unknown>]
      : [{ value: parsed }];

    const columns = rows.length > 0 ? Object.keys(rows[0]).slice(0, 100) : [];
    return {
      fileType: "json",
      rowCount: rows.length,
      schemaColumns: columns,
      previewRows: rows.slice(0, 10).map(sanitizePreviewRow),
    };
  }

  if (ext === "csv" || ext === "xlsx" || ext === "xls") {
    const buffer = await file.arrayBuffer();
    const workbook = XLSX.read(buffer, { type: "array" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      throw new Error("Uploaded spreadsheet has no readable worksheet.");
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    const columns = rows.length > 0 ? Object.keys(rows[0]).slice(0, 100) : [];
    return {
      fileType: ext,
      rowCount: rows.length,
      schemaColumns: columns,
      previewRows: rows.slice(0, 10).map(sanitizePreviewRow),
    };
  }

  if (ext === "zip") {
    const buffer = await file.arrayBuffer();
    const zip = await JSZip.loadAsync(buffer);
    const entries: string[] = [];
    zip.forEach((relativePath, entry) => {
      if (!entry.dir) entries.push(relativePath.slice(0, 200));
    });
    return {
      fileType: "zip",
      rowCount: entries.length,
      schemaColumns: ["archive_entry"],
      previewRows: entries.slice(0, 10).map((name) => ({ archive_entry: name })),
      archiveEntries: entries.slice(0, 200),
    };
  }

  return {
    fileType: ext || "binary",
    rowCount: 1,
    schemaColumns: ["file_name", "size_bytes"],
    previewRows: [{ file_name: file.name.slice(0, 200), size_bytes: file.size }],
  };
}
