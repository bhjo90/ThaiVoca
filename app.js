"use strict";

const $ = selector => document.querySelector(selector);
const panel = $("#panel");
const picker = $("#lesson");
const notebook = $("#notebook");
const key = "thaivoca.progress.v1";
const allWords = lessons.flatMap(lesson => lesson.words);

function loadProgress() {
  let saved;
  try {
    saved = JSON.parse(localStorage.getItem(key));
  } catch {
    $("#storage-notice").hidden = false;
  }
  const valid = (n, max) => Number.isInteger(n) && n >= 0 && n < max;
  const wrong = Array.isArray(saved?.wrong) ? saved.wrong : [];
  return {
    lesson: valid(saved?.lesson, lessons.length) ? saved.lesson : 0,
    positions: lessons.map(({ words }, i) =>
      valid(saved?.positions?.[i], words.length) ? saved.positions[i] : 0),
    scores: lessons.map(({ words }, i) =>
      valid(saved?.scores?.[i], words.length + 1) ? saved.scores[i] : null),
    mistakes: new Set(allWords.filter(word => wrong.includes(word.th))),
  };
}

const progress = loadProgress();
const { mistakes } = progress;
let mode = "learn";
let words = lessons[progress.lesson].words;
let card = progress.positions[progress.lesson];
let reviewingMistakes = false;
let review;
let test;

function save() {
  $("#mistake-count").textContent = mistakes.size;
  const { lesson, positions, scores } = progress;
  try {
    const wrong = [...mistakes].map(word => word.th);
    localStorage.setItem(key, JSON.stringify({ lesson, positions, scores, wrong }));
  } catch {
    $("#storage-notice").hidden = false;
  }
}

function selectGroup(lesson, missed = null, start = "learn") {
  progress.lesson = lesson;
  reviewingMistakes = Boolean(missed);
  words = missed ?? lessons[lesson].words;
  card = reviewingMistakes ? 0 : progress.positions[lesson];
  mode = start;
  review = test = null;
  save();
  render();
}

function showProgress(current, total = words.length) {
  $("#count").textContent = `${current} / ${total}`;
  $("#progress").style.setProperty("--done", `${current * 100 / total}%`);
}

function thai(word) {
  return `<span class="thai"><span lang="th">${word.th}</span><span class="sound" lang="en">${word.sound}</span></span>`;
}

function korean(word) {
  return `<span class="korean"><span aria-hidden="true">${word.symbol}</span> ${word.ko}</span>`;
}

function listenButton(word, compact = false, label = word.ko) {
  return `<button type="button" class="listen${compact ? " compact" : ""}" data-say="${word.th}"
      aria-label="${label} 태국어 발음 듣기">
      <svg class="icon" aria-hidden="true"><use href="#speaker"/></svg>${compact ? "" : "듣기"}</button>`;
}

function button(action, label, type = "", disabled = false) {
  return `<button type="button" class="btn ${type}" data-action="${action}" ${disabled ? "disabled" : ""}>${label}</button>`;
}

function learn() {
  const word = words[card];
  const last = card === words.length - 1;
  showProgress(card + 1);
  panel.innerHTML = `
    <article class="flash surface" aria-live="polite">
      <div class="symbol" aria-hidden="true">${word.symbol}</div>
      <h2>${word.ko}</h2>
      <div class="divider"></div>
      ${thai(word)}
      ${listenButton(word)}
    </article>
    <div class="actions">
      ${button("previous", "이전", "", card === 0)}
      ${last ? button("review", "복습하기", "primary") : button("next", "다음 단어", "primary")}
    </div>
    <details class="guide">
      <summary>영문 발음 읽는 법</summary>
      <p>성조는 모음 위에 표시합니다.</p>
      <dl>
        <div><dt>a</dt><dd>평평하게</dd></div>
        <div><dt>à</dt><dd>낮게</dd></div>
        <div><dt>â</dt><dd>내리기</dd></div>
        <div><dt>á</dt><dd>높게</dd></div>
        <div><dt>ǎ</dt><dd>올리기</dd></div>
      </dl>
      <p>aa, ii, uu, ee, oo는 길게 읽습니다. ae는 ‘애’, ue는 ‘으’, oe는 ‘어’에 가깝습니다. ph, th, kh는 ‘ㅍ, ㅌ, ㅋ’처럼 숨을 내보냅니다.</p>
    </details>`;
}

function moveCard(change) {
  card = Math.max(0, Math.min(card + change, words.length - 1));
  if (!reviewingMistakes) progress.positions[progress.lesson] = card;
  save();
  render();
}

function match() {
  review ??= makeReview(words);
  const round = review.rounds[review.index];
  const columns = [
    ["symbol", "심볼", word => word.symbol],
    ["ko", "한국어", word => word.ko],
    ["th", "태국어", thai],
  ];
  panel.innerHTML = `
    <p class="instruction">같은 뜻을 한 칸씩 골라 세 개를 맞추세요.</p>
    <div class="board">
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

function testQuestion() {
  test ??= makeTest(words);
  const question = test.questions[test.index];
  if (!question) return results();
  const { word, askThai, choices, answer } = question;
  const correct = word === answer;
  const last = test.index === words.length - 1;
  showProgress(test.index + 1);
  panel.innerHTML = `
    <p class="instruction">${askThai ? "알맞은 태국어를 고르세요." : "한국어 뜻을 고르세요."}</p>
    <div class="prompt surface">
      ${askThai ? korean(word) : thai(word)}
      ${!askThai || answer ? listenButton(word, true, "문제의") : ""}
    </div>
    <div class="choices">
      ${choices.map((choice, i) => {
        const right = answer && choice === word;
        const wrong = !correct && choice === answer;
        return `<button type="button" data-choice="${i}" ${answer ? "disabled" : ""}
            class="choice ${right ? "right" : wrong ? "wrong" : ""}">
            <span class="ordinal">${i + 1}</span>
            ${askThai ? thai(choice) : korean(choice)}
            ${right || wrong ? `<span class="mark" aria-label="${right ? "정답" : "오답"}">${right ? "✓" : "×"}</span>` : ""}
          </button>`;
      }).join("")}
    </div>
    <div class="answer-row" role="status">
      ${answer ? `<span class="feedback ${correct ? "" : "error"}">
        ${correct ? "정답이에요!" : `정답은 ${choices.indexOf(word) + 1}번이에요.`}
        </span>${button("advance", last ? "결과 보기" : "다음 문제", "primary")}` : ""}
    </div>`;
}

function answer(index) {
  const question = test.questions[test.index];
  if (question.answer) return;
  answerQuestion(question, question.choices[index], mistakes);
  if (!reviewingMistakes && test.index === words.length - 1) {
    progress.scores[progress.lesson] = score();
  }
  save();
  testQuestion();
}

function wordList(items) {
  return `<ul class="word-list">${items.map(word => `
    <li>${korean(word)}${thai(word)}${listenButton(word, true)}</li>`).join("")}</ul>`;
}

function results() {
  const missed = missedWords();
  const nextLesson = !reviewingMistakes && progress.lesson + 1 < lessons.length;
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
        : button(nextLesson ? "next-lesson" : "learn", nextLesson ? "다음 강" : "학습으로", "primary")}
    </div>
    ${missed.length ? wordList(missed) : ""}`;
}

function openNotebook() {
  const body = $("#note-body");
  body.innerHTML = mistakes.size
    ? `<p>평가에서 다시 맞히면 목록에서 빠집니다.</p>
        <div class="actions">${button("retry", "다시 평가")}${button("all-missed", "오답 복습", "primary")}</div>
        ${wordList([...mistakes])}`
    : `<p>아직 오답이 없습니다. 평가에서 틀린 단어가 여기에 모입니다.</p>
       ${button("open-test", "평가로 이동", "primary")}`;
  notebook.showModal();
  notebook.scrollTop = 0;
}

// 기기에 설치된 태국어 음성을 사용한다. 재생 실패가 학습을 가로막지 않는다.
let utterance;
let messageTimer;
function speechError() {
  const message = $("#message");
  clearTimeout(messageTimer);
  message.textContent = "태국어 음성을 재생할 수 없어요. 기기 설정에서 태국어 음성을 확인해 주세요.";
  (notebook.open ? notebook : document.body).append(message);
  messageTimer = setTimeout(() => { message.textContent = ""; }, 4500);
}

function stopSpeaking() {
  if (!utterance) return;
  utterance.onerror = utterance.onend = null;
  window.speechSynthesis?.cancel();
  utterance = null;
}

function speak(text) {
  stopSpeaking();
  try {
    const synth = window.speechSynthesis;
    const voices = synth.getVoices();
    const thaiVoices = voices.filter(voice => /^th(?:[-_]|$)/i.test(voice.lang));
    if (voices.length && !thaiVoices.length) return speechError();
    const voice = thaiVoices.find(v => v.localService) || thaiVoices[0];
    utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "th-TH";
    if (voice) utterance.voice = voice;
    utterance.rate = 0.85;
    utterance.onerror = speechError;
    utterance.onend = () => { utterance = null; };
    synth.speak(utterance);
  } catch {
    speechError();
  }
}

function render() {
  stopSpeaking();
  document.querySelectorAll("[data-mode]").forEach(tab => {
    tab.setAttribute("aria-pressed", tab.dataset.mode === mode);
  });
  picker.innerHTML = lessons.map(({ title, words }, i) => {
    const n = progress.scores[i];
    const recent = n === null ? "" : ` · 최근 ${n}/${words.length}`;
    return `<option value="${i}">${i + 1}강 · ${title}${recent}</option>`;
  }).join("");
  if (reviewingMistakes) picker.add(new Option(`오답 ${words.length}개`, "missed"));
  picker.value = reviewingMistakes ? "missed" : String(progress.lesson);
  if (mode === "learn") learn();
  if (mode === "match") match();
  if (mode === "test") testQuestion();
}

function switchMode(next) {
  mode = next;
  if (mode === "match" && review?.rounds.every(r => r.matched.size === r.columns.symbol.length)) {
    review = null;
  }
  render();
}

const actions = {
  previous: () => moveCard(-1),
  next: () => moveCard(1),
  learn: () => selectGroup(progress.lesson),
  "next-lesson": () => selectGroup(progress.lesson + 1),
  review: () => switchMode("match"),
  round: () => { review.index++; render(); },
  test: () => { test = null; switchMode("test"); },
  advance: () => { test.index++; render(); },
  missed: () => selectGroup(progress.lesson, missedWords(), "match"),
  "all-missed": () => selectGroup(progress.lesson, [...mistakes], "match"),
  retry: () => selectGroup(progress.lesson, [...mistakes], "test"),
  "open-test": () => {
    if (test?.index === words.length || reviewingMistakes) selectGroup(progress.lesson, null, "test");
    else switchMode("test");
  },
};

picker.addEventListener("change", () => {
  if (picker.value !== "missed") selectGroup(Number(picker.value), null, mode);
});
$("#mistakes").addEventListener("click", openNotebook);
$("#close").addEventListener("click", () => notebook.close());
notebook.addEventListener("close", stopSpeaking);

document.addEventListener("click", event => {
  const target = event.target.closest("button");
  if (!target || target.disabled) return;
  const { mode: next, action, column, index, choice, say } = target.dataset;
  if (say) return speak(say);
  if (next) return switchMode(next);
  if (column) {
    const round = review.rounds[review.index];
    return updateMatch(round, chooseTile(round, column, round.columns[column][index]));
  }
  if (choice !== undefined) return answer(Number(choice));
  if (action) {
    if (notebook.open) notebook.close();
    actions[action]();
    window.scrollTo(0, 0);
  }
});

$("#mistake-count").textContent = mistakes.size;
render();
