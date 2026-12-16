"use client";

import { createAppointmentColumns } from "@/components/table/columns";
import { DataTable } from "@/components/table/DataTable";
import type { Appointment } from "@/types/appwrite.types";

type DoctorOption = {
  name: string;
  image: string;
  specialty?: string;
  department?: string;
};

type ServiceOption = {
  id: string;
  name: string;
  description?: string;
  durationMinutes: number;
  departmentName?: string;
};

export function AdminAppointmentsTable({
  appointments,
  doctors,
  services,
  timezone,
}: {
  appointments: Appointment[];
  doctors: DoctorOption[];
  services: ServiceOption[];
  timezone: string;
}) {
  const columns = createAppointmentColumns(doctors, services, timezone);

  return <DataTable columns={columns} data={appointments} />;
}
