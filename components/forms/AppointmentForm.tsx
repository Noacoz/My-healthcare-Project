"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Dispatch, SetStateAction, useEffect, useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";

import { useActionFeedback } from "@/components/feedback/DashboardFeedbackProvider";
import { SelectItem } from "@/components/ui/select";
import { Doctors } from "@/constants";
import {
  createAppointment,
  updateAppointment,
} from "@/lib/actions/appointment.actions";
import { getDoctorBookableAvailability } from "@/lib/actions/availability.actions";
import { formatInTimeZone } from "@/lib/timezone";
import { getAppointmentSchema } from "@/lib/validation";
import { Appointment } from "@/types/appwrite.types";

import "react-datepicker/dist/react-datepicker.css";

import CustomFormField, { FormFieldType } from "../CustomFormField";
import SubmitButton from "../SubmitButton";
import { Form } from "../ui/form";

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

export const AppointmentForm = ({
  userId,
  type = "create",
  appointment,
  setOpen,
  doctors,
  services,
  timezone = "Africa/Nairobi",
}: {
  userId?: string;
  type: "create" | "schedule" | "cancel";
  appointment?: Appointment;
  setOpen?: Dispatch<SetStateAction<boolean>>;
  doctors?: DoctorOption[];
  services?: ServiceOption[];
  timezone?: string;
}) => {
  const router = useRouter();
  const { notify } = useActionFeedback();
  const [isLoading, setIsLoading] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const availableDoctors = doctors ?? Doctors;

  const AppointmentFormValidation = getAppointmentSchema(type);

  const form = useForm<z.infer<typeof AppointmentFormValidation>>({
    resolver: zodResolver(AppointmentFormValidation),
    defaultValues: {
      primaryPhysician: appointment?.primaryPhysician || "",
      schedule: appointment?.schedule
        ? new Date(appointment.schedule)
        : new Date(Date.now()),
      reason: appointment?.reason || "",
      note: appointment?.note || "",
      serviceId: appointment?.serviceId || "",
      cancellationReason: appointment?.cancellationReason || "",
    },
  });

  const selectedDoctorName = form.watch("primaryPhysician");
  const selectedServiceId = form.watch("serviceId");
  const selectedSchedule = form.watch("schedule");
  const selectedDurationMinutes =
    services?.find((service) => service.id === selectedServiceId)?.durationMinutes || 30;
  const [availability, setAvailability] = useState<{
    ready: boolean;
    windows: Array<{ $id: string; startAt: string; endAt: string; durationMinutes?: number }>;
    reason?: string;
    truncated?: boolean;
  }>({
    ready: false,
    windows: [],
    reason: "Select a doctor to view published availability.",
  });

  useEffect(() => {
    if (type !== "create" || !selectedDoctorName) {
      setAvailability({
        ready: false,
        windows: [],
        reason: "Select a doctor to view published availability.",
      });
      return;
    }

    let active = true;

    getDoctorBookableAvailability(selectedDoctorName, selectedDurationMinutes)
      .then((result) => {
        if (active) {
          setAvailability({
            ready: result.ready,
            windows: result.windows as Array<{ $id: string; startAt: string; endAt: string; durationMinutes?: number }>,
            reason: result.reason,
            truncated: result.truncated,
          });
        }
      })
      .catch(() => {
        if (active) {
          setAvailability({
            ready: false,
            windows: [],
            reason: "Doctor availability could not be retrieved.",
          });
        }
      });

    return () => {
      active = false;
    };
  }, [type, selectedDoctorName, selectedDurationMinutes]);

  const bookableWindows = availability.windows;
  const selectedBookableSlot = selectedSchedule instanceof Date
    ? bookableWindows.find(slot => new Date(slot.startAt).getTime() === selectedSchedule.getTime())
    : undefined;

  const onSubmit = async (
    values: z.infer<typeof AppointmentFormValidation>
  ) => {
    setIsLoading(true);
    setSubmitError(null);

    try {
      if (type === "create") {
        if (!userId) {
          throw new Error("Missing patient route context.");
        }

        const schedule =
          values.schedule instanceof Date
            ? values.schedule
            : new Date(values.schedule);
        if (!availability.ready) throw new Error("Live appointment availability could not be verified. Contact the clinic to book.");
        const selectedSlot = availability.windows.some(slot => new Date(slot.startAt).getTime() === schedule.getTime());
        if (!selectedSlot) throw new Error("Choose one of the currently available appointment slots shown above.");

        const created = await createAppointment({
          primaryPhysician: values.primaryPhysician,
          schedule,
          reason: values.reason!,
          note: values.note,
          serviceId: "serviceId" in values ? values.serviceId || undefined : undefined,
        });

        if (!created?.$id) {
          throw new Error("Appointment creation returned no identifier.");
        }

        form.reset();
        notify({ variant: "success", title: "Appointment request submitted", message: "Your request has been sent to the clinic. Check your notifications for updates." });

        router.push(
          `/patients/${encodeURIComponent(userId)}/new-appointment/success?appointmentId=${encodeURIComponent(created.$id)}`
        );
      } else {
        if (!appointment?.$id) {
          throw new Error("Missing appointment identifier.");
        }

        const updated =
          type === "schedule"
            ? await updateAppointment({
                appointmentId: appointment.$id,
                type: "schedule",
                appointment: {
                  primaryPhysician: values.primaryPhysician,
                  schedule:
                    values.schedule instanceof Date
                      ? values.schedule
                      : new Date(values.schedule),
                  serviceId: "serviceId" in values ? values.serviceId || undefined : undefined,
                },
              })
            : await updateAppointment({
                appointmentId: appointment.$id,
                type: "cancel",
                appointment: {
                  cancellationReason: values.cancellationReason!,
                },
              });

        if (updated) {
          notify({ variant: "success", title: type === "schedule" ? "Appointment time updated" : "Appointment cancelled", message: type === "schedule" ? "The appointment change has been saved." : "The appointment cancellation has been recorded." });
          setOpen?.(false);
          form.reset();
        }
      }
    } catch (error) {
      console.error("Appointment form submission failed:", error);
      const safeMessages = [
        "The selected time is outside the doctor's published availability.",
        "That time conflicts with another appointment. Choose another time.",
        "That time has just been reserved by another booking. Refresh availability and choose another time.",
        "The selected clinic service is no longer available.",
        "Live appointment availability could not be verified. Contact the clinic to book.",
        "Choose one of the currently available appointment slots shown above.",
        "The selected doctor is not active in the clinic directory.",
        "This doctor must be linked to a verified CarePulse account and publish availability before online booking.",
        "This doctor has not published availability yet. Please contact the clinic or choose another doctor.",
        "The patient already has another appointment during that time. Choose a different time.",
        "The clinic has not finished setting up doctor availability. Contact the clinic to book.",
        "That time is too soon to book under the clinic notice policy.",
        "That date is outside the clinic booking window.",
        "Choose a time that matches the clinic booking interval.",
        "The doctor has reached the clinic's daily appointment capacity for that date.",
      ];
      const safeMessage = error instanceof Error && safeMessages.includes(error.message)
        ? error.message
        : "We could not complete this appointment request. Please try again.";
      setSubmitError(safeMessage);
      notify({
        variant: "error",
        title: type === "create" ? "Booking not completed" : "Appointment change not completed",
        message: safeMessage,
      });
    } finally {
      setIsLoading(false);
    }
  };

  let buttonLabel;

  switch (type) {
    case "cancel":
      buttonLabel = "Cancel Appointment";
      break;
    case "schedule":
      buttonLabel = "Schedule Appointment";
      break;
    default:
      buttonLabel = "Submit Appointment";
  }

  return (
    <Form {...form}>
      <form onSubmit={form.handleSubmit(onSubmit)} className="flex-1 space-y-6">
        {type === "create" && (
          <section className="mb-12 space-y-4">
            <h1 className="header">New Appointment</h1>
            <p className="text-dark-700">
              Request a new appointment in 10 seconds.
            </p>
          </section>
        )}

        {type !== "cancel" && (
          <>
            <CustomFormField
              fieldType={FormFieldType.SELECT}
              control={form.control}
              name="primaryPhysician"
              label="Doctor"
              placeholder="Select a doctor"
            >
              {availableDoctors.map((doctor, i) => (
                <SelectItem key={doctor.name + i} value={doctor.name}>
                  <div className="flex cursor-pointer items-center gap-2">
                    <Image
                      src={doctor.image}
                      width={32}
                      height={32}
                      alt="doctor"
                      className="rounded-full border border-dark-500"
                    />
                    <p>{doctor.name}</p>
                  </div>
                </SelectItem>
              ))}
            </CustomFormField>

            {type === "create" && selectedDoctorName && (
              <section className="rounded-xl border border-dark-500 bg-dark-300 p-4">
                <div className="flex items-center justify-between gap-3">
                  <h3 className="text-sm font-semibold">Available appointment slots ({timezone})</h3>
                  {availability.ready && (
                    <span className="text-xs text-dark-600">
                      {bookableWindows.length} available slots
                    </span>
                  )}
                </div>
                {availability.truncated && <p className="mt-2 text-xs text-amber-300">The availability search reached its result limit. The earliest matching slots are shown; narrow the date range to see more options.</p>}
                {!availability.ready ? (
                  <p className="mt-2 text-xs leading-5 text-dark-700">
                    {availability.reason || "Availability is being loaded. The clinic may confirm your requested time manually."}
                  </p>
                ) : bookableWindows.length === 0 ? (
                  <p className="mt-2 text-xs leading-5 text-dark-700">
                    No slots currently match this service, the doctor’s published hours and clinic scheduling rules. Choose another doctor or contact the clinic.
                  </p>
                ) : (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {bookableWindows.map((window) => (
                      <button
                        key={window.$id}
                        type="button"
                        onClick={() => form.setValue(
                          "schedule",
                          new Date(String(window.startAt)),
                          { shouldDirty: true, shouldValidate: true }
                        )}
                        className="rounded-lg border border-dark-500 px-3 py-2 text-left text-xs text-dark-700 transition hover:border-green-500 hover:text-white"
                      >
                        <span className="block font-semibold text-white">
                          {formatInTimeZone(window.startAt, timezone, { weekday: "short", month: "short", day: "numeric", year: "numeric" })}
                        </span>
                        <span className="mt-1 block">
                          {formatInTimeZone(window.startAt, timezone, { hour: "2-digit", minute: "2-digit" })}
                          {" – "}
                          {formatInTimeZone(window.endAt, timezone, { hour: "2-digit", minute: "2-digit" })}
                        </span>
                        <span className="mt-1 block text-green-300">Select this slot</span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            )}

            {services && services.length > 0 && (
              <CustomFormField
                fieldType={FormFieldType.SELECT}
                control={form.control}
                name="serviceId"
                label="Service"
                placeholder="Select a clinic service"
              >
                {services.map((service) => (
                  <SelectItem key={service.id} value={service.id}>
                    <div className="flex flex-col">
                      <span>{service.name}</span>
                      <span className="text-xs text-dark-600">
                        {service.departmentName || "Clinic"} · {service.durationMinutes} min
                      </span>
                    </div>
                  </SelectItem>
                ))}
              </CustomFormField>
            )}

            {type === "create" ? (
              <div className="rounded-xl border border-dark-500 bg-dark-300 p-4">
                <p className="text-xs font-semibold uppercase tracking-wide text-dark-600">Selected appointment time · {timezone}</p>
                <p className="mt-2 text-sm font-semibold text-white">
                  {selectedBookableSlot
                    ? formatInTimeZone(selectedBookableSlot.startAt, timezone, { weekday: "long", month: "long", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit" })
                    : "Choose an available slot above."}
                </p>
              </div>
            ) : (
              <CustomFormField
                fieldType={FormFieldType.DATE_PICKER}
                control={form.control}
                name="schedule"
                label={"Appointment date and time (" + timezone + ")"}
                showTimeSelect
                dateFormat="MM/dd/yyyy  -  h:mm aa"
              />
            )}

            <div
              className={`flex flex-col gap-6 ${type === "create" && "xl:flex-row"}`}
            >
              <CustomFormField
                fieldType={FormFieldType.TEXTAREA}
                control={form.control}
                name="reason"
                label="Appointment reason"
                placeholder="Annual monthly check-up"
                disabled={type === "schedule"}
              />

              <CustomFormField
                fieldType={FormFieldType.TEXTAREA}
                control={form.control}
                name="note"
                label="Comments/notes"
                placeholder="Prefer afternoon appointments, if possible"
                disabled={type === "schedule"}
              />
            </div>
          </>
        )}

        {type === "cancel" && (
          <CustomFormField
            fieldType={FormFieldType.TEXTAREA}
            control={form.control}
            name="cancellationReason"
            label="Reason for cancellation"
            placeholder="Urgent meeting came up"
          />
        )}

        {submitError && (
          <p role="alert" className="text-sm text-red-500">
            {submitError}
          </p>
        )}

        <SubmitButton
          isLoading={isLoading}
          className={`${type === "cancel" ? "shad-danger-btn" : "shad-primary-btn"} w-full`}
        >
          {buttonLabel}
        </SubmitButton>
      </form>
    </Form>
  );
};