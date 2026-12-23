export type DateInput = string | Date | number;

export type FixtureAppointment = {
  $id?: string;
  doctorId?: string;
  schedule: DateInput;
  durationMinutes?: number | string;
  status: string;
  rescheduleStatus?: string;
};

export type AvailabilityWindow = {
  startAt: DateInput;
  endAt: DateInput;
  status: string;
};

export type ScheduleGap = {
  startAt: string;
  endAt: string;
  durationMinutes: number;
};

export type DoctorDaySummary = {
  date: string;
  appointmentCount: number;
  gapCount: number;
  gaps: ScheduleGap[];
  shortBufferCount: number;
  shortBuffers: Array<{ gapMinutes: number }>;
  conflictCount: number;
  conflicts: Array<{ overlapMinutes: number }>;
  requiredBufferMinutes: number;
};

export type LabReviewOrder = {
  $id?: string;
  testName?: string;
  status: string;
  priority?: string;
  resultUrgency?: string;
  resultEnteredAt?: DateInput;
};

export type LabReviewQueue = {
  orders: Array<{
    id: string;
    testName: string;
    urgent: boolean;
    resultEnteredAt: string | null;
    overdue: boolean;
  }>;
  awaitingReviewCount: number;
  urgentCount: number;
  overdueCount: number;
  overdueAfterMs: number;
};

export type FixturePrescription = {
  $id?: string;
  doctorId?: string;
  appointmentId?: string;
  status: string;
  medicationName?: string;
  refillDueAt?: DateInput;
};

export type ReconciliationAlert = {
  prescriptionId: string;
  appointmentId: string;
  medicationName: string;
  status: "review_required";
};

export type PatientNextStep = {
  key: string;
  title: string;
  action: string;
  href: string;
};

export type SmartSlot = {
  id?: string;
  doctorId?: string;
  doctorName?: string;
  serviceId?: string;
  patientId?: string;
  startAt: DateInput;
  durationMinutes?: number;
};

export type RankedSmartSlot = {
  id: string;
  doctorId: string;
  doctorName: string;
  serviceId: string;
  startAt: string;
  durationMinutes: number;
  score: number;
  matchReasons: string[];
};

export type PreparationChecklistItem = {
  title: string;
  instructions: string;
};

export type ReleasedLabOrder = {
  $id?: string;
  testCode?: string;
  testName?: string;
  status: string;
  resultReleased?: boolean;
  reviewedByUserId?: string;
  reviewedAt?: DateInput;
  resultSummary?: string;
};

export type ReleasedLabResult = {
  id: string;
  testName: string;
  resultSummary: string;
  referenceRange: string;
  approvedExplanation: string;
  reviewedAt: string;
};

export type RefillDueAlert = {
  id: string;
  medicationName: string;
  refillDueAt: string;
};

export type MinimalCalendarEventInput = {
  id?: string;
  startAt: DateInput;
  durationMinutes?: number;
  location?: string;
};

export const DEFAULT_LAB_REVIEW_OVERDUE_AFTER_MS: number;

export function buildDoctorDayAtAGlance(options?: {
  appointments?: FixtureAppointment[];
  availabilityWindows?: AvailabilityWindow[];
  timezone?: string;
  bufferMinutes?: number;
  now?: DateInput;
  dayCount?: number;
}): DoctorDaySummary[];

export function buildLabReviewQueue(
  orders?: LabReviewOrder[],
  options?: { now?: DateInput; overdueAfterMs?: number },
): LabReviewQueue;

export function buildPrescriptionReconciliationAlerts(
  prescriptions?: FixturePrescription[],
  appointments?: FixtureAppointment[],
  options?: { doctorId?: string; now?: DateInput },
): ReconciliationAlert[];

export function countUnsignedNotes(notes?: Array<{ status?: string }>): number;

export function buildPatientNextStep(options?: {
  appointments?: FixtureAppointment[];
  labOrders?: Array<{ status?: string; resultReleased?: boolean }>;
  waitlistEntries?: Array<{ status?: string }>;
  now?: DateInput;
}): PatientNextStep;

export function rankSmartSlotSuggestions(
  slots?: SmartSlot[],
  options?: {
    preferredDoctorId?: string;
    previousDoctorId?: string;
    preferredTimeOfDay?: string;
    timezone?: string;
    now?: DateInput;
    limit?: number;
  },
): RankedSmartSlot[];

export function normalizeServicePreparationChecklist(items?: unknown[]): PreparationChecklistItem[];

export function projectReleasedLabResults(
  orders?: ReleasedLabOrder[],
  options?: {
    referenceRanges?: Record<string, string>;
    approvedExplanations?: Record<string, string>;
  },
): ReleasedLabResult[];

export function buildRefillDueAlerts(
  prescriptions?: FixturePrescription[],
  options?: { now?: DateInput; dueWithinMs?: number },
): RefillDueAlert[];

export function buildMinimalCalendarEvent(options?: MinimalCalendarEventInput): string | null;
