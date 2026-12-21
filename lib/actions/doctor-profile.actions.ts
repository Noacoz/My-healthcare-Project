"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import {
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  PATIENT_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { isCrossRoleAccount, requireDoctor } from "@/lib/auth";
import { parseDoctorSelfServiceProfilePatch } from "@/lib/doctor-profile-policy";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";

const profileSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(20).optional(),
  specialty: z.string().trim().min(2).max(100),
  department: z.string().trim().max(100).optional(),
  licenseNumber: z.string().trim().max(100).optional(),
}).strict();

function requireDoctorRegistry() {
  if (!DATABASE_ID || !DOCTOR_COLLECTION_ID) {
    throw new Error("DOCTOR_REGISTRY_NOT_CONFIGURED");
  }

  return { databaseId: DATABASE_ID, tableId: DOCTOR_COLLECTION_ID };
}

async function findOwnProfile(userId: string) {
  const config = requireDoctorRegistry();
  const result = await tablesDB.listRows({
    ...config,
    queries: [Query.equal("userId", [userId]), Query.limit(2)],
  });

  if (result.rows.length > 1) {
    throw new Error("DUPLICATE_DOCTOR_PROFILES");
  }

  return result.rows[0] ?? null;
}

export async function getMyDoctorProfile() {
  const account = await requireDoctor();

  try {
    const profile = await findOwnProfile(account.$id);
    return {
      ready: true as const,
      profile: profile ? parseStringify(profile) : null,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    if (
      error instanceof Error &&
      error.message === "DOCTOR_REGISTRY_NOT_CONFIGURED"
    ) {
      return {
        ready: false as const,
        profile: null,
        reason: "The doctor registry is not configured for this deployment.",
      };
    }

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        profile: null,
        reason: "The doctor registry schema or account lookup index has not been provisioned.",
      };
    }

    console.error("Doctor profile retrieval failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return {
      ready: false as const,
      profile: null,
      reason: "Your doctor profile could not be retrieved right now.",
    };
  }
}

export async function createMyDoctorProfile(input: unknown) {
  const account = await requireDoctor();

  if (!account.emailVerification) {
    return {
      success: false as const,
      error: "Verify your Appwrite email address before submitting a doctor profile.",
    };
  }

  const parsed = profileSchema.safeParse(input);
  if (!parsed.success) {
    return {
      success: false as const,
      error: "Enter a valid name, specialty and profile details.",
    };
  }

  try {
    const config = requireDoctorRegistry();
    const existing = await findOwnProfile(account.$id);
    if (existing) {
      return {
        success: false as const,
        error: "A doctor profile is already linked to this account. Open it to make changes.",
      };
    }

    if (!isCrossRoleAccount(account)) {
      if (!PATIENT_COLLECTION_ID) {
        return {
          success: false as const,
          error: "Patient account verification is not configured. Contact the administrator.",
        };
      }

      const patientProfiles = await tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: PATIENT_COLLECTION_ID,
        queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
      });

      if (patientProfiles.rows.length > 0) {
        return {
          success: false as const,
          error: "This account already has a patient profile. Contact an administrator to resolve the role assignment.",
        };
      }
    }

    const values = parsed.data;
    const row = await tablesDB.createRow({
      ...config,
      rowId: ID.unique(),
      data: {
        userId: account.$id,
        name: values.name,
        email: account.email,
        phone: values.phone || "",
        specialty: values.specialty,
        department: values.department || "",
        licenseNumber: values.licenseNumber || "",
        isActive: false,
      },
    });

    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor.profile_submitted",
      resourceType: "doctor",
      resourceId: String(row.$id),
      summary: "Doctor submitted a profile for administrator review.",
    });

    revalidatePath("/doctor");
    revalidatePath("/doctor/profile");
    revalidatePath("/admin/doctors");

    return {
      success: true as const,
      message: "Your profile has been submitted. An administrator must review and activate it before clinical features are enabled.",
      profile: parseStringify(row),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Doctor profile creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    if (appwriteError?.code === 409) {
      return {
        success: false as const,
        error: "A profile already exists for this account.",
      };
    }

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        success: false as const,
        error: "The doctor registry is not ready. Ask an administrator to complete the reviewed Appwrite doctor migration.",
      };
    }

    return {
      success: false as const,
      error: "Your doctor profile could not be submitted.",
    };
  }
}

export async function updateMyDoctorProfile(input: unknown) {
  const account = await requireDoctor();
  const patch = parseDoctorSelfServiceProfilePatch(input);

  if (!patch) {
    return {
      success: false as const,
      error: "Only your contact phone can be changed here. Professional identity and licence changes require administrator review.",
    };
  }

  try {
    const config = requireDoctorRegistry();
    const profile = await findOwnProfile(account.$id);

    if (!profile?.$id) {
      return {
        success: false as const,
        error: "No doctor profile is linked to this account yet.",
      };
    }

    const updated = await tablesDB.updateRow({
      ...config,
      rowId: String(profile.$id),
      data: {
        phone: patch.phone,
      },
    });

    await createCarePulseAuditEvent({
      actorUserId: account.$id,
      actorRole: "doctor",
      action: "doctor.profile_updated",
      resourceType: "doctor",
      resourceId: String(updated.$id),
      summary: "Doctor updated their own profile details.",
    });

    revalidatePath("/doctor");
    revalidatePath("/doctor/profile");
    revalidatePath("/admin/doctors");

    return {
      success: true as const,
      message: "Your contact number has been updated. Changes to your professional identity and licence details require administrator review.",
      profile: parseStringify(updated),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("Doctor profile update failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        success: false as const,
        error: "The doctor profile could not be updated because the registry schema is not ready.",
      };
    }

    return {
      success: false as const,
      error: "Your doctor profile could not be updated.",
    };
  }
}
