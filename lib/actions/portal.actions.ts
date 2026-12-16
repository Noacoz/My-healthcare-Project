"use server";

import { Query } from "node-appwrite";

import {
  APPOINTMENT_COLLECTION_ID,
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireDoctor, requirePatient } from "@/lib/auth";
import { parseStringify } from "@/lib/utils";

function requireStorageConfig() {
  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !PATIENT_COLLECTION_ID) {
    throw new Error("CarePulse storage is not configured.");
  }
}

export async function getPatientPortalData() {
  const account = await requirePatient();
  requireStorageConfig();

  const patientResult = await tablesDB.listRows({
    databaseId: DATABASE_ID!,
    tableId: PATIENT_COLLECTION_ID!,
    queries: [
      Query.equal("userId", [account.$id]),
      Query.limit(1),
    ],
  });

  let appointmentResult;

  try {
    appointmentResult = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: APPOINTMENT_COLLECTION_ID!,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.limit(50),
      ],
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 400) {
      return parseStringify({
        ready: false as const,
        reason:
          "Appointment listing needs its patient-ownership index. Ask the administrator to run the reviewed CarePulse schema setup.",
        account: {
          id: account.$id,
          name: account.name,
          email: account.email,
        },
        patient: patientResult.rows[0] ?? null,
        appointments: [],
        totalAppointments: 0,
      });
    }

    console.error("Patient appointment listing failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    throw new Error("Your appointments could not be retrieved.");
  }

  const appointments = [...appointmentResult.rows].sort((left, right) => {
    return (
      new Date(String(right.schedule)).getTime() -
      new Date(String(left.schedule)).getTime()
    );
  });

  return parseStringify({
    ready: true as const,
    account: {
      id: account.$id,
      name: account.name,
      email: account.email,
    },
    patient: patientResult.rows[0] ?? null,
    appointments,
    totalAppointments: appointmentResult.total,
  });
}

export async function getDoctorPortalData() {
  const account = await requireDoctor();

  if (!DATABASE_ID || !APPOINTMENT_COLLECTION_ID || !DOCTOR_COLLECTION_ID) {
    return {
      ready: false as const,
      reason: "Doctor profiles have not been configured for this deployment.",
      account: { id: account.$id, name: account.name, email: account.email },
    };
  }

  let doctorProfile;

  try {
    const doctorResult = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.limit(1),
      ],
    });

    doctorProfile = doctorResult.rows[0];
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 404 || appwriteError?.code === 400) {
      return {
        ready: false as const,
        reason: "The doctor registry and its account lookup index have not been installed in Appwrite yet.",
        account: { id: account.$id, name: account.name, email: account.email },
      };
    }

    console.error("Doctor profile lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    throw new Error("Your doctor profile could not be verified.");
  }

  if (!doctorProfile) {
    return {
      ready: false as const,
      reason: "Your doctor account is waiting for an administrator to link your clinical profile.",
      account: { id: account.$id, name: account.name, email: account.email },
    };
  }

  if (doctorProfile.isActive !== true) {
    return {
      ready: false as const,
      reason: "Your doctor profile is inactive. Contact the CarePulse administrator.",
      account: { id: account.$id, name: account.name, email: account.email },
    };
  }

  let result;

  try {
    result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: APPOINTMENT_COLLECTION_ID,
      queries: [
        Query.equal("doctorId", [doctorProfile.$id]),
        Query.orderDesc("$createdAt"),
        Query.limit(100),
        Query.select([
          "$id",
          "$createdAt",
          "doctorId",
          "schedule",
          "status",
          "reason",
          "durationMinutes",
          "proposedSchedule",
          "rescheduleStatus",
          "rescheduleReason",
          "patient.$id",
          "patient.name",
        ]),
      ],
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        reason: "Doctor-to-appointment assignment has not been migrated yet. Contact the CarePulse administrator.",
        account: { id: account.$id, name: account.name, email: account.email },
      };
    }

    console.error("Doctor appointment lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    throw new Error("Your appointment schedule could not be retrieved.");
  }

  const appointments = result.rows;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const calendarResult = await tablesDB.listRows({
    databaseId: DATABASE_ID,
    tableId: APPOINTMENT_COLLECTION_ID,
    queries: [
      Query.equal("doctorId", [doctorProfile.$id]),
      Query.greaterThanEqual("schedule", today.toISOString()),
      Query.orderAsc("schedule"),
      Query.limit(500),
      Query.select(["$id", "$createdAt", "doctorId", "schedule", "status", "reason", "durationMinutes", "proposedSchedule", "rescheduleStatus", "rescheduleReason", "patient.$id", "patient.name"]),
    ],
  });
  const calendarAppointments = calendarResult.rows;
  const now = Date.now();
  const todayStart = new Date(today);
  const tomorrowStart = new Date(todayStart);
  tomorrowStart.setDate(tomorrowStart.getDate() + 1);

  const todaysCount = calendarAppointments.filter((appointment) => {
    const scheduledAt = new Date(String(appointment.schedule)).getTime();
    return (
      scheduledAt >= todayStart.getTime() &&
      scheduledAt < tomorrowStart.getTime() &&
      appointment.status !== "cancelled"
    );
  }).length;

  const upcomingCount = calendarAppointments.filter((appointment) => {
    const scheduledAt = new Date(String(appointment.schedule)).getTime();
    return scheduledAt >= now && appointment.status !== "cancelled";
  }).length;

  return parseStringify({
    ready: true as const,
    profile: doctorProfile,
    account: {
      id: account.$id,
      name: account.name,
      email: account.email,
    },
    appointments,
    calendarAppointments,
    totalAppointments: result.total,
    todaysCount,
    upcomingCount,
    pendingCount: appointments.filter(
      (appointment) => appointment.status === "pending"
    ).length,
  });
}
