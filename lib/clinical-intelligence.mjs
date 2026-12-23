const ACTIVE_APPOINTMENT_STATUSES = new Set(["pending", "scheduled"]);
const COMPLETED_APPOINTMENT_STATUSES = new Set(["completed", "no_show", "cancelled"]);
export const DEFAULT_LAB_REVIEW_OVERDUE_AFTER_MS = 24 * 60 * 60 * 1000;

function toDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(String(value ?? ""));
  return Number.isFinite(date.getTime()) ? date : null;
}

function localDateKey(value, timezone) {
  const date = toDate(value);
  if (!date) return null;
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: timezone || "UTC",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).formatToParts(date);
    const fields = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return fields.year + "-" + fields.month + "-" + fields.day;
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function validDuration(value) {
  const duration = Number(value);
  return Number.isInteger(duration) && duration >= 5 && duration <= 480 ? duration : 30;
}

function minutesBetween(start, end) {
  return Math.max(0, Math.round((end - start) / 60_000));
}

/**
 * Operational schedule summary only. It deliberately returns no patient names,
 * patient IDs, appointment reasons, or clinical data.
 */
export function buildDoctorDayAtAGlance({
  appointments = [],
  availabilityWindows = [],
  timezone = "Africa/Nairobi",
  bufferMinutes = 0,
  now = new Date(),
  dayCount = 7,
} = {}) {
  const nowDate = toDate(now) || new Date();
  const todayKey = localDateKey(nowDate, timezone);
  const requiredBuffer = Number.isInteger(bufferMinutes) ? Math.max(0, Math.min(120, bufferMinutes)) : 0;

  const normalizedAppointments = appointments.flatMap((appointment) => {
    if (!ACTIVE_APPOINTMENT_STATUSES.has(String(appointment.status))) return [];
    const start = toDate(appointment.schedule);
    if (!start) return [];
    const end = new Date(start.getTime() + validDuration(appointment.durationMinutes) * 60_000);
    if (end <= nowDate) return [];
    return [{
      start,
      end,
      dayKey: localDateKey(start, timezone),
    }];
  });

  const normalizedWindows = availabilityWindows.flatMap((window) => {
    if (window.status !== "available") return [];
    const start = toDate(window.startAt);
    const end = toDate(window.endAt);
    if (!start || !end || end <= start) return [];
    const effectiveStart = localDateKey(start, timezone) === todayKey && start < nowDate ? nowDate : start;
    if (end <= effectiveStart) return [];
    return [{
      start: effectiveStart,
      end,
      dayKey: localDateKey(start, timezone),
    }];
  });

  const dayKeys = [...new Set([
    ...normalizedAppointments.map((item) => item.dayKey),
    ...normalizedWindows.map((item) => item.dayKey),
  ])].filter((key) => key && key >= todayKey).sort().slice(0, Math.max(1, Math.min(31, dayCount)));

  return dayKeys.map((dayKey) => {
    const dayAppointments = normalizedAppointments
      .filter((item) => item.dayKey === dayKey)
      .sort((left, right) => left.start - right.start);
    const dayWindows = normalizedWindows
      .filter((item) => item.dayKey === dayKey)
      .sort((left, right) => left.start - right.start);

    const conflicts = [];
    const shortBuffers = [];
    let previousEnd = null;
    for (const current of dayAppointments) {
      if (previousEnd) {
        const gapMs = current.start.getTime() - previousEnd.getTime();
        if (gapMs < 0) {
          conflicts.push({ overlapMinutes: minutesBetween(current.start, previousEnd) });
        } else if (requiredBuffer > 0 && gapMs < requiredBuffer * 60_000) {
          shortBuffers.push({ gapMinutes: minutesBetween(previousEnd, current.start) });
        }
      }
      if (!previousEnd || current.end > previousEnd) previousEnd = current.end;
    }

    const gaps = [];
    for (const window of dayWindows) {
      const overlapping = dayAppointments.filter((appointment) =>
        appointment.start < window.end && window.start < appointment.end
      );
      let cursor = window.start;
      for (const appointment of overlapping) {
        const clippedStart = appointment.start > window.start ? appointment.start : window.start;
        const clippedEnd = appointment.end < window.end ? appointment.end : window.end;
        if (clippedStart > cursor) {
          gaps.push({
            startAt: cursor.toISOString(),
            endAt: clippedStart.toISOString(),
            durationMinutes: minutesBetween(cursor, clippedStart),
          });
        }
        if (clippedEnd > cursor) cursor = clippedEnd;
      }
      if (cursor < window.end) {
        gaps.push({
          startAt: cursor.toISOString(),
          endAt: window.end.toISOString(),
          durationMinutes: minutesBetween(cursor, window.end),
        });
      }
    }

    return {
      date: dayKey,
      appointmentCount: dayAppointments.length,
      gapCount: gaps.length,
      gaps,
      shortBufferCount: shortBuffers.length,
      shortBuffers,
      conflictCount: conflicts.length,
      conflicts,
      requiredBufferMinutes: requiredBuffer,
    };
  });
}

/** Urgent results first; oldest unreviewed result is next within each urgency. */
export function buildLabReviewQueue(orders = [], {
  now = new Date(),
  overdueAfterMs = DEFAULT_LAB_REVIEW_OVERDUE_AFTER_MS,
} = {}) {
  const nowDate = toDate(now) || new Date();
  const threshold = Number.isFinite(overdueAfterMs) && overdueAfterMs >= 0
    ? overdueAfterMs
    : DEFAULT_LAB_REVIEW_OVERDUE_AFTER_MS;

  const queue = orders
    .filter((order) => order.status === "result_ready")
    .map((order) => {
      const enteredAt = toDate(order.resultEnteredAt);
      const urgent = order.resultUrgency === "urgent" || order.priority === "urgent";
      return {
        id: String(order.$id || ""),
        testName: String(order.testName || "Laboratory test"),
        urgent,
        resultEnteredAt: enteredAt ? enteredAt.toISOString() : null,
        overdue: Boolean(enteredAt && nowDate.getTime() - enteredAt.getTime() >= threshold),
      };
    })
    .sort((left, right) => {
      if (left.urgent !== right.urgent) return left.urgent ? -1 : 1;
      const leftTime = left.resultEnteredAt ? Date.parse(left.resultEnteredAt) : Number.MAX_SAFE_INTEGER;
      const rightTime = right.resultEnteredAt ? Date.parse(right.resultEnteredAt) : Number.MAX_SAFE_INTEGER;
      return leftTime - rightTime;
    });

  return {
    orders: queue,
    awaitingReviewCount: queue.length,
    urgentCount: queue.filter((item) => item.urgent).length,
    overdueCount: queue.filter((item) => item.overdue).length,
    overdueAfterMs: threshold,
  };
}

/** Alert only; this never changes a prescription's status or instructions. */
export function buildPrescriptionReconciliationAlerts(prescriptions = [], appointments = [], {
  doctorId,
  now = new Date(),
} = {}) {
  const nowDate = toDate(now) || new Date();
  const appointmentsById = new Map(appointments.map((item) => [String(item.$id), item]));

  return prescriptions.flatMap((prescription) => {
    if (prescription.status !== "active" || !doctorId || prescription.doctorId !== doctorId) return [];
    const appointment = appointmentsById.get(String(prescription.appointmentId || ""));
    if (!appointment || appointment.doctorId !== doctorId) return [];
    const scheduledAt = toDate(appointment.schedule);
    const encounterStarted = appointment.status === "completed" ||
      (appointment.status === "scheduled" && scheduledAt && scheduledAt <= nowDate);
    if (!encounterStarted) return [];
    return [{
      prescriptionId: String(prescription.$id || ""),
      appointmentId: String(appointment.$id || ""),
      medicationName: String(prescription.medicationName || "Medication"),
      status: "review_required",
    }];
  });
}

export function countUnsignedNotes(notes = []) {
  return notes.filter((note) => ["draft", "unsigned"].includes(String(note.status))).length;
}

/** A deterministic, non-clinical next action. It never interprets a result. */
export function buildPatientNextStep({
  appointments = [],
  labOrders = [],
  waitlistEntries = [],
  now = new Date(),
} = {}) {
  const nowDate = toDate(now) || new Date();
  const proposed = appointments.find((item) =>
    item.status !== "cancelled" && item.rescheduleStatus === "doctor_proposed"
  );
  if (proposed) return { key: "review_proposed_time", title: "Review your doctor's proposed time", action: "Review the appointment change", href: "appointments" };

  const offered = waitlistEntries.find((item) => item.status === "offered");
  if (offered) return { key: "respond_to_waitlist_offer", title: "A waitlist slot is available", action: "Review the offer before it expires", href: "waitlist" };

  const unreleasedResult = labOrders.find((item) =>
    item.status === "result_ready" && item.resultReleased !== true
  );
  if (unreleasedResult) return { key: "await_clinician_review", title: "Your result is awaiting clinician review", action: "Check your results later", href: "results" };

  const upcoming = appointments
    .filter((item) => item.status === "scheduled" && toDate(item.schedule) > nowDate)
    .sort((left, right) => toDate(left.schedule) - toDate(right.schedule))[0];
  if (upcoming) return { key: "prepare_for_visit", title: "Get ready for your upcoming visit", action: "Review appointment details", href: "appointments" };

  const pending = appointments.find((item) => item.status === "pending");
  if (pending) return { key: "await_confirmation", title: "Your appointment request is awaiting confirmation", action: "View appointment status", href: "appointments" };

  return { key: "request_visit", title: "Plan your next visit", action: "Browse available appointments", href: "book" };
}

/** Preference ranking is advisory; callers must still revalidate slot availability. */
export function rankSmartSlotSuggestions(slots = [], {
  preferredDoctorId = "",
  previousDoctorId = "",
  preferredTimeOfDay = "",
  timezone = "Africa/Nairobi",
  now = new Date(),
  limit = 5,
} = {}) {
  const nowDate = toDate(now) || new Date();
  let hourFormatter;
  try {
    hourFormatter = new Intl.DateTimeFormat("en", { timeZone: timezone, hour: "2-digit", hourCycle: "h23" });
  } catch {
    hourFormatter = new Intl.DateTimeFormat("en", { timeZone: "UTC", hour: "2-digit", hourCycle: "h23" });
  }
  const ranked = slots.flatMap((slot) => {
    const start = toDate(slot.startAt);
    if (!start || start <= nowDate) return [];
    const hour = Number(hourFormatter.format(start));
    const timeMatch = preferredTimeOfDay === "morning"
      ? hour >= 5 && hour < 12
      : preferredTimeOfDay === "afternoon"
        ? hour >= 12 && hour < 17
        : preferredTimeOfDay === "evening"
          ? hour >= 17 && hour < 22
          : false;
    const sameDoctor = Boolean(previousDoctorId && slot.doctorId === previousDoctorId);
    const preferredDoctor = Boolean(preferredDoctorId && slot.doctorId === preferredDoctorId);
    const score = (sameDoctor ? 100 : 0) + (preferredDoctor ? 60 : 0) + (timeMatch ? 20 : 0);
    return [{
      id: typeof slot.id === "string" ? slot.id : "",
      doctorId: typeof slot.doctorId === "string" ? slot.doctorId : "",
      doctorName: typeof slot.doctorName === "string" ? slot.doctorName : "",
      serviceId: typeof slot.serviceId === "string" ? slot.serviceId : "",
      durationMinutes: validDuration(slot.durationMinutes),
      startAt: start.toISOString(),
      score,
      matchReasons: [
        ...(sameDoctor ? ["same_doctor"] : []),
        ...(preferredDoctor ? ["preferred_doctor"] : []),
        ...(timeMatch ? ["preferred_time"] : []),
      ],
    }];
  });

  return ranked
    .sort((left, right) => right.score - left.score || Date.parse(left.startAt) - Date.parse(right.startAt))
    .slice(0, Math.max(1, Math.min(20, limit)));
}

/** Only clinic-supplied static checklist text is accepted; no hospital code is evaluated. */
export function normalizeServicePreparationChecklist(items = []) {
  return items
    .filter((item) => item && typeof item === "object")
    .map((item) => ({
      title: typeof item.title === "string" ? item.title.trim().slice(0, 120) : "",
      instructions: typeof item.instructions === "string" ? item.instructions.trim().slice(0, 500) : "",
    }))
    .filter((item) => item.title && item.instructions)
    .slice(0, 12);
}

/** Exposes only clinician-reviewed results and optional static approved copy/ranges. */
export function projectReleasedLabResults(orders = [], {
  referenceRanges = {},
  approvedExplanations = {},
} = {}) {
  return orders.flatMap((order) => {
    const released = order.status === "reviewed" &&
      order.resultReleased === true &&
      typeof order.reviewedByUserId === "string" && order.reviewedByUserId.length > 0 &&
      Boolean(toDate(order.reviewedAt));
    if (!released) return [];
    const testCode = String(order.testCode || "");
    return [{
      id: String(order.$id || ""),
      testName: String(order.testName || "Laboratory test"),
      resultSummary: String(order.resultSummary || ""),
      referenceRange: typeof referenceRanges[testCode] === "string" ? referenceRanges[testCode] : "",
      approvedExplanation: typeof approvedExplanations[testCode] === "string" ? approvedExplanations[testCode] : "",
      reviewedAt: toDate(order.reviewedAt).toISOString(),
    }];
  });
}

/** A refill date must be explicit; duration/quantity are never used to guess it. */
export function buildRefillDueAlerts(prescriptions = [], {
  now = new Date(),
  dueWithinMs = 7 * 24 * 60 * 60 * 1000,
} = {}) {
  const nowDate = toDate(now) || new Date();
  return prescriptions.flatMap((prescription) => {
    if (prescription.status !== "active") return [];
    const dueAt = toDate(prescription.refillDueAt);
    if (!dueAt || dueAt.getTime() > nowDate.getTime() + dueWithinMs) return [];
    return [{
      id: String(prescription.$id || ""),
      medicationName: String(prescription.medicationName || "Medication"),
      refillDueAt: dueAt.toISOString(),
    }];
  });
}

/** Calendar output contains appointment time and place only, never reason or clinical data. */
export function buildMinimalCalendarEvent({ id = "", startAt, durationMinutes = 30, location = "" } = {}) {
  const start = toDate(startAt);
  if (!start) return null;
  const end = new Date(start.getTime() + validDuration(durationMinutes) * 60_000);
  const safeLocation = typeof location === "string" ? location.trim() : "";
  const sanitizedId = typeof id === "string" ? id.trim().replace(/[^a-zA-Z0-9._-]/g, "") : "";
  const uid = sanitizedId || String(start.getTime());
  const utc = (date) => date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
  const escapeIcs = (value) => String(value).replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/,/g, "\\,").replace(/;/g, "\\;");
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//CarePulse//Appointment//EN",
    "BEGIN:VEVENT",
    "UID:" + uid + "@carepulse",
    "DTSTAMP:" + utc(new Date()),
    "DTSTART:" + utc(start),
    "DTEND:" + utc(end),
    "SUMMARY:CarePulse appointment",
    ...(safeLocation ? ["LOCATION:" + escapeIcs(safeLocation)] : []),
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}
