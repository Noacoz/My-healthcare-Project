"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import {
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
  users,
} from "@/lib/appwrite.config";
import { isCrossRoleAccount, requireAdminPermission } from "@/lib/auth";
import { CAREPULSE_ROLES } from "@/lib/iam";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import { updateRowIfSnapshotCurrent } from "@/lib/transactional-row";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";

const doctorInputSchema = z.object({
  email: z.string().trim().email().max(255),
  name: z.string().trim().min(2).max(100),
  specialty: z.string().trim().min(2).max(100),
  department: z.string().trim().max(100).optional(),
  licenseNumber: z.string().trim().max(100).optional(),
}).strict();

const updateDoctorProfessionalProfileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  specialty: z.string().trim().min(2).max(100),
  department: z.string().trim().max(100).optional(),
  licenseNumber: z.string().trim().max(100).optional(),
}).strict();



function requireDoctorTable() {
  if (!DATABASE_ID || !DOCTOR_COLLECTION_ID) {
    throw new Error("Doctor registry is not configured.");
  }

  return {
    databaseId: DATABASE_ID,
    tableId: DOCTOR_COLLECTION_ID,
  };
}

export async function getAdminPatientDirectory() {
  await requireAdminPermission("patients:read");

  if (!DATABASE_ID || !PATIENT_COLLECTION_ID) {
    throw new Error("Patient storage is not configured.");
  }

  try {
    let result;

    try {
      result = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: PATIENT_COLLECTION_ID,
        queries: [
          Query.orderDesc("$createdAt"),
          Query.limit(100),
          Query.select([
            "$id",
            "$createdAt",
            "name",
            "email",
            "phone",
            "primaryPhysician",
            "identificationDocumentId",
          ]),
        ],
      });
    } catch (error: unknown) {
      if ((error as { code?: number })?.code !== 400) throw error;

      result = await tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: PATIENT_COLLECTION_ID,
        queries: [
          Query.limit(100),
          Query.select([
            "$id",
            "$createdAt",
            "name",
            "email",
            "phone",
            "primaryPhysician",
            "identificationDocumentId",
          ]),
        ],
      });
    }

    const patients = result.rows.map((row) => {
      const { identificationDocumentId, ...safePatient } = row;
      return {
        ...safePatient,
        hasIdentificationDocument: typeof identificationDocumentId === "string" && identificationDocumentId.length > 0,
      };
    });

    return parseStringify({
      ready: true as const,
      patients,
      total: result.total,
      limit: 100,
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Admin patient directory failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    throw new Error("The patient directory could not be retrieved.");
  }
}

export async function getAdminDoctorDirectory() {
  await requireAdminPermission("doctors:read");

  let tableConfig: { databaseId: string; tableId: string };

  try {
    tableConfig = requireDoctorTable();
  } catch {
    return {
      ready: false as const,
      reason: "Doctor registry environment configuration is missing.",
      doctors: [],
      total: 0,
    };
  }

  try {
    const result = await tablesDB.listRows({
      ...tableConfig,
      queries: [
        Query.limit(100),
        Query.select([
          "$id",
          "$createdAt",
          "userId",
          "name",
          "email",
          "specialty",
          "department",
          "licenseNumber",
          "isActive",
        ]),
      ],
    });

    return parseStringify({
      ready: true as const,
      doctors: result.rows,
      total: result.total,
      limit: 100,
    });
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (appwriteError?.code === 404) {
      return {
        ready: false as const,
        reason: "The doctor registry table has not been provisioned in the existing Appwrite project.",
        doctors: [],
        total: 0,
      };
    }

    console.error("Admin doctor directory failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    throw new Error("The doctor directory could not be retrieved.");
  }
}

export async function linkExistingDoctorAccount(input: unknown) {
  const administrator = await requireAdminPermission("doctors:manage");

  const parsed = doctorInputSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false as const,
      error: "Enter a valid doctor name, email address and specialty.",
    };
  }

  let tableConfig: { databaseId: string; tableId: string };

  try {
    tableConfig = requireDoctorTable();
  } catch {
    return {
      success: false as const,
      error: "Provision the doctor registry before linking doctor accounts.",
    };
  }

  let createdRowId: string | undefined;
  let originalLabels: string[] | undefined;
  let targetUserId: string | undefined;

  try {
    const values = parsed.data;
    const accountList = await users.list({
      queries: [
        Query.equal("email", [values.email.toLowerCase()]),
        Query.limit(2),
      ],
    });

    if (accountList.users.length !== 1) {
      return {
        success: false as const,
        error: "No unique Appwrite account was found for that email address.",
      };
    }

    const account = accountList.users[0];
    targetUserId = account.$id;
    originalLabels = [...account.labels];

    if (account.labels.includes("admin") && !isCrossRoleAccount(account)) {
      return {
        success: false as const,
        error: "An administrator account cannot also be assigned as a doctor.",
      };
    }

    if (CAREPULSE_ROLES.some((role) => role.assignable && account.labels.includes(role.id))) {
      return {
        success: false as const,
        error: "Remove the delegated staff role before linking this account as a doctor.",
      };
    }

    if (!account.emailVerification) {
      return {
        success: false as const,
        error: "The Appwrite email address must be verified before linking a doctor profile.",
      };
    }

    const patientProfiles = await tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: PATIENT_COLLECTION_ID!,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.limit(1),
      ],
    });

    if (patientProfiles.rows.length > 0 && !isCrossRoleAccount(account)) {
      return {
        success: false as const,
        error: "This account already owns a patient profile and cannot be converted into a doctor account.",
      };
    }

    const existingDoctors = await tablesDB.listRows({
      ...tableConfig,
      queries: [
        Query.equal("userId", [account.$id]),
        Query.limit(1),
      ],
    });

    if (existingDoctors.rows.length > 0) {
      return {
        success: false as const,
        error: "This Appwrite account is already linked to a doctor profile.",
      };
    }

    const doctorRow = await tablesDB.createRow({
      ...tableConfig,
      rowId: ID.unique(),
      data: {
        userId: account.$id,
        name: values.name,
        email: account.email,
        specialty: values.specialty,
        ...(values.department ? { department: values.department } : {}),
        ...(values.licenseNumber ? { licenseNumber: values.licenseNumber } : {}),
        isActive: false,
      },
    });

    createdRowId = doctorRow.$id;

    const nextLabels = Array.from(new Set([...account.labels, "doctor"]));

    await users.updateLabels({
      userId: account.$id,
      labels: nextLabels,
    });

    await tablesDB.updateRow({
      ...tableConfig,
      rowId: doctorRow.$id,
      data: { isActive: true },
    });

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "doctor.linked",
      resourceType: "doctor",
      resourceId: String(doctorRow.$id),
      summary: "Administrator linked a verified Appwrite account to a doctor profile.",
    });

    revalidatePath("/admin");
    revalidatePath("/admin/doctors");

    return {
      success: true as const,
      message: "The existing Appwrite account is now linked to an active doctor profile.",
    };
  } catch (error: unknown) {
    if (targetUserId && originalLabels) {
      await users.updateLabels({
        userId: targetUserId,
        labels: originalLabels,
      }).catch(() => undefined);
    }

    if (createdRowId) {
      await tablesDB.deleteRow({
        ...tableConfig,
        rowId: createdRowId,
      }).catch(() => undefined);
    }

    const appwriteError = error as { code?: number; type?: string };
    console.error("Doctor account linking failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    if (appwriteError?.code === 404) {
      return {
        success: false as const,
        error: "The doctor registry or its required schema is not ready. Run the reviewed Appwrite provisioning step first.",
      };
    }

    if (appwriteError?.code === 409) {
      return {
        success: false as const,
        error: "A doctor profile with this account identifier already exists.",
      };
    }

    return {
      success: false as const,
      error: "The doctor account could not be linked. No profile activation was confirmed.",
    };
  }
}

export async function setDoctorAccountActive(
  doctorId: string,
  isActive: boolean
) {
  const administrator = await requireAdminPermission("doctors:manage");

  if (typeof doctorId !== "string" || !doctorId.trim() || typeof isActive !== "boolean") {
    return {
      success: false as const,
      error: "Invalid doctor status request.",
    };
  }

  const tableConfig = requireDoctorTable();
  let originalLabels: string[] | undefined;
  let originalActive: boolean | undefined;

  try {
    const doctor = await tablesDB.getRow({
      ...tableConfig,
      rowId: doctorId,
    });

    const account = await users.get({ userId: String(doctor.userId) });
    originalLabels = [...account.labels];
    originalActive = doctor.isActive === true;

    if (isActive && account.labels.includes("admin") && !isCrossRoleAccount(account)) {
      return {
        success: false as const,
        error: "An administrator account cannot be activated as a doctor.",
      };
    }

    if (isActive && CAREPULSE_ROLES.some((role) => role.assignable && account.labels.includes(role.id))) {
      return {
        success: false as const,
        error: "An account with a delegated staff role cannot also be activated as a doctor.",
      };
    }

    if (isActive && !account.emailVerification) {
      return {
        success: false as const,
        error: "The Appwrite email address must be verified before doctor access can be activated.",
      };
    }

    if (isActive) {
      const patientProfiles = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: PATIENT_COLLECTION_ID!,
        queries: [
          Query.equal("userId", [account.$id]),
          Query.limit(1),
        ],
      });

      if (patientProfiles.rows.length > 0 && !isCrossRoleAccount(account)) {
        return {
          success: false as const,
          error: "This account already owns a patient profile.",
        };
      }
    }

    const nextLabels = isActive
      ? Array.from(new Set([...account.labels, "doctor"]))
      : account.labels.filter((label: string) => label !== "doctor");

    await users.updateLabels({
      userId: account.$id,
      labels: nextLabels,
    });

    await tablesDB.updateRow({
      ...tableConfig,
      rowId: doctorId,
      data: { isActive },
    });

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: isActive ? "doctor.activated" : "doctor.deactivated",
      resourceType: "doctor",
      resourceId: doctorId,
      summary: isActive
        ? "Administrator activated a doctor profile."
        : "Administrator deactivated a doctor profile.",
    });

    revalidatePath("/admin/doctors");
    revalidatePath("/doctor");

    return {
      success: true as const,
      message: isActive ? "Doctor access activated." : "Doctor access deactivated.",
    };
  } catch (error: unknown) {
    if (originalLabels && doctorId) {
      try {
        const doctor = await tablesDB.getRow({
          ...tableConfig,
          rowId: doctorId,
        });

        await users.updateLabels({
          userId: String(doctor.userId),
          labels: originalLabels,
        });

        if (originalActive !== undefined) {
          await tablesDB.updateRow({
            ...tableConfig,
            rowId: doctorId,
            data: { isActive: originalActive },
          });
        }
      } catch {
        console.error("Doctor status rollback could not be confirmed.");
      }
    }

    const appwriteError = error as { code?: number; type?: string };
    console.error("Doctor status update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "Doctor access could not be updated.",
    };
  }
}

export async function updateDoctorProfessionalProfile(doctorId: string, input: unknown) {
  const administrator = await requireAdminPermission("doctors:manage");

  if (typeof doctorId !== "string" || !doctorId.trim() || doctorId.length > 36) {
    return {
      success: false as const,
      error: "Select a valid doctor profile.",
    };
  }

  const parsed = updateDoctorProfessionalProfileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "Enter a valid professional name, specialty and licence details.",
    };
  }

  try {
    const tableConfig = requireDoctorTable();
    const doctor = await tablesDB.getRow({
      ...tableConfig,
      rowId: doctorId,
    });
    const expectedUpdatedAt = typeof doctor.$updatedAt === "string" ? doctor.$updatedAt : "";

    const updated = await updateRowIfSnapshotCurrent(tablesDB, {
      ...tableConfig,
      rowId: doctorId,
      expectedUpdatedAt,
      data: {
        name: parsed.data.name,
        specialty: parsed.data.specialty,
        department: parsed.data.department || "",
        licenseNumber: parsed.data.licenseNumber || "",
      },
    });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "doctor.professional_identity_updated",
      resourceType: "doctor",
      resourceId: doctorId,
      summary: "Administrator updated a doctor's professional identity details.",
    });

    revalidatePath("/admin/doctors");
    revalidatePath("/doctor");
    revalidatePath("/doctor/profile");

    return {
      success: true as const,
      message: "The doctor's professional details were updated.",
      warning: auditRecorded ? undefined : "The profile was updated, but the audit event could not be recorded. Notify the security administrator.",
      doctor: parseStringify(updated),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (error instanceof Error && error.message === "APPOINTMENT_STATE_CONFLICT") {
      return {
        success: false as const,
        error: "This doctor profile changed while you were editing it. Refresh the directory and review the latest details.",
      };
    }
    if (appwriteError?.code === 404) {
      return {
        success: false as const,
        error: "The doctor profile could not be found.",
      };
    }

    console.error("Administrator doctor profile correction failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return {
      success: false as const,
      error: "The doctor's professional details could not be updated.",
    };
  }
}

