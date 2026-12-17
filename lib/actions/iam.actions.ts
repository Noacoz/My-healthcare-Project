"use server";

import { revalidatePath } from "next/cache";
import { Query } from "node-appwrite";
import { z } from "zod";

import { DATABASE_ID, DOCTOR_COLLECTION_ID, PATIENT_COLLECTION_ID, tablesDB, users } from "@/lib/appwrite.config";
import { requireAdminPermission } from "@/lib/auth";
import { CAREPULSE_ROLES } from "@/lib/iam";
import { createCarePulseAuditEvent } from "@/lib/server/operations";

const assignSchema = z.object({
  email: z.string().trim().email().max(255),
  roleId: z.string().trim().min(2).max(64),
}).strict();

const staffRoleIds = CAREPULSE_ROLES.filter((role) => role.assignable).map((role) => role.id);

export async function assignCarePulseStaffRole(input: unknown) {
  const administrator = await requireAdminPermission("iam:manage");
  const parsed = assignSchema.safeParse(input);
  if (!parsed.success || !staffRoleIds.includes(parsed.data.roleId)) {
    return { success: false as const, error: "Choose a valid staff role and enter the existing account email." };
  }

  try {
    const result = await users.list({
      queries: [Query.equal("email", [parsed.data.email.toLowerCase()]), Query.limit(2)],
    });
    if (result.users.length !== 1) {
      return { success: false as const, error: "No unique Appwrite account was found for that email." };
    }

    const account = result.users[0];
    if (!DATABASE_ID || !DOCTOR_COLLECTION_ID || !PATIENT_COLLECTION_ID) {
      return { success: false as const, error: "Patient and doctor profile tables must be configured before staff-role assignment." };
    }
    const [patientProfiles, doctorProfiles] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: PATIENT_COLLECTION_ID,
        queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID,
        tableId: DOCTOR_COLLECTION_ID,
        queries: [Query.equal("userId", [account.$id]), Query.limit(1)],
      }),
    ]);
    if (patientProfiles.rows.length || doctorProfiles.rows.length) {
      return { success: false as const, error: "Accounts with an existing patient or doctor profile cannot receive a delegated staff role." };
    }
    if (!account.status) {
      return { success: false as const, error: "Disabled accounts cannot receive a staff role." };
    }
    if (!account.emailVerification) {
      return { success: false as const, error: "Verify the account email before assigning a staff role." };
    }
    if (account.labels.some((label) => ["admin", "doctor", "patient", "super_admin"].includes(label))) {
      return { success: false as const, error: "Protected administrator, doctor, patient or platform-owner accounts cannot be converted into delegated staff accounts." };
    }

    const existingStaffLabels = account.labels.filter((label) => staffRoleIds.includes(label));
    const nextLabels = account.labels.filter((label) => !staffRoleIds.includes(label));
    nextLabels.push(parsed.data.roleId);
    await users.updateLabels({ userId: account.$id, labels: Array.from(new Set(nextLabels)) });

    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "iam.staff_role_assigned",
      resourceType: "user",
      resourceId: account.$id,
      summary: "Administrator assigned a least-privilege CarePulse staff role.",
    }).catch(() => false);
    revalidatePath("/admin/iam");
    return {
      success: true as const,
      message: "Role assigned. Previous delegated role: " + (existingStaffLabels[0] || "none") + (auditRecorded ? "." : ". Audit event could not be confirmed; verify the audit trail."),
    };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("CarePulse role assignment failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: "The Appwrite account role could not be updated. No role change is confirmed." };
  }
}

export async function revokeCarePulseStaffRole(email: string) {
  const administrator = await requireAdminPermission("iam:manage");
  const parsed = z.string().trim().email().max(255).safeParse(email);
  if (!parsed.success) return { success: false as const, error: "Enter a valid existing account email." };

  try {
    const result = await users.list({
      queries: [Query.equal("email", [parsed.data.toLowerCase()]), Query.limit(2)],
    });
    if (result.users.length !== 1) return { success: false as const, error: "No unique Appwrite account was found for that email." };
    const account = result.users[0];
    const nextLabels = account.labels.filter((label) => !staffRoleIds.includes(label));
    if (nextLabels.length === account.labels.length) {
      return { success: false as const, error: "This account does not have a delegated CarePulse staff role." };
    }
    await users.updateLabels({ userId: account.$id, labels: nextLabels });
    const auditRecorded = await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "iam.staff_role_revoked",
      resourceType: "user",
      resourceId: account.$id,
      summary: "Administrator revoked a delegated CarePulse staff role.",
    }).catch(() => false);
    revalidatePath("/admin/iam");
    return { success: true as const, message: auditRecorded ? "Delegated staff role revoked." : "Delegated staff role revoked, but its audit event could not be confirmed; verify the audit trail." };
  } catch (error) {
    const appwriteError = error as { code?: number; type?: string };
    console.error("CarePulse role revocation failed:", { code: appwriteError?.code, type: appwriteError?.type });
    return { success: false as const, error: "The Appwrite role could not be revoked. No change is confirmed." };
  }
}
