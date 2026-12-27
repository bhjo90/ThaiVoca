"use strict";

const $ = selector => document.querySelector(selector);
const panel = $("#panel");
const picker = $("#lesson");
const notebook = $("#notebook");
const key = "thaivoca.progress.v1";
const allWords = lessons.flatMap(lesson => lesson.words);
const byThai = new Map(allWords.map(word => [word.th, word]));

function loadProgress() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {
    $("#storage-notice").hidden = false;
  }
  const valid = (n, max) => Number.isInteger(n) && n >= 0 && n < max;
  const wrong = Array.isArray(saved?.wrong) ? saved.wrong : [];
  const rounds = lessons.map(({ words }, i) =>
    restoreStudy(words, saved?.rounds?.[i], saved?.positions?.[i]));
  const completed = lessons.map(({ words }, i) =>
    saved?.completed?.[i] === true || rounds[i].done === words.length);
  const data = {
    lesson: valid(saved?.lesson, lessons.length) ? saved.lesson : 0,
    rounds, completed,
    checkpoints: restoreCheckpoints(completed, saved?.checkpoints),
    checking: saved?.checking === true,
    autoListen: saved?.autoListen !== false,
    scores: lessons.map(({ words }, i) =>
      valid(saved?.scores?.[i], words.length + 1) ? saved.scores[i] : null),
    mistakes: new Set(allWords.filter(word => wrong.includes(word.th))),
  };
  data.plan = restorePlan(data, saved?.plan);
  data.drills = restoreDrills(data, saved?.drills);
  const completedScenes = Array.isArray(saved?.conversations) ? saved.conversations : [];
  data.conversations = new Set(dialogues.filter(scene => completedScenes.includes(scene.id)).map(scene => scene.id));
  const screen = saved?.training;
  if (typeof screen === "string" && (["home", "listen", "talk"].includes(screen) || Object.hasOwn(data.drills, screen))) {
    data.training = screen;
  }
  return data;
}

const progress = loadProgress();
const { mistakes } = progress;
let mode;
let words;
let round;
let lockNotice = "";
let lookBack = 0;
let nextCardTimer;
let reviewingMistakes = false;
let review;
let test;

function availableMistakes() {
  const limit = firstUnpassed(progress.checkpoints)?.end ?? lessons.length;
  return [...mistakes].filter(word => word.lesson < limit);
}

function currentBlock() {
  return blockFor(progress.lesson);
}

function currentCheckpoint() {
  return progress.checkpoints[currentBlock().index];
}

function save() {
  $("#mistake-count").textContent = availableMistakes().length;
  const { lesson, rounds, completed, scores, autoListen, plan, drills } = progress;
  try {
    const wrong = [...mistakes].map(word => word.th);
    const checkpoints = progress.checkpoints.map(packCheckpoint);
    localStorage.setItem(key, JSON.stringify({
      lesson, rounds, completed, scores, wrong, autoListen, checkpoints, checking: mode === "checkpoint",
      plan, drills, conversations: [...progress.conversations],
      training: mode === "train" ? (trainingPage === "result" ? "home" : trainingPage) : undefined,
    }));
  } catch {
    $("#storage-notice").hidden = false;
  }
}

// 공유한 강의 링크로 열어도, 이후 다른 강에서 새로고침하면 그 강을 이어 간다.
function linkedLesson() {
  const match = /^#lesson-([1-9]\d*)$/.exec(location.hash);
  return match && Number(match[1]) <= lessons.length ? Number(match[1]) - 1 : null;
}

function selectGroup(lesson, missed = null, start = "learn") {
  if (!Number.isInteger(lesson) || lesson < 0 || lesson >= lessons.length) return;
  lockNotice = "";
  if (!canOpenLesson(lesson, progress.checkpoints)) {
    const block = firstUnpassed(progress.checkpoints);
    lockNotice = `${lesson + 1}강은 아직 잠겨 있어요. 먼저 ${block.label} 총정리를 통과하세요.`;
    lesson = remainingLessons(block, progress.completed)[0] ?? block.end - 1;
    missed = null;
    start = "checkpoint";
  }
  if (missed && (!missed.length || missed.some(word => !canOpenLesson(word.lesson, progress.checkpoints)))) return;
  const linked = linkedLesson();
  if (linked !== null && linked !== lesson) history.replaceState(null, "", `#lesson-${lesson + 1}`);
  progress.lesson = lesson;
  reviewingMistakes = Boolean(missed);
  words = missed ?? lessons[lesson].words;
  round = reviewingMistakes ? restoreStudy(words) : progress.rounds[lesson];
  lookBack = 0;
  mode = start;
  review = test = null;
  save();
  render();
  window.scrollTo(0, 0);
}

function showProgress(current, total = words.length, label = "", amount = current) {
  $("#count").textContent = `${label}${current} / ${total}`;
  $("#progress").style.setProperty("--done", `${amount * 100 / total}%`);
}

function thai(word) {
  const long = word.sound.length > 18 || word.th.length > 10;
  return `<span class="thai${long ? " long" : ""}"><span lang="th">${word.th}</span><span class="sound" lang="en">${word.sound}</span></span>`;
}

function symbol(word) {
  const compact = Array.from(word.symbol.replace(/[\uFE0F\uFE0E]/g, "")).length > 1 && !word.symbol.includes("\u200d");
  return `<span class="glyph${compact ? " pair" : ""}">${word.symbol}</span>`;
}

function korean(word) {
  return `<span class="korean"><span aria-hidden="true">${symbol(word)}</span> ${word.ko}</span>`;
}

function listenButton(word, compact = false, label = word.ko) {
  return `<button type="button" class="listen${compact ? " compact" : ""}" data-say="${word.th}"
      aria-label="${label} 태국어 발음 듣기">
      <svg class="icon" aria-hidden="true"><use href="#speaker"/></svg>${compact ? "" : "듣기"}</button>`;
}

function button(action, label, type = "", disabled = false) {
  return `<button type="button" class="btn ${type}" data-action="${action}" ${disabled ? "disabled" : ""}>${label}</button>`;
}

function lessonButton(lesson, label, type = "btn primary") {
  return `<button type="button" class="${type}" data-lesson="${lesson}">${label}</button>`;
}

function continueButton() {
  const block = currentBlock();
  const record = currentCheckpoint();
  if (!checkpointPassed(record)) {
    const remaining = remainingLessons(block, progress.completed);
    if (!remaining.length) return button("checkpoint", `${block.label} 총정리`, "primary");
    const next = remaining.find(i => i >= progress.lesson) ?? remaining[0];
    if (next !== progress.lesson + 1) return lessonButton(next, `${next + 1}강 학습`);
  }
  if (progress.lesson === lessons.length - 1) return button("checkpoint", "완주 기록", "primary");
  return button("next-lesson", "다음 강", "primary");
}

function listenByWord(parts) {
  if (!parts) return "";
  return `
    <details class="guide parts">
      <summary>단어별 듣기 · ${parts.length}개</summary>
      <div class="part-buttons">
        ${parts.map(part => `
          <button type="button" data-say="${part.th}">${thai(part)}</button>
        `).join("")}
      </div>
    </details>`;
}

function learn() {
  if (round.done === words.length) return studyResults();
  if (round.quiz) return studyQuestion();
  const step = round.done - lookBack;
  const word = studyWord(words, round, step);
  const label = word.parts ? "표현 " : "단어 ";
  showProgress(step + 1, words.length, lookBack ? "이전 " : label, step + .5);
  panel.innerHTML = `
    <article class="flash surface" aria-live="polite">
      <div class="symbol" aria-hidden="true">${symbol(word)}</div>
      <h2>${word.ko}</h2>
      <div class="divider"></div>
      ${thai(word)}
      <div class="sound-controls">
        ${listenButton(word)}
        <button type="button" id="auto-listen" role="switch" aria-checked="${progress.autoListen}"
                data-action="auto-listen">자동 듣기 <span aria-hidden="true"></span></button>
      </div>
      <p id="voice-note" class="note" role="status"></p>
      ${word.note ? `<p class="note">${word.note}</p>` : ""}
    </article>
    <div class="actions">
      ${button("previous", "이전", "", step === 0)}
      ${lookBack ? button("next", "다음 카드", "primary") : button("quiz", "퀴즈 풀기", "primary")}
    </div>
    ${listenByWord(word.parts)}
    <details class="guide">
      <summary>영문 발음 읽는 법</summary>
      ${word.parts ? "<p>영문 발음에서 띄어쓰기는 단어를, 붙임표(-)는 한 단어 안의 음절을 구분합니다.</p>" : ""}
      <p>성조는 모음 위에 표시합니다.</p>
      <dl>
        <div><dt>a</dt><dd>평평하게</dd></div>
        <div><dt>à</dt><dd>낮게</dd></div>
        <div><dt>â</dt><dd>내리기</dd></div>
        <div><dt>á</dt><dd>높게</dd></div>
        <div><dt>ǎ</dt><dd>올리기</dd></div>
      </dl>
      <p>aa, ii, uu, ee, oo는 길게 읽습니다. ae는 ‘애’, ue는 ‘으’, oe는 ‘어’에 가깝습니다. aw는 입을 둥글게 벌려 ‘어’와 ‘오’ 사이로, aaw는 더 길게 읽습니다. ph, th, kh는 ‘ㅍ, ㅌ, ㅋ’처럼 숨을 내보냅니다.</p>
    </details>`;
  if (progress.autoListen && !document.hidden && !notebook.open && !$("#calendar").open) speak(word.th, true);
}

function match() {
  review ??= makeReview(words);
  const round = review.rounds[review.index];
  const columns = [
    ["symbol", "심볼", symbol],
    ["ko", "한국어", word => word.ko],
    ["th", "태국어", thai],
  ];
  panel.innerHTML = `
    <p class="instruction">같은 뜻을 한 칸씩 골라 세 개를 맞추세요.</p>
    <div class="board" style="--rows: ${round.columns.th.length}">
      ${columns.map(([key, label, format]) => `
        <div class="column ${key}" role="group" aria-label="${label}">
          <div class="label">${label}</div>
          ${round.columns[key].map((word, i) => `
            <button type="button" class="tile" data-column="${key}" data-index="${i}">${format(word)}</button>
          `).join("")}
        </div>`).join("")}
    </div>
    <div class="round-end">
      <p class="feedback" role="status" id="match-feedback"></p>
      <div id="continue"></div>
    </div>`;
  updateMatch(round);
}

function updateMatch(round, correct) {
  const completed = review.rounds.reduce((sum, r) => sum + r.matched.size, 0);
  showProgress(completed);
  panel.querySelectorAll(".tile").forEach(tile => {
    const { column, index } = tile.dataset;
    const word = round.columns[column][index];
    tile.disabled = round.matched.has(word);
    tile.setAttribute("aria-pressed", round.picks[column] === word);
  });
  const message = $("#match-feedback");
  const done = round.matched.size === round.columns.symbol.length;
  message.className = "feedback";
  if (done) {
    const last = review.index === review.rounds.length - 1;
    message.textContent = last ? "복습을 마쳤어요." : "모두 맞혔어요.";
    $("#continue").innerHTML = last
      ? button("test", "평가하기", "primary")
      : button("round", "다음 판", "primary");
  } else if (correct === false) {
    message.classList.add("error");
    message.textContent = "짝이 달라요. 세 칸을 다시 골라 보세요.";
  } else if (correct) {
    message.textContent = "맞았어요!";
  } else {
    const selected = Object.keys(round.picks).length;
    message.textContent = selected ? `${3 - selected}칸 더 고르세요.` : "";
  }
}

function score() {
  return test.questions.filter(q => q.answer === q.word).length;
}

function missedWords() {
  return test.questions.filter(q => q.answer !== q.word).map(q => q.word);
}

// 학습과 평가에서 같은 보기를 쓰되, 재도전과 정식 채점은 별도로 처리한다.
function choicePanel(question, action) {
  const { word, askThai, answer } = question;
  return `
    <p class="instruction">${askThai ? "알맞은 태국어를 고르세요." : "한국어 뜻을 고르세요."}</p>
    <div class="prompt surface">
      ${askThai ? korean(word) : thai(word)}
      ${!askThai || answer ? listenButton(word, true, "문제의") : ""}
    </div>
    ${answerChoices(question, action)}`;
}

function answerChoices({ word, askThai, choices, answer, wrong = [], study = false }, action) {
  const attribute = action ?? (study ? "study" : "choice");
  return `<div class="choices">
      ${choices.map((choice, i) => {
        const right = answer && choice === word;
        const incorrect = wrong.includes(choice.th) || (!right && choice === answer);
        return `<button type="button" data-${attribute}="${i}" ${answer || incorrect ? "disabled" : ""}
            class="choice ${right ? "right" : incorrect ? "wrong" : ""}">
            <span class="ordinal">${i + 1}</span>
            ${askThai ? thai(choice) : korean(choice)}
            ${right || incorrect ? `<span class="mark" aria-label="${right ? "정답" : "오답"}">${right ? "✓" : "×"}</span>` : ""}
          </button>`;
      }).join("")}
    </div>`;
}

function studyQuestion() {
  const word = studyWord(words, round);
  const { choices, wrong } = round.quiz;
  showProgress(round.done + 1, words.length, "퀴즈 ", round.done + .75);
  panel.innerHTML = choicePanel({
    word, askThai: round.done % 2 === 0, choices: choices.map(th => byThai.get(th)), wrong, study: true,
  }) + `<p class="study-feedback feedback error" role="status">${wrong.length ? "다시 골라 보세요." : ""}</p>`;
}

function studyAnswer(index) {
  const quiz = round.quiz;
  if (!quiz) return;
  const word = studyWord(words, round);
  const correct = tryStudyAnswer(words, round, quiz.choices[index]);
  if (correct === undefined) return;
  if (!reviewingMistakes && correct) addToPlan(progress.plan, word, quiz.wrong.length > 0);
  if (!reviewingMistakes && round.done === words.length) progress.completed[progress.lesson] = true;
  save();

  const selected = panel.querySelector(`[data-study="${index}"]`);
  selected.disabled = true;
  selected.classList.add(correct ? "right" : "wrong");
  selected.insertAdjacentHTML("beforeend", `<span class="mark" aria-hidden="true">${correct ? "✓" : "×"}</span>`);
  const feedback = $(".study-feedback");
  if (!correct) {
    feedback.textContent = "다시 골라 보세요.";
    return;
  }

  panel.querySelectorAll("[data-study]").forEach(choice => { choice.disabled = true; });
  feedback.classList.remove("error");
  feedback.textContent = "정답이에요!";
  showProgress(round.done, words.length, "퀴즈 ");
  // 먼저 다음 카드까지 저장해 화면 전환 중 새로고침해도 같은 문제를 반복하지 않는다.
  nextCardTimer = setTimeout(() => {
    render();
    window.scrollTo(0, 0);
  }, 950);
}

function studyResults() {
  const retried = round.retried.map(th => byThai.get(th));
  const completed = progress.completed.filter(Boolean).length;
  const block = currentBlock();
  const remaining = remainingLessons(block, progress.completed).length;
  const hint = remaining
    ? `${block.label} 총정리까지 ${remaining}강 남았어요.`
    : `총정리에서 ${passMark}점 이상을 받으면 통과해요.`;
  showProgress(words.length);
  panel.innerHTML = `
    <div class="results surface">
      <h2>${words.length}개 학습 완료</h2>
      <p class="study-stats">첫 시도에 ${words.length - retried.length}개 · 다시 풀어 ${retried.length}개</p>
      ${reviewingMistakes ? "" : `<p class="total">전체 ${lessons.length}강 중 ${completed}강 완료</p>`}
      ${!reviewingMistakes && !checkpointPassed(currentCheckpoint()) ? `<p class="block-hint">${hint}</p>` : ""}
    </div>
    <div class="actions">
      ${button("review", "짝 맞추기")}
      ${reviewingMistakes ? button("test", "평가하기", "primary") : continueButton()}
    </div>
    <button type="button" class="restart" data-action="restart">이 라운드 다시 학습</button>
    ${retried.length ? `<h3 class="retry-title">다시 푼 항목</h3>${wordList(retried)}` : ""}`;
}

function activeTest() {
  return mode === "checkpoint" ? currentCheckpoint().attempt : test;
}

function testQuestion() {
  if (mode === "test") test ??= makeTest(words);
  const { questions, index } = activeTest();
  const question = questions[index];
  if (!question) return results();
  const { word, choices, answer } = question;
  const correct = word === answer;
  const last = index === questions.length - 1;
  showProgress(index + 1, questions.length);
  panel.innerHTML = choicePanel(question) + `
    <div class="answer-row" role="status">
      ${answer ? `<span class="feedback ${correct ? "" : "error"}">
        ${correct ? "정답이에요!" : `정답은 ${choices.indexOf(word) + 1}번이에요.`}
        </span>${button("advance", last ? "결과 보기" : "다음 문제", "primary")}` : ""}
    </div>`;
}

function answer(index) {
  const session = activeTest();
  const question = session?.questions[session.index];
  if (!question || question.answer || !question.choices[index]) return;
  answerQuestion(question, question.choices[index], mistakes);
  if (question.answer !== question.word) addToPlan(progress.plan, question.word, true);
  if (mode === "test" && !reviewingMistakes && test.index === words.length - 1) {
    progress.scores[progress.lesson] = score();
  }
  save();
  testQuestion();
}

function advanceQuestion() {
  const session = activeTest();
  if (!session?.questions[session.index]?.answer) return;
  lockNotice = "";
  if (mode === "checkpoint" && session.index === session.questions.length - 1) {
    finishCheckpoint(currentBlock(), currentCheckpoint());
  } else {
    session.index++;
  }
  if (mode === "checkpoint") save();
  render();
}

function wordList(items) {
  return `<ul class="word-list">${items.map(word => `
    <li>${korean(word)}${thai(word)}${listenButton(word, true)}</li>`).join("")}</ul>`;
}

function results() {
  const missed = missedWords();
  showProgress(words.length);
  panel.innerHTML = `
    <div class="results surface">
      <h2>${reviewingMistakes ? "오답 재평가" : "평가 결과"}</h2>
      <p class="score"><strong>${score()}</strong> / ${words.length}</p>
      <p>${missed.length ? `${missed.length}개를 오답 노트에 남겼어요.` : "모두 맞혔어요!"}</p>
    </div>
    <div class="actions">
      ${button("test", "다시 평가")}
      ${missed.length
        ? button("missed", "오답 복습", "primary")
        : reviewingMistakes ? button("learn", "학습으로", "primary") : continueButton()}
    </div>
    ${missed.length && !reviewingMistakes && !remainingLessons(currentBlock(), progress.completed).length
      ? button("checkpoint", "총정리로 이동", "restart") : ""}
    ${missed.length ? wordList(missed) : ""}`;
}

function checkpointView() {
  const block = currentBlock();
  const record = currentCheckpoint();
  if (record.attempt) return testQuestion();
  if (record.missed) return checkpointResults(block, record);

  const missing = remainingLessons(block, progress.completed);
  const size = block.end - block.start;
  const next = blocks[block.index + 1];
  showProgress(size - missing.length, size, "학습 ");
  panel.innerHTML = `
    <div class="results surface checkpoint">
      <h2>${block.label} 총정리</h2>
      <p class="target">${block.words.length}문제 중 <strong>${block.required}개 이상</strong> 정답</p>
      <p>한국어 ↔ 태국어 4지선다 · 첫 선택만 채점</p>
      <p class="block-hint">${passMark}점 이상이면 ${next ? `${next.label}이 열려요.` : "100강을 완주해요."}</p>
    </div>
    ${missing.length ? `
      <p class="checkpoint-tip">다섯 강을 모두 마치면 총정리를 시작할 수 있어요.</p>
      <div class="lesson-list">
        ${lessons.slice(block.start, block.end).map(({ title }, offset) => {
          const i = block.start + offset;
          const done = progress.completed[i];
          const state = done ? "✓ 완료" : (progress.rounds[i].done || progress.rounds[i].quiz) ? "이어서" : "학습";
          return lessonButton(i, `<span>${i + 1}강 · ${title}</span><span>${state}</span>`, "lesson-item");
        }).join("")}
      </div>` : `
      <div class="actions">${button("start-checkpoint", "총정리 시작", "primary")}</div>
      <p class="checkpoint-tip">중간에 멈춰도 총정리 탭에서 이어 풀 수 있어요.</p>`}`;
}

function checkpointResults(block, record) {
  const { best, missed } = record;
  const total = block.words.length;
  const correct = total - missed.length;
  const points = checkpointScore(block, missed);
  const next = blocks[block.index + 1];
  const passed = checkpointPassed(record);
  let title, feedback;
  if (points >= passMark) {
    title = next ? "총정리 통과" : "100강 완주";
    feedback = `최고 ${best}점 · 통과 기준 ${passMark}점`;
  } else if (passed) {
    title = "다시 푼 결과";
    feedback = `최고 ${best}점으로 통과 기록이 유지돼요.`;
  } else {
    title = "다시 도전해 보세요";
    feedback = `${block.required - correct}개 더 맞히면 ${passMark}점으로 통과해요.`;
  }
  showProgress(total, total);
  panel.innerHTML = `
    <div class="results surface checkpoint">
      <h2>${title}</h2>
      <p class="score"><strong>${points}</strong>점</p>
      <p>${block.label} · ${total}문제 중 ${correct}개 정답</p>
      <p class="block-hint">${feedback}</p>
    </div>
    <div class="actions">
      ${missed.length ? button("checkpoint-missed", "오답 복습") : ""}
      ${passed && next
        ? lessonButton(next.start, `${next.start + 1}강 시작`)
        : button("start-checkpoint", passed ? "다시 풀기" : "다시 도전", "primary")}
    </div>
    ${passed && next ? '<button type="button" class="restart" data-action="start-checkpoint">총정리 다시 풀기</button>' : ""}
    ${missed.length ? `<h3 class="retry-title">이번에 틀린 항목 ${missed.length}개</h3>${wordList(missed)}` : ""}`;
}

function openNotebook() {
  const body = $("#note-body");
  const available = availableMistakes();
  const hidden = mistakes.size - available.length;
  const saved = hidden ? `<p>잠긴 강의 오답 ${hidden}개도 보관 중입니다. 해당 강이 열리면 다시 표시됩니다.</p>` : "";
  body.innerHTML = saved + (available.length
    ? `<p>평가나 총정리에서 다시 맞히면 목록에서 빠집니다.</p>
        <div class="actions">${button("retry", "다시 평가")}${button("all-missed", "오답 복습", "primary")}</div>
        ${wordList(available)}`
    : `<p>현재 복습할 오답이 없습니다. 평가와 총정리에서 틀린 항목이 여기에 모입니다.</p>
       ${button("open-test", "평가로 이동", "primary")}`);
  notebook.showModal();
  notebook.scrollTop = 0;
}

// 기기에 설치된 태국어 음성을 사용한다. 재생 실패가 학습을 가로막지 않는다.
let utterance;
let messageTimer;
function speechError(automatic, code) {
  const blocked = code === "not-allowed" || code === "NotAllowedError";
  const hint = blocked ? "첫 발음은 ‘듣기’를 눌러 시작하세요."
    : "태국어 음성 설정을 확인해 주세요.";
  if ($("#audio-note") && !notebook.open) {
    $("#audio-note").textContent = blocked ? "다시 듣기를 눌러 주세요." : "음성을 재생할 수 없어요. 글자로도 풀 수 있어요.";
    return;
  }
  if (automatic && $("#voice-note")) {
    $("#voice-note").textContent = hint;
    return;
  }
  const message = $("#message");
  clearTimeout(messageTimer);
  message.textContent = hint;
  (notebook.open ? notebook : document.body).append(message);
  messageTimer = setTimeout(() => { message.textContent = ""; }, 4500);
}

function stopSpeaking() {
  if (!utterance) return;
  utterance.onerror = utterance.onend = null;
  window.speechSynthesis?.cancel();
  utterance = null;
}

function speak(text, automatic = false, rate = 0.85) {
  stopSpeaking();
  if ($("#voice-note")) $("#voice-note").textContent = "";
  if ($("#audio-note")) $("#audio-note").textContent = "";
  try {
    const synth = window.speechSynthesis;
    if (!synth || !window.SpeechSynthesisUtterance) return speechError(automatic);
    const voices = synth.getVoices();
    const thaiVoices = voices.filter(voice => /^th(?:[-_]|$)/i.test(voice.lang));
    if (voices.length && !thaiVoices.length) return speechError(automatic);
    const voice = thaiVoices.find(v => v.localService) || thaiVoices[0];
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    if (voice) utterance.voice = voice;
    utterance.rate = rate;
    utterance.onerror = event => {
      utterance = null;
      if (!["canceled", "interrupted"].includes(event.error)) speechError(automatic, event.error);
    };
    utterance.onend = () => { utterance = null; };
    synth.speak(utterance);
  } catch (error) {
    utterance = null;
    speechError(automatic, error.name);
  }
}

function updatePicker() {
  const topics = [
    "기초 생활", "가족과 대화", "시간과 집", "식사와 외출", "표현과 일상",
    "회화 · 인사와 대화", "회화 · 가족과 집", "회화 · 식사와 쇼핑", "회화 · 약속과 이동", "회화 · 연락과 일상",
  ];
  const checking = mode === "checkpoint";
  picker.setAttribute("aria-label", checking ? "총정리 범위 선택" : "단어와 표현 강의 선택");
  picker.innerHTML = blocks.map(block => {
    const locked = !canOpenLesson(block.start, progress.checkpoints);
    const disabled = locked ? "disabled" : "";
    const record = progress.checkpoints[block.index];
    const prefix = locked ? "🔒 " : checkpointPassed(record) ? "✓ " : "";
    if (checking) {
      const status = record.attempt ? "진행 중" : record.best === null ? "총정리" : `최고 ${record.best}점`;
      return `<option value="${block.start}" ${disabled}>${prefix}${block.label} · ${status}</option>`;
    }
    const options = lessons.slice(block.start, block.end).map(({ title, words }, j) => {
      const i = block.start + j;
      const n = progress.scores[i];
      const recent = n === null ? "" : ` · 최근 ${n}/${words.length}`;
      const done = progress.completed[i] ? "✓ " : "";
      return `<option value="${i}" ${disabled}>${locked ? prefix : done}${i + 1}강 · ${title}${recent}</option>`;
    });
    const topic = topics[Math.floor(block.start / 10)];
    return `<optgroup label="${prefix}${block.label} · ${topic}">${options.join("")}</optgroup>`;
  }).join("");
  if (checking) {
    picker.value = String(currentBlock().start);
    return;
  }
  if (reviewingMistakes) picker.add(new Option(`오답 ${words.length}개`, "missed"));
  picker.value = reviewingMistakes ? "missed" : String(progress.lesson);
}

function render() {
  clearTimeout(nextCardTimer);
  stopSpeaking();
  document.querySelectorAll("[data-mode]").forEach(tab => {
    tab.setAttribute("aria-pressed", tab.dataset.mode === mode);
  });
  $("#lock-notice").hidden = !lockNotice;
  $("#lock-notice").textContent = lockNotice;
  const training = mode === "train";
  $(".lesson-row").hidden = training && trainingPage === "home";
  $(".picker").hidden = training;
  $("#training-back").hidden = !training;
  $("#progress").hidden = training && !progress.drills[trainingPage];
  if (training) return renderTraining();
  updatePicker();
  if (mode === "learn") learn();
  if (mode === "match") match();
  if (mode === "test") testQuestion();
  if (mode === "checkpoint") checkpointView();
}

function switchMode(next) {
  if (next === "train") trainingPage = "home";
  if ((next === "checkpoint" || next === "train") && reviewingMistakes) return selectGroup(progress.lesson, null, next);
  const previous = mode;
  lockNotice = "";
  mode = next;
  if (mode === "match" && review?.rounds.every(r => r.matched.size === r.columns.symbol.length)) {
    review = null;
  }
  if ([previous, next].some(value => value === "checkpoint" || value === "train")) save();
  render();
  window.scrollTo(0, 0);
}

const actions = {
  "auto-listen": () => {
    progress.autoListen = !progress.autoListen;
    $("#auto-listen").setAttribute("aria-checked", progress.autoListen);
    $("#voice-note").textContent = "";
    save();
    if (progress.autoListen) speak(studyWord(words, round, round.done - lookBack).th, true);
    else stopSpeaking();
  },
  previous: () => { lookBack = Math.min(round.done, lookBack + 1); render(); },
  next: () => { lookBack = Math.max(0, lookBack - 1); render(); },
  quiz: () => {
    startStudyQuiz(words, round);
    save();
    render();
  },
  restart: () => {
    round = restoreStudy(words);
    if (!reviewingMistakes) progress.rounds[progress.lesson] = round;
    lookBack = 0;
    save();
    render();
  },
  learn: () => selectGroup(progress.lesson),
  "next-lesson": () => selectGroup(progress.lesson + 1),
  review: () => switchMode("match"),
  round: () => { review.index++; render(); },
  test: () => { test = null; switchMode("test"); },
  advance: advanceQuestion,
  checkpoint: () => switchMode("checkpoint"),
  "start-checkpoint": () => {
    if (mode !== "checkpoint") return;
    lockNotice = "";
    startCheckpoint(currentBlock(), progress);
    save();
    render();
  },
  "checkpoint-missed": () => selectGroup(progress.lesson, currentCheckpoint().missed, "match"),
  missed: () => selectGroup(progress.lesson, missedWords(), "match"),
  "all-missed": () => selectGroup(progress.lesson, availableMistakes(), "match"),
  retry: () => selectGroup(progress.lesson, availableMistakes(), "test"),
  "open-test": () => {
    if (test?.index === words.length || reviewingMistakes) selectGroup(progress.lesson, null, "test");
    else switchMode("test");
  },
};

picker.addEventListener("change", () => {
  if (picker.value !== "missed") selectGroup(Number(picker.value), null, mode);
});
window.addEventListener("hashchange", () => {
  const lesson = linkedLesson();
  if (lesson !== null) selectGroup(lesson);
});
$("#mistakes").addEventListener("click", () => { stopSpeaking(); openNotebook(); });
$("#close").addEventListener("click", () => notebook.close());
notebook.addEventListener("close", stopSpeaking);
document.addEventListener("visibilitychange", () => {
  if (document.hidden) stopSpeaking();
});

document.addEventListener("click", event => {
  const target = event.target.closest("button");
  if (!target || target.disabled) return;
  const { mode: next, action, column, index, choice, study, say, lesson } = target.dataset;
  if (say) return speak(say);
  if (next) return switchMode(next);
  if (lesson !== undefined) return selectGroup(Number(lesson));
  if (mode === "train" && target.matches("[data-train],[data-scene],[data-drill]")) {
    return handleTraining(target.dataset);
  }
  if (column) {
    const round = review.rounds[review.index];
    return updateMatch(round, chooseTile(round, column, round.columns[column][index]));
  }
  if (study !== undefined) return studyAnswer(Number(study));
  if (choice !== undefined) return answer(Number(choice));
  if (action) {
    if (notebook.open) notebook.close();
    actions[action]();
    window.scrollTo(0, 0);
  }
});

setupCalendar();
const initialLesson = linkedLesson();
let initialMode = "learn";
if (initialLesson === null || initialLesson === progress.lesson) {
  if (progress.checking) initialMode = "checkpoint";
  else if (progress.training) {
    initialMode = "train";
    trainingPage = progress.training;
  }
}
selectGroup(initialLesson ?? progress.lesson, null, initialMode);
