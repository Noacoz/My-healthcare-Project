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


const TIME_ZONE_FALLBACK = [
  "Africa/Abidjan", "Africa/Accra", "Africa/Addis_Ababa", "Africa/Cairo",
  "Africa/Casablanca", "Africa/Johannesburg", "Africa/Lagos", "Africa/Nairobi",
  "Africa/Tripoli", "Africa/Tunis", "America/Anchorage", "America/Argentina/Buenos_Aires",
  "America/Bogota", "America/Chicago", "America/Denver", "America/Los_Angeles",
  "America/Mexico_City", "America/New_York", "America/Phoenix", "America/Sao_Paulo",
  "America/St_Johns", "America/Toronto", "America/Vancouver", "Asia/Almaty",
  "Asia/Amman", "Asia/Baghdad", "Asia/Bangkok", "Asia/Dhaka", "Asia/Dubai",
  "Asia/Hong_Kong", "Asia/Jakarta", "Asia/Jerusalem", "Asia/Karachi",
  "Asia/Kathmandu", "Asia/Kolkata", "Asia/Kuala_Lumpur", "Asia/Manila",
  "Asia/Riyadh", "Asia/Seoul", "Asia/Shanghai", "Asia/Singapore", "Asia/Taipei",
  "Asia/Tehran", "Asia/Tokyo", "Atlantic/Reykjavik", "Australia/Adelaide",
  "Australia/Brisbane", "Australia/Melbourne", "Australia/Perth", "Australia/Sydney",
  "Europe/Amsterdam", "Europe/Athens", "Europe/Berlin", "Europe/Istanbul",
  "Europe/London", "Europe/Madrid", "Europe/Moscow", "Europe/Paris",
  "Europe/Rome", "Europe/Stockholm", "Pacific/Auckland", "Pacific/Fiji",
  "Pacific/Honolulu", "Pacific/Port_Moresby", "UTC",
];

export function getSupportedTimeZones(): string[] {
  const intlWithTimeZones = Intl as typeof Intl & {
    supportedValuesOf?: (key: "timeZone") => string[];
  };
  const zones = intlWithTimeZones.supportedValuesOf?.("timeZone") ?? TIME_ZONE_FALLBACK;
  return Array.from(new Set(["UTC", ...zones])).sort((left, right) => left.localeCompare(right));
}

export function getTimeZoneOffsetLabel(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat("en", {
      timeZone,
      timeZoneName: "shortOffset",
    }).formatToParts(date);
    return parts.find((part) => part.type === "timeZoneName")?.value || "UTC offset unavailable";
  } catch {
    return "UTC offset unavailable";
  }
}
