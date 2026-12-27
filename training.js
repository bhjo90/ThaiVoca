"use strict";

// 달력과 같은 현지 날짜를 쓴다. 날짜 계산에 시각이나 일광 절약 시간은 포함하지 않는다.
const reviewIntervals = [1, 3, 7, 14, 30];
const practiceSize = 10;

function addToPlan(plan, word, weak, today = localDay()) {
  const previous = plan[word.th];
  if (!previous) {
    plan[word.th] = { due: today, step: 0, weak };
  } else if (weak) {
    previous.weak = true;
    previous.step = 0;
    previous.due = Math.min(previous.due, today);
  }
}

// 이전 버전에는 날짜 기록이 없다. 완료한 강과 풀던 강에서 실제로 본 항목만 복원한다.
function restorePlan(progress, saved, today = localDay()) {
  const plan = {};
  for (const [i, { words }] of lessons.entries()) {
    const round = progress.rounds[i];
    const count = progress.completed[i] ? words.length : round.done;
    for (const [j, word] of words.entries()) {
      const entry = saved?.[word.th];
      if (Number.isInteger(entry?.due) && entry.due > 0 && entry.due <= today + 31 &&
          Number.isInteger(entry.step) && entry.step >= 0 && entry.step < reviewIntervals.length) {
        plan[word.th] = { due: entry.due, step: entry.step, weak: entry.weak === true };
      } else if ((j - round.start + words.length) % words.length < count || progress.mistakes.has(word)) {
        addToPlan(plan, word, progress.mistakes.has(word) || round.retried.includes(word.th), today);
      }
    }
  }
  return plan;
}

function learnedWords(progress) {
  const limit = firstUnpassed(progress.checkpoints)?.end ?? lessons.length;
  return lessons.slice(0, limit).flatMap(lesson => lesson.words.filter(word => progress.plan[word.th]));
}

function dueWords(progress, today = localDay()) {
  const { plan } = progress;
  return learnedWords(progress).filter(word => plan[word.th].due <= today)
    .sort((a, b) => {
      const first = plan[a.th];
      const second = plan[b.th];
      return Number(second.weak) - Number(first.weak) || first.due - second.due;
    });
}

// 한 문제의 첫 답만 복습 간격을 바꾼다. 끝에 다시 풀어도 틀렸던 항목은 내일 복습한다.
function scheduleNext(plan, word, correct, today = localDay()) {
  const entry = plan[word.th];
  const interval = correct ? reviewIntervals[entry.step] : 1;
  entry.due = today + interval;
  entry.step = correct ? Math.min(entry.step + 1, reviewIntervals.length - 1) : 0;
  entry.weak = !correct;
}


// 연습은 강별 평가와 총정리의 점수·통과 기록·오답 노트를 건드리지 않는다.
function drillInfo(id, progress) {
  if (id === "daily") return { type: "daily", title: "오늘 복습" };
  if (id === "mixed") return { type: "listen", title: "듣기 · 배운 전체" };
  const match = /^listen-(\d+)$/.exec(id);
  if (match) {
    const lesson = Number(match[1]);
    if (canOpenLesson(lesson, progress.checkpoints)) {
      return { type: "listen", lesson, title: `듣기 · ${lesson + 1}강` };
    }
    return;
  }
  const scene = dialogues.find(item => item.id === id);
  if (scene && canOpenLesson(scene.first - 1, progress.checkpoints)) {
    return { type: "talk", title: scene.title, scene };
  }
}

function drillQuestion(word, askThai) {
  const choices = shuffle([word, ...alternatives(word, 3)]).map(item => item.th);
  return { target: word.th, choices, askThai, answer: null };
}

function makeDrill(id, progress, today = localDay()) {
  const info = drillInfo(id, progress);
  if (!info) return;
  let questions;
  if (info.scene) {
    questions = info.scene.turns.map(({ replies }) => ({
      target: replies[0], choices: shuffle(replies), askThai: true, answer: null,
    }));
  } else {
    let pool;
    if (info.type === "daily") pool = dueWords(progress, today);
    else if (id === "mixed") pool = shuffle(learnedWords(progress));
    else pool = shuffle(lessons[info.lesson].words);
    questions = pool.slice(0, practiceSize).map((word, i) =>
      drillQuestion(word, info.type === "daily" && i % 2 === 0));
  }
  if (!questions.length) return;
  return { count: questions.length, index: 0, questions };
}

function answerDrill(id, progress, choice, today = localDay()) {
  const session = progress.drills[id];
  const q = session?.questions[session.index];
  if (!q || q.answer || !q.choices.includes(choice)) return;
  q.answer = choice;
  const correct = choice === q.target;
  const word = byThai.get(q.target);
  if (id === "daily" && session.index < session.count) {
    scheduleNext(progress.plan, word, correct, today);
    if (!correct) session.questions.push(drillQuestion(word, !q.askThai));
  } else if (id !== "daily" && !correct && progress.plan[word.th]) {
    addToPlan(progress.plan, word, true, today);
  }
  return correct;
}

// 저장한 문제는 문자열 키에서만 복원한다. 잠긴 범위와 손상된 보기는 버린다.
function restoreDrills(progress, saved) {
  const drills = {};
  for (const [id, value] of Object.entries(saved ?? {})) {
    const info = drillInfo(id, progress);
    if (!info) continue;
    const { count, index, questions } = value ?? {};
    if (!Number.isInteger(count) || count < 1 || count > practiceSize ||
        !Array.isArray(questions) || questions.length < count || questions.length > count * 2 ||
        !Number.isInteger(index) || index < 0 || index >= questions.length ||
        (id !== "daily" && questions.length !== count) ||
        (info.scene && count !== info.scene.turns.length)) continue;
    const seen = new Set();
    const retry = [];
    const valid = questions.every((q, i) => {
      const word = byThai.get(q?.target);
      if (!word || !canOpenLesson(word.lesson, progress.checkpoints) || !Array.isArray(q.choices) ||
          new Set(q.choices).size !== q.choices.length || !q.choices.includes(q.target) ||
          typeof q.askThai !== "boolean" || (q.answer !== null && !q.choices.includes(q.answer)) ||
          (i < index && !q.answer) || (i > index && q.answer)) return false;
      if (info.scene) {
        const { replies } = info.scene.turns[i];
        return q.askThai && q.target === replies[0] && q.choices.length === replies.length &&
          q.choices.every(th => replies.includes(th));
      }
      if (q.choices.length !== 4 || q.choices.some(th => byThai.get(th)?.lesson !== word.lesson) ||
          (info.type === "listen" && q.askThai) ||
          (info.lesson !== undefined ? word.lesson !== info.lesson : !progress.plan[q.target])) return false;
      if (i >= count) return q.target === retry[i - count];
      if (seen.has(q.target)) return false;
      seen.add(q.target);
      if (id === "daily" && q.answer && q.answer !== q.target) retry.push(q.target);
      return true;
    });
    if (valid && questions.length === count + retry.length) drills[id] = { count, index, questions };
  }
  return drills;
}
