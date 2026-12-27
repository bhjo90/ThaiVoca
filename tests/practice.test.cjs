const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

// 브라우저에서 직접 읽는 스크립트를 같은 전역 환경에서 검사한다.
const source = ["words.js", "phrases.js", "practice.js", "study.js"]
  .map(name => readFileSync(join(__dirname, "..", name), "utf8")).join("\n");
const {
  lessons, makeReview, chooseTile, makeTest, answerQuestion,
  studyWord, startStudyQuiz, tryStudyAnswer, restoreStudy,
} = runInNewContext(source + `
  ({ lessons, makeReview, chooseTile, makeTest, answerQuestion,
     studyWord, startStudyQuiz, tryStudyAnswer, restoreStudy })
`);
const words = lessons.flatMap(lesson => lesson.words);

test("100강의 1,000개 항목은 심볼, 한국어, 태국어로 각각 구분할 수 있다", () => {
  assert.equal(lessons.length, 100);
  for (const [lesson, group] of lessons.entries()) {
    assert.equal(group.words.length, 10);
    assert.ok(group.words.every(word => word.lesson === lesson));
  }
  for (const key of ["symbol", "ko", "th"]) {
    const normalized = words.map(word => word[key].normalize("NFKC").replace(/[\uFE0E\uFE0F]/g, ""));
    assert.equal(new Set(normalized).size, 1000, key);
  }
  for (const word of words) {
    assert.ok(word.symbol);
    assert.match(word.ko, /[가-힣]/);
    assert.match(word.th, /^[ก-๛]+$/);
    assert.match(word.sound, /^[\p{Script=Latin}-]+(?: [\p{Script=Latin}-]+){0,2}$/u);
  }
});

test("51~100강은 2~3단어로 구성하고 전체 표기와 단어별 발음을 일치시킨다", () => {
  const basics = words.slice(0, 500);
  assert.ok(basics.every(word => !word.parts));
  const readings = new Map(basics.map(word => [word.th, word.sound]));
  for (const { th, sound, parts } of words.slice(500)) {
    assert.ok(parts.length === 2 || parts.length === 3, th);
    assert.equal(th, parts.map(part => part.th).join(""));
    assert.equal(sound, parts.map(part => part.sound).join(" "));
    for (const part of parts) {
      assert.match(part.th, /^[ก-๛]+$/);
      assert.match(part.sound, /^\p{Script=Latin}+(?:-\p{Script=Latin}+)*$/u, part.th);
      if (readings.has(part.th)) assert.equal(part.sound, readings.get(part.th), part.th);
      readings.set(part.th, part.sound);
    }
  }
  assert.equal(lessons[50].words[0].th, "สบายดีไหม");
  assert.equal(lessons[50].words[0].sound, "sà-baai dii mǎi");
  assert.equal(lessons.at(-1).words.at(-1).th, "ทำได้แล้ว");
});

test("단어와 표현이 섞인 오답을 복습해도 해당 강에서만 평가 보기를 뽑는다", () => {
  const mixed = [words[0], words[499], words[500], words[721], words.at(-1)];
  const { rounds } = makeReview(mixed);
  const board = rounds[0];
  for (const word of mixed) {
    chooseTile(board, "symbol", word);
    chooseTile(board, "ko", word);
    assert.equal(chooseTile(board, "th", word), true);
  }
  assert.equal(board.matched.size, mixed.length);
  for (const { word, choices } of makeTest(mixed).questions) {
    assert.ok(choices.every(choice => choice.lesson === word.lesson));
  }
});

test("각 강의 평가는 단어당 1회, 방향별 5문제, 중복 없는 보기 4개를 낸다", () => {
  for (const group of lessons) {
    const { questions } = makeTest(group.words);
    assert.equal(questions.length, 10);
    assert.equal(new Set(questions.map(q => q.word)).size, 10);
    assert.equal(questions.filter(q => q.askThai).length, 5);
    for (const { choices, word } of questions) {
      assert.ok(choices.includes(word));
      assert.equal(choices.length, 4);
      assert.equal(new Set(choices).size, 4);
      assert.ok(choices.every(choice => group.words.includes(choice)));
    }
  }
});

test("첫 선택만 채점하고 오답만 재평가한 뒤 맞힌 단어만 지운다", () => {
  const mistakes = new Set();
  const { questions } = makeTest(words.slice(0, 10));
  for (const q of questions.slice(0, 2)) {
    const wrong = q.choices.find(w => w !== q.word);
    answerQuestion(q, wrong, mistakes);
    answerQuestion(q, q.word, mistakes);
    assert.equal(q.answer, wrong);
  }
  assert.equal(mistakes.size, 2);
  const retry = makeTest([...mistakes]).questions;
  assert.equal(retry.length, 2);
  assert.ok(retry.every(q => mistakes.has(q.word) && q.choices.length === 4));
  answerQuestion(retry[0], retry[0].word, mistakes);
  assert.equal(mistakes.size, 1);
  assert.ok(mistakes.has(retry[1].word));
});

test("세 칸을 어떤 순서로 눌러도 같은 단어일 때만 잠긴다", () => {
  const round = makeReview(words.slice(0, 10)).rounds[0];
  const [a, b] = round.columns.symbol;
  chooseTile(round, "ko", a);
  chooseTile(round, "ko", a);
  assert.equal(Object.keys(round.picks).length, 0);
  chooseTile(round, "th", b);
  chooseTile(round, "th", a);
  chooseTile(round, "ko", a);
  assert.equal(chooseTile(round, "symbol", b), false);
  assert.equal(round.matched.size, 0);
  assert.equal(Object.keys(round.picks).length, 0);
  chooseTile(round, "ko", a);
  chooseTile(round, "symbol", a);
  assert.equal(chooseTile(round, "th", a), true);
  assert.ok(round.matched.has(a));
  chooseTile(round, "th", a);
  assert.equal(Object.keys(round.picks).length, 0);
});

test("1~1,000개 오답 복습은 각 목표를 한 번만 내고 작은 판에도 보기를 채운다", () => {
  for (let n = 1; n <= words.length; n++) {
    const targets = words.slice(0, n);
    const { rounds } = makeReview(targets);
    assert.equal(rounds.length, Math.ceil(n / 5));
    const seen = new Set();
    for (const round of rounds) {
      const { symbol, ko, th } = round.columns;
      assert.ok(symbol.length <= 5 && symbol.length >= Math.min(n, 3));
      assert.equal(new Set(ko).size, Math.max(symbol.length, 3));
      assert.equal(new Set(th).size, Math.max(symbol.length, 3));
      for (const [i, word] of symbol.entries()) {
        assert.ok(targets.includes(word) && !seen.has(word));
        assert.ok(ko[i] !== word || th[i] !== word);
        chooseTile(round, "symbol", word);
        chooseTile(round, "th", word);
        assert.equal(chooseTile(round, "ko", word), true);
        seen.add(word);
      }
      assert.equal(round.matched.size, symbol.length);
    }
    assert.equal(seen.size, n);
  }
});

test("100강 모두 매 카드 직후 같은 항목을 내고 두 번째부터 앞서 본 보기만 섞는다", () => {
  for (const { words } of lessons) {
    const round = restoreStudy(words);
    for (let i = 0; i < words.length; i++) {
      assert.equal(round.done, i);
      assert.equal(round.quiz, null);
      const target = studyWord(words, round);
      assert.equal(target, words[i]);
      startStudyQuiz(words, round);
      const { choices } = round.quiz;
      assert.equal(choices.length, i < 2 ? 2 : 3);
      assert.equal(new Set(choices).size, choices.length);
      assert.ok(choices.includes(target.th));
      assert.ok(choices.every(th => (i ? words.slice(0, i + 1) : words).some(w => w.th === th)));
      assert.equal(tryStudyAnswer(words, round, target.th), true);
      assert.equal(tryStudyAnswer(words, round, target.th), undefined);
    }
    assert.equal(round.done, 10);
    assert.equal(round.retried.length, 0);
    startStudyQuiz(words, round);
    assert.equal(round.quiz, null);
  }
});

test("오답을 다시 누르거나 새로고침해도 정답을 맞힐 때까지 같은 문제를 유지한다", () => {
  const { words } = lessons[12];
  let round = restoreStudy(words, { start: 0, done: 4 });
  const target = studyWord(words, round);
  startStudyQuiz(words, round);
  const before = [...round.quiz.choices];
  const others = before.filter(th => th !== target.th);
  for (const wrong of others) {
    assert.equal(tryStudyAnswer(words, round, wrong), false);
    assert.equal(tryStudyAnswer(words, round, wrong), undefined);
    assert.equal(round.done, 4);
    round = restoreStudy(words, JSON.parse(JSON.stringify(round)));
    startStudyQuiz(words, round);
    assert.deepEqual([...round.quiz.choices], before);
    assert.ok(round.quiz.wrong.includes(wrong));
    assert.equal(studyWord(words, round), target);
  }
  assert.equal(tryStudyAnswer(words, round, target.th), true);
  assert.equal(round.done, 5);
  assert.equal(round.quiz, null);
  assert.deepEqual([...round.retried], [target.th]);
});

test("기존 카드 위치에서 시작해 앞뒤로 빠짐없이 열 단어를 낸다", () => {
  const { words } = lessons[0];
  for (let start = 0; start < words.length; start++) {
    let round = restoreStudy(words, undefined, start);
    const seen = new Set();
    for (let i = 0; i < 10; i++) {
      const target = studyWord(words, round);
      assert.equal(target, words[(i + start) % 10]);
      startStudyQuiz(words, round);
      tryStudyAnswer(words, round, target.th);
      seen.add(target);
      round = restoreStudy(words, JSON.parse(JSON.stringify(round)));
    }
    assert.equal(seen.size, 10);
    assert.equal(round.done, 10);
  }
});

test("잘못된 저장값은 버리고, 한 단어만 남은 경우에도 보기는 두 개다", () => {
  const one = [words[0]];
  const fresh = restoreStudy(one, { start: -99, done: 1234, retried: ["x"] }, "x");
  assert.equal(studyWord(one, fresh), one[0]);
  startStudyQuiz(one, fresh);
  assert.equal(fresh.quiz.choices.length, 2);
  assert.ok(fresh.quiz.choices.includes(one[0].th));
  const bad = restoreStudy(one, {
    start: 0, done: 0, retried: [one[0].th], quiz: { choices: [one[0].th, "unknown"] },
  });
  assert.equal(bad.quiz, null);
  assert.equal(bad.retried.length, 0);
});
