import JSZip from "jszip";
import * as XLSX from "xlsx";

export interface ParsedDatasetSummary {
  fileType: string;
  rowCount: number;
  schemaColumns: string[];
  previewRows: Array<Record<string, unknown>>;
  archiveEntries?: string[];
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === "," && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function sanitizeKeyName(raw: string, fallback: string): string {
  const cleaned = String(raw || "").trim();
  if (!cleaned || FORBIDDEN_KEYS.has(cleaned)) return fallback;
  return cleaned;
}

function sanitizeParsedRecord(row: Record<string, unknown>): Record<string, unknown> {
  const safe: Record<string, unknown> = Object.create(null);
  let idx = 1;
  for (const [key, val] of Object.entries(row)) {
    if (FORBIDDEN_KEYS.has(key)) continue;
    safe[sanitizeKeyName(key, `column_${idx}`)] = val;
    idx++;
  }
  return { ...safe };
}

export async function parseUploadedDataset(
  buffer: Buffer,
  fileName: string,
  mimeType: string
): Promise<ParsedDatasetSummary> {
  const ext = (fileName.split(".").pop() || "").toLowerCase();

  if (ext === "csv") {
    const text = buffer.toString("utf-8");
    const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
    if (lines.length === 0) {
      return { fileType: "csv", rowCount: 0, schemaColumns: [], previewRows: [] };
    }
    const headers = splitCsvLine(lines[0]).map((h, idx) => sanitizeKeyName(h, `column_${idx + 1}`));
    const dataLines = lines.slice(1);
    const previewRows = dataLines.slice(0, 8).map((line) => {
      const vals = splitCsvLine(line);
      const row: Record<string, unknown> = {};
      headers.forEach((h, idx) => {
        row[h || `column_${idx + 1}`] = vals[idx] ?? "";
      });
      return row;
    });
    return {
      fileType: "csv",
      rowCount: dataLines.length,
      schemaColumns: headers,
      previewRows,
    };
  }

  if (ext === "xlsx" || ext === "xls") {
    const workbook = XLSX.read(buffer, { type: "buffer" });
    const firstSheetName = workbook.SheetNames[0];
    if (!firstSheetName) {
      return { fileType: ext, rowCount: 0, schemaColumns: [], previewRows: [] };
    }
    const sheet = workbook.Sheets[firstSheetName];
    const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, { defval: "" });
    const rows = rawRows.map(sanitizeParsedRecord);
    const schemaColumns = rows.length > 0 ? Object.keys(rows[0]) : [];
    return {
      fileType: ext,
      rowCount: rows.length,
      schemaColumns,
      previewRows: rows.slice(0, 8),
    };
  }

  if (ext === "json") {
    const parsed = JSON.parse(buffer.toString("utf-8"));
    const rows = Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" && parsed !== null
      ? [parsed]
      : [{ value: parsed }];
    const normalized = rows.map((item) =>
      typeof item === "object" && item !== null
        ? sanitizeParsedRecord(item as Record<string, unknown>)
        : { value: item }
    );
    const schemaColumns = normalized.length > 0 ? Object.keys(normalized[0]) : [];
    return {
      fileType: "json",
      rowCount: normalized.length,
      schemaColumns,
      previewRows: normalized.slice(0, 8),
    };
  }

  if (ext === "zip") {
    const zip = await JSZip.loadAsync(buffer);
    const entries: string[] = [];
    zip.forEach((relPath, file) => {
      if (!file.dir) entries.push(relPath);
    });
    return {
      fileType: "zip",
      rowCount: entries.length,
      schemaColumns: ["archive_entry", "total_files"],
      previewRows: entries.slice(0, 8).map((entry) => ({
        archive_entry: entry,
        total_files: entries.length,
      })),
      archiveEntries: entries.slice(0, 50),
    };
  }

  if (["jpg", "jpeg", "png", "webp"].includes(ext) || mimeType.startsWith("image/")) {
    return {
      fileType: ext || "image",
      rowCount: 1,
      schemaColumns: ["file_name", "mime_type", "file_size_bytes"],
      previewRows: [
        {
          file_name: fileName,
          mime_type: mimeType,
          file_size_bytes: buffer.length,
        },
      ],
    };
  }

  throw new Error(`Unsupported dataset file format ".${ext}". Allowed: CSV, XLSX, XLS, JSON, ZIP, JPG, PNG, WEBP.`);
}
