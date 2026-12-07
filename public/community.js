(() => {
  const $ = s => document.querySelector(s);
  let answers = [], messages = [], filter = "all", activeView = "ai";
  const api = async (url, body) => {
    const r = await fetch(url, { method: body ? "POST" : "GET", headers: body ? { "Content-Type": "application/json" } : {}, body: body ? JSON.stringify(body) : undefined });
    const d = await r.json(); if (!r.ok) throw Error(d.error || "Ошибка"); return d;
  };
  const nav = document.createElement("nav"); nav.className = "community-nav";
  nav.innerHTML = '<button class="active" data-view="ai">🤖 AI</button><button data-view="tasks">📚 Задания</button><button data-view="group">💬 Общий чат</button>';
  const sidebar = document.querySelector(".sidebar"); if (sidebar) sidebar.insertBefore(nav, sidebar.children[1] || null);
  const main = document.querySelector(".main");
  const aiNodes = [main.querySelector(":scope > header"), $("#messages"), $("#process"), $("#ask")].filter(Boolean);
  const tasks = document.createElement("section"); tasks.id = "communityTasks"; tasks.className = "community-view"; tasks.hidden = true;
  tasks.innerHTML = `
    <header><div><h1>📚 Задания</h1><p class="muted">Общая база ответов, доступная всем участникам.</p></div></header>
    <div class="community-tabs"><button class="active" data-filter="all">Все ответы</button><button data-filter="correct">Выполненные задания</button><button data-filter="incorrect">Неправильные ответы</button></div>
    <form id="communityAnswerForm" class="community-form"><h2>Добавить ответ</h2>
      <label>Тип ответа<select name="type"><option value="correct">Правильный ответ</option><option value="incorrect">Неправильный ответ</option></select></label>
      <label>Номер задания<input name="taskNumber" maxlength="30" placeholder="Например: 5 или 5.2" required></label>
      <label>Ответ<textarea name="answer" maxlength="2000" rows="3" placeholder="Введите ответ..." required></textarea></label>
      <button>Опубликовать</button><p id="answerStatus" class="community-status"></p>
    </form><div class="community-list-head"><h2 id="answersTitle">Все ответы</h2><span id="answersCount"></span></div><div id="answersList"></div>`;
  const group = document.createElement("section"); group.id = "communityGroup"; group.className = "community-view group-view"; group.hidden = true;
  group.innerHTML = `<header><div><h1>💬 Общий чат</h1><p class="muted">Обсуждения для всех участников.</p></div></header><div id="groupMessages" class="group-messages"></div><form id="groupForm" class="group-form"><textarea name="text" maxlength="1000" rows="2" placeholder="Напишите сообщение..." required></textarea><button>Отправить ↑</button></form><p id="groupStatus" class="community-status"></p>`;
  main.append(tasks, group);

  function switchView(view) {
    activeView = view;
    aiNodes.forEach(n => n.hidden = view !== "ai");
    const history = document.querySelector("#aiHistory"); if (history) history.hidden = view !== "ai";
    tasks.hidden = view !== "tasks"; group.hidden = view !== "group";
    nav.querySelectorAll("button").forEach(b => b.classList.toggle("active", b.dataset.view === view));
    if (view === "group") renderMessages(false);
  }
  nav.addEventListener("click", e => { const b = e.target.closest("button[data-view]"); if (b) switchView(b.dataset.view); });

  function renderAnswers() {
    const list = $("#answersList"); list.replaceChildren();
    const rows = answers.filter(a => filter === "all" || a.type === filter);
    $("#answersCount").textContent = rows.length + " записей";
    $("#answersTitle").textContent = filter === "correct" ? "Выполненные задания" : filter === "incorrect" ? "Неправильные ответы" : "Все ответы";
    if (!rows.length) { const p = document.createElement("p"); p.className = "community-empty"; p.textContent = "Пока нет записей. Добавьте первый ответ."; list.append(p); return; }
    rows.forEach(a => {
      const card = document.createElement("article"); card.className = "answer-card " + a.type;
      const top = document.createElement("div"); top.className = "answer-top";
      const title = document.createElement("strong"); title.textContent = "Задание №" + a.taskNumber;
      const badge = document.createElement("span"); badge.textContent = a.type === "correct" ? "✓ Правильный" : "✕ Неправильный";
      top.append(title, badge);
      const body = document.createElement("p"); body.textContent = a.answer;
      const meta = document.createElement("small"); meta.textContent = (a.authorName || "Участник") + " · " + new Date(a.createdAt).toLocaleString();
      card.append(top, body, meta); list.append(card);
    });
  }
  nav.addEventListener("click", () => {});
  tasks.querySelector(".community-tabs").addEventListener("click", e => {
    const b = e.target.closest("button[data-filter]"); if (!b) return;
    filter = b.dataset.filter;
    tasks.querySelectorAll(".community-tabs button").forEach(x => x.classList.toggle("active", x === b)); renderAnswers();
  });
  $("#communityAnswerForm").addEventListener("submit", async e => {
    e.preventDefault(); const f = new FormData(e.target); $("#answerStatus").textContent = "Публикую…";
    try { const d = await api("/api/tasks/answers", { type: f.get("type"), taskNumber: f.get("taskNumber"), answer: f.get("answer") }); answers.unshift(d.item); renderAnswers(); e.target.reset(); $("#answerStatus").textContent = "Ответ опубликован для всех."; }
    catch (err) { $("#answerStatus").textContent = err.message; }
  });
  function renderMessages(keep = true) {
    const box = $("#groupMessages"); if (!box) return;
    const atBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 60;
    box.replaceChildren();
    if (!messages.length) { const p = document.createElement("p"); p.className = "community-empty"; p.textContent = "Чат пока пуст. Начните обсуждение!"; box.append(p); }
    messages.forEach(m => {
      const el = document.createElement("article"); el.className = "group-message";
      const head = document.createElement("div"); head.className = "group-message-head";
      const who = document.createElement("strong"); who.textContent = m.authorName || "Участник";
      const time = document.createElement("time"); time.textContent = new Date(m.createdAt).toLocaleString();
      const body = document.createElement("p"); body.textContent = m.text; head.append(who, time); el.append(head, body); box.append(el);
    });
    if (!keep || atBottom) box.scrollTop = box.scrollHeight;
  }
  $("#groupForm").addEventListener("submit", async e => {
    e.preventDefault(); const input = e.target.elements.text; const text = input.value.trim(); if (!text) return;
    $("#groupStatus").textContent = "Отправляю…";
    try { const d = await api("/api/group-chat/messages", { text }); messages.push(d.item); messages = messages.slice(-300); renderMessages(false); input.value = ""; $("#groupStatus").textContent = ""; }
    catch (err) { $("#groupStatus").textContent = err.message; }
  });
  async function sync() {
    try { const d = await api("/api/community/state"); answers = d.answers || []; messages = d.messages || []; const name = document.querySelector("#participantName"); if (name) name.textContent = d.participantName || "Участник"; renderAnswers(); renderMessages(true); }
    catch (_) { /* Пока пользователь не вошёл — синхронизация не нужна. */ }
  }
  sync(); setInterval(() => { if (!document.querySelector("#workspace")?.hidden) sync(); }, 4000);
})();
