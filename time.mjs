export function publishTimes(env = process.env) {
  const values = (env.REEL_PUBLISH_TIMES || "12:00,20:00").split(",").map((value) => value.trim()).filter((value) => /^([01]\d|2[0-3]):[0-5]\d$/.test(value));
  if (values.length !== 2 || values[0] === values[1]) throw new Error("REEL_PUBLISH_TIMES must contain exactly two distinct HH:MM slots");
  return values;
}

export function dateKeyInZone(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function offsetAt(date, timezone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  }).formatToParts(date);
  const get = (type) => Number(parts.find((part) => part.type === type)?.value);
  const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

export function zonedDateTimeToUtc(dateKey, time, timezone) {
  const naive = Date.parse(`${dateKey}T${time}:00.000Z`);
  if (!Number.isFinite(naive)) throw new Error(`Invalid slot: ${dateKey} ${time}`);
  const first = new Date(naive - offsetAt(new Date(naive), timezone));
  return new Date(naive - offsetAt(first, timezone));
}

export function addDays(dateKey, days) {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function candidateSlots(now = new Date(), { timezone = process.env.APP_TIMEZONE || "Africa/Algiers", days = 7, env = process.env } = {}) {
  const times = publishTimes(env);
  const today = dateKeyInZone(now, timezone);
  const slots = [];
  for (let day = 0; day < days; day += 1) {
    const dateKey = addDays(today, day);
    for (const time of times) {
      const value = zonedDateTimeToUtc(dateKey, time, timezone);
      if (value > now) slots.push(value);
    }
  }
  return slots.sort((a, b) => +a - +b);
}

export function nextSlot(now = new Date(), options = {}) {
  return candidateSlots(now, options)[0] ?? null;
}

export function localDayBounds(now = new Date(), timezone = process.env.APP_TIMEZONE || "Africa/Algiers") {
  const today = dateKeyInZone(now, timezone);
  return {
    start: zonedDateTimeToUtc(today, "00:00", timezone),
    end: zonedDateTimeToUtc(addDays(today, 1), "00:00", timezone),
  };
}
