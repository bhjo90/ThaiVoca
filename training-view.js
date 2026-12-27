"use strict";

let trainingPage = "home";
let trainingResult;

function trainingButton(name, label, primary = false) {
  return `<button type="button" class="btn${primary ? " primary" : ""}" data-train="${name}">${label}</button>`;
}

function trainingCard(name, title, description, tag, disabled = false) {
  const paths = {
    daily: "M3 12a9 9 0 1 0 3-6.7L3 8m0-5v5h5m4-1v5l3 2",
    listen: "M3 14v-2a9 9 0 0 1 18 0v2M3 13h4v7H5a2 2 0 0 1-2-2zm18 0h-4v7h2a2 2 0 0 0 2-2z",
    talk: "M5 4h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zm3 5h8m-8 4h5",
  };
  return `<button type="button" class="training-card surface" data-train="${name}" ${disabled ? "disabled" : ""}>
    <span class="training-icon"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name] ?? paths.listen}"/></svg></span>
    <span class="training-copy"><strong>${title}</strong><span>${description}</span></span>
    <span class="training-tag">${tag}</span>
  </button>`;
}

function openDialogues() {
  return dialogues.filter(scene => canOpenLesson(scene.first - 1, progress.checkpoints));
}

function practiceHome() {
  const today = localDay();
  const due = dueWords(progress, today);
  const learned = learnedWords(progress);
  const daily = progress.drills.daily;
  const next = Math.min(...learned.map(word => progress.plan[word.th].due));
  let description = "학습 퀴즈를 풀면 여기에 모여요.";
  if (daily) description = "풀던 문제와 고른 답이 남아 있어요.";
  else if (due.length) description = progress.plan[due[0].th].weak
    ? `복습할 ${due.length}개 중 오답부터 풀어요.`
    : `오늘 복습할 ${due.length}개가 있어요.`;
  else if (learned.length) description = `오늘 복습 완료 · ${next === today + 1 ? "내일" : (next - today) + "일 뒤"} 다시 만나요.`;
  const scenes = openDialogues();
  const completed = scenes.filter(scene => progress.conversations.has(scene.id)).length;
  const listening = progress.drills.mixed || progress.drills["listen-" + progress.lesson];
  panel.innerHTML = `
    <h2 class="training-title">무엇을 연습할까요?</h2>
    <div class="training-list">
      ${trainingCard("daily", "오늘 복습", description,
        daily ? "이어서" : due.length ? Math.min(practiceSize, due.length) + "개" : "0개", !daily && !due.length)}
      ${trainingCard("listen", "듣기 퀴즈", "소리만 듣고 한국어 뜻을 골라요.", listening ? "이어서" : "4지선다")}
      ${trainingCard("talk", "짧은 대화", "상황에 맞는 태국어로 답해요.", `${completed}/${scenes.length}편`)}
    </div>
    <p class="training-tip">연습은 평가 점수와 다음 강 잠금에 영향을 주지 않아요.</p>
    ${learned.length ? "" : `<div class="actions">${lessonButton(progress.lesson, `${progress.lesson + 1}강 학습하기`)}</div>`}
    <details class="guide"><summary>오늘 복습은 언제 나오나요?</summary>
      <p>학습한 항목을 최대 10개씩, 복습일이 된 오답부터 내요. 맞히면 1일, 3일, 7일, 14일, 30일로 간격이 늘어요.</p>
      <p>틀리면 마지막에 한 번 더 풀고 내일 다시 만나요. 평가와 총정리의 오답은 기존 오답 노트에서도 볼 수 있어요.</p>
    </details>`;
}

function listeningMenu() {
  const i = progress.lesson;
  const count = learnedWords(progress).length;
  const current = progress.drills["listen-" + i];
  const mixed = progress.drills.mixed;
  $("#count").textContent = "듣기 퀴즈";
  panel.innerHTML = `
    <h2 class="training-title">어디까지 들어 볼까요?</h2>
    <div class="training-list">
      ${trainingCard("current", "현재 강", `${i + 1}강 · ${lessons[i].title}`, current ? "이어서" : "10개")}
      ${trainingCard("mixed", "배운 전체", count ? `배운 ${count}개에서 무작위로 골라요.` : "먼저 학습 퀴즈를 풀어 주세요.",
        mixed ? "이어서" : Math.min(practiceSize, count) + "개", !count)}
    </div>
    <p class="training-tip">학습 탭에서 강을 바꿀 수 있어요. 소리가 안 들리면 ‘글자로 보기’를 눌러 보세요.</p>`;
}

function dialogueMenu() {
  const scenes = openDialogues();
  const completed = scenes.filter(scene => progress.conversations.has(scene.id)).length;
  $("#count").textContent = `대화 ${completed} / ${scenes.length}편`;
  const groups = blocks.filter(block => canOpenLesson(block.start, progress.checkpoints)).reverse();
  const locked = firstUnpassed(progress.checkpoints);
  panel.innerHTML = `
    <h2 class="training-title">상황을 골라 보세요</h2>
    ${groups.map(block => `<section class="dialogue-group">
      <h3>${block.label}</h3>
      <div class="lesson-list">
        ${scenes.filter(scene => scene.first === block.start + 1).map(({ id, title, speaker }) => {
          const state = progress.drills[id] ? "이어서" : progress.conversations.has(id) ? "✓ 완료" : "시작";
          return `<button class="lesson-item" type="button" data-scene="${id}">
            <span>${title}<small>상대 · ${speaker}</small></span><span>${state}</span>
          </button>`;
        }).join("")}
      </div>
    </section>`).join("")}
    ${locked && locked.end < lessons.length
      ? `<p class="training-tip">${locked.label} 총정리를 통과하면 대화 두 편이 더 열려요.</p>` : ""}`;
}

function audioPrompt(info, session, question) {
  const turn = info.scene?.turns[session.index];
  const prompt = turn?.prompt ?? question.word;
  const answer = question.answer;
  const hint = session.questions[session.index].hint;
  const reveal = hint || answer;
  return `
    <p class="instruction">${turn ? turn.goal : "태국어를 듣고 한국어 뜻을 고르세요."}</p>
    <div class="surface audio-prompt">
      ${turn ? `<p class="speaker-name">${info.scene.speaker}</p>` : ""}
      ${turn || reveal ? thai(prompt) : ""}
      ${turn && reveal ? `<p class="translation">${prompt.ko}</p>` : ""}
      <div class="playback">
        <button type="button" class="listen" data-train="play"><svg class="icon" aria-hidden="true"><use href="#speaker"/></svg>다시 듣기</button>
        <button type="button" data-train="slow">느리게</button>
        ${reveal ? "" : `<button type="button" data-train="hint">${turn ? "뜻 보기" : "글자로 보기"}</button>`}
      </div>
      <p id="audio-note" role="status"></p>
    </div>
    ${answerChoices(question, "drill")}`;
}

function drillQuestionView(info, session) {
  const { index, questions, count } = session;
  const q = questions[index];
  const question = {
    word: byThai.get(q.target), choices: q.choices.map(th => byThai.get(th)),
    askThai: q.askThai, answer: byThai.get(q.answer),
  };
  const retry = index >= count;
  const label = retry ? "다시 풀기" : info.type === "talk" ? "대화" : info.title;
  const step = retry ? index - count : index;
  const total = retry ? questions.length - count : count;
  showProgress(step + 1, total, label + " ", step + (q.answer ? 1 : .5));
  const correct = q.answer === q.target;
  const last = index === questions.length - 1;
  const isDaily = info.type === "daily";
  const prompt = isDaily ? choicePanel(question, "drill") : audioPrompt(info, session, question);
  const result = correct ? "정답이에요!" : `정답은 ${q.choices.indexOf(q.target) + 1}번이에요.`;
  panel.innerHTML = prompt + `
    <div class="answer-row" role="status">
      ${q.answer ? `<span class="feedback ${correct ? "" : "error"}">${result}</span>
        ${trainingButton("next", last ? "결과 보기" : info.scene ? "다음 대화" : "다음 문제", true)}` : ""}
    </div>
    ${info.scene && q.answer ? `<div class="reply-meaning">${korean(question.word)}${listenButton(question.word, true)}</div>` : ""}`;
  if (document.hidden || notebook.open || $("#calendar").open) return;
  if (!isDaily && !q.answer && !q.hint && (!info.scene || progress.autoListen)) {
    speak(info.scene?.turns[index].prompt.th ?? q.target, true);
  }
}

function conversationTranscript(scene) {
  return `<h3 class="retry-title">대화 다시 듣기</h3>
    ${scene.turns.map(turn => {
      const reply = byThai.get(turn.replies[0]);
      return `<div class="exchange">
        <div><span>${scene.speaker}</span>${thai(turn.prompt)}<p>${turn.prompt.ko}</p>
          ${listenButton(turn.prompt, true)}</div>
        <div><span>나</span>${thai(reply)}<p>${reply.ko}</p>${listenButton(reply, true)}</div>
      </div>`;
    }).join("")}`;
}

function drillResults() {
  const { id, session } = trainingResult;
  const info = drillInfo(id, progress);
  const { count, questions } = session;
  const missed = questions.slice(0, count).filter(q => q.target !== q.answer).map(q => byThai.get(q.target));
  const due = dueWords(progress).length;
  const daily = info.type === "daily";
  let note = missed.length ? "틀린 항목을 아래에서 확인하세요." : "모두 맞혔어요!";
  if (info.scene) note = "아래에서 두 사람의 대화를 다시 들어 보세요.";
  if (daily && missed.length) {
    const again = questions.slice(count).filter(q => q.answer === q.target).length;
    note = `다시 풀어 ${again}개 정답 · 처음 틀린 ${missed.length}개는 내일 다시 나와요.`;
  }
  const next = daily ? (due ? trainingButton("daily", `다음 ${Math.min(due, practiceSize)}개`, true) : "")
    : trainingButton("again", "다시 연습", true);
  $("#count").textContent = "연습 완료";
  panel.innerHTML = `
    <div class="results surface checkpoint">
      <h2>${info.title}</h2>
      <p class="score"><strong>${count - missed.length}</strong> / ${count}</p>
      <p>첫 시도에 맞힌 개수</p>
      <p class="block-hint">${note}</p>
    </div>
    <div class="actions">
      ${info.scene ? trainingButton("talk", "대화 목록") : trainingButton("home", "연습 목록", !next)}
      ${next}
    </div>
    ${info.scene ? conversationTranscript(info.scene) : missed.length ? wordList(missed) : ""}`;
}

function renderTraining() {
  if (trainingPage === "home") return practiceHome();
  if (trainingPage === "listen") return listeningMenu();
  if (trainingPage === "talk") return dialogueMenu();
  if (trainingPage === "result") return drillResults();
  drillQuestionView(drillInfo(trainingPage, progress), progress.drills[trainingPage]);
}

function refreshTrainingDay() {
  if (mode === "train" && trainingPage === "home") practiceHome();
}

function showTraining(page) {
  trainingPage = page;
  save();
  render();
  window.scrollTo(0, 0);
}

function handleTraining({ train, scene, drill }) {
  if (["home", "listen", "talk"].includes(train)) return showTraining(train);
  if (train === "current") train = "listen-" + progress.lesson;
  if (train === "again") train = trainingResult.id;
  const id = scene ?? train;
  if (drillInfo(id, progress)) {
    progress.drills[id] ??= makeDrill(id, progress);
    return showTraining(progress.drills[id] ? id : "home");
  }

  const session = progress.drills[trainingPage];
  if (!session) return;
  const q = session.questions[session.index];
  const info = drillInfo(trainingPage, progress);
  if (train === "play" || train === "slow") {
    const text = info.scene?.turns[session.index].prompt.th ?? q.target;
    return speak(text, false, train === "slow" ? 0.58 : 0.85);
  }
  if (train === "hint") {
    q.hint = true;
    save();
    return drillQuestionView(info, session);
  }
  if (drill !== undefined) {
    if (answerDrill(trainingPage, progress, q.choices[drill]) === undefined) return;
    stopSpeaking();
    save();
    drillQuestionView(info, session);
    if (info.scene && progress.autoListen) speak(q.target, true);
    return;
  }
  if (train !== "next" || !q.answer) return;
  if (++session.index < session.questions.length) return showTraining(trainingPage);
  trainingResult = { id: trainingPage, session };
  if (info.scene) progress.conversations.add(trainingPage);
  delete progress.drills[trainingPage];
  showTraining("result");
}
