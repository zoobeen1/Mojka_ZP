// Переключение между главным экраном свежих заметок и полным архивом
function toggleNotesSub(sub) {
  document
    .getElementById("notes-main-view")
    .classList.toggle("hidden", sub !== "main");
  document
    .getElementById("notes-archive-view")
    .classList.toggle("hidden", sub !== "archive");
  if (sub === "archive") renderNotesArchive();
}

// Вспомогательная функция отрисовки одной карточки заметки (с подстановкой фамилии сотрудника по empId)
function buildNoteCardHtml(n, canClose) {
  const isDone = n.status === "Решено";
  const isInfo = n.status === "Инфо";
  const clickable = canClose && !isInfo;

  const empMap = {};
  (APP_DATA?.employees || []).forEach(
    (e) => (empMap[String(e.id).trim()] = e.name)
  );
  const authorName = empMap[String(n.who || "").trim()] || n.who;
  const solverName = n.resolvedBy
    ? empMap[String(n.resolvedBy).trim()] || n.resolvedBy
    : "";

  let badgeClass = "is-warn";
  let badgeText = "⚠️ Требует внимания";
  if (isDone) {
    badgeClass = "is-done";
    badgeText = "✅ Решено";
  } else if (isInfo) {
    badgeClass = "is-info";
    badgeText = "ℹ️ Инфо";
  }

  return `
    <div class="note-card ${clickable ? "u-clickable" : ""} ${
    isDone ? "is-done" : ""
  }" ${clickable ? `onclick="toggleNoteStatus(${n.row}, ${!isDone})"` : ""}>
      <div class="u-between u-mb-sm">
        <span class="log-meta">${formatHumanDate(n.date)} · <b>${
    n.target
  }</b> (${authorName})</span>
        <span class="note-badge ${badgeClass}">${badgeText}</span>
      </div>
      <div class="note-text ${isDone ? "is-done" : ""}">${n.text}</div>
      ${
        n.resolution
          ? `<div class="note-res">🛠️ ${
              n.resolvedDate || solverName
                ? `${n.resolvedDate ? formatHumanDate(n.resolvedDate) : ""}${
                    n.resolvedDate && solverName ? ", " : ""
                  }${solverName ? `<b>${solverName}</b>` : ""}: `
                : ""
            }${n.resolution}</div>`
          : ""
      }
    </div>
  `;
}

// Управление блокировкой поля текста и кнопки "Записать в журнал" до выбора объекта и типа записи
function onNoteFormChange(autoFocusText = false) {
  const targetSel = document.getElementById("note-target");
  const typeSel = document.getElementById("note-type");
  const textInput = document.getElementById("note-text");
  const submitBtn = document.querySelector("#note-add-box button");
  if (!targetSel || !typeSel || !textInput || !submitBtn) return;

  const isReady =
    Boolean(String(targetSel.value || "").trim()) &&
    Boolean(String(typeSel.value || "").trim());

  textInput.disabled = !isReady;
  submitBtn.disabled = !isReady;
  textInput.style.opacity = isReady ? "1" : "0.55";
  submitBtn.style.opacity = isReady ? "1" : "0.5";
  submitBtn.style.cursor = isReady ? "pointer" : "not-allowed";

  if (isReady && autoFocusText && !textInput.value) {
    textInput.focus();
  }
}

// Отрисовка главного экрана заметок: показываем все нерешённые проблемы + до 5 последних записей
function renderNotes() {
  if (!APP_DATA) return;
  const canAdd = Boolean(APP_DATA.perms.add_notes);
  const canClose = Boolean(APP_DATA.perms.close_notes);

  const addBox = document.getElementById("note-add-box");
  if (addBox) {
    addBox.classList.toggle("hidden", !canAdd);
    if (canAdd) onNoteFormChange(false);
  }

  const allNotes = (APP_DATA.notes || []).slice().reverse();
  const activeIssues = allNotes.filter((n) => n.status === "Активно");
  const otherRecent = allNotes
    .filter((n) => n.status !== "Активно")
    .slice(0, 5);
  const combined = activeIssues.concat(otherRecent);

  const box = document.getElementById("notes-recent-list");
  if (!combined.length) {
    box.innerHTML = '<div class="u-muted txt-sm">Записей пока нет</div>';
  } else {
    box.innerHTML = combined
      .map((n) => buildNoteCardHtml(n, canClose))
      .join("");
  }

  if (
    !document.getElementById("notes-archive-view").classList.contains("hidden")
  ) {
    renderNotesArchive();
  }
}
// Добавление новой заметки в Google Таблицу с обязательным выбором объекта и типа записи и сбросом после отправки
async function addNote() {
  const date = document.getElementById("note-date").value;
  const targetSel = document.getElementById("note-target");
  const typeSel = document.getElementById("note-type");
  const target = String(targetSel.value || "").trim();
  const noteType = String(typeSel.value || "").trim();
  const text = document.getElementById("note-text").value.trim();

  if (!target) return alert("Сначала выберите объект (пост)");
  if (!noteType) return alert("Сначала выберите тип записи");
  if (!text) return alert("Введите текст заметки");

  const btn = document.querySelector("#note-add-box button");
  if (btn) btn.disabled = true;
  document.getElementById("loader").style.display = "block";

  try {
    const ok = await apiPost({
      action: "add_note",
      date,
      target,
      noteType,
      text,
    });
    if (ok) {
      document.getElementById("note-text").value = "";
      targetSel.value = "";
      typeSel.value = "";
    }
    await loadData();
  } finally {
    onNoteFormChange(false);
    document.getElementById("loader").style.display = "none";
  }
}

// Отрисовка полного архива заметок с фильтрацией по типу, объекту (боксу) и дате
function renderNotesArchive() {
  if (!APP_DATA) return;
  const canClose = Boolean(APP_DATA.perms.close_notes);
  const stFilter = document.getElementById("filter-note-status").value;
  const targetFilter = document.getElementById("filter-note-target").value;
  const dateFilter = document.getElementById("filter-note-date").value;

  const filtered = (APP_DATA.notes || [])
    .slice()
    .reverse()
    .filter((n) => {
      if (stFilter !== "all" && n.status !== stFilter) return false;
      if (targetFilter !== "all" && n.target !== targetFilter) return false;
      if (dateFilter && n.date !== dateFilter) return false;
      return true;
    });

  const box = document.getElementById("notes-archive-list");
  if (!filtered.length) {
    box.innerHTML =
      '<div class="u-muted txt-sm">По выбранным фильтрам записей не найдено</div>';
    return;
  }
  box.innerHTML = filtered.map((n) => buildNoteCardHtml(n, canClose)).join("");
}

// Сброс фильтра по конкретной дате в архиве заметок
function clearNotesDateFilter() {
  document.getElementById("filter-note-date").value = "";
  renderNotesArchive();
}

// Закрытие активной проблемы с обязательным указанием того, что было сделано
async function toggleNoteStatus(row, newDone) {
  if (!APP_DATA?.perms?.close_notes) return;

  let comment = "";
  if (newDone) {
    const input = prompt("Что именно было сделано для устранения проблемы?");
    if (input === null) return;
    comment = input.trim();
    if (!comment) return alert("Пожалуйста, напишите, что именно было сделано");
  } else {
    if (!confirm("Вернуть эту задачу обратно в «Требует внимания»?")) return;
  }

  document.getElementById("loader").style.display = "block";
  await apiPost({ action: "toggle_note", row, done: newDone, comment });
  await loadData();
}
