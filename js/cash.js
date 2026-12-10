const BILLS_CACHE_KEY = "wash_last_bills_sheet";
let IS_VIEWING_LAST_BILLS = false;

// Чтение сохранённой покупюрной ведомости из localStorage
function getSavedBillsSheet() {
  try {
    const raw = localStorage.getItem(BILLS_CACHE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// Сохранение покупюрной ведомости в localStorage (живёт до создания нового прихода)
function saveBillsSheet(sheetObj) {
  try {
    localStorage.setItem(BILLS_CACHE_KEY, JSON.stringify(sheetObj));
  } catch (e) {}
}

// Обновление видимости кнопки "💵 Покупюрка" на главном экране кассы
function updateBillsButtonVisibility() {
  const wrap = document.getElementById("cash-bills-btn-wrap");
  if (!wrap) return;
  const saved = getSavedBillsSheet();
  wrap.classList.toggle("hidden", !saved);
}

// Переключение между экранами раздела Касса (главная, список отправок, детализация отправки)
function toggleCashSub(sub) {
  document
    .getElementById("cash-main-view")
    .classList.toggle("hidden", sub !== "main");
  document
    .getElementById("cash-dispatches-view")
    .classList.toggle("hidden", sub !== "dispatches");
  document
    .getElementById("cash-dispatch-detail-view")
    .classList.toggle("hidden", sub !== "dispatch-detail");

  if (sub === "dispatches") renderDispatchesList();
}

// Получение актуального норматива операционной кассы из настроек таблицы (по умолчанию 0)
function getCurrentCashBase() {
  return Number(APP_DATA?.cashBase) || 0;
}

// Открытие модального окна: fromSaved = false ("Приход"), true ("Покупюрка", сохранённый расклад)
function openCashModal(fromSaved = false) {
  checkAppCodeUpdate();
  const saved = fromSaved ? getSavedBillsSheet() : null;
  IS_VIEWING_LAST_BILLS = Boolean(saved);

  const titleEl = document.querySelector("#cash-modal .modal-title");
  if (titleEl) {
    titleEl.textContent = IS_VIEWING_LAST_BILLS
      ? "Покупюрка (последний приход)"
      : "Приход с боксов";
  }

  document.getElementById("cash-date").value = saved?.date || getLocalToday();
  const tbl = document.getElementById("cash-calc-table");
  let headHtml = `<thead><tr><th>Бокс</th>${DENOMS.map(
    (d) => `<th>${d}</th>`
  ).join("")}<th>Сумма</th></tr></thead><tbody>`;
  CASH_BOXES.forEach((box, rIdx) => {
    headHtml += `<tr><td class="box-col">${box}</td>`;
    DENOMS.forEach((d, cIdx) => {
      const val = saved?.grid?.[rIdx]?.[d] || "";
      headHtml += `<td><input type="number" min="0" inputmode="numeric" class="calc-input" id="c-${rIdx}-${d}" data-r="${rIdx}" data-c="${cIdx}" value="${val}" oninput="recalcCashModal()" onkeydown="handleCashGridKey(event, ${rIdx}, ${cIdx})" onfocus="this.select()"></td>`;
    });
    headHtml += `<td class="row-sum" id="rsum-${rIdx}">0</td></tr>`;
  });
  headHtml += `<tr class="tot-money"><td class="box-col bg-money">Всего грн</td>${DENOMS.map(
    (d) => `<td id="cmoney-${d}">0</td>`
  ).join("")}<td id="ctotal-money">0</td></tr>`;
  headHtml += `<tr class="tot-bills"><td class="box-col bg-bills">Сум купюр</td>${DENOMS.map(
    (d) => `<td id="cbills-${d}">0</td>`
  ).join("")}<td id="ctotal-bills">0</td></tr></tbody>`;
  tbl.innerHTML = headHtml;

  if (IS_VIEWING_LAST_BILLS) {
    recalcCashModal();
  }

  document.getElementById("cash-modal").classList.remove("hidden");
  const firstInput = tbl.querySelector(".calc-input[data-r='0'][data-c='0']");
  if (firstInput) setTimeout(() => firstInput.focus(), 50);
}

// Перемещение фокуса по ячейкам таблицы сбора купюр клавишами Enter, Пробел и стрелками
function handleCashGridKey(e, r, c) {
  const maxR = CASH_BOXES.length - 1;
  const maxC = DENOMS.length - 1;
  let nextR = r;
  let nextC = c;

  if (e.key === "ArrowRight") {
    e.preventDefault();
    if (c < maxC) nextC = c + 1;
    else if (r < maxR) {
      nextR = r + 1;
      nextC = 0;
    }
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    if (c > 0) nextC = c - 1;
    else if (r > 0) {
      nextR = r - 1;
      nextC = maxC;
    }
  } else if (e.key === "ArrowDown") {
    e.preventDefault();
    if (r < maxR) nextR = r + 1;
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    if (r > 0) nextR = r - 1;
  } else if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    if (c < maxC) {
      nextC = c + 1;
    } else if (r < maxR) {
      nextR = r + 1;
      nextC = 0;
    } else {
      const saveBtn = document.querySelector("#cash-modal .modal-foot button");
      if (saveBtn) saveBtn.focus();
      return;
    }
  } else {
    return;
  }

  const target = document.querySelector(
    `#cash-calc-table .calc-input[data-r="${nextR}"][data-c="${nextC}"]`
  );
  if (target) target.focus();
}

// Закрытие окна сбора выручки с боксов
function closeCashModal() {
  document.getElementById("cash-modal").classList.add("hidden");
}

// Автоматический пересчёт сумм по строкам и столбцам в таблице сбора купюр
function recalcCashModal() {
  const colBills = {};
  DENOMS.forEach((d) => (colBills[d] = 0));
  let grandMoney = 0,
    grandBills = 0;

  CASH_BOXES.forEach((_, rIdx) => {
    let rowSum = 0;
    DENOMS.forEach((d) => {
      const cnt = Number(document.getElementById(`c-${rIdx}-${d}`).value) || 0;
      rowSum += cnt * d;
      colBills[d] += cnt;
    });
    document.getElementById(`rsum-${rIdx}`).textContent = rowSum;
    grandMoney += rowSum;
  });

  DENOMS.forEach((d) => {
    const bills = colBills[d];
    grandBills += bills;
    document.getElementById(`cmoney-${d}`).textContent = bills * d;
    document.getElementById(`cbills-${d}`).textContent = bills;
  });
  document.getElementById("ctotal-money").textContent = grandMoney;
  document.getElementById("ctotal-bills").textContent = grandBills;
}

// Сохранение покупюрки в localStorage и отправка итогов по 6 постам в Google Таблицу
async function submitCashModal() {
  const date = document.getElementById("cash-date").value;
  const grid = [];
  const sums = CASH_BOXES.map((_, rIdx) => {
    let rowSum = 0;
    const rowBills = {};
    DENOMS.forEach((d) => {
      const cnt = Number(document.getElementById(`c-${rIdx}-${d}`).value) || 0;
      if (cnt > 0) rowBills[d] = cnt;
      rowSum += cnt * d;
    });
    grid.push(rowBills);
    return rowSum;
  });

  const total = sums.reduce((acc, v) => acc + v, 0);
  if (total <= 0)
    return alert("Введите количество купюр хотя бы для одного бокса");

  saveBillsSheet({ date, grid, total });
  updateBillsButtonVisibility();

  const pendingCashList = (APP_DATA?.cash || []).filter((c) => c.pending);
  const canUpdateExisting =
    IS_VIEWING_LAST_BILLS &&
    Boolean(APP_DATA?.perms?.edit_cash) &&
    pendingCashList.length === 1;

  const payload = {
    action: canUpdateExisting ? "update_cash_row" : "add_cash",
    row: canUpdateExisting ? pendingCashList.at(0).row : undefined,
    date,
    b1: sums.at(0) || 0,
    b2: sums.at(1) || 0,
    b3: sums.at(2) || 0,
    b4: sums.at(3) || 0,
    b5: sums.at(4) || 0,
    pil: sums.at(5) || 0,
  };

  document.getElementById("loader").style.display = "block";
  closeCashModal();
  await apiPost(payload);
  await loadData();
}
// Открытие модального окна для записи чека терминала или расхода из кассы
function openExpModal() {
  checkAppCodeUpdate();
  document.getElementById("exp-date").value = getLocalToday();
  document.getElementById("exp-amount").value = "";
  document.getElementById("exp-note").value = "";
  document.getElementById("exp-modal").classList.remove("hidden");
}

// Закрытие окна расхода / терминала
function closeExpModal() {
  document.getElementById("exp-modal").classList.add("hidden");
}

// Отправка чека терминала (в лист Терминал) или хозрасхода (в лист Расходы)
async function submitExpModal() {
  const date = document.getElementById("exp-date").value;
  const type = document.getElementById("exp-type").value;
  const amount = Number(document.getElementById("exp-amount").value);
  const note = document.getElementById("exp-note").value.trim();

  if (!amount || amount <= 0) return alert("Введите сумму расхода");
  document.getElementById("loader").style.display = "block";
  closeExpModal();
  await apiPost({ action: "add_cash_exp", date, type, amount, note });
  await loadData();
}

// Проверка попадания операции в выбранный фильтр (К отправке / Сегодня / Неделя / Месяц)
function matchPeriod(item, period, todayStr, monDate, monthPrefix) {
  if (period === "pending") return Boolean(item.pending);
  if (item.pending) return false;
  if (period === "all") return true;
  if (period === "today") return item.date === todayStr;
  if (period === "month") return item.date.startsWith(monthPrefix);
  if (period === "week") {
    const p = item.date.split("-");
    const d = new Date(Number(p.at(0)), Number(p.at(1)) - 1, Number(p.at(2)));
    return d >= monDate;
  }
  return true;
}

// Живой пересчёт расчётной суммы и автоподстановка в поле фактической отправки при изменении галочек
function recalcDispatchPreview() {
  const totalBoxes =
    Number(document.getElementById("disp-boxes-total")?.dataset.val) || 0;
  const cashBase = getCurrentCashBase();
  let selectedComp = 0;

  document.querySelectorAll(".comp-chk:checked").forEach((chk) => {
    selectedComp += Number(chk.dataset.amount) || 0;
  });

  const netToSend = totalBoxes - selectedComp;
  const compEl = document.getElementById("disp-comp-val");
  const netEl = document.getElementById("disp-net-val");
  const factInput = document.getElementById("disp-fact-amount");
  const cashRemainEl = document.getElementById("disp-cash-remain");

  if (compEl) compEl.textContent = `−${selectedComp} грн`;
  if (netEl) netEl.textContent = `${netToSend} грн`;
  if (factInput) factInput.value = netToSend;
  if (cashRemainEl) cashRemainEl.textContent = `${cashBase - selectedComp} грн`;
}
// Отрисовка сводки выручки по боксам (с возможностью правки/удаления единственного непроведённого сбора)
function renderCashStats() {
  if (!APP_DATA) return;
  updateBillsButtonVisibility();
  const period = document.getElementById("cash-period").value;
  const cashBase = getCurrentCashBase();
  const baseTitle = document.getElementById("cash-base-title");
  if (baseTitle)
    baseTitle.textContent = `Движение по кассе (база ${cashBase} грн)`;

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const todayStr = getLocalToday();
  const dow = now.getDay() === 0 ? 7 : now.getDay();
  const mon = new Date(now);
  mon.setDate(now.getDate() - (dow - 1));
  const monthPrefix = todayStr.slice(0, 7);

  const empMap = {};
  (APP_DATA.employees || []).forEach((e) => (empMap[e.id] = e.name));

  const pendingCashList = (APP_DATA.cash || []).filter((c) => c.pending);
  const canEditSinglePending =
    period === "pending" &&
    Boolean(APP_DATA.perms.edit_cash) &&
    pendingCashList.length === 1;
  const singlePending = canEditSinglePending ? pendingCashList.at(0) : null;

  const boxDefs = [
    { key: "b1", label: "Бокс 1", sum: 0 },
    { key: "b2", label: "Бокс 2", sum: 0 },
    { key: "b3", label: "Бокс 3", sum: 0 },
    { key: "b4", label: "Бокс 4", sum: 0 },
    { key: "b5", label: "Бокс 5", sum: 0 },
    { key: "pil", label: "Пылесос", sum: 0 },
  ];
  let totalBoxes = 0;

  (APP_DATA.cash || []).forEach((c) => {
    if (!matchPeriod(c, period, todayStr, mon, monthPrefix)) return;
    boxDefs.at(0).sum += Number(c.b1) || 0;
    boxDefs.at(1).sum += Number(c.b2) || 0;
    boxDefs.at(2).sum += Number(c.b3) || 0;
    boxDefs.at(3).sum += Number(c.b4) || 0;
    boxDefs.at(4).sum += Number(c.b5) || 0;
    boxDefs.at(5).sum += Number(c.pil) || 0;
    totalBoxes += Number(c.sum) || 0;
  });

  const termItems = (APP_DATA.terminal || []).filter((t) =>
    matchPeriod(t, period, todayStr, mon, monthPrefix)
  );
  const expItems = (APP_DATA.expenses || []).filter((e) =>
    matchPeriod(e, period, todayStr, mon, monthPrefix)
  );
  const payItems = (APP_DATA.payments || []).filter((p) =>
    matchPeriod(p, period, todayStr, mon, monthPrefix)
  );

  const termSum = termItems.reduce((acc, i) => acc + i.amount, 0);
  const expSum = expItems.reduce((acc, i) => acc + i.amount, 0);
  const zpSum = payItems.reduce((acc, i) => acc + i.amount, 0);
  const totalComp = termSum + expSum + zpSum;
  const netToSend = totalBoxes - totalComp;

  let boxHtml = boxDefs
    .map((b) => {
      const clickAttr = canEditSinglePending
        ? `class="u-item u-item--compact u-clickable" onclick="editPendingBox(${singlePending.row}, '${b.key}', '${b.label}', ${b.sum})" title="Нажмите, чтобы изменить сумму"`
        : `class="u-item u-item--compact"`;
      const editHint = canEditSinglePending ? ` ✏️` : "";
      return `
        <div ${clickAttr}>
          <span class="u-bold txt-sm">${b.label}</span>
          <span class="u-bold txt-sm ${canEditSinglePending ? "u-blue" : ""}">${
        b.sum
      } грн${editHint}</span>
        </div>
      `;
    })
    .join("");

  boxHtml += `
    <div class="u-item u-item--sub">
      <span class="u-bold txt-md">Всего с боксов</span>
      <span class="u-heavy txt-lg" id="disp-boxes-total" data-val="${totalBoxes}">${totalBoxes} грн</span>
    </div>
    <div class="u-item u-item--compact u-red">
      <span class="txt-sm">Компенсация в кассу</span>
      <span class="u-bold txt-md" id="disp-comp-val">−${totalComp} грн</span>
    </div>
    <div class="u-item u-item--total">
      <span class="u-heavy txt-lg">${
        period === "pending" ? "К ОТПРАВКЕ" : "СБОРЫ ЗА ПЕРИОД"
      }</span>
      <span class="u-heavy u-green txt-xl" id="disp-net-val">${netToSend} грн</span>
    </div>
  `;

  if (
    period === "pending" &&
    APP_DATA.perms.add_cash &&
    (totalBoxes > 0 || totalComp > 0)
  ) {
    boxHtml += `
      <div class="u-dashed no-print">
        <div class="u-hint u-mb-sm">Фактически отправлено, грн (можно исправить при расхождении):</div>
        <input type="number" id="disp-fact-amount" class="u-input u-heavy u-mb-sm" value="${netToSend}">
        <input type="text" id="disp-note" class="u-input u-mb-sm" placeholder="Примечание к отправке (необязательно)">
        <button class="u-btn u-btn--blue u-btn--full" onclick="closeCashBatch()">
          ✅ Провести отправку
        </button>
      </div>
    `;
  }

  if (canEditSinglePending) {
    boxHtml += `
      <div class="u-mt-md no-print">
        <button class="u-btn u-btn--red u-btn--sm u-btn--full" onclick="deletePendingCash(${
          singlePending.row
        }, '${singlePending.date}', ${singlePending.sum})">
          🗑️ Удалить сбор (${formatHumanDate(singlePending.date)})
        </button>
      </div>
    `;
  }

  document.getElementById("cash-boxes-summary").innerHTML = boxHtml;

  const flowCard = document.getElementById("cash-flow-summary").parentElement;
  flowCard.classList.toggle("hidden", period !== "pending");

  let flowHtml = `
    <div class="u-item u-item--compact">
      <span class="txt-sm u-muted">Норматив кассы (база)</span>
      <span class="u-bold">${cashBase} грн</span>
    </div>
    <div class="u-item u-item--compact">
      <span class="txt-sm">Выдача по терминалу (чеки)</span>
      <span class="u-bold u-red">−${termSum} грн</span>
    </div>
    <div class="u-item u-item--compact">
      <span class="txt-sm">Расходы (материалы и др.)</span>
      <span class="u-bold u-red">−${expSum} грн</span>
    </div>
    <div class="u-item u-item--compact">
      <span class="txt-sm">Выплата ЗП сотрудникам</span>
      <span class="u-bold u-red">−${zpSum} грн</span>
    </div>
    <div class="u-item u-item--sub">
      <span class="u-bold txt-sm">Наличных в кассе до компенсации</span>
      <span class="u-heavy txt-md u-blue" id="disp-cash-remain">${
        cashBase - totalComp
      } грн</span>
    </div>
  `;

  if (termItems.length || expItems.length || payItems.length) {
    flowHtml += `<div class="u-dashed">
      <div class="u-bold u-mb-sm">Отметьте галочкой, что компенсируем в кассу сейчас:</div>`;

    termItems.forEach((t) => {
      flowHtml += `<label class="chk-row">
        <input type="checkbox" class="comp-chk" data-kind="term" data-row="${
          t.row
        }" data-amount="${t.amount}" checked onchange="recalcDispatchPreview()">
        <span>${formatHumanDate(t.date)} · Терминал: <b>${t.amount} грн</b> ${
        t.note ? `(${t.note})` : ""
      }</span>
      </label>`;
    });

    expItems.forEach((e) => {
      flowHtml += `<label class="chk-row">
        <input type="checkbox" class="comp-chk" data-kind="exp" data-row="${
          e.row
        }" data-amount="${e.amount}" checked onchange="recalcDispatchPreview()">
        <span>${formatHumanDate(e.date)} · Расход: <b>${e.amount} грн</b> ${
        e.note ? `(${e.note})` : ""
      }</span>
      </label>`;
    });

    payItems.forEach((p) => {
      const eName = empMap[p.empId] || p.empId;
      flowHtml += `<label class="chk-row">
        <input type="checkbox" class="comp-chk" data-kind="pay" data-row="${
          p.row
        }" data-amount="${p.amount}" checked onchange="recalcDispatchPreview()">
        <span>${formatHumanDate(p.date)} · З/П (${eName}): <b>${
        p.amount
      } грн</b></span>
      </label>`;
    });

    flowHtml += `</div>`;
  }

  document.getElementById("cash-flow-summary").innerHTML = flowHtml;
}
// Быстрая правка суммы конкретного бокса в единственном непроведённом сборе по клику на строку
async function editPendingBox(row, field, label, curVal) {
  const input = prompt(`${label} — введите новую сумму (грн):`, String(curVal));
  if (input === null) return;
  const newVal = Number(input.trim());
  if (isNaN(newVal) || newVal < 0) {
    return alert("Введите корректное число (0 или больше)");
  }
  if (newVal === curVal) return;

  document.getElementById("loader").style.display = "block";
  await apiPost({ action: "edit_cash_box", row, field, label, newVal });
  await loadData();
}

// Удаление единственного непроведённого сбора по нажатию на кнопку под сводкой
async function deletePendingCash(row, dateStr, totalSum) {
  const msg = `Удалить непроведённый сбор от ${formatHumanDate(
    dateStr
  )} на сумму ${totalSum} грн?`;
  if (!confirm(msg)) return;

  document.getElementById("loader").style.display = "block";
  await apiPost({ action: "delete_cash", row });
  await loadData();
}

// Проведение отправки: фиксирует фактическую сумму в лист Отправки и привязывает отмеченные галочкой расходы
async function closeCashBatch() {
  const totalBoxes =
    Number(document.getElementById("disp-boxes-total")?.dataset.val) || 0;
  const note = (document.getElementById("disp-note")?.value || "").trim();

  const termRows = [];
  const expRows = [];
  const payRows = [];
  let selectedComp = 0;

  document.querySelectorAll(".comp-chk:checked").forEach((chk) => {
    const kind = chk.dataset.kind;
    const rowNum = Number(chk.dataset.row);
    const amt = Number(chk.dataset.amount) || 0;
    selectedComp += amt;
    if (kind === "term") termRows.push(rowNum);
    else if (kind === "exp") expRows.push(rowNum);
    else if (kind === "pay") payRows.push(rowNum);
  });

  const calcNet = totalBoxes - selectedComp;
  const factInput = document.getElementById("disp-fact-amount");
  const netAmount =
    factInput && factInput.value !== "" ? Number(factInput.value) : calcNet;
  const diff = netAmount - calcNet;

  let msg = `Провести отправку?\n\n• Собрано с боксов: ${totalBoxes} грн\n• Компенсация в кассу: ${selectedComp} грн\n• Должно отправиться: ${calcNet} грн\n• ФАКТИЧЕСКИ ОТПРАВЛЕНО: ${netAmount} грн`;
  if (diff !== 0) {
    msg += `\n• Разница: ${diff > 0 ? "+" : ""}${diff} грн`;
  }
  if (!confirm(msg)) return;

  document.getElementById("loader").style.display = "block";
  await apiPost({
    action: "close_cash_batch",
    netAmount,
    note,
    termRows,
    expRows,
    payRows,
  });
  await loadData();
}

// Отрисовка списка всех проведённых отправок из листа Отправки
function renderDispatchesList() {
  if (!APP_DATA) return;
  const list = (APP_DATA.dispatches || []).slice().reverse();
  const box = document.getElementById("dispatches-list-box");

  if (!list.length) {
    box.innerHTML =
      '<div class="u-muted txt-sm">Пока нет проведённых отправок</div>';
    return;
  }

  box.innerHTML = list
    .map(
      (d) => `
    <div class="log-row disp-row" onclick="openDispatchDetail('${d.id}')">
      <div class="u-between">
        <div>
          <div class="u-heavy txt-md u-blue">Отправка №${
            d.id
          } · ${formatHumanDate(d.date)}</div>
          <div class="log-meta">${d.who}${d.note ? ` · ${d.note}` : ""}</div>
        </div>
        <div class="u-heavy txt-lg u-green">${d.amount} грн ›</div>
      </div>
    </div>
  `
    )
    .join("");
}

// Открытие полного расклада выбранной отправки: побоксовка, вычеты, расчётная сумма, факт и разница
function openDispatchDetail(dispId) {
  if (!APP_DATA) return;
  const targetId = String(dispId).trim();
  const disp = (APP_DATA.dispatches || []).find(
    (d) => String(d.id).trim() === targetId
  );
  if (!disp) return;

  document.getElementById("disp-detail-title").textContent = `Отправка №${
    disp.id
  } от ${formatHumanDate(disp.date)}`;

  const empMap = {};
  (APP_DATA.employees || []).forEach((e) => (empMap[e.id] = e.name));

  const boxSums = {
    "Бокс 1": 0,
    "Бокс 2": 0,
    "Бокс 3": 0,
    "Бокс 4": 0,
    "Бокс 5": 0,
    Пилосос: 0,
  };
  let totalBoxes = 0;

  (APP_DATA.cash || []).forEach((c) => {
    if (String(c.status).trim() === targetId) {
      boxSums["Бокс 1"] += Number(c.b1) || 0;
      boxSums["Бокс 2"] += Number(c.b2) || 0;
      boxSums["Бокс 3"] += Number(c.b3) || 0;
      boxSums["Бокс 4"] += Number(c.b4) || 0;
      boxSums["Бокс 5"] += Number(c.b5) || 0;
      boxSums["Пилосос"] += Number(c.pil) || 0;
      totalBoxes += Number(c.sum) || 0;
    }
  });

  const termItems = (APP_DATA.terminal || []).filter(
    (t) => String(t.status).trim() === targetId
  );
  const expItems = (APP_DATA.expenses || []).filter(
    (e) => String(e.status).trim() === targetId
  );
  const payItems = (APP_DATA.payments || []).filter(
    (p) => String(p.status).trim() === targetId
  );

  const termSum = termItems.reduce((s, i) => s + i.amount, 0);
  const expSum = expItems.reduce((s, i) => s + i.amount, 0);
  const zpSum = payItems.reduce((s, i) => s + i.amount, 0);
  const totalComp = termSum + expSum + zpSum;

  const expectedNet = totalBoxes - totalComp;
  const factNet = Number(disp.amount) || 0;
  const diff = factNet - expectedNet;

  let html = Object.keys(boxSums)
    .map(
      (b) => `
    <div class="u-item u-item--compact">
      <span class="u-bold txt-sm">${b}</span>
      <span class="u-bold txt-sm">${boxSums[b]} грн</span>
    </div>
  `
    )
    .join("");

  html += `
    <div class="u-item u-item--sub">
      <span class="u-bold txt-md">Собрано с боксов</span>
      <span class="u-heavy txt-lg">${totalBoxes} грн</span>
    </div>
    <div class="u-item u-item--compact u-red">
      <span class="txt-sm">Компенсация в кассу:</span>
      <span class="u-bold txt-md">−${totalComp} грн</span>
    </div>
    <div class="u-item u-item--sub">
      <span class="txt-sm u-muted">Должно отправиться (за вычетами)</span>
      <span class="u-bold txt-md">${expectedNet} грн</span>
    </div>
    <div class="u-item u-item--compact">
      <span class="u-heavy txt-lg">ФАКТИЧЕСКИ ОТПРАВЛЕНО</span>
      <span class="u-heavy u-green txt-xl">${factNet} грн</span>
    </div>
    <div class="u-item u-item--total">
      <span class="u-bold txt-sm">Разница (факт − расчёт)</span>
      <span class="u-heavy txt-md ${diff === 0 ? "u-green" : "u-red"}">
        ${diff === 0 ? "0 грн (Сошлось)" : `${diff > 0 ? "+" : ""}${diff} грн`}
      </span>
    </div>
  `;

  if (disp.note) {
    html += `<div class="disp-note"><b>Примечание:</b> ${disp.note}</div>`;
  }

  const details = [];
  termItems.forEach((t) =>
    details.push(
      `${formatHumanDate(t.date)} · Терминал: <b>${t.amount} грн</b> ${
        t.note ? `(${t.note})` : ""
      }`
    )
  );
  expItems.forEach((e) =>
    details.push(
      `${formatHumanDate(e.date)} · Расход: <b>${e.amount} грн</b> ${
        e.note ? `(${e.note})` : ""
      }`
    )
  );
  payItems.forEach((p) =>
    details.push(
      `${formatHumanDate(p.date)} · З/П (${empMap[p.empId] || p.empId}): <b>${
        p.amount
      } грн</b>`
    )
  );

  if (details.length) {
    html += `<div class="u-dashed"><b>Скомпенсировано в кассу:</b><br>• ${details.join(
      "<br>• "
    )}</div>`;
  }

  document.getElementById("disp-detail-box").innerHTML = html;
  toggleCashSub("dispatch-detail");
}
