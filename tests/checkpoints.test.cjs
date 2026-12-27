const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const source = ["words.js", "phrases.js", "practice.js", "checkpoints.js"]
  .map(name => readFileSync(join(__dirname, "..", name), "utf8")).join("\n");
const {
  lessons, blocks, blockFor, remainingLessons, firstUnpassed, canOpenLesson,
  startCheckpoint, finishCheckpoint, packCheckpoint, restoreCheckpoints, answerQuestion,
} = runInNewContext(source + `
  ({ lessons, blocks, blockFor, remainingLessons, firstUnpassed, canOpenLesson,
     startCheckpoint, finishCheckpoint, packCheckpoint, restoreCheckpoints, answerQuestion })
`);

function setup() {
  const completed = Array(lessons.length).fill(false);
  return { completed, checkpoints: restoreCheckpoints(completed), mistakes: new Set() };
}

function reload(progress) {
  const saved = JSON.parse(JSON.stringify(progress.checkpoints.map(packCheckpoint)));
  progress.checkpoints = restoreCheckpoints(progress.completed, saved);
}

function takeQuiz(progress, block, correct) {
  startCheckpoint(block, progress);
  const record = progress.checkpoints[block.index];
  const { questions } = record.attempt;
  questions.forEach((q, i) => {
    const wrong = q.choices.find(choice => choice !== q.word);
    answerQuestion(q, i < correct ? q.word : wrong, progress.mistakes);
    answerQuestion(q, i < correct ? wrong : q.word, progress.mistakes);
  });
  finishCheckpoint(block, record);
  return record;
}

test("처음에는 1~5강만 열리고 한 강이라도 덜 배웠으면 총정리를 시작할 수 없다", () => {
  const p = setup();
  assert.equal(blocks.length, 20);
  assert.equal(firstUnpassed(p.checkpoints), blocks[0]);
  assert.deepEqual([...remainingLessons(blocks[0], p.completed)], [0, 1, 2, 3, 4]);
  for (const i of [0, 1, 4]) assert.ok(canOpenLesson(i, p.checkpoints));
  for (const i of [-1, 5, 50, 99, 100, "0", null, 0.1]) assert.ok(!canOpenLesson(i, p.checkpoints));
  p.completed.fill(true);
  p.completed[2] = false;
  assert.deepEqual([...remainingLessons(blocks[0], p.completed)], [2]);
  startCheckpoint(blocks[0], p);
  startCheckpoint(blocks[1], p);
  assert.equal(p.checkpoints[0].attempt, null);
  assert.equal(p.checkpoints[1].attempt, null);
});

test("예전 100강 학습과 강별 만점 기록만으로는 어떤 총정리도 통과하지 않는다", () => {
  const p = setup();
  p.completed.fill(true);
  p.scores = Array(100).fill(10);
  reload(p);
  assert.equal(firstUnpassed(p.checkpoints).start, 0);
  assert.equal(canOpenLesson(50, p.checkpoints), false);
  startCheckpoint(blocks[10], p);
  assert.equal(p.checkpoints[10].attempt, null);
  assert.ok(p.completed.every(Boolean));
});

test("각 총정리에는 바로 그 다섯 강의 50개가 한 번씩, 양방향으로 25개씩 나온다", () => {
  const p = setup();
  for (const block of blocks) {
    assert.equal(block.end - block.start, 5);
    assert.equal(blockFor(block.start), block);
    assert.equal(blockFor(block.end - 1), block);
    assert.equal(block.required, 45);
    p.completed.fill(true, block.start, block.end);
    startCheckpoint(block, p);
    const record = p.checkpoints[block.index];
    const { questions } = record.attempt;
    assert.equal(questions.length, 50);
    assert.equal(questions.filter(q => q.askThai).length, 25);
    assert.equal(new Set(questions.map(q => q.word)).size, 50);
    const expected = lessons.slice(block.start, block.end).flatMap(lesson => lesson.words);
    for (const [i, question] of questions.entries()) {
      assert.equal(question.askThai, i % 2 === 0);
      assert.ok(expected.includes(question.word));
      assert.ok(question.choices.includes(question.word));
      assert.equal(question.choices.length, 4);
      assert.equal(new Set(question.choices).size, 4);
      assert.ok(question.choices.every(w => expected.includes(w)));
      answerQuestion(question, question.word, p.mistakes);
    }
    assert.equal(canOpenLesson(block.end, p.checkpoints), false);
    finishCheckpoint(block, record);
    assert.equal(record.best, 100);
    assert.equal(record.attempt, null);
    reload(p);
    assert.equal(canOpenLesson(block.end, p.checkpoints), block.index < 19);
    assert.equal(canOpenLesson(block.end + 5, p.checkpoints), false);
  }
  assert.equal(firstUnpassed(p.checkpoints), undefined);
  assert.equal(canOpenLesson(99, p.checkpoints), true);
  assert.equal(canOpenLesson(100, p.checkpoints), false);
});

test("44개 정답은 88점으로 잠기고 45개는 90점으로 통과한다. 재도전으로 다시 잠기지 않는다", () => {
  const p = setup();
  p.completed.fill(true, 0, 5);
  const first = takeQuiz(p, blocks[0], 44);
  assert.equal(first.best, 88);
  assert.equal(first.missed.length, 6);
  assert.equal(p.mistakes.size, 6);
  reload(p);
  assert.equal(canOpenLesson(5, p.checkpoints), false);
  const second = takeQuiz(p, blocks[0], 45);
  assert.equal(second.best, 90);
  assert.equal(second.missed.length, 5);
  assert.equal(p.mistakes.size, 5);
  reload(p);
  for (let i = 0; i < 10; i++) assert.ok(canOpenLesson(i, p.checkpoints));
  assert.equal(canOpenLesson(10, p.checkpoints), false);
  takeQuiz(p, blocks[0], 0);
  reload(p);
  assert.equal(p.checkpoints[0].best, 90);
  assert.equal(p.checkpoints[0].missed.length, 50);
  assert.ok(canOpenLesson(5, p.checkpoints));
});

test("이전 총정리를 다시 풀어도 다음 범위의 진행 중인 문제와 기록은 유지된다", () => {
  const p = setup();
  p.completed.fill(true, 0, 10);
  takeQuiz(p, blocks[0], 47);
  startCheckpoint(blocks[1], p);
  const current = p.checkpoints[1].attempt;
  answerQuestion(current.questions[0], current.questions[0].word, p.mistakes);
  current.index++;
  const before = JSON.stringify(packCheckpoint(p.checkpoints[1]));
  startCheckpoint(blocks[0], p);
  reload(p);
  assert.ok(p.checkpoints[0].attempt);
  assert.equal(firstUnpassed(p.checkpoints), blocks[1]);
  takeQuiz(p, blocks[0], 44);
  reload(p);
  assert.equal(p.checkpoints[0].best, 94);
  assert.equal(JSON.stringify(packCheckpoint(p.checkpoints[1])), before);
  assert.ok(canOpenLesson(9, p.checkpoints));
  assert.ok(!canOpenLesson(10, p.checkpoints));
});

test("풀던 50문제와 보기 순서, 첫 오답을 복구하고 49개 정답만으로는 통과할 수 없다", () => {
  const p = setup();
  p.completed.fill(true, 0, 5);
  startCheckpoint(blocks[0], p);
  const record = p.checkpoints[0];
  const quiz = record.attempt;
  const first = quiz.questions[0];
  answerQuestion(first, first.choices.find(w => w !== first.word), p.mistakes);
  for (let i = 1; i < 49; i++) {
    quiz.index = i;
    answerQuestion(quiz.questions[i], quiz.questions[i].word, p.mistakes);
  }
  quiz.index = 49;
  const before = JSON.stringify(packCheckpoint(record));
  finishCheckpoint(blocks[0], record);
  assert.equal(record.best, null);
  reload(p);
  startCheckpoint(blocks[0], p);
  const restored = p.checkpoints[0];
  assert.equal(JSON.stringify(packCheckpoint(restored)), before);
  const { questions } = restored.attempt;
  answerQuestion(questions[0], questions[0].word, p.mistakes);
  assert.notEqual(questions[0].answer, questions[0].word);
  answerQuestion(questions[49], questions[49].word, p.mistakes);
  reload(p);
  assert.equal(canOpenLesson(5, p.checkpoints), false);
  finishCheckpoint(blocks[0], p.checkpoints[0]);
  assert.equal(p.checkpoints[0].best, 98);
});

test("순서가 잘못되거나 손상된 총정리 기록으로 다음 강을 열지 않는다", () => {
  const p = setup();
  p.completed.fill(true);
  const empty = { best: null, missed: null, attempt: null };
  const ok = { ...empty, best: 100, missed: [] };
  for (const entry of [
    empty, { ...ok, best: 101 }, { ...ok, best: "100" }, { ...ok, best: 99 },
    { ...ok, missed: ["not-a-word"] }, { ...ok, missed: [lessons[5].words[0].th] },
  ]) {
    const records = restoreCheckpoints(p.completed, [entry, ok]);
    assert.equal(firstUnpassed(records), blocks[0]);
    assert.equal(records[1].best, null);
  }
  startCheckpoint(blocks[0], p);
  const record = p.checkpoints[0];
  for (const damage of [
    a => { a.index = 5; },
    a => { a.questions.pop(); },
    a => { a.questions[9] = a.questions[8]; },
    a => { a.questions[1].choices = []; },
    a => { a.questions[0].answer = "unknown"; },
    a => { a.questions[1].answer = a.questions[1].word; },
  ]) {
    const saved = packCheckpoint(record);
    damage(saved.attempt);
    assert.equal(restoreCheckpoints(p.completed, [saved])[0].attempt, null);
  }
});
