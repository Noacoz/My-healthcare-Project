"use server";

import { revalidatePath } from "next/cache";
import { Query } from "node-appwrite";
import { z } from "zod";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireDoctor, requirePatient } from "@/lib/auth";
import { getClinicSchedulingRules } from "@/lib/clinic-scheduling-rules";
import { assertDoctorAvailability, assertPatientAvailability } from "@/lib/doctor-availability";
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

const proposalSchema = z.object({
  appointmentId: z.string().trim().min(1).max(36),
  proposedSchedule: z.coerce.date(),
  reason: z.string().trim().min(2).max(500),
}).strict();

function config() {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    throw new Error("APPOINTMENT_SCHEMA_NOT_READY");
  }
  return { databaseId: DATABASE_ID, tableId: APPOINTMENT_COLLECTION_ID };
}

function patientRowId(row: Record<string, unknown>) {
  const relation = row.patient;
  if (typeof relation === "string") return relation;
  if (relation && typeof relation === "object" && "$id" in relation) {
    return String((relation as { $id: unknown }).$id);
  }
  return undefined;
}

async function getDoctorForAccount(userId: string) {
  const result = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: DOCTOR_COLLECTION_ID!,
    queries: [Query.equal("userId", [userId]), Query.limit(1)],
  });
  const doctor = result.rows[0];
  if (!doctor || doctor.isActive !== true) throw new Error("DOCTOR_PROFILE_INACTIVE");
  return doctor;
}

async function notifyPatient(
  row: Record<string, unknown>,
  title: string,
  message: string,
  type: "appointment_scheduled" | "appointment_cancelled" = "appointment_scheduled"
) {
  const recipient = typeof row.userId === "string" ? row.userId : "";
  if (!recipient) throw new Error("PATIENT_ACCOUNT_NOT_FOUND");
  await createCarePulseNotification({
    recipientUserId: recipient,
    recipientRole: "patient",
    type,
    title,
    message,
    resourceType: "appointment",
    resourceId: String(row.$id),
  });
}

async function notifyDoctor(doctorUserId: string, appointmentId: string, title: string, message: string) {
  await createCarePulseNotification({
    recipientUserId: doctorUserId,
    recipientRole: "doctor",
    type: "appointment_scheduled",
    title,
    message,
    resourceType: "appointment",
    resourceId: appointmentId,
  });
}

function getDoctorProposalFailureMessage(error: unknown): string {
  const code = error instanceof Error ? error.message : "";
  switch (code) {
    case "DOCTOR_NOT_AVAILABLE":
      return "The proposed time is outside your published availability. Choose a time within an available window.";
    case "DOCTOR_TIME_CONFLICT":
      return "The proposed time overlaps another appointment or active waitlist offer. Choose another time.";
    case "PATIENT_TIME_CONFLICT":
      return "The patient already has an appointment or active waitlist offer at that time. Choose another time.";
    case "APPOINTMENT_SCHEDULE_CONFLICT":
      return "That time was just reserved by another booking. Refresh the appointment and choose another time.";
    case "APPOINTMENT_STATE_CONFLICT":
      return "This appointment changed while you were preparing the proposal. Refresh and review its current status.";
    case "APPOINTMENT_SCHEDULE_LOCKS_NOT_CONFIGURED":
      return "The clinic's scheduling protection is temporarily unavailable. No proposal was saved. Contact the clinic administrator.";
    case "DOCTOR_AVAILABILITY_NOT_CONFIGURED":
      return "Your availability calendar is not configured. Contact the clinic administrator before proposing another time.";
    case "DOCTOR_PROFILE_INACTIVE":
      return "Your doctor profile is inactive. Contact the clinic administrator.";
    case "DOCTOR_PROFILE_NOT_FOUND":
      return "Your verified doctor profile could not be found. Contact the clinic administrator.";
    case "CLINIC_MINIMUM_NOTICE":
      return "The proposed time is too soon under the clinic's booking notice policy.";
    case "CLINIC_MAX_ADVANCE":
      return "The proposed date is outside the clinic booking window.";
    case "CLINIC_SLOT_INTERVAL":
      return "Choose a time that matches the clinic booking interval.";
    case "CLINIC_DAILY_LIMIT":
      return "The clinic's daily appointment capacity has been reached for that date.";
    case "INVALID_APPOINTMENT_DURATION":
      return "The appointment duration is invalid. Ask the clinic administrator to review this booking.";
    case "PATIENT_AVAILABILITY_NOT_CONFIGURED":
      return "Patient scheduling checks are temporarily unavailable. No proposal was saved.";
    default: {
      const appwriteError = error as { code?: number; type?: string } | null;
      console.error("Doctor appointment proposal failed:", {
        code: appwriteError?.code,
        type: appwriteError?.type,
      });
      return "We could not send this proposal. Refresh the appointment and try again.";
    }
  }
}

export async function acceptDoctorAppointment(appointmentId: string) {
  const account = await requireDoctor();
  const doctor = await getDoctorForAccount(account.$id);
  if (typeof appointmentId !== "string" || !appointmentId.trim() || appointmentId.length > 36) {
    return { success: false as const, error: "Invalid appointment request." };
  }

  const existing = await tablesDB.getRow({ ...config(), rowId: appointmentId });
  if (existing.doctorId !== doctor.$id || !["pending", "scheduled"].includes(String(existing.status))) {
    return { success: false as const, error: "This appointment is not assigned to your active doctor profile or is no longer awaiting action." };
  }
  if (existing.status === "scheduled" && existing.rescheduleStatus !== "patient_requested") {
    return { success: false as const, error: "This appointment is already confirmed and has no pending patient time request." };
  }
  if (existing.rescheduleStatus === "doctor_proposed") {
    return { success: false as const, error: "This appointment is waiting for the patient to respond to your proposed time." };
  }
  const proposed = existing.rescheduleStatus === "patient_requested" && existing.proposedSchedule
    ? new Date(String(existing.proposedSchedule))
    : new Date(String(existing.schedule));
  if (!Number.isFinite(proposed.getTime()) || proposed.getTime() <= Date.now()) {
    return { success: false as const, error: "The requested appointment time must be in the future." };
  }

  const durationMinutes = Number(existing.durationMinutes) >= 5 && Number(existing.durationMinutes) <= 480
    ? Number(existing.durationMinutes)
    : 30;
  const schedulingRules = await getClinicSchedulingRules();
  const updated = await withAppointmentScheduleLocks({
    doctorId: String(doctor.$id),
    patientUserId: String(existing.userId),
    schedule: proposed,
    durationMinutes,
    timeZone: schedulingRules.timezone,
    doctorBufferMinutes: schedulingRules.bufferMinutes,
    previous: {
      doctorId: String(doctor.$id),
      patientUserId: String(existing.userId),
      schedule: String(existing.schedule),
      durationMinutes,
    },
  }, async transactionId => {
    await assertDoctorAvailability(String(doctor.$id), proposed, durationMinutes, appointmentId);
    await assertPatientAvailability(String(existing.userId), proposed, durationMinutes, appointmentId);
    return updateRowIfSnapshotCurrentInTransaction(tablesDB, {
      ...config(),
      rowId: appointmentId,
      expectedUpdatedAt: String(existing.$updatedAt || ""),
      data: {
        schedule: proposed.toISOString(),
        status: "scheduled",
        proposedSchedule: null,
        rescheduleStatus: null,
        rescheduleReason: "",
      },
    }, transactionId);
  });

  await Promise.all([
    notifyPatient(existing as Record<string, unknown>, "Appointment confirmed", "Your doctor has confirmed your appointment. Check your appointments page for the confirmed date and time."),
    createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "appointment.accepted",
      resourceType: "appointment",
      resourceId: appointmentId,
      patientId: patientRowId(existing as Record<string, unknown>),
      summary: "Doctor accepted an appointment request.",
    }),
  ]);
  revalidatePath("/doctor");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard/appointments");
  return { success: true as const, appointment: updated };
}

export async function proposeDoctorAppointmentTime(input: unknown) {
  const account = await requireDoctor();
  const values = proposalSchema.safeParse(input);
  if (!values.success) return { success: false as const, error: "Enter a valid future date, time and reason." };

  const doctor = await getDoctorForAccount(account.$id);
  if (values.data.proposedSchedule.getTime() <= Date.now()) {
    return { success: false as const, error: "The proposed time must be in the future." };
  }

  const existing = await tablesDB.getRow({ ...config(), rowId: values.data.appointmentId });
  if (existing.doctorId !== doctor.$id || !["pending", "scheduled"].includes(String(existing.status))) {
    return { success: false as const, error: "This appointment is not assigned to your active profile or cannot be rescheduled." };
  }
  if (existing.rescheduleStatus === "doctor_proposed") {
    return { success: false as const, error: "Wait for the patient to respond before sending another proposal." };
  }
  if (typeof existing.userId !== "string" || !existing.userId) {
    return { success: false as const, error: "The patient account linked to this appointment could not be verified." };
  }

  const rawDuration = Number(existing.durationMinutes);
  const durationMinutes = Number.isInteger(rawDuration) && rawDuration >= 5 && rawDuration <= 480
    ? rawDuration
    : 30;
  const schedulingRules = await getClinicSchedulingRules();

  let updated: Record<string, unknown>;
  try {
    updated = await withAppointmentScheduleLocks({
      doctorId: String(doctor.$id),
      patientUserId: existing.userId,
      schedule: values.data.proposedSchedule,
      durationMinutes,
      timeZone: schedulingRules.timezone,
      doctorBufferMinutes: schedulingRules.bufferMinutes,
      previous: {
        doctorId: String(doctor.$id),
        patientUserId: existing.userId,
        schedule: String(existing.schedule),
        durationMinutes,
      },
    }, async transactionId => {
      await assertDoctorAvailability(
        String(doctor.$id),
        values.data.proposedSchedule,
        durationMinutes,
        values.data.appointmentId,
      );
      await assertPatientAvailability(
        existing.userId as string,
        values.data.proposedSchedule,
        durationMinutes,
        values.data.appointmentId,
      );

      return updateRowIfSnapshotCurrentInTransaction(tablesDB, {
        ...config(),
        rowId: values.data.appointmentId,
        expectedUpdatedAt: String(existing.$updatedAt || ""),
        data: {
          proposedSchedule: values.data.proposedSchedule.toISOString(),
          rescheduleStatus: "doctor_proposed",
          rescheduleReason: values.data.reason,
        },
      }, transactionId);
    });
  } catch (error: unknown) {
    return { success: false as const, error: getDoctorProposalFailureMessage(error) };
  }

  await Promise.all([
    notifyPatient(
      existing as Record<string, unknown>,
      "Your doctor proposed a new appointment time",
      "Your original appointment has not been changed. Review the proposed date and time in your patient portal and accept it or request another time."
    ),
    createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "appointment.time_proposed",
      resourceType: "appointment",
      resourceId: values.data.appointmentId,
      patientId: patientRowId(existing as Record<string, unknown>),
      summary: "Doctor proposed an alternative appointment time.",
    }),
  ]);
  revalidatePath("/doctor");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin");
  revalidatePath("/patients/" + existing.userId + "/dashboard");
  revalidatePath("/patients/" + existing.userId + "/dashboard/appointments");
  return { success: true as const, appointment: updated };
}

export async function respondToDoctorAppointmentProposal(
  appointmentId: string,
  response: "accept" | "decline"
) {
  const account = await requirePatient();
  if (!["accept", "decline"].includes(response) || !appointmentId.trim() || appointmentId.length > 36) {
    return { success: false as const, error: "Invalid appointment response." };
  }
  const existing = await tablesDB.getRow({ ...config(), rowId: appointmentId });
  if (existing.userId !== account.$id || !["pending", "scheduled"].includes(String(existing.status)) ||
      existing.rescheduleStatus !== "doctor_proposed" || !existing.proposedSchedule) {
    return { success: false as const, error: "This proposal is no longer available." };
  }

  let data: Record<string, unknown>;
  let title: string;
  let message: string;
  if (response === "accept") {
    const schedule = new Date(String(existing.proposedSchedule));
    if (schedule.getTime() <= Date.now()) {
      return { success: false as const, error: "This proposed time has passed. Request another date from your appointments page." };
    }
    if (typeof existing.doctorId !== "string" || !existing.doctorId) {
      return { success: false as const, error: "The assigned doctor could not be verified." };
    }
    data = {
      schedule: schedule.toISOString(),
      status: "scheduled",
      proposedSchedule: null,
      rescheduleStatus: null,
      rescheduleReason: "",
    };
    title = "Patient accepted the proposed time";
    message = "The patient accepted your alternative appointment time.";
  } else {
    data = {
      proposedSchedule: null,
      rescheduleStatus: null,
      rescheduleReason: "",
    };
    title = "Patient declined the proposed time";
    message = "The patient declined your proposed time and may request another date.";
  }

  const updated = response === "accept"
    ? await (async () => {
        const schedule = new Date(String(existing.proposedSchedule));
        const durationMinutes = Number(existing.durationMinutes) >= 5 && Number(existing.durationMinutes) <= 480
          ? Number(existing.durationMinutes)
          : 30;
        const schedulingRules = await getClinicSchedulingRules();
        return withAppointmentScheduleLocks({
          doctorId: String(existing.doctorId),
          patientUserId: account.$id,
          schedule,
          durationMinutes,
          timeZone: schedulingRules.timezone,
          doctorBufferMinutes: schedulingRules.bufferMinutes,
          previous: {
            doctorId: String(existing.doctorId),
            patientUserId: account.$id,
            schedule: String(existing.schedule),
            durationMinutes,
          },
        }, async transactionId => {
          await assertDoctorAvailability(String(existing.doctorId), schedule, durationMinutes, appointmentId);
          await assertPatientAvailability(account.$id, schedule, durationMinutes, appointmentId);
          return updateRowIfSnapshotCurrentInTransaction(tablesDB, {
            ...config(),
            rowId: appointmentId,
            expectedUpdatedAt: String(existing.$updatedAt || ""),
            data,
          }, transactionId);
        });
      })()
    : await updateRowIfSnapshotCurrent(tablesDB, {
        ...config(),
        rowId: appointmentId,
        expectedUpdatedAt: String(existing.$updatedAt || ""),
        data,
      });
  const doctorUserId = await (async () => {
    if (typeof existing.doctorId !== "string") return "";
    const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: DOCTOR_COLLECTION_ID!, rowId: existing.doctorId });
    return doctor.isActive === true && typeof doctor.userId === "string" ? doctor.userId : "";
  })();

  await Promise.all([
    ...(doctorUserId ? [notifyDoctor(doctorUserId, appointmentId, title, message)] : []),
    createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "patient",
      action: response === "accept" ? "appointment.proposal_accepted" : "appointment.proposal_declined",
      resourceType: "appointment",
      resourceId: appointmentId,
      patientId: patientRowId(existing as Record<string, unknown>),
      summary: response === "accept" ? "Patient accepted the proposed appointment time." : "Patient declined the proposed appointment time.",
    }),
  ]);
  revalidatePath("/doctor");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard/appointments");
  revalidatePath("/patients/" + account.$id + "/dashboard");
  revalidatePath("/patients/" + account.$id + "/dashboard/appointments");
  return { success: true as const, appointment: updated };
}



export async function declinePatientTimeRequest(appointmentId: string) {
  const account = await requireDoctor();
  const doctor = await getDoctorForAccount(account.$id);
  if (typeof appointmentId !== "string" || !appointmentId.trim() || appointmentId.length > 36) {
    return { success: false as const, error: "Invalid appointment request." };
  }
  const existing = await tablesDB.getRow({ ...config(), rowId: appointmentId });
  if (existing.doctorId !== doctor.$id || !["pending", "scheduled"].includes(String(existing.status)) ||
      existing.rescheduleStatus !== "patient_requested" || !existing.proposedSchedule) {
    return { success: false as const, error: "This patient time-change request is no longer available." };
  }

  const updated = await updateRowIfSnapshotCurrent(tablesDB, {
    ...config(),
    rowId: appointmentId,
    expectedUpdatedAt: String(existing.$updatedAt || ""),
    data: { proposedSchedule: null, rescheduleStatus: null, rescheduleReason: "" },
  });
  await Promise.all([
    notifyPatient(existing as Record<string, unknown>, "Your time-change request was declined", "Your original appointment remains unchanged. You can request another time from your appointments page."),
    createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "appointment.time_request_declined",
      resourceType: "appointment",
      resourceId: appointmentId,
      patientId: patientRowId(existing as Record<string, unknown>),
      summary: "Doctor declined the patient's requested alternative time; the original appointment was retained.",
    }),
  ]);
  revalidatePath("/doctor");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard/appointments");
  return { success: true as const, appointment: updated };
}

export async function declineDoctorAppointment(appointmentId: string) {
  const account = await requireDoctor();
  const doctor = await getDoctorForAccount(account.$id);
  if (typeof appointmentId !== "string" || !appointmentId.trim() || appointmentId.length > 36) {
    return { success: false as const, error: "Invalid appointment request." };
  }
  const existing = await tablesDB.getRow({ ...config(), rowId: appointmentId });
  if (existing.doctorId !== doctor.$id || existing.status !== "pending" || existing.rescheduleStatus) {
    return { success: false as const, error: "Only a new pending appointment request can be declined." };
  }
  const updated = await updateRowIfSnapshotCurrent(tablesDB, {
    ...config(),
    rowId: appointmentId,
    expectedUpdatedAt: String(existing.$updatedAt || ""),
    data: {
      status: "cancelled",
      cancellationReason: "The assigned doctor is unable to accept this appointment request. Please contact the clinic to arrange another time.",
      proposedSchedule: null,
      rescheduleStatus: null,
      rescheduleReason: "",
    },
  });
  await Promise.all([
    notifyPatient(existing as Record<string, unknown>, "Appointment request not accepted", "Your doctor could not accept this booking. The appointment has been released; contact the clinic or submit another request.", "appointment_cancelled"),
    createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "appointment.declined",
      resourceType: "appointment",
      resourceId: appointmentId,
      patientId: patientRowId(existing as Record<string, unknown>),
      summary: "Doctor declined a pending appointment request and released its time.",
    }),
    offerWaitlistForCancelledAppointment(appointmentId).catch(error => {
      const waitlistError = error as { code?: number; type?: string };
      console.error("Waitlist offer after doctor decline failed:", {
        code: waitlistError?.code,
        type: waitlistError?.type,
      });
      return { offered: false as const, reason: "OFFER_FAILED" };
    }),
  ]);
  revalidatePath("/doctor");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard");
  revalidatePath("/patients/" + String(existing.userId) + "/dashboard/appointments");
  return { success: true as const, appointment: updated };
}
