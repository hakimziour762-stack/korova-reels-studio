import test from "node:test";
import assert from "node:assert/strict";
import { candidateSlots, localDayBounds, nextSlot, publishTimes, zonedDateTimeToUtc } from "../worker/time.mjs";

const env = (value = "12:00,20:00") => ({ REEL_PUBLISH_TIMES: value });

test("exactly two distinct daily slots are required", () => {
  assert.deepEqual(publishTimes(env()), ["12:00", "20:00"]);
  assert.throws(() => publishTimes(env("12:00")), /exactly two/);
  assert.throws(() => publishTimes(env("12:00,12:00")), /exactly two/);
  assert.throws(() => publishTimes(env("08:00,12:00,20:00")), /exactly two/);
});

test("Africa/Algiers schedules 12:00 and 20:00 local time", () => {
  const now = new Date("2026-10-24T10:00:00.000Z");
  const slots = candidateSlots(now, { timezone: "Africa/Algiers", days: 2, env: env() });
  assert.equal(slots[0].toISOString(), "2026-10-24T11:00:00.000Z");
  assert.equal(slots[1].toISOString(), "2026-10-24T19:00:00.000Z");
  assert.equal(slots[2].toISOString(), "2026-10-25T11:00:00.000Z");
  assert.equal(slots[3].toISOString(), "2026-10-25T19:00:00.000Z");
  assert.equal(slots.length, 4);
});

test("after the second slot, scheduling rolls to the next day", () => {
  const now = new Date("2026-10-24T20:30:00.000Z");
  const slot = nextSlot(now, { timezone: "Africa/Algiers", days: 2, env: env() });
  assert.equal(slot.toISOString(), "2026-10-25T11:00:00.000Z");
});

test("timezone conversion handles DST correctly", () => {
  assert.equal(zonedDateTimeToUtc("2026-03-08", "09:00", "America/New_York").toISOString(), "2026-03-08T13:00:00.000Z");
  assert.equal(zonedDateTimeToUtc("2026-03-08", "20:00", "America/New_York").toISOString(), "2026-03-09T00:00:00.000Z");
});

test("daily cap boundaries are local-day boundaries, not rolling 24 hours", () => {
  const { start, end } = localDayBounds(new Date("2026-10-24T15:00:00.000Z"), "Africa/Algiers");
  assert.equal(start.toISOString(), "2026-10-23T23:00:00.000Z");
  assert.equal(end.toISOString(), "2026-10-24T23:00:00.000Z");
});
