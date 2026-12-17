import type { TablesDB } from "node-appwrite";

import type { ScheduleLockDescriptor } from "@/lib/appointment-schedule-lock-logic";

type ScheduleLockTablesDB = Pick<TablesDB, "getRow" | "createRow" | "updateRow">;

export async function reserveAppointmentScheduleLocks(
  db: ScheduleLockTablesDB,
  databaseId: string,
  tableId: string,
  locks: ScheduleLockDescriptor[],
  transactionId: string,
): Promise<void> {
  if (!databaseId || !tableId || !transactionId || locks.length === 0) {
    throw new Error("APPOINTMENT_SCHEDULE_LOCKS_NOT_CONFIGURED");
  }

  const ordered = [...locks].sort((left, right) => left.rowId.localeCompare(right.rowId));
  for (const lock of ordered) {
    let existing: Record<string, unknown> | null = null;
    try {
      existing = await db.getRow({
        databaseId,
        tableId,
        rowId: lock.rowId,
        transactionId,
      }) as unknown as Record<string, unknown>;
    } catch (error: unknown) {
      if ((error as { code?: number })?.code !== 404) throw error;
    }

    if (!existing) {
      await db.createRow({
        databaseId,
        tableId,
        rowId: lock.rowId,
        transactionId,
        data: {
          resourceType: lock.resourceType,
          resourceId: lock.resourceId,
          clinicDate: lock.clinicDate,
          revision: 1,
        },
      });
      continue;
    }

    if (existing.resourceType !== lock.resourceType ||
        existing.resourceId !== lock.resourceId ||
        existing.clinicDate !== lock.clinicDate) {
      throw new Error("APPOINTMENT_SCHEDULE_LOCK_IDENTITY_MISMATCH");
    }

    const revision = Number(existing.revision);
    if (!Number.isSafeInteger(revision) || revision < 1 || revision >= 2_147_483_647) {
      throw new Error("APPOINTMENT_SCHEDULE_LOCK_REVISION_INVALID");
    }

    await db.updateRow({
      databaseId,
      tableId,
      rowId: lock.rowId,
      transactionId,
      data: { revision: revision + 1 },
    });
  }
}
