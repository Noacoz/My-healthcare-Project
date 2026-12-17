"use server";

import { revalidatePath } from "next/cache";
import { ID, Query } from "node-appwrite";
import { z } from "zod";

import {
  DATABASE_ID,
  DEPARTMENT_COLLECTION_ID,
  SERVICE_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { requireAdminPermission, requirePatient } from "@/lib/auth";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import { parseStringify } from "@/lib/utils";

const departmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z.string().trim().min(2).max(100).regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
  description: z.string().trim().max(1000).optional(),
}).strict();

const serviceSchema = z.object({
  departmentId: z.string().trim().min(1).max(36),
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional(),
  durationMinutes: z.number().int().min(5).max(480),
}).strict();

function requireCatalogConfig() {
  if (!DATABASE_ID || !DEPARTMENT_COLLECTION_ID || !SERVICE_COLLECTION_ID) {
    throw new Error("SERVICE_CATALOG_SCHEMA_NOT_READY");
  }
}

export async function getActiveServiceCatalog() {
  await requirePatient();

  try {
    requireCatalogConfig();

    const [departments, services] = await Promise.all([
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: DEPARTMENT_COLLECTION_ID!,
        queries: [
          Query.equal("isActive", [true]),
          Query.limit(100),
        ],
      }),
      tablesDB.listRows({
        databaseId: DATABASE_ID!,
        tableId: SERVICE_COLLECTION_ID!,
        queries: [
          Query.equal("isActive", [true]),
          Query.limit(100),
        ],
      }),
    ]);

    const activeDepartmentIds = new Set(
      departments.rows.map((department) => String(department.$id))
    );

    const options = services.rows
      .filter((service) => activeDepartmentIds.has(String(service.departmentId)))
      .map((service) => ({
        id: String(service.$id),
        departmentId: String(service.departmentId),
        name: String(service.name),
        description: String(service.description || ""),
        durationMinutes: Number(service.durationMinutes),
        departmentName: String(
          departments.rows.find(
            (department) => department.$id === service.departmentId
          )?.name || ""
        ),
      }))
      .sort((left, right) => left.name.localeCompare(right.name));

    return {
      ready: true as const,
      services: parseStringify(options),
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    if (
      error instanceof Error &&
      error.message === "SERVICE_CATALOG_SCHEMA_NOT_READY"
    ) {
      return {
        ready: false as const,
        services: [],
        reason: "The service catalogue will be available after the operations schema is provisioned.",
      };
    }

    if (appwriteError?.code === 400 || appwriteError?.code === 404) {
      return {
        ready: false as const,
        services: [],
        reason: "The service catalogue is waiting for the Appwrite operations migration.",
      };
    }

    console.error("Patient service catalogue lookup failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      ready: false as const,
      services: [],
      reason: "Services could not be retrieved right now.",
    };
  }
}

export async function getAdminServiceCatalog() {
  await requireAdminPermission("departments:read");
  requireCatalogConfig();

  const [departments, services] = await Promise.all([
    tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: DEPARTMENT_COLLECTION_ID!,
      queries: [Query.limit(100)],
    }),
    tablesDB.listRows({
      databaseId: DATABASE_ID!,
      tableId: SERVICE_COLLECTION_ID!,
      queries: [Query.limit(100)],
    }),
  ]);

  return parseStringify({
    departments: departments.rows,
    services: services.rows,
    totalDepartments: departments.total,
    totalServices: services.total,
  });
}

export async function createDepartment(input: unknown) {
  const administrator = await requireAdminPermission("departments:manage");
  requireCatalogConfig();

  const parsed = departmentSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false as const,
      error: "Enter a valid department name and URL-friendly slug.",
    };
  }

  const values = parsed.data;

  try {
    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: DEPARTMENT_COLLECTION_ID!,
      rowId: ID.unique(),
      data: {
        name: values.name,
        slug: values.slug.toLowerCase(),
        description: values.description || "",
        isActive: true,
      },
    });

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "department.created",
      resourceType: "department",
      resourceId: String(row.$id),
      summary: "Administrator created a department.",
    });

    revalidatePath("/admin/services");
    return { success: true as const };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    return {
      success: false as const,
      error: appwriteError?.code === 409
        ? "That department slug is already in use."
        : "The department could not be created.",
    };
  }
}

export async function createService(input: unknown) {
  const administrator = await requireAdminPermission("departments:manage");
  requireCatalogConfig();

  const parsed = serviceSchema.safeParse(input);

  if (!parsed.success) {
    return {
      success: false as const,
      error: "Check the service name, department and duration.",
    };
  }

  const values = parsed.data;

  try {
    const department = await tablesDB.getRow({
      databaseId: DATABASE_ID!,
      tableId: DEPARTMENT_COLLECTION_ID!,
      rowId: values.departmentId,
    });

    if (department.isActive !== true) {
      return {
        success: false as const,
        error: "Choose an active department.",
      };
    }

    const row = await tablesDB.createRow({
      databaseId: DATABASE_ID!,
      tableId: SERVICE_COLLECTION_ID!,
      rowId: ID.unique(),
      data: {
        departmentId: values.departmentId,
        name: values.name,
        description: values.description || "",
        durationMinutes: values.durationMinutes,
        isActive: true,
      },
    });

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: "service.created",
      resourceType: "service",
      resourceId: String(row.$id),
      summary: "Administrator created a clinic service.",
    });

    revalidatePath("/admin/services");
    revalidatePath("/patients");
    return { success: true as const };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number; type?: string };

    console.error("Clinic service creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: appwriteError?.code === 404
        ? "The selected department could not be found."
        : "The service could not be created.",
    };
  }
}

export async function setDepartmentActive(
  departmentId: string,
  isActive: boolean
) {
  const administrator = await requireAdminPermission("departments:manage");
  requireCatalogConfig();

  if (!departmentId || departmentId.length > 36 || typeof isActive !== "boolean") {
    return { success: false as const, error: "Invalid department status." };
  }

  try {
    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: DEPARTMENT_COLLECTION_ID!,
      rowId: departmentId,
      data: { isActive },
    });

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: isActive ? "department.activated" : "department.deactivated",
      resourceType: "department",
      resourceId: departmentId,
      summary: isActive
        ? "Administrator activated a department."
        : "Administrator deactivated a department.",
    });

    revalidatePath("/admin/services");
    revalidatePath("/patients");
    return { success: true as const };
  } catch {
    return { success: false as const, error: "Department status could not be changed." };
  }
}

export async function setServiceActive(
  serviceId: string,
  isActive: boolean
) {
  const administrator = await requireAdminPermission("departments:manage");
  requireCatalogConfig();

  if (!serviceId || serviceId.length > 36 || typeof isActive !== "boolean") {
    return { success: false as const, error: "Invalid service status." };
  }

  try {
    await tablesDB.updateRow({
      databaseId: DATABASE_ID!,
      tableId: SERVICE_COLLECTION_ID!,
      rowId: serviceId,
      data: { isActive },
    });

    await createCarePulseAuditEvent({
      actorUserId: administrator.$id,
      actorRole: "admin",
      action: isActive ? "service.activated" : "service.deactivated",
      resourceType: "service",
      resourceId: serviceId,
      summary: isActive
        ? "Administrator activated a clinic service."
        : "Administrator deactivated a clinic service.",
    });

    revalidatePath("/admin/services");
    revalidatePath("/patients");
    return { success: true as const };
  } catch {
    return { success: false as const, error: "Service status could not be changed." };
  }
}
