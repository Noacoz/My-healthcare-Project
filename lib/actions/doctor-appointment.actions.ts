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
import { assertDoctorAvailability } from "@/lib/doctor-availability";
import {
  createCarePulseAuditEvent,
  createCarePulseNotification,
} from "@/lib/server/operations";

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

async function notifyPatient(row: Record<string, unknown>, title: string, message: string) {
  const recipient = typeof row.userId === "string" ? row.userId : "";
  if (!recipient) throw new Error("PATIENT_ACCOUNT_NOT_FOUND");
  await createCarePulseNotification({
    recipientUserId: recipient,
    recipientRole: "patient",
    type: "appointment_scheduled",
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
  const proposed = existing.rescheduleStatus === "patient_requested" && existing.proposedSchedule
    ? new Date(String(existing.proposedSchedule))
    : new Date(String(existing.schedule));
  if (!Number.isFinite(proposed.getTime()) || proposed.getTime() <= Date.now()) {
    return { success: false as const, error: "The requested appointment time must be in the future." };
  }

  await assertDoctorAvailability(String(doctor.$id), proposed, Number(existing.durationMinutes) || 30, appointmentId);
  const updated = await tablesDB.updateRow({
    ...config(),
    rowId: appointmentId,
    data: {
      schedule: proposed.toISOString(),
      status: "scheduled",
      proposedSchedule: null,
      rescheduleStatus: null,
      rescheduleReason: "",
    },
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

  await assertDoctorAvailability(
    String(doctor.$id),
    values.data.proposedSchedule,
    Number(existing.durationMinutes) || 30,
    values.data.appointmentId
  );

  const updated = await tablesDB.updateRow({
    ...config(),
    rowId: values.data.appointmentId,
    data: {
      proposedSchedule: values.data.proposedSchedule.toISOString(),
      rescheduleStatus: "doctor_proposed",
      rescheduleReason: values.data.reason,
    },
  });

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
  if (existing.userId !== account.$id || existing.rescheduleStatus !== "doctor_proposed" || !existing.proposedSchedule) {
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
    await assertDoctorAvailability(existing.doctorId, schedule, Number(existing.durationMinutes) || 30, appointmentId);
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

  const updated = await tablesDB.updateRow({ ...config(), rowId: appointmentId, data });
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
  revalidatePath("/patients/" + account.$id + "/dashboard");
  return { success: true as const, appointment: updated };
}

export async function requestAnotherAppointmentTime(input: unknown) {
  const account = await requirePatient();
  const values = proposalSchema.safeParse(input);
  if (!values.success || values.data.proposedSchedule.getTime() <= Date.now()) {
    return { success: false as const, error: "Enter a valid future date, time and reason." };
  }
  const existing = await tablesDB.getRow({ ...config(), rowId: values.data.appointmentId });
  if (existing.userId !== account.$id || !["pending", "scheduled"].includes(String(existing.status))) {
    return { success: false as const, error: "This appointment can no longer be changed." };
  }
  if (typeof existing.doctorId !== "string" || !existing.doctorId) {
    return { success: false as const, error: "The assigned doctor could not be verified." };
  }

  const updated = await tablesDB.updateRow({
    ...config(),
    rowId: values.data.appointmentId,
    data: {
      proposedSchedule: values.data.proposedSchedule.toISOString(),
      rescheduleStatus: "patient_requested",
      rescheduleReason: values.data.reason,
    },
  });
  const doctor = await tablesDB.getRow({ databaseId: DATABASE_ID!, tableId: DOCTOR_COLLECTION_ID!, rowId: existing.doctorId });
  if (doctor.isActive === true && typeof doctor.userId === "string") {
    await notifyDoctor(doctor.userId, values.data.appointmentId, "Patient requested another appointment time", "A patient has requested a different date and time. Review the request in your appointments workspace.");
  }
  await createCarePulseAuditEvent({
    actorUserId: account.$id,
    actorRole: "patient",
    action: "appointment.alternative_requested",
    resourceType: "appointment",
    resourceId: values.data.appointmentId,
    patientId: patientRowId(existing as Record<string, unknown>),
    summary: "Patient requested an alternative appointment time.",
  });
  revalidatePath("/doctor");
  revalidatePath("/doctor/appointments");
  revalidatePath("/admin");
  revalidatePath("/patients/" + account.$id + "/dashboard");
  return { success: true as const, appointment: updated };
}
