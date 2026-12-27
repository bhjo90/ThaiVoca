const { test } = require("node:test");
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { runInNewContext } = require("node:vm");

const source = ["words.js", "phrases.js", "practice.js", "study.js", "checkpoints.js",
  "activity.js", "dialogues.js", "training.js"]
  .map(name => readFileSync(join(__dirname, "..", name), "utf8")).join("\n");
const {
  lessons, blocks, byThai, restoreStudy, restoreCheckpoints, dialogueScripts, dialogues, drillInfo,
  addToPlan, restorePlan, learnedWords, dueWords, scheduleNext, makeDrill, answerDrill, restoreDrills,
} = runInNewContext(source + `
  const byThai = new Map(lessons.flatMap(lesson => lesson.words).map(word => [word.th, word]));
  ({ lessons, blocks, byThai, restoreStudy, restoreCheckpoints, dialogueScripts, dialogues, drillInfo,
     addToPlan, restorePlan, learnedWords, dueWords, scheduleNext, makeDrill, answerDrill, restoreDrills })
`);

const today = 20801;
const first = lessons[0].words;
const copy = value => JSON.parse(JSON.stringify(value));

function setup() {
  const completed = lessons.map(() => false);
  return {
    rounds: lessons.map(({ words }) => restoreStudy(words)), completed,
    checkpoints: restoreCheckpoints(completed), mistakes: new Set(), drills: {}, plan: {},
  };
}

function unlock(p, index) {
  p.completed.fill(true, 0, index * 5);
  p.checkpoints = restoreCheckpoints(p.completed,
    Array.from({ length: index }, () => ({ best: 100, missed: [] })));
}

test("기존 학습 완료·중간 진도와 오답만 오늘 복습에 넣고 잠긴 항목은 보관한다", () => {
  const p = setup();
  p.rounds[0] = restoreStudy(first, { start: 9, done: 2, retried: [first[0].th] });
  p.completed[1] = true;
  p.completed[50] = true;
  p.mistakes.add(lessons[2].words[3]);
  p.plan = restorePlan(p, null, today);
  assert.equal(learnedWords(p).length, 13);
  assert.equal(Object.keys(p.plan).length, 23);
  const due = dueWords(p, today);
  assert.equal(due.length, 13);
  assert.ok(due.includes(first[9]) && !due.includes(first[1]));
  assert.ok(due.slice(0, 2).every(w => p.plan[w.th].weak));
  const daily = makeDrill("daily", p, today);
  assert.equal(daily.count, 10);
  assert.equal(daily.questions.filter(q => q.askThai).length, 5);
  assert.ok(daily.questions.slice(0, 2).every(q => p.plan[q.target].weak));
  unlock(p, 10);
  p.plan = restorePlan(p, copy(p.plan), today);
  assert.equal(learnedWords(p).length, 510);
  assert.ok(learnedWords(p).includes(lessons[50].words[0]));
});

test("첫 정답부터 1·3·7·14·30일을 적용하고 틀리면 다음 날부터 다시 시작한다", () => {
  const p = setup();
  const word = first[0];
  addToPlan(p.plan, word, false, today);
  let day = today;
  for (const days of [1, 3, 7, 14, 30, 30]) {
    assert.equal(dueWords(p, day).length, 1);
    scheduleNext(p.plan, word, true, day);
    p.plan = restorePlan(p, copy(p.plan), day);
    assert.equal(p.plan[word.th].due, day + days);
    assert.equal(dueWords(p, day + days - 1).length, 0);
    day += days;
  }
  scheduleNext(p.plan, word, false, day);
  assert.equal(p.plan[word.th].due, day + 1);
  assert.equal(p.plan[word.th].step, 0);
  assert.ok(p.plan[word.th].weak);
  scheduleNext(p.plan, word, true, day + 1);
  assert.equal(p.plan[word.th].due, day + 2);
  assert.ok(!p.plan[word.th].weak);
  addToPlan(p.plan, word, true, day + 1);
  assert.equal(dueWords(p, day + 1)[0], word);
});

test("첫 답을 고정하고 오답을 끝에서 반대로 다시 내되 첫 점수와 다음 복습일을 보존한다", () => {
  const p = setup();
  first.forEach(w => addToPlan(p.plan, w, false, today));
  p.drills.daily = makeDrill("daily", p, today);
  const missed = [];
  for (let i = 0; i < 10; i++) {
    const session = p.drills.daily;
    const q = session.questions[i];
    const wrong = i % 3 === 0;
    if (wrong) missed.push(q);
    const choice = wrong ? q.choices.find(th => th !== q.target) : q.target;
    assert.equal(answerDrill("daily", p, choice, today), !wrong);
    assert.equal(answerDrill("daily", p, q.target, today), undefined);
    session.index++;
    p.drills = restoreDrills(p, copy(p.drills));
  }
  const session = p.drills.daily;
  assert.equal(session.questions.length, 14);
  const before = copy(p.plan);
  for (const [i, q] of session.questions.slice(10).entries()) {
    assert.equal(q.target, missed[i].target);
    assert.equal(q.askThai, !missed[i].askThai);
    assert.equal(answerDrill("daily", p, q.target, today), true);
    session.index++;
  }
  assert.deepEqual(copy(p.plan), before);
  assert.equal(makeDrill("daily", p, today), undefined);
  assert.equal(dueWords(p, today + 1).length, 10);
  assert.ok(dueWords(p, today + 1).slice(0, 4).every(w => p.plan[w.th].weak));
  assert.equal(p.mistakes.size, 0);
  assert.equal(p.checkpoints[0].best, null);
  assert.ok(!p.completed.some(Boolean));
});

test("듣기 대상은 현재 열린 강 10개 또는 실제로 배운 범위 최대 10개다", () => {
  const p = setup();
  assert.equal(makeDrill("mixed", p), undefined);
  assert.equal(makeDrill("listen-5", p), undefined);
  assert.equal(makeDrill("listen-50", p), undefined);
  const initial = makeDrill("listen-0", p);
  assert.equal(initial.count, 10);
  assert.equal(new Set(initial.questions.map(q => q.target)).size, 10);
  for (const q of initial.questions) {
    assert.ok(!q.askThai && q.choices.includes(q.target));
    assert.equal(new Set(q.choices).size, 4);
    assert.ok(q.choices.every(th => byThai.get(th).lesson === 0));
  }
  first.slice(2, 5).forEach(word => addToPlan(p.plan, word, false, today));
  addToPlan(p.plan, lessons[50].words[0], true, today);
  const mixed = makeDrill("mixed", p);
  assert.equal(mixed.count, 3);
  assert.ok(mixed.questions.every(q => first.slice(2, 5).includes(byThai.get(q.target))));
  unlock(p, 10);
  assert.equal(makeDrill("listen-50", p).count, 10);
  assert.equal(makeDrill("listen-55", p), undefined);
});


test("20개 묶음마다 대화 2편씩 열리고 모든 대사와 보기에는 성조 표기가 있다", () => {
  const p = setup();
  assert.equal(dialogues.length, 40);
  assert.equal(new Set(dialogues.map(scene => scene.id)).size, dialogues.length);
  for (const [i, block] of blocks.entries()) {
    unlock(p, i);
    assert.equal(dialogues.filter(scene => drillInfo(scene.id, p)).length, 2 * (i + 1));
    const scenes = dialogues.filter(scene => scene.first === block.start + 1);
    assert.equal(scenes.length, 2);
    for (const scene of scenes) {
      const session = makeDrill(scene.id, p);
      assert.equal(session.count, 2);
      const raw = dialogueScripts.find(entry => entry[1] === scene.id);
      for (const [j, { goal, prompt, replies }] of scene.turns.entries()) {
        assert.ok(goal && prompt.ko && prompt.th && prompt.sound, scene.title);
        assert.match(prompt.th, /^[ก-๛]+$/);
        assert.match(prompt.sound, /^[\p{Script=Latin}-]+(?: [\p{Script=Latin}-]+){0,2}$/u, prompt.th);
        assert.equal(prompt.sound.split(" ").length, raw[4 + j][1].split(" ").length);
        assert.ok(!byThai.has(prompt.th) || byThai.get(prompt.th).lesson < block.end);
        const q = session.questions[j];
        assert.equal(q.target, replies[0]);
        assert.equal(q.askThai, true);
        assert.equal(new Set(q.choices).size, 3);
        for (const th of q.choices) {
          const word = byThai.get(th);
          assert.ok(word && word.sound && word.lesson < block.end, scene.title);
          assert.equal(Boolean(word.parts), block.start >= 50);
        }
      }
    }
  }
});

test("새로고침 시 첫 답·힌트·보기 순서를 복구하고 다른 강의 보기와 손상된 기록을 거부한다", () => {
  const p = setup();
  const scene = dialogues[0].id;
  p.drills[scene] = makeDrill(scene, p);
  p.drills["listen-0"] = makeDrill("listen-0", p);
  p.drills[scene].questions[0].hint = true;
  answerDrill(scene, p, p.drills[scene].questions[0].target, today);
  const saved = copy(p.drills);
  assert.deepEqual(copy(restoreDrills(p, saved)), saved);
  const invalid = copy(saved);
  invalid[scene].questions[0].choices[0] = lessons[10].words[0].th;
  invalid["listen-0"].index++;
  invalid["listen-98"] = saved["listen-0"];
  invalid["listen-0"].questions[1].choices.pop();
  invalid.unknown = {};
  assert.deepEqual(Object.keys(restoreDrills(p, invalid)), []);
  assert.deepEqual(Object.keys(restorePlan(p, { [first[0].th]: { due: "soon" } }, today)), []);
});

test("현재 강 듣기와 혼합 듣기는 점수·완료·오답을 바꾸지 않고 배운 항목의 약점만 표시한다", () => {
  const p = setup();
  first.forEach(w => addToPlan(p.plan, w, false, today));
  const word = first[0];
  p.mistakes.add(word);
  const before = copy(p.checkpoints);
  for (const id of ["mixed", "listen-0"]) {
    const session = p.drills[id] = makeDrill(id, p);
    for (const q of session.questions) {
      const choice = q.target === word.th ? q.target : q.choices.find(th => th !== q.target);
      answerDrill(id, p, choice, today);
      session.index++;
    }
  }
  assert.equal(p.mistakes.size, 1);
  assert.ok(p.mistakes.has(word));
  assert.ok(p.completed.every(v => !v));
  assert.deepEqual(copy(p.checkpoints), before);
  assert.ok(first.slice(1).every(w => p.plan[w.th].weak));
});
