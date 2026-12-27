const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

// 브라우저에서 직접 읽는 두 스크립트를 같은 전역 환경에서 검사한다.
const source = ["words.js", "practice.js"]
  .map(name => readFileSync(join(__dirname, "..", name), "utf8")).join("\n");
const { lessons, makeReview, chooseTile, makeTest, answerQuestion } =
  runInNewContext(source + "\n({ lessons, makeReview, chooseTile, makeTest, answerQuestion })");
const words = lessons.flatMap(lesson => lesson.words);

test("생활 단어 100개는 심볼, 한국어, 태국어로 각각 구분할 수 있다", () => {
  assert.equal(lessons.length, 10);
  for (const group of lessons) assert.equal(group.words.length, 10);
  for (const key of ["symbol", "ko", "th"]) {
    assert.equal(new Set(words.map(word => word[key])).size, 100, key);
  }
  for (const word of words) {
    assert.ok(word.symbol);
    assert.match(word.ko, /[가-힣]/);
    assert.match(word.th, /^[ก-๛]+$/);
    assert.match(word.sound, /^[\p{Script=Latin}-]+$/u);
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

test("1~100개 오답 복습은 각 목표를 한 번만 내고 작은 판에도 보기를 채운다", () => {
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
