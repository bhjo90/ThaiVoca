const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const {
  localDay, dayKey, restoreDays, studyStreak, studyMonth, studyDuration, StudyClock,
} = runInNewContext(readFileSync(join(__dirname, "..", "activity.js"), "utf8") + `
  ({ localDay, dayKey, restoreDays, studyStreak, studyMonth, studyDuration, StudyClock })
`);
const localTime = (y, m, d, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s).getTime();

test("열어 두기만 하면 출석하지 않고 첫 행동부터 하루 한 번만 출석한다", () => {
  const start = localTime(2026, 2, 28, 10);
  const clock = new StudyClock();
  clock.tick(start);
  assert.equal(Object.keys(clock.days).length, 0);
  assert.equal(clock.touch(start), true);
  assert.equal(clock.touch(start + 1000), false);
  clock.tick(start + 4500, true);
  clock.tick(start + 500000);
  assert.equal(clock.days["2026-02-28"].ms, 4500);
  assert.equal(clock.touch(start + 500000), false);
  clock.tick(start + 507000);
  assert.equal(clock.days["2026-02-28"].ms, 11500);
  assert.equal(studyStreak(clock.days, localDay(start)), 1);
});

test("늦은 갱신과 재시작 시에도 마지막 조작 후 1분만 합산한다", () => {
  const start = localTime(2026, 3, 1, 8);
  const clock = new StudyClock();
  clock.touch(start);
  clock.touch(start + 55000);
  clock.tick(start + 75000);
  clock.tick(start + 900000);
  clock.tick(start + 960000);
  assert.equal(clock.since, null);
  assert.equal(clock.days["2026-03-01"].ms, 115000);
  clock.touch(start + 1200000);
  clock.touch(start + 1800000);
  assert.equal(clock.days["2026-03-01"].ms, 175000);
  clock.tick(start + 1790000);
  assert.equal(clock.since, null);
  assert.equal(clock.days["2026-03-01"].ms, 175000);
});

test("연도 경계에서 시간을 나누고 새날에 실제로 공부해야 연속 출석으로 센다", () => {
  const start = localTime(2026, 12, 31, 23, 59, 45);
  const clock = new StudyClock();
  clock.touch(start);
  clock.tick(start + 80000);
  assert.equal(clock.days["2026-12-31"].ms, 15000);
  assert.equal(clock.days["2027-01-01"].ms, 45000);
  assert.equal(clock.days["2027-01-01"].attended, false);
  const jan = localDay(start + 80000);
  assert.equal(dayKey(jan), "2027-01-01");
  assert.equal(studyStreak(clock.days, jan), 1);
  clock.touch(start + 90000);
  clock.tick(start + 96000);
  assert.equal(studyStreak(clock.days, jan), 2);
  assert.equal(studyStreak(clock.days, jan + 1), 2);
  assert.equal(studyStreak(clock.days, jan + 2), 0);
  assert.equal(studyMonth(clock.days, 2026, 11).ms, 15000);
  assert.equal(studyMonth(clock.days, 2027, 0).ms, 51000);
});

test("달력은 윤년, 월초 요일, 건너뛴 날과 잘못된 날짜를 구분한다", () => {
  const days = restoreDays({
    "2024-02-28": { ms: 1500, attended: true },
    "2024-02-29": { ms: 61000, attended: true },
    "2024-03-01": { ms: 125000, attended: true },
    "2024-03-03": { ms: 12000, attended: true },
    "2024-02-31": { ms: 5, attended: true },
    "2024-03-02": { ms: -100, attended: true },
    "2024-03-05": { ms: "123" },
    invalid: null,
  });
  assert.equal(Object.keys(days).length, 4);
  const feb = studyMonth(days, 2024, 1);
  assert.equal(feb.offset, 4);
  assert.equal(feb.end - feb.first, 29);
  assert.equal(feb.ms, 62500);
  assert.equal(feb.attendance, 2);
  assert.equal(studyStreak(days, feb.end), 3);
  assert.equal(studyStreak(days, feb.end + 2), 1);
  assert.equal(studyDuration(0), "0분");
  assert.equal(studyDuration(321), "1초 미만");
  assert.equal(studyDuration(51000), "51초");
  assert.equal(studyDuration(3723000), "1시간 2분");
  assert.equal(studyDuration(3723000, true), "1시간 2분 3초");
});
