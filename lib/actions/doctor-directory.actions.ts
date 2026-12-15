"use server";

import { requirePatient } from "@/lib/auth";
import { getActiveDoctorDirectory } from "@/lib/doctor-directory";

export async function getAvailableDoctors() {
  await requirePatient();
  return getActiveDoctorDirectory();
}
