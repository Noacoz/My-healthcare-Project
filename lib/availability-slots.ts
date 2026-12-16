type ClinicSchedulingRules = {
  timezone: string;
  minNoticeMinutes: number;
  maxAdvanceDays: number;
  slotIntervalMinutes: number;
  bufferMinutes: number;
  maxDailyAppointments: number;
};

type TimeWindow = {
  $id: string;
  startAt: string | Date;
  endAt: string | Date;
};

type AppointmentLike = {
  $id?: string;
  schedule: string | Date;
  durationMinutes?: string | number;
};

export type BookableSlot = {
  $id: string;
  startAt: string;
  endAt: string;
  windowId: string;
  durationMinutes: number;
};

function clinicDateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return values.year + "-" + values.month + "-" + values.day;
}

function localMinuteOfDay(date: Date, formatter: Intl.DateTimeFormat) {
  const parts = formatter.formatToParts(date);
  const hour = Number(parts.find(part => part.type === "hour")?.value || 0);
  const minute = Number(parts.find(part => part.type === "minute")?.value || 0);
  return hour * 60 + minute;
}

function overlaps(
  start: number,
  end: number,
  appointment: AppointmentLike,
  bufferMinutes = 0
) {
  const existingStart = new Date(String(appointment.schedule)).getTime();
  if (!Number.isFinite(existingStart)) return false;
  const storedDuration = Number(appointment.durationMinutes);
  const existingDuration = Number.isInteger(storedDuration) && storedDuration >= 5 && storedDuration <= 480
    ? storedDuration
    : 30;
  const existingEnd = existingStart + existingDuration * 60_000;
  const buffer = bufferMinutes * 60_000;
  return existingStart < end + buffer && start - buffer < existingEnd;
}

export function generateBookableSlots(input: {
  availableWindows: TimeWindow[];
  unavailableWindows: TimeWindow[];
  doctorAppointments: AppointmentLike[];
  patientAppointments: AppointmentLike[];
  timezone: string;
  durationMinutes: number;
  rules: ClinicSchedulingRules;
  now: number;
  maxSlots?: number;
  maxCandidateChecks?: number;
}) {
  const { rules } = input;
  const durationMs = input.durationMinutes * 60_000;
  const intervalMs = rules.slotIntervalMinutes * 60_000;
  const earliest = input.now + rules.minNoticeMinutes * 60_000;
  const latest = input.now + rules.maxAdvanceDays * 24 * 60 * 60_000;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: input.timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  const countsByClinicDay = new Map<string, number>();

  for (const appointment of input.doctorAppointments) {
    const date = new Date(String(appointment.schedule));
    if (!Number.isFinite(date.getTime())) continue;
    const key = clinicDateKey(date, input.timezone);
    countsByClinicDay.set(key, (countsByClinicDay.get(key) || 0) + 1);
  }

  const limit = input.maxSlots ?? 200;
  const maxCandidateChecks = input.maxCandidateChecks ?? 100_000;
  const slots: BookableSlot[] = [];
  const seenStartTimes = new Set<number>();
  let truncated = false;
  let candidateChecks = 0;
  const orderedWindows = [...input.availableWindows].sort((left, right) =>
    new Date(String(left.startAt)).getTime() - new Date(String(right.startAt)).getTime()
  );

  for (const window of orderedWindows) {
    const windowStart = new Date(String(window.startAt)).getTime();
    const windowEnd = new Date(String(window.endAt)).getTime();
    if (!Number.isFinite(windowStart) || !Number.isFinite(windowEnd) || windowEnd - windowStart < durationMs) continue;

    let candidateStart = Math.max(
      Math.ceil(windowStart / 60_000) * 60_000,
      Math.ceil(earliest / 60_000) * 60_000
    );

    while (candidateStart + durationMs <= windowEnd && candidateStart <= latest) {
      candidateChecks += 1;
      if (candidateChecks > maxCandidateChecks) {
        truncated = true;
        break;
      }
      const candidateEnd = candidateStart + durationMs;
      const dayKey = clinicDateKey(new Date(candidateStart), input.timezone);
      const aligned = localMinuteOfDay(new Date(candidateStart), formatter) % rules.slotIntervalMinutes === 0;
      if (!aligned) {
        candidateStart += 60_000;
        continue;
      }

      const atCapacity = rules.maxDailyAppointments > 0 &&
        (countsByClinicDay.get(dayKey) || 0) >= rules.maxDailyAppointments;
      const blocked = input.unavailableWindows.some(block => {
        const blockStart = new Date(String(block.startAt)).getTime();
        const blockEnd = new Date(String(block.endAt)).getTime();
        return Number.isFinite(blockStart) && Number.isFinite(blockEnd) &&
          blockStart < candidateEnd && candidateStart < blockEnd;
      });
      const doctorConflict = input.doctorAppointments.some(appointment =>
        overlaps(candidateStart, candidateEnd, appointment, rules.bufferMinutes)
      );
      const patientConflict = input.patientAppointments.some(appointment =>
        overlaps(candidateStart, candidateEnd, appointment)
      );

      if (!atCapacity && !blocked && !doctorConflict && !patientConflict && !seenStartTimes.has(candidateStart)) {
        const slot: BookableSlot = {
          $id: window.$id + "_" + candidateStart,
          startAt: new Date(candidateStart).toISOString(),
          endAt: new Date(candidateEnd).toISOString(),
          windowId: window.$id,
          durationMinutes: input.durationMinutes,
        };
        if (slots.length < limit) {
          slots.push(slot);
          seenStartTimes.add(candidateStart);
        } else {
          truncated = true;
          const latestRetained = new Date(slots[slots.length - 1].startAt).getTime();
          if (candidateStart < latestRetained) {
            slots.push(slot);
            slots.sort((left, right) => new Date(left.startAt).getTime() - new Date(right.startAt).getTime());
            const removed = slots.pop();
            if (removed) seenStartTimes.delete(new Date(removed.startAt).getTime());
            seenStartTimes.add(candidateStart);
          }
        }
      }
      candidateStart += intervalMs;
    }
    if (candidateChecks > maxCandidateChecks) break;
  }

  slots.sort((left, right) => new Date(left.startAt).getTime() - new Date(right.startAt).getTime());
  return { slots, truncated };
}
