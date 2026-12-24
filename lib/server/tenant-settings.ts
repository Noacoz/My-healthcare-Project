import "server-only";

import { ID, Query } from "node-appwrite";

import {
  DATABASE_ID,
  PROJECT_ID,
  AUDIT_LOG_COLLECTION_ID,
  tablesDB,
} from "@/lib/appwrite.config";
import { createCarePulseAuditEvent } from "@/lib/server/operations";
import {
  isTenantConfigEnabled,
  parseTenantConfig,
  resolveTenantConfig,
  type TenantConfig,
} from "@/lib/tenant-config-schema.mjs";
import {
  nextTenantSettingsVersion,
  parseTenantSettingsRow,
  selectActiveTenantSettingsRow,
} from "@/lib/tenant-settings-core.mjs";
import { APPWRITE_TRANSACTION_TTL_SECONDS } from "@/lib/transactional-row";

export const TENANT_SETTINGS_TABLE_ID = "tenant_settings";
const TENANT_SETTINGS_CACHE_TTL_MS = 30_000;
const tenantSettingsCache = new Map<string, { expiresAt: number; value: TenantConfig }>();

function getTenantId() {
  return process.env.TENANT_ID?.trim() || PROJECT_ID || "";
}

function getCacheKey(tenantId: string) {
  return tenantId;
}

function cloneConfig(config: TenantConfig): TenantConfig {
  return structuredClone(config);
}

function getDefaultConfig() {
  return resolveTenantConfig({});
}

function getAppwriteErrorMetadata(error: unknown) {
  const appwriteError = error as { code?: number; type?: string };
  return { code: appwriteError?.code, type: appwriteError?.type };
}

/**
 * Reads only the active tenant's non-clinical configuration.
 * The feature flag is deliberately false unless TENANT_CONFIG_ENABLED=true.
 */
export async function getTenantConfig(): Promise<TenantConfig> {
  if (!isTenantConfigEnabled()) return getDefaultConfig();

  const tenantId = getTenantId();
  if (!DATABASE_ID || !tenantId) return getDefaultConfig();

  const cacheKey = getCacheKey(tenantId);
  const cached = tenantSettingsCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return cloneConfig(cached.value);

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: TENANT_SETTINGS_TABLE_ID,
      queries: [
        Query.equal("tenantId", [tenantId]),
        Query.equal("isActive", [true]),
        Query.orderDesc("version"),
        Query.limit(2),
        Query.select(["$id", "version", "config", "isActive"]),
      ],
    });

    const activeRow = selectActiveTenantSettingsRow(result.rows);
    const config = parseTenantSettingsRow(activeRow);
    tenantSettingsCache.set(cacheKey, {
      expiresAt: Date.now() + TENANT_SETTINGS_CACHE_TTL_MS,
      value: cloneConfig(config),
    });
    return cloneConfig(config);
  } catch (error: unknown) {
    console.error("Tenant settings read failed; using platform defaults:", getAppwriteErrorMetadata(error));
    return getDefaultConfig();
  }
}

/**
 * Saves a new immutable version and its audit event in one Appwrite transaction.
 * This function is server-only and is called only after settings:manage authorization.
 */
export async function saveTenantSettingsVersion(
  input: unknown,
  actorUserId: string,
  operation: "publish" | "rollback" = "publish",
) {
  if (!isTenantConfigEnabled()) throw new Error("TENANT_CONFIG_DISABLED");
  if (!DATABASE_ID || !getTenantId() || !actorUserId) {
    throw new Error("TENANT_SETTINGS_STORAGE_NOT_CONFIGURED");
  }

  const config = parseTenantConfig(input);
  const tenantId = getTenantId();
  const table = { databaseId: DATABASE_ID, tableId: TENANT_SETTINGS_TABLE_ID };

  const [activeResult, latestResult] = await Promise.all([
    tablesDB.listRows({
      ...table,
      queries: [
        Query.equal("tenantId", [tenantId]),
        Query.equal("isActive", [true]),
        Query.limit(2),
        Query.select(["$id", "version", "isActive"]),
      ],
    }),
    tablesDB.listRows({
      ...table,
      queries: [
        Query.equal("tenantId", [tenantId]),
        Query.orderDesc("version"),
        Query.limit(1),
        Query.select(["$id", "version", "isActive"]),
      ],
    }),
  ]);

  const activeRow = selectActiveTenantSettingsRow(activeResult.rows);
  const version = nextTenantSettingsVersion(latestResult.rows[0] ?? null);
  const transaction = await tablesDB.createTransaction({
    ttl: APPWRITE_TRANSACTION_TTL_SECONDS,
  });
  let transactionOpen = true;

  try {
    if (activeRow) {
      await tablesDB.updateRow({
        ...table,
        rowId: String(activeRow.$id),
        data: { isActive: false, updatedByUserId: actorUserId },
        transactionId: transaction.$id,
      });
    }

    const savedRow = await tablesDB.createRow({
      ...table,
      rowId: ID.unique(),
      data: {
        tenantId,
        version,
        config: JSON.stringify(config),
        isActive: true,
        createdByUserId: actorUserId,
        updatedByUserId: actorUserId,
        publishedAt: new Date().toISOString(),
      },
      transactionId: transaction.$id,
    });

    const auditWritten = await createCarePulseAuditEvent({
      actorUserId,
      actorRole: "admin",
      action: operation === "rollback" ? "tenant.settings_rolled_back" : "tenant.settings_published",
      resourceType: "tenant_settings",
      resourceId: String(savedRow.$id),
      summary: operation === "rollback"
        ? "Administrator restored a previous tenant settings snapshot as a new version."
        : "Administrator published a tenant settings version.",
      transactionId: transaction.$id,
    });
    if (!auditWritten) throw new Error("TENANT_SETTINGS_AUDIT_WRITE_FAILED");

    await tablesDB.updateTransaction({
      transactionId: transaction.$id,
      commit: true,
    });
    transactionOpen = false;
    tenantSettingsCache.delete(getCacheKey(tenantId));
    return { rowId: String(savedRow.$id), version };
  } catch (error: unknown) {
    if (transactionOpen) {
      await tablesDB.updateTransaction({
        transactionId: transaction.$id,
        rollback: true,
      }).catch(() => undefined);
    }

    if ((error as { code?: number })?.code === 409) {
      throw new Error("TENANT_SETTINGS_VERSION_CONFLICT");
    }
    throw error;
  }
}


export type TenantSettingsAuditEvent = {
  id: string;
  actorRole: string;
  action: string;
  summary: string;
  createdAt: string;
};

export async function getTenantSettingsAuditEvents(): Promise<TenantSettingsAuditEvent[]> {
  if (!isTenantConfigEnabled() || !DATABASE_ID || !AUDIT_LOG_COLLECTION_ID) return [];

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: AUDIT_LOG_COLLECTION_ID,
      queries: [
        Query.equal("resourceType", ["tenant_settings"]),
        Query.orderDesc("$createdAt"),
        Query.limit(20),
        Query.select(["$id", "$createdAt", "actorRole", "action", "summary"]),
      ],
    });

    return result.rows.map((row) => ({
      id: String(row.$id),
      actorRole: String(row.actorRole || "unknown"),
      action: String(row.action || "tenant.settings_changed"),
      summary: String(row.summary || "Tenant settings changed."),
      createdAt: String(row.$createdAt || ""),
    }));
  } catch (error: unknown) {
    console.error("Tenant settings audit read failed; history is unavailable:", getAppwriteErrorMetadata(error));
    return [];
  }
}


export async function getPreviousTenantSettingsConfig(): Promise<TenantConfig | null> {
  if (!isTenantConfigEnabled() || !DATABASE_ID || !getTenantId()) return null;

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: TENANT_SETTINGS_TABLE_ID,
      queries: [
        Query.equal("tenantId", [getTenantId()]),
        Query.orderDesc("version"),
        Query.limit(2),
        Query.select(["$id", "version", "config", "isActive"]),
      ],
    });
    if (result.rows.length < 2) return null;
    return parseTenantSettingsRow(result.rows[1]);
  } catch (error: unknown) {
    console.error("Previous tenant settings snapshot unavailable:", getAppwriteErrorMetadata(error));
    return null;
  }
}


export async function rollbackToPreviousTenantSettingsVersion(actorUserId: string) {
  if (!actorUserId) throw new Error("UNAUTHORIZED");
  if (!isTenantConfigEnabled()) throw new Error("TENANT_CONFIG_DISABLED");
  if (!DATABASE_ID || !getTenantId()) throw new Error("TENANT_SETTINGS_STORAGE_NOT_CONFIGURED");
  const previousConfig = await getPreviousTenantSettingsConfig();
  if (!previousConfig) throw new Error("TENANT_SETTINGS_NO_PREVIOUS_VERSION");
  return saveTenantSettingsVersion(previousConfig, actorUserId, "rollback");
}
