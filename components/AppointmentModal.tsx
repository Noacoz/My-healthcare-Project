"use client";

import { useState } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Appointment } from "@/types/appwrite.types";

import { AppointmentForm } from "./forms/AppointmentForm";

import "react-datepicker/dist/react-datepicker.css";

export const AppointmentModal = ({
  appointment,
  type,
  title,
  description,
  doctors,
  services,
  timezone = "Africa/Nairobi",
}: {
  appointment: Appointment;
  doctors?: Array<{ name: string; image: string; specialty?: string; department?: string }>;
  services?: Array<{ id: string; name: string; description?: string; durationMinutes: number; departmentName?: string }>;
  type: "schedule" | "cancel";
  title: string;
  description: string;
  timezone?: string;
}) => {
  const [open, setOpen] = useState(false);

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={type === "cancel" ? "destructive" : "outline"}
          className="capitalize"
        >
          {type}
        </Button>
      </DialogTrigger>

      <DialogContent className="shad-dialog sm:max-w-md">
        <DialogHeader className="mb-4 space-y-3">
          <DialogTitle className="capitalize">{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>

        <AppointmentForm
          type={type}
          appointment={appointment}
          doctors={doctors}
          services={services}
          timezone={timezone}
          setOpen={setOpen}
        />
      </DialogContent>
    </Dialog>
  );
};