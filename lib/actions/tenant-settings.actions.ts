"use server";

import { revalidatePath } from "next/cache";

import { requireAdminPermission } from "@/lib/auth";
import { saveTenantSettingsVersion } from "@/lib/server/tenant-settings";

export async function saveTenantSettings(input: unknown, operation: "publish" | "rollback" = "publish") {
  try {
    const administrator = await requireAdminPermission("settings:manage");
    const saved = await saveTenantSettingsVersion(input, administrator.$id, operation);
    revalidatePath("/admin");
    revalidatePath("/admin/settings");
    return {
      success: true as const,
      version: saved.version,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };
    const message = error instanceof Error ? error.message : "";

    if (message === "UNAUTHORIZED" || message === "FORBIDDEN") {
      return { success: false as const, error: "Administrator settings permission is required." };
    }
    if (message === "TENANT_CONFIG_DISABLED") {
      return { success: false as const, error: "Tenant configuration is currently disabled." };
    }
    if (message === "TENANT_SETTINGS_VERSION_CONFLICT") {
      return { success: false as const, error: "Settings changed in another session. Reload and try again." };
    }
    if (message === "TENANT_SETTINGS_STORAGE_NOT_CONFIGURED" || appwriteError?.code === 404) {
      return { success: false as const, error: "Tenant settings storage is not provisioned." };
    }

    console.error("Tenant settings save failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });
    return { success: false as const, error: "Tenant settings could not be saved." };
  }
}
