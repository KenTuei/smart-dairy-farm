export type RecurrenceUnit = "DAYS" | "WEEKS" | "MONTHS" | "YEARS";

function partsInTimeZone(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(date);
  const value = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  return { year: Number(value("year")), month: Number(value("month")), day: Number(value("day")) };
}

export function farmCalendarDate(date: Date, timeZone: string): string {
  const { year, month, day } = partsInTimeZone(date, timeZone);
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

export function addPreventiveCareInterval(actualDate: Date, interval: number, unit: RecurrenceUnit, timeZone: string): string {
  if (!Number.isInteger(interval) || interval < 1 || interval > 3650) throw new RangeError("Recurrence interval is outside the supported range.");
  const { year, month, day } = partsInTimeZone(actualDate, timeZone);
  let targetYear = year;
  let targetMonth = month;
  let targetDay = day;

  if (unit === "DAYS" || unit === "WEEKS") {
    const date = new Date(Date.UTC(year, month - 1, day + interval * (unit === "WEEKS" ? 7 : 1)));
    targetYear = date.getUTCFullYear();
    targetMonth = date.getUTCMonth() + 1;
    targetDay = date.getUTCDate();
  } else {
    const totalMonths = year * 12 + (month - 1) + interval * (unit === "YEARS" ? 12 : 1);
    targetYear = Math.floor(totalMonths / 12);
    targetMonth = totalMonths % 12 + 1;
    const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
    targetDay = Math.min(day, lastDay);
  }
  return `${String(targetYear).padStart(4, "0")}-${String(targetMonth).padStart(2, "0")}-${String(targetDay).padStart(2, "0")}`;
}
