"use client";

import { ColumnDef } from "@tanstack/react-table";
import Image from "next/image";

import { Doctors } from "@/constants";
import { formatInTimeZone } from "@/lib/timezone";
import { Appointment } from "@/types/appwrite.types";

import { AppointmentModal } from "../AppointmentModal";
import { AppointmentOutcomeControls } from "../AppointmentOutcomeControls";
import { StatusBadge } from "../StatusBadge";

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

export const createAppointmentColumns = (
  doctors: DoctorOption[] = Doctors,
  services: ServiceOption[] = [],
  timezone = "Africa/Nairobi"
): ColumnDef<Appointment>[] => [
  {
    header: "#",
    cell: ({ row }) => (
      <p className="text-14-medium">{row.index + 1}</p>
    ),
  },
  {
    accessorKey: "patient",
    header: "Patient",
    cell: ({ row }) => {
      const patient = row.original.patient;
      const patientName =
        patient && typeof patient === "object" ? patient.name : null;

      return (
        <p className="text-14-medium">
          {patientName || "Patient unavailable"}
        </p>
      );
    },
  },
  {
    accessorKey: "status",
    header: "Status",
    cell: ({ row }) => (
      <div className="min-w-[115px]">
        <StatusBadge status={row.original.status} />
      </div>
    ),
  },
  {
    accessorKey: "schedule",
    header: "Appointment",
    cell: ({ row }) => (
      <p className="text-14-regular min-w-[100px]">
        {formatInTimeZone(row.original.schedule, timezone)}
      </p>
    ),
  },
  {
    accessorKey: "primaryPhysician",
    header: "Doctor",
    cell: ({ row }) => {
      const doctor = doctors.find(
        (item) => item.name === row.original.primaryPhysician
      );

      if (!doctor) {
        return <p className="whitespace-nowrap">Doctor unavailable</p>;
      }

      return (
        <div className="flex items-center gap-3">
          <Image
            src={doctor.image}
            alt="doctor"
            width={100}
            height={100}
            className="size-8"
          />
          <p className="whitespace-nowrap">Dr. {doctor.name}</p>
        </div>
      );
    },
  },
  {
    id: "actions",
    header: () => <div className="pl-4">Actions</div>,
    cell: ({ row }) => {
      const appointment = row.original;

      if (!["pending", "scheduled"].includes(appointment.status)) {
        return <p className="text-sm">No actions</p>;
      }

      return (
        <div className="flex flex-col gap-3">
          <div className="flex gap-1">
            <AppointmentModal
              appointment={appointment}
              doctors={doctors}
              services={services}
              timezone={timezone}
              type="schedule"
              title="Schedule Appointment"
              description="Please confirm the appointment details."
            />
            <AppointmentModal
              appointment={appointment}
              doctors={doctors}
              services={services}
              timezone={timezone}
              type="cancel"
              title="Cancel Appointment"
              description="Are you sure you want to cancel this appointment?"
            />
          </div>
          {appointment.status === "scheduled" && (
            <AppointmentOutcomeControls
              appointmentId={appointment.$id}
              schedule={appointment.schedule}
            />
          )}
        </div>
      );
    },
  },
];

export const columns = createAppointmentColumns();
