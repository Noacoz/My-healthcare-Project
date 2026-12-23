"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { InputFile } from "node-appwrite/file";
import { z } from "zod";

import { matchesAppwriteColumnType } from "@/lib/appwrite-schema";
import {
  APPOINTMENT_COLLECTION_ID,
  BUCKET_ID,
  CONSULTATION_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  MEDICAL_RECORD_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  PRESCRIPTION_COLLECTION_ID,
  storage,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdmin, requireAdminPermission, requireDoctor, requirePatient } from "@/lib/auth";
import { canReleaseClinicalRead } from "@/lib/clinical-audit-gate.mjs";
import {
  canDoctorAccessMedicalRecord,
  decideMedicalRecordSharingTransition,
} from "@/lib/clinical-record-access";
import { canDoctorReviewLabResult, canPatientViewLabResult, decideLabOrderProgress } from "@/lib/lab-workflow";
import { decidePrescriptionStatusTransition } from "@/lib/prescription-reconciliation";
import {
  createCarePulseAuditEvent,
  createCarePulseNotification,
} from "@/lib/server/operations";
import {
  ROW_SNAPSHOT_CONFLICT,
  APPWRITE_TRANSACTION_TTL_SECONDS,
  updateRowIfSnapshotCurrentInTransaction,
} from "@/lib/transactional-row";
import { parseStringify } from "@/lib/utils";
import { validateVitalMeasurementCombination } from "@/lib/vital-signs";

const clinicalNoteSchema = z.object({
  appointmentId: z.string().min(1).max(36),
  diagnosis: z.string().trim().max(500).optional(),
  clinicalNotes: z.string().trim().min(5).max(20000),
  assessment: z.string().trim().max(10000).optional(),
  treatmentPlan: z.string().trim().max(10000).optional(),
  followUpInstructions: z.string().trim().max(2000).optional(),
  amendsConsultationId: z.string().trim().max(36).optional(),
}).strict();

const prescriptionSchema = z.object({
  appointmentId: z.string().min(1).max(36),
  medicationName: z.string().trim().min(2).max(150),
  strength: z.string().trim().max(80).optional(),
  dosage: z.string().trim().min(1).max(100),
  route: z.string().trim().min(2).max(60),
  frequency: z.string().trim().min(2).max(100),
  duration: z.string().trim().min(1).max(100),
  quantity: z.string().trim().min(1).max(40),
  refills: z.number().int().min(0).max(10),
  instructions: z.string().trim().max(5000).optional(),
}).strict();

const labOrderSchema = z.object({
  requestId: z.string().uuid(),
  appointmentId: z.string().trim().min(1).max(36),
  testName: z.string().trim().min(2).max(160),
  testCode: z.string().trim().max(64).optional(),
  priority: z.enum(["routine", "urgent"]).default("routine"),
  clinicalQuestion: z.string().trim().max(2000).optional(),
  instructions: z.string().trim().max(2000).optional(),
}).strict();

const labOrderProgressSchema = z.object({
  labOrderId: z.string().trim().min(1).max(36),
  status: z.enum(["collected", "processing", "result_ready", "cancelled"]),
  resultSummary: z.string().trim().max(1000).optional(),
  resultDetails: z.string().trim().max(10000).optional(),
  resultUrgency: z.enum(["routine", "urgent"]).optional(),
  cancellationReason: z.string().trim().max(500).optional(),
}).strict();

const prescriptionStatusUpdateSchema = z.object({
  prescriptionId: z.string().trim().min(1).max(36),
  status: z.enum(["completed", "discontinued"]),
  reason: z.string().trim().min(3).max(500),
}).strict();

const vitalSignsSchema = z.object({
  appointmentId: z.string().trim().min(1).max(36),
  systolicMmHg: z.number().int().min(40).max(300).optional(),
  diastolicMmHg: z.number().int().min(20).max(200).optional(),
  heartRateBpm: z.number().int().min(20).max(250).optional(),
  respiratoryRatePerMinute: z.number().int().min(4).max(80).optional(),
  oxygenSaturationPercent: z.number().int().min(0).max(100).optional(),
  temperatureTenthsC: z.number().int().min(200).max(500).optional(),
  weightGrams: z.number().int().min(100).max(500000).optional(),
  heightMillimetres: z.number().int().min(100).max(2500).optional(),
  notes: z.string().trim().max(2000).optional(),
}).strict().superRefine((values, context) => {
  const validation = validateVitalMeasurementCombination(values);

  if (!validation.valid) {
    context.addIssue({
      code: "custom",
      path: ["systolicMmHg"],
      message: validation.reason,
    });
  }
});

const recordMetadataSchema = z.object({
  title: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional(),
  category: z.enum([
    "lab_result",
    "imaging",
    "discharge_summary",
    "referral",
    "other",
  ]),
  appointmentId: z.string().trim().max(36).optional(),
  shareWithPrimaryDoctor: z.boolean().optional(),
}).strict();

const VITALS_TABLE = "patient_vitals";
const LAB_ORDERS_TABLE = "lab_orders";

type DoctorContext = {
  userId: string;
  doctorId: string;
  name: string;
};

type AppointmentContext = {
  appointment: Record<string, unknown>;
  patient: Record<string, unknown>;
  doctor: DoctorContext;
};

function requireClinicalConfig() {
  if (
    !DATABASE_ID ||
    !PATIENT_COLLECTION_ID ||
    !DOCTOR_COLLECTION_ID ||
    !APPOINTMENT_COLLECTION_ID ||
    !CONSULTATION_COLLECTION_ID ||
    !PRESCRIPTION_COLLECTION_ID ||
    !MEDICAL_RECORD_COLLECTION_ID
  ) {
    throw new Error("Clinical storage is not configured.");
  }
}

async function requireMedicalRecordSharingSchema() {
  const columns = [
    { key: "sharedWithDoctorId", type: "varchar" },
    { key: "sharingStatus", type: "enum" },
    { key: "sharedAt", type: "datetime" },
    { key: "revokedAt", type: "datetime" },
  ] as const;

  try {
    const actual = await Promise.all(columns.map(({ key }) =>
      tablesDB.getColumn({
        databaseId: DATABASE_ID!,
        tableId: MEDICAL_RECORD_COLLECTION_ID!,
        key,
      })
    ));

    if (actual.some((column, index) =>
      !matchesAppwriteColumnType(column, columns[index].type) ||
      column.status !== "available"
    )) {
      throw new Error("MEDICAL_RECORD_SHARING_SCHEMA_NOT_READY");
    }
  } catch {
    throw new Error("MEDICAL_RECORD_SHARING_SCHEMA_NOT_READY");
  }
}

async function requireLabOrderSchema() {
  const requiredColumns = [
    ["patientId", "varchar"],
    ["doctorId", "varchar"],
    ["appointmentId", "varchar"],
    ["orderedByUserId", "varchar"],
    ["testName", "varchar"],
    ["testCode", "varchar"],
    ["priority", "enum"],
    ["status", "enum"],
    ["clinicalQuestion", "text"],
    ["instructions", "text"],
    ["orderedAt", "datetime"],
    ["collectedAt", "datetime"],
    ["processingAt", "datetime"],
    ["resultSummary", "text"],
    ["resultDetails", "longtext"],
    ["resultUrgency", "enum"],
    ["resultEnteredByUserId", "varchar"],
    ["resultEnteredAt", "datetime"],
    ["reviewedByUserId", "varchar"],
    ["reviewedAt", "datetime"],
    ["cancellationReason", "text"],
  ] as const;

  try {
    const table = await tablesDB.getTable({
      databaseId: DATABASE_ID!,
      tableId: LAB_ORDERS_TABLE,
    });
    const permissions = table.$permissions || [];

    if (table.rowSecurity !== true ||
        (Array.isArray(permissions) && permissions.length > 0)) {
      throw new Error("LAB_ORDER_SCHEMA_NOT_READY");
    }

    const columns = await Promise.all(requiredColumns.map(([key]) =>
      tablesDB.getColumn({
        databaseId: DATABASE_ID!,
        tableId: LAB_ORDERS_TABLE,
        key,
      })
    ));

    if (columns.some((column, index) =>
      !matchesAppwriteColumnType(column, requiredColumns[index][1]) ||
      column.status !== "available"
    )) {
      throw new Error("LAB_ORDER_SCHEMA_NOT_READY");
    }
  } catch {
    throw new Error("LAB_ORDER_SCHEMA_NOT_READY");
  }
}

async function requirePrescriptionStatusSchema() {
  const requiredColumns = [
    ["statusChangedAt", "datetime"],
    ["statusChangedByUserId", "varchar"],
    ["statusChangeReason", "text"],
  ] as const;

  try {
    const columns = await Promise.all(requiredColumns.map(([key]) =>
      tablesDB.getColumn({
        databaseId: DATABASE_ID!,
        tableId: PRESCRIPTION_COLLECTION_ID!,
        key,
      })
    ));

    if (columns.some((column, index) =>
      !matchesAppwriteColumnType(column, requiredColumns[index][1]) ||
      column.status !== "available"
    )) {
      throw new Error("PRESCRIPTION_RECONCILIATION_SCHEMA_NOT_READY");
    }
  } catch {
    throw new Error("PRESCRIPTION_RECONCILIATION_SCHEMA_NOT_READY");
  }
}

async function requireVitalSignsSchema() {
  const requiredColumns = [
    ["patientId", "varchar"],
    ["doctorId", "varchar"],
    ["recordedByUserId", "varchar"],
    ["appointmentId", "varchar"],
    ["recordedAt", "datetime"],
    ["systolicMmHg", "integer"],
    ["diastolicMmHg", "integer"],
    ["heartRateBpm", "integer"],
    ["respiratoryRatePerMinute", "integer"],
    ["oxygenSaturationPercent", "integer"],
    ["temperatureTenthsC", "integer"],
    ["weightGrams", "integer"],
    ["heightMillimetres", "integer"],
    ["notes", "text"],
  ] as const;

  try {
    const table = await tablesDB.getTable({
      databaseId: DATABASE_ID!,
      tableId: VITALS_TABLE,
    });
    const permissions = table.$permissions || [];

    if (table.rowSecurity !== true ||
        (Array.isArray(permissions) && permissions.length > 0)) {
      throw new Error("VITALS_SCHEMA_NOT_READY");
    }

    const columns = await Promise.all(requiredColumns.map(([key]) =>
      tablesDB.getColumn({
        databaseId: DATABASE_ID!,
        tableId: VITALS_TABLE,
        key,
      })
    ));

    if (columns.some((column, index) =>
      !matchesAppwriteColumnType(column, requiredColumns[index][1]) ||
      column.status !== "available"
    )) {
      throw new Error("VITALS_SCHEMA_NOT_READY");
    }
  } catch {
    throw new Error("VITALS_SCHEMA_NOT_READY");
  }
}

async function getPatientProfile(userId: string) {
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: PATIENT_COLLECTION_ID!,
    queries: [
      Query.equal("userId", [userId]),
      Query.limit(1),
    ],
  });

  return result.rows[0] ?? null;
}

async function getDoctorContext(): Promise<DoctorContext> {
  const account = await requireDoctor();
  requireClinicalConfig();

  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: DOCTOR_COLLECTION_ID!,
    queries: [
      Query.equal("userId", [account.$id]),
      Query.limit(1),
    ],
  });

  const profile = result.rows[0];

  if (!profile || profile.isActive !== true) {
    throw new Error("DOCTOR_PROFILE_INACTIVE");
  }

  return {
    userId: account.$id,
    doctorId: String(profile.$id),
    name: String(profile.name || account.name || "Doctor"),
  };
}

async function getAppointmentContextForDoctor(
  appointmentId: string
): Promise<AppointmentContext> {
  const doctor = await getDoctorContext();

  const appointment = await tablesDB.getRow({
    databaseId: DATABASE_ID!,
    tableId: APPOINTMENT_COLLECTION_ID!,
    rowId: appointmentId,
  });

  if (appointment.doctorId !== doctor.doctorId) {
    throw new Error("APPOINTMENT_NOT_ASSIGNED");
  }

  if (!["scheduled", "completed"].includes(String(appointment.status))) {
    throw new Error("APPOINTMENT_NOT_CLINICAL");
  }

  const appointmentTime = new Date(String(appointment.schedule)).getTime();

  if (!Number.isFinite(appointmentTime) || appointmentTime > Date.now()) {
    throw new Error("APPOINTMENT_NOT_STARTED");
  }

  const patient = await getPatientProfile(String(appointment.userId));

  if (!patient) {
    throw new Error("PATIENT_PROFILE_MISSING");
  }

  return { appointment, patient, doctor };
}

function getPatientRowIdFromAppointment(
  appointment: Record<string, unknown>
) {
  const relation = appointment.patient;

  if (typeof relation === "string") return relation;

  if (
    relation &&
    typeof relation === "object" &&
    "$id" in relation &&
    typeof (relation as { $id?: unknown }).$id === "string"
  ) {
    return (relation as { $id: string }).$id;
  }

  return undefined;
}

function getErrorCode(error: unknown) {
  return error && typeof error === "object"
    ? (error as { code?: number }).code
    : undefined;
}

export async function setDoctorAppointmentOutcome(
  appointmentId: string,
  outcome: "completed" | "no_show"
) {
  let transactionId: string | undefined;
  let transactionOpen = false;

  try {
    if (
      typeof appointmentId !== "string" ||
      !appointmentId.trim() ||
      !["completed", "no_show"].includes(outcome)
    ) {
      return {
        success: false as const,
        error: "Invalid appointment outcome request.",
      };
    }

    const doctor = await getDoctorContext();
    const appointmentSnapshot = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      rowId: appointmentId,
    });

    if (
      appointmentSnapshot.doctorId !== doctor.doctorId ||
      appointmentSnapshot.status !== "scheduled"
    ) {
      return {
        success: false as const,
        error: "This appointment is not assigned to your active schedule.",
      };
    }

    const scheduledAt = new Date(String(appointmentSnapshot.schedule)).getTime();

    if (!Number.isFinite(scheduledAt) || scheduledAt > Date.now()) {
      return {
        success: false as const,
        error: "The appointment time has not passed yet.",
      };
    }

    const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
    transactionId = transaction.$id;
    transactionOpen = true;

    const updated = await updateRowIfSnapshotCurrentInTransaction(
      tablesDB,
      {
        databaseId: DATABASE_ID!,
        tableId: APPOINTMENT_COLLECTION_ID!,
        rowId: appointmentId,
        expectedUpdatedAt: String(appointmentSnapshot.$updatedAt || ""),
        data: { status: outcome },
      },
      transactionId,
    );

    await tablesDB.updateTransaction({ transactionId, commit: true });
    transactionOpen = false;

    const sideEffects = await Promise.allSettled([
      createCarePulseNotification({
        recipientUserId: String(appointmentSnapshot.userId),
        recipientRole: "patient",
        type: outcome === "completed"
          ? "appointment_completed"
          : "appointment_no_show",
        title: outcome === "completed"
          ? "Appointment completed"
          : "Appointment marked no-show",
        message: outcome === "completed"
          ? "Your clinician has marked your appointment as completed."
          : "Your appointment has been marked as a no-show. Contact the clinic if you need help.",
        resourceType: "appointment",
        resourceId: String(updated.$id),
      }),
      createCarePulseAuditEvent({
        actorUserId: doctor.userId,
        actorRole: "doctor",
        action: outcome === "completed"
          ? "appointment.completed"
          : "appointment.no_show",
        resourceType: "appointment",
        resourceId: String(updated.$id),
        patientId: getPatientRowIdFromAppointment(
          appointmentSnapshot as Record<string, unknown>
        ),
        summary: outcome === "completed"
          ? "Doctor marked appointment completed."
          : "Doctor marked appointment no-show.",
      }),
    ]);
    const sideEffectWarning = sideEffects.some((result) =>
      result.status === "rejected" ||
      (result.status === "fulfilled" && result.value === false)
    );
    if (sideEffectWarning) {
      console.error("Appointment outcome saved but one or more follow-up events failed.");
    }

    revalidatePath("/doctor");
    revalidatePath("/admin");
    revalidatePath(
      "/patients/" + String(appointmentSnapshot.userId) + "/dashboard"
    );

    return {
      success: true as const,
      appointment: parseStringify(updated),
      warning: sideEffectWarning
        ? "The appointment outcome was saved, but an audit or notification event needs administrator review."
        : undefined,
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (
      code === 409 ||
      (error instanceof Error && error.message === ROW_SNAPSHOT_CONFLICT)
    ) {
      return {
        success: false as const,
        error: "This appointment changed while you were updating it. Refresh and try again.",
      };
    }

    if (code === 400) {
      return {
        success: false as const,
        error: "The Appwrite appointment status migration must be applied before recording outcomes.",
      };
    }

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Your doctor account is not authorised to update this appointment.",
      };
    }

    console.error("Doctor appointment outcome update failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The appointment outcome could not be saved.",
    };
  } finally {
    if (transactionOpen && transactionId) {
      try {
        await tablesDB.updateTransaction({ transactionId, rollback: true });
      } catch {
        // The transaction may have expired or already been finalized.
      }
    }
  }
}
export async function getAssignedPatientClinicalContext(appointmentId: string) {
  try {
    if (
      typeof appointmentId !== "string" ||
      !appointmentId.trim() ||
      appointmentId.length > 36
    ) {
      return {
        ready: false as const,
        reason: "Invalid appointment reference.",
        patient: null,
        consultations: [],
        recentPrescriptions: [],
        sharedDocuments: [],
        prescriptionReconciliationReady: false,
        vitalReadings: [],
        vitalsReady: false,
      };
    }

    const doctor = await getDoctorContext();

    const appointment = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      rowId: appointmentId,
    });

    if (appointment.doctorId !== doctor.doctorId) {
      return {
        ready: false as const,
        reason: "Patient information is available only to the doctor assigned to this appointment.",
        patient: null,
        consultations: [],
        recentPrescriptions: [],
        sharedDocuments: [],
        labOrders: [],
        labOrdersReady: false,
      };
    }

    if (!["scheduled", "completed"].includes(String(appointment.status))) {
      return {
        ready: false as const,
        reason: "Clinical history becomes available after the appointment is confirmed. Pending or cancelled requests do not grant access to the patient's medical history.",
        patient: null,
        consultations: [],
        recentPrescriptions: [],
        sharedDocuments: [],
        labOrders: [],
        labOrdersReady: false,
      };
    }

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: doctor.userId,
      actorRole: "doctor",
      action: "clinical.patient_context_viewed",
      resourceType: "patient",
      resourceId: String(appointment.userId),
      patientId: String(appointment.userId),
      summary: "Assigned doctor requested the patient's clinical context for a confirmed appointment.",
    });
    if (!canReleaseClinicalRead(auditRecorded)) {
      return {
        ready: false as const,
        reason: "Patient context is temporarily unavailable because access logging could not be completed. Please retry.",
        patient: null,
        consultations: [],
        recentPrescriptions: [],
        sharedDocuments: [],
        prescriptionReconciliationReady: false,
        vitalReadings: [],
        vitalsReady: false,
        labOrders: [],
        labOrdersReady: false,
      };
    }

    const patient = await getPatientProfile(String(appointment.userId));

    if (!patient) {
      return {
        ready: false as const,
        reason: "The patient registration record could not be found.",
        patient: null,
        consultations: [],
        recentPrescriptions: [],
        sharedDocuments: [],
        labOrders: [],
        labOrdersReady: false,
      };
    }

    let vitalReadings: Array<Record<string, unknown>> = [];
    let vitalsReady = false;

    try {
      await requireVitalSignsSchema();
      const vitalResult = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: VITALS_TABLE,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.equal("appointmentId", [String(appointment.$id)]),
          Query.orderDesc("recordedAt"),
          Query.limit(10),
        ],
      });
      vitalReadings = vitalResult.rows.map((row) => ({
        $id: String(row.$id),
        recordedAt: String(row.recordedAt || ""),
        ...(typeof row.systolicMmHg === "number" ? { systolicMmHg: row.systolicMmHg } : {}),
        ...(typeof row.diastolicMmHg === "number" ? { diastolicMmHg: row.diastolicMmHg } : {}),
        ...(typeof row.heartRateBpm === "number" ? { heartRateBpm: row.heartRateBpm } : {}),
        ...(typeof row.respiratoryRatePerMinute === "number" ? { respiratoryRatePerMinute: row.respiratoryRatePerMinute } : {}),
        ...(typeof row.oxygenSaturationPercent === "number" ? { oxygenSaturationPercent: row.oxygenSaturationPercent } : {}),
        ...(typeof row.temperatureTenthsC === "number" ? { temperatureTenthsC: row.temperatureTenthsC } : {}),
        ...(typeof row.weightGrams === "number" ? { weightGrams: row.weightGrams } : {}),
        ...(typeof row.heightMillimetres === "number" ? { heightMillimetres: row.heightMillimetres } : {}),
        notes: String(row.notes || ""),
      }));
      vitalsReady = true;
    } catch {
      // Vital signs are an optional, separately provisioned clinical workflow.
      vitalsReady = false;
    }

    let labOrders: Array<Record<string, unknown>> = [];
    let labOrdersReady = false;

    try {
      await requireLabOrderSchema();
      const labResult = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: LAB_ORDERS_TABLE,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.equal("doctorId", [doctor.doctorId]),
          Query.equal("appointmentId", [String(appointment.$id)]),
          Query.orderDesc("orderedAt"),
          Query.limit(50),
        ],
      });

      labOrders = labResult.rows.map((row) => ({
        $id: String(row.$id),
        testName: String(row.testName || ""),
        testCode: String(row.testCode || ""),
        priority: String(row.priority || "routine"),
        status: String(row.status || ""),
        clinicalQuestion: String(row.clinicalQuestion || ""),
        instructions: String(row.instructions || ""),
        orderedAt: String(row.orderedAt || ""),
        collectedAt: String(row.collectedAt || ""),
        processingAt: String(row.processingAt || ""),
        resultSummary: String(row.resultSummary || ""),
        resultDetails: String(row.resultDetails || ""),
        resultUrgency: String(row.resultUrgency || "routine"),
        cancellationReason: String(row.cancellationReason || ""),
        resultEnteredAt: String(row.resultEnteredAt || ""),
        reviewedAt: String(row.reviewedAt || ""),
      }));
      labOrdersReady = true;
    } catch {
      labOrdersReady = false;
    }

    let prescriptionReconciliationReady = false;
    try {
      await requirePrescriptionStatusSchema();
      prescriptionReconciliationReady = true;
    } catch {
      prescriptionReconciliationReady = false;
    }

    const [consultationResult, prescriptionResult, medicalRecordResult] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: CONSULTATION_COLLECTION_ID!,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.equal("status", ["signed", "amended"]),
          Query.limit(50),
        ],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: PRESCRIPTION_COLLECTION_ID!,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.limit(50),
        ],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: MEDICAL_RECORD_COLLECTION_ID!,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.limit(100),
        ],
      }),
    ]);

    const newestFirst = <T extends Record<string, unknown>>(rows: T[]) =>
      [...rows].sort((left, right) =>
        new Date(String(right.$createdAt || "")).getTime() -
        new Date(String(left.$createdAt || "")).getTime()
      );

    const consultations = newestFirst(consultationResult.rows as Array<Record<string, unknown>>)
      .slice(0, 5)
      .map((note) => ({
        $id: String(note.$id),
        diagnosis: String(note.diagnosis || ""),
        clinicalNotes: String(note.clinicalNotes || ""),
        assessment: String(note.assessment || ""),
        treatmentPlan: String(note.treatmentPlan || ""),
        followUpInstructions: String(note.followUpInstructions || ""),
        status: String(note.status || ""),
        signedAt: String(note.signedAt || note.$createdAt || ""),
      }));

    const recentPrescriptions = newestFirst(
      prescriptionResult.rows as Array<Record<string, unknown>>
    )
      .slice(0, 20)
      .map((prescription) => ({
        $id: String(prescription.$id),
        medicationName: String(prescription.medicationName || ""),
        strength: String(prescription.strength || ""),
        dosage: String(prescription.dosage || ""),
        route: String(prescription.route || ""),
        frequency: String(prescription.frequency || ""),
        duration: String(prescription.duration || ""),
        instructions: String(prescription.instructions || ""),
        status: String(prescription.status || "active"),
        prescribedAt: String(prescription.prescribedAt || prescription.$createdAt || ""),
        statusChangedAt: String(prescription.statusChangedAt || ""),
        statusChangeReason: String(prescription.statusChangeReason || ""),
      }));

    // Only explicit, current shares for this doctor are returned. Legacy documents
    // without sharingStatus and all private/revoked/other-doctor shares stay hidden.
    const sharedDocuments = newestFirst(
      medicalRecordResult.rows as Array<Record<string, unknown>>
    )
      .filter((record) =>
        record.sharingStatus === "shared" &&
        record.sharedWithDoctorId === doctor.doctorId
      )
      .slice(0, 20)
      .map((record) => ({
        $id: String(record.$id),
        title: String(record.title || "Medical document"),
        description: String(record.description || ""),
        category: String(record.category || "other"),
        createdAt: String(record.$createdAt || ""),
      }));

    const ageFromBirthDate = (() => {
      const birthDate = new Date(String(patient.birthDate));
      if (!Number.isFinite(birthDate.getTime())) return null;

      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const birthdayPending =
        today.getMonth() < birthDate.getMonth() ||
        (today.getMonth() === birthDate.getMonth() &&
          today.getDate() < birthDate.getDate());

      if (birthdayPending) age -= 1;

      return age >= 0 && age <= 125 ? age : null;
    })();

    return parseStringify({
      ready: true as const,
      patient: {
        name: String(patient.name || "Patient"),
        age: ageFromBirthDate,
        gender: String(patient.gender || ""),
        primaryPhysician: String(patient.primaryPhysician || ""),
        allergies: String(patient.allergies || ""),
        currentMedication: String(patient.currentMedication || ""),
        pastMedicalHistory: String(patient.pastMedicalHistory || ""),
        familyMedicalHistory: String(patient.familyMedicalHistory || ""),
        vitalReadings,
        vitalsReady,
        prescriptionReconciliationReady,
      },
      consultations,
      recentPrescriptions,
      sharedDocuments,
      labOrders,
      labOrdersReady,
    });
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
      ].includes(error.message)
    ) {
      return {
        ready: false as const,
        reason: "Your doctor session is not authorised to view this patient.",
        patient: null,
        consultations: [],
        recentPrescriptions: [],
        sharedDocuments: [],
        labOrders: [],
        labOrdersReady: false,
      };
    }

    console.error("Assigned patient context lookup failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      ready: false as const,
      reason: code === 404
        ? "The assigned patient context is unavailable."
        : "Patient clinical context could not be retrieved right now.",
      patient: null,
      consultations: [],
      recentPrescriptions: [],
      sharedDocuments: [],
      vitalReadings: [],
      vitalsReady: false,
      labOrders: [],
      labOrdersReady: false,
      prescriptionReconciliationReady: false,
    };
  }
}

export async function createClinicalNote(input: unknown) {
  try {
    const parsed = clinicalNoteSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Check the clinical note fields and try again.",
      };
    }

    const values = parsed.data;
    const context = await getAppointmentContextForDoctor(values.appointmentId);

    let status: "signed" | "amended" = "signed";

    if (values.amendsConsultationId) {
      const original = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: CONSULTATION_COLLECTION_ID!,
        rowId: values.amendsConsultationId,
      });

      if (
        original.doctorId !== context.doctor.doctorId ||
        original.patientId !== context.patient.$id ||
        original.appointmentId !== context.appointment.$id
      ) {
        throw new Error("AMENDMENT_TARGET_INVALID");
      }

      status = "amended";
    }

    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: CONSULTATION_COLLECTION_ID!,
      rowId: ID.unique(),
      data: {
        patientId: String(context.patient.$id),
        doctorId: context.doctor.doctorId,
        appointmentId: String(context.appointment.$id),
        diagnosis: values.diagnosis || "",
        clinicalNotes: values.clinicalNotes,
        assessment: values.assessment || "",
        treatmentPlan: values.treatmentPlan || "",
        followUpInstructions: values.followUpInstructions || "",
        status,
        signedAt: new Date().toISOString(),
        ...(values.amendsConsultationId
          ? { amendsConsultationId: values.amendsConsultationId }
          : {}),
      },
    });

    const sideEffects = await Promise.allSettled([
      createCarePulseNotification({
        recipientUserId: String(context.patient.userId),
        recipientRole: "patient",
        type: "consultation_signed",
        title: "Consultation note available",
        message: "Your clinician has added a signed consultation note to your care record.",
        resourceType: "consultation",
        resourceId: String(row.$id),
      }),
      createCarePulseAuditEvent({
        actorUserId: context.doctor.userId,
        actorRole: "doctor",
        action: status === "amended"
          ? "consultation.amended"
          : "consultation.signed",
        resourceType: "consultation",
        resourceId: String(row.$id),
        patientId: String(context.patient.$id),
        summary: "Doctor saved a signed consultation entry.",
      }),
    ]);
    const sideEffectWarning = sideEffects.some((result) =>
      result.status === "rejected" ||
      (result.status === "fulfilled" && result.value === false)
    );
    if (sideEffectWarning) {
      console.error("Clinical note saved but one or more follow-up events failed.");
    }

    revalidatePath("/doctor");
    revalidatePath(
      "/patients/" + String(context.appointment.userId) + "/dashboard"
    );

    return {
      success: true as const,
      note: parseStringify(row),
      warning: sideEffectWarning
        ? "The clinical note was saved, but an audit or notification event needs administrator review."
        : undefined,
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
        "APPOINTMENT_NOT_ASSIGNED",
        "APPOINTMENT_NOT_CLINICAL",
        "APPOINTMENT_NOT_STARTED",
        "PATIENT_PROFILE_MISSING",
        "AMENDMENT_TARGET_INVALID",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "This clinical note is not permitted for the selected appointment.",
      };
    }

    console.error("Clinical note creation failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The clinical note could not be saved.",
    };
  }
}

export async function recordPatientVitalSigns(input: unknown) {
  try {
    const parsed = vitalSignsSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Check the vital sign values. Enter both blood pressure values together and at least one measurement.",
      };
    }

    const values = parsed.data;
    const context = await getAppointmentContextForDoctor(values.appointmentId);

    await requireVitalSignsSchema();

    const data = Object.fromEntries(
      Object.entries({
        systolicMmHg: values.systolicMmHg,
        diastolicMmHg: values.diastolicMmHg,
        heartRateBpm: values.heartRateBpm,
        respiratoryRatePerMinute: values.respiratoryRatePerMinute,
        oxygenSaturationPercent: values.oxygenSaturationPercent,
        temperatureTenthsC: values.temperatureTenthsC,
        weightGrams: values.weightGrams,
        heightMillimetres: values.heightMillimetres,
        notes: values.notes,
      }).filter(([, value]) => value !== undefined)
    );

    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: VITALS_TABLE,
      rowId: ID.unique(),
      data: {
        patientId: String(context.patient.$id),
        doctorId: context.doctor.doctorId,
        recordedByUserId: context.doctor.userId,
        appointmentId: String(context.appointment.$id),
        recordedAt: new Date().toISOString(),
        ...data,
      },
    });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: context.doctor.userId,
      actorRole: "doctor",
      action: "patient.vitals_recorded",
      resourceType: "patient_vital",
      resourceId: String(row.$id),
      patientId: String(context.patient.$id),
      summary: "Doctor recorded structured patient observations for an assigned encounter.",
    });

    revalidatePath("/doctor");
    revalidatePath(
      "/patients/" + String(context.appointment.userId) + "/dashboard"
    );

    return {
      success: true as const,
      message: auditRecorded
        ? "Vital signs saved to the patient's clinical record."
        : "Vital signs saved, but the audit event needs administrator review.",
      warning: auditRecorded
        ? undefined
        : "The measurements were saved, but the audit event could not be recorded.",
      vitalRecord: parseStringify(row),
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (error instanceof Error && error.message === "VITALS_SCHEMA_NOT_READY") {
      return {
        success: false as const,
        error: "Structured vital signs are not provisioned yet. Ask the clinic administrator to complete the reviewed clinical workflow migration.",
      };
    }

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
        "APPOINTMENT_NOT_ASSIGNED",
        "APPOINTMENT_NOT_CLINICAL",
        "APPOINTMENT_NOT_STARTED",
        "PATIENT_PROFILE_MISSING",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Vital signs can only be recorded by the active doctor assigned to a started appointment.",
      };
    }

    console.error("Patient vital signs recording failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "Vital signs could not be saved. Please try again.",
    };
  }
}

export async function createLabOrder(input: unknown) {
  try {
    const parsed = labOrderSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Check the test name, priority and clinical details.",
      };
    }

    await requireLabOrderSchema();
    const values = parsed.data;
    const context = await getAppointmentContextForDoctor(values.appointmentId);

    const rowData = {
      patientId: String(context.patient.$id),
      doctorId: context.doctor.doctorId,
      appointmentId: String(context.appointment.$id),
      orderedByUserId: context.doctor.userId,
      testName: values.testName,
      testCode: values.testCode || "",
      priority: values.priority,
      status: "requested",
      clinicalQuestion: values.clinicalQuestion || "",
      instructions: values.instructions || "",
      orderedAt: new Date().toISOString(),
    };

    let row: Awaited<ReturnType<typeof tablesDB.createRow>>;
    try {
      row = await tablesDB.createRow({
        databaseId: DATABASE_ID!,
        tableId: LAB_ORDERS_TABLE,
        rowId: values.requestId,
        data: rowData,
      });
    } catch (error) {
      if (getErrorCode(error) !== 409) throw error;

      // The same browser submission may have reached Appwrite even if the
      // original HTTP response was lost. Return the matching row; never
      // convert a reused key with different clinical values into success.
      const existing = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: LAB_ORDERS_TABLE,
        rowId: values.requestId,
      });

      const sameSubmission =
        String(existing.patientId) === String(context.patient.$id) &&
        String(existing.doctorId) === String(context.doctor.doctorId) &&
        String(existing.appointmentId) === String(context.appointment.$id) &&
        String(existing.orderedByUserId) === String(context.doctor.userId) &&
        String(existing.testName) === values.testName &&
        String(existing.testCode || "") === (values.testCode || "") &&
        String(existing.priority) === values.priority &&
        String(existing.clinicalQuestion || "") === (values.clinicalQuestion || "") &&
        String(existing.instructions || "") === (values.instructions || "");

      if (!sameSubmission) {
        return {
          success: false as const,
          error: "This submission reference is already used for a different laboratory order. Refresh the encounter and try again.",
        };
      }

      revalidatePath("/doctor");
      revalidatePath("/admin/laboratory");
      revalidatePath(
        "/patients/" + String(context.appointment.userId) + "/dashboard"
      );

      return {
        success: true as const,
        duplicate: true as const,
        message: "This laboratory order was already saved. No duplicate test was created.",
        labOrder: parseStringify(existing),
      };
    }


    const sideEffects = await Promise.allSettled([
      createCarePulseAuditEvent({
        actorUserId: context.doctor.userId,
        actorRole: "doctor",
        action: "lab.order_created",
        resourceType: "lab_order",
        resourceId: String(row.$id),
        patientId: String(context.patient.$id),
        summary: "Doctor ordered a laboratory test for an assigned encounter.",
      }),
      createCarePulseNotification({
        recipientUserId: String(context.appointment.userId),
        recipientRole: "patient",
        type: "lab_order_created",
        title: "A laboratory test was ordered",
        message: "Your care team has added a laboratory test to your care plan. Results will appear after your ordering doctor reviews them.",
        resourceType: "lab_order",
        resourceId: String(row.$id),
      }),
    ]);
    const auditWarning = sideEffects.some((result) => result.status === "rejected" || (result.status === "fulfilled" && result.value === false));
    if (auditWarning) {
      console.error("Laboratory order saved but one or more follow-up events failed.");
    }

    revalidatePath("/doctor");
    revalidatePath("/admin/laboratory");
    revalidatePath(
      "/patients/" + String(context.appointment.userId) + "/dashboard"
    );

    return {
      success: true as const,
      message: auditWarning
        ? "Laboratory order created, but one or more audit/notification events need administrator review."
        : "Laboratory order created and added to the clinic work queue.",
      warning: auditWarning
        ? "The order was saved, but an audit or notification event could not be recorded."
        : undefined,
      labOrder: parseStringify(row),
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (error instanceof Error && error.message === "LAB_ORDER_SCHEMA_NOT_READY") {
      return {
        success: false as const,
        error: "Laboratory orders are not configured yet. Ask the clinic administrator to complete the reviewed clinical workflow migration.",
      };
    }

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
        "APPOINTMENT_NOT_ASSIGNED",
        "APPOINTMENT_NOT_CLINICAL",
        "APPOINTMENT_NOT_STARTED",
        "PATIENT_PROFILE_MISSING",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Only the active doctor assigned to a started appointment can order a test.",
      };
    }

    console.error("Laboratory order creation failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The laboratory order could not be created. Please try again.",
    };
  }
}

export async function getAdminLabOrderInbox() {
  try {
    await requireAdminPermission("lab:manage");
    await requireLabOrderSchema();

    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: LAB_ORDERS_TABLE,
      queries: [
        Query.equal("status", ["requested", "collected", "processing", "result_ready"]),
        Query.orderAsc("orderedAt"),
        Query.limit(100),
      ],
    });

    const orders = await Promise.all(result.rows.map(async (row) => {
      const [patient, doctor] = await Promise.all([
        tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: PATIENT_COLLECTION_ID!,
          rowId: String(row.patientId),
        }).catch(() => null),
        tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: DOCTOR_COLLECTION_ID!,
          rowId: String(row.doctorId),
        }).catch(() => null),
      ]);

      return {
        $id: String(row.$id),
        patientName: String(patient?.name || "Patient record unavailable"),
        doctorName: String(doctor?.name || "Doctor record unavailable"),
        appointmentId: String(row.appointmentId),
        testName: String(row.testName || ""),
        testCode: String(row.testCode || ""),
        priority: String(row.priority || "routine"),
        status: String(row.status || ""),
        clinicalQuestion: String(row.clinicalQuestion || ""),
        instructions: String(row.instructions || ""),
        orderedAt: String(row.orderedAt || ""),
        resultSummary: String(row.resultSummary || ""),
        resultUrgency: String(row.resultUrgency || "routine"),
        cancellationReason: String(row.cancellationReason || ""),
      };
    }));

    return {
      ready: true as const,
      orders,
      total: result.total,
      truncated: result.total > orders.length,
    };
  } catch (error: unknown) {
    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
    ) {
      return {
        ready: false as const,
        orders: [],
        total: 0,
        reason: "Administrator access is required to manage laboratory orders.",
      };
    }

    return {
      ready: false as const,
      orders: [],
      total: 0,
      reason: error instanceof Error && error.message === "LAB_ORDER_SCHEMA_NOT_READY"
        ? "The laboratory order table is not provisioned yet. Run the reviewed clinical workflow migration in the approved environment."
        : "The laboratory work queue could not be loaded. Please try again.",
    };
  }
}

export async function updateLabOrderProgress(input: unknown) {
  let transactionId: string | undefined;
  let transactionOpen = false;

  try {
    const parsed = labOrderProgressSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Check the laboratory status, result details or cancellation reason.",
      };
    }

    const admin = await requireAdminPermission("lab:manage");
    await requireLabOrderSchema();

    const values = parsed.data;
    const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
    transactionId = transaction.$id;
    transactionOpen = true;

    const order = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: LAB_ORDERS_TABLE,
      rowId: values.labOrderId,
      transactionId,
    });

    const transition = decideLabOrderProgress({
      currentStatus: String(order.status || ""),
      nextStatus: values.status,
      resultSummary: values.resultSummary,
      resultDetails: values.resultDetails,
      resultUrgency: values.resultUrgency,
      cancellationReason: values.cancellationReason,
    });

    if (!transition.allowed) {
      return {
        success: false as const,
        error: transition.reason,
      };
    }

    const now = new Date().toISOString();
    const updateData: Record<string, unknown> = {
      status: transition.status,
    };

    if (transition.status === "collected") {
      updateData.collectedAt = now;
    } else if (transition.status === "processing") {
      updateData.processingAt = now;
    } else if (transition.status === "result_ready") {
      updateData.resultSummary = transition.resultSummary;
      updateData.resultDetails = transition.resultDetails;
      updateData.resultUrgency = transition.resultUrgency;
      updateData.resultEnteredByUserId = admin.$id;
      updateData.resultEnteredAt = now;
    } else if (transition.status === "cancelled") {
      updateData.cancellationReason = transition.cancellationReason;
    }

    const updated = await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: LAB_ORDERS_TABLE,
      rowId: values.labOrderId,
      transactionId,
      data: updateData,
    });

    await tablesDB.updateTransaction({
      transactionId,
      commit: true,
    });
    transactionOpen = false;

    let patientUserId = "";
    if (transition.status === "cancelled") {
      try {
        const patientRow = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: PATIENT_COLLECTION_ID!,
          rowId: String(order.patientId),
        });
        patientUserId = String(patientRow.userId || "");
      } catch {
        // The committed cancellation remains valid; missing notification recipient
        // is surfaced in the side-effect warning below.
      }
    }

    const postCommitEffects = await Promise.allSettled([
      createCarePulseAuditEvent({
        actorUserId: admin.$id,
        actorRole: "admin",
        action: transition.status === "result_ready"
          ? "lab.result_entered"
          : transition.status === "cancelled"
            ? "lab.order_cancelled"
            : "lab.order_progress_updated",
        resourceType: "lab_order",
        resourceId: String(updated.$id),
        patientId: String(order.patientId),
        summary: transition.status === "result_ready"
          ? "Authorized clinic staff entered a laboratory result pending clinician review."
          : transition.status === "cancelled"
            ? "Authorized clinic staff cancelled a laboratory order before processing."
            : "Authorized clinic staff updated laboratory order progress.",
      }),
      ...(transition.status === "result_ready"
        ? [createCarePulseNotification({
            recipientUserId: String(order.orderedByUserId),
            recipientRole: "doctor",
            type: "lab_result_ready",
            title: transition.resultUrgency === "urgent"
              ? "Urgent laboratory result awaiting review"
              : "Laboratory result awaiting review",
            message: transition.resultUrgency === "urgent"
              ? "An urgent laboratory report is ready for your review. Please review it promptly."
              : "A laboratory report for your patient is ready for your review.",
            resourceType: "lab_order",
            resourceId: String(updated.$id),
          })]
        : []),
      ...(transition.status === "cancelled"
        ? [
            createCarePulseNotification({
              recipientUserId: String(order.orderedByUserId),
              recipientRole: "doctor",
              type: "lab_order_cancelled",
              title: "Laboratory order cancelled",
              message: "A laboratory order for your patient was cancelled before processing. Review the reason in the encounter.",
              resourceType: "lab_order",
              resourceId: String(updated.$id),
            }),
            ...(patientUserId
              ? [createCarePulseNotification({
                  recipientUserId: patientUserId,
                  recipientRole: "patient",
                  type: "lab_order_cancelled",
                  title: "A laboratory test was cancelled",
                  message: "A test in your care plan was cancelled. Sign in to CarePulse or contact your clinic if you need clarification.",
                  resourceType: "lab_order",
                  resourceId: String(updated.$id),
                })]
              : []),
          ]
        : []),
    ]);
    const auditWarning =
      postCommitEffects.some((result) => result.status === "rejected" || (result.status === "fulfilled" && result.value === false)) ||
      (transition.status === "cancelled" && !patientUserId);
    if (auditWarning) {
      console.error("Laboratory order updated but one or more follow-up events failed.");
    }

    revalidatePath("/admin/laboratory");
    revalidatePath("/doctor");
    if (patientUserId) {
      revalidatePath("/patients/" + patientUserId + "/dashboard");
    }

    return {
      success: true as const,
      status: transition.status,
      message: transition.status === "result_ready"
        ? "Result saved and sent to the ordering doctor for review. It is not visible to the patient yet."
        : transition.status === "cancelled"
          ? "Laboratory order cancelled."
          : transition.status === "collected"
            ? "Sample collection recorded."
            : "Laboratory order moved to processing.",
      warning: auditWarning
        ? "The status was saved, but one or more audit/notification events could not be recorded. Administrator review is required."
        : undefined,
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (code === 409) {
      return {
        success: false as const,
        error: "This laboratory order changed in another session. Refresh the queue and try again.",
      };
    }

    if (error instanceof Error && error.message === "LAB_ORDER_SCHEMA_NOT_READY") {
      return {
        success: false as const,
        error: "Laboratory order schema is not ready. No order was changed.",
      };
    }

    console.error("Laboratory progress update failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The laboratory order could not be updated. Please try again.",
    };
  } finally {
    if (transactionOpen && transactionId) {
      try {
        await tablesDB.updateTransaction({ transactionId, rollback: true });
      } catch {
        // The transaction may have expired or been committed already.
      }
    }
  }
}

export async function reviewLabOrderResult(labOrderId: string) {
  let transactionId: string | undefined;
  let transactionOpen = false;

  try {
    if (
      typeof labOrderId !== "string" ||
      !labOrderId.trim() ||
      labOrderId.length > 36
    ) {
      return {
        success: false as const,
        error: "Invalid laboratory order reference.",
      };
    }

    await requireLabOrderSchema();
    const doctor = await getDoctorContext();

    const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
    transactionId = transaction.$id;
    transactionOpen = true;

    const order = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: LAB_ORDERS_TABLE,
      rowId: labOrderId,
      transactionId,
    });

    if (!canDoctorReviewLabResult({
      status: String(order.status || ""),
      orderDoctorId: String(order.doctorId || ""),
      authenticatedDoctorId: doctor.doctorId,
    })) {
      return {
        success: false as const,
        error: "Only the original ordering doctor can review a result that is ready for review.",
      };
    }

    const appointment = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      rowId: String(order.appointmentId),
    });
    const patient = await getPatientProfile(String(appointment.userId));

    if (
      !patient ||
      appointment.doctorId !== doctor.doctorId ||
      String(patient.$id) !== String(order.patientId)
    ) {
      return {
        success: false as const,
        error: "The laboratory order no longer matches this doctor's patient and encounter.",
      };
    }

    const reviewedAt = new Date().toISOString();
    const updated = await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: LAB_ORDERS_TABLE,
      rowId: labOrderId,
      transactionId,
      data: {
        status: "reviewed",
        reviewedByUserId: doctor.userId,
        reviewedAt,
      },
    });

    await tablesDB.updateTransaction({
      transactionId,
      commit: true,
    });
    transactionOpen = false;

    const postReviewEffects = await Promise.allSettled([
      createCarePulseAuditEvent({
        actorUserId: doctor.userId,
        actorRole: "doctor",
        action: "lab.result_reviewed",
        resourceType: "lab_order",
        resourceId: labOrderId,
        patientId: String(patient.$id),
        summary: "The ordering doctor reviewed a laboratory result for the patient.",
      }),
      createCarePulseNotification({
        recipientUserId: String(appointment.userId),
        recipientRole: "patient",
        type: "lab_result_available",
        title: "Your laboratory result is available",
        message: "Your ordering doctor has reviewed your laboratory result. Sign in to your CarePulse portal to view it.",
        resourceType: "lab_order",
        resourceId: labOrderId,
      }),
    ]);
    const auditWarning = postReviewEffects.some((result) => result.status === "rejected" || (result.status === "fulfilled" && result.value === false));
    if (auditWarning) {
      console.error("Laboratory result released but one or more follow-up events failed.");
    }

    revalidatePath("/doctor");
    revalidatePath(
      "/patients/" + String(appointment.userId) + "/dashboard"
    );
    revalidatePath("/admin/laboratory");

    return {
      success: true as const,
      message: auditWarning
        ? "Laboratory result reviewed and released, but its audit event requires administrator review."
        : "Laboratory result reviewed. It is now available in the patient's portal.",
      warning: auditWarning
        ? "The review was saved, but its audit event could not be recorded."
        : undefined,
      labOrder: parseStringify(updated),
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (code === 409) {
      return {
        success: false as const,
        error: "This laboratory result was updated in another session. Refresh the clinical record.",
      };
    }

    if (error instanceof Error && error.message === "LAB_ORDER_SCHEMA_NOT_READY") {
      return {
        success: false as const,
        error: "Laboratory orders are not provisioned yet.",
      };
    }

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Your active doctor account is required to review this result.",
      };
    }

    console.error("Laboratory result review failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The laboratory result could not be reviewed. Please try again.",
    };
  } finally {
    if (transactionOpen && transactionId) {
      try {
        await tablesDB.updateTransaction({ transactionId, rollback: true });
      } catch {
        // The transaction may have expired or been committed already.
      }
    }
  }
}

export async function createPrescription(input: unknown) {
  try {
    const parsed = prescriptionSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Check the prescription details and try again.",
      };
    }

    const values = parsed.data;
    const context = await getAppointmentContextForDoctor(values.appointmentId);

    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: PRESCRIPTION_COLLECTION_ID!,
      rowId: ID.unique(),
      data: {
        patientId: String(context.patient.$id),
        doctorId: context.doctor.doctorId,
        appointmentId: String(context.appointment.$id),
        medicationName: values.medicationName,
        strength: values.strength || "",
        dosage: values.dosage,
        route: values.route,
        frequency: values.frequency,
        duration: values.duration,
        quantity: values.quantity,
        refills: values.refills,
        instructions: values.instructions || "",
        status: "active",
        prescribedAt: new Date().toISOString(),
      },
    });

    const sideEffects = await Promise.allSettled([
      createCarePulseNotification({
        recipientUserId: String(context.patient.userId),
        recipientRole: "patient",
        type: "prescription_issued",
        title: "New prescription issued",
        message: "Your clinician has issued a prescription. Review it in your patient portal.",
        resourceType: "prescription",
        resourceId: String(row.$id),
      }),
      createCarePulseAuditEvent({
        actorUserId: context.doctor.userId,
        actorRole: "doctor",
        action: "prescription.issued",
        resourceType: "prescription",
        resourceId: String(row.$id),
        patientId: String(context.patient.$id),
        summary: "Doctor issued a prescription.",
      }),
    ]);
    const sideEffectWarning = sideEffects.some((result) =>
      result.status === "rejected" ||
      (result.status === "fulfilled" && result.value === false)
    );
    if (sideEffectWarning) {
      console.error("Prescription issue saved but one or more follow-up events failed.");
    }

    revalidatePath("/doctor");
    revalidatePath(
      "/patients/" + String(context.appointment.userId) + "/dashboard"
    );

    return {
      success: true as const,
      prescription: parseStringify(row),
      warning: sideEffectWarning
        ? "The prescription was saved, but an audit or notification event needs administrator review."
        : undefined,
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
        "APPOINTMENT_NOT_ASSIGNED",
        "APPOINTMENT_NOT_CLINICAL",
        "APPOINTMENT_NOT_STARTED",
        "PATIENT_PROFILE_MISSING",
        "APPOINTMENT_NOT_OWNED",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "This prescription is not permitted for the selected appointment.",
      };
    }

    console.error("Prescription creation failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The prescription could not be saved.",
    };
  }
}

export async function updatePrescriptionStatus(input: unknown) {
  let transactionId: string | undefined;
  let transactionOpen = false;

  try {
    const parsed = prescriptionStatusUpdateSchema.safeParse(input);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Choose a valid final prescription status and enter a reason.",
      };
    }

    await requirePrescriptionStatusSchema();

    const values = parsed.data;
    const doctor = await getDoctorContext();

    // Keep the conditional status transition inside one short Appwrite transaction.
    // Two concurrent requests may both start, but only one can commit the row change.
    const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
    transactionId = transaction.$id;
    transactionOpen = true;

    const prescription = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: PRESCRIPTION_COLLECTION_ID!,
      rowId: values.prescriptionId,
      transactionId,
    });

    const transition = decidePrescriptionStatusTransition({
      currentStatus: String(prescription.status || ""),
      nextStatus: values.status,
      reason: values.reason,
    });

    if (!transition.allowed) {
      return {
        success: false as const,
        error: transition.reason,
      };
    }

    const appointmentId = String(prescription.appointmentId || "");

    if (!appointmentId) {
      return {
        success: false as const,
        error: "This prescription has no verifiable source encounter.",
      };
    }

    const appointment = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      rowId: appointmentId,
    });

    const patient = await getPatientProfile(String(appointment.userId));
    const appointmentTime = new Date(String(appointment.schedule)).getTime();

    if (
      !patient ||
      prescription.doctorId !== doctor.doctorId ||
      String(prescription.patientId) !== String(patient.$id) ||
      appointment.doctorId !== doctor.doctorId ||
      !Number.isFinite(appointmentTime) ||
      appointmentTime > Date.now()
    ) {
      return {
        success: false as const,
        error: "Only the original active prescribing doctor can reconcile this prescription for its original patient and started encounter.",
      };
    }

    // If another request changed the prescription after our transactional read,
    // Appwrite rejects the commit with a conflict rather than allowing a lost update.
    const changedAt = new Date().toISOString();
    const updated = await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: PRESCRIPTION_COLLECTION_ID!,
      rowId: values.prescriptionId,
      transactionId,
      data: {
        status: transition.status,
        statusChangedAt: changedAt,
        statusChangedByUserId: doctor.userId,
        statusChangeReason: transition.reason,
      },
    });

    await tablesDB.updateTransaction({
      transactionId,
      commit: true,
    });
    transactionOpen = false;

    const auditResult = await Promise.allSettled([
      createCarePulseAuditEvent({
        actorUserId: doctor.userId,
        actorRole: "doctor",
        action: transition.status === "completed"
          ? "prescription.completed"
          : "prescription.discontinued",
        resourceType: "prescription",
        resourceId: String(updated.$id),
        patientId: String(patient.$id),
        summary: transition.status === "completed"
          ? "Prescribing doctor marked a prescription completed."
          : "Prescribing doctor discontinued a prescription.",
      }),
    ]);

    revalidatePath("/doctor");
    revalidatePath(
      "/patients/" + String(appointment.userId) + "/dashboard"
    );

    const auditWarning = auditResult.some((result) => result.status === "rejected" || (result.status === "fulfilled" && result.value === false));

    if (auditWarning) {
      console.error("Prescription status changed but audit event failed.");
    }

    return {
      success: true as const,
      status: transition.status,
      message: transition.status === "completed"
        ? "Prescription marked as completed."
        : "Prescription discontinued and recorded in the patient's medication history.",
      warning: auditWarning
        ? "The status was saved, but its audit event could not be recorded. Administrator review is required."
        : undefined,
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (code === 409) {
      return {
        success: false as const,
        error: "This prescription was updated by another action. Refresh the clinical record before trying again.",
      };
    }

    if (
      error instanceof Error &&
      error.message === "PRESCRIPTION_RECONCILIATION_SCHEMA_NOT_READY"
    ) {
      return {
        success: false as const,
        error: "Prescription reconciliation is not provisioned yet. Ask the clinic administrator to complete the reviewed clinical migration.",
      };
    }

    if (code === 404) {
      return {
        success: false as const,
        error: "This prescription or its source encounter is unavailable.",
      };
    }

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Only the active original prescribing doctor can reconcile this prescription.",
      };
    }

    console.error("Prescription reconciliation failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The prescription status could not be updated. Please try again.",
    };
  } finally {
    if (transactionOpen && transactionId) {
      try {
        await tablesDB.updateTransaction({
          transactionId,
          rollback: true,
        });
      } catch {
        // The transaction may have expired or already been finalized.
      }
    }
  }
}

export async function getPatientClinicalData() {
  try {
    const account = await requirePatient();
    requireClinicalConfig();

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "patient",
      action: "clinical.patient_records_viewed",
      resourceType: "patient",
      resourceId: account.$id,
      patientId: account.$id,
      summary: "Patient requested their own medical records and released results.",
    });
    if (!canReleaseClinicalRead(auditRecorded)) {
      return {
        ready: false as const,
        reason: "Medical records are temporarily unavailable because access logging could not be completed. Please retry.",
        records: [],
        prescriptions: [],
        consultations: [],
        vitals: [],
        vitalsReady: false,
        labOrders: [],
        labOrdersReady: false,
        sharingReady: false,
      };
    }

    const patient = await getPatientProfile(account.$id);

    let sharingReady = false;
    try {
      await requireMedicalRecordSharingSchema();
      sharingReady = true;
    } catch {
      // Patient records remain readable while optional sharing awaits migration.
    }

    if (!patient) {
      return {
        ready: false as const,
        reason: "Complete your patient registration to access medical records.",
        records: [],
        prescriptions: [],
        consultations: [],
        vitals: [],
        vitalsReady: false,
        labOrders: [],
        labOrdersReady: false,
        sharingReady: false,
      };
    }


    let vitalRows: Array<Record<string, unknown>> = [];
    let vitalsReady = false;

    let labOrders: Array<Record<string, unknown>> = [];
    let labOrdersReady = false;

    try {
      await requireLabOrderSchema();
      const labResult = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: LAB_ORDERS_TABLE,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.orderDesc("orderedAt"),
          Query.limit(50),
        ],
      });

      labOrders = labResult.rows.map((row) => {
        const resultReleased = canPatientViewLabResult({
          status: String(row.status || ""),
          reviewedAt: typeof row.reviewedAt === "string" ? row.reviewedAt : null,
          reviewedByUserId: typeof row.reviewedByUserId === "string" ? row.reviewedByUserId : null,
        });

        return {
          $id: String(row.$id),
          testName: String(row.testName || ""),
          testCode: String(row.testCode || ""),
          priority: String(row.priority || "routine"),
          status: String(row.status || ""),
          orderedAt: String(row.orderedAt || ""),
          collectedAt: String(row.collectedAt || ""),
          resultEnteredAt: String(row.resultEnteredAt || ""),
          reviewedAt: resultReleased ? String(row.reviewedAt || "") : "",
          resultReleased,
          ...(resultReleased
            ? {
                resultSummary: String(row.resultSummary || ""),
                resultDetails: String(row.resultDetails || ""),
                resultUrgency: String(row.resultUrgency || "routine"),
              }
            : {}),
          cancellationReason: String(row.cancellationReason || ""),
        };
      });
      labOrdersReady = true;
    } catch {
      // Laboratory results are optional until the reviewed migration is applied.
      labOrdersReady = false;
    }

    try {
      await requireVitalSignsSchema();
      const vitalResult = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: VITALS_TABLE,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.orderDesc("recordedAt"),
          Query.limit(25),
        ],
      });
      vitalRows = vitalResult.rows.map((row) => ({
        $id: String(row.$id),
        recordedAt: String(row.recordedAt || ""),
        ...(typeof row.systolicMmHg === "number" ? { systolicMmHg: row.systolicMmHg } : {}),
        ...(typeof row.diastolicMmHg === "number" ? { diastolicMmHg: row.diastolicMmHg } : {}),
        ...(typeof row.heartRateBpm === "number" ? { heartRateBpm: row.heartRateBpm } : {}),
        ...(typeof row.respiratoryRatePerMinute === "number" ? { respiratoryRatePerMinute: row.respiratoryRatePerMinute } : {}),
        ...(typeof row.oxygenSaturationPercent === "number" ? { oxygenSaturationPercent: row.oxygenSaturationPercent } : {}),
        ...(typeof row.temperatureTenthsC === "number" ? { temperatureTenthsC: row.temperatureTenthsC } : {}),
        ...(typeof row.weightGrams === "number" ? { weightGrams: row.weightGrams } : {}),
        ...(typeof row.heightMillimetres === "number" ? { heightMillimetres: row.heightMillimetres } : {}),
        notes: String(row.notes || ""),
      }));
      vitalsReady = true;
    } catch {
      // A missing optional vitals table must not block existing patient records.
      vitalsReady = false;
    }

    const [records, prescriptions, consultations] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: MEDICAL_RECORD_COLLECTION_ID!,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.limit(50),
        ],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: PRESCRIPTION_COLLECTION_ID!,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.limit(50),
        ],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: CONSULTATION_COLLECTION_ID!,
        queries: [
          Query.equal("patientId", [String(patient.$id)]),
          Query.equal("status", ["signed", "amended"]),
          Query.limit(50),
        ],
      }),
    ]);

    const sortNewest = (rows: Array<Record<string, unknown>>) =>
      rows.sort((left, right) => {
        return (
          new Date(String(right.$createdAt)).getTime() -
          new Date(String(left.$createdAt)).getTime()
        );
      });

    const sharedDoctorIds = Array.from(new Set(
      records.rows
        .filter((record) =>
          ["shared", "revoked"].includes(String(record.sharingStatus || "")) &&
          typeof record.sharedWithDoctorId === "string" &&
          record.sharedWithDoctorId
        )
        .map((record) => String(record.sharedWithDoctorId))
    ));

    const doctorNames = new Map<string, string>();
    await Promise.all(sharedDoctorIds.map(async (doctorId) => {
      try {
        const doctor = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: DOCTOR_COLLECTION_ID!,
          rowId: doctorId,
        });

        doctorNames.set(
          doctorId,
          doctor.isActive === true
            ? String(doctor.name || "Primary physician")
            : String(doctor.name || "Doctor") + " (inactive profile; access unavailable)"
        );
      } catch {
        doctorNames.set(doctorId, "Unavailable doctor profile");
      }
    }));

    const patientRecords = sortNewest([...records.rows]).map((record) => ({
      ...record,
      sharedWithDoctorName: typeof record.sharedWithDoctorId === "string"
        ? doctorNames.get(record.sharedWithDoctorId) || ""
        : "",
    }));

    return parseStringify({
      ready: true as const,
      records: patientRecords,
      prescriptions: sortNewest([...prescriptions.rows]),
      consultations: sortNewest([...consultations.rows]),
      vitals: vitalRows,
      vitalsReady,
      labOrders,
      labOrdersReady,
      sharingReady,
    });
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (code === 400 || code === 404) {
      return {
        ready: false as const,
        reason: "Medical records and prescriptions are waiting for the clinical tables to be provisioned.",
        records: [],
        prescriptions: [],
        consultations: [],
        vitals: [],
        vitalsReady: false,
        labOrders: [],
        labOrdersReady: false,
        sharingReady: false,
      };
    }

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
    ) {
      throw new Error("Your patient session has expired.");
    }

    console.error("Patient clinical data lookup failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      ready: false as const,
      reason: "Medical records could not be retrieved right now.",
      records: [],
      prescriptions: [],
      consultations: [],
      vitals: [],
      vitalsReady: false,
      labOrders: [],
      labOrdersReady: false,
      sharingReady: false,
    };
  }
}

export async function getDoctorSharedMedicalRecords() {
  try {
    const doctor = await getDoctorContext();
    await requireMedicalRecordSharingSchema();

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: doctor.userId,
      actorRole: "doctor",
      action: "medical_record.shared_inbox_viewed",
      resourceType: "doctor",
      resourceId: doctor.doctorId,
      summary: "Doctor requested the list of medical documents explicitly shared with their profile.",
    });
    if (!canReleaseClinicalRead(auditRecorded)) {
      return {
        ready: false as const,
        documents: [],
        total: 0,
        reason: "The shared medical-document inbox is temporarily unavailable because access logging could not be completed. Please retry.",
      };
    }

    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: MEDICAL_RECORD_COLLECTION_ID!,
      queries: [
        Query.equal("sharedWithDoctorId", [doctor.doctorId]),
        Query.equal("sharingStatus", ["shared"]),
        Query.limit(100),
      ],
    });

    const records = [...result.rows]
      .sort((left, right) =>
        new Date(String(right.$createdAt || "")).getTime() -
        new Date(String(left.$createdAt || "")).getTime()
      );

    const documents = (await Promise.all(records.map(async (record) => {
      try {
        const patient = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: PATIENT_COLLECTION_ID!,
          rowId: String(record.patientId),
        });

        return {
          $id: String(record.$id),
          title: String(record.title || "Medical document"),
          description: String(record.description || ""),
          category: String(record.category || "other"),
          createdAt: String(record.$createdAt || ""),
          patientName: String(patient.name || "Patient"),
        };
      } catch {
        // Orphaned records do not reveal a document or patient identifier.
        return null;
      }
    }))).filter((document): document is NonNullable<typeof document> => document !== null);

    return parseStringify({
      ready: true as const,
      documents,
      total: documents.length,
    });
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (error instanceof Error && error.message === "MEDICAL_RECORD_SHARING_SCHEMA_NOT_READY") {
      return {
        ready: false as const,
        documents: [],
        total: 0,
        reason: "Patient document sharing is not configured yet. Ask the clinic administrator to complete the reviewed clinical workflow migration.",
      };
    }

    if (code === 400 || code === 404) {
      return {
        ready: false as const,
        documents: [],
        total: 0,
        reason: "The shared medical-document inbox is waiting for the clinical sharing schema.",
      };
    }

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN", "DOCTOR_PROFILE_INACTIVE"].includes(error.message)
    ) {
      return {
        ready: false as const,
        documents: [],
        total: 0,
        reason: "Your active doctor session is required to view shared documents.",
      };
    }

    console.error("Doctor shared-document inbox lookup failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      ready: false as const,
      documents: [],
      total: 0,
      reason: "Shared medical documents could not be retrieved right now.",
    };
  }
}

export async function getDoctorClinicalData() {
  try {
    const doctor = await getDoctorContext();

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: doctor.userId,
      actorRole: "doctor",
      action: "clinical.doctor_dashboard_viewed",
      resourceType: "doctor",
      resourceId: doctor.doctorId,
      summary: "Doctor requested their clinical dashboard records and review queue.",
    });
    if (!canReleaseClinicalRead(auditRecorded)) {
      return {
        ready: false as const,
        reason: "Clinical dashboard data is temporarily unavailable because access logging could not be completed. Please retry.",
        notes: [],
        prescriptions: [],
        labOrders: [],
        labOrdersReady: false,
        labOrdersReason: "Clinical data is unavailable until access logging succeeds.",
      };
    }

    const [notes, prescriptions] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: CONSULTATION_COLLECTION_ID!,
        queries: [
          Query.equal("doctorId", [doctor.doctorId]),
          Query.limit(100),
        ],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: PRESCRIPTION_COLLECTION_ID!,
        queries: [
          Query.equal("doctorId", [doctor.doctorId]),
          Query.limit(100),
        ],
      }),
    ]);

    const sortNewest = (rows: Array<Record<string, unknown>>) =>
      rows.sort((left, right) => {
        return (
          new Date(String(right.$createdAt)).getTime() -
          new Date(String(left.$createdAt)).getTime()
        );
      });

    let labOrders: Array<Record<string, unknown>> = [];
    let labOrdersReady = false;
    let labOrdersReason = "Laboratory review is not configured yet.";
    try {
      await requireLabOrderSchema();
      const labResult = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: LAB_ORDERS_TABLE,
        queries: [
          Query.equal("doctorId", [doctor.doctorId]),
          Query.limit(100),
        ],
      });
      labOrders = sortNewest([...labResult.rows]);
      labOrdersReady = true;
      labOrdersReason = "";
    } catch (labError) {
      const labCode = getErrorCode(labError);
      labOrdersReason = labCode === 400 || labCode === 404
        ? "Laboratory orders are waiting for the clinical workflow schema."
        : "Laboratory review items could not be retrieved right now.";
      if (labCode !== 400 && labCode !== 404) {
        console.error("Doctor laboratory review queue lookup failed:", { code: labCode });
      }
    }

    return parseStringify({
      ready: true as const,
      doctor,
      notes: sortNewest([...notes.rows]),
      prescriptions: sortNewest([...prescriptions.rows]),
      labOrders,
      labOrdersReady,
      labOrdersReason,
    });
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (code === 400 || code === 404) {
      return {
        ready: false as const,
        reason: "Clinical notes and prescriptions are waiting for the clinical tables to be provisioned.",
        notes: [],
        prescriptions: [],
        labOrders: [],
        labOrdersReady: false,
        labOrdersReason: "Laboratory review is not configured yet.",
      };
    }

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
      ].includes(error.message)
    ) {
      throw new Error("Your doctor session is not authorised.");
    }

    console.error("Doctor clinical data lookup failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      ready: false as const,
      reason: "Clinical records could not be retrieved right now.",
      notes: [],
      prescriptions: [],
      labOrders: [],
      labOrdersReady: false,
      labOrdersReason: "Laboratory review is not configured yet.",
    };
  }
}

function verifyFileSignature(bytes: Uint8Array, mimeType: string) {
  if (mimeType === "application/pdf") {
    return [0x25, 0x50, 0x44, 0x46, 0x2d].every(
      (value, index) => bytes[index] === value
    );
  }

  if (mimeType === "image/png") {
    return (
      bytes.length >= 8 &&
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }

  if (mimeType === "image/jpeg") {
    return (
      bytes.length >= 3 &&
      bytes[0] === 0xff &&
      bytes[1] === 0xd8 &&
      bytes[2] === 0xff
    );
  }

  return false;
}

export async function uploadMedicalRecord(formData: FormData) {
  let uploadedFileId: string | undefined;
  let medicalRecordId: string | undefined;
  let recordCreationAttempted = false;

  try {
    requireClinicalConfig();

    if (!BUCKET_ID) {
      throw new Error("DOCUMENT_BUCKET_NOT_CONFIGURED");
    }

    const metadata = recordMetadataSchema.safeParse({
      title: formData.get("title"),
      description: formData.get("description") || undefined,
      category: formData.get("category"),
      appointmentId: formData.get("appointmentId") || undefined,
      shareWithPrimaryDoctor: formData.get("shareWithPrimaryDoctor") === "on",
    });

    if (!metadata.success) {
      return {
        success: false as const,
        error: "Enter a title and choose a valid document category.",
      };
    }

    const file = formData.get("file");

    if (!(file instanceof Blob) || file.size === 0) {
      return {
        success: false as const,
        error: "Choose a document to upload.",
      };
    }

    const allowedMimeTypes = [
      "application/pdf",
      "image/jpeg",
      "image/png",
    ];

    if (
      file.size > 10 * 1024 * 1024 ||
      !allowedMimeTypes.includes(file.type)
    ) {
      return {
        success: false as const,
        error: "Only PDF, JPG and PNG files up to 10 MB are accepted.",
      };
    }

    const bytes = new Uint8Array(await file.arrayBuffer());

    if (!verifyFileSignature(bytes, file.type)) {
      return {
        success: false as const,
        error: "The document contents do not match the selected file type.",
      };
    }

    let patientId: string;
    let uploadedByUserId: string;
    let uploadedByRole: "patient" | "doctor";
    let doctorId: string | undefined;
    let appointmentId: string | undefined;
    let patientUserId: string;
    let sharedWithDoctorId: string | undefined;
    let sharedWithDoctorUserId: string | undefined;

    let patientAccount: Awaited<ReturnType<typeof requirePatient>> | null = null;

    try {
      patientAccount = await requirePatient();
    } catch (authError: unknown) {
      if (
        !(authError instanceof Error) ||
        !["UNAUTHORIZED", "FORBIDDEN"].includes(authError.message)
      ) {
        throw authError;
      }
    }

    if (patientAccount) {
      const patient = await getPatientProfile(patientAccount.$id);

      if (!patient) {
        return {
          success: false as const,
          error: "Complete patient registration before uploading medical records.",
        };
      }

      patientId = String(patient.$id);
      patientUserId = patientAccount.$id;
      uploadedByUserId = patientAccount.$id;
      uploadedByRole = "patient";

      if (metadata.data.shareWithPrimaryDoctor) {
        await requireMedicalRecordSharingSchema();
        const primaryDoctorId = String(patient.primaryDoctorId || "");

        if (!primaryDoctorId || !DOCTOR_COLLECTION_ID) {
          return {
            success: false as const,
            error: "Choose an active primary physician in your profile before sharing this document.",
          };
        }

        const primaryDoctor = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: DOCTOR_COLLECTION_ID,
          rowId: primaryDoctorId,
        });

        if (primaryDoctor.isActive !== true) {
          return {
            success: false as const,
            error: "Your selected primary physician is no longer active. Update your profile before sharing this document.",
          };
        }

        sharedWithDoctorId = primaryDoctorId;
        sharedWithDoctorUserId = String(primaryDoctor.userId || "");
      }

      if (metadata.data.appointmentId) {
        const patientAppointment = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: metadata.data.appointmentId,
        });

        if (patientAppointment.userId !== patientAccount.$id) {
          throw new Error("APPOINTMENT_NOT_OWNED");
        }

        appointmentId = String(patientAppointment.$id);
      }
    } else {
      if (!metadata.data.appointmentId) {
        throw new Error("DOCTOR_UPLOAD_REQUIRES_APPOINTMENT");
      }

      const context = await getAppointmentContextForDoctor(
        metadata.data.appointmentId
      );

      patientId = String(context.patient.$id);
      patientUserId = String(context.appointment.userId);
      uploadedByUserId = context.doctor.userId;
      uploadedByRole = "doctor";
      doctorId = context.doctor.doctorId;
      appointmentId = String(context.appointment.$id);
    }

    const originalName = file instanceof File ? file.name : "medical-record";
    const safeName = originalName
      .split(/[\\/]/)
      .pop()!
      .replace(/[^a-zA-Z0-9._-]/g, "_")
      .slice(-140);

    const extensionByMime: Record<string, string> = {
      "application/pdf": ".pdf",
      "image/jpeg": ".jpg",
      "image/png": ".png",
    };

    const extension = extensionByMime[file.type];
    const fileName = safeName.toLowerCase().endsWith(extension)
      ? safeName
      : "medical-record" + extension;

    uploadedFileId = ID.unique();

    await storage.createFile({
      bucketId: BUCKET_ID,
      fileId: uploadedFileId,
      file: InputFile.fromBuffer(bytes, fileName),
    });

    // Once row creation is attempted, a transport failure can leave its outcome
    // uncertain. Retain the private storage object rather than risk deleting a
    // file that an Appwrite row may already reference.
    medicalRecordId = ID.unique();
    recordCreationAttempted = true;
    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: MEDICAL_RECORD_COLLECTION_ID!,
      rowId: medicalRecordId,
      data: {
        patientId,
        uploadedByUserId,
        uploadedByRole,
        ...(doctorId ? { doctorId } : {}),
        ...(appointmentId ? { appointmentId } : {}),
        title: metadata.data.title,
        description: metadata.data.description || "",
        category: metadata.data.category,
        fileId: uploadedFileId,
        originalFileName: fileName,
        mimeType: file.type,
        fileSize: file.size,
        ...(sharedWithDoctorId
          ? {
              sharingStatus: "shared",
              sharedWithDoctorId,
              sharedAt: new Date().toISOString(),
            }
          : {}),
      },
    });

    const sideEffects = await Promise.allSettled([
      ...(uploadedByRole === "doctor"
        ? [createCarePulseNotification({
            recipientUserId: patientUserId,
            recipientRole: "patient",
            type: "medical_record_uploaded",
            title: "New medical document",
            message: "Your care team has added a medical document to your patient portal.",
            resourceType: "medical_record",
            resourceId: String(row.$id),
          })]
        : []),
      ...(uploadedByRole === "patient" && sharedWithDoctorId && sharedWithDoctorUserId
        ? [createCarePulseNotification({
            recipientUserId: sharedWithDoctorUserId,
            recipientRole: "doctor",
            type: "medical_record_uploaded",
            title: "A patient shared a medical document",
            message: "A patient has explicitly shared a medical document with your doctor profile.",
            resourceType: "medical_record",
            resourceId: String(row.$id),
          })]
        : []),
      createCarePulseAuditEvent({
        actorUserId: uploadedByUserId,
        actorRole: uploadedByRole,
        action: "medical_record.uploaded",
        resourceType: "medical_record",
        resourceId: String(row.$id),
        patientId,
        summary: uploadedByRole === "doctor"
          ? "Doctor uploaded a medical document."
          : "Patient uploaded a medical document.",
      }),
    ]);
    const sideEffectWarning = sideEffects.some((result) => result.status === "rejected" || (result.status === "fulfilled" && result.value === false));
    if (sideEffectWarning) {
      console.error("Medical record saved but one or more follow-up events failed.");
    }

    revalidatePath("/doctor");
    revalidatePath("/patients/" + patientUserId + "/dashboard");

    return {
      success: true as const,
      message: sideEffectWarning
        ? "Medical document saved, but an audit or notification event needs administrator review."
        : "Medical document uploaded successfully.",
      warning: sideEffectWarning
        ? "The document is saved and remains available, but a follow-up event could not be recorded."
        : undefined,
      record: parseStringify(row),
    };
  } catch (error: unknown) {
    if (uploadedFileId && BUCKET_ID) {
      let safeToDelete = !recordCreationAttempted;

      if (recordCreationAttempted && medicalRecordId) {
        try {
          await tablesDB.getRow({
            databaseId: DATABASE_ID!,
            tableId: MEDICAL_RECORD_COLLECTION_ID!,
            rowId: medicalRecordId,
          });
          // The row exists; never delete a file that may be referenced by it.
          safeToDelete = false;
        } catch (verificationError) {
          // A confirmed missing row makes cleanup safe. Any other read failure
          // leaves the object in place because the write outcome is uncertain.
          safeToDelete = getErrorCode(verificationError) === 404;
        }
      }

      if (safeToDelete) {
        await storage.deleteFile({
          bucketId: BUCKET_ID,
          fileId: uploadedFileId,
        }).catch(() => undefined);
      } else {
        console.warn("Medical document storage object retained pending row verification.");
      }
    }

    const code = getErrorCode(error);

    if (
      error instanceof Error &&
      [
        "UNAUTHORIZED",
        "FORBIDDEN",
        "DOCTOR_PROFILE_INACTIVE",
        "DOCTOR_UPLOAD_REQUIRES_APPOINTMENT",
        "APPOINTMENT_NOT_ASSIGNED",
        "APPOINTMENT_NOT_CLINICAL",
        "APPOINTMENT_NOT_STARTED",
        "PATIENT_PROFILE_MISSING",
        "APPOINTMENT_NOT_OWNED",
      ].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "You are not authorised to upload a document for this patient.",
      };
    }

    if (error instanceof Error && error.message === "MEDICAL_RECORD_SHARING_SCHEMA_NOT_READY") {
      return {
        success: false as const,
        error: "Document sharing is not provisioned yet. Ask the administrator to run the reviewed clinical workflow migration.",
      };
    }

    console.error("Medical record upload failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "The medical record could not be uploaded.",
    };
  }
}

export async function updateMedicalRecordSharing(
  recordId: string,
  shareWithPrimaryDoctor: boolean,
) {
  let sharedWithDoctorUserId: string | undefined;
  let transactionId: string | undefined;
  let transactionOpen = false;

  try {
    const account = await requirePatient();

    if (
      typeof recordId !== "string" ||
      !recordId.trim() ||
      recordId.length > 36 ||
      typeof shareWithPrimaryDoctor !== "boolean"
    ) {
      return {
        success: false as const,
        error: "Invalid medical document sharing request.",
      };
    }

    requireClinicalConfig();

    const patient = await getPatientProfile(account.$id);
    if (!patient) {
      return {
        success: false as const,
        error: "Complete patient registration before changing document access.",
      };
    }

    await requireMedicalRecordSharingSchema();

    const transaction = await tablesDB.createTransaction({ ttl: APPWRITE_TRANSACTION_TTL_SECONDS });
    transactionId = transaction.$id;
    transactionOpen = true;

    const [record, currentPatient] = await Promise.all([
      tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: MEDICAL_RECORD_COLLECTION_ID!,
        rowId: recordId,
        transactionId,
      }),
      tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: PATIENT_COLLECTION_ID!,
        rowId: String(patient.$id),
        transactionId,
      }),
    ]);

    if (String(currentPatient.userId) !== account.$id) {
      return {
        success: false as const,
        error: "Your patient profile changed. Refresh the page and try again.",
      };
    }

    if (String(record.patientId) !== String(patient.$id)) {
      return {
        success: false as const,
        error: "This document is unavailable or does not belong to your account.",
      };
    }

    const currentPrimaryDoctorId = String(currentPatient.primaryDoctorId || "");
    const sharingDecision = decideMedicalRecordSharingTransition({
      currentStatus: typeof record.sharingStatus === "string"
        ? record.sharingStatus
        : null,
      currentSharedDoctorId: typeof record.sharedWithDoctorId === "string"
        ? record.sharedWithDoctorId
        : null,
      targetDoctorId: currentPrimaryDoctorId,
      share: shareWithPrimaryDoctor,
    });

    if (!sharingDecision.allowed) {
      return {
        success: false as const,
        error: sharingDecision.reason,
      };
    }

    if (sharingDecision.noOp && sharingDecision.status !== "shared") {
      await tablesDB.updateTransaction({ transactionId, rollback: true });
      transactionOpen = false;

      return {
        success: true as const,
        sharingStatus: sharingDecision.status,
        sharedWithDoctorId: String(record.sharedWithDoctorId || "") || undefined,
        sharedWithDoctorName: "",
        message: sharingDecision.status === "revoked"
          ? "Document sharing is already revoked."
          : "This document is already private.",
      };
    }

    let updateData: Record<string, unknown>;

    if (shareWithPrimaryDoctor) {
      const primaryDoctorId = currentPrimaryDoctorId;

      if (!primaryDoctorId || !DOCTOR_COLLECTION_ID) {
        return {
          success: false as const,
          error: "Choose an active primary physician in your profile before sharing this document.",
        };
      }

      const doctor = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: DOCTOR_COLLECTION_ID,
        rowId: primaryDoctorId,
        transactionId,
      });

      if (doctor.isActive !== true) {
        return {
          success: false as const,
          error: "Your selected primary physician is no longer active. Update your profile before sharing this document.",
        };
      }

      if (sharingDecision.noOp) {
        await tablesDB.updateTransaction({ transactionId, rollback: true });
        transactionOpen = false;

        return {
          success: true as const,
          sharingStatus: "shared",
          sharedWithDoctorId: primaryDoctorId,
          sharedWithDoctorName: String(doctor.name || "Primary physician"),
          message: "This document is already shared with your primary physician.",
        };
      }

      sharedWithDoctorUserId = String(doctor.userId || "");
      updateData = {
        sharingStatus: "shared",
        sharedWithDoctorId: primaryDoctorId,
        sharedAt: new Date().toISOString(),
      };
    } else {
      updateData = {
        sharingStatus: "revoked",
        revokedAt: new Date().toISOString(),
      };
    }

    const updated = await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: MEDICAL_RECORD_COLLECTION_ID!,
      rowId: recordId,
      transactionId,
      data: updateData,
    });

    await tablesDB.updateTransaction({ transactionId, commit: true });
    transactionOpen = false;

    const sideEffects = await Promise.allSettled([
      createCarePulseAuditEvent({
        actorUserId: account.$id,
        actorRole: "patient",
        action: shareWithPrimaryDoctor
          ? "medical_record.shared_with_primary_doctor"
          : "medical_record.sharing_revoked",
        resourceType: "medical_record",
        resourceId: recordId,
        patientId: String(patient.$id),
        summary: shareWithPrimaryDoctor
          ? "Patient explicitly shared a medical document with their selected primary physician."
          : "Patient revoked a previously granted medical document share.",
      }),
      ...(shareWithPrimaryDoctor && sharedWithDoctorUserId
        ? [createCarePulseNotification({
            recipientUserId: sharedWithDoctorUserId,
            recipientRole: "doctor",
            type: "medical_record_uploaded",
            title: "A patient shared a medical document",
            message: "A patient has explicitly shared a medical document with your doctor profile.",
            resourceType: "medical_record",
            resourceId: recordId,
          })]
        : []),
    ]);

    const sideEffectWarning = sideEffects.some((result) => result.status === "rejected" || (result.status === "fulfilled" && result.value === false));
    if (sideEffectWarning) {
      console.error("Medical record sharing changed but one or more follow-up events failed.");
    }

    revalidatePath("/patients/" + account.$id + "/dashboard");
    revalidatePath("/doctor");

    const resolvedSharedDoctorId = String(
      updated.sharedWithDoctorId || record.sharedWithDoctorId || ""
    );
    let sharedWithDoctorName = "";

    if (resolvedSharedDoctorId && DOCTOR_COLLECTION_ID) {
      try {
        const sharedDoctor = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: DOCTOR_COLLECTION_ID,
          rowId: resolvedSharedDoctorId,
        });
        sharedWithDoctorName = String(sharedDoctor.name || "Primary physician");
      } catch {
        sharedWithDoctorName = "Unavailable doctor profile";
      }
    }

    return {
      success: true as const,
      sharingStatus: String(updated.sharingStatus || (shareWithPrimaryDoctor ? "shared" : "revoked")),
      sharedWithDoctorId: resolvedSharedDoctorId || undefined,
      sharedWithDoctorName,
      message: sideEffectWarning
        ? shareWithPrimaryDoctor
          ? "Document shared, but its notification or audit event needs administrator review."
          : "Document sharing revoked, but its audit event needs administrator review."
        : shareWithPrimaryDoctor
          ? "Document shared with your selected primary physician."
          : "Document sharing has been revoked.",
      warning: sideEffectWarning
        ? "The access change was saved, but a follow-up event could not be recorded."
        : undefined,
    };
  } catch (error: unknown) {
    const code = getErrorCode(error);

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Your patient session has expired. Sign in again to manage document access.",
      };
    }

    if (error instanceof Error && error.message === "MEDICAL_RECORD_SHARING_SCHEMA_NOT_READY") {
      return {
        success: false as const,
        error: "Patient-controlled document sharing is not provisioned yet. Ask the administrator to run the reviewed clinical workflow migration.",
      };
    }

    if (code === 409) {
      return {
        success: false as const,
        error: "This document or patient profile changed in another session. Refresh before changing sharing again.",
      };
    }

    if (code === 404) {
      return {
        success: false as const,
        error: "This document or primary doctor profile could not be found.",
      };
    }

    console.error("Medical record sharing update failed:", {
      code,
      type: error && typeof error === "object"
        ? (error as { type?: string }).type
        : undefined,
    });

    return {
      success: false as const,
      error: "Document sharing could not be updated. Please try again.",
    };
  } finally {
    if (transactionOpen && transactionId) {
      try {
        await tablesDB.updateTransaction({ transactionId, rollback: true });
      } catch {
        // The transaction may have expired or already been committed.
      }
    }
  }
}

export async function getMedicalRecordForDownload(recordId: string) {
  requireClinicalConfig();

  if (!recordId || recordId.length > 36) {
    throw new Error("RECORD_NOT_FOUND");
  }

  const record = await tablesDB.getRow({
    databaseId: DATABASE_ID!,
    tableId: MEDICAL_RECORD_COLLECTION_ID!,
    rowId: recordId,
  });

  let allowed = false;
  let actorUserId = "";
  let actorRole: "admin" | "patient" | "doctor" | undefined;

  try {
    const account = await requireAdmin();
    actorUserId = account.$id;
    actorRole = "admin";
    allowed = Boolean(account.$id);
  } catch {
    // A non-admin continues to the patient or doctor ownership check.
  }

  if (!allowed) {
    try {
      const account = await requirePatient();
      const patient = await getPatientProfile(account.$id);
      allowed = Boolean(patient && record.patientId === patient.$id);

      if (allowed) {
        actorUserId = account.$id;
        actorRole = "patient";
      }
    } catch {
      // A non-patient continues to the doctor access check.
    }
  }

  if (!allowed) {
    try {
      const doctor = await getDoctorContext();
      const patientRow = await tablesDB.getRow({
        databaseId: DATABASE_ID!,
        tableId: PATIENT_COLLECTION_ID!,
        rowId: String(record.patientId),
      });

      // Only clinician-authored encounter files need an appointment lookup.
      // Patient-uploaded files are private unless explicitly shared with this doctor.
      const clinicianAuthored =
        record.uploadedByRole === "doctor" ||
        (!record.uploadedByRole && Boolean(record.doctorId));

      let appointmentContext:
        | {
            doctorId: string;
            patientUserId: string;
            status: string;
            started: boolean;
          }
        | null = null;

      if (
        clinicianAuthored &&
        record.doctorId === doctor.doctorId &&
        typeof record.appointmentId === "string" &&
        record.appointmentId
      ) {
        const appointment = await tablesDB.getRow({
          databaseId: DATABASE_ID!,
          tableId: APPOINTMENT_COLLECTION_ID!,
          rowId: record.appointmentId,
        });

        const appointmentStart = new Date(
          String(appointment.schedule)
        ).getTime();

        appointmentContext = {
          doctorId: String(appointment.doctorId || ""),
          patientUserId: String(appointment.userId || ""),
          status: String(appointment.status || ""),
          started: Number.isFinite(appointmentStart) &&
            appointmentStart <= Date.now(),
        };
      }

      allowed = canDoctorAccessMedicalRecord({
        doctorId: doctor.doctorId,
        patientUserId: String(patientRow.userId || ""),
        recordPatientMatches: String(patientRow.$id) === String(record.patientId),
        uploadedByRole: typeof record.uploadedByRole === "string"
          ? record.uploadedByRole
          : null,
        recordDoctorId: typeof record.doctorId === "string"
          ? record.doctorId
          : null,
        sharingStatus: typeof record.sharingStatus === "string"
          ? record.sharingStatus
          : null,
        sharedWithDoctorId: typeof record.sharedWithDoctorId === "string"
          ? record.sharedWithDoctorId
          : null,
        appointment: appointmentContext,
      });

      if (allowed) {
        actorUserId = doctor.userId;
        actorRole = "doctor";
      }
    } catch {
      allowed = false;
    }
  }

  if (!allowed) {
    throw new Error("RECORD_NOT_FOUND");
  }

  if (!BUCKET_ID || typeof record.fileId !== "string") {
    throw new Error("RECORD_NOT_FOUND");
  }

  const auditRecorded = actorUserId && actorRole
    ? await createCarePulseAuditEvent({
        actorUserId,
        actorRole,
        action: "medical_record.downloaded",
        resourceType: "medical_record",
        resourceId: recordId,
        patientId: String(record.patientId),
        summary: "An authorised user downloaded a protected medical document.",
      })
    : false;

  if (!auditRecorded) {
    throw new Error("MEDICAL_RECORD_AUDIT_UNAVAILABLE");
  }

  const file = await storage.getFile({
    bucketId: BUCKET_ID,
    fileId: record.fileId,
  });

  const content = await storage.getFileDownload({
    bucketId: BUCKET_ID,
    fileId: record.fileId,
  });

  return {
    content,
    mimeType: String(record.mimeType || file.mimeType || "application/octet-stream"),
    fileName: String(record.originalFileName || file.name || "medical-record"),
  };
}
