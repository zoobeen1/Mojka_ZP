let APP_KEY = localStorage.getItem("wash_key") || "";
let APP_DATA = null;
let CURRENT_REV = 0;
let SYNC_TIMER = null;
let IS_SYNCING = false;

let INITIAL_PAGE_TAG = "";
let LAST_CODE_CHECK_TS = 0;
const CODE_CHECK_COOLDOWN = 4 * 60 * 1000;

// Форматирование YYYY-MM-DD в компактный вид "24 Ноя"
function formatHumanDate(isoStr) {
  if (!isoStr || !String(isoStr).includes("-")) return isoStr || "";
  const p = String(isoStr).split("-");
  const m = Number(p.at(1)) - 1;
  return `${Number(p.at(2))} ${MONTHS_RU.at(m) || p.at(1)}`;
}

// Локальная дата сегодняшнего дня без сдвига часового пояса
function getLocalToday() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

// Динамическая загрузка HTML-шаблонов из папки views/ в index.html
async function loadViews() {
  const parts = Array.of(
    Array.of("slot-schedule", "views/schedule.html"),
    Array.of("slot-cash", "views/cash.html"),
    Array.of("slot-salary", "views/salary.html"),
    Array.of("slot-admin", "views/admin.html"),
    Array.of("slot-notes", "views/notes.html"),
    Array.of("slot-modals", "views/modals.html")
  );
  await Promise.all(
    parts.map(async (pair) => {
      const res = await fetch(pair.at(1));
      document.getElementById(pair.at(0)).innerHTML = await res.text();
    })
  );
}

// Проверка, не заполняет ли пользователь сейчас модальное окно или поле ввода
function isUserBusy() {
  const openModal = document.querySelector(".modal-overlay:not(.hidden)");
  if (openModal) return true;
  const active = document.activeElement;
  if (active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA")) {
    return true;
  }
  return false;
}

// Короткое уведомление в верхней плашке #loader
function showToast(text, ms = 1800) {
  const loader = document.getElementById("loader");
  if (!loader) return;
  loader.textContent = text;
  loader.style.display = "block";
  setTimeout(() => {
    loader.style.display = "none";
    loader.textContent = "Синхронизация...";
  }, ms);
}

// Фиксация стартовой метки сборки при запуске приложения (по заголовкам ETag / Last-Modified)
async function initCodeVersionTag() {
  try {
    const res = await fetch(`./index.html?v=${Date.now()}`, {
      method: "HEAD",
      cache: "no-store",
    });
    const etag = res.headers.get("ETag") || "";
    const lastMod = res.headers.get("Last-Modified") || "";
    INITIAL_PAGE_TAG = `${etag}|${lastMod}`;
    LAST_CODE_CHECK_TS = Date.now();
  } catch (e) {}
}

// Проверка обновления кода при взаимодействии пользователя (не чаще 1 раза в 4 минуты)
async function checkAppCodeUpdate(force = false) {
  if (!INITIAL_PAGE_TAG || INITIAL_PAGE_TAG === "|") return;
  const now = Date.now();
  if (!force && now - LAST_CODE_CHECK_TS < CODE_CHECK_COOLDOWN) return;

  LAST_CODE_CHECK_TS = now;
  try {
    const res = await fetch(`./index.html?v=${now}`, {
      method: "HEAD",
      cache: "no-store",
    });
    const etag = res.headers.get("ETag") || "";
    const lastMod = res.headers.get("Last-Modified") || "";
    const curTag = `${etag}|${lastMod}`;

    if (curTag !== "|" && curTag !== INITIAL_PAGE_TAG) {
      showToast("✨ Вышло обновление, перезагрузка...", 2000);
      setTimeout(() => location.reload(), 1200);
    }
  } catch (e) {}
}

// Загрузка актуальных данных из Google Таблицы (silent = true для незаметного автообновления)
async function loadData(silent = false) {
  if (!APP_KEY) {
    APP_KEY = prompt("Введите ваш пароль доступа:");
    if (!APP_KEY) return;
    localStorage.setItem("wash_key", APP_KEY.trim());
    APP_KEY = APP_KEY.trim();
  }

  if (IS_SYNCING) return;
  IS_SYNCING = true;

  const loader = document.getElementById("loader");
  if (!silent && loader) {
    loader.textContent = "Синхронизация...";
    loader.style.display = "block";
  }

  try {
    const res = await fetch(
      `${API_URL}?key=${encodeURIComponent(APP_KEY)}&t=${Date.now()}`
    );
    const data = await res.json();
    if (data.error) {
      localStorage.removeItem("wash_key");
      APP_KEY = "";
      alert(data.error);
      location.reload();
      return;
    }
    APP_DATA = data;
    CURRENT_REV = Number(data.rev) || CURRENT_REV;
    renderApp(data);
    if (silent) {
      showToast("🔄 Данные обновлены");
    }
  } catch (err) {
    if (!silent) {
      alert("Ошибка связи с сервером. Проверьте интернет.");
    }
  } finally {
    IS_SYNCING = false;
    if (!silent && loader) {
      loader.style.display = "none";
    }
  }
}

// Тихая фоновая проверка: изменилась ли версия данных (rev) на сервере
async function checkServerUpdates() {
  if (!APP_KEY || !APP_DATA || IS_SYNCING || document.hidden) return;
  if (isUserBusy()) return;

  try {
    const res = await fetch(
      `${API_URL}?action=ping&key=${encodeURIComponent(
        APP_KEY
      )}&t=${Date.now()}`
    );
    const info = await res.json();
    const serverRev = Number(info.rev) || 0;
    if (serverRev > CURRENT_REV) {
      await loadData(true);
    }
  } catch (e) {}
}

// Запуск периодической синхронизации данных (раз в 20 сек и при возврате на вкладку)
function startAutoSync() {
  if (SYNC_TIMER) clearInterval(SYNC_TIMER);
  SYNC_TIMER = setInterval(checkServerUpdates, 20000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkServerUpdates();
  });
}

// Отправка изменений на сервер с защитой от конфликтов и проверкой свежести кода после сохранения
async function apiPost(payload) {
  payload.key = APP_KEY;
  const res = await fetch(API_URL, {
    method: "POST",
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (data.error) {
    alert(data.error);
    await loadData();
    return false;
  }
  if (data.rev) {
    CURRENT_REV = Number(data.rev);
  }
  checkAppCodeUpdate();
  return true;
}

// Смена пароля текущего пользователя
async function changePassword() {
  const newPass = prompt("Введите новый пароль (минимум 3 символа):");
  if (!newPass) return;
  if (newPass.trim().length < 3) return alert("Слишком короткий пароль");

  document.getElementById("loader").style.display = "block";
  const ok = await apiPost({ action: "change_pass", newPass: newPass.trim() });
  document.getElementById("loader").style.display = "none";
  if (ok) {
    localStorage.setItem("wash_key", newPass.trim());
    APP_KEY = newPass.trim();
    alert("Пароль успешно изменён!");
  }
}

// Выход из аккаунта и очистка сохранённого пароля
function logout() {
  localStorage.removeItem("wash_key");
  location.reload();
}
