const SCHEMA = 3;
const isObject = value => value !== null && typeof value === "object" && !Array.isArray(value);
const string = value => typeof value === "string" ? value : "";
const colorValue = value => /^#[\da-f]{6}$/i.test(value) ? value : "";

function normalizeRecord(type, entry) {
  if (!isObject(entry) || typeof entry.t !== "string") throw new Error("Registro inválido");
  const record = {t: entry.t, d: Boolean(entry.d)};
  if (validDate(entry.date)) record.date = entry.date;
  switch (type) {
    case "tasks":
      if (Object.hasOwn(PRIORITIES, entry.priority)) record.priority = entry.priority;
      break;
    case "calendar":
      if (!record.date) throw new Error("Evento sem data");
      record.time = /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(entry.time) ? entry.time : "";
      record.description = string(entry.description);
      break;
    case "habits":
      record.days = Array.isArray(entry.days) ? [...new Set(entry.days.filter(validDate))].sort() : [];
      break;
    case "goals":
      record.steps = Array.isArray(entry.steps) ? entry.steps.map(step => {
        if (!isObject(step) || typeof step.t !== "string") throw new Error("Etapa inválida");
        return {t: step.t, d: Boolean(step.d)};
      }) : [];
      break;
    case "journal":
      if (!record.date) throw new Error("Registro sem data");
      record.mood = Object.hasOwn(MOODS, entry.mood) ? entry.mood : "";
      record.text = string(entry.text);
      break;
    case "finance":
      if (!record.date || !Number.isSafeInteger(entry.cents) || entry.cents <= 0 || entry.cents > 99999999999) {
        throw new Error("Lançamento inválido");
      }
      record.cents = entry.cents;
      record.kind = entry.kind === "income" ? "income" : "expense";
      record.category = string(entry.category);
      break;
    case "study":
      record.subject = string(entry.subject);
      record.kind = Object.hasOwn(STUDY_TYPES, entry.kind) ? entry.kind : "activity";
      break;
    case "links": {
      const url = safeLink(string(entry.url));
      if (!url) throw new Error("Endereço inválido");
      record.url = url;
      break;
    }
  }
  return record;
}

function normalizeItem(item) {
  const module = isObject(item) && MODULES.find(([type]) => type === item.type);
  if (!module || typeof item.id !== "string") throw new Error("Módulo inválido");
  const source = isObject(item.data) ? item.data : {};
  const data = {};
  if (RECORD_TYPES[item.type]) {
    if (source.list != null && !Array.isArray(source.list)) throw new Error("Lista inválida");
    data.list = (source.list || []).map(entry => normalizeRecord(item.type, entry));
  }
  if (item.type === "notes" || item.type === "custom") data.text = string(source.text);
  if (item.type === "custom") {
    data.url = safeLink(string(source.url));
    data.linkLabel = string(source.linkLabel);
  }
  if (item.type === "countdown") data.date = validDate(source.date) ? source.date : "";
  if (item.type === "clock") data.zone = Object.hasOwn(TIME_ZONES, source.zone) ? source.zone : "";
  if (item.type === "finance" && isObject(source.budgets)) {
    data.budgets = Object.fromEntries(Object.entries(source.budgets).filter(([month, cents]) =>
      validDate(month + "-01") && Number.isSafeInteger(cents) && cents > 0 && cents <= 99999999999));
  }
  if (item.type === "weather" && validWeatherPlace(source.place)) {
    const {name, country, admin1, latitude, longitude} = source.place;
    data.place = {name, country: string(country), admin1: string(admin1), latitude, longitude};
    if (isObject(source.forecast) && Array.isArray(source.forecast.days)) {
      const {updated, temperature, apparent, code, days} = source.forecast;
      data.forecast = {updated: Number.isFinite(updated) ? updated : null, temperature, apparent, code,
        days: days.filter(day => isObject(day) && validDate(day.date)).slice(0, 5)};
    }
  }
  return {id: item.id, type: item.type, title: string(item.title) || module[1], data,
    color: colorValue(item.color), span: [1, 2, 3].includes(item.span) ? item.span : 1};
}

function normalizeState(saved) {
  if (!isObject(saved) || !Array.isArray(saved.workspaces) || !saved.workspaces.length) {
    throw new Error("Backup sem workspaces");
  }
  const workspaceIds = new Set();
  const workspaces = saved.workspaces.map(workspace => {
    if (!isObject(workspace) || typeof workspace.id !== "string" || workspaceIds.has(workspace.id) ||
        workspace.items != null && !Array.isArray(workspace.items)) throw new Error("Workspace inválido");
    workspaceIds.add(workspace.id);
    return {id: workspace.id, name: string(workspace.name) || "Meu espaço",
      layout: LAYOUTS.includes(workspace.layout) ? workspace.layout : "grid",
      items: (workspace.items || []).map(normalizeItem)};
  });
  const trash = Array.isArray(saved.trash) ? saved.trash.filter(entry =>
    isObject(entry) && workspaceIds.has(entry.ws) && isObject(entry.it)).slice(-30).map(entry => ({
      id: string(entry.id) || uid(), it: normalizeItem(entry.it), ws: entry.ws,
      i: Number.isSafeInteger(entry.i) && entry.i >= 0 ? entry.i : 0
    })) : [];
  return {workspaces, activeWorkspace: workspaceIds.has(saved.activeWorkspace) ? saved.activeWorkspace : workspaces[0].id,
    theme: Object.hasOwn(PALETTES, saved.theme) ? saved.theme : "light",
    onboardingDone: saved.onboardingDone !== false, editMode: Boolean(saved.editMode),
    profile: {name: string(saved.profile?.name).slice(0, 80)},
    custom: normalizeCustom(isObject(saved.custom) ? saved.custom : {}), trash};
}

function renderProfile() {
  const name = state.profile.name || "";
  $("#greeting").textContent = name ? "Olá, " + name + "!" : "Vamos organizar suas ideias.";
  $("#open-profile").textContent = [...name][0]?.toLocaleUpperCase("pt-BR") || "A";
}

function restoreTrash(entry) {
  if (!state.trash.includes(entry)) return;
  const workspace = state.workspaces.find(item => item.id === entry.ws);
  if (!workspace) return;
  workspace.items.splice(Math.min(entry.i, workspace.items.length), 0, entry.it);
  state.trash = state.trash.filter(item => item !== entry);
  saveState();
  if (workspace === active()) renderWorkspace();
  toast("Módulo restaurado.");
}

function moveToTrash(workspace, item, index) {
  const entry = {id: uid(), it: item, ws: workspace.id, i: index};
  workspace.items.splice(index, 1);
  state.trash = [...state.trash, entry].slice(-30);
  saveState();
  renderWorkspace();
  toast("Módulo movido para a lixeira.", {label: "Desfazer", run: () => restoreTrash(entry)});
}

function showTrash() {
  const entries = [...state.trash].reverse();
  const body = showEditor("Lixeira", entries.length ? `<ul class="record-list">${entries.map((entry, index) =>
    `<li class="record-row"><div class="record-main"><div class="record-copy">
      <strong>${E(entry.it.title)}</strong><small>${E(state.workspaces.find(workspace => workspace.id === entry.ws)?.name)}</small>
      </div><button class="outline-button" type="button" data-restore="${index}">Restaurar</button></div></li>`
  ).join("")}</ul>` : moduleEmpty("A lixeira está vazia."));
  $$("[data-restore]", body).forEach(button => {
    button.onclick = () => {
      restoreTrash(entries[Number(button.dataset.restore)]);
      showTrash();
    };
  });
}

function exportBackup() {
  const backup = {app: "apex-life", schema: SCHEMA, exportedAt: new Date().toISOString(), state};
  const file = new Blob([JSON.stringify(backup, null, 2)], {type: "application/json"});
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = "apex-life-backup-" + localDate() + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast("Backup exportado.");
}

async function importBackup(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  let imported;
  try {
    const backup = JSON.parse(await file.text());
    if (backup.app !== "apex-life" || ![1, 2, SCHEMA].includes(backup.schema)) throw new Error("Versão desconhecida");
    imported = normalizeState(backup.state);
  } catch {
    toast("Arquivo de backup inválido ou incompatível.");
    return;
  }
  const body = showEditor("Restaurar backup", `<p class="module-empty">Este arquivo contém ${imported.workspaces.length}
    workspace(s). Restaurá-lo substitui os dados atuais neste navegador.</p>
    <div class="form-actions"><button type="button" class="outline-button" data-cancel>Cancelar</button>
    <button type="button" class="primary-button" data-confirm>Restaurar</button></div>`);
  $("[data-cancel]", body).onclick = () => closeOverlay("editor-overlay");
  $("[data-confirm]", body).onclick = async event => {
    const button = event.currentTarget;
    const overlay = $("#editor-overlay");
    button.disabled = true;
    overlay.setAttribute("aria-busy", "true");
    try {
      await storeState(imported);
      state = imported;
      overlay.removeAttribute("aria-busy");
      closeOverlay("editor-overlay");
      closeOverlay("settings-overlay");
      renderAll();
      toast("Backup restaurado.");
    } catch {
      overlay.removeAttribute("aria-busy");
      button.disabled = false;
      toast("O backup não pôde ser salvo neste aparelho.");
    }
  };
}

async function requestPersistentStorage() {
  try {
    const storage = navigator.storage;
    if (!storage?.persist) {
      toast("Este navegador não oferece armazenamento persistente.");
      return;
    }
    const granted = await storage.persist();
    $("#storage-status").textContent = granted ? "PERSISTENTE" : "LOCAL";
    toast(granted ? "Armazenamento persistente ativado." : "O navegador manteve o armazenamento local padrão.");
  } catch {
    toast("O navegador não pôde ativar o armazenamento persistente.");
  }
}

function setupPreferences() {
  setupAppearance();
  $("#open-settings").onclick = () => openOverlay("settings-overlay");

  $("#open-profile").onclick = () => showForm("Perfil",
    inputField("name", "Como você quer ser chamado?", state.profile.name, {autofocus: true, max: 80}), values => {
      state.profile.name = values.name.trim();
      saveState();
      renderProfile();
    });

  $("#settings-overlay .modal").insertAdjacentHTML("beforeend", `<div class="settings-row">
    <div><b>Lixeira</b><small>Restaure os últimos 30 módulos removidos.</small></div>
    <button type="button" class="outline-button" id="open-trash">Abrir lixeira</button></div>
    <div class="settings-row"><div><b>Backup</b><small>Exporte ou restaure os dados em um arquivo JSON.</small></div>
      <div class="btn-pair"><button type="button" class="outline-button" id="bk-export">Exportar</button>
      <button type="button" class="outline-button" id="bk-import">Importar</button></div></div>
    <input type="file" id="bk-file" accept="application/json,.json" hidden>`);
  $("#open-trash").onclick = showTrash;
  $("#bk-export").onclick = exportBackup;
  $("#bk-import").onclick = () => $("#bk-file").click();
  $("#bk-file").onchange = importBackup;
  $("#storage-persist").onclick = requestPersistentStorage;
  navigator.storage?.persisted?.().then(granted => {
    if (granted) $("#storage-status").textContent = "PERSISTENTE";
  }).catch(() => {});
}

startApp().catch(error => {
  console.error(error);
  toast("O Apex Life não pôde iniciar. Recarregue a página.");
});

