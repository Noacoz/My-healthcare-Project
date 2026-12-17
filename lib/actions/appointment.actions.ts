"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import { requireAdminPermission, requirePatient } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability, assertPatientAvailability } from "@/lib/doctor-availability";
import { findActiveDoctor } from "@/lib/doctor-directory";
import { withAppointmentScheduleLocks } from "@/lib/server/appointment-schedule-locks";
import {
  createCarePulseAuditEvent,
  createCarePulseNotification,
} from "@/lib/server/operations";
import { offerWaitlistForCancelledAppointment } from "@/lib/server/waitlist";
import {
  updateRowIfSnapshotCurrent,
  updateRowIfSnapshotCurrentInTransaction,
} from "@/lib/transactional-row";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DEPARTMENT_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  SERVICE_COLLECTION_ID,
  messaging,
  tablesDB,
} from "../appwrite.config";
import { parseStringify } from "../utils";

const SMS_NOTIFICATIONS_ENABLED: boolean = false;

function tableConfig(tableId: string | undefined) {
  if (!DATABASE_ID || !tableId) {
    throw new Error("Appointment storage is not configured.");
  }

  return {
    databaseId: DATABASE_ID,
    tableId,
  };
}

function getPatientRowId(appointment: unknown): string | undefined {
  if (!appointment || typeof appointment !== "object") {
    return undefined;
  }

  const relation = (appointment as { patient?: unknown }).patient;

  if (typeof relation === "string") {
    return relation;
  }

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

const createSchema = z.object({
  primaryPhysician: z.string().trim().min(2).max(255),
  schedule: z.coerce.date(),
  reason: z.string().trim().min(2).max(500),
  note: z.string().trim().max(2000).optional(),
  serviceId: z.string().trim().max(36).optional(),
}).strict();

const scheduleSchema = z.object({
  primaryPhysician: z.string().trim().min(2).max(255),
  schedule: z.coerce.date(),
  serviceId: z.string().trim().max(36).optional(),
}).strict();

const cancelSchema = z.object({
  cancellationReason: z.string().trim().min(2).max(500),
}).strict();

async function resolveAppointmentService(serviceId?: string) {
  if (!serviceId) {
    return { serviceId: undefined, durationMinutes: 30 };
  }

  if (!DATABASE_ID || !SERVICE_COLLECTION_ID || !DEPARTMENT_COLLECTION_ID) {
    throw new Error("INVALID_SERVICE");
  }

  const service = await tablesDB.getRow({
    databaseId: DATABASE_ID,
    tableId: SERVICE_COLLECTION_ID,
    rowId: serviceId,
  });

  if (service.isActive !== true) {
    throw new Error("INVALID_SERVICE");
  }

  const department = await tablesDB.getRow({
    databaseId: DATABASE_ID,
    tableId: DEPARTMENT_COLLECTION_ID,
    rowId: String(service.departmentId),
  });

  if (department.isActive !== true) {
    throw new Error("INVALID_SERVICE");
  }

  const durationMinutes = Number(service.durationMinutes);

  if (
    !Number.isInteger(durationMinutes) ||
    durationMinutes < 5 ||
    durationMinutes > 480
  ) {
    throw new Error("INVALID_SERVICE");
  }

  return {
    serviceId: String(service.$id),
    durationMinutes,
  };
}

async function sendAppointmentSms(userId: string, content: string) {
  try {
    await messaging.createSms({
      messageId: ID.unique(),
      content,
      users: [userId],
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Appointment SMS delivery failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
  }
}

// A patient can create an appointment only for their own account.
export const createAppointment = async (input: CreateAppointmentParams) => {
  try {
    const account = await requirePatient();
    const values = createSchema.parse(input);

    if (!Number.isFinite(values.schedule.getTime()) || values.schedule.getTime() <= Date.now()) {
      throw new Error("INVALID_SCHEDULE");
    }

    const patientConfig = tableConfig(PATIENT_COLLECTION_ID);
    const appointmentConfig = tableConfig(APPOINTMENT_COLLECTION_ID);

    const patientRows = await tablesDB.listRows({
      ...patientConfig,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.limit(1),
      ],
    });

    const patient = patientRows.rows[0];

    if (!patient?.$id) {
      throw new Error("PATIENT_PROFILE_REQUIRED");
    }

    const doctorAssignment = await findActiveDoctor(
      values.primaryPhysician
    );

    if (!doctorAssignment.isValid) {
      throw new Error("DOCTOR_PROFILE_NOT_FOUND");
    }
    if (doctorAssignment.registryAvailable !== true || !doctorAssignment.doctorId || !doctorAssignment.doctorUserId) {
      throw new Error("DOCTOR_PROFILE_NOT_LINKED");
    }

    const service = await resolveAppointmentService(values.serviceId);

    const schedulingRules = await getClinicSchedulingRules();

    const data = {
      userId: account.$id,
      patient: patient.$id,
      primaryPhysician: values.primaryPhysician,
      schedule: values.schedule.toISOString(),
      reason: values.reason,
      status: "pending",
      durationMinutes: service.durationMinutes,
      ...(service.serviceId ? { serviceId: service.serviceId } : {}),
      ...(doctorAssignment.doctorId
        ? { doctorId: doctorAssignment.doctorId }
        : {}),
      ...(values.note ? { note: values.note } : {}),
    };

    const appointmentId = ID.unique();
    const created = await withAppointmentScheduleLocks({
      doctorId: doctorAssignment.doctorId ? String(doctorAssignment.doctorId) : undefined,
      patientUserId: account.$id,
      schedule: values.schedule,
      durationMinutes: service.durationMinutes,
      timeZone: schedulingRules.timezone,
      doctorBufferMinutes: schedulingRules.bufferMinutes,
    }, async transactionId => {
      if (doctorAssignment.doctorId) {
        await assertDoctorAvailability(
          String(doctorAssignment.doctorId),
          values.schedule,
          service.durationMinutes,
        );
      }
      await assertPatientAvailability(account.$id, values.schedule, service.durationMinutes);
      return tablesDB.createRow({
        ...appointmentConfig,
        rowId: appointmentId,
        transactionId,
        data,
      });
    });

    await Promise.all([
      createCarePulseNotification({
        recipientUserId: account.$id,
        recipientRole: "patient",
        type: "appointment_created",
        title: "Appointment request received",
        message: "Your appointment request has been received and is awaiting confirmation.",
        resourceType: "appointment",
        resourceId: String(created.$id),
      }),
      ...(doctorAssignment.doctorUserId
        ? [createCarePulseNotification({
            recipientUserId: doctorAssignment.doctorUserId,
            recipientRole: "doctor",
            type: "appointment_created",
            title: "New appointment request",
            message: "A new appointment request has been assigned to your schedule.",
            resourceType: "appointment",
            resourceId: String(created.$id),
          })]
        : []),
      createCarePulseAuditEvent({
        actorUserId: account.$id,
        actorRole: "patient",
        action: "appointment.requested",
        resourceType: "appointment",
        resourceId: String(created.$id),
        patientId: String(patient.$id),
        summary: "Patient submitted an appointment request.",
      }),
    ]);

    revalidatePath("/admin");
    return parseStringify(created);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Appointment creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      reason: error instanceof Error ? error.message : "UNKNOWN",
    });

    if (error instanceof Error && error.message === "APPOINTMENT_STATE_CONFLICT") {
      throw new Error("This appointment was changed by another user. Refresh the page and review its current status.");
    }

    if (error instanceof Error && error.message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      throw new Error("That time has just been reserved by another booking. Refresh availability and choose another time.");
    }

    if (error instanceof Error && error.message === "DOCTOR_NOT_AVAILABLE") {
      throw new Error("The selected time is outside the doctor's published availability.");
    }

    if (error instanceof Error && error.message === "PATIENT_TIME_CONFLICT") {
      throw new Error("The patient already has another appointment during that time. Choose a different time.");
    }

    if (error instanceof Error && error.message === "PATIENT_TIME_CONFLICT") {
      throw new Error("The patient already has another appointment during that time. Choose another time.");
    }

    if (error instanceof Error && error.message === "DOCTOR_TIME_CONFLICT") {
      throw new Error("That time conflicts with another appointment. Choose another time.");
    }

    if (error instanceof Error && error.message === "APPOINTMENT_SCHEDULE_CONFLICT") {
      throw new Error("That time has just been reserved by another booking. Refresh availability and choose another time.");
    }

    if (error instanceof Error && error.message === "DOCTOR_AVAILABILITY_NOT_CONFIGURED") {
      throw new Error("This doctor has not published availability yet. Please contact the clinic or choose another doctor.");
    }
    if (error instanceof Error && error.message === "CLINIC_MINIMUM_NOTICE") {
      throw new Error("That time is too soon to book under the clinic notice policy.");
    }
    if (error instanceof Error && error.message === "CLINIC_MAX_ADVANCE") {
      throw new Error("That date is outside the clinic booking window.");
    }
    if (error instanceof Error && error.message === "CLINIC_SLOT_INTERVAL") {
      throw new Error("Choose a time that matches the clinic booking interval.");
    }
    if (error instanceof Error && error.message === "CLINIC_DAILY_LIMIT") {
      throw new Error("The doctor has reached the clinic's daily appointment capacity for that date.");
    }

    if (error instanceof Error && error.message === "INVALID_SERVICE") {
      throw new Error("The selected clinic service is no longer available.");
    }

    throw new Error("We could not create your appointment. Please try again.");
  }
};

// Only administrators can retrieve the dashboard appointment list.
// Patient relationship selection is deliberately restricted.
export const getRecentAppointmentList = async () => {
  try {
    await requireAdminPermission("appointments:read");

    const result = await tablesDB.listRows({
      ...tableConfig(APPOINTMENT_COLLECTION_ID),
      queries: [
        Query.orderDesc("$createdAt"),
        Query.limit(100),
        Query.select(["*", "patient.$id", "patient.name"]),
      ],
    });

    const countFor = async (status: string) => {
      const res = await tablesDB.listRows({
        ...tableConfig(APPOINTMENT_COLLECTION_ID),
        queries: [Query.equal("status", [status]), Query.limit(1)],
      });
      return res.total;
    };

    let scheduledCount: number;
    let pendingCount: number;
    let cancelledCount: number;
    let completedCount: number;
    let noShowCount: number;
    let countsAreRecentSample = false;

    try {
      [
        scheduledCount,
        pendingCount,
        cancelledCount,
        completedCount,
        noShowCount,
      ] = await Promise.all([
        countFor("scheduled"),
        countFor("pending"),
        countFor("cancelled"),
        countFor("completed"),
        countFor("no_show"),
      ]);
    } catch (countError: unknown) {
      const queryError = countError as { code?: number; type?: string };

      if (queryError?.code !== 400) throw countError;

      const sampleCounts = result.rows.reduce(
        (counts, appointment) => {
          if (appointment.status === "scheduled") counts.scheduled += 1;
          if (appointment.status === "pending") counts.pending += 1;
          if (appointment.status === "cancelled") counts.cancelled += 1;
          if (appointment.status === "completed") counts.completed += 1;
          if (appointment.status === "no_show") counts.noShow += 1;
          return counts;
        },
        {
          scheduled: 0,
          pending: 0,
          cancelled: 0,
          completed: 0,
          noShow: 0,
        }
      );

      scheduledCount = sampleCounts.scheduled;
      pendingCount = sampleCounts.pending;
      cancelledCount = sampleCounts.cancelled;
      completedCount = sampleCounts.completed;
      noShowCount = sampleCounts.noShow;
      countsAreRecentSample = true;
    }

    return parseStringify({
      totalCount: result.total,
      scheduledCount,
      pendingCount,
      cancelledCount,
      completedCount,
      noShowCount,
      countsAreRecentSample,
      documents: result.rows,
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Admin appointment listing failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    throw new Error("Appointments could not be retrieved.");
  }
};

export async function getAdminAppointmentCalendar() {
  await requireAdminPermission("appointments:read");
  const result = await tablesDB.listRows({
    ...tableConfig(APPOINTMENT_COLLECTION_ID),
    queries: [
      Query.orderDesc("schedule"),
      Query.limit(500),
      Query.select(["$id", "$createdAt", "userId", "doctorId", "schedule", "status", "primaryPhysician", "durationMinutes", "reason", "rescheduleStatus", "proposedSchedule", "rescheduleReason", "patient.$id", "patient.name"]),
    ],
  });
  return parseStringify({
    appointments: result.rows,
    total: result.total,
    truncated: result.total > result.rows.length,
  });
}

// Only administrators can schedule or cancel appointments.
// The recipient is read from the stored appointment, never from the browser.
export const updateAppointment = async (input: UpdateAppointmentParams) => {
  try {
    const administrator = await requireAdminPermission("appointments:manage");

    if (
      !input ||
      typeof input.appointmentId !== "string" ||
      !input.appointmentId.trim()
    ) {
      throw new Error("INVALID_APPOINTMENT_ID");
    }

    const config = tableConfig(APPOINTMENT_COLLECTION_ID);

    const existing = await tablesDB.getRow({
      ...config,
      rowId: input.appointmentId,
    });

    if (!["pending", "scheduled"].includes(String(existing.status))) {
      throw new Error("INVALID_STATUS_TRANSITION");
    }

    let data: Record<string, unknown>;
    let smsMessage: string;
    let notificationType:
      | "appointment_scheduled"
      | "appointment_cancelled";
    let doctorRecipient = "";
    let scheduleLockContext: {
      doctorId: string;
      patientUserId: string;
      schedule: Date;
      durationMinutes: number;
      timeZone: string;
      doctorBufferMinutes: number;
      previous: {
        doctorId?: string | null;
        patientUserId?: string | null;
        schedule: string | Date;
        durationMinutes: number;
      };
    } | null = null;

    if (input.type === "schedule") {
      const values = scheduleSchema.parse(input.appointment);

      if (!Number.isFinite(values.schedule.getTime()) || values.schedule.getTime() <= Date.now()) {
        throw new Error("INVALID_SCHEDULE");
      }

      const doctorAssignment = await findActiveDoctor(
        values.primaryPhysician
      );

      if (!doctorAssignment.isValid) {
        throw new Error("DOCTOR_PROFILE_NOT_FOUND");
      }

      if (
        doctorAssignment.registryAvailable !== true ||
        !doctorAssignment.doctorId ||
        !doctorAssignment.doctorUserId
      ) {
        throw new Error("DOCTOR_PROFILE_NOT_LINKED");
      }

      const service = await resolveAppointmentService(
        values.serviceId ||
          (typeof existing.serviceId === "string" ? existing.serviceId : undefined)
      );

      const schedulingRules = await getClinicSchedulingRules();
      scheduleLockContext = {
        doctorId: doctorAssignment.doctorId,
        patientUserId: String(existing.userId),
        schedule: values.schedule,
        durationMinutes: service.durationMinutes,
        timeZone: schedulingRules.timezone,
        doctorBufferMinutes: schedulingRules.bufferMinutes,
        previous: {
          doctorId: typeof existing.doctorId === "string" ? existing.doctorId : null,
          patientUserId: String(existing.userId),
          schedule: String(existing.schedule),
          durationMinutes: Number(existing.durationMinutes) >= 5 && Number(existing.durationMinutes) <= 480
            ? Number(existing.durationMinutes)
            : 30,
        },
      };

      doctorRecipient = doctorAssignment.doctorUserId;
      notificationType = "appointment_scheduled";

      data = {
        primaryPhysician: values.primaryPhysician,
        schedule: values.schedule.toISOString(),
        status: "scheduled",
        durationMinutes: service.durationMinutes,
        ...(service.serviceId ? { serviceId: service.serviceId } : {}),
        ...(doctorAssignment.doctorId
          ? { doctorId: doctorAssignment.doctorId }
          : {}),
        proposedSchedule: null,
        rescheduleStatus: null,
        rescheduleReason: "",
      };

      smsMessage =
        `CarePulse: Your appointment is scheduled for ` +
        `${values.schedule.toISOString()} (UTC) with Dr. ${values.primaryPhysician}.`;
    } else if (input.type === "cancel") {
      const values = cancelSchema.parse(input.appointment);

      notificationType = "appointment_cancelled";
      data = {
        status: "cancelled",
        cancellationReason: values.cancellationReason,
        proposedSchedule: null,
        rescheduleStatus: null,
        rescheduleReason: "",
      };

      smsMessage =
        `CarePulse: Your appointment has been cancelled. ` +
        `Reason: ${values.cancellationReason}.`;
    } else {
      throw new Error("INVALID_UPDATE_TYPE");
    }

    const updated = scheduleLockContext
      ? await withAppointmentScheduleLocks<Record<string, unknown>>(scheduleLockContext, async transactionId => {
          const availability = await assertDoctorAvailability(
            scheduleLockContext!.doctorId,
            scheduleLockContext!.schedule,
            scheduleLockContext!.durationMinutes,
            input.appointmentId,
          );
          await assertPatientAvailability(
            String(existing.userId),
            scheduleLockContext!.schedule,
            scheduleLockContext!.durationMinutes,
            input.appointmentId,
          );
          if (!availability.registryAvailable) throw new Error("DOCTOR_AVAILABILITY_NOT_CONFIGURED");
          return updateRowIfSnapshotCurrentInTransaction(tablesDB, {
            ...config,
            rowId: input.appointmentId,
            expectedUpdatedAt: String(existing.$updatedAt || ""),
            data,
          }, transactionId);
        })
      : await updateRowIfSnapshotCurrent(tablesDB, {
          ...config,
          rowId: input.appointmentId,
          expectedUpdatedAt: String(existing.$updatedAt || ""),
          data,
        });

    if (notificationType === "appointment_cancelled") {
      await offerWaitlistForCancelledAppointment(input.appointmentId).catch((error: unknown) => {
        console.error("Waitlist matching after admin cancellation failed:", error instanceof Error ? error.message : "UNKNOWN");
      });
    }

    const recipient =
      typeof existing.userId === "string" ? existing.userId : "";
    const patientId = getPatientRowId(existing);

    if (recipient) {
      await createCarePulseNotification({
        recipientUserId: recipient,
        recipientRole: "patient",
        type: notificationType,
        title: notificationType === "appointment_scheduled"
          ? "Appointment confirmed"
          : "Appointment cancelled",
        message: notificationType === "appointment_scheduled"
          ? "Your appointment has been scheduled. Check your appointment list for the updated details."
          : "Your appointment has been cancelled. Check your appointment list for details.",
        resourceType: "appointment",
        resourceId: String(updated.$id),
      });
    }

    if (doctorRecipient && notificationType === "appointment_scheduled") {
      await createCarePulseNotification({
        recipientUserId: doctorRecipient,
        recipientRole: "doctor",
        type: "appointment_scheduled",
        title: "Appointment scheduled",
        message: "An appointment on your schedule has been confirmed.",
        resourceType: "appointment",
        resourceId: String(updated.$id),
      });
    }

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: notificationType === "appointment_scheduled"
        ? "appointment.scheduled"
        : "appointment.cancelled",
      resourceType: "appointment",
      resourceId: String(updated.$id),
      patientId,
      summary: notificationType === "appointment_scheduled"
        ? "Administrator scheduled an appointment."
        : "Administrator cancelled an appointment.",
    });

    if (recipient && SMS_NOTIFICATIONS_ENABLED) {
      await sendAppointmentSms(recipient, smsMessage);
    }

    revalidatePath("/admin");
    revalidatePath("/doctor");
    return parseStringify(updated);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Appointment update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
      reason: error instanceof Error ? error.message : "UNKNOWN",
    });

    if (error instanceof Error && error.message === "DOCTOR_NOT_AVAILABLE") {
      throw new Error("The selected time is outside the doctor's published availability.");
    }

    if (error instanceof Error && error.message === "DOCTOR_TIME_CONFLICT") {
      throw new Error("That time conflicts with another appointment. Choose another time.");
    }

    if (error instanceof Error && error.message === "DOCTOR_PROFILE_NOT_FOUND") {
      throw new Error("The selected doctor is not active in the clinic directory.");
    }
    if (error instanceof Error && error.message === "DOCTOR_PROFILE_NOT_LINKED") {
      throw new Error("This doctor must be linked to a verified CarePulse account and publish availability before online booking.");
    }

    if (error instanceof Error && error.message === "DOCTOR_PROFILE_NOT_LINKED") {
      throw new Error("This doctor must be linked to a verified CarePulse account before an appointment can be confirmed.");
    }

    if (error instanceof Error && error.message === "DOCTOR_AVAILABILITY_NOT_CONFIGURED") {
      throw new Error("The doctor must publish availability before an appointment can be confirmed.");
    }

    if (error instanceof Error && error.message === "INVALID_SERVICE") {
      throw new Error("The selected clinic service is no longer available.");
    }

    throw new Error("The appointment could not be updated.");
  }
};

// Appointment outcomes are restricted to administrators. The visit must have started.
export async function setAdminAppointmentOutcome(
  appointmentId: string,
  outcome: "completed" | "no_show"
) {
  try {
    const administrator = await requireAdminPermission("appointments:manage");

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

    const config = tableConfig(APPOINTMENT_COLLECTION_ID);
    const existing = await tablesDB.getRow({
      ...config,
      rowId: appointmentId,
    });

    if (existing.status !== "scheduled") {
      return {
        success: false as const,
        error: "Only scheduled appointments can be completed or marked no-show.",
      };
    }

    const scheduledAt = new Date(String(existing.schedule)).getTime();

    if (!Number.isFinite(scheduledAt) || scheduledAt > Date.now()) {
      return {
        success: false as const,
        error: "The appointment time has not passed yet.",
      };
    }

    const updated = await updateRowIfSnapshotCurrent(tablesDB, {
      ...config,
      rowId: appointmentId,
      expectedUpdatedAt: String(existing.$updatedAt || ""),
      data: { status: outcome },
    });

    const recipient = String(existing.userId || "");
    const patientId = getPatientRowId(existing);

    await Promise.all([
      ...(recipient
        ? [createCarePulseNotification({
            recipientUserId: recipient,
            recipientRole: "patient",
            type: outcome === "completed"
              ? "appointment_completed"
              : "appointment_no_show",
            title: outcome === "completed"
              ? "Appointment marked completed"
              : "Appointment marked no-show",
            message: outcome === "completed"
              ? "Your appointment has been marked as completed."
              : "Your appointment has been marked as a no-show. Contact the clinic if you need help.",
            resourceType: "appointment",
            resourceId: String(updated.$id),
          })]
        : []),
      createCarePulseAuditEvent({
        actorUserId: administrator.$id,
        actorRole: "admin",
        action: outcome === "completed"
          ? "appointment.completed"
          : "appointment.no_show",
        resourceType: "appointment",
        resourceId: String(updated.$id),
        patientId,
        summary: outcome === "completed"
          ? "Administrator marked appointment completed."
          : "Administrator marked appointment no-show.",
      }),
    ]);

    revalidatePath("/admin");
    revalidatePath("/doctor");

    return {
      success: true as const,
      appointment: parseStringify(updated),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 400) {
      return {
        success: false as const,
        error: "The Appwrite appointment status migration must be applied before recording outcomes.",
      };
    }

    if (
      error instanceof Error &&
      ["UNAUTHORIZED", "FORBIDDEN"].includes(error.message)
    ) {
      return {
        success: false as const,
        error: "Administrator access is required.",
      };
    }

    if (error instanceof Error && error.message === "APPOINTMENT_STATE_CONFLICT") {
      return {
        success: false as const,
        error: "This appointment was updated by another user. Refresh and review the latest status.",
      };
    }

    console.error("Appointment outcome update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "The appointment outcome could not be saved.",
    };
  }
}

// Patient retrieval is restricted to the authenticated patient's own row.
export const getAppointment = async (appointmentId: string) => {
  let patient;
  try {
    patient = await requirePatient();
  } catch {
    return null;
  }

  if (typeof appointmentId !== "string" || !appointmentId.trim()) {
    return null;
  }

  try {
    const appointment = await tablesDB.getRow({
      ...tableConfig(APPOINTMENT_COLLECTION_ID),
      rowId: appointmentId,
    });

    if (appointment.userId !== patient.$id) {
      return null;
    }

    return parseStringify(appointment);
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 404) {
      return null;
    }

    console.error("Appointment retrieval failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    throw new Error("The appointment could not be retrieved.");
  }
};