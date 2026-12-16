export function parseDateTimeLocalInTimeZone(value: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;

  const target = {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
    hour: Number(match[4]),
    minute: Number(match[5]),
  };
  const targetUtc = Date.UTC(target.year, target.month - 1, target.day, target.hour, target.minute);
  let candidate = new Date(targetUtc);

  try {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      const parts = new Intl.DateTimeFormat("en-US", {
        timeZone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      }).formatToParts(candidate);
      const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
      const representedUtc = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute);
      const difference = targetUtc - representedUtc;
      if (difference === 0) return candidate;
      candidate = new Date(candidate.getTime() + difference);
    }
  } catch {
    return null;
  }

  return null;
}

export function formatInTimeZone(value: string | Date, timeZone: string, options?: Intl.DateTimeFormatOptions) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "Time unavailable";
  try {
    return date.toLocaleString([], { timeZone, ...options });
  } catch {
    return date.toLocaleString();
  }
}
