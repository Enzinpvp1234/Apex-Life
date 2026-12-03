const MODULES = [
  ["calendar", "Calendário", "Organize eventos, compromissos e datas importantes.", "▦"],
  ["tasks", "Tarefas", "Acompanhe suas atividades e prioridades.", "✓"],
  ["notes", "Notas", "Guarde ideias, lembretes e pensamentos.", "✎"],
  ["habits", "Hábitos", "Acompanhe hábitos e pequenas rotinas.", "↗"],
  ["goals", "Metas", "Transforme objetivos em etapas acompanháveis.", "◎"],
  ["countdown", "Contagem regressiva", "Acompanhe quanto falta para datas especiais.", "◷"],
  ["checklists", "Checklists", "Monte listas e marque cada etapa concluída.", "☑"],
  ["clock", "Relógio", "Tenha o horário sempre à vista.", "◷"],
  ["journal", "Diário", "Registre momentos e pensamentos pessoais.", "▤"],
  ["finance", "Finanças pessoais", "Organize receitas, despesas e seu orçamento.", "＄"],
  ["study", "Estudos", "Reúna matérias, trabalhos e provas.", "⌂"],
  ["links", "Links favoritos", "Acesse rapidamente seus sites favoritos.", "↗"],
  ["weather", "Clima", "Consulte condições atuais e previsão do tempo.", "☼"],
  ["custom", "Bloco personalizado", "Crie um espaço livre para suas próprias ideias.", "＋"]
];

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const E = value => String(value ?? "").replace(/[&<>"']/g, character =>
  ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"})[character]);
const uid = () => globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
const searchable = value => value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
const LAYOUTS = ["grid", "columns", "list"];
const STORAGE_KEY = "apex-life-state";
const FALLBACK_KEY = STORAGE_KEY + "-fallback";

let state = {
  workspaces: [{id: "main", name: "Meu espaço", layout: "grid", items: []}],
  activeWorkspace: "main", theme: "light", onboardingDone: false, editMode: false,
  profile: {}, custom: {}, trash: []
};
let db;
let writeQueue = Promise.resolve();

function localDate(date = new Date()) {
  return [String(date.getFullYear()).padStart(4, "0"), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function formatDate(value, options = {day: "numeric", month: "short", year: "numeric"}) {
  const date = new Date(value + "T12:00:00");
  return Number.isNaN(date.getTime()) ? "" : new Intl.DateTimeFormat("pt-BR", options).format(date);
}

async function loadState() {
  let local, preferLocal;
  try {
    local = JSON.parse(localStorage.getItem(STORAGE_KEY));
    preferLocal = localStorage.getItem(FALLBACK_KEY) === "1";
  } catch {}
  let saved = local;
  try {
    db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("apex-life-db", 1);
      request.onupgradeneeded = () => request.result.createObjectStore("state");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("IndexedDB bloqueado"));
    });
    db.onversionchange = () => {
      db.close();
      db = undefined;
    };
    const stored = await new Promise((resolve, reject) => {
      const request = db.transaction("state", "readonly").objectStore("state").get("app");
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    if (!preferLocal || !local) saved = stored ?? local;
  } catch {
    db?.close();
    db = undefined;
  }
  if (saved) {
    try {
      state = normalizeState(saved);
    } catch {
      toast("Os dados salvos não puderam ser carregados.");
    }
  }
}

function storeState(nextState = state) {
  const snapshot = structuredClone(nextState);
  const write = writeQueue.then(async () => {
    if (db) {
      try {
        await new Promise((resolve, reject) => {
          const transaction = db.transaction("state", "readwrite");
          transaction.oncomplete = resolve;
          transaction.onabort = () => reject(transaction.error);
          transaction.objectStore("state").put(snapshot, "app");
        });
        try { localStorage.removeItem(FALLBACK_KEY); } catch {}
        return;
      } catch {
        db?.close();
        db = undefined;
      }
    }
    localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot));
    localStorage.setItem(FALLBACK_KEY, "1");
  });
  writeQueue = write.catch(() => {});
  return write;
}

function saveState() {
  storeState().catch(() => toast("Não foi possível salvar neste aparelho. Exporte um backup em Configurações."));
}

function active() {
  return state.workspaces.find(workspace => workspace.id === state.activeWorkspace) || state.workspaces[0];
}

function toast(message, action) {
  const element = $("#toast");
  element.textContent = message;
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action.label;
    button.onclick = action.run;
    element.append(button);
  }
  element.classList.toggle("actionable", Boolean(action));
  element.classList.add("show");
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => {
    element.classList.remove("show", "actionable");
    element.querySelector("button")?.remove();
  }, action ? 6500 : 3000);
}

const overlayFocus = new Map();

function openOverlay(id) {
  const overlay = document.getElementById(id);
  if (!overlay.classList.contains("open")) overlayFocus.set(id, document.activeElement);
  overlay.classList.add("open");
  overlay.setAttribute("aria-hidden", "false");
  ($("[data-autofocus]", overlay) || $(".modal button", overlay))?.focus();
}

function closeOverlay(id) {
  const overlay = document.getElementById(id);
  if (!overlay.classList.contains("open") || overlay.getAttribute("aria-busy") === "true") return;
  const opener = overlayFocus.get(id);
  if (opener?.isConnected) opener.focus();
  if (overlay.contains(document.activeElement)) document.activeElement.blur();
  overlay.classList.remove("open");
  overlay.setAttribute("aria-hidden", "true");
  overlayFocus.delete(id);
}

function showEditor(title, content) {
  $("#editor-title").textContent = title;
  $("#editor-body").innerHTML = content;
  openOverlay("editor-overlay");
  return $("#editor-body");
}

function showForm(title, fields, onSave, submitLabel = "Salvar") {
  const body = showEditor(title, `<form class="record-form">
    ${fields}
    <p class="form-error" role="alert" hidden></p>
    <div class="form-actions"><button type="button" class="outline-button">Cancelar</button>
      <button class="primary-button" type="submit">${E(submitLabel)}</button></div>
  </form>`);
  const form = $("form", body);
  $("button[type=button]", form).onclick = () => closeOverlay("editor-overlay");
  form.onsubmit = event => {
    event.preventDefault();
    const error = onSave(Object.fromEntries(new FormData(form)));
    $(".form-error", form).textContent = error || "";
    $(".form-error", form).hidden = !error;
    if (!error) closeOverlay("editor-overlay");
  };
  return form;
}

function showNameForm(title, name, onSave) {
  showForm(title, `<label>Nome<input class="mini-input" name="name" value="${E(name)}"
    required maxlength="80" data-autofocus></label>`, values => {
    const value = values.name.trim();
    if (!value) return "Digite um nome.";
    onSave(value);
  });
}

function makeItem(type) {
  return {id: uid(), type, title: MODULES.find(module => module[0] === type)[1], data: {}};
}

function renderWorkspaces() {
  const list = $("#workspace-list");
  list.replaceChildren();
  for (const workspace of state.workspaces) {
    const button = document.createElement("button");
    button.className = "workspace-link" + (workspace.id === active().id ? " active" : "");
    button.innerHTML = `<span aria-hidden="true">▦</span><span>${E(workspace.name)}</span>`;
    if (workspace.id === active().id) button.setAttribute("aria-current", "true");
    button.onclick = () => {
      state.activeWorkspace = workspace.id;
      saveState();
      renderAll();
      setSidebar(false);
    };
    list.append(button);
  }
  $("#current-workspace-name").textContent = active().name;
  $("#settings-workspace-name").textContent = active().name;
}

function renderWorkspace() {
  const workspace = active();
  const grid = $("#workspace");
  grid.className = "workspace " + workspace.layout + "-layout" + (state.editMode ? " editing-mode" : "");
  grid.replaceChildren();
  if (!workspace.items.length) {
    grid.append($("#empty-template").content.cloneNode(true));
    $("#empty-add").onclick = openCatalog;
  }
  workspace.items.forEach((item, index) => {
    const [, title, description, icon] = MODULES.find(module => module[0] === item.type);
    const card = document.createElement("article");
    card.className = "module-card" + (state.editMode ? " editing" : "");
    card.dataset.span = item.span || 1;
    if (item.color) {
      card.classList.add("tinted");
      card.style.setProperty("--card-color", item.color);
    }
    card.innerHTML = `<div class="module-head"><div class="module-icon" aria-hidden="true">${icon}</div>
      <button class="module-menu" title="Editar módulos" aria-label="Editar módulos" aria-pressed="${state.editMode}">···</button></div>
      <h3>${E(item.title || title)}</h3><p>${description}</p>
      <div class="module-placeholder live"></div>
      <div class="module-actions">
        <button class="mini-action" data-action="up"${index === 0 ? " disabled" : ""}>↑ Mover</button>
        <button class="mini-action" data-action="down"${index === workspace.items.length - 1 ? " disabled" : ""}>↓ Mover</button>
        <button class="mini-action" data-action="rename">Renomear</button>
        <button class="mini-action" data-action="color">Cor</button>
        <button class="mini-action" data-action="size">Tamanho</button>
        <button class="mini-action" data-action="remove">Remover</button>
      </div>`;
    $(".module-menu", card).onclick = toggleEditing;
    $$("[data-action]", card).forEach(button => {
      button.onclick = () => handleItemAction(workspace, item, index, button.dataset.action);
    });
    grid.append(card);
    renderModule(item, $(".module-placeholder", card));
  });
  $$(".view-button").forEach(button => {
    const selected = button.dataset.layout === workspace.layout;
    button.classList.toggle("active", selected);
    button.setAttribute("aria-pressed", String(selected));
  });
  $("#edit-mode").innerHTML = state.editMode ? "✓ <span>Concluir edição</span>" : "✎ <span>Editar espaço</span>";
  $("#edit-mode").setAttribute("aria-label", state.editMode ? "Concluir edição" : "Editar espaço");
  $("#edit-mode").setAttribute("aria-pressed", String(state.editMode));
  const toggle = $("#settings-edit-toggle");
  toggle.classList.toggle("on", state.editMode);
  toggle.setAttribute("aria-checked", String(state.editMode));
  updateClock();
}

function handleItemAction(workspace, item, index, action) {
  if (action === "rename") {
    showNameForm("Renomear módulo", item.title, name => {
      item.title = name;
      saveState();
      renderWorkspace();
    });
    return;
  }
  if (action === "remove") {
    moveToTrash(workspace, item, index);
    return;
  }
  if (action === "color") {
    const colors = ["", "#c0584a", "#d99a3a", "#5a9a6b", "#4c8bb5", "#8a6bb5"];
    item.color = colors[(colors.indexOf(item.color || "") + 1) % colors.length];
  } else if (action === "size") {
    item.span = (item.span || 1) % 3 + 1;
    workspace.layout = "grid";
  } else {
    const target = index + (action === "up" ? -1 : 1);
    if (target < 0 || target >= workspace.items.length) return;
    [workspace.items[index], workspace.items[target]] = [workspace.items[target], workspace.items[index]];
  }
  saveState();
  renderWorkspace();
}

function renderCatalog(filter = "") {
  const grid = $("#catalog-grid");
  const query = searchable(filter.trim());
  const matches = MODULES.filter(([, title, description]) => searchable(title + " " + description).includes(query));
  grid.replaceChildren();
  if (!matches.length) {
    grid.innerHTML = '<p class="module-empty">Nenhum módulo encontrado.</p>';
    return;
  }
  matches.forEach(([type, title, description, icon]) => {
    const button = document.createElement("button");
    button.className = "catalog-item";
    button.innerHTML = `<span class="catalog-icon" aria-hidden="true">${icon}</span><span><b>${title}</b><small>${description}</small></span>`;
    button.onclick = () => {
      active().items.push(makeItem(type));
      saveState();
      renderWorkspace();
      closeOverlay("catalog-overlay");
      toast(title + " adicionado ao workspace.");
    };
    grid.append(button);
  });
}

function openCatalog() {
  $("#module-search").value = "";
  renderCatalog();
  openOverlay("catalog-overlay");
}

function renderAll() {
  applyTheme();
  renderProfile();
  renderWorkspaces();
  renderWorkspace();
}

function createWorkspace(name, layout = "grid", items = []) {
  const workspace = {id: uid(), name, layout, items};
  state.workspaces.push(workspace);
  state.activeWorkspace = workspace.id;
}

function finishOnboarding() {
  state.onboardingDone = true;
  saveState();
  closeOverlay("onboarding-overlay");
  renderAll();
}

function startOnboarding(mode) {
  if (mode === "blank") return finishOnboarding();
  if (mode === "template") {
    const items = ["tasks", "notes", "calendar"].map(makeItem);
    if (active().items.length) createWorkspace("Minha rotina", "grid", items);
    else active().items = items;
    finishOnboarding();
    return;
  }
  showForm("Configuração guiada", `<label>Nome do workspace<input class="mini-input" name="name"
      value="${E(active().name)}" required maxlength="80" data-autofocus></label>
    ${selectField("theme", "Tema", {light: "Claro", dark: "Escuro", sage: "Sálvia"}, state.theme)}
    ${selectField("layout", "Visualização", {grid: "Grade", columns: "Colunas", list: "Lista"}, active().layout)}
    <fieldset class="guided-options"><legend>Módulos iniciais</legend>${MODULES.map(([type, label]) =>
      `<label><input type="checkbox" name="${type}"${["tasks", "notes"].includes(type) ? " checked" : ""}>${label}</label>`
    ).join("")}</fieldset>`, values => {
    const name = values.name.trim();
    if (!name) return "Digite o nome do workspace.";
    const items = MODULES.filter(([type]) => values[type] === "on").map(([type]) => makeItem(type));
    if (active().items.length) createWorkspace(name, values.layout, items);
    else Object.assign(active(), {name, layout: values.layout, items});
    state.theme = values.theme;
    finishOnboarding();
  }, "Criar espaço");
}

function toggleEditing() {
  state.editMode = !state.editMode;
  saveState();
  renderWorkspace();
}

function setSidebar(open) {
  $("#sidebar").classList.toggle("open", open);
  $("#mobile-menu").setAttribute("aria-expanded", String(open));
}

function setup() {
  $("#add-module").onclick = openCatalog;
  $("#top-add").onclick = openCatalog;
  $("#new-workspace").onclick = () => showNameForm("Novo workspace", "", name => {
    createWorkspace(name);
    saveState();
    renderAll();
    setSidebar(false);
    toast("Workspace criado.");
  });
  $("#edit-mode").onclick = toggleEditing;
  $("#settings-edit-toggle").onclick = toggleEditing;
  $("#rename-workspace").onclick = () => {
    const workspace = active();
    showNameForm("Renomear workspace", workspace.name, name => {
      workspace.name = name;
      saveState();
      renderWorkspaces();
    });
  };
  $$(".view-button").forEach(button => {
    button.onclick = () => {
      active().layout = button.dataset.layout;
      saveState();
      renderWorkspace();
    };
  });
  $("#module-search").oninput = event => renderCatalog(event.target.value);
  $$("[data-close]").forEach(button => button.onclick = () => closeOverlay(button.dataset.close));
  $$(".overlay").forEach(overlay => overlay.addEventListener("click", event => {
    if (event.target === overlay) closeOverlay(overlay.id);
  }));
  document.addEventListener("keydown", event => {
    const overlay = $$(".overlay.open").at(-1);
    if (event.key === "Escape") {
      if (overlay) closeOverlay(overlay.id);
      else setSidebar(false);
    }
    if (event.key !== "Tab" || !overlay) return;
    const controls = $$("button:not(:disabled), input:not([type=hidden]):not(:disabled), select, textarea, a[href]", overlay)
      .filter(control => control.getClientRects().length);
    const first = controls[0], last = controls.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last?.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first?.focus();
    }
  });
  $("#restart-onboarding").onclick = () => {
    closeOverlay("settings-overlay");
    openOverlay("onboarding-overlay");
  };
  $$(".start-option").forEach(button => button.onclick = () => startOnboarding(button.dataset.start));
  $("#skip-onboarding").onclick = finishOnboarding;
  $("#mobile-menu").onclick = () => setSidebar(!$("#sidebar").classList.contains("open"));
  document.addEventListener("click", event => {
    if (!event.target.closest("#sidebar, #mobile-menu")) setSidebar(false);
  });
  const grid = $("#workspace");
  let pressTimer, pressOrigin;
  grid.addEventListener("pointerdown", event => {
    if (state.editMode || event.button !== 0 || event.target.closest(".module-card, button")) return;
    pressOrigin = [event.clientX, event.clientY];
    pressTimer = setTimeout(() => { if (!state.editMode) toggleEditing(); }, 650);
  });
  function cancelLongPress() {
    clearTimeout(pressTimer);
    pressOrigin = undefined;
  }
  ["pointerup", "pointerleave", "pointercancel"].forEach(event => grid.addEventListener(event, cancelLongPress));
  grid.addEventListener("pointermove", event => {
    if (pressOrigin && Math.hypot(event.clientX - pressOrigin[0], event.clientY - pressOrigin[1]) > 10) cancelLongPress();
  });
  setupPreferences();
}

async function startApp() {
  await loadState();
  setup();
  renderAll();
  setInterval(updateClock, 1000);
  if (!state.onboardingDone) openOverlay("onboarding-overlay");

  if (isSecureContext && location.protocol !== "file:" && navigator.serviceWorker) {
    navigator.serviceWorker.register("./sw.js").catch(error => {
      console.warn("O cache para uso offline não pôde ser ativado.", error);
    });
  }
}

