const DEFAULT_API_URL = "https://script.google.com/macros/s/AKfycbych-8hdzrLRL4R5czVcTwsmnLngbuqRHCoG1NPlUSHqzlXaOhjhOZchXOtABFxOd5k/exec";
const FETCH_TIMEOUT_MS = 25000;

const state = {
  apiUrl: localStorage.getItem("fin_api_url") || DEFAULT_API_URL,
  pin: localStorage.getItem("fin_api_pin") || "1234",
  sheet: localStorage.getItem("fin_active_sheet") || "",
  data: null,
  activeEdit: null
};

document.addEventListener("DOMContentLoaded", () => {
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      reg.addEventListener("updatefound", () => {
        const newWorker = reg.installing;
        if (!newWorker) return;
        newWorker.addEventListener("statechange", () => {
          if (newWorker.state === "activated") {
            showToast("Обновлено. Перезагрузите страницу.");
          }
        });
      });
    }).catch(() => {});
  }

  setupTabs();
  setupModals();

  if (!state.apiUrl || !state.pin) {
    openSettings();
  } else {
    fetchData();
  }
});

function showToast(msg) {
  let t = document.getElementById("toast");
  if (!t) {
    t = document.createElement("div");
    t.id = "toast";
    t.className = "toast";
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add("show");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove("show"), 3000);
}

function setupTabs() {
  document.querySelectorAll(".tab").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab, .tab-content").forEach((el) => el.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(btn.dataset.tab).classList.add("active");
    });
  });

  document.getElementById("onlyActiveExp").addEventListener("change", renderLists);
  document.getElementById("refreshBtn").addEventListener("click", fetchData);
  document.getElementById("settingsBtn").addEventListener("click", openSettings);
  document.getElementById("quickSpendBtn").addEventListener("click", openSpendModal);

  document.getElementById("sheetSelect").addEventListener("change", (e) => {
    state.sheet = e.target.value;
    localStorage.setItem("fin_active_sheet", state.sheet);
    fetchData();
  });
}

function fetchWithTimeout(url, options = {}, timeoutMs = FETCH_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return fetch(url, { ...options, signal: controller.signal })
    .finally(() => clearTimeout(timer));
}

async function safeJson(res) {
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`HTTP ${res.status}${text ? ": " + text.slice(0, 120) : ""}`);
  }
  try {
    return await res.json();
  } catch (e) {
    throw new Error("Некорректный ответ сервера");
  }
}

async function fetchData() {
  setLoading(true);
  try {
    const params = new URLSearchParams({
      pin: state.pin,
      sheet: state.sheet
    });
    const url = `${state.apiUrl}?${params.toString()}`;
    const res = await fetchWithTimeout(url);
    const json = await safeJson(res);
    if (!json.ok) throw new Error(json.error || "Ошибка загрузки");
    state.data = json.data;
    state.sheet = json.data.currentSheet;
    renderDashboard();
  } catch (err) {
    alert("Ошибка синхронизации: " + err.message);
  } finally {
    setLoading(false);
  }
}

function renderDashboard() {
  if (!state.data) return;
  const { metrics, currentSheet, availableSheets } = state.data;

  const sheetSelect = document.getElementById("sheetSelect");
  sheetSelect.innerHTML = "";
  (availableSheets || [currentSheet]).forEach((name) => {
    const opt = document.createElement("option");
    opt.value = name;
    opt.textContent = name;
    if (name === currentSheet) opt.selected = true;
    sheetSelect.appendChild(opt);
  });

  document.getElementById("subDate").textContent = `${metrics.today} • З/п: ${metrics.payday}`;
  document.getElementById("mDaily").textContent = metrics.dailyLimit;
  document.getElementById("mTomorrow").textContent = metrics.tomorrowLimit;
  document.getElementById("mBalance").textContent = metrics.balance;
  document.getElementById("mDays").textContent = metrics.daysToPayday;
  document.getElementById("mTotalFunds").textContent = metrics.totalFunds;
  document.getElementById("mTotalExp").textContent = metrics.totalExpenses;

  renderLists();
}

function parseAmount(val) {
  if (typeof val === "number") return Number.isFinite(val) ? val : 0;
  if (val === "" || val === null || val === undefined) return 0;
  const cleaned = String(val)
    .replace(/[\s\u00A0\u202F]+/g, "")
    .replace(/[^\d.,-]/g, "")
    .replace(",", ".");
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function renderLists() {
  if (!state.data) return;

  // Счета
  const accContainer = document.getElementById("accountsList");
  accContainer.innerHTML = "";
  let totalAccounts = 0;
  state.data.accounts.forEach((item) => {
    const rawNum = parseAmount(item.raw);
    const amount = rawNum !== 0 ? rawNum : parseAmount(item.formatted);
    totalAccounts += amount;
    accContainer.appendChild(createRowItem(item.name, item.formatted, item.raw, () => {
      openEditModal({
        title: `Остаток: ${item.name}`,
        action: "updateCell",
        row: item.row,
        col: item.col,
        current: item.raw
      });
    }));
  });

  const accountsTotalEl = document.getElementById("accountsTotal");
  if (accountsTotalEl) {
    accountsTotalEl.textContent = totalAccounts !== 0
      ? `${Math.round(totalAccounts).toLocaleString("ru-RU")} ₽`
      : "—";
  }

  // Поступления
  const incContainer = document.getElementById("incomesList");
  incContainer.innerHTML = "";
  let totalIncomes = 0;
  state.data.incomes.forEach((item) => {
    const rawNum = parseAmount(item.raw);
    const amount = rawNum !== 0 ? rawNum : parseAmount(item.formatted);
    totalIncomes += amount;
    incContainer.appendChild(createRowItem(item.name, item.formatted, item.raw, () => {
      openEditModal({
        title: `Поступление: ${item.name}`,
        action: "updateCell",
        row: item.row,
        col: item.col,
        current: item.raw
      });
    }));
  });

  const incomesTotalEl = document.getElementById("incomesTotal");
  if (incomesTotalEl) {
    incomesTotalEl.textContent = totalIncomes !== 0
      ? `${Math.round(totalIncomes).toLocaleString("ru-RU")} ₽`
      : "—";
  }

  // Расходы
  const expContainer = document.getElementById("expensesList");
  expContainer.innerHTML = "";
  const onlyActive = document.getElementById("onlyActiveExp").checked;
  state.data.expenses
    .filter((item) => !onlyActive || parseAmount(item.raw) > 0)
    .forEach((item) => {
      expContainer.appendChild(createRowItem(item.name, item.formatted, item.raw, () => {
        openEditModal({
          title: `Расход: ${item.name}`,
          action: "updateExpense",
          row: item.row,
          current: item.raw
        });
      }));
    });
}

function createRowItem(title, formattedVal, rawVal, onClick) {
  const div = document.createElement("div");
  div.className = "list-item";
  const isEmpty = rawVal === "" || rawVal === null || parseAmount(rawVal) === 0;

  const titleSpan = document.createElement("span");
  titleSpan.className = "item-title";
  titleSpan.textContent = title;

  const valSpan = document.createElement("span");
  valSpan.className = "item-value" + (isEmpty ? " empty" : "");
  valSpan.textContent = isEmpty ? "—" : formattedVal;

  div.appendChild(titleSpan);
  div.appendChild(valSpan);
  div.addEventListener("click", onClick);
  return div;
}

function openSpendModal() {
  if (!state.data) {
    alert("Сначала загрузите данные из таблицы");
    return;
  }
  if (!state.data.accounts || state.data.accounts.length === 0) {
    alert("Нет доступных счетов для списания");
    return;
  }

  const accSelect = document.getElementById("spendAccountSelect");
  accSelect.innerHTML = "";
  state.data.accounts.forEach((acc) => {
    const opt = document.createElement("option");
    opt.value = acc.row;
    opt.textContent = `${acc.name} (${acc.formatted})`;
    accSelect.appendChild(opt);
  });

  // Восстанавливаем последний использованный счёт, если он ещё есть в списке
  const lastAccount = localStorage.getItem("fin_last_spend_account");
  const lastExists = lastAccount && state.data.accounts.some((a) => String(a.row) === lastAccount);
  accSelect.value = lastExists ? lastAccount : String(state.data.accounts[0].row);

  const expSelect = document.getElementById("spendExpenseSelect");
  expSelect.innerHTML = `<option value="">— Обычная трата (не из плана) —</option>`;
  state.data.expenses
    .filter((e) => parseAmount(e.raw) > 0)
    .forEach((exp) => {
      const opt = document.createElement("option");
      opt.value = exp.row;
      opt.textContent = `${exp.name} (план: ${exp.formatted})`;
      expSelect.appendChild(opt);
    });

  document.getElementById("spendAmountInput").value = "";
  document.getElementById("spendModal").classList.remove("hidden");
  document.getElementById("spendAmountInput").focus();
}

function setupModals() {
  const editModal = document.getElementById("editModal");
  const modalInput = document.getElementById("modalInput");
  const spendModal = document.getElementById("spendModal");

  document.querySelectorAll(".quick-btns button[data-delta]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const delta = Number(btn.dataset.delta);
      const current = Number(modalInput.value) || 0;
      modalInput.value = Math.max(0, current + delta);
    });
  });

  document.getElementById("clearValBtn").addEventListener("click", () => {
    modalInput.value = "";
  });

  document.getElementById("cancelModalBtn").addEventListener("click", () => {
    editModal.classList.add("hidden");
  });

  document.getElementById("saveModalBtn").addEventListener("click", async () => {
    if (!state.activeEdit) return;
    const payload = {
      pin: state.pin,
      sheet: state.sheet,
      action: state.activeEdit.action,
      row: state.activeEdit.row,
      col: state.activeEdit.col,
      value: modalInput.value
    };
    editModal.classList.add("hidden");
    await sendUpdate(payload);
  });

  document.getElementById("cancelSpendBtn").addEventListener("click", () => {
    spendModal.classList.add("hidden");
  });

  document.getElementById("confirmSpendBtn").addEventListener("click", async () => {
    const amount = parseAmount(document.getElementById("spendAmountInput").value);
    if (!amount || amount <= 0) {
      alert("Введите сумму покупки больше 0");
      return;
    }
    const accountRow = Number(document.getElementById("spendAccountSelect").value);
    if (!accountRow) {
      alert("Выберите счёт для списания");
      return;
    }
    // Запоминаем счёт как последний использованный
    localStorage.setItem("fin_last_spend_account", String(accountRow));

    const expenseRowVal = document.getElementById("spendExpenseSelect").value;
    spendModal.classList.add("hidden");
    await sendUpdate({
      pin: state.pin,
      sheet: state.sheet,
      action: "spend",
      amount,
      accountRow,
      expenseRow: expenseRowVal ? Number(expenseRowVal) : null
    });
  });

  document.getElementById("createNextYearBtn").addEventListener("click", async () => {
    const match = (state.sheet || "").match(/(\d{4})/);
    const currentYear = match ? Number(match[1]) : new Date().getFullYear();
    const targetYear = currentYear + 1;
    if (!confirm(`Продублировать лист «${state.sheet || "текущий"}» и создать «Финансы ${targetYear}»?`)) {
      return;
    }
    document.getElementById("settingsModal").classList.add("hidden");
    await sendUpdate({
      pin: state.pin,
      sheet: state.sheet,
      action: "createNextYearSheet",
      targetYear
    });
  });

  document.getElementById("closeSettingsBtn").addEventListener("click", () => {
    document.getElementById("settingsModal").classList.add("hidden");
  });

  document.getElementById("saveSettingsBtn").addEventListener("click", () => {
    state.apiUrl = document.getElementById("apiUrlInput").value.trim() || DEFAULT_API_URL;
    state.pin = document.getElementById("apiPinInput").value.trim();
    localStorage.setItem("fin_api_url", state.apiUrl);
    localStorage.setItem("fin_api_pin", state.pin);
    document.getElementById("settingsModal").classList.add("hidden");
    fetchData();
  });
}

function openEditModal(config) {
  state.activeEdit = config;
  document.getElementById("modalTitle").textContent = config.title;
  document.getElementById("modalInput").value = config.current !== "" ? config.current : "";
  document.getElementById("editModal").classList.remove("hidden");
  document.getElementById("modalInput").focus();
}

function openSettings() {
  document.getElementById("apiUrlInput").value = state.apiUrl;
  document.getElementById("apiPinInput").value = state.pin;
  document.getElementById("settingsModal").classList.remove("hidden");
}

async function sendUpdate(payload) {
  setLoading(true);
  try {
    const res = await fetchWithTimeout(state.apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const json = await safeJson(res);
    if (!json.ok) throw new Error(json.error || "Ошибка записи");
    state.data = json.data;
    state.sheet = json.data.currentSheet;
    localStorage.setItem("fin_active_sheet", state.sheet);
    renderDashboard();
  } catch (err) {
    alert("Не удалось сохранить: " + err.message);
  } finally {
    setLoading(false);
  }
}

function setLoading(isLoading) {
  const btn = document.getElementById("refreshBtn");
  btn.textContent = isLoading ? "⏳" : "↻";
}
