import "server-only";

import { Query } from "node-appwrite";

import {
  DATABASE_ID,
  DOCTOR_COLLECTION_ID,
  tablesDB,
  users,
} from "@/lib/appwrite.config";
import { isCrossRoleAccount } from "@/lib/auth";

export type DoctorOption = {
  name: string;
  image: string;
  specialty?: string;
  department?: string;
};

type DoctorDirectoryResult = {
  ready: boolean;
  registryAvailable: boolean;
  usingLegacyDirectory: boolean;
  doctors: DoctorOption[];
  reason?: string;
};

export async function getActiveDoctorDirectory(): Promise<DoctorDirectoryResult> {
  if (!DATABASE_ID || !DOCTOR_COLLECTION_ID) {
    return {
      ready: false,
      registryAvailable: false,
      usingLegacyDirectory: false,
      doctors: [],
      reason:
        "The verified doctor registry is not configured. Online bookings are paused until the clinic provisions and verifies doctor profiles.",
    };
  }

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      queries: [
        Query.equal("isActive", [true]),
        Query.limit(100),
        Query.select(["$id", "name", "specialty", "department", "isActive"]),
      ],
    });

    const doctors = result.rows
      .filter((row) => row.isActive === true && typeof row.name === "string")
      .map((row) => {
        const legacy = Doctors.find((doctor) => doctor.name === row.name);

        return {
          name: String(row.name),
          image: legacy?.image || "/assets/images/dr-green.png",
          specialty: typeof row.specialty === "string" ? row.specialty : "",
          department: typeof row.department === "string" ? row.department : "",
        };
      })
      .sort((left, right) => left.name.localeCompare(right.name));

    return {
      ready: true,
      registryAvailable: true,
      usingLegacyDirectory: false,
      doctors,
    };
  } catch (error: unknown) {
    const appwriteError = error as { code?: number };

    if (appwriteError?.code === 404) {
      return {
        ready: false,
        registryAvailable: false,
        usingLegacyDirectory: false,
        doctors: [],
        reason:
          "The verified doctor registry is not provisioned. Online bookings are paused until the clinic provisions and verifies doctor profiles.",
      };
    }

    console.error("Active doctor directory lookup failed:", {
      code: appwriteError?.code,
      type: (error as { type?: string })?.type,
    });

    return {
      ready: false,
      registryAvailable: true,
      usingLegacyDirectory: false,
      doctors: [],
      reason:
        "The doctor registry or its active-doctor index is not ready. Ask the administrator to complete the reviewed Appwrite schema setup.",
    };
  }
}

export async function findActiveDoctor(name: string) {
  if (!DATABASE_ID || !DOCTOR_COLLECTION_ID) {
    return {
      registryAvailable: false as const,
      doctorId: undefined,
      doctorUserId: undefined,
      isValid: false,
    };
  }

  try {
    const result = await tablesDB.listRows({
      databaseId: DATABASE_ID,
      tableId: DOCTOR_COLLECTION_ID,
      queries: [
        Query.equal("name", [name]),
        Query.equal("isActive", [true]),
        Query.limit(2),
        Query.select(["$id", "userId", "name", "isActive"]),
      ],
    });

    if (result.rows.length > 1) {
      throw new Error("AMBIGUOUS_ACTIVE_DOCTOR");
    }

    const row = result.rows[0];

    if (!row?.$id || typeof row.userId !== "string" || !row.userId) {
      return {
        registryAvailable: true as const,
        doctorId: row?.$id ? String(row.$id) : undefined,
        doctorUserId: undefined,
        isValid: false,
      };
    }

    let account;

    try {
      account = await users.get({ userId: String(row.userId) });
    } catch (error: unknown) {
      if ((error as { code?: number })?.code === 404) {
        return {
          registryAvailable: true as const,
          doctorId: String(row.$id),
          doctorUserId: undefined,
          isValid: false,
        };
      }

      throw error;
    }

    const accountHasDoctorRole =
      (isCrossRoleAccount(account) ||
        (account.labels.includes("doctor") && !account.labels.includes("admin"))) &&
      account.emailVerification === true;

    return {
      registryAvailable: true as const,
      doctorId: String(row.$id),
      doctorUserId: String(row.userId),
      isValid: accountHasDoctorRole,
    };
  } catch (error: unknown) {
    if ((error as { code?: number })?.code === 404) {
      return {
        registryAvailable: false as const,
        doctorId: undefined,
        doctorUserId: undefined,
        isValid: false,
      };
    }

    throw error;
  }
}
