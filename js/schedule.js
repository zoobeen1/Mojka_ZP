// Отрисовка графика смен на текущую неделю внутри #schedule-list
function renderSchedule(data) {
  const { perms, employees, calendar } = data;
  const empMap = {};
  employees.forEach((e) => (empMap[e.id] = e.name));

  const calDiv = document.getElementById("schedule-list");
  if (!calDiv) return;
  calDiv.innerHTML = "";
  const todayStr = getLocalToday();

  const now = new Date();
  now.setHours(0, 0, 0, 0);
  const dow = now.getDay() === 0 ? 7 : now.getDay();
  const mon = new Date(now);
  mon.setDate(now.getDate() - (dow - 1));
  const sun = new Date(mon);
  sun.setDate(mon.getDate() + 6);

  const recentCal = calendar.filter((item) => {
    const parts = item.date.split("-");
    const d = new Date(
      Number(parts.at(0)),
      Number(parts.at(1)) - 1,
      Number(parts.at(2))
    );
    return d >= mon && d <= sun;
  });

  recentCal.forEach((item) => {
    const isToday = item.date === todayStr;
    const isDone = item.status === "Отработано";
    const canEdit = isDone ? perms.edit_done : perms.edit_plan;
    const stClass = isDone
      ? "st-done"
      : item.status === "Отмена"
      ? "st-off"
      : "st-plan";

    const card = document.createElement("div");
    card.className = `shift-card ${isToday ? "today" : ""} ${
      item.status === "Отмена" ? "is-off" : ""
    }`;

    let empHtml = `<div class="badge-view" style="background:#f1f5f9;">${
      empMap[item.empId] || item.empId
    }</div>`;
    let stHtml = `<div class="badge-view ${stClass}">${
      item.status === "Отмена" ? "Вых / Авария" : item.status
    }</div>`;

    if (canEdit) {
      const empOpts = employees
        .map(
          (e) =>
            `<option value="${e.id}" ${e.id === item.empId ? "selected" : ""}>${
              e.name
            }</option>`
        )
        .join("");
      const stOpts = Array.of(
        "План",
        "Отмена",
        ...(perms.edit_done ? ["Отработано"] : [])
      )
        .map(
          (s) =>
            `<option value="${s}" ${s === item.status ? "selected" : ""}>${
              s === "Отмена" ? "Вых / Авария" : s
            }</option>`
        )
        .join("");

      empHtml = `<select class="clean-select" id="emp-${item.row}" onchange="saveShift(${item.row})">${empOpts}</select>`;
      stHtml = `<select class="st-select ${stClass}" id="st-${item.row}" onchange="saveShift(${item.row})">${stOpts}</select>`;
    }

    card.innerHTML = `
      <div class="date-head">
        <span class="date-main">${
          isToday ? '<span class="today-dot"></span>' : ""
        }${formatHumanDate(item.date)}</span>
        <span class="date-dow">${DAYS_SHORT.at(item.dow) || ""}</span>
      </div>
      <div class="controls-box">${empHtml}${stHtml}</div>
    `;
    calDiv.appendChild(card);
  });
}

// Сохранение изменений по смене в Google Таблицу
async function saveShift(row) {
  const empId = document.getElementById(`emp-${row}`).value;
  const status = document.getElementById(`st-${row}`).value;
  document.getElementById("loader").style.display = "block";
  await apiPost({ action: "update_shift", row, empId, status });
  await loadData();
}

// Переключение между главным графиком, отчётом по неделям и персональным отчётом сотрудника
function toggleSchedSub(sub) {
  document
    .getElementById("sched-main-view")
    .classList.toggle("hidden", sub !== "main");
  document
    .getElementById("sched-weeks-view")
    .classList.toggle("hidden", sub !== "weeks");
  document
    .getElementById("sched-emp-view")
    .classList.toggle("hidden", sub !== "emp");
  if (sub === "weeks") initWeeklyScheduleReport();
}

// Заполнение выпадающего списка недель из календаря для быстрого фильтра при печати
function initWeeklyScheduleReport() {
  if (!APP_DATA || !APP_DATA.calendar) return;
  const weeksMap = {};

  APP_DATA.calendar.forEach((item) => {
    if (!item.date) return;
    const parts = item.date.split("-");
    const d = new Date(
      Number(parts.at(0)),
      Number(parts.at(1)) - 1,
      Number(parts.at(2))
    );
    const dow = d.getDay() === 0 ? 7 : d.getDay();
    const mon = new Date(d);
    mon.setDate(d.getDate() - (dow - 1));
    const monIso = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(mon.getDate()).padStart(2, "0")}`;
    weeksMap[monIso] = true;
  });

  const sortedWeeks = Object.keys(weeksMap).sort().reverse();
  const sel = document.getElementById("sched-week-filter");
  if (!sortedWeeks.length) {
    sel.innerHTML = `<option value="all">Нет данных</option>`;
    document.getElementById("sched-weeks-box").innerHTML =
      '<div class="u-muted txt-sm">Пока нет записей в графике</div>';
    return;
  }

  const opts = [
    `<option value="all">Все недели (${sortedWeeks.length})</option>`,
  ];
  sortedWeeks.forEach((wIso) => {
    const p = wIso.split("-");
    opts.push(
      `<option value="${wIso}">Неделя от ${Number(p.at(2))}.${p.at(1)}</option>`
    );
  });
  sel.innerHTML = opts.join("");
  renderWeeklyScheduleReport();
}
// Поиск записей дежурного за конкретную дату смены строго по ID сотрудника (с обратной совместимостью по имени)
function getShiftMatchedNotes(dateIso, empId, empName) {
  const targetId = String(empId || "").trim();
  const targetName = String(empName || "").trim();
  if (!dateIso || (!targetId && !targetName) || !APP_DATA?.notes) return [];

  const isSameWorker = (val) => {
    const v = String(val || "").trim();
    if (!v) return false;
    return v === targetId || (targetName && v === targetName);
  };

  return APP_DATA.notes.filter((n) => {
    if (n.status === "Инфо") {
      return n.date === dateIso && isSameWorker(n.who);
    }
    if (n.status === "Решено") {
      return n.resolvedDate === dateIso && isSameWorker(n.resolvedBy);
    }
    return false;
  });
}

// Открытие модального окна с записями дежурного за выбранную смену
function openShiftNotesModal(dateIso, empId) {
  if (!APP_DATA) return;
  const targetId = String(empId).trim();
  const emp = (APP_DATA.employees || []).find(
    (e) => String(e.id).trim() === targetId
  );
  const empName = emp ? emp.name : targetId;
  const matched = getShiftMatchedNotes(dateIso, targetId, empName);
  if (!matched.length) return;

  const empMap = {};
  (APP_DATA.employees || []).forEach(
    (e) => (empMap[String(e.id).trim()] = e.name)
  );

  document.getElementById(
    "shift-notes-title"
  ).textContent = `Работы: ${formatHumanDate(dateIso)} · ${empName}`;
  document.getElementById("shift-notes-list").innerHTML = matched
    .map((n) => {
      const isDone = n.status === "Решено";
      const badgeClass = isDone ? "is-done" : "is-info";
      const badgeText = isDone ? "✅ Решено" : "ℹ️ Инфо";
      const solverName = n.resolvedBy
        ? empMap[n.resolvedBy] || n.resolvedBy
        : "";
      return `
        <div class="note-card">
          <div class="u-between u-mb-sm">
            <span class="log-meta"><b>${n.target}</b></span>
            <span class="note-badge ${badgeClass}">${badgeText}</span>
          </div>
          <div class="note-text">${n.text}</div>
          ${
            n.resolution
              ? `<div class="note-res">🛠️ ${
                  n.resolvedDate || solverName
                    ? `${
                        n.resolvedDate ? formatHumanDate(n.resolvedDate) : ""
                      }${n.resolvedDate && solverName ? ", " : ""}${
                        solverName ? `<b>${solverName}</b>` : ""
                      }: `
                    : ""
                }${n.resolution}</div>`
              : ""
          }
        </div>
      `;
    })
    .join("");

  document.getElementById("shift-notes-modal").classList.remove("hidden");
}

// Закрытие модального окна записей за смену
function closeShiftNotesModal() {
  document.getElementById("shift-notes-modal").classList.add("hidden");
}

// Генерация печатного отчёта по неделям с кликабельными фамилиями сотрудников
function renderWeeklyScheduleReport() {
  if (!APP_DATA || !APP_DATA.calendar) return;
  const filterWeek = document.getElementById("sched-week-filter").value;
  const empMap = {};
  (APP_DATA.employees || []).forEach((e) => (empMap[e.id] = e.name));

  const grouped = {};
  APP_DATA.calendar.forEach((item) => {
    if (!item.date) return;
    const parts = item.date.split("-");
    const d = new Date(
      Number(parts.at(0)),
      Number(parts.at(1)) - 1,
      Number(parts.at(2))
    );
    const dow = d.getDay() === 0 ? 7 : d.getDay();
    const mon = new Date(d);
    mon.setDate(d.getDate() - (dow - 1));
    const monIso = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(
      2,
      "0"
    )}-${String(mon.getDate()).padStart(2, "0")}`;

    if (filterWeek !== "all" && monIso !== filterWeek) return;
    if (!grouped[monIso]) grouped[monIso] = [];
    grouped[monIso].push(item);
  });

  const weeks = Object.keys(grouped).sort().reverse();
  const box = document.getElementById("sched-weeks-box");
  if (!weeks.length) {
    box.innerHTML =
      '<div class="u-muted txt-sm">Нет смен за выбранный период</div>';
    return;
  }

  let html = "";
  weeks.forEach((wIso) => {
    const wp = wIso.split("-");
    const weekTitle = `Неделя от ${Number(wp.at(2))}.${wp.at(1)}.${wp.at(0)}`;
    const dayItems = grouped[wIso]
      .slice()
      .sort((a, b) => a.date.localeCompare(b.date));

    const empCounts = {};
    const rowsHtml = dayItems
      .map((item) => {
        const dp = item.date.split("-");
        const shortD = `${Number(dp.at(2))}.${dp.at(1)}`;
        const dowName = DAYS_SHORT.at(item.dow) || "";
        const eid = String(item.empId).trim();
        const eName = empMap[eid] || eid;
        const isDone = item.status === "Отработано";
        const isOff = item.status === "Отмена";

        if (isDone) {
          empCounts[eName] = (empCounts[eName] || 0) + 1;
        }

        const stText = isDone
          ? "✅ Отработано"
          : isOff
          ? "❌ Вых / Авария"
          : "⏳ План";
        const stColor = isDone ? "#15803d" : isOff ? "#dc2626" : "#64748b";

        const matchedNotes = getShiftMatchedNotes(item.date, eid, eName);
        const dateHtml = matchedNotes.length
          ? `<span class="u-blue u-bold u-clickable" onclick="openShiftNotesModal('${item.date}', '${eid}')">${shortD}</span> (${dowName})`
          : `<b>${shortD}</b> (${dowName})`;

        return `
          <tr>
            <td>${dateHtml}</td>
            <td>
              <span class="u-blue u-bold u-clickable" onclick="openEmpWorkReport('${eid}', '${wIso}')">
                ${eName}
              </span>
            </td>
            <td style="color:${stColor};font-size:12px;">${stText}</td>
          </tr>
        `;
      })
      .join("");

    const summaryBadges = Object.keys(empCounts).length
      ? Object.keys(empCounts)
          .map((name) => `${name}: <b>${empCounts[name]}</b>`)
          .join(" · ")
      : "отработанных смен пока нет";

    html += `
      <div style="margin-bottom:16px;border:1px solid #cbd5e1;border-radius:10px;overflow:hidden;">
        <div style="background:#eff6ff;padding:8px 10px;font-weight:800;font-size:13px;color:#1e3a8a;display:flex;justify-content:space-between;align-items:center;">
          <span>📅 ${weekTitle}</span>
        </div>
        <table class="rep-table" style="margin:0;">
          <thead>
            <tr>
              <th>Дата</th>
              <th>Сотрудник</th>
              <th>Статус</th>
            </tr>
          </thead>
          <tbody>${rowsHtml}</tbody>
        </table>
        <div style="background:#f8fafc;padding:8px 10px;font-size:12px;color:#334155;border-top:1px solid #e2e8f0;">
          <b>Итого отработано смен:</b> ${summaryBadges}
        </div>
      </div>
    `;
  });

  box.innerHTML = html;
}

let CUR_EMP_REP = {
  empId: "",
  mode: "week",
  defaultWeek: "",
  defaultMonth: "",
};

// Открытие персонального отчёта выработки сотрудника по клику из таблицы недель
function openEmpWorkReport(empId, weekMonIso) {
  if (!APP_DATA) return;
  const emp = (APP_DATA.employees || []).find(
    (e) => String(e.id).trim() === String(empId).trim()
  );
  CUR_EMP_REP = {
    empId: String(empId).trim(),
    mode: "week",
    defaultWeek: weekMonIso || "",
    defaultMonth: weekMonIso ? weekMonIso.slice(0, 7) : "",
  };

  document.getElementById("emp-rep-title").textContent = `Выработка: ${
    emp ? emp.name : empId
  }`;
  toggleSchedSub("emp");
  switchEmpWorkMode("week");
}

// Переключение режима персонального отчёта ("За неделю" или "За месяц")
function switchEmpWorkMode(mode) {
  CUR_EMP_REP.mode = mode;
  document
    .getElementById("emp-mode-week")
    .classList.toggle("active", mode === "week");
  document
    .getElementById("emp-mode-month")
    .classList.toggle("active", mode === "month");

  const sel = document.getElementById("emp-rep-period");
  const cal = APP_DATA?.calendar || [];

  if (mode === "week") {
    const weeksSet = new Set();
    if (CUR_EMP_REP.defaultWeek) weeksSet.add(CUR_EMP_REP.defaultWeek);
    cal.forEach((c) => {
      if (!c.date) return;
      const p = c.date.split("-");
      const d = new Date(Number(p.at(0)), Number(p.at(1)) - 1, Number(p.at(2)));
      const dow = d.getDay() === 0 ? 7 : d.getDay();
      const mon = new Date(d);
      mon.setDate(d.getDate() - (dow - 1));
      const mIso = `${mon.getFullYear()}-${String(mon.getMonth() + 1).padStart(
        2,
        "0"
      )}-${String(mon.getDate()).padStart(2, "0")}`;
      weeksSet.add(mIso);
    });

    const sortedWeeks = Array.from(weeksSet).sort().reverse();
    sel.innerHTML = sortedWeeks
      .map((wIso) => {
        const p = wIso.split("-");
        const selected = wIso === CUR_EMP_REP.defaultWeek ? "selected" : "";
        return `<option value="${wIso}" ${selected}>Неделя от ${Number(
          p.at(2)
        )}.${p.at(1)}.${p.at(0)}</option>`;
      })
      .join("");
  } else {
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
    if (CUR_EMP_REP.defaultMonth) ymSet.add(CUR_EMP_REP.defaultMonth);
    cal.forEach((c) => {
      if (c.date) ymSet.add(c.date.slice(0, 7));
    });

    const sortedYm = Array.from(ymSet).sort().reverse();
    sel.innerHTML = sortedYm
      .map((ym) => {
        const p = ym.split("-");
        const label = `${MONTHS_FULL.at(Number(p.at(1)) - 1) || p.at(1)} ${p.at(
          0
        )}`;
        const selected = ym === CUR_EMP_REP.defaultMonth ? "selected" : "";
        return `<option value="${ym}" ${selected}>${label}</option>`;
      })
      .join("");
  }

  renderEmpWorkReport();
}

// Отрисовка списка отработанных смен и начисленного заработка сотрудника за выбранную неделю или месяц
function renderEmpWorkReport() {
  if (!APP_DATA) return;
  const periodVal = document.getElementById("emp-rep-period").value;
  const canViewFin = Boolean(APP_DATA.perms?.view_fin);
  const box = document.getElementById("emp-rep-box");

  const items = (APP_DATA.calendar || [])
    .filter((c) => {
      if (String(c.empId).trim() !== CUR_EMP_REP.empId) return false;
      if (c.status !== "Отработано" || !c.date) return false;
      if (CUR_EMP_REP.mode === "week") {
        const p = c.date.split("-");
        const d = new Date(
          Number(p.at(0)),
          Number(p.at(1)) - 1,
          Number(p.at(2))
        );
        const dow = d.getDay() === 0 ? 7 : d.getDay();
        const mon = new Date(d);
        mon.setDate(d.getDate() - (dow - 1));
        const mIso = `${mon.getFullYear()}-${String(
          mon.getMonth() + 1
        ).padStart(2, "0")}-${String(mon.getDate()).padStart(2, "0")}`;
        return mIso === periodVal;
      }
      return c.date.startsWith(periodVal);
    })
    .slice()
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!items.length) {
    box.innerHTML =
      '<div class="u-muted txt-sm">За выбранный период отработанных смен нет</div>';
    return;
  }

  let totalEarned = 0;
  const rowsHtml = items
    .map((item) => {
      const dp = item.date.split("-");
      const shortD = `${Number(dp.at(2))}.${dp.at(1)}`;
      const dowName = DAYS_SHORT.at(item.dow) || "";
      const rateVal = Number(item.rate) || 0;
      totalEarned += rateVal;

      return `
        <tr>
          <td><b>${shortD}</b> (${dowName})</td>
          <td>✅ Отработано</td>
          ${canViewFin ? `<td class="u-right u-bold">${rateVal} грн</td>` : ""}
        </tr>
      `;
    })
    .join("");

  box.innerHTML = `
    <div class="table-wrap u-mb-md">
      <table class="rep-table">
        <thead>
          <tr>
            <th>Дата</th>
            <th>Статус</th>
            ${canViewFin ? '<th class="u-right">Ставка</th>' : ""}
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
    </div>
    <div class="grand-total-bar">
      <span>Отработано смен: ${items.length}</span>
      ${canViewFin ? `<span>Заработано: ${totalEarned} грн</span>` : ""}
    </div>
  `;
}
