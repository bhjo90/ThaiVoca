"use strict";

// 예전 버전에서 열어 둔 카드로 시작해, 한 바퀴 동안 모든 단어를 한 번씩 낸다.
function studyWord(words, round, step = round.done) {
  return words[(round.start + step) % words.length];
}

function studyPool(words, round) {
  const word = studyWord(words, round);
  if (round.done === 0) return lessons[word.lesson].words;
  return Array.from({ length: round.done + 1 }, (_, i) => studyWord(words, round, i));
}

function startStudyQuiz(words, round) {
  if (round.quiz || round.done >= words.length) return;
  const word = studyWord(words, round);
  const others = studyPool(words, round).filter(item => item !== word);
  const options = [word, ...shuffle(others).slice(0, round.done < 2 ? 1 : 2)];
  round.quiz = { choices: shuffle(options).map(item => item.th), wrong: [] };
}

// 학습 기록과 평가 오답 노트를 섞지 않는다.
function tryStudyAnswer(words, round, choice) {
  const quiz = round.quiz;
  if (!quiz || !quiz.choices.includes(choice) || quiz.wrong.includes(choice)) return;
  if (choice !== studyWord(words, round).th) {
    quiz.wrong.push(choice);
    return false;
  }
  if (quiz.wrong.length) round.retried.push(choice);
  round.done++;
  round.quiz = null;
  return true;
}

function restoreStudy(words, saved, position = 0) {
  const validIndex = n => Number.isInteger(n) && n >= 0 && n < words.length;
  const fresh = { start: validIndex(position) ? position : 0, done: 0, retried: [], quiz: null };
  if (!validIndex(saved?.start) || !Number.isInteger(saved.done) ||
      saved.done < 0 || saved.done > words.length) return fresh;

  const round = { ...fresh, start: saved.start, done: saved.done };
  const retried = Array.isArray(saved.retried) ? saved.retried : [];
  for (let i = 0; i < round.done; i++) {
    const word = studyWord(words, round, i);
    if (retried.includes(word.th)) round.retried.push(word.th);
  }
  if (!saved.quiz || round.done === words.length) return round;
  const { choices, wrong } = saved.quiz;
  const pool = studyPool(words, round);
  const target = studyWord(words, round).th;
  if (Array.isArray(choices) && choices.length === (round.done < 2 ? 2 : 3) &&
      new Set(choices).size === choices.length && choices.includes(target) &&
      choices.every(th => pool.some(word => word.th === th))) {
    round.quiz = {
      choices,
      wrong: choices.filter(th => th !== target && Array.isArray(wrong) && wrong.includes(th)),
    };
  }
  return round;
}
