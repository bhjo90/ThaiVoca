"use strict";

function shuffle(items) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

function alternatives(word, count, excluded = [word]) {
  const pool = lessons[word.lesson].words.filter(item => !excluded.includes(item));
  return shuffle(pool).slice(0, count);
}

function makeTest(words) {
  const questions = shuffle(words).map((word, index) => ({
    word,
    askThai: index % 2 === 0,
    choices: shuffle([word, ...alternatives(word, 3)]),
    answer: null,
  }));
  return { questions, index: 0 };
}

// 유일한 채점 지점. 답을 바꾸거나 두 번 눌러 점수가 바뀌지 않는다.
function answerQuestion(question, choice, mistakes) {
  if (question.answer || !question.choices.includes(choice)) return;
  question.answer = choice;
  if (choice === question.word) mistakes.delete(question.word);
  else mistakes.add(question.word);
}

function makeReview(words) {
  const mixed = shuffle(words);
  const rounds = [];
  // 마지막 판에 한 단어만 남지 않도록 남은 단어를 고르게 나눈다.
  while (mixed.length) {
    const remaining = Math.ceil(mixed.length / 5);
    const targets = mixed.splice(0, Math.ceil(mixed.length / remaining));
    // 오답이 한두 개여도 정답을 바로 알 수 없도록 뜻과 발음 보기를 보충한다.
    const extras = targets.length < 3 ? alternatives(targets[0], 3 - targets.length, targets) : [];
    const choices = targets.concat(extras);
    const ko = shuffle(choices);
    const th = shuffle(choices);
    // 한 행에 정답 세 개가 나란히 놓이는 경우를 피한다.
    targets.forEach((item, j) => {
      if (ko[j] === item && th[j] === item) {
        const next = (j + 1) % th.length;
        [th[j], th[next]] = [th[next], th[j]];
      }
    });
    rounds.push({ columns: { symbol: targets, ko, th }, picks: {}, matched: new Set() });
  }
  return { rounds, index: 0 };
}

function chooseTile(round, column, word) {
  if (round.matched.has(word) || !round.columns[column]?.includes(word)) return;
  const picks = round.picks;
  if (picks[column] === word) delete picks[column];
  else picks[column] = word;
  const { symbol, ko, th } = picks;
  if (!symbol || !ko || !th) return;
  round.picks = {};
  if (symbol !== ko || ko !== th) return false;
  round.matched.add(symbol);
  return true;
}
