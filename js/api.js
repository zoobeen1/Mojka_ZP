let APP_KEY = localStorage.getItem("wash_key") || "";
let APP_DATA = null;
let CURRENT_REV = 0;
let SYNC_TIMER = null;
let IS_SYNCING = false;
let IS_FLUSHING_OUTBOX = false;
let INITIAL_PAGE_TAG = "";
let LAST_CODE_CHECK_TS = 0;

const OUTBOX_STORAGE_KEY = "wash_outbox_queue";
const DATA_CACHE_PREFIX = "wash_cached_data_";
const CODE_CHECK_COOLDOWN = 4 * 60 * 1000;

// Чтение локальной очереди неотправленных действий из localStorage
function getOutboxQueue() {
  try {
    const raw = localStorage.getItem(OUTBOX_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}
// Сохранение локальной очереди неотправленных действий в localStorage
function saveOutboxQueue(list) {
  try {
    localStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(list || []));
  } catch (e) {}
}
// Чтение последних сохранённых данных приложения из localStorage для мгновенного старта
function getCachedAppData() {
  if (!APP_KEY) return null;
  try {
    const raw = localStorage.getItem(DATA_CACHE_PREFIX + APP_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}
// Сохранение свежих данных приложения в localStorage
function saveCachedAppData(data) {
  if (!APP_KEY || !data) return;
  try {
    localStorage.setItem(DATA_CACHE_PREFIX + APP_KEY, JSON.stringify(data));
  } catch (e) {}
}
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
function showToast(text, ms = 2200) {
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
// Загрузка актуальных данных из Google Таблицы (с мгновенным показом кэша при старте и параллельной загрузкой views)
async function loadData(silent = false, viewsPromise = null) {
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
    const fetchPromise = (async () => {
      await flushOutboxQueue(true);
      const res = await fetch(
        `${API_URL}?key=${encodeURIComponent(APP_KEY)}&t=${Date.now()}`
      );
      return await res.json();
    })();

    const [data] = await Promise.all([
      fetchPromise,
      viewsPromise || Promise.resolve(),
    ]);

    if (data.error) {
      localStorage.removeItem("wash_key");
      localStorage.removeItem(DATA_CACHE_PREFIX + APP_KEY);
      APP_KEY = "";
      alert(data.error);
      location.reload();
      return;
    }

    const prevRev = CURRENT_REV;
    APP_DATA = data;
    CURRENT_REV = Number(data.rev) || CURRENT_REV;
    saveCachedAppData(data);
    renderApp(data);

    if (silent && prevRev > 0 && CURRENT_REV > prevRev) {
      showToast("🔄 Данные обновлены");
    }
  } catch (err) {
    const qLen = getOutboxQueue().length;
    if (!silent) {
      alert(
        qLen > 0
          ? `Нет связи с сервером. В очереди на отправку: ${qLen} (отправятся автоматически при появлении сети).`
          : "Ошибка: " + (err?.message || err)
      );
    }
  } finally {
    IS_SYNCING = false;
    if (loader) {
      loader.style.display = "none";
    }
  }
}

// Тихая фоновая проверка: сперва доотправляем очередь, затем проверяем ревизию (rev) на сервере
async function checkServerUpdates() {
  if (!APP_KEY || !APP_DATA || IS_SYNCING || document.hidden) return;
  if (isUserBusy()) return;

  if (getOutboxQueue().length > 0) {
    const sentCount = await flushOutboxQueue(false);
    if (sentCount > 0) {
      await loadData(true);
      return;
    }
  }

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
// Запуск периодической синхронизации и слушателя восстановления интернета (online)
function startAutoSync() {
  if (SYNC_TIMER) clearInterval(SYNC_TIMER);
  SYNC_TIMER = setInterval(checkServerUpdates, 20000);
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) checkServerUpdates();
  });
  window.addEventListener("online", async () => {
    const sent = await flushOutboxQueue(false);
    if (sent > 0) {
      await loadData(true);
    }
  });
}
// Отправка одного пакета на сервер по сети
async function sendRawPayload(payload) {
  const bodyObj = Object.assign({}, payload, { key: APP_KEY });
  const res = await fetch(API_URL, {
    method: "POST",
    body: JSON.stringify(bodyObj),
  });
  return await res.json();
}
// Поочерёдная доотправка всех накопленных в localStorage действий при появлении сети
async function flushOutboxQueue(quiet = false) {
  if (IS_FLUSHING_OUTBOX || !APP_KEY) return 0;
  const queue = getOutboxQueue();
  if (!queue.length) return 0;

  IS_FLUSHING_OUTBOX = true;
  let sentCount = 0;

  try {
    while (true) {
      const currentQueue = getOutboxQueue();
      if (!currentQueue.length) break;
      const item = currentQueue.at(0);

      try {
        const data = await sendRawPayload(item);
        if (data.error) {
          alert(`Отложенное действие отклонено сервером: ${data.error}`);
        } else if (data.rev) {
          CURRENT_REV = Number(data.rev);
        }
        currentQueue.shift();
        saveOutboxQueue(currentQueue);
        sentCount += 1;
      } catch (netErr) {
        break;
      }
    }

    if (sentCount > 0 && !quiet) {
      showToast(`✅ Доотправлено из очереди: ${sentCount}`, 2500);
    }
  } finally {
    IS_FLUSHING_OUTBOX = false;
  }

  return sentCount;
}
// Отправка изменений на сервер с предварительным сохранением в офлайн-очередь localStorage
async function apiPost(payload) {
  const item = Object.assign({}, payload, {
    reqId: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
  });

  const queue = getOutboxQueue();
  queue.push(item);
  saveOutboxQueue(queue);

  if (queue.length > 1) {
    const sent = await flushOutboxQueue(true);
    if (getOutboxQueue().length === 0) {
      checkAppCodeUpdate();
      return true;
    }
    if (sent === 0) {
      alert(
        `Нет интернета! Действие сохранено в очередь (${
          getOutboxQueue().length
        }) и отправится автоматически при восстановлении связи.`
      );
      return false;
    }
  }

  try {
    const data = await sendRawPayload(item);
    const updatedQueue = getOutboxQueue().filter((q) => q.reqId !== item.reqId);
    saveOutboxQueue(updatedQueue);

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
  } catch (err) {
    console.error(err);
    const qCount = getOutboxQueue().length;
    alert(
      `⚠️ Пропал интернет! Данные НЕ потеряны — они сохранены в очередь (${qCount}) и отправятся автоматически, как только появится сеть.`
    );
    return false;
  }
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
// Выход из аккаунта и очистка сохранённого пароля и кэша
function logout() {
  if (APP_KEY) localStorage.removeItem(DATA_CACHE_PREFIX + APP_KEY);
  localStorage.removeItem("wash_key");
  location.reload();
}
