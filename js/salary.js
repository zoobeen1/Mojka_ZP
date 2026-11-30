// Переключение экранов внутри вкладки З/П (главная, отчёт по выплатам за неделю, динамический отчёт за месяц)
function showFinSub(sub) {
  document.getElementById("fin-main").classList.add("hidden");
  document.getElementById("fin-weekly").classList.add("hidden");
  document.getElementById("fin-monthly").classList.add("hidden");
  document.getElementById(`fin-${sub}`).classList.remove("hidden");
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

// Построение отчёта по выплатам ЗП в разрезе недель (строго на основе таблицы выплат)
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
    (employees || []).forEach((emp) => {
      const row = weeksMap[monIso][String(emp.id).trim()];
      if (!row) return;
      rowsHtml += `
        <tr>
          <td><b>${shortMon}</b></td>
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

// Отрисовка живых долгов по зарплате, формы выплаты и динамического недельного отчёта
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
    document.getElementById("pay-emp").innerHTML = employees
      .map((e) => `<option value="${e.id}">${e.name}</option>`)
      .join("");
  } else {
    document.getElementById("payment-card").classList.add("hidden");
  }
}

// Запись выплаты зарплаты с блокировкой кнопки от двойного нажатия и проверкой на дубль
async function addPayment() {
  const empSelect = document.getElementById("pay-emp");
  const empId = empSelect.value;
  const empName = empSelect.options[empSelect.selectedIndex]?.text || empId;
  const date = document.getElementById("pay-date").value;
  const amount = Number(document.getElementById("pay-amount").value) || 0;

  if (amount <= 0) return alert("Введите сумму выплаты");

  const hasDuplicate = (APP_DATA?.payments || []).some(
    (p) =>
      String(p.empId).trim() === String(empId).trim() &&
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
    await apiPost({ action: "add_payment", empId, date, amount });
    document.getElementById("pay-amount").value = "";
    await loadData();
  } finally {
    if (btn) btn.disabled = false;
    document.getElementById("loader").style.display = "none";
  }
}
