const PALETTES = {
  light: {name: "Claro", bg: "#f4f6f8", surface: "#ffffff", accent: "#46647c", text: "#172a3a", sidebar: "#172a3a", tint: "#dce7ee"},
  dark: {name: "Escuro", bg: "#101b24", surface: "#1a2a36", accent: "#9bb7ca", text: "#edf3f6", sidebar: "#172a3a", tint: "#2c4658"},
  sage: {name: "Sálvia", bg: "#edf2ec", surface: "#fbfcf9", accent: "#637c69", text: "#293b32", sidebar: "#2b3f34", tint: "#d5e5d5"},
  lavender: {name: "Lavanda", bg: "#f4f0fb", surface: "#fffcff", accent: "#72549f", text: "#322242", sidebar: "#392b55", tint: "#dbcbf4"},
  ocean: {name: "Oceano", bg: "#eaf4f7", surface: "#f9fdff", accent: "#14768b", text: "#153740", sidebar: "#174657", tint: "#bde6ed"},
  sand: {name: "Areia", bg: "#f5efe3", surface: "#fffcf5", accent: "#8a5f29", text: "#3e301f", sidebar: "#54422e", tint: "#eddbc0"},
  peach: {name: "Pêssego", bg: "#fff0eb", surface: "#fff9f6", accent: "#a34e51", text: "#522e33", sidebar: "#6b3e46", tint: "#f7caba"},
  forest: {name: "Floresta", bg: "#101f1b", surface: "#1b3028", accent: "#a1ccae", text: "#edf8ee", sidebar: "#11251d", tint: "#325143"},
  violet: {name: "Noite violeta", bg: "#1c1727", surface: "#2b2338", accent: "#d0aceb", text: "#f7eefa", sidebar: "#241b33", tint: "#4b3862"},
  graphite: {name: "Grafite", bg: "#17191e", surface: "#25282e", accent: "#f2c371", text: "#f7f1e7", sidebar: "#292a31", tint: "#4c3b2b"}
};
const COLOR_FIELDS = {
  bg: "Fundo", surface: "Cartões e janelas", accent: "Destaque", text: "Texto", sidebar: "Menu lateral", tint: "Cor complementar"
};
const BACKGROUNDS = {plain: "Liso", gradient: "Degradê", dots: "Pontilhado", grid: "Quadriculado"};
const CARD_STYLES = {filled: "Preenchido", outline: "Contornado", glass: "Translúcido", soft: "Colorido suave"};
const BUILTIN_FONTS = {
  "": "Padrão do Apex Life",
  "Arial,sans-serif": "Arial",
  "Verdana,sans-serif": "Verdana",
  "Tahoma,sans-serif": "Tahoma",
  "Georgia,serif": "Georgia",
  "'Times New Roman',serif": "Times New Roman",
  "'Trebuchet MS',sans-serif": "Trebuchet MS",
  "ui-monospace,Menlo,monospace": "Monoespaçada"
};
const APPEARANCE_RANGES = {
  radius: {label: "Arredondamento", min: 6, max: 30, initial: 17, unit: " px"},
  gap: {label: "Espaçamento", min: 8, max: 30, initial: 17, unit: " px"},
  scale: {label: "Tamanho do texto", min: 85, max: 130, initial: 100, unit: "%"}
};
const MAX_FONT_BYTES = 8 * 1024 * 1024;
const MAX_FONT_LIBRARY_BYTES = 16 * 1024 * 1024;
const FONT_FORMATS = /\.(ttf|otf|woff2?)$/i;
const loadedFonts = new Map();
let nextFontFamily = 0;
let fontImportPending = false;

function cleanFontName(value) {
  return string(value).replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 120);
}

function normalizeFontFiles(value) {
  const files = [];
  const ids = new Set();
  let size = 0;
  if (!Array.isArray(value)) return files;
  for (const file of value) {
    if (!isObject(file)) continue;
    const {id, data} = file;
    const name = cleanFontName(file.name);
    if (!name || typeof id !== "string" || !/^file:[a-z\d-]{1,100}$/i.test(id) || ids.has(id)) continue;
    if (typeof data !== "string" || !data.length || data.length % 4 ||
        data.length > Math.ceil(MAX_FONT_BYTES / 3) * 4 || !/^[a-z\d+/]+={0,2}$/i.test(data)) continue;
    const bytes = data.length / 4 * 3 - (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
    if (bytes > MAX_FONT_BYTES || size + bytes > MAX_FONT_LIBRARY_BYTES) continue;
    size += bytes;
    ids.add(id);
    files.push({id, name, data, bytes});
  }
  return files;
}

function normalizeCustom(value = {}) {
  const fontFiles = normalizeFontFiles(value.fontFiles);
  const localFont = cleanFontName(value.localFont);
  const selectedFont = string(value.font);
  const hasSelectedFont = Object.hasOwn(BUILTIN_FONTS, selectedFont) ||
    (selectedFont === "local" && localFont) || fontFiles.some(file => file.id === selectedFont);
  const ranges = Object.fromEntries(Object.entries(APPEARANCE_RANGES).map(([key, {min, max, initial}]) =>
    [key, Number.isFinite(value[key]) ? Math.min(max, Math.max(min, value[key])) : initial]
  ));
  return {
    ...Object.fromEntries(Object.keys(COLOR_FIELDS).map(key => [key, colorValue(value[key])])),
    ...ranges,
    background: Object.hasOwn(BACKGROUNDS, value.background) ? value.background : "plain",
    style: Object.hasOwn(CARD_STYLES, value.style) ? value.style : "filled",
    font: hasSelectedFont ? selectedFont : "", localFont, fontFiles
  };
}

function luminance(color) {
  const number = Number.parseInt(color.slice(1), 16);
  const linear = [16, 8, 0].map(shift => {
    const channel = (number >> shift & 255) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
}

function contrast(first, second) {
  const light = luminance(first), dark = luminance(second);
  return (Math.max(light, dark) + 0.05) / (Math.min(light, dark) + 0.05);
}

function readableForeground(color) {
  return contrast(color, "#ffffff") >= contrast(color, "#000000") ? "#ffffff" : "#000000";
}

function getAppearance() {
  const custom = state.custom;
  const palette = PALETTES[state.theme] || PALETTES.light;
  const colors = Object.fromEntries(Object.keys(COLOR_FIELDS).map(key => [key, custom[key] || palette[key]]));
  return {custom, palette, colors};
}

function cssFontName(name) {
  return '"' + name.replace(/["\\]/g, "\\$&") + '"';
}

function fontBuffer(base64) {
  const text = atob(base64);
  const bytes = new Uint8Array(text.length);
  for (let index = 0; index < text.length; index++) bytes[index] = text.charCodeAt(index);
  return bytes;
}

function encodeFont(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunks = [];
  for (let index = 0; index < bytes.length; index += 0x8000) {
    chunks.push(String.fromCharCode(...bytes.subarray(index, index + 0x8000)));
  }
  return btoa(chunks.join(""));
}

function newFontFace(buffer) {
  return new FontFace("ApexImported" + (++nextFontFamily), buffer);
}

function getLoadedFont(file) {
  let record = loadedFonts.get(file.id);
  if (record) return record;
  try {
    const face = newFontFace(fontBuffer(file.data));
    record = {data: file.data, face};
    loadedFonts.set(file.id, record);
    face.load().then(() => {
      if (loadedFonts.get(file.id) !== record) return;
      document.fonts.add(face);
      if (state.custom.font === file.id) setFontMessage("");
    }, () => {
      if (state.custom.font === file.id) setFontMessage("O navegador não conseguiu abrir esta fonte.", true);
    });
    return record;
  } catch {
    setFontMessage("O navegador não conseguiu abrir esta fonte.", true);
  }
}

function updateTypeface(custom) {
  const files = custom.fontFiles || [];
  const matching = new Map(files.map(file => [file.id, file.data]));
  for (const [id, record] of loadedFonts) {
    if (matching.get(id) !== record.data) {
      document.fonts.delete(record.face);
      loadedFonts.delete(id);
    }
  }
  const file = files.find(entry => entry.id === custom.font);
  if (file) return getLoadedFont(file)?.face.family || "";
  if (custom.font === "local" && custom.localFont) return cssFontName(custom.localFont);
  return Object.hasOwn(BUILTIN_FONTS, custom.font) ? custom.font : "";
}

function applyTheme() {
  const {custom, colors} = getAppearance();
  const {bg, surface, accent, text, sidebar, tint} = colors;
  const onAccent = readableForeground(accent);
  const onSidebar = readableForeground(sidebar);
  const editorText = contrast(text, surface) >= 4.5 ? text : readableForeground(surface);
  const link = contrast(accent, surface) >= 4.5 && contrast(accent, bg) >= 4.5 ? accent : text;
  const font = updateTypeface(custom);
  const variables = {
    "--bg": bg, "--surface": surface, "--text": text, "--accent": accent,
    "--palette-tint": tint, "--sidebar-bg": sidebar, "--sidebar-text": onSidebar,
    "--action-color": accent, "--action-text": onAccent, "--link-color": link,
    "--appearance-ink": editorText,
    "--appearance-muted": `color-mix(in srgb, ${editorText} 76%, ${surface})`,
    "--muted": `color-mix(in srgb, ${text} 76%, ${surface})`,
    "--line": `color-mix(in srgb, ${text} 17%, ${surface})`,
    "--surface-2": `color-mix(in srgb, ${tint} 22%, ${surface})`,
    "--accent-2": `color-mix(in srgb, ${tint} 61%, ${surface})`,
    "--card-radius": (custom.radius ?? APPEARANCE_RANGES.radius.initial) + "px",
    "--gap": (custom.gap ?? APPEARANCE_RANGES.gap.initial) + "px",
    "--text-scale": (custom.scale ?? APPEARANCE_RANGES.scale.initial) / 100,
    "--font": font ? font + ", system-ui, sans-serif" : ""
  };
  for (const [key, value] of Object.entries(variables)) {
    if (value === "") document.body.style.removeProperty(key);
    else document.body.style.setProperty(key, value);
  }
  document.body.classList.toggle("theme-dark", luminance(surface) < 0.18);
  document.body.dataset.cardStyle = custom.style || "filled";
  document.body.dataset.background = custom.background || "plain";
  document.querySelector('meta[name="theme-color"]').content = sidebar;
  syncAppearanceIndicators(colors);
}

function optionsHTML(options) {
  return Object.entries(options).map(([value, label]) => `<option value="${E(value)}">${E(label)}</option>`).join("");
}

function syncAppearanceIndicators(colors) {
  const {custom, palette} = getAppearance();
  $$("#theme-editor [data-theme]").forEach(button =>
    button.setAttribute("aria-pressed", String(button.dataset.theme === state.theme)));
  $$("#theme-editor [data-hex]").forEach(output => {
    output.textContent = colors[output.dataset.hex].toUpperCase();
  });
  $$("#theme-editor [data-range]").forEach(output => {
    const {initial, unit} = APPEARANCE_RANGES[output.dataset.range];
    output.textContent = (custom[output.dataset.range] ?? initial) + unit;
  });
  const warning = $("#appearance-contrast");
  if (warning) warning.hidden = contrast(colors.text, colors.surface) >= 4.5 && contrast(colors.text, colors.bg) >= 4.5;
  const preview = $("#appearance-preview-title");
  if (preview) preview.textContent = palette.name;
}

function syncAppearanceEditor() {
  const {custom, colors} = getAppearance();
  $$("#theme-editor [data-pref]").forEach(control => {
    const key = control.dataset.pref;
    control.value = colors[key] ?? custom[key] ?? APPEARANCE_RANGES[key]?.initial ??
      (key === "background" ? "plain" : "filled");
  });
  const fonts = {...BUILTIN_FONTS};
  if (custom.localFont) fonts.local = custom.localFont + " (aparelho)";
  (custom.fontFiles || []).forEach(file => { fonts[file.id] = file.name + " (importada)"; });
  const select = $("#appearance-font");
  select.innerHTML = optionsHTML(fonts);
  select.value = custom.font || "";
  $("#appearance-local-font").value = custom.localFont || "";
  $("#appearance-remove-font").hidden = !(custom.fontFiles || []).some(file => file.id === select.value);
  const face = loadedFonts.get(select.value)?.face;
  setFontMessage(face?.status === "error" ? "O navegador não conseguiu abrir esta fonte." : "", face?.status === "error");
  syncAppearanceIndicators(colors);
}

function setFontMessage(message, error = false) {
  const status = $("#appearance-font-message");
  if (!status) return;
  status.textContent = message;
  status.classList.toggle("form-error", error);
}

function saveAppearance() {
  applyTheme();
  syncAppearanceEditor();
  saveState();
}

async function importAppearanceFont(event) {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file || fontImportPending) return;
  const importState = state;
  const files = state.custom.fontFiles || [];
  if (!FONT_FORMATS.test(file.name)) {
    setFontMessage("Escolha um arquivo TTF, OTF, WOFF ou WOFF2.", true);
    return;
  }
  if (!file.size || file.size > MAX_FONT_BYTES || files.reduce((sum, entry) => sum + entry.bytes, 0) + file.size > MAX_FONT_LIBRARY_BYTES) {
    setFontMessage("O limite é de 8 MB por arquivo e 16 MB para as fontes guardadas.", true);
    return;
  }
  const button = $("#appearance-import-font");
  button.disabled = true;
  fontImportPending = true;
  setFontMessage("Carregando fonte…");
  try {
    const buffer = await file.arrayBuffer();
    const face = await newFontFace(buffer).load();
    if (state !== importState) return;
    const name = cleanFontName(file.name.replace(FONT_FORMATS, "")) || "Fonte importada";
    const previous = state.custom.font;
    const data = encodeFont(buffer);
    const duplicate = (state.custom.fontFiles || []).find(entry => entry.data === data);
    if (duplicate) {
      state.custom.font = duplicate.id;
      saveAppearance();
      setFontMessage("Fonte selecionada.");
      return;
    }
    const entry = {id: "file:" + uid(), name, data, bytes: file.size};
    state.custom.fontFiles = [...(state.custom.fontFiles || []), entry];
    state.custom.font = entry.id;
    loadedFonts.set(entry.id, {data, face});
    document.fonts.add(face);
    try {
      await storeState();
      if (state !== importState) return;
      applyTheme();
      syncAppearanceEditor();
      setFontMessage("Fonte importada e salva.");
    } catch {
      if (state !== importState) return;
      state.custom.fontFiles = state.custom.fontFiles.filter(font => font.id !== entry.id);
      if (state.custom.font === entry.id) state.custom.font = previous;
      applyTheme();
      syncAppearanceEditor();
      setFontMessage("O navegador ficou sem espaço para salvar esta fonte.", true);
    }
  } catch {
    if (state === importState) setFontMessage("O navegador não conseguiu abrir esse arquivo de fonte.", true);
  } finally {
    fontImportPending = false;
    button.disabled = false;
  }
}

function setupAppearance() {
  const editor = $("#theme-editor");
  editor.innerHTML = `<section class="appearance-preview" aria-label="Prévia da aparência">
    <div class="appearance-preview-sidebar" aria-hidden="true"><span>A</span><i></i><i></i></div>
    <div class="appearance-preview-content"><h3 id="appearance-preview-title">Claro</h3>
      <div class="appearance-preview-card"><div><strong>Meu espaço</strong><small>Aa · 123</small></div>
      <span class="appearance-preview-button">Adicionar</span></div></div>
  </section>
  <div class="appearance-tabs" role="group" aria-label="Opções de personalização">
    <button type="button" data-appearance-tab="colors" aria-pressed="true" aria-controls="appearance-colors">Cores</button>
    <button type="button" data-appearance-tab="type" aria-pressed="false" aria-controls="appearance-type">Fontes</button>
    <button type="button" data-appearance-tab="layout" aria-pressed="false" aria-controls="appearance-layout">Layout</button>
  </div>
  <section id="appearance-colors" class="appearance-pane">
    <h3>Paletas</h3>
    <div class="appearance-palettes">${Object.entries(PALETTES).map(([key, {name, bg, surface, accent, sidebar}]) =>
      `<button class="appearance-palette" type="button" data-theme="${key}" aria-pressed="false">
        <span class="appearance-swatch" aria-hidden="true"><i style="background:${sidebar}"></i>
        <i style="background:${bg}"></i><i style="background:${surface}"></i><i style="background:${accent}"></i></span>
        ${E(name)}</button>`).join("")}</div>
    <div class="appearance-row"><h3>Cores personalizadas</h3>
      <button type="button" class="outline-button" id="appearance-reset-colors">Repor cores da paleta</button></div>
    <div class="appearance-colors">${Object.entries(COLOR_FIELDS).map(([key, label]) =>
      `<label>${label}<span><input type="color" data-pref="${key}"><small data-hex="${key}"></small></span></label>`).join("")}</div>
    <p id="appearance-contrast" class="form-error" role="status" hidden>O contraste entre o texto e o fundo está baixo.</p>
    <label class="appearance-field">Padrão de fundo<select class="mini-input" data-pref="background">${optionsHTML(BACKGROUNDS)}</select></label>
  </section>
  <section id="appearance-type" class="appearance-pane" hidden>
    <label class="appearance-field">Fonte do aplicativo<select class="mini-input" id="appearance-font"></select></label>
    <form id="appearance-local-form" class="appearance-local-form">
      <label class="appearance-field">Fonte instalada neste aparelho
        <input id="appearance-local-font" name="family" class="mini-input" required maxlength="120" placeholder="Ex.: Segoe UI"></label>
      <button class="outline-button" type="submit">Aplicar fonte</button>
    </form>
    <div class="appearance-row appearance-font-actions">
      <button class="outline-button" type="button" id="appearance-import-font">Importar arquivo de fonte</button>
      <button class="outline-button" type="button" id="appearance-remove-font" hidden>Remover fonte selecionada</button>
      <input type="file" id="appearance-font-file" accept=".ttf,.otf,.woff,.woff2" hidden>
    </div>
    <p class="appearance-help">Arquivos TTF, OTF, WOFF e WOFF2 ficam salvos no navegador.</p>
    <p class="appearance-help" id="appearance-font-message" role="status"></p>
  </section>
  <section id="appearance-layout" class="appearance-pane" hidden>
    <label class="appearance-field">Estilo dos cartões<select class="mini-input" data-pref="style">${optionsHTML(CARD_STYLES)}</select></label>
    ${Object.entries(APPEARANCE_RANGES).map(([key, {label, min, max}]) =>
      `<label class="appearance-field"><span class="appearance-row">${label}<output data-range="${key}"></output></span>
      <input type="range" data-pref="${key}" min="${min}" max="${max}"></label>`).join("")}
    <button class="outline-button" type="button" id="appearance-reset-layout">Restaurar layout padrão</button>
  </section>
  <div class="appearance-footer"><button class="outline-button" type="button" id="reset-custom">Restaurar padrão</button></div>`;

  $("#open-themes").onclick = () => {
    syncAppearanceEditor();
    openOverlay("themes-overlay");
  };
  $$("[data-appearance-tab]", editor).forEach(button => {
    button.onclick = () => {
      $$("[data-appearance-tab]", editor).forEach(tab => {
        const selected = button === tab;
        tab.setAttribute("aria-pressed", String(selected));
        document.getElementById(tab.getAttribute("aria-controls")).hidden = !selected;
      });
    };
  });
  $$("[data-theme]", editor).forEach(button => {
    button.onclick = () => {
      state.theme = button.dataset.theme;
      Object.keys(COLOR_FIELDS).forEach(key => { delete state.custom[key]; });
      saveAppearance();
    };
  });
  $$("#theme-editor [data-pref]").forEach(control => {
    const update = () => {
      state.custom[control.dataset.pref] = control.type === "range" ? Number(control.value) : control.value;
      applyTheme();
    };
    control.oninput = update;
    control.onchange = () => {
      update();
      saveState();
    };
  });
  $("#appearance-reset-colors").onclick = () => {
    Object.keys(COLOR_FIELDS).forEach(key => { delete state.custom[key]; });
    saveAppearance();
  };
  $("#appearance-reset-layout").onclick = () => {
    ["style", ...Object.keys(APPEARANCE_RANGES)].forEach(key => { delete state.custom[key]; });
    saveAppearance();
  };
  $("#reset-custom").onclick = () => {
    const {fontFiles = [], localFont = ""} = state.custom;
    state.custom = {fontFiles, localFont};
    saveAppearance();
  };
  $("#appearance-font").onchange = event => {
    state.custom.font = event.target.value;
    saveAppearance();
  };
  $("#appearance-local-form").onsubmit = event => {
    event.preventDefault();
    const name = cleanFontName($("#appearance-local-font").value);
    if (!name) {
      setFontMessage("Digite o nome de uma fonte instalada.", true);
      return;
    }
    state.custom.localFont = name;
    state.custom.font = "local";
    saveAppearance();
  };
  $("#appearance-import-font").onclick = () => $("#appearance-font-file").click();
  $("#appearance-font-file").onchange = importAppearanceFont;
  $("#appearance-remove-font").onclick = () => {
    state.custom.fontFiles = (state.custom.fontFiles || []).filter(file => file.id !== state.custom.font);
    state.custom.font = "";
    saveAppearance();
    setFontMessage("Fonte removida do Apex Life.");
  };
}

