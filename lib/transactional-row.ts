import type { TablesDB } from "node-appwrite";

type TransactionalTablesDB = Pick<
  TablesDB,
  "createTransaction" | "getRow" | "updateRow" | "updateTransaction"
>;

type UpdateRowIfSnapshotCurrentInput = {
  databaseId: string;
  tableId: string;
  rowId: string;
  expectedUpdatedAt: string;
  data: Record<string, unknown>;
  transactionTtlSeconds?: number;
};

/** Appwrite TablesDB transaction TTL must be between 60 and 3,600 seconds. */
export const ROW_SNAPSHOT_TRANSACTION_TTL_SECONDS = 120;

export const ROW_SNAPSHOT_CONFLICT = "APPOINTMENT_STATE_CONFLICT";

/**
 * Apply a row update only if the row still has the exact snapshot observed by
 * the caller. The read, comparison and write are staged in one Appwrite
 * transaction; a competing commit is rejected by Appwrite with HTTP 409.
 *
 * Callers must perform external/slow validation before opening this short
 * transaction and must perform notifications/audit side effects only after
 * this function has committed successfully.
 */
export async function updateRowIfSnapshotCurrentInTransaction(
  db: TransactionalTablesDB,
  input: UpdateRowIfSnapshotCurrentInput,
  transactionId: string,
): Promise<Record<string, unknown>> {
  if (!input.databaseId || !input.tableId || !input.rowId ||
      !input.expectedUpdatedAt || !Number.isFinite(Date.parse(input.expectedUpdatedAt)) ||
      !transactionId) {
    throw new Error("INVALID_ROW_SNAPSHOT");
  }

  try {
    const current = await db.getRow({
      databaseId: input.databaseId,
      tableId: input.tableId,
      rowId: input.rowId,
      transactionId,
    }) as unknown as Record<string, unknown>;

    if (current.$updatedAt !== input.expectedUpdatedAt) {
      throw new Error(ROW_SNAPSHOT_CONFLICT);
    }

    await db.updateRow({
      databaseId: input.databaseId,
      tableId: input.tableId,
      rowId: input.rowId,
      data: input.data,
      transactionId,
    });

    return await db.getRow({
      databaseId: input.databaseId,
      tableId: input.tableId,
      rowId: input.rowId,
      transactionId,
    }) as unknown as Record<string, unknown>;
  } catch (error: unknown) {
    if ((error as { code?: number })?.code === 409) {
      throw new Error(ROW_SNAPSHOT_CONFLICT);
    }
    throw error;
  }
}

export async function updateRowIfSnapshotCurrent(
  db: TransactionalTablesDB,
  input: UpdateRowIfSnapshotCurrentInput,
): Promise<Record<string, unknown>> {
  if (!input.databaseId || !input.tableId || !input.rowId ||
      !input.expectedUpdatedAt || !Number.isFinite(Date.parse(input.expectedUpdatedAt))) {
    throw new Error("INVALID_ROW_SNAPSHOT");
  }

  const transactionTtlSeconds = input.transactionTtlSeconds ?? ROW_SNAPSHOT_TRANSACTION_TTL_SECONDS;
  if (!Number.isInteger(transactionTtlSeconds) || transactionTtlSeconds < 60 || transactionTtlSeconds > 3600) {
    throw new RangeError("INVALID_TRANSACTION_TTL");
  }

  const transaction = await db.createTransaction({
    ttl: transactionTtlSeconds,
  });
  let transactionOpen = true;

  try {
    const updated = await updateRowIfSnapshotCurrentInTransaction(
      db,
      input,
      transaction.$id,
    );

    await db.updateTransaction({
      transactionId: transaction.$id,
      commit: true,
    });
    transactionOpen = false;
    return updated;
  } catch (error: unknown) {
    if (transactionOpen) {
      await db.updateTransaction({
        transactionId: transaction.$id,
        rollback: true,
      }).catch(() => undefined);
    }

    if ((error as { code?: number })?.code === 409) {
      throw new Error(ROW_SNAPSHOT_CONFLICT);
    }

    throw error;
  }
}
