function inputField(name, label, value = "", options = {}) {
  const {type = "text", required = false, max = 120, autofocus = false, placeholder = ""} = options;
  return `<label>${E(label)}<input class="mini-input" type="${type}" name="${name}" value="${E(value)}"
    ${required ? "required" : ""} ${type === "date" ? 'min="0001-01-01" max="9999-12-31"' : `maxlength="${max}"`}${autofocus ? " data-autofocus" : ""}
    placeholder="${E(placeholder)}"></label>`;
}

function textField(name, label, value = "", max = 8000) {
  return `<label>${E(label)}<textarea class="mini-input" name="${name}" rows="4" maxlength="${max}">${E(value)}</textarea></label>`;
}

function selectField(name, label, options, value) {
  return `<label>${E(label)}<select class="mini-input" name="${name}">${Object.entries(options).map(([key, text]) =>
    `<option value="${E(key)}"${key === value ? " selected" : ""}>${E(text)}</option>`
  ).join("")}</select></label>`;
}

const moduleButton = (action, label) => `<button type="button" class="outline-button" data-module="${action}">${E(label)}</button>`;
const moduleEmpty = text => `<p class="module-empty">${E(text)}</p>`;
const textTitle = (label, value) => inputField("t", label, value, {required: true, autofocus: true});
const dateField = (label, value, required = false) => inputField("date", label, value, {type: "date", required});
const records = item => item.data.list ??= [];
const dateOrder = (left, right) => (left.date || "9999").localeCompare(right.date || "9999");
const PRIORITIES = {normal: "Normal", alta: "Alta", baixa: "Baixa"};
const MOODS = {"": "Sem humor", bem: "Bem", tranquilo: "Tranquilo", cansado: "Cansado", triste: "Triste", ansioso: "Ansioso"};
const TRANSACTION_TYPES = {expense: "Despesa", income: "Receita"};
const STUDY_TYPES = {activity: "Atividade", test: "Prova", review: "Revisão"};
const TIME_ZONES = {"": "Horário do aparelho", "America/Sao_Paulo": "Brasília", "America/Manaus": "Manaus",
  "America/New_York": "Nova York", "Europe/Lisbon": "Lisboa", "Europe/London": "Londres",
  "Asia/Tokyo": "Tóquio", "UTC": "UTC"};

function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && localDate(new Date(value + "T12:00:00")) === value;
}

function joinDetails(...details) {
  return details.filter(Boolean).join(" · ");
}

function safeLink(value) {
  const address = value.trim();
  if (!address || /^[a-z][a-z\d+.-]*:(?!\/\/)/i.test(address) && !/^[^/:]+:\d+(?:\/|$)/.test(address)) return "";
  try {
    const url = new URL(address.includes("://") ? address : "https://" + address);
    if (["http:", "https:"].includes(url.protocol) && url.hostname && !url.username && !url.password) return url.href;
  } catch {}
  return "";
}

function parseCents(value) {
  let amount = value.trim();
  if (amount.includes(",")) {
    if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+),\d{1,2}$/.test(amount)) return null;
    amount = amount.replaceAll(".", "").replace(",", ".");
  }
  if (!/^\d+(?:\.\d{1,2})?$/.test(amount)) return null;
  const [whole, decimal = ""] = amount.split(".");
  const cents = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents <= 99999999999 ? cents : null;
}

const brl = new Intl.NumberFormat("pt-BR", {style: "currency", currency: "BRL"});
const money = cents => brl.format(cents / 100);
const amountInput = cents => Number.isInteger(cents) ? (cents / 100).toFixed(2).replace(".", ",") : "";

const RECORD_TYPES = {
  tasks: {
    noun: "tarefa", add: "Nova tarefa", empty: "Nenhuma tarefa registrada.", check: "Concluir tarefa",
    fields: entry => textTitle("Tarefa", entry.t) + dateField("Prazo", entry.date) +
      selectField("priority", "Prioridade", PRIORITIES, entry.priority || "normal"),
    values: value => ({date: value.date, priority: value.priority}),
    detail: entry => joinDetails(formatDate(entry.date), entry.priority && "Prioridade " + PRIORITIES[entry.priority].toLowerCase()),
    sort: (left, right) => Number(Boolean(left.d)) - Number(Boolean(right.d)) || dateOrder(left, right)
  },
  checklists: {
    noun: "item", add: "Novo item", empty: "Nenhum item no checklist.", check: "Marcar item",
    fields: entry => textTitle("Item", entry.t)
  },
  calendar: {
    noun: "evento", add: "Novo evento", empty: "Nenhum evento neste dia.",
    fields: (entry, date) => textTitle("Evento", entry.t) + dateField("Data", entry.date || date, true) +
      inputField("time", "Horário (opcional)", entry.time, {type: "time"}) +
      textField("description", "Detalhes", entry.description, 1500),
    values: value => ({date: value.date, time: value.time, description: value.description.trim()}),
    detail: entry => joinDetails(entry.time || "Dia inteiro", entry.description),
    sort: (left, right) => (left.time || "").localeCompare(right.time || "")
  },
  habits: {
    noun: "hábito", add: "Novo hábito", empty: "Nenhum hábito registrado.",
    fields: entry => textTitle("Hábito diário", entry.t)
  },
  goals: {
    noun: "meta", add: "Nova meta", empty: "Nenhuma meta registrada.",
    fields: entry => textTitle("Objetivo", entry.t) + dateField("Prazo", entry.date) +
      textField("steps", "Etapas (uma por linha)", entry.steps?.map(step => step.t).join("\n"), 4000),
    values: (value, entry) => {
      const previous = [...(entry.steps || [])];
      const steps = value.steps.split(/\r?\n/).map(text => text.trim()).filter(Boolean).map(text => {
        const found = previous.findIndex(step => step.t === text);
        return found >= 0 ? previous.splice(found, 1)[0] : {t: text, d: false};
      });
      return {date: value.date, steps};
    },
    detail: entry => formatDate(entry.date)
  },
  journal: {
    noun: "registro", add: "Novo registro", empty: "Nenhum registro no diário.",
    fields: entry => textTitle("Título", entry.t) + dateField("Data", entry.date || localDate(), true) +
      selectField("mood", "Como você se sentiu?", MOODS, entry.mood || "") +
      textField("text", "Seu registro", entry.text),
    values: value => ({date: value.date, mood: value.mood, text: value.text.trim()}),
    detail: entry => joinDetails(formatDate(entry.date), entry.mood && MOODS[entry.mood]),
    sort: (left, right) => dateOrder(right, left)
  },
  finance: {
    noun: "lançamento", add: "Novo lançamento", empty: "Nenhum lançamento neste mês.",
    fields: (entry, month) => textTitle("Descrição", entry.t) +
      selectField("kind", "Tipo", TRANSACTION_TYPES, entry.kind || "expense") +
      inputField("amount", "Valor (R$)", amountInput(entry.cents), {required: true, max: 20, placeholder: "0,00"}) +
      dateField("Data", entry.date || (localDate().startsWith(month) ? localDate() : month + "-01"), true) +
      inputField("category", "Categoria", entry.category, {max: 48}),
    values: value => {
      const cents = parseCents(value.amount);
      if (!cents) return "Informe um valor maior que zero com até duas casas decimais.";
      return {kind: value.kind, cents, date: value.date, category: value.category.trim()};
    },
    detail: entry => joinDetails(TRANSACTION_TYPES[entry.kind], formatDate(entry.date), entry.category),
    sort: (left, right) => dateOrder(right, left)
  },
  study: {
    noun: "atividade", add: "Nova atividade", empty: "Nenhuma atividade de estudo.", check: "Concluir atividade",
    fields: entry => textTitle("Atividade", entry.t) +
      inputField("subject", "Matéria", entry.subject, {required: true, max: 70}) +
      selectField("kind", "Tipo", STUDY_TYPES, entry.kind || "activity") +
      dateField("Prazo", entry.date),
    values: value => value.subject.trim() ? {subject: value.subject.trim(), kind: value.kind, date: value.date} : "Informe a matéria.",
    detail: entry => joinDetails(entry.subject, STUDY_TYPES[entry.kind], formatDate(entry.date)),
    sort: (left, right) => Number(Boolean(left.d)) - Number(Boolean(right.d)) || dateOrder(left, right)
  },
  links: {
    noun: "link", add: "Novo link", empty: "Nenhum link favorito.",
    fields: entry => textTitle("Nome do site", entry.t) +
      inputField("url", "Endereço", entry.url, {required: true, max: 2048, placeholder: "exemplo.com"}),
    values: value => {
      const url = safeLink(value.url);
      return url ? {url} : "Digite um endereço válido com HTTP ou HTTPS.";
    },
    detail: entry => {
      const url = safeLink(entry.url || "");
      return url ? new URL(url).hostname : "";
    }
  }
};

function editRecord(item, root, config, entry, context, afterSave) {
  const original = entry || {};
  showForm(entry ? "Editar " + config.noun : config.add, config.fields(original, context), value => {
    const text = value.t.trim();
    if (!text) return "Preencha o título.";
    if (value.date && !validDate(value.date)) return "Informe uma data válida.";
    const extra = config.values?.(value, original) ?? {};
    if (typeof extra === "string") return extra;
    const next = {...original, ...extra, t: text};
    if (entry) Object.assign(entry, next);
    else records(item).push(next);
    afterSave?.(next);
    saveState();
    renderModule(item, root);
  });
}

function rowExtra(entry, config) {
  if (config === RECORD_TYPES.goals) {
    const steps = entry.steps || [];
    const complete = steps.filter(step => step.d).length;
    return `<div class="goal-progress">
      <progress value="${complete}" max="${steps.length || 1}" aria-label="Progresso de ${E(entry.t)}"></progress>
      <small>${complete} de ${steps.length} etapas</small>
      ${steps.map((step, index) => `<label class="goal-step"><input type="checkbox" data-step="${index}"
        ${step.d ? "checked" : ""}><span>${E(step.t)}</span></label>`).join("")}
    </div>`;
  }
  if (config === RECORD_TYPES.habits) return '<div class="habit-week"></div>';
  if (config === RECORD_TYPES.journal && entry.text) return `<div class="record-text">${E(entry.text)}</div>`;
  if (config === RECORD_TYPES.finance) return `<strong class="record-amount ${entry.kind === "income" ? "positive" : "negative"}">
      ${entry.kind === "income" ? "+" : "−"} ${money(entry.cents)}</strong>`;
  return "";
}

function recordRow(item, root, config, entry, context, afterSave) {
  const row = document.createElement("li");
  row.className = "record-row" + (entry.d ? " record-done" : "");
  const detail = config.detail?.(entry);
  const url = config === RECORD_TYPES.links ? safeLink(entry.url || "") : "";
  const title = url
    ? `<a href="${E(url)}" target="_blank" rel="noopener noreferrer">${E(entry.t)} ↗</a>`
    : `<strong>${E(entry.t)}</strong>`;
  row.innerHTML = `<div class="record-main">
    ${config.check ? `<input type="checkbox" class="record-check" aria-label="${E(config.check + ": " + entry.t)}"
      ${entry.d ? "checked" : ""}>` : ""}
    <div class="record-copy">${title}${detail ? `<small>${E(detail)}</small>` : ""}</div>
    <div class="record-actions">
      <button type="button" data-row="edit" title="Editar" aria-label="Editar ${E(entry.t)}">✎</button>
      <button type="button" data-row="remove" title="Excluir" aria-label="Excluir ${E(entry.t)}">×</button>
    </div></div>${rowExtra(entry, config)}`;
  $("[data-row=edit]", row).onclick = () => editRecord(item, root, config, entry, context, afterSave);
  $("[data-row=remove]", row).onclick = () => {
    const entries = records(item);
    const index = entries.indexOf(entry);
    entries.splice(index, 1);
    saveState();
    renderModule(item, root);
    toast("Registro excluído.", {label: "Desfazer", run: () => {
      entries.splice(Math.min(index, entries.length), 0, entry);
      saveState();
      if (root.isConnected) renderModule(item, root);
      else renderWorkspace();
      toast("Registro restaurado.");
    }});
  };
  const checkbox = $(".record-check", row);
  if (checkbox) checkbox.onchange = () => {
    entry.d = checkbox.checked;
    saveState();
    row.classList.toggle("record-done", checkbox.checked);
    syncCompletedCount(root, records(item));
  };
  $$("[data-step]", row).forEach(button => {
    button.onchange = () => {
      entry.steps[Number(button.dataset.step)].d = button.checked;
      const complete = entry.steps.filter(step => step.d).length;
      $("progress", row).value = complete;
      $(".goal-progress small", row).textContent = complete + " de " + entry.steps.length + " etapas";
      saveState();
    };
  });
  if (config === RECORD_TYPES.habits) renderHabitWeek(entry, $(".habit-week", row));
  return row;
}

function renderRecords(item, root, config, area, entries = records(item), context, afterSave) {
  const list = document.createElement("ul");
  list.className = "record-list";
  const ordered = config.sort ? [...entries].sort(config.sort) : entries;
  ordered.forEach(entry => list.append(recordRow(item, root, config, entry, context, afterSave)));
  if (entries.length) area.append(list);
  else area.insertAdjacentHTML("beforeend", moduleEmpty(config.empty));
}

function syncCompletedCount(root, entries) {
  const output = $("[data-completed]", root);
  if (output) output.textContent = entries.filter(entry => entry.d).length + " de " + entries.length + " concluídos";
}

function renderListModule(item, root) {
  const config = RECORD_TYPES[item.type];
  root.innerHTML = `<div class="module-toolbar">
    ${moduleButton("add", config.add)}${config.check ? '<small data-completed></small>' : ""}</div>
    <div class="module-records"></div>`;
  $("[data-module=add]", root).onclick = () => editRecord(item, root, config);
  syncCompletedCount(root, records(item));
  renderRecords(item, root, config, $(".module-records", root));
}

const selectedCalendarDates = new WeakMap();

function offsetDate(value, days) {
  const date = new Date(value + "T12:00:00");
  date.setDate(date.getDate() + days);
  return localDate(date);
}

function renderCalendar(item, root) {
  const config = RECORD_TYPES.calendar;
  const today = localDate();
  const selected = selectedCalendarDates.get(item) || today;
  const monthStart = selected.slice(0, 7) + "-01";
  const monthDate = new Date(monthStart + "T12:00:00");
  const start = offsetDate(monthStart, -monthDate.getDay());
  const eventDates = new Set(records(item).map(entry => entry.date));
  root.innerHTML = `<div class="calendar-bar">
      <button type="button" data-module="prev" aria-label="Mês anterior">‹</button>
      <strong>${E(formatDate(monthStart, {month: "long", year: "numeric"}))}</strong>
      <button type="button" data-module="next" aria-label="Próximo mês">›</button></div>
    <div class="calendar-grid" role="group" aria-label="Dias do calendário">
    ${["D", "S", "T", "Q", "Q", "S", "S"].map(day => `<span>${day}</span>`).join("")}
    ${Array.from({length: 42}, (_, index) => {
      const date = offsetDate(start, index);
      const hasEvent = eventDates.has(date);
      return `<button type="button" data-day="${date}" data-outside="${date.slice(0, 7) !== monthStart.slice(0, 7)}"
        aria-pressed="${date === selected}" aria-label="${E(formatDate(date))}${hasEvent ? ", com evento" : ""}"
        ${date === today ? 'aria-current="date"' : ""}>${Number(date.slice(-2))}${hasEvent ? "<i></i>" : ""}</button>`;
    }).join("")}</div>
    <div class="module-toolbar">${moduleButton("today", "Hoje")}${moduleButton("add", config.add)}</div>
    <div class="module-records"><strong>${E(formatDate(selected))}</strong></div>`;
  const choose = date => {
    selectedCalendarDates.set(item, date);
    renderModule(item, root);
  };
  const goToMonth = offset => {
    const date = new Date(monthDate);
    date.setMonth(date.getMonth() + offset);
    choose(localDate(date));
    $(offset < 0 ? "[data-module=prev]" : "[data-module=next]", root).focus();
  };
  $("[data-module=prev]", root).onclick = () => goToMonth(-1);
  $("[data-module=next]", root).onclick = () => goToMonth(1);
  $("[data-module=today]", root).onclick = () => choose(today);
  $$("[data-day]", root).forEach(button => button.onclick = () => {
    const date = button.dataset.day;
    choose(date);
    $(`[data-day="${date}"]`, root)?.focus();
  });
  const highlightDate = entry => selectedCalendarDates.set(item, entry.date);
  $("[data-module=add]", root).onclick = () => editRecord(item, root, config, null, selected, highlightDate);
  renderRecords(item, root, config, $(".module-records", root), records(item).filter(entry => entry.date === selected), selected, highlightDate);
}

function renderHabitWeek(entry, root) {
  const today = localDate();
  const days = Array.from({length: 7}, (_, index) => offsetDate(today, index - 6));
  const marked = new Set(entry.days || []);
  root.innerHTML = `<small>${days.filter(day => marked.has(day)).length} de 7 dias concluídos</small>
    <div class="habit-days" role="group" aria-label="Últimos sete dias">${days.map(day => {
      const weekday = formatDate(day, {weekday: "short"}).replace(".", "");
      return `<button type="button" data-habit-day="${day}" aria-pressed="${marked.has(day)}"
        aria-label="${E(formatDate(day))}"${day === today ? ' aria-current="date"' : ""}>${E(weekday)}</button>`;
    }).join("")}</div>`;
  $$("[data-habit-day]", root).forEach(button => button.onclick = () => {
    const day = button.dataset.habitDay;
    if (marked.has(day)) marked.delete(day);
    else marked.add(day);
    entry.days = [...marked].sort();
    saveState();
    renderHabitWeek(entry, root);
    $(`[data-habit-day="${day}"]`, root)?.focus();
  });
}

const selectedFinanceMonths = new WeakMap();

function renderFinance(item, root) {
  const config = RECORD_TYPES.finance;
  const month = selectedFinanceMonths.get(item) || localDate().slice(0, 7);
  const entries = records(item).filter(entry => entry.date.startsWith(month));
  const total = kind => entries.filter(entry => entry.kind === kind).reduce((sum, entry) => sum + entry.cents, 0);
  const income = total("income");
  const expense = total("expense");
  const budget = item.data.budgets?.[month];
  root.innerHTML = `<label class="module-field">Mês<input class="mini-input" type="month" data-finance-month value="${month}"></label>
    <dl class="finance-summary"><div><dt>Receitas</dt><dd>${money(income)}</dd></div>
      <div><dt>Despesas</dt><dd>${money(expense)}</dd></div>
      <div><dt>Saldo</dt><dd>${money(income - expense)}</dd></div></dl>
    ${budget ? `<div class="finance-budget"><label>Orçamento mensal <progress value="${Math.min(expense, budget)}" max="${budget}"></progress></label>
      <small>${money(expense)} de ${money(budget)}${expense > budget ? " · Orçamento excedido" : ""}</small></div>` : ""}
    <div class="module-toolbar">${moduleButton("add", config.add)}${moduleButton("budget", "Orçamento")}</div>
    <div class="module-records"></div>`;
  $("[data-finance-month]", root).onchange = event => {
    const nextMonth = event.target.value;
    if (!validDate(nextMonth + "-01")) return;
    selectedFinanceMonths.set(item, nextMonth);
    renderModule(item, root);
  };
  const showMonth = entry => selectedFinanceMonths.set(item, entry.date.slice(0, 7));
  $("[data-module=add]", root).onclick = () => editRecord(item, root, config, null, month, showMonth);
  $("[data-module=budget]", root).onclick = () => showForm("Orçamento mensal",
    inputField("amount", "Limite de despesas (R$)", amountInput(budget), {max: 20, autofocus: true, placeholder: "Deixe vazio para remover"}),
    values => {
      const cents = values.amount.trim() ? parseCents(values.amount) : 0;
      if (cents === null) return "Informe um valor válido com até duas casas decimais.";
      const budgets = item.data.budgets ??= {};
      if (cents) budgets[month] = cents;
      else delete budgets[month];
      saveState();
      renderModule(item, root);
    });
  renderRecords(item, root, config, $(".module-records", root), entries, month, showMonth);
}

function countdownText(date, today) {
  if (!validDate(date)) return "Escolha uma data";
  const days = (Date.parse(date) - Date.parse(today)) / 86400000;
  if (!days) return "É hoje!";
  const total = Math.abs(days);
  return (days > 0 ? "Faltam " : "Há ") + total + (total === 1 ? " dia" : " dias");
}

function updateClock() {
  const now = new Date();
  const today = localDate(now);
  const label = $("#today-label");
  if (label.dataset.date !== today) {
    label.dataset.date = today;
    label.textContent = formatDate(today, {weekday: "long", day: "numeric", month: "long"}).toUpperCase();
    if (label.dataset.previousDate) {
      $$(".habit-week, .calendar-grid").filter(element => element.closest(".module-card")).forEach(element => {
        const root = element.closest(".module-placeholder");
        const item = liveModuleItems.get(root);
        if (item && root.isConnected) renderModule(item, root);
      });
    }
    label.dataset.previousDate = today;
  }
  $$("[data-clock]").forEach(element => {
    const timeZone = element.dataset.clock || undefined;
    const value = new Intl.DateTimeFormat("pt-BR", {
      hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone
    }).format(now);
    element.textContent = value;
    const date = $("[data-clock-date]", element.parentElement);
    const day = new Intl.DateTimeFormat("pt-BR", {dateStyle: "full", timeZone}).format(now);
    if (date.textContent !== day) date.textContent = day;
  });
  $$("[data-countdown]").forEach(element => {
    if (element.dataset.today === today) return;
    element.dataset.today = today;
    element.textContent = countdownText(element.dataset.countdown, today);
  });
}

const liveModuleItems = new WeakMap();

function renderModule(item, root) {
  liveModuleItems.set(root, item);
  const data = item.data;
  if (item.type === "calendar") return renderCalendar(item, root);
  if (item.type === "finance") return renderFinance(item, root);
  if (item.type === "weather") return renderWeather(item, root);
  if (RECORD_TYPES[item.type]) return renderListModule(item, root);
  if (item.type === "notes") {
    root.innerHTML = textField("text", "Anotação", data.text, 20000);
    $("textarea", root).oninput = event => {
      data.text = event.target.value;
      saveState();
    };
    return;
  }
  if (item.type === "countdown") {
    root.innerHTML = `<div class="big" data-countdown="${E(data.date)}"></div>
      ${dateField("Data da contagem", data.date)}`;
    $("[name=date]", root).onchange = event => {
      if (event.target.value && !validDate(event.target.value)) return;
      data.date = event.target.value;
      $("[data-countdown]", root).dataset.countdown = data.date;
      delete $("[data-countdown]", root).dataset.today;
      updateClock();
      saveState();
    };
    updateClock();
    return;
  }
  if (item.type === "clock") {
    root.innerHTML = `<div class="big" data-clock="${E(data.zone || "")}"></div><small data-clock-date></small>
      ${selectField("zone", "Fuso horário", TIME_ZONES, data.zone || "")}`;
    $("[name=zone]", root).onchange = event => {
      data.zone = event.target.value;
      $("[data-clock]", root).dataset.clock = data.zone;
      updateClock();
      saveState();
    };
    updateClock();
    return;
  }
  const url = safeLink(data.url || "");
  root.innerHTML = `${data.text ? `<div class="record-text">${E(data.text)}</div>` : moduleEmpty("Adicione texto ou um atalho ao bloco.")}
    ${url ? `<a class="custom-link" href="${E(url)}" target="_blank" rel="noopener noreferrer">${E(data.linkLabel || "Abrir link")} ↗</a>` : ""}
    ${moduleButton("edit", "Editar bloco")}`;
  $("[data-module=edit]", root).onclick = () => showForm("Editar bloco",
    textField("text", "Texto", data.text) + inputField("url", "Endereço do link (opcional)", data.url, {max: 2048}) +
    inputField("linkLabel", "Nome do link", data.linkLabel), values => {
      const url = values.url.trim() ? safeLink(values.url) : "";
      if (values.url.trim() && !url) return "Digite um endereço válido com HTTP ou HTTPS.";
      Object.assign(data, {text: values.text.trim(), url, linkLabel: values.linkLabel.trim()});
      saveState();
      renderModule(item, root);
    });
}

