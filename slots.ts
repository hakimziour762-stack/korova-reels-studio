function offsetAt(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const get = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second")) - Math.floor(date.getTime() / 1000) * 1000;
}

function dateKey(date: Date, timezone: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function slotUtc(day: string, time: string, timezone: string) {
  const naive = Date.parse(`${day}T${time}:00.000Z`);
  const first = new Date(naive - offsetAt(new Date(naive), timezone));
  return new Date(naive - offsetAt(first, timezone));
}

export function surroundingSlots(now: Date, times: string[], timezone: string) {
  const slots: Date[] = [];
  const currentDay = dateKey(now, timezone);
  for (let offset = -3; offset <= 4; offset += 1) {
    const day = new Date(`${currentDay}T12:00:00.000Z`);
    day.setUTCDate(day.getUTCDate() + offset);
    const key = day.toISOString().slice(0, 10);
    for (const time of times) slots.push(slotUtc(key, time, timezone));
  }
  slots.sort((a, b) => +a - +b);
  const past = slots.filter((slot) => slot <= now);
  const future = slots.filter((slot) => slot > now);
  return { previous: past.at(-1) ?? null, older: past.at(-3) ?? null, next: future[0] ?? null, second: future[1] ?? null };
}
