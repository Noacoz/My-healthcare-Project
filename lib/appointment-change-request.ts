import { z } from "zod";

export const patientAppointmentChangeSchema = z.discriminatedUnion("type", [
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("reschedule"),
    schedule: z.coerce.date(),
    reason: z.string().trim().min(2).max(500),
  }).strict(),
  z.object({
    appointmentId: z.string().trim().min(1).max(36),
    type: z.literal("cancel"),
    cancellationReason: z.string().trim().min(2).max(500),
  }).strict(),
]);

export const reviewAppointmentChangeSchema = z.object({
  requestId: z.string().trim().min(1).max(36),
  decision: z.enum(["approve", "reject"]),
  reviewReason: z.string().trim().max(500).optional(),
}).strict().superRefine((value, context) => {
  if (value.decision === "reject" && (!value.reviewReason || value.reviewReason.length < 2)) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["reviewReason"],
      message: "A reason is required when rejecting a request.",
    });
  }
});

export function canApproveAppointmentChange(input: {
  appointmentUpdatedAt: unknown;
  requestSnapshot: unknown;
  appointmentUserId: unknown;
  requestPatientUserId: unknown;
  appointmentStatus: unknown;
  requestOriginalStatus: unknown;
  appointmentSchedule: unknown;
  requestOriginalSchedule: unknown;
}) {
  return typeof input.appointmentUpdatedAt === "string" &&
    input.appointmentUpdatedAt === input.requestSnapshot &&
    input.appointmentUserId === input.requestPatientUserId &&
    ["pending", "scheduled"].includes(String(input.appointmentStatus)) &&
    input.appointmentStatus === input.requestOriginalStatus &&
    typeof input.appointmentSchedule === "string" &&
    input.appointmentSchedule === input.requestOriginalSchedule;
}
