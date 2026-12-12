import {
  collection,
  doc,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
  type Unsubscribe,
} from "firebase/firestore";
import type { ParsedBulkSchemeCandidate } from "./schemeCatalogService";
import type {
  AuthUser,
  FarmerScheme,
  SchemeImportBatchRecord,
  SchemeOperationalStatus,
  SchemeWorkflowStatus,
} from "../types/marutham";
import {
  db,
  handleFirestoreError,
  OperationType,
  sanitizeHttpUrl,
  sanitizeText,
  timestampToIso,
} from "./firebase";
import { logAdminActivityInFirebase } from "./firestoreService";
import { notifyFarmersOnAdminContentChange } from "./notificationService";

function makeSafeId(prefix: string): string {
  const rand =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID().replace(/[^a-zA-Z0-9]/g, "").slice(0, 14)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return `${prefix}_${rand}`;
}

export async function bulkUpsertSchemesInFirebase(
  candidates: ParsedBulkSchemeCandidate[],
  fileName: string,
  actor: AuthUser
): Promise<{
  importedCount: number;
  duplicateCount: number;
  rejectedCount: number;
}> {
  const validToImport = candidates.filter(
    (c) => !c.isDuplicate && c.validationIssues.length === 0
  );
  const duplicateCount = candidates.filter((c) => c.isDuplicate).length;
  const rejectedCount = candidates.filter(
    (c) => !c.isDuplicate && c.validationIssues.length > 0
  ).length;

  let importedCount = 0;
  const chunkSize = 200;

  for (let i = 0; i < validToImport.length; i += chunkSize) {
    const slice = validToImport.slice(i, i + chunkSize);
    const batch = writeBatch(db);

    for (const item of slice) {
      const s = item.scheme;
      const slugId = s.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "")
        .slice(0, 48);
      const id = makeSafeId(`sch-${slugId || "import"}`);
      const ref = doc(db, "schemes", id);

      batch.set(ref, {
        id,
        title: sanitizeText(s.title, 200),
        alternativeName: sanitizeText(s.alternativeName || "", 160),
        shortDesc: sanitizeText(s.shortDesc || s.benefitSummary.slice(0, 240), 300),
        detailedDesc: sanitizeText(s.detailedDesc || "", 2000),
        ministryOrState: sanitizeText(s.ministryOrState, 200),
        department: sanitizeText(s.department || s.ministryOrState, 220),
        level: s.level || "Central",
        stateApplicability: sanitizeText(s.stateApplicability || "All India", 200),
        districtApplicability: (s.districtApplicability || []).slice(0, 50),
        category: sanitizeText(s.category, 100),
        targetBeneficiaries: sanitizeText(s.targetBeneficiaries || "", 300),
        subsidyPercentage: sanitizeText(s.subsidyPercentage || "", 120),
        benefitAmount: sanitizeText(s.benefitAmount || "", 160),
        benefitSummary: sanitizeText(s.benefitSummary, 1500),
        eligibility: sanitizeText(s.eligibility, 1500),
        applicationProcedure: sanitizeText(s.applicationProcedure || "", 1500),
        documentsRequired: (s.documentsRequired || []).slice(0, 20).map((d) => sanitizeText(d, 160)),
        officialUrl: sanitizeHttpUrl(s.officialUrl),
        officialInfoUrl: sanitizeHttpUrl(s.officialInfoUrl || s.officialUrl),
        officialSourceName: sanitizeText(s.officialSourceName || s.ministryOrState, 200),
        helpline: sanitizeText(s.helpline || "", 120),
        documentStoragePath: "",
        documentFileName: "",
        documentDownloadUrl: "",
        deadline: sanitizeText(s.deadline || "Check official notification", 140),
        lastVerifiedDate: sanitizeText(
          s.lastVerifiedDate || new Date().toISOString().slice(0, 10),
          40
        ),
        verificationStatus:
          item.officialUrlChecked.isOfficialGovDomain && s.workflowStatus === "verified"
            ? "verified"
            : "district_unverified",
        workflowStatus: s.workflowStatus || "needs_verification",
        schemeStatus: s.schemeStatus || "active",
        isActive: s.isActive !== false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      importedCount += 1;
    }

    try {
      await batch.commit();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, "schemes/bulk_import");
    }
  }

  await createSchemeImportLogInFirebase(
    {
      fileName: sanitizeText(fileName || "manual_paste.csv", 200),
      totalRows: candidates.length,
      importedCount,
      duplicateCount,
      rejectedCount,
      importedByEmail: sanitizeText(actor.email, 200),
      notes: `Imported ${importedCount} scheme(s), skipped ${duplicateCount} duplicate(s), rejected ${rejectedCount} invalid row(s).`,
    },
    actor
  );

  if (importedCount > 0) {
    void notifyFarmersOnAdminContentChange(
      {
        category: "government_schemes",
        title: `${importedCount} Government Scheme${importedCount > 1 ? "s" : ""} Added`,
        message: `New verified agricultural schemes imported (${fileName}). Review eligibility in Scheme Discovery.`,
        actionPath: "/schemes",
        relatedContentType: "scheme_bulk_import",
      },
      actor
    );
  }

  return { importedCount, duplicateCount, rejectedCount };
}

export async function updateSchemeWorkflowInFirebase(
  scheme: FarmerScheme,
  nextWorkflow: SchemeWorkflowStatus,
  actor: AuthUser
): Promise<void> {
  const nextVerification: FarmerScheme["verificationStatus"] =
    nextWorkflow === "verified" || nextWorkflow === "published"
      ? "verified"
      : "district_unverified";
  const nextOpStatus: SchemeOperationalStatus =
    nextWorkflow === "closed"
      ? "closed"
      : nextWorkflow === "update_required"
      ? "unverified"
      : "active";
  const nextActive = nextWorkflow !== "closed";

  try {
    await updateDoc(doc(db, "schemes", scheme.id), {
      workflowStatus: nextWorkflow,
      verificationStatus: nextVerification,
      schemeStatus: nextOpStatus,
      isActive: nextActive,
      lastVerifiedDate: new Date().toISOString().slice(0, 10),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `schemes/${scheme.id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "SCHEME_WORKFLOW_UPDATED",
    "scheme",
    scheme.id,
    `Updated workflow status for "${scheme.title}" to "${nextWorkflow}"`
  );

  if (nextWorkflow === "published" || nextWorkflow === "verified") {
    const rawState = (scheme.stateApplicability || "All India").trim();
    const targetState =
      !rawState || rawState.toLowerCase().includes("all india") || rawState.includes(",")
        ? "All"
        : rawState;
    void notifyFarmersOnAdminContentChange(
      {
        category: "government_schemes",
        title: `Scheme Live: ${scheme.title}`,
        message: `${scheme.benefitSummary.slice(0, 180)}`,
        targetState,
        actionPath: "/schemes",
        relatedContentType: "scheme",
        relatedContentId: scheme.id,
      },
      actor
    );
  }
}

export async function createSchemeImportLogInFirebase(
  payload: Omit<SchemeImportBatchRecord, "id" | "createdAt">,
  actor: AuthUser
): Promise<string> {
  const id = makeSafeId("imp");
  try {
    await setDoc(doc(db, "scheme_import_logs", id), {
      id,
      fileName: sanitizeText(payload.fileName, 200),
      totalRows: Math.max(0, Number(payload.totalRows) || 0),
      importedCount: Math.max(0, Number(payload.importedCount) || 0),
      duplicateCount: Math.max(0, Number(payload.duplicateCount) || 0),
      rejectedCount: Math.max(0, Number(payload.rejectedCount) || 0),
      importedByEmail: sanitizeText(payload.importedByEmail || actor.email, 200),
      notes: sanitizeText(payload.notes, 600),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `scheme_import_logs/${id}`);
  }

  await logAdminActivityInFirebase(
    actor.email,
    "SCHEME_BULK_IMPORT",
    "scheme_import_log",
    id,
    payload.notes
  );
  return id;
}

export function subscribeSchemeImportLogs(
  onData: (rows: SchemeImportBatchRecord[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(collection(db, "scheme_import_logs"), orderBy("createdAt", "desc"));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => {
        const raw = d.data();
        return {
          id: String(raw.id || d.id),
          fileName: String(raw.fileName || ""),
          totalRows: Number(raw.totalRows) || 0,
          importedCount: Number(raw.importedCount) || 0,
          duplicateCount: Number(raw.duplicateCount) || 0,
          rejectedCount: Number(raw.rejectedCount) || 0,
          importedByEmail: String(raw.importedByEmail || ""),
          notes: String(raw.notes || ""),
          createdAt: timestampToIso(raw.createdAt),
        } satisfies SchemeImportBatchRecord;
      });
      onData(items);
    },
    (err) => {
      try {
        handleFirestoreError(err, OperationType.LIST, "scheme_import_logs");
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}
