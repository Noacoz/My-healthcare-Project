"use server";

import { ID, Query } from "node-appwrite";
import { InputFile } from "node-appwrite/file";

import { IdentificationTypes } from "@/constants";
import { findActiveDoctor } from "@/lib/doctor-directory";
import { requirePatient } from "@/lib/auth";

import {
  BUCKET_ID,
  DATABASE_ID,
  PATIENT_COLLECTION_ID,
  storage,
  tablesDB,
  users,
} from "../appwrite.config";
import { parseStringify } from "../utils";
import { PatientRegistrationValidation } from "../validation";

// CREATE APPWRITE USER
export const createUser = async (user: CreateUserParams) => {
  try {
    const newUser = await users.create(
      ID.unique(),
      user.email.trim().toLowerCase(),
      user.phone,
      undefined,
      user.name.trim()
    );

    return {
      success: true as const,
      user: {
        $id: newUser.$id,
        name: newUser.name,
        email: newUser.email,
        phone: newUser.phone,
      },
    };
  } catch (error: unknown) {
    const appwriteError = error as {
      code?: number;
      type?: string;
    };

    if (appwriteError?.code === 409) {
      return {
        success: false as const,
        error:
          "An account using this email address or phone number already exists.",
      };
    }

    console.error("Appwrite user creation failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "We could not create your account. Please try again later.",
    };
  }
};

// REGISTER PATIENT
export const registerPatient = async ({
  identificationDocument,
  ...patient
}: RegisterUserParams) => {
  let uploadedFile: { $id: string } | undefined;

  try {
    // Identity comes from the authenticated Appwrite session,
    // never from values supplied by the browser.
    const account = await requirePatient();

    const parsed = PatientRegistrationValidation.safeParse(patient);

    if (!parsed.success) {
      return {
        success: false as const,
        error: "Some registration details are invalid. Please review the form.",
      };
    }

    const values = parsed.data;

    const selectedDoctor = await findActiveDoctor(values.primaryPhysician);

    if (!selectedDoctor.isValid) {
      return {
        success: false as const,
        error: "Please select an active primary care physician.",
      };
    }

    if (
      values.identificationType &&
      !IdentificationTypes.includes(values.identificationType)
    ) {
      return {
        success: false as const,
        error: "Please select a valid identification type.",
      };
    }

    if (
      values.treatmentConsent !== true ||
      values.disclosureConsent !== true ||
      values.privacyConsent !== true
    ) {
      return {
        success: false as const,
        error: "All required consent fields must be accepted.",
      };
    }

    // Check for an existing patient record before uploading anything.
    const existing = await tablesDB.createQuery({
      databaseId: DATABASE_ID!,
      tableId: PATIENT_COLLECTION_ID!,
      queries: [Query.equal("userId", [account.$id])],
    });

    if (existing.rows.length > 0) {
      return {
        success: false as const,
        error: "A patient profile already exists for this account.",
      };
    }

    let identificationDocumentId: string | undefined;

    // Validate and upload the optional identification document.
    if (identificationDocument) {
      const blob = identificationDocument.get("blobFile");
      const originalName = identificationDocument.get("fileName");

      if (
        !(blob instanceof Blob) ||
        typeof originalName !== "string" ||
        !originalName.trim()
      ) {
        return {
          success: false as const,
          error: "The identification document could not be read.",
        };
      }

      const maxFileSize = 10 * 1024 * 1024;

      if (blob.size === 0 || blob.size > maxFileSize) {
        return {
          success: false as const,
          error: "The identification document must be no larger than 10 MB.",
        };
      }

      const extension = originalName
        .toLowerCase()
        .split(".")
        .pop();

      const allowedTypes: Record<string, string> = {
        pdf: "application/pdf",
        jpg: "image/jpeg",
        jpeg: "image/jpeg",
        png: "image/png",
      };

      const expectedMime = extension ? allowedTypes[extension] : undefined;

      if (!expectedMime || blob.type !== expectedMime) {
        return {
          success: false as const,
          error: "Only PDF, JPG, JPEG and PNG documents are accepted.",
        };
      }

      const bytes = new Uint8Array(await blob.arrayBuffer());

      const isPdf =
        extension === "pdf" &&
        [0x25, 0x50, 0x44, 0x46, 0x2d].every((value, index) => bytes[index] === value);

      const isPng =
        extension === "png" &&
        bytes.length >= 8 &&
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47 &&
        bytes[4] === 0x0d &&
        bytes[5] === 0x0a &&
        bytes[6] === 0x1a &&
        bytes[7] === 0x0a;

      const isJpeg =
        (extension === "jpg" || extension === "jpeg") &&
        bytes.length >= 3 &&
        bytes[0] === 0xff &&
        bytes[1] === 0xd8 &&
        bytes[2] === 0xff;

      if (!isPdf && !isPng && !isJpeg) {
        return {
          success: false as const,
          error: "The document contents do not match the selected file type.",
        };
      }

      const safeName = originalName
        .split(/[\\/]/)
        .pop()!
        .replace(/[^a-zA-Z0-9._-]/g, "_")
        .slice(-120);

      const inputFile = InputFile.fromBuffer(bytes, safeName);

      uploadedFile = await storage.createFile({
        bucketId: BUCKET_ID!,
        fileId: ID.unique(),
        file: inputFile,
      });

      identificationDocumentId = uploadedFile.$id;
    }

    const rowData = {
      userId: account.$id,
      name: account.name,
      email: account.email,
      phone: account.phone,
      birthDate: values.birthDate.toISOString(),
      gender: values.gender,
      address: values.address,
      occupation: values.occupation,
      emergencyContactName: values.emergencyContactName,
      emergencyContactNumber: values.emergencyContactNumber,
      primaryPhysician: values.primaryPhysician,
      ...(selectedDoctor.doctorId
        ? { primaryDoctorId: selectedDoctor.doctorId }
        : {}),
      insuranceProvider: values.insuranceProvider,
      insurancePolicyNumber: values.insurancePolicyNumber,
      allergies: values.allergies,
      currentMedication: values.currentMedication,
      familyMedicalHistory: values.familyMedicalHistory,
      pastMedicalHistory: values.pastMedicalHistory,
      identificationType: values.identificationType,
      identificationNumber: values.identificationNumber,
      privacyConsent: values.privacyConsent,
      treatmentConsent: values.treatmentConsent,
      disclosureConsent: values.disclosureConsent,
      ...(identificationDocumentId
        ? { identificationDocumentId }
        : {}),
    };

    const newPatient = await tablesDB.upsertRow({
      databaseId: DATABASE_ID!,
      tableId: PATIENT_COLLECTION_ID!,
      rowId: ID.unique(),
      data: rowData,
    });

    return {
      success: true as const,
      patient: parseStringify(newPatient),
    };
  } catch (error: unknown) {
    const appwriteError = error as {
      code?: number;
      type?: string;
    };

    // Roll back the uploaded file if row creation failed.
    if (uploadedFile?.$id) {
      try {
        await storage.deleteFile({
          bucketId: BUCKET_ID!,
          fileId: uploadedFile.$id,
        });
      } catch (cleanupError) {
        const cleanup = cleanupError as {
          code?: number;
          type?: string;
        };

        console.error("Patient document cleanup failed:", {
          code: cleanup?.code,
          type: cleanup?.type,
        });
      }
    }

    if (appwriteError?.code === 409) {
      return {
        success: false as const,
        error: "A patient profile already exists for this account.",
      };
    }

    if (
      error instanceof Error &&
      (error.message === "UNAUTHORIZED" || error.message === "FORBIDDEN")
    ) {
      return {
        success: false as const,
        error: "Your patient session is invalid. Please sign in again.",
      };
    }

    console.error("Patient registration failed:", {
      code: appwriteError?.code,
      type: appwriteError?.type,
    });

    return {
      success: false as const,
      error: "We could not complete your registration. Please try again.",
    };
  }
};

// GET THE AUTHENTICATED PATIENT'S OWN PROFILE
export const getPatient = async () => {
  const account = await requirePatient();

  const result = await tablesDB.createQuery({
    databaseId: DATABASE_ID!,
    tableId: PATIENT_COLLECTION_ID!,
    queries: [Query.equal("userId", [account.$id])],
  });

  const patient = result.rows[0];

  return patient ? parseStringify(patient) : null;
};


