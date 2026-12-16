export function clinicLocalInputToDate(value: string, timeZone: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute] = match;
  const target = [Number(year), Number(month), Number(day), Number(hour), Number(minute)];
  const guess = Date.UTC(target[0], target[1] - 1, target[2], target[3], target[4]);
  const options: Intl.DateTimeFormatOptions = {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  };
  const parts = new Intl.DateTimeFormat("en-GB", options).formatToParts(new Date(guess));
  const values = Object.fromEntries(parts.map(part => [part.type, Number(part.value)]));
  const represented = Date.UTC(values.year, values.month - 1, values.day, values.hour, values.minute);
  const result = new Date(guess - (represented - guess));
  const check = new Intl.DateTimeFormat("en-GB", options).formatToParts(result);
  const actual = Object.fromEntries(check.map(part => [part.type, Number(part.value)]));
  const actualValues = [actual.year, actual.month, actual.day, actual.hour, actual.minute];
  return target.every((part, index) => part === actualValues[index]) ? result : null;
}
