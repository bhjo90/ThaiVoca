"use strict";

const dayLength = 86400000;
const studyIdleLimit = 60000;

// 기기의 현지 연·월·일을 정수로 바꾼다. 날짜를 더할 때 시각과 서머타임이 끼어들지 않는다.
function localDay(now = Date.now()) {
  const date = new Date(now);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayLength;
}

function dayKey(day) {
  return new Date(day * dayLength).toISOString().slice(0, 10);
}

function restoreDays(saved) {
  const days = {};
  for (const [date, entry] of Object.entries(saved ?? {})) {
    if (!/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(Date.parse(date)) ||
        dayKey(Date.parse(date) / dayLength) !== date || !Number.isInteger(entry?.ms) ||
        entry.ms < 0 || entry.ms > 25 * 3600000) continue;
    days[date] = { ms: entry.ms, attended: entry.attended === true };
  }
  return days;
}

function studyStreak(days, today = localDay()) {
  const end = days[dayKey(today)]?.attended ? today : today - 1;
  let count = 0;
  while (days[dayKey(end - count)]?.attended) count++;
  return count;
}

function studyMonth(days, year, month) {
  const first = Date.UTC(year, month, 1) / dayLength;
  const end = Date.UTC(year, month + 1, 1) / dayLength;
  const offset = new Date(first * dayLength).getUTCDay();
  let ms = 0;
  let attendance = 0;
  for (let day = first; day < end; day++) {
    const entry = days[dayKey(day)];
    ms += entry?.ms ?? 0;
    if (entry?.attended) attendance++;
  }
  return { first, end, offset, ms, attendance };
}

function studyDuration(ms, seconds = false) {
  const whole = Math.floor(ms / 1000);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole / 60) % 60;
  const parts = [];
  if (hours) parts.push(hours + "시간");
  if (minutes) parts.push(minutes + "분");
  if (whole % 60 && (seconds || whole < 60)) parts.push(whole % 60 + "초");
  return parts.join(" ") || (ms ? "1초 미만" : "0분");
}

// 학습 동작에서만 시작한다. 갱신 타이머가 늦게 깨어나도 마지막 조작 후 1분까지만 센다.
class StudyClock {
  constructor(days = {}) {
    this.days = days;
    this.since = null;
    this.until = null;
  }

  touch(now = Date.now()) {
    this.tick(now);
    const date = dayKey(localDay(now));
    const entry = this.days[date] ??= { ms: 0 };
    const first = !entry.attended;
    entry.attended = true;
    this.since = now;
    this.until = now + studyIdleLimit;
    return first;
  }

  tick(now = Date.now(), pause = false) {
    if (this.since === null) return;
    const end = Math.min(now, this.until);
    let start = this.since;
    while (start < end) {
      const date = new Date(start);
      const key = dayKey(localDay(start));
      const midnight = new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1).getTime();
      const stop = Math.min(midnight, end);
      const entry = this.days[key] ??= { ms: 0, attended: false };
      entry.ms += stop - start;
      start = stop;
    }
    this.since = pause || now >= this.until || now < this.since ? null : now;
  }
}
