import "server-only";

import {
  buildAppointmentScheduleLocks,
  isAppointmentScheduleLockTableReady,
  type ScheduleLockDescriptor,
  APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS,
} from "@/lib/appointment-schedule-lock-logic";
import { reserveAppointmentScheduleLocks } from "@/lib/appointment-schedule-lock-transaction";
import { APPOINTMENT_SCHEDULE_LOCK_SECRET, DATABASE_ID, tablesDB } from "@/lib/appwrite.config";

const SCHEDULE_LOCK_TABLE = "appointment_schedule_locks";

/**
 * Read-only readiness check used to avoid showing bookable slots when the
 * transactional lock table or its dedicated secret is unavailable.
 */
export async function isAppointmentScheduleLockServiceReady(): Promise<boolean> {
  if (!DATABASE_ID || !APPOINTMENT_SCHEDULE_LOCK_SECRET || APPOINTMENT_SCHEDULE_LOCK_SECRET.length < 32) {
    return false;
  }

  try {
    const table = await tablesDB.getTable({
      databaseId: DATABASE_ID,
      tableId: SCHEDULE_LOCK_TABLE,
    });
    return isAppointmentScheduleLockTableReady(table);
  } catch {
    return false;
  }
}

type ScheduleLockInput = {
  doctorId?: string | null;
  patientUserId?: string | null;
  schedule: string | Date;
  durationMinutes: number;
  timeZone: string;
  doctorBufferMinutes: number;
  additionalLocks?: ScheduleLockDescriptor[];
  previous?: {
    doctorId?: string | null;
    patientUserId?: string | null;
    schedule: string | Date;
    durationMinutes: number;
  } | null;
};

export async function withAppointmentScheduleLocks<T>(
  input: ScheduleLockInput,
  operation: (transactionId: string) => Promise<T>,
): Promise<T> {
  if (!DATABASE_ID || !APPOINTMENT_SCHEDULE_LOCK_SECRET || APPOINTMENT_SCHEDULE_LOCK_SECRET.length < 32) {
    throw new Error("APPOINTMENT_SCHEDULE_LOCKS_NOT_CONFIGURED");
  }

  const dayLocks = buildAppointmentScheduleLocks(input, APPOINTMENT_SCHEDULE_LOCK_SECRET);
  const combinedLocks = new Map<string, ScheduleLockDescriptor>();
  for (const lock of [...dayLocks, ...(input.additionalLocks || [])]) {
    combinedLocks.set(lock.rowId, lock);
  }
  const locks = Array.from(combinedLocks.values()).sort((left, right) => left.rowId.localeCompare(right.rowId));
  const transaction = await tablesDB.createTransaction({ ttl: APPOINTMENT_SCHEDULE_TRANSACTION_TTL_SECONDS });
  let transactionOpen = true;

  try {
    await reserveAppointmentScheduleLocks(
      tablesDB,
      DATABASE_ID,
      SCHEDULE_LOCK_TABLE,
      locks,
      transaction.$id,
    );

    const result = await operation(transaction.$id);
    await tablesDB.updateTransaction({
      transactionId: transaction.$id,
      commit: true,
    });
    transactionOpen = false;
    return result;
  } catch (error: unknown) {
    if (transactionOpen) {
      await tablesDB.updateTransaction({
        transactionId: transaction.$id,
        rollback: true,
      }).catch(() => undefined);
    }

    if ((error as { code?: number })?.code === 409) {
      throw new Error("APPOINTMENT_SCHEDULE_CONFLICT");
    }
    throw error;
  }
}
