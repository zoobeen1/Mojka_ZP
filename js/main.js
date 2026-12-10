// Переключение основных вкладок в нижней навигации (График, Финансы, Заметки, Журнал, Права)
function switchTab(tabId, title, btn) {
  checkAppCodeUpdate();
  document
    .querySelectorAll(".tab-view")
    .forEach((el) => el.classList.add("hidden"));
  document
    .querySelectorAll(".nav-item")
    .forEach((el) => el.classList.remove("active"));
  document.getElementById(`tab-${tabId}`).classList.remove("hidden");
  btn.classList.add("active");
  document.getElementById("page-title").textContent = title;
  if (tabId === "schedule" && typeof toggleSchedSub === "function") {
    toggleSchedSub("main");
  }
  if (tabId === "finance") {
    showFinSub("main");
    toggleCashSub("main");
  }
}

// Переключение между разделами "Касса и боксы" и "З/П" внутри вкладки Финансы
function switchFinMode(mode) {
  checkAppCodeUpdate();
  document
    .getElementById("mode-cash")
    .classList.toggle("hidden", mode !== "cash");
  document
    .getElementById("mode-fin")
    .classList.toggle("hidden", mode !== "salary");
  document
    .getElementById("seg-cash")
    .classList.toggle("active", mode === "cash");
  document
    .getElementById("seg-salary")
    .classList.toggle("active", mode === "salary");
  if (mode === "cash") toggleCashSub("main");
}

// Отрисовка панели администратора: настройки кассы и ставки, таблица прав ролей и журнал действий
function renderAdmin(data) {
  const { user, allPerms, logs } = data;
  if (user.role !== "admin" || !allPerms) return;

  document.getElementById("nav-logs").classList.remove("hidden");
  document.getElementById("nav-perms").classList.remove("hidden");

  const baseInput = document.getElementById("set-cash-base");
  if (baseInput) baseInput.value = data.cashBase || 4500;

  const rateInput = document.getElementById("set-shift-rate");
  if (rateInput) rateInput.value = data.shiftRate || 750;

  let tableHtml = `<table style="width:100%;font-size:13px;border-collapse:collapse;">
    <tr style="border-bottom:1px solid #e2e8f0;color:#64748b;">
      <th style="text-align:left;padding:6px 0;">Действие</th>
      <th style="text-align:center;">Manager</th>
      <th style="text-align:center;">Viewer</th>
    </tr>`;
  Object.keys(PERM_LABELS).forEach((k) => {
    tableHtml += `<tr style="border-bottom:1px solid #f1f5f9;">
      <td style="padding:8px 0;">${PERM_LABELS[k]}</td>
      <td style="text-align:center;"><input type="checkbox" id="pm-manager-${k}" ${
      allPerms.manager[k] ? "checked" : ""
    } style="width:18px;height:18px;"></td>
      <td style="text-align:center;"><input type="checkbox" id="pm-viewer-${k}" ${
      allPerms.viewer[k] ? "checked" : ""
    } style="width:18px;height:18px;"></td>
    </tr>`;
  });
  tableHtml += `</table>`;
  document.getElementById("perms-box").innerHTML = tableHtml;

  document.getElementById("logs-list").innerHTML = logs
    .slice()
    .reverse()
    .map(
      (l) => `
    <div class="log-row">
      <div class="log-meta">${l.time} · ${l.who} (${l.source})</div>
      <div>${l.action}</div>
    </div>
  `
    )
    .join("");
}

// Сохранение изменённых настроек прав доступа в Google Таблицу
async function savePerms() {
  const keys = Object.keys(PERM_LABELS);
  const newPerms = { manager: {}, viewer: {} };
  keys.forEach((k) => {
    newPerms.manager[k] = document.getElementById(`pm-manager-${k}`).checked;
    newPerms.viewer[k] = document.getElementById(`pm-viewer-${k}`).checked;
  });
  document.getElementById("loader").style.display = "block";
  await apiPost({ action: "save_perms", perms: newPerms });
  await loadData();
}

// Сохранение норматива операционной кассы и ставки за смену в лист Настройки
async function saveSettings() {
  const newBase = Number(document.getElementById("set-cash-base").value);
  const newRate = Number(document.getElementById("set-shift-rate").value);
  if (!newBase || newBase < 0)
    return alert("Введите корректную сумму норматива кассы");
  if (!newRate || newRate <= 0)
    return alert("Введите корректную ставку за смену");

  document.getElementById("loader").style.display = "block";
  await apiPost({
    action: "save_settings",
    cashBase: newBase,
    shiftRate: newRate,
  });
  await loadData();
}

// Открытие модального окна настройки недельного шаблона смен (Пн–Вс, только сотрудники)
function openTemplateModal() {
  if (!APP_DATA) return;
  checkAppCodeUpdate();
  const DAYS_NAMES = Array.of("", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс");
  const tplList = APP_DATA.template || [];
  const emps = APP_DATA.employees || [];
  const box = document.getElementById("tpl-rows-box");

  box.innerHTML = Array.of(1, 2, 3, 4, 5, 6, 7)
    .map((dayNum) => {
      const cur = tplList.find((t) => Number(t.day) === dayNum) || {
        empId: emps.at(0)?.id || "",
      };
      const empOpts = emps
        .map(
          (e) =>
            `<option value="${e.id}" ${
              String(e.id) === String(cur.empId) ? "selected" : ""
            }>${e.name}</option>`
        )
        .join("");

      return `
        <div class="tpl-row">
          <div class="tpl-day">${DAYS_NAMES.at(dayNum)}</div>
          <select id="tpl-emp-${dayNum}" class="u-input tpl-emp">${empOpts}</select>
        </div>
      `;
    })
    .join("");

  document.getElementById("tpl-modal").classList.remove("hidden");
}

// Закрытие модального окна шаблона смен
function closeTemplateModal() {
  document.getElementById("tpl-modal").classList.add("hidden");
}

// Сохранение обновлённого шаблона смен (Пн–Вс) в Google Таблицу (без ставок)
async function saveTemplate() {
  const rows = [];
  for (let d = 1; d <= 7; d++) {
    const empId = document.getElementById(`tpl-emp-${d}`).value;
    rows.push({ day: d, empId });
  }

  closeTemplateModal();
  document.getElementById("loader").style.display = "block";
  await apiPost({ action: "save_template", rows });
  await loadData();
}
let IS_FIRST_RENDER = true;
// Главная функция отрисовки всего интерфейса после получения данных с сервера (с сохранением открытого экрана при автообновлении)
function renderApp(data) {
  const { user, perms } = data;
  document.getElementById("user-info").textContent = `${user.name}`;

  renderSchedule(data);

  const showCash = Boolean(perms.view_cash);
  const showSal = Boolean(perms.view_fin);

  if (!showCash && !showSal) {
    document.getElementById("nav-finance").classList.add("hidden");
  } else {
    document.getElementById("nav-finance").classList.remove("hidden");
    document
      .getElementById("fin-switcher")
      .classList.toggle("hidden", !(showCash && showSal));

    if (showCash) {
      document
        .getElementById("cash-add-box")
        .classList.toggle("hidden", !perms.add_cash);
      renderCashStats();
      if (
        !document
          .getElementById("cash-dispatches-view")
          .classList.contains("hidden")
      ) {
        renderDispatchesList();
      }
    }

    if (IS_FIRST_RENDER) {
      switchFinMode(showCash ? "cash" : "salary");
    }
  }

  renderSalary(data);
  renderAdmin(data);
  renderNotes();
  if (
    !document.getElementById("notes-archive-view").classList.contains("hidden")
  ) {
    renderNotesArchive();
  }

  IS_FIRST_RENDER = false;
}

// Получение даты последнего обновления кода из GitHub (zoobeen1/Mojka_ZP) или заголовка сервера
async function updateAppVersionLabel() {
  const verEl = document.getElementById("app-version");
  if (!verEl) return;

  let latestDate = null;

  try {
    if (typeof GITHUB_REPO !== "undefined" && GITHUB_REPO.includes("/")) {
      const ghApiUrl = [
        "https:/",
        "api.github.com",
        "repos",
        GITHUB_REPO,
        "commits?per_page=1",
      ].join("/");
      const res = await fetch(ghApiUrl);
      if (res.ok) {
        const list = await res.json();
        const ghDateStr = list?.at(0)?.commit?.committer?.date;
        if (ghDateStr) latestDate = new Date(ghDateStr);
      }
    }
  } catch (e) {}

  if (!latestDate || isNaN(latestDate)) {
    try {
      const headRes = await fetch(`./js/main.js?v=${Date.now()}`, {
        method: "HEAD",
        cache: "no-store",
      });
      const lastMod = headRes.headers.get("Last-Modified");
      if (lastMod) latestDate = new Date(lastMod);
    } catch (e) {}
  }

  if (APP_DATA?.scriptUpdated) {
    const srvDate = new Date(APP_DATA.scriptUpdated);
    if (!isNaN(srvDate) && (!latestDate || srvDate > latestDate)) {
      latestDate = srvDate;
    }
  }

  if (latestDate && !isNaN(latestDate)) {
    const dd = String(latestDate.getDate()).padStart(2, "0");
    const mm = String(latestDate.getMonth() + 1).padStart(2, "0");
    const yyyy = latestDate.getFullYear();
    const hh = String(latestDate.getHours()).padStart(2, "0");
    const min = String(latestDate.getMinutes()).padStart(2, "0");
    verEl.textContent = `Автомойка · версия от ${dd}.${mm}.${yyyy} ${hh}:${min}`;
  } else {
    verEl.textContent = "Автомойка";
  }
}
// Инициализация приложения: параллельно грузим шаблоны и свежие данные, мгновенно рисуя кэш
async function initApp() {
  const viewsPromise = loadViews();
  initCodeVersionTag();

  await viewsPromise;

  const today = getLocalToday();
  document.getElementById("pay-date").value = today;
  document.getElementById("cash-date").value = today;
  document.getElementById("exp-date").value = today;
  document.getElementById("note-date").value = today;

  const cached = getCachedAppData();
  if (cached) {
    APP_DATA = cached;
    CURRENT_REV = Number(cached.rev) || 0;
    renderApp(cached);
    loadData(false);
  } else {
    await loadData(false);
  }

  updateAppVersionLabel();
  startAutoSync();
}

initApp();
