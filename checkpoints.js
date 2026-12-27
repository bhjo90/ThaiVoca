"use strict";

const lessonsPerBlock = 5;
const passMark = 90;
const blocks = Array.from({ length: Math.ceil(lessons.length / lessonsPerBlock) }, (_, index) => {
  const start = index * lessonsPerBlock;
  const end = Math.min(start + lessonsPerBlock, lessons.length);
  const words = lessons.slice(start, end).flatMap(lesson => lesson.words);
  return {
    index, start, end, words, label: `${start + 1}~${end}강`,
    required: Math.ceil(words.length * passMark / 100),
  };
});

function blockFor(lesson) {
  return blocks[Math.floor(lesson / lessonsPerBlock)];
}

function remainingLessons(block, completed) {
  const remaining = [];
  for (let i = block.start; i < block.end; i++) {
    if (!completed[i]) remaining.push(i);
  }
  return remaining;
}

function checkpointPassed(record) {
  return (record.best ?? 0) >= passMark;
}

function firstUnpassed(records) {
  return blocks.find(block => !checkpointPassed(records[block.index]));
}

function canOpenLesson(lesson, records) {
  const limit = firstUnpassed(records)?.end ?? lessons.length;
  return Number.isInteger(lesson) && lesson >= 0 && lesson < limit;
}

function checkpointScore(block, missed) {
  return Math.round(100 * (block.words.length - missed.length) / block.words.length);
}

function startCheckpoint(block, progress) {
  const record = progress.checkpoints[block.index];
  if (record.attempt || !canOpenLesson(block.start, progress.checkpoints) ||
      remainingLessons(block, progress.completed).length) return;
  record.attempt = makeTest(block.words);
}

// 일반 평가와 같은 첫 선택만 채점한다. 50개에 모두 답하기 전에는 통과할 수 없다.
function finishCheckpoint(block, record) {
  const attempt = record.attempt;
  if (!attempt || attempt.questions.length !== block.words.length ||
      attempt.questions.some(q => !q.answer)) return;
  record.missed = attempt.questions.filter(q => q.word !== q.answer).map(q => q.word);
  const score = checkpointScore(block, record.missed);
  record.best = Math.max(record.best ?? 0, score);
  record.attempt = null;
}

// 단어 본문 대신 태국어 키만 저장한다. 보기 순서와 마지막에 누른 답도 복구한다.
function packCheckpoint({ best, missed, attempt }) {
  return {
    best,
    missed: missed?.map(word => word.th) ?? null,
    attempt: attempt && {
      index: attempt.index,
      questions: attempt.questions.map(q => ({
        word: q.word.th,
        choices: q.choices.map(choice => choice.th),
        answer: q.answer?.th ?? null,
      })),
    },
  };
}

function restoreAttempt(block, saved, lookup) {
  const { index, questions } = saved ?? {};
  if (!Array.isArray(questions) || questions.length !== block.words.length ||
      !Number.isInteger(index) || index < 0 || index >= questions.length) return null;
  const seen = new Set();
  const restored = [];
  for (const [i, item] of questions.entries()) {
    const word = lookup.get(item?.word);
    if (!word || seen.has(word) || !Array.isArray(item.choices) || item.choices.length !== 4) return null;
    seen.add(word);
    const choices = item.choices.map(th => lookup.get(th));
    if (new Set(choices).size !== 4 || !choices.includes(word) ||
        choices.some(choice => choice?.lesson !== word.lesson)) return null;
    const answer = item.answer === null ? null : lookup.get(item.answer);
    if ((answer !== null && !choices.includes(answer)) ||
        (i < index && !answer) || (i > index && answer)) return null;
    restored.push({ word, askThai: i % 2 === 0, choices, answer });
  }
  return { index, questions: restored };
}

function restoreCheckpoints(completed, saved) {
  const records = blocks.map(() => ({ best: null, missed: null, attempt: null }));
  for (const block of blocks) {
    const entry = saved?.[block.index];
    if (!entry || remainingLessons(block, completed).length) break;
    const record = records[block.index];
    const lookup = new Map(block.words.map(word => [word.th, word]));
    const { best, missed } = entry;
    if (Number.isInteger(best) && best >= 0 && best <= 100 &&
        Number.isInteger(best * block.words.length / 100) &&
        Array.isArray(missed) && missed.every(th => lookup.has(th)) &&
        new Set(missed).size === missed.length && best >= checkpointScore(block, missed)) {
      record.best = best;
      record.missed = missed.map(th => lookup.get(th));
    }
    record.attempt = restoreAttempt(block, entry.attempt, lookup);
    if (!checkpointPassed(record)) break;
  }
  return records;
}
