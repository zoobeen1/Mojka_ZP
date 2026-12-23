let FIN_WEEK_RETURN_TO = "main";
let FIN_WEEK_ALERT_TIMER = null;

// Переключение экранов внутри вкладки З/П (главная, сводная, детальная неделя, месяц)
function showFinSub(sub) {
  document.getElementById("fin-main").classList.add("hidden");
  document.getElementById("fin-weekly").classList.add("hidden");
  document.getElementById("fin-week-detail").classList.add("hidden");
  document.getElementById("fin-monthly").classList.add("hidden");
  document.getElementById(`fin-${sub}`).classList.remove("hidden");

  if (sub === "weekly") {
    const alertBox = document.getElementById("fin-weekly-alert");
    if (alertBox) alertBox.classList.add("hidden");
  }
  if (sub === "monthly") initDynamicMonthly();
}

// Вычисление ISO-даты понедельника (YYYY-MM-DD) для любой переданной даты
function getMondayIsoForDate(isoStr) {
  const p = String(isoStr || "").split("-");
  if (p.length !== 3) return "";
  const d = new Date(Number(p.at(0)), Number(p.at(1)) - 1, Number(p.at(2)));
  const dow = d.getDay() === 0 ? 7 : d.getDay();
  d.setDate(d.getDate() - (dow - 1));
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Проверка, закрыта ли неделя (закрытой считается неделя, чей понедельник строго раньше понедельника текущей недели)
function isWeekClosed(monIso) {
  const curMonIso = getMondayIsoForDate(getLocalToday());
  return Boolean(monIso && curMonIso && monIso < curMonIso);
}

// Преобразование ISO-даты ("2026-11-23") в короткий вид "23.11"
function formatShortCellDate(isoStr) {
  const parts = String(isoStr || "")
    .trim()
    .split("-");
  if (parts.length === 3) {
    return `${String(Number(parts.at(2))).padStart(2, "0")}.${parts.at(1)}`;
  }
  return isoStr || "—";
}

// Получение ставки на конкретную дату из Календаря (или действующей ставки из настроек, по умолчанию 0)
function getRateForDate(isoStr) {
  const cal = APP_DATA?.calendar || [];
  const exact = cal.find((c) => c.date === isoStr && Number(c.rate) > 0);
  if (exact) return Number(exact.rate);

  const prior = cal
    .filter((c) => c.date <= isoStr && Number(c.rate) > 0)
    .sort((a, b) => b.date.localeCompare(a.date))
    .at(0);
  if (prior) return Number(prior.rate);

  return Number(APP_DATA?.shiftRate) || 0;
}

// Расчёт оплаченных смен для каждой выплаты сотрудника по методу FIFO с учётом смены ставок в Календаре
function computePaidShiftsMap(employees, calendar, payments) {
  const payShiftsById = new Map();

  (employees || []).forEach((emp) => {
    const eid = String(emp.id).trim();
    const rateQueue = (calendar || [])
      .filter(
        (c) =>
          String(c.empId).trim() === eid &&
          c.status === "Отработано" &&
          Number(c.rate) > 0
      )
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date))
      .map((c) => Number(c.rate));

    const empPays = (payments || [])
      .filter((p) => String(p.empId).trim() === eid && p.date)
      .slice()
      .sort(
        (a, b) => a.date.localeCompare(b.date) || Number(a.row) - Number(b.row)
      );

    let qIdx = 0;
    let partialRem = 0;

    empPays.forEach((p) => {
      let rem = Number(p.amount) || 0;
      let shiftsCount = 0;

      if (partialRem > 0 && rem > 0) {
        const lastRate = rateQueue.at(qIdx - 1) || getRateForDate(p.date) || 0;
        if (lastRate > 0) {
          if (rem >= partialRem) {
            rem -= partialRem;
            shiftsCount += partialRem / lastRate;
            partialRem = 0;
          } else {
            shiftsCount += rem / lastRate;
            partialRem -= rem;
            rem = 0;
          }
        }
      }

      while (rem > 0 && qIdx < rateQueue.length) {
        const r = rateQueue.at(qIdx);
        qIdx += 1;
        if (rem >= r) {
          rem -= r;
          shiftsCount += 1;
        } else {
          shiftsCount += rem / r;
          partialRem = r - rem;
          rem = 0;
        }
      }

      if (rem > 0) {
        const fallbackRate = getRateForDate(p.date);
        if (fallbackRate > 0) {
          shiftsCount += rem / fallbackRate;
        }
      }

      payShiftsById.set(p, shiftsCount);
    });
  });

  return payShiftsById;
}

// Форматирование числа смен (целое или с 1 знаком после запятой)
function formatShiftsCount(val) {
  const rounded = Math.round((Number(val) || 0) * 10) / 10;
  return Number.isInteger(rounded) ? rounded : rounded.toFixed(1);
}

// Построение таблицы "Сводная выплат" с кликабельной датой недели для перехода в детальный лист
function buildDynamicWeeklyTable(employees, calendar, payments) {
  const empMap = {};
  (employees || []).forEach((e) => (empMap[String(e.id).trim()] = e.name));
  const payShiftsMap = computePaidShiftsMap(employees, calendar, payments);

  const weeksMap = {};
  (payments || []).forEach((p) => {
    if (!p.date || !p.empId) return;
    const monIso = getMondayIsoForDate(p.date);
    const eid = String(p.empId).trim();
    if (!monIso || !eid) return;

    if (!weeksMap[monIso]) weeksMap[monIso] = {};
    if (!weeksMap[monIso][eid]) {
      weeksMap[monIso][eid] = {
        empName: empMap[eid] || eid,
        shifts: 0,
        paid: 0,
        payDates: [],
      };
    }

    weeksMap[monIso][eid].shifts += payShiftsMap.get(p) || 0;
    weeksMap[monIso][eid].paid += Number(p.amount) || 0;
    const shortD = formatShortCellDate(p.date);
    if (shortD !== "—" && !weeksMap[monIso][eid].payDates.includes(shortD)) {
      weeksMap[monIso][eid].payDates.push(shortD);
    }
  });

  const sortedWeeks = Object.keys(weeksMap).sort().reverse();
  if (!sortedWeeks.length) {
    return '<div class="u-muted txt-sm">Пока нет выплат по неделям</div>';
  }

  let rowsHtml = "";
  sortedWeeks.forEach((monIso) => {
    const shortMon = formatShortCellDate(monIso);
    const closed = isWeekClosed(monIso);
    const dateClass = closed
      ? "u-blue u-bold u-clickable"
      : "u-muted u-bold u-clickable";

    (employees || []).forEach((emp) => {
      const row = weeksMap[monIso][String(emp.id).trim()];
      if (!row) return;
      rowsHtml += `
        <tr class="u-clickable" onclick="openFinWeekDetail('${monIso}', 'weekly')">
          <td><span class="${dateClass}">${shortMon}</span></td>
          <td>${row.empName}</td>
          <td>${formatShiftsCount(row.shifts)}</td>
          <td>${row.paid}</td>
          <td>${row.payDates.length ? row.payDates.join(", ") : "—"}</td>
        </tr>
      `;
    });
  });

  return `
    <div class="table-wrap">
      <table class="rep-table">
        <thead>
          <tr>
            <th>Неделя от</th>
            <th>Сотрудник</th>
            <th>Смен</th>
            <th>Выпл.</th>
            <th>Дата выпл.</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
  `;
}
// Открытие детального отчёта за неделю (из главного меню или по клику из Сводной с защитой незакрытой недели)
function openFinWeekDetail(targetMonIso, returnTo) {
  if (targetMonIso && !isWeekClosed(targetMonIso)) {
    const alertBox = document.getElementById("fin-weekly-alert");
    if (alertBox) {
      alertBox.textContent =
        "⏳ Эта неделя ещё не закрыта! Детальный отчёт сформируется после воскресенья.";
      alertBox.classList.remove("hidden");
      if (FIN_WEEK_ALERT_TIMER) clearTimeout(FIN_WEEK_ALERT_TIMER);
      FIN_WEEK_ALERT_TIMER = setTimeout(() => {
        alertBox.classList.add("hidden");
      }, 4500);
    }
    return;
  }

  FIN_WEEK_RETURN_TO = returnTo || "main";
  showFinSub("week-detail");
  initDynamicWeekDetail(targetMonIso);
}

// Возврат из детального недельного отчёта обратно в Сводную или на главный экран З/П
function backFromFinWeekDetail() {
  showFinSub(FIN_WEEK_RETURN_TO === "weekly" ? "weekly" : "main");
}

// Заполнение списка только закрытых (полностью завершённых) недель для детального отчёта
function initDynamicWeekDetail(preselectMonIso) {
  if (!APP_DATA) return;
  const weeksSet = new Set();

  (APP_DATA.calendar || []).forEach((c) => {
    if (c.date) {
      const m = getMondayIsoForDate(c.date);
      if (isWeekClosed(m)) weeksSet.add(m);
    }
  });
  (APP_DATA.payments || []).forEach((p) => {
    if (p.date) {
      const m = getMondayIsoForDate(p.date);
      if (isWeekClosed(m)) weeksSet.add(m);
    }
  });

  const sortedWeeks = Array.from(weeksSet).sort().reverse();
  const sel = document.getElementById("fin-week-select");

  if (!sortedWeeks.length) {
    sel.innerHTML = `<option value="">Нет закрытых недель</option>`;
    document.getElementById("week-detail-list").innerHTML =
      '<div class="u-muted txt-sm">⏳ Закрытых недель пока нет</div>';
    return;
  }

  sel.innerHTML = sortedWeeks
    .map((monIso) => {
      const p = monIso.split("-");
      const label = `Неделя от ${Number(p.at(2))}.${p.at(1)}.${p.at(0)}`;
      const selected = monIso === preselectMonIso ? "selected" : "";
      return `<option value="${monIso}" ${selected}>${label}</option>`;
    })
    .join("");

  renderDynamicWeekDetail();
}

// Построение единого листа закрытой недели: кто когда отработал (начислено) и кто когда получил (выплачено)
function renderDynamicWeekDetail() {
  const monIso = document.getElementById("fin-week-select").value;
  const box = document.getElementById("week-detail-list");
  if (!monIso || !APP_DATA) return;

  if (!isWeekClosed(monIso)) {
    box.innerHTML =
      '<div class="u-muted txt-sm">⏳ Эта неделя ещё не закрыта!</div>';
    return;
  }

  const empMap = {};
  (APP_DATA.employees || []).forEach(
    (e) => (empMap[String(e.id).trim()] = e.name)
  );

  // Группируем события недели по ключу "YYYY-MM-DD|empId"
  const eventsMap = {};
  const ensureEvent = (dateStr, empId) => {
    const key = `${dateStr}|${empId}`;
    if (!eventsMap[key]) {
      const p = dateStr.split("-");
      const dObj = new Date(
        Number(p.at(0)),
        Number(p.at(1)) - 1,
        Number(p.at(2))
      );
      const dow = dObj.getDay() === 0 ? 7 : dObj.getDay();
      eventsMap[key] = {
        date: dateStr,
        dow,
        empId,
        empName: empMap[empId] || empId,
        earned: 0,
        paid: 0,
      };
    }
    return eventsMap[key];
  };

  let totalEarned = 0;
  let totalPaid = 0;
  let totalShifts = 0;

  (APP_DATA.calendar || []).forEach((c) => {
    if (!c.date || c.status !== "Отработано") return;
    if (getMondayIsoForDate(c.date) !== monIso) return;
    const eid = String(c.empId).trim();
    const rate = Number(c.rate) || 0;
    const ev = ensureEvent(c.date, eid);
    ev.earned += rate;
    totalEarned += rate;
    totalShifts += 1;
  });

  (APP_DATA.payments || []).forEach((p) => {
    if (!p.date || !p.empId) return;
    if (getMondayIsoForDate(p.date) !== monIso) return;
    const eid = String(p.empId).trim();
    const amt = Number(p.amount) || 0;
    const ev = ensureEvent(p.date, eid);
    ev.paid += amt;
    totalPaid += amt;
  });

  const sortedEvents = Object.values(eventsMap).sort(
    (a, b) => a.date.localeCompare(b.date) || a.empName.localeCompare(b.empName)
  );

  if (!sortedEvents.length) {
    box.innerHTML =
      '<div class="u-muted txt-sm">За эту неделю не было ни смен, ни выплат</div>';
    return;
  }

  const DAYS_MINI = Array.of("", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс");
  const rowsHtml = sortedEvents
    .map((ev) => {
      const shortD = formatShortCellDate(ev.date);
      const dowShort = DAYS_MINI.at(ev.dow) || "";
      return `
        <tr>
          <td><b>${shortD}</b> (${dowShort})</td>
          <td>${ev.empName}</td>
          <td>${ev.earned > 0 ? ev.earned : "—"}</td>
          <td>${ev.paid > 0 ? `<b>${ev.paid}</b>` : "—"}</td>
        </tr>
      `;
    })
    .join("");

  box.innerHTML = `
    <div class="table-wrap">
      <table class="rep-table">
        <thead>
          <tr>
            <th>Дата</th>
            <th>Сотрудник</th>
            <th>Начисл.</th>
            <th>Выпл.</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
        <tfoot>
          <tr class="u-item--total">
            <td><b>Итого</b></td>
            <td><b>${totalShifts} смен</b></td>
            <td><b>${totalEarned}</b></td>
            <td><b>${totalPaid}</b></td>
          </tr>
        </tfoot>
      </table>
    </div>
  `;
}
// Заполнение выпадающего списка доступных месяцев исключительно по датам из таблицы выплат
function initDynamicMonthly() {
  if (!APP_DATA) return;
  const MONTHS_FULL = Array.of(
    "Январь",
    "Февраль",
    "Март",
    "Апрель",
    "Май",
    "Июнь",
    "Июль",
    "Август",
    "Сентябрь",
    "Октябрь",
    "Ноябрь",
    "Декабрь"
  );
  const ymSet = new Set();

  (APP_DATA.payments || []).forEach((p) => {
    if (p.date) ymSet.add(p.date.slice(0, 7));
  });

  const sortedYm = Array.from(ymSet).sort().reverse();
  const sel = document.getElementById("fin-month-select");
  if (!sortedYm.length) {
    sel.innerHTML = `<option value="">Нет данных</option>`;
    document.getElementById("monthly-list").innerHTML =
      '<div class="u-muted txt-sm">Пока нет выплат</div>';
    return;
  }

  sel.innerHTML = sortedYm
    .map((ym) => {
      const p = ym.split("-");
      const label = `${MONTHS_FULL.at(Number(p.at(1)) - 1) || p.at(1)} ${p.at(
        0
      )}`;
      return `<option value="${ym}">${label}</option>`;
    })
    .join("");

  renderDynamicMonthly();
}

// Динамический расчёт отчёта выплат за выбранный месяц с итоговой суммой внизу
function renderDynamicMonthly() {
  const ym = document.getElementById("fin-month-select").value;
  if (!ym || !APP_DATA) return;

  const payShiftsMap = computePaidShiftsMap(
    APP_DATA.employees,
    APP_DATA.calendar,
    APP_DATA.payments
  );

  let rowsHtml = "";
  let totalPaid = 0;
  let totalShifts = 0;

  (APP_DATA.employees || []).forEach((emp) => {
    const eid = String(emp.id).trim();
    let paid = 0;
    let shifts = 0;
    const dates = [];

    (APP_DATA.payments || []).forEach((p) => {
      if (String(p.empId).trim() === eid && p.date.startsWith(ym)) {
        paid += Number(p.amount) || 0;
        shifts += payShiftsMap.get(p) || 0;
        const shortD = formatShortCellDate(p.date);
        if (shortD !== "—" && !dates.includes(shortD)) dates.push(shortD);
      }
    });

    if (paid <= 0) return;

    totalPaid += paid;
    totalShifts += shifts;

    rowsHtml += `
      <tr>
        <td><b>${emp.name}</b></td>
        <td>${formatShiftsCount(shifts)}</td>
        <td>${paid}</td>
        <td>${dates.length ? dates.join(", ") : "—"}</td>
      </tr>
    `;
  });

  document.getElementById("monthly-list").innerHTML = rowsHtml
    ? `
      <div class="table-wrap">
        <table class="rep-table">
          <thead>
            <tr>
              <th>Сотрудник</th>
              <th>Смен</th>
              <th>Выпл.</th>
              <th>Даты выпл.</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
          <tfoot>
            <tr class="u-item--total">
              <td><b>Итого</b></td>
              <td><b>${formatShiftsCount(totalShifts)}</b></td>
              <td><b>${totalPaid}</b></td>
              <td>—</td>
            </tr>
          </tfoot>
        </table>
      </div>
    `
    : '<div class="u-muted txt-sm">За этот месяц выплат не было</div>';
}

// Управление блокировкой поля суммы и кнопки "Выплатить" до осознанного выбора сотрудника
function onPayEmpChange(autoFocusAmount = false) {
  const empSelect = document.getElementById("pay-emp");
  const amountInput = document.getElementById("pay-amount");
  const submitBtn = document.querySelector("#payment-card button");
  if (!empSelect || !amountInput || !submitBtn) return;

  const hasEmp = Boolean(String(empSelect.value || "").trim());
  amountInput.disabled = !hasEmp;
  submitBtn.disabled = !hasEmp;
  amountInput.style.opacity = hasEmp ? "1" : "0.55";
  submitBtn.style.opacity = hasEmp ? "1" : "0.5";
  submitBtn.style.cursor = hasEmp ? "pointer" : "not-allowed";

  if (hasEmp && autoFocusAmount && !amountInput.value) {
    amountInput.focus();
  }
}

// Отрисовка живых долгов по зарплате, формы выплаты и таблицы Сводная выплат
function renderSalary(data) {
  const { perms, employees, calendar, payments } = data;

  if (perms.view_fin) {
    const stats = {};
    employees.forEach((e) => (stats[e.id] = { earned: 0, paid: 0 }));

    calendar.forEach((c) => {
      if (c.status === "Отработано" && stats[c.empId])
        stats[c.empId].earned += Number(c.rate) || 0;
    });
    payments.forEach((p) => {
      if (stats[p.empId]) stats[p.empId].paid += Number(p.amount) || 0;
    });

    const balDiv = document.getElementById("balance-list");
    balDiv.innerHTML = "";
    employees.forEach((e) => {
      const debt = stats[e.id].earned - stats[e.id].paid;
      balDiv.innerHTML += `
        <div class="emp-bal">
          <span class="emp-name">${e.name}</span>
          <span class="debt-val ${debt <= 0 ? "ok" : ""}">${debt}</span>
        </div>
      `;
    });

    document.getElementById("summary-list").innerHTML = buildDynamicWeeklyTable(
      employees,
      calendar,
      payments
    );
  }

  if (perms.add_pay) {
    document.getElementById("payment-card").classList.remove("hidden");
    const paySelect = document.getElementById("pay-emp");
    const prevSelected = String(paySelect.value || "").trim();

    paySelect.onchange = () => onPayEmpChange(true);
    paySelect.innerHTML =
      `<option value="">— Выберите сотрудника —</option>` +
      employees
        .map(
          (e) =>
            `<option value="${e.id}" ${
              String(e.id).trim() === prevSelected ? "selected" : ""
            }>${e.name}</option>`
        )
        .join("");

    onPayEmpChange(false);
  } else {
    document.getElementById("payment-card").classList.add("hidden");
  }
}

// Запись выплаты зарплаты с обязательным выбором получателя, блокировкой кнопки и проверкой на дубль
async function addPayment() {
  const empSelect = document.getElementById("pay-emp");
  const empId = String(empSelect.value || "").trim();
  if (!empId) return alert("Сначала выберите сотрудника из списка");

  const empName = empSelect.options[empSelect.selectedIndex]?.text || empId;
  const date = document.getElementById("pay-date").value;
  const amount = Number(document.getElementById("pay-amount").value) || 0;

  if (amount <= 0) return alert("Введите сумму выплаты");

  const hasDuplicate = (APP_DATA?.payments || []).some(
    (p) =>
      String(p.empId).trim() === empId &&
      String(p.date).trim() === String(date).trim() &&
      Number(p.amount) === amount
  );

  if (hasDuplicate) {
    const ok = confirm(
      `Внимание! Сотруднику ${empName} за ${formatHumanDate(
        date
      )} уже записана выплата ${amount} грн.\n\nВы уверены, что нужно выдать ещё одну точно такую же сумму?`
    );
    if (!ok) return;
  }

  const btn = document.querySelector("#payment-card button");
  if (btn) btn.disabled = true;
  document.getElementById("loader").style.display = "block";

  try {
    const ok = await apiPost({ action: "add_payment", empId, date, amount });
    if (ok) {
      document.getElementById("pay-amount").value = "";
      empSelect.value = "";
    }
    await loadData();
  } finally {
    onPayEmpChange(false);
    document.getElementById("loader").style.display = "none";
  }
}
