"use strict";

function setupCalendar() {
  const storageKey = "thaivoca.history.v1";
  const modal = $("#calendar");
  const body = $("#history-body");
  const trigger = $("#history");
  const clock = new StudyClock();
  let month;
  let selected;
  let toast;
  let timer;
  let lastDay = localDay();
  let memoryOnly = false;

  function loadDays() {
    if (memoryOnly) return;
    try {
      clock.days = restoreDays(JSON.parse(localStorage.getItem(storageKey)));
    } catch {
      $("#storage-notice").hidden = false;
    }
  }

  function updateHeader() {
    const days = clock.days;
    const total = Object.values(days).reduce((sum, item) => sum + item.ms, 0);
    const present = days[dayKey(localDay())]?.attended;
    const streak = "연속 " + studyStreak(days) + "일";
    const elapsed = "누적 " + studyDuration(total);
    $("#streak").textContent = (present ? "✓ " : "") + streak;
    $("#elapsed").textContent = elapsed;
    trigger.setAttribute("aria-description", present ? "오늘 출석 완료" : "오늘 출석 전");
  }

  function saveDays() {
    try {
      localStorage.setItem(storageKey, JSON.stringify(clock.days));
    } catch {
      memoryOnly = true;
      $("#storage-notice").hidden = false;
    }
    updateHeader();
  }

  function flush(pause = false) {
    if (clock.since === null) return;
    clock.tick(Date.now(), pause);
    saveDays();
    if (clock.since === null) {
      clearInterval(timer);
      timer = null;
    }
  }

  function start() {
    if (document.hidden || modal.open) return;
    if (clock.touch()) {
      const message = $("#attendance");
      message.textContent = "✓ 출석 완료";
      clearTimeout(toast);
      toast = setTimeout(() => { message.textContent = ""; }, 1900);
    }
    saveDays();
    timer ??= setInterval(() => flush(document.hidden), 5000);
  }

  function renderMonth() {
    const days = clock.days;
    const today = localDay();
    const date = new Date(month * dayLength);
    const year = date.getUTCFullYear();
    const m = date.getUTCMonth();
    const { first, end, offset, attendance, ms } = studyMonth(days, year, m);
    const title = `${year}년 ${m + 1}월`;
    const cells = [];
    for (let day = first; day < end; day++) {
      const entry = days[dayKey(day)];
      const num = day - first + 1;
      const minutes = entry?.ms ? (entry.ms < 60000 ? "&lt;1분" : Math.floor(entry.ms / 60000) + "분") : "0분";
      const current = day === today ? 'aria-current="date"' : "";
      const content = `<span><span class="sr-only">${title} </span>${num}<span class="sr-only">일${entry?.attended ? " 출석" : ""}</span>${entry?.attended ? '<i aria-hidden="true">✓</i>' : ""}</span>
        <small>${day > today ? "" : minutes}</small>`;
      cells.push(entry
        ? `<button type="button" data-day="${day}" ${current}
              aria-pressed="${selected === day}">${content}</button>`
        : `<span ${current}>${content}</span>`);
    }
    const key = dayKey(selected);
    const entry = days[key];
    body.innerHTML = `
      <div class="history-summary">
        <div>${days[dayKey(today)]?.attended ? "오늘 출석 완료" : "오늘 출석 전"}<strong>연속 ${studyStreak(days)}일</strong></div>
        <div>전체 학습 시간<strong>${studyDuration(Object.values(days).reduce((sum, item) => sum + item.ms, 0), true)}</strong></div>
      </div>
      <div class="month-controls">
        <button type="button" data-month="${first - 1}" aria-label="이전 달">‹</button>
        <h3 aria-live="polite">${title}</h3>
        <button type="button" data-month="${end}" aria-label="다음 달" ${end > today ? "disabled" : ""}>›</button>
      </div>
      <div class="weekdays" aria-hidden="true">${[..."일월화수목금토"].map(w => `<span>${w}</span>`).join("")}</div>
      <div class="calendar-days" style="--start: ${offset + 1}">${cells.join("")}</div>
      <div class="month-total">
        <strong>${m + 1}월 출석 ${attendance}일 · ${studyDuration(ms, true)}</strong>
        <button type="button" data-month="${today}" class="today">오늘</button>
      </div>
      <p class="date-detail" role="status">${entry
        ? `${m + 1}월 ${selected - first + 1}일 · ${entry.attended ? "출석 · " : ""}${studyDuration(entry.ms, true)}`
        : "기록이 있는 날을 누르면 초 단위까지 볼 수 있어요."}</p>`;
  }

  trigger.addEventListener("click", () => {
    flush(true);
    stopSpeaking();
    month = selected = localDay();
    renderMonth();
    modal.showModal();
    modal.scrollTop = 0;
  });
  $("#calendar-close").addEventListener("click", () => modal.close());
  body.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || button.disabled) return;
    if (button.dataset.day) selected = Number(button.dataset.day);
    else month = selected = Number(button.dataset.month);
    const selector = button.classList.contains("today") ? ".today" :
      button.dataset.day ? `[data-day="${selected}"]` : `[aria-label="${button.getAttribute("aria-label")}"]`;
    renderMonth();
    body.querySelector(selector)?.focus({ preventScroll: true });
  });

  // 페이지 열기, 자동 음성, 기록과 메뉴 구경으로는 출석하지 않는다.
  const activity = [
    "[data-say]", "[data-column]", "[data-study]", "[data-choice]", "[data-drill]", "[data-scene]",
    "[data-train=play]", "[data-train=slow]", "[data-train=hint]", "[data-train=next]",
    "[data-train=daily]", "[data-train=current]", "[data-train=mixed]", "[data-train=again]",
    "[data-action=quiz]", "[data-action=advance]", "[data-action=start-checkpoint]", "[data-action=round]",
    "[data-action=previous]", "[data-action=next]", "[data-action=restart]", "[data-action=retry]",
  ].join(",");
  document.addEventListener("click", event => {
    const target = event.target.closest("button");
    if (target && !target.disabled && target.matches(activity)) start();
  }, true);

  function refresh() {
    if (clock.since === null) loadDays();
    updateHeader();
    if (modal.open) renderMonth();
    if (lastDay !== localDay()) {
      lastDay = localDay();
      refreshTrainingDay();
    }
  }
  window.addEventListener("pagehide", () => flush(true));
  window.addEventListener("blur", () => flush(true));
  window.addEventListener("pageshow", refresh);
  window.addEventListener("focus", refresh);
  window.addEventListener("storage", event => {
    if (event.key === storageKey && clock.since === null) refresh();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) flush(true);
    else refresh();
  });

  function watchDate() {
    const now = new Date();
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    setTimeout(() => { refresh(); watchDate(); }, next - now + 50);
  }
  watchDate();
  refresh();
}
