'use strict';

/* =========================================================
   Mi Biblioteca — lógica de la app
   Dos secciones: libros y manga (por series con tomos).
   Datos guardados en localStorage (solo en este dispositivo).
   ========================================================= */

// ⚠️ Sube este número (y VERSION en sw.js) cada vez que publiques cambios
const APP_VERSION = 'v10';

const STORAGE_KEY = 'biblioteca.v1';          // ¡No cambiar nunca! Aquí están tus datos
const SECTION_KEY = 'biblioteca.section';
const AUTO_BACKUP_KEY = 'biblioteca.autoBackups';
const LAST_VERSION_KEY = 'biblioteca.lastVersion';
const MAX_AUTO_BACKUPS = 3;
const MONTHS = ['Ene', 'Feb', 'Mar', 'Abr', 'May', 'Jun', 'Jul', 'Ago', 'Sep', 'Oct', 'Nov', 'Dic'];
const MIN_SESSION_MS = 10 * 1000; // sesiones de menos de 10 s se descartan
const DEFAULT_REMINDER = { enabled: true, time: '21:00' };

const SECTIONS = {
  books: {
    title: 'Mi Biblioteca',
    themeColor: '#1f3a2e',
    status: { pending: 'Pendiente', reading: 'Leyendo', read: 'Leído', abandoned: 'Abandonado', wish: 'Deseado' },
    chips: { reading: 'Leyendo', pending: 'Pendientes', read: 'Leídos', abandoned: 'Abandonados', wish: '🎁 Deseos' },
    search: 'Buscar por título o autor',
    empty: 'Tu estantería está vacía.<br>Pulsa <b>Añadir</b> para escanear tu primer libro.',
    scanHint: 'Apunta la cámara al código ISBN de la contraportada.',
    unit: 'libros',
  },
  manga: {
    title: 'Mi Manga',
    themeColor: '#b3262d',
    status: { pending: 'Pendiente', reading: 'En curso', read: 'Completada', abandoned: 'Abandonada', wish: 'Deseada' },
    chips: { reading: 'En curso', pending: 'Pendientes', read: 'Completadas', abandoned: 'Abandonadas', wish: '🎁 Deseos' },
    search: 'Buscar serie o autor',
    empty: 'Aún no tienes manga.<br>Pulsa <b>Añadir</b> y escanea cualquier tomo.',
    scanHint: 'Escanea el código de cualquier tomo: se añadirá a su serie.',
    unit: 'tomos',
  },
};
// Estados que se eligen en la ficha ("wish" = lista de deseos, se gestiona aparte)
const MAIN_STATUSES = ['pending', 'reading', 'read', 'abandoned'];

/* ---------------- Estado y almacenamiento ---------------- */

let state = load();
const ui = {
  section: localStorage.getItem(SECTION_KEY) === 'manga' ? 'manga' : 'books',
  view: 'library',
  filter: 'all',
  query: '',
  statsYear: new Date().getFullYear(),
  openBookId: null,
  volEdit: false,
  volAddOpen: false,
  popVol: null,   // tomo recién marcado (para animarlo)
  popStar: null,  // estrella recién pulsada
  closeTimer: null,
  quoteOpen: false,
  quoteDraft: '',
};

function emptyState() {
  return { version: 2, books: [], goals: { books: {}, manga: {} }, activeTimer: null, reminder: { ...DEFAULT_REMINDER } };
}

// Adapta datos de versiones anteriores al formato actual
function migrate(data) {
  const s = { ...emptyState(), ...data };
  s.books = (s.books || []).map((b) => {
    const item = { section: 'books', quotes: [], ...b };
    // v6: los tomos pueden ser deseados (owned: false); los antiguos ya eran tuyos
    if (Array.isArray(item.volumes)) item.volumes = item.volumes.map((v) => ({ owned: true, ...v }));
    return item;
  });
  const g = s.goals || {};
  if (!g.books && !g.manga) s.goals = { books: g, manga: {} }; // antes: { 2026: 12 }
  else s.goals = { books: g.books || {}, manga: g.manga || {} };
  s.reminder = { ...DEFAULT_REMINDER, ...(data.reminder || {}) };
  s.version = 2;
  return s;
}

// Guarda una copia de los datos tal cual están (se conservan las 3 más recientes)
function addAutoBackup(raw, reason) {
  if (!raw) return;
  let list = [];
  try { list = JSON.parse(localStorage.getItem(AUTO_BACKUP_KEY) || '[]'); } catch (e) { list = []; }
  list.unshift({ at: Date.now(), reason, data: raw });
  list = list.slice(0, MAX_AUTO_BACKUPS);
  while (list.length) {
    try { localStorage.setItem(AUTO_BACKUP_KEY, JSON.stringify(list)); return; } catch (e) { list.pop(); } // sin espacio: guarda menos copias
  }
}

function getAutoBackups() {
  try { return JSON.parse(localStorage.getItem(AUTO_BACKUP_KEY) || '[]'); } catch (e) { return []; }
}

function load() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    // Primera vez que se abre una versión nueva: copia de seguridad ANTES de adaptar los datos
    const lastVersion = localStorage.getItem(LAST_VERSION_KEY);
    if (lastVersion !== APP_VERSION) {
      addAutoBackup(raw, lastVersion ? `Antes de actualizar de ${lastVersion} a ${APP_VERSION}` : `Antes de actualizar a ${APP_VERSION}`);
      localStorage.setItem(LAST_VERSION_KEY, APP_VERSION);
    }
    return raw ? migrate(JSON.parse(raw)) : emptyState();
  } catch (e) {
    console.error('No se pudo leer la biblioteca', e);
    return emptyState();
  }
}

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch (e) {
    toast('⚠️ No se pudo guardar. ¿Almacenamiento lleno?');
  }
}

// Pide al navegador que no borre los datos automáticamente
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

/* ---------------- Utilidades ---------------- */

const $ = (sel) => document.querySelector(sel);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function toast(msg, ms = 2500) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

// Diálogo propio (los navegadores pueden bloquear confirm/prompt).
// Devuelve { ok, value }.
function openDialog({ message, okLabel = 'Aceptar', cancelLabel = 'Cancelar', danger = false, input = null }) {
  return new Promise((resolve) => {
    const dlg = $('#dialog');
    const ok = $('#dialog-ok');
    const cancel = $('#dialog-cancel');
    const field = $('#dialog-input');
    $('#dialog-msg').textContent = message;
    ok.textContent = okLabel;
    cancel.textContent = cancelLabel;
    ok.className = `btn ${danger ? 'danger-fill' : 'primary'}`;
    field.classList.toggle('hidden', !input);
    if (input) {
      field.type = input.type || 'number';
      field.value = input.value ?? '';
      field.placeholder = input.placeholder || '';
    }
    dlg.classList.remove('hidden');
    if (input) setTimeout(() => { field.focus(); field.select(); }, 50);
    const done = (result) => {
      dlg.classList.add('hidden');
      ok.onclick = cancel.onclick = dlg.onclick = field.onkeydown = null;
      resolve({ ok: result, value: field.value });
    };
    ok.onclick = () => done(true);
    cancel.onclick = () => done(false);
    dlg.onclick = (e) => { if (e.target === dlg) done(false); };
    field.onkeydown = (e) => { if (e.key === 'Enter') done(true); };
  });
}

async function askConfirm(message, okLabel = 'Aceptar', danger = false) {
  return (await openDialog({ message, okLabel, danger })).ok;
}

// Pide un dato; devuelve el texto escrito o null si se cancela
async function askInput(message, input, okLabel = 'Guardar', cancelLabel = 'Omitir') {
  const r = await openDialog({ message, okLabel, cancelLabel, input });
  return r.ok ? r.value : null;
}

function fmtDuration(ms, withSeconds = false) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (withSeconds) return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':');
  if (h === 0) return `${m} min`;
  return `${h} h ${m} min`;
}

function fmtDate(ts) {
  return new Date(ts).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
}

function toDateInput(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function stars(n) {
  return n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '';
}

function norm(str) {
  return String(str || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
}

function coverHTML(item) {
  const fallback = `<div class="fallback">${esc(item.title)}</div>`;
  if (!item.cover) return `<div class="cover">${fallback}</div>`;
  // Si la imagen falla, se muestra el título sobre fondo de color
  return `<div class="cover"><img src="${esc(item.cover)}" alt="" loading="lazy"
    onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'fallback',textContent:${esc(JSON.stringify(item.title))}}))"></div>`;
}

function bookTime(book) {
  let ms = (book.sessions || []).reduce((sum, s) => sum + (s.end - s.start), 0);
  if (state.activeTimer && state.activeTimer.bookId === book.id) ms += Date.now() - state.activeTimer.start;
  return ms;
}

function findBook(id) {
  return state.books.find((b) => b.id === id);
}

function sectionItems(section = ui.section) {
  return state.books.filter((b) => b.section === section);
}

function sortedVolumes(series) {
  return (series.volumes || []).slice().sort((a, b) => a.number - b.number);
}

const ownedVolumes = (series) => (series.volumes || []).filter((v) => v.owned !== false);
const wantedVolumes = (series) => (series.volumes || []).filter((v) => v.owned === false);

// Tomos de la serie completa: los publicados (de internet o a mano) o, si no se sabe, los que conoces
function seriesTotal(series) {
  const known = (series.volumes || []).reduce((m, v) => Math.max(m, v.number), 0);
  return Math.max(series.totalVolumes || 0, known);
}

// Tomo que estás leyendo: el elegido o, si no, el primero que tienes sin leer
function currentVolume(series) {
  const owned = sortedVolumes(series).filter((v) => v.owned !== false);
  return owned.find((v) => v.number === series.currentVolume && !v.read)
    || owned.find((v) => !v.read) || null;
}

// Tomos que te faltan para completar la serie, en rangos: "4, 9–12"
function missingRanges(series) {
  const total = series.totalVolumes || 0;
  const have = new Set((series.volumes || []).map((v) => v.number));
  const out = [];
  for (let n = 1; n <= total; n++) {
    if (have.has(n)) continue;
    let end = n;
    while (end + 1 <= total && !have.has(end + 1)) end++;
    out.push(end > n ? `${n}–${end}` : `${n}`);
    n = end;
  }
  return out;
}

function markVolumeRead(series, v, read = true) {
  v.read = read;
  v.readAt = read ? Date.now() : null;
  if (read && v.pages) v.page = v.pages;
  if (read && series.currentVolume === v.number) series.currentVolume = null; // pasa al siguiente
  if (read && series.status === 'pending') { series.status = 'reading'; series.startedAt = series.startedAt || Date.now(); }
}

// Si ya has leído todos los tomos de una serie terminada, ofrece marcarla como completada
async function checkSeriesComplete(series) {
  const total = series.totalVolumes;
  if (!total || series.ongoing || series.status === 'read') return;
  const read = ownedVolumes(series).filter((v) => v.read).length;
  if (read >= total && await askConfirm(`¡Has leído los ${total} tomos! 🎉\n¿Marcar «${series.title}» como completada?`, 'Sí, completada')) {
    setStatus(series, 'read');
  }
}

/* ---- Datos de la serie desde internet (AniList; si falla, MyAnimeList vía Jikan) ---- */

function fetchWithTimeout(url, opts = {}, ms = 10000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  return fetch(url, { ...opts, signal: ctrl.signal }).finally(() => clearTimeout(t));
}

// De una lista de { names, ... } elige la que se llama igual que la serie (o la primera)
function pickSeries(list, name) {
  const n = norm(name);
  return list.find((m) => m.names.map(norm).includes(n)) || list[0] || null;
}

async function fetchAniList(name) {
  const query = `query($s:String){Page(perPage:10){media(search:$s,type:MANGA,format:MANGA){
    title{romaji english native} synonyms volumes status siteUrl}}}`;
  const res = await fetchWithTimeout('https://graphql.anilist.co', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ query, variables: { s: name } }),
  });
  if (!res.ok) throw new Error(`AniList ${res.status}`);
  const list = ((await res.json()).data?.Page?.media || []).map((m) => ({
    names: [m.title.romaji, m.title.english, m.title.native, ...(m.synonyms || [])].filter(Boolean),
    title: m.title.english || m.title.romaji,
    volumes: m.volumes || null,
    ongoing: m.status === 'RELEASING' || m.status === 'HIATUS',
    source: 'AniList',
  }));
  return pickSeries(list, name);
}

async function fetchJikan(name) {
  const res = await fetchWithTimeout(`https://api.jikan.moe/v4/manga?q=${encodeURIComponent(name)}&limit=10&type=manga`);
  if (!res.ok) throw new Error(`Jikan ${res.status}`);
  const list = ((await res.json()).data || []).map((m) => ({
    names: [m.title, m.title_english, m.title_japanese, ...(m.titles || []).map((t) => t.title), ...(m.title_synonyms || [])].filter(Boolean),
    title: m.title_english || m.title,
    volumes: m.volumes || null,
    ongoing: m.status === 'Publishing' || m.status === 'On Hiatus',
    source: 'MyAnimeList',
  }));
  return pickSeries(list, name);
}

async function fetchSeriesInfo(name) {
  try {
    const a = await fetchAniList(name);
    if (a) return a;
  } catch (e) { console.warn(e); }
  return fetchJikan(name);
}

// force = lo has pedido tú (sobrescribe lo escrito a mano)
async function updateSeriesInfo(series, force = false) {
  series.infoChecked = Date.now();
  save();
  let info = null;
  try { info = await fetchSeriesInfo(series.title); } catch (e) {
    console.warn(e);
    series.infoChecked = null; // sin conexión: se vuelve a intentar la próxima vez
    save();
    if (force) toast('No se pudo buscar ahora. Inténtalo más tarde.');
    return;
  }
  if (!info) { if (force) toast('No he encontrado esta serie en internet'); return; }
  series.infoTitle = info.title;
  series.infoSourceName = info.source;
  if (force || series.infoSource !== 'manual') {
    series.ongoing = info.ongoing;
    if (info.volumes) series.totalVolumes = info.volumes;
    series.infoSource = 'internet';
  }
  save();
  if (ui.openBookId === series.id) renderSheet();
  if (ui.view === 'library') renderLibrary();
  const total = series.totalVolumes;
  toast(total ? `📚 «${series.title}»: ${total} tomos${series.ongoing ? ' (en curso)' : ''}`
    : `📚 «${series.title}» sigue publicándose: pon cuántos tomos hay en «Editar datos»`);
}

// Progreso para la barra de la estantería: { pct, label } o null (lista de deseos)
function itemProgress(b) {
  if (b.status === 'wish') return null;
  if (b.section === 'manga') {
    const read = ownedVolumes(b).filter((v) => v.read).length;
    const total = seriesTotal(b);
    if (!total) return { pct: 0, label: '0 tomos' };
    return { pct: Math.min(100, Math.round((read / total) * 100)), label: `${read}/${total} leídos` };
  }
  if (b.status === 'read') return { pct: 100, label: 'Leído' };
  if (b.pages) {
    const page = Math.min(b.currentPage || 0, b.pages);
    return { pct: Math.round((page / b.pages) * 100), label: `Pág. ${page}/${b.pages}` };
  }
  return { pct: 0, label: b.currentPage ? `Pág. ${b.currentPage}` : 'Sin empezar' };
}

// Páginas por hora, usando las sesiones en las que apuntaste la página
function readingSpeed(book) {
  let pages = 0;
  let ms = 0;
  let prev = 0; // la primera sesión empieza en la página 0
  let prevVol; // en manga, cada tomo empieza otra vez en la página 0
  (book.sessions || []).forEach((s) => {
    if (s.page == null) { prev = null; return; } // sin dato: no se puede calcular el tramo siguiente
    if (s.volume !== prevVol) { prev = 0; prevVol = s.volume; }
    if (prev != null && s.page > prev) { pages += s.page - prev; ms += s.end - s.start; }
    prev = s.page;
  });
  if (pages < 1 || ms < 60 * 1000) return null;
  return pages / (ms / 3600000);
}

// Portada de la serie = la del tomo con número más bajo que tenga portada
function refreshSeriesCover(series) {
  const v = sortedVolumes(series).find((x) => x.cover);
  if (v) series.cover = v.cover;
}

/* ---------------- Secciones (Libros / Manga) ---------------- */

function setSection(section) {
  ui.section = section;
  ui.filter = 'all';
  ui.query = '';
  $('#search').value = '';
  document.body.dataset.section = section;
  try { localStorage.setItem(SECTION_KEY, section); } catch (e) { /* sin almacenamiento */ }

  const cfg = SECTIONS[section];
  document.querySelectorAll('.section-switch button').forEach((b) =>
    b.classList.toggle('active', b.dataset.section === section));
  document.querySelector('meta[name="theme-color"]').content = cfg.themeColor;
  $('#search').placeholder = cfg.search;
  $('#scan-hint').textContent = cfg.scanHint;
  $('#status-filter').innerHTML = `<button class="chip active" data-status="all">Todos</button>` +
    Object.entries(cfg.chips).map(([k, v]) => `<button class="chip" data-status="${k}">${v}</button>`).join('');
  $('#lookup-result').innerHTML = '';
  // Reinicia la animación de entrada del contenido
  const main = $('main');
  main.classList.remove('switching');
  void main.offsetWidth;
  main.classList.add('switching');
  showView(ui.view);
}

document.querySelectorAll('.section-switch button').forEach((b) =>
  b.addEventListener('click', () => { if (b.dataset.section !== ui.section) setSection(b.dataset.section); }));

/* ---------------- Navegación ---------------- */

const VIEW_TITLES = { add: 'Añadir', stats: 'Estadísticas', settings: 'Ajustes' };

function showView(name) {
  ui.view = name;
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  $('#view-title').textContent = name === 'library' ? SECTIONS[ui.section].title : VIEW_TITLES[name];
  if (name !== 'add') stopScanner();
  if (name === 'library') renderLibrary(true);
  if (name === 'stats') renderStats();
  if (name === 'settings') renderSettings();
  window.scrollTo(0, 0);
}

document.querySelectorAll('.tab').forEach((t) => t.addEventListener('click', () => showView(t.dataset.view)));

/* ---------------- Estantería ---------------- */

function renderLibrary(animate = false) {
  const cfg = SECTIONS[ui.section];
  $('#shelf').classList.toggle('animate', animate);
  renderDaily();
  const q = norm(ui.query);
  const items = sectionItems()
    .filter((b) => {
      if (ui.filter === 'all') return b.status !== 'wish'; // los deseados van en su propio filtro
      if (ui.filter === 'wish') return b.status === 'wish' || wantedVolumes(b).length > 0;
      return b.status === ui.filter;
    })
    .filter((b) => !q || norm(`${b.title} ${b.authors}`).includes(q))
    .sort((a, b) => b.addedAt - a.addedAt);

  $('#shelf').innerHTML = items.map((b, i) => {
    const p = itemProgress(b);
    const bar = p ? `
      <div class="book-progress ${p.pct >= 100 ? 'done' : ''}" role="progressbar" aria-valuenow="${p.pct}" aria-valuemin="0" aria-valuemax="100" aria-label="Progreso">
        <div style="width:${p.pct}%"></div>
      </div>
      <div class="book-progress-label"><span>${p.label}</span><span>${p.pct}%</span></div>` : '';
    const isManga = b.section === 'manga';
    const wanted = isManga ? wantedVolumes(b).length : 0;
    const owned = isManga ? ownedVolumes(b).length : 0;
    const meta = isManga && (owned || wanted)
      ? [owned ? `Tengo ${owned}` : '', wanted ? `🎁 ${wanted}` : ''].filter(Boolean).join(' · ') : '';
    return `
      <button class="book ${b.status === 'wish' ? 'wish' : ''}" data-id="${b.id}" style="--i:${Math.min(i, 14)}">
        ${coverHTML(b)}
        <span class="badge ${b.status}">${cfg.status[b.status]}</span>
        ${bar}
        <div class="book-title">${esc(b.title)}</div>
        ${meta ? `<div class="book-meta">${meta}</div>` : ''}
        <div class="book-stars">${stars(b.rating)}</div>
      </button>`;
  }).join('');

  const empty = $('#empty-shelf');
  if (sectionItems().length === 0) {
    empty.innerHTML = cfg.empty;
    empty.classList.remove('hidden');
  } else if (items.length === 0) {
    empty.textContent = 'No hay nada que coincida.';
    empty.classList.remove('hidden');
  } else {
    empty.classList.add('hidden');
  }
  renderTimerBanner();
}

$('#shelf').addEventListener('click', (e) => {
  const btn = e.target.closest('.book');
  if (btn) openBook(btn.dataset.id);
});

$('#search').addEventListener('input', (e) => { ui.query = e.target.value; renderLibrary(); });

$('#status-filter').addEventListener('click', (e) => {
  const chip = e.target.closest('.chip');
  if (!chip) return;
  ui.filter = chip.dataset.status;
  document.querySelectorAll('#status-filter .chip').forEach((c) => c.classList.toggle('active', c === chip));
  renderLibrary(true);
});

function renderTimerBanner() {
  const el = $('#active-timer-banner');
  const t = state.activeTimer;
  const book = t && findBook(t.bookId);
  if (!book) { el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  el.innerHTML = `
    <span><span class="live"></span>${esc(book.title)} · <span data-timer>${fmtDuration(Date.now() - t.start, true)}</span></span>
    <button class="btn" data-open="${book.id}">Ver</button>`;
}

$('#active-timer-banner').addEventListener('click', (e) => {
  const b = e.target.closest('[data-open]');
  if (b) openBook(b.dataset.open);
});

/* ---------------- Ficha del libro / serie ---------------- */

function openBook(id) {
  const book = findBook(id);
  if (!book) return;
  if (book.section !== ui.section) setSection(book.section);
  ui.openBookId = id;
  ui.volEdit = false;
  ui.volAddOpen = false;
  ui.quoteOpen = false;
  ui.quoteDraft = '';
  renderSheet();
  // Series añadidas antes de la v10: busca una vez cuántos tomos tienen
  if (book.section === 'manga' && !book.infoChecked && navigator.onLine !== false) updateSeriesInfo(book);
  clearTimeout(ui.closeTimer);
  $('#sheet').classList.remove('hidden', 'closing');
  document.body.style.overflow = 'hidden';
}

function closeSheet() {
  ui.openBookId = null;
  const sheet = $('#sheet');
  if (!sheet.classList.contains('hidden')) {
    sheet.classList.add('closing'); // animación de bajada
    clearTimeout(ui.closeTimer);
    ui.closeTimer = setTimeout(() => sheet.classList.add('hidden'), 220);
  }
  document.body.style.overflow = '';
  if (ui.view === 'library') renderLibrary();
}

$('#sheet').addEventListener('click', (e) => { if (e.target.hasAttribute('data-close')) closeSheet(); });

function volumesHTML(series) {
  const vols = sortedVolumes(series);
  const owned = ownedVolumes(series);
  const read = owned.filter((v) => v.read).length;
  const wanted = vols.length - owned.length;
  const next = vols.length ? vols[vols.length - 1].number + 1 : 1;
  const total = series.totalVolumes;
  const missing = missingRanges(series);
  return `
    <label class="field">Tomos${total ? ` · ${total} publicados${series.ongoing ? ' (en curso)' : ''}` : series.ongoing ? ' · serie en curso' : ''}</label>
    <div class="card" style="margin:0">
      <div class="vol-summary">
        <span><b>${read}</b> leídos</span>
        <span><b>${owned.length}</b> tengo</span>
        ${wanted ? `<span><b>${wanted}</b> deseados</span>` : ''}
        ${total ? `<span><b>${Math.max(0, total - vols.length)}</b> me faltan</span>` : ''}
      </div>
      ${missing.length ? `<p class="muted small" style="margin:0 0 10px">Te faltan: ${missing.join(', ')}</p>` : ''}
      ${vols.length ? `
        <div class="volumes">
          ${vols.map((v) => {
            const cls = v.owned === false ? 'wanted' : (v.read ? 'read' : '');
            const label = v.owned === false ? ', deseado' : (v.read ? ', leído' : '');
            return `<button class="vol ${cls} ${ui.popVol === v.number ? 'pop' : ''}" data-vol="${v.number}"
              aria-label="Tomo ${v.number}${label}">${v.number}${ui.volEdit ? '<span class="x">✕</span>' : ''}</button>`;
          }).join('')}
        </div>
        <div class="vol-legend"><span><i></i>Lo tengo</span><span><i class="on"></i>Leído</span>${wanted ? '<span><i class="wanted"></i>Lo quiero</span>' : ''}</div>
        <p class="muted small" style="margin:4px 0 0">${ui.volEdit ? 'Toca un tomo para quitarlo.'
          : `Toca un tomo para marcarlo como leído${wanted ? ', o uno deseado cuando lo consigas' : ''}.`}</p>`
        : '<p class="muted small" style="margin:0">Aún no hay tomos en esta serie.</p>'}
      <div class="row" style="margin-top:10px">
        <button class="btn small" id="btn-vol-add">＋ Añadir tomos</button>
        ${vols.length ? `<button class="btn small" id="btn-vol-edit">${ui.volEdit ? 'Hecho' : 'Quitar tomos'}</button>` : ''}
      </div>
      ${ui.volAddOpen ? `
        <div class="vol-form">
          <div><label class="field" for="vol-from">Del tomo</label><input id="vol-from" type="number" min="1" inputmode="numeric" value="${next}"></div>
          <div><label class="field" for="vol-to">al tomo</label><input id="vol-to" type="number" min="1" inputmode="numeric" value="${next}"></div>
          <select id="vol-mode" aria-label="Cómo añadirlos">
            <option value="unread">Los tengo, sin leer</option>
            <option value="read">Los tengo y ya los he leído (antes de usar la app)</option>
            <option value="wish">🎁 Los quiero (lista de deseos)</option>
          </select>
          <button class="btn primary" id="btn-vol-save">Añadir</button>
        </div>` : ''}
    </div>`;
}

// Progreso por páginas (solo libros)
function progressHTML(book) {
  const page = book.currentPage || 0;
  const pct = book.pages ? Math.min(100, Math.round((page / book.pages) * 100)) : null;
  const speed = readingSpeed(book);
  const left = speed && book.pages && page < book.pages ? ((book.pages - page) / speed) * 3600000 : null;
  return `
    <label class="field">Progreso</label>
    <div class="card" style="margin:0">
      <div class="page-row">
        <span>Página</span>
        <input id="current-page" type="number" min="0" inputmode="numeric" value="${page || ''}" placeholder="0">
        <span class="muted">de ${book.pages || '?'}</span>
        ${pct != null ? `<span class="page-pct">${pct}%</span>` : ''}
      </div>
      ${pct != null ? `<div class="progress"><div style="width:${pct}%"></div></div>` : ''}
      <div class="speed">
        ${speed ? `<span>⚡ <b>${Math.round(speed)}</b> págs/hora</span>` : ''}
        ${left ? `<span>⏳ Te quedan <b>~${fmtDuration(left)}</b></span>` : ''}
        ${!speed ? '<span>Al parar el cronómetro te preguntaré la página para calcular tu velocidad.</span>' : ''}
      </div>
      ${book.pages ? '' : '<p class="muted small" style="margin:6px 0 0">Añade el nº de páginas en «Editar datos del libro» para ver el porcentaje.</p>'}
    </div>`;
}

// Progreso dentro del tomo que estás leyendo (solo manga)
function mangaProgressHTML(series) {
  const cur = currentVolume(series);
  const unread = sortedVolumes(series).filter((v) => v.owned !== false && !v.read);
  if (!cur) {
    return ownedVolumes(series).length ? `
      <label class="field">Leyendo ahora</label>
      <div class="card muted small" style="margin:0">Has leído todos los tomos que tienes. ¡A por el siguiente! 📚</div>` : '';
  }
  const page = cur.page || 0;
  const pct = cur.pages ? Math.min(100, Math.round((page / cur.pages) * 100)) : null;
  const speed = readingSpeed(series);
  const left = speed && cur.pages && page < cur.pages ? ((cur.pages - page) / speed) * 3600000 : null;
  return `
    <label class="field">Leyendo ahora</label>
    <div class="card" style="margin:0">
      <div class="page-row">
        <span>Tomo</span>
        <select id="cur-vol" aria-label="Tomo que estás leyendo">
          ${unread.map((v) => `<option value="${v.number}" ${v.number === cur.number ? 'selected' : ''}>${v.number}</option>`).join('')}
        </select>
      </div>
      <div class="page-row" style="margin-top:8px">
        <span>Página</span>
        <input id="vol-page" type="number" min="0" inputmode="numeric" value="${page || ''}" placeholder="0">
        <span class="muted">de</span>
        <input id="vol-pages" type="number" min="1" inputmode="numeric" value="${cur.pages || ''}" placeholder="?" aria-label="Páginas del tomo">
        ${pct != null ? `<span class="page-pct">${pct}%</span>` : ''}
      </div>
      ${pct != null ? `<div class="progress"><div style="width:${pct}%"></div></div>` : ''}
      <div class="speed">
        ${speed ? `<span>⚡ <b>${Math.round(speed)}</b> págs/hora</span>` : ''}
        ${left ? `<span>⏳ Te quedan <b>~${fmtDuration(left)}</b> de este tomo</span>` : ''}
        ${!speed ? '<span>Al parar el cronómetro te preguntaré la página del tomo.</span>' : ''}
      </div>
      ${cur.pages ? '' : '<p class="muted small" style="margin:6px 0 0">Escribe cuántas páginas tiene el tomo para ver el porcentaje.</p>'}
    </div>`;
}

// Citas favoritas
function quotesHTML(book) {
  const quotes = book.quotes || [];
  const isMangaQ = book.section === 'manga';
  const curQ = isMangaQ ? currentVolume(book) : null;
  return `
    <label class="field">Citas favoritas${quotes.length ? ` · ${quotes.length}` : ''}</label>
    <div class="quotes">
      ${quotes.slice().reverse().map((q) => `
        <blockquote class="quote">${esc(q.text)}
          <footer><span>${q.volume ? `Tomo ${q.volume} · ` : ''}${q.page ? `Pág. ${q.page} · ` : ''}${fmtDate(q.at)}</span>
          <button data-del-quote="${q.id}" aria-label="Borrar cita">✕</button></footer>
        </blockquote>`).join('')}
    </div>
    ${ui.quoteOpen ? `
      <div class="quote-form">
        <textarea id="quote-text" placeholder="Escribe la frase que te ha gustado…">${esc(ui.quoteDraft)}</textarea>
        <div class="row">
          ${isMangaQ ? `<input id="quote-volume" type="number" min="1" inputmode="numeric" placeholder="Tomo" aria-label="Tomo" value="${curQ ? curQ.number : ''}">` : ''}
          <input id="quote-page" type="number" min="1" inputmode="numeric" placeholder="Página" aria-label="Página" value="${(isMangaQ ? curQ && curQ.page : book.currentPage) || ''}">
          <button class="btn" id="btn-quote-cancel">Cancelar</button>
          <button class="btn primary" id="btn-quote-save" style="flex:1">Guardar cita</button>
        </div>
      </div>` : `
      <button class="btn small" id="btn-quote-add" style="margin-top:${quotes.length ? 10 : 0}px">＋ Añadir cita</button>`}`;
}

function renderSheet() {
  const book = findBook(ui.openBookId);
  if (!book) { closeSheet(); return; }
  const isManga = book.section === 'manga';
  const cfg = SECTIONS[book.section];
  const running = state.activeTimer && state.activeTimer.bookId === book.id;
  const sessions = (book.sessions || []).slice().reverse();
  const vols = book.volumes || [];

  const info = isManga
    ? `Tengo ${ownedVolumes(book).length}${book.totalVolumes ? ` de ${book.totalVolumes}` : ''} tomos${book.ongoing ? ' · en curso' : ''}${book.publisher ? `<br>${esc(book.publisher)}` : ''}`
    : `${book.pages ? `${book.pages} páginas<br>` : ''}
       ${book.publisher ? `${esc(book.publisher)}${book.year ? ', ' + esc(book.year) : ''}<br>` : ''}
       ${book.isbn ? `ISBN ${esc(book.isbn)}` : ''}`;

  $('#sheet-panel').innerHTML = `
    <div class="row space" style="margin-bottom:10px">
      <span></span>
      <button class="btn" data-close>Cerrar</button>
    </div>

    <div class="detail-head">
      ${coverHTML(book)}
      <div>
        <h2>${esc(book.title)}</h2>
        <div class="muted">${esc(book.authors || 'Autor desconocido')}</div>
        <div class="muted small" style="margin-top:6px">${info}</div>
      </div>
    </div>

    ${book.status === 'wish' ? `
      <div class="wish-card">
        <span>🎁 En tu lista de deseos</span>
        ${isManga ? '' : '<button class="btn small primary" id="btn-got-it">¡Ya lo tengo!</button>'}
      </div>
      ${isManga ? '<p class="muted small">Toca un tomo cuando lo consigas y la serie pasará a tu estantería.</p>' : ''}` : `
    <label class="field">Estado</label>
    <div class="seg" id="seg-status">
      ${MAIN_STATUSES.map((k) =>
        `<button data-status="${k}" class="${book.status === k ? 'active' : ''}">${cfg.status[k]}</button>`).join('')}
    </div>`}

    ${book.status === 'read' ? `
      <label class="field" for="finished-at">${isManga ? 'Completada el' : 'Terminado el'}</label>
      <input type="date" id="finished-at" value="${book.finishedAt ? toDateInput(book.finishedAt) : ''}">` : ''}

    ${isManga ? volumesHTML(book) : ''}

    ${!isManga && book.status !== 'wish' ? progressHTML(book) : ''}
    ${isManga && book.status !== 'wish' ? mangaProgressHTML(book) : ''}

    ${book.status === 'wish' && !isManga ? '' : `
    <label class="field">Tiempo de lectura</label>
    <div class="card" style="margin:0">
      <div class="timer-big ${running ? 'running' : ''}" data-timer-book="${book.id}">${fmtDuration(bookTime(book), true)}</div>
      <div class="muted small" style="text-align:center">
        ${(book.sessions || []).length} sesiones${book.status === 'read' && book.startedAt && book.finishedAt
          ? ` · ${Math.max(1, Math.round((book.finishedAt - book.startedAt) / 86400000))} días de principio a fin` : ''}
      </div>
      <button id="btn-timer" class="btn block ${running ? '' : 'primary'}">${running ? '⏹ Parar sesión' : '▶️ Empezar a leer'}</button>
      ${sessions.length ? `
        <details style="margin-top:10px">
          <summary class="muted small">Ver sesiones</summary>
          <ul class="sessions">
            ${sessions.map((s) => `
              <li><span>${fmtDate(s.start)} · ${fmtDuration(s.end - s.start)}${s.page ? ` <span class="pg">→ ${s.volume ? `T${s.volume} ` : ''}pág. ${s.page}</span>` : ''}</span>
              <button data-del-session="${s.start}" aria-label="Borrar sesión">✕</button></li>`).join('')}
          </ul>
        </details>` : ''}
    </div>

    <label class="field">Valoración</label>
    <div class="stars" id="stars">
      ${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${n <= (book.rating || 0) ? 'on' : ''} ${ui.popStar && n <= ui.popStar ? 'pop' : ''}"
        style="animation-delay:${(n - 1) * 50}ms" aria-label="${n} estrellas">★</button>`).join('')}
    </div>

    <label class="field" for="review">Reseña</label>
    <textarea id="review" placeholder="¿Qué te ha parecido?">${esc(book.review || '')}</textarea>

    ${quotesHTML(book)}
    `}

    ${book.status === 'wish' && !isManga ? `
      <label class="field" for="review">Notas</label>
      <textarea id="review" placeholder="Dónde comprarlo, precio, quién te lo recomendó…">${esc(book.review || '')}</textarea>` : ''}

    <details style="margin-top:16px">
      <summary class="muted small">Editar datos ${isManga ? 'de la serie' : 'del libro'}</summary>
      <label class="field" for="edit-title">${isManga ? 'Serie' : 'Título'}</label>
      <input id="edit-title" value="${esc(book.title)}">
      <label class="field" for="edit-authors">Autor</label>
      <input id="edit-authors" value="${esc(book.authors || '')}">
      ${isManga ? `
        <label class="field" for="edit-total">Tomos publicados</label>
        <div class="row">
          <input id="edit-total" type="number" min="1" inputmode="numeric" value="${book.totalVolumes || ''}" placeholder="?" style="flex:1">
          <label class="check"><input type="checkbox" id="edit-ongoing" ${book.ongoing ? 'checked' : ''}> En curso</label>
        </div>
        <button class="btn small" id="btn-series-info" style="margin-top:8px">🔎 Buscar en internet</button>
        ${book.infoTitle ? `<p class="muted small" style="margin:6px 0 0">Según ${esc(book.infoSourceName || 'internet')}: «${esc(book.infoTitle)}». Si no es esta serie, corrige el número a mano.</p>` : ''}` : `
        <label class="field" for="edit-pages">Páginas</label>
        <input id="edit-pages" type="number" inputmode="numeric" value="${book.pages || ''}">`}
    </details>

    <button id="btn-delete" class="btn danger block" style="margin-top:20px">Eliminar ${isManga ? 'serie' : 'libro'}</button>
  `;
  ui.popVol = null; // la animación "pop" solo se ve una vez
  ui.popStar = null;
}

$('#sheet-panel').addEventListener('click', async (e) => {
  const book = findBook(ui.openBookId);
  if (!book) return;

  const st = e.target.closest('[data-status]');
  if (st) { setStatus(book, st.dataset.status); return; }

  const star = e.target.closest('[data-star]');
  if (star) {
    const n = Number(star.dataset.star);
    book.rating = book.rating === n ? 0 : n; // pulsar la misma estrella la quita
    ui.popStar = book.rating || null;
    save(); renderSheet(); return;
  }

  // ---- Tomos ----
  const vol = e.target.closest('[data-vol]');
  if (vol) {
    const n = Number(vol.dataset.vol);
    if (ui.volEdit) {
      book.volumes = book.volumes.filter((v) => v.number !== n);
    } else {
      const v = book.volumes.find((x) => x.number === n);
      ui.popVol = n;
      if (v.owned === false) {
        // Tomo deseado → ¡conseguido!
        v.owned = true;
        if (book.status === 'wish') book.status = 'pending';
        toast(`🎉 Tomo ${n} conseguido`);
      } else {
        markVolumeRead(book, v, !v.read);
        if (!v.read) ui.popVol = null;
      }
    }
    save(); renderSheet();
    if (!ui.volEdit) await checkSeriesComplete(book);
    return;
  }
  if (e.target.id === 'btn-series-info') { toast('Buscando…'); updateSeriesInfo(book, true); return; }
  if (e.target.id === 'btn-vol-edit') { ui.volEdit = !ui.volEdit; ui.volAddOpen = false; renderSheet(); return; }
  if (e.target.id === 'btn-vol-add') { ui.volAddOpen = !ui.volAddOpen; ui.volEdit = false; renderSheet(); return; }
  if (e.target.id === 'btn-vol-save') {
    const from = parseInt($('#vol-from').value, 10);
    const to = parseInt($('#vol-to').value, 10) || from;
    const mode = $('#vol-mode').value;
    const alreadyRead = mode === 'read';
    if (!from || from < 1 || to < from || to - from > 300) { toast('Revisa los números de tomo'); return; }
    let added = 0;
    for (let n = from; n <= to; n++) {
      if (book.volumes.some((v) => v.number === n)) continue;
      // Los ya leídos "de antes" no cuentan en las estadísticas del mes (readAt = null)
      book.volumes.push({ number: n, isbn: '', cover: '', pages: null, owned: mode !== 'wish', read: alreadyRead, readAt: null });
      added++;
    }
    if (mode !== 'wish' && added && book.status === 'wish') book.status = 'pending';
    if (alreadyRead && added && book.status === 'pending') { book.status = 'reading'; book.startedAt = book.startedAt || Date.now(); }
    ui.volAddOpen = false;
    save(); renderSheet();
    toast(added ? `${added} tomo${added > 1 ? 's' : ''} añadido${added > 1 ? 's' : ''}` : 'Esos tomos ya estaban');
    return;
  }

  if (e.target.id === 'btn-timer') { toggleTimer(book); return; }

  // ---- Lista de deseos ----
  if (e.target.id === 'btn-got-it') {
    book.status = 'pending';
    book.addedAt = Date.now(); // aparece el primero en la estantería
    setFilter('all');
    save(); renderSheet();
    toast(`🎉 «${book.title}» ya está en tu estantería`);
    return;
  }

  // ---- Citas ----
  if (e.target.id === 'btn-quote-add') { ui.quoteOpen = true; ui.quoteDraft = ''; renderSheet(); $('#quote-text').focus(); return; }
  if (e.target.id === 'btn-quote-cancel') { ui.quoteOpen = false; ui.quoteDraft = ''; renderSheet(); return; }
  if (e.target.id === 'btn-quote-save') {
    const text = $('#quote-text').value.trim();
    if (!text) { toast('Escribe la cita'); return; }
    const volInput = $('#quote-volume');
    const volume = volInput ? parseInt(volInput.value, 10) || null : null;
    if (volInput && !volume) { toast('Indica de qué tomo es'); return; }
    book.quotes = book.quotes || [];
    book.quotes.push({ id: uid(), text, ...(volume ? { volume } : {}), page: parseInt($('#quote-page').value, 10) || null, at: Date.now() });
    ui.quoteOpen = false;
    ui.quoteDraft = '';
    save(); renderSheet();
    toast('Cita guardada 💬');
    return;
  }
  const delQ = e.target.closest('[data-del-quote]');
  if (delQ) {
    if (!(await askConfirm('¿Borrar esta cita?', 'Borrar', true))) return;
    book.quotes = (book.quotes || []).filter((q) => q.id !== delQ.dataset.delQuote);
    save(); renderSheet(); return;
  }

  const del = e.target.closest('[data-del-session]');
  if (del) {
    if (!(await askConfirm('¿Borrar esta sesión de lectura?', 'Borrar', true))) return;
    book.sessions = book.sessions.filter((s) => String(s.start) !== del.dataset.delSession);
    save(); renderSheet(); return;
  }

  if (e.target.id === 'btn-delete') {
    const what = book.section === 'manga'
      ? `¿Eliminar la serie «${book.title}» y sus ${(book.volumes || []).length} tomos?`
      : `¿Eliminar «${book.title}» de tu biblioteca?`;
    if (!(await askConfirm(`${what}\nSe borrarán también sus sesiones y su reseña.`, 'Eliminar', true))) return;
    if (state.activeTimer && state.activeTimer.bookId === book.id) state.activeTimer = null;
    state.books = state.books.filter((b) => b.id !== book.id);
    save(); closeSheet(); toast('Eliminado');
  }
});

$('#sheet-panel').addEventListener('change', (e) => {
  const book = findBook(ui.openBookId);
  if (!book) return;
  const v = e.target.value;
  switch (e.target.id) {
    case 'review': book.review = v; break;
    case 'finished-at': if (v) book.finishedAt = new Date(`${v}T12:00:00`).getTime(); break;
    case 'edit-title': if (v.trim()) book.title = v.trim(); break;
    case 'edit-authors': book.authors = v.trim(); break;
    case 'edit-pages': book.pages = Number(v) || null; break;
    case 'current-page': {
      const n = Math.max(0, parseInt(v, 10) || 0);
      book.currentPage = book.pages ? Math.min(n, book.pages) : n;
      break;
    }
    // ---- Manga ----
    case 'edit-total': book.totalVolumes = parseInt(v, 10) || null; book.infoSource = 'manual'; break;
    case 'edit-ongoing': book.ongoing = e.target.checked; book.infoSource = 'manual'; break;
    case 'cur-vol': book.currentVolume = Number(v); break;
    case 'vol-pages': {
      const cur = currentVolume(book);
      if (cur) cur.pages = parseInt(v, 10) || null;
      break;
    }
    case 'vol-page': {
      const cur = currentVolume(book);
      if (!cur) return;
      const n = Math.max(0, parseInt(v, 10) || 0);
      cur.page = cur.pages ? Math.min(n, cur.pages) : n;
      book.currentVolume = cur.number;
      save(); renderSheet();
      maybeFinishVolume(book, cur);
      return;
    }
    default: return;
  }
  save();
  if (e.target.id !== 'review') renderSheet();
});

// Al llegar a la última página de un tomo: ¿marcarlo como leído?
async function maybeFinishVolume(series, v) {
  if (!v.pages || (v.page || 0) < v.pages || v.read) return;
  if (!(await askConfirm(`¡Has terminado el tomo ${v.number}! 🎉\n¿Marcarlo como leído?`, 'Sí, leído'))) return;
  markVolumeRead(series, v);
  ui.popVol = v.number;
  save();
  if (ui.openBookId === series.id) renderSheet();
  await checkSeriesComplete(series);
}

// Guarda el borrador de la cita mientras escribes (por si se redibuja la ficha)
$('#sheet-panel').addEventListener('input', (e) => {
  if (e.target.id === 'quote-text') ui.quoteDraft = e.target.value;
});

function setStatus(book, status) {
  if (book.status === status) return;
  book.status = status;
  if (status === 'reading' && !book.startedAt) book.startedAt = Date.now();
  if (status === 'read') {
    book.finishedAt = book.finishedAt || Date.now();
    if (book.pages) book.currentPage = book.pages;
    if (state.activeTimer && state.activeTimer.bookId === book.id) stopTimer();
  } else {
    book.finishedAt = null;
  }
  save(); renderSheet();
}

/* ---------------- Cronómetro ---------------- */

async function toggleTimer(book) {
  if (state.activeTimer && state.activeTimer.bookId === book.id) {
    const session = stopTimer();
    renderSheet();
    if (session && book.section === 'books') await askPage(book, session);
    if (session && book.section === 'manga') await askVolumePage(book, session);
    return;
  } else {
    if (state.activeTimer) stopTimer(); // solo un cronómetro a la vez
    state.activeTimer = { bookId: book.id, start: Date.now() };
    if (book.status !== 'reading') {
      book.status = 'reading';
      book.startedAt = book.startedAt || Date.now();
      book.finishedAt = null;
    }
    save();
  }
  renderSheet();
}

function stopTimer() {
  const t = state.activeTimer;
  if (!t) return;
  const book = findBook(t.bookId);
  const end = Date.now();
  state.activeTimer = null;
  let session = null;
  if (book && end - t.start >= MIN_SESSION_MS) {
    book.sessions = book.sessions || [];
    session = { start: t.start, end };
    book.sessions.push(session);
    toast(`Sesión guardada: ${fmtDuration(end - t.start)}`);
  } else if (book) {
    toast('Sesión demasiado corta, no se ha guardado');
  }
  save();
  return session;
}

// Al acabar una sesión de un libro: ¿en qué página te has quedado?
async function askPage(book, session) {
  const value = await askInput(
    `¿En qué página te has quedado?${book.pages ? ` (de ${book.pages})` : ''}`,
    { value: book.currentPage || '', placeholder: 'Nº de página' },
  );
  const n = parseInt(value, 10);
  if (!n || n < 1) return;
  session.page = book.pages ? Math.min(n, book.pages) : n;
  book.currentPage = session.page;
  save();
  if (ui.openBookId === book.id) renderSheet();
  if (book.pages && session.page >= book.pages && book.status !== 'read') {
    if (await askConfirm(`¡Has llegado al final! 🎉\n¿Marcar «${book.title}» como leído?`, 'Sí, terminado')) setStatus(book, 'read');
  }
}

// Al acabar una sesión de manga: ¿en qué página del tomo te has quedado?
async function askVolumePage(series, session) {
  const cur = currentVolume(series);
  if (!cur) return;
  const value = await askInput(
    `¿En qué página del tomo ${cur.number} te has quedado?${cur.pages ? ` (de ${cur.pages})` : ''}`,
    { value: cur.page || '', placeholder: 'Nº de página' },
  );
  const n = parseInt(value, 10);
  if (!n || n < 1) return;
  session.volume = cur.number;
  session.page = cur.pages ? Math.min(n, cur.pages) : n;
  cur.page = session.page;
  series.currentVolume = cur.number;
  save();
  if (ui.openBookId === series.id) renderSheet();
  await maybeFinishVolume(series, cur);
}

// Actualiza los relojes en pantalla cada segundo
setInterval(() => {
  const t = state.activeTimer;
  if (!t) return;
  document.querySelectorAll('[data-timer]').forEach((el) => { el.textContent = fmtDuration(Date.now() - t.start, true); });
  const big = document.querySelector(`[data-timer-book="${t.bookId}"]`);
  const book = findBook(t.bookId);
  if (big && book) big.textContent = fmtDuration(bookTime(book), true);
}, 1000);

/* ---------------- Añadir: escáner e ISBN ---------------- */

let scanner = null;

$('#btn-scan').addEventListener('click', startScanner);
$('#btn-scan-stop').addEventListener('click', stopScanner);

const ISBN_RE = /^97[89]\d{10}$/; // solo códigos de libros (EAN-13 que empiezan por 978/979)

function barcodeReader(elementId) {
  return new Html5Qrcode(elementId, {
    formatsToSupport: [Html5QrcodeSupportedFormats.EAN_13],
    verbose: false,
    // Usa el lector nativo del sistema si existe (más rápido); si no, el de la librería
    experimentalFeatures: { useBarCodeDetectorIfSupported: true },
  });
}

async function startScanner() {
  if (typeof Html5Qrcode === 'undefined') {
    toast('No se pudo cargar el escáner. Comprueba tu conexión.');
    return;
  }
  $('#lookup-result').innerHTML = '';
  scanner = barcodeReader('scanner');
  $('#btn-scan').classList.add('hidden');
  $('#btn-photo').classList.add('hidden');
  $('#btn-scan-stop').classList.remove('hidden');
  $('#scan-tip').classList.remove('hidden');
  try {
    await scanner.start(
      { facingMode: 'environment' },
      {
        fps: 15,
        // Recuadro ancho y bajo, con la forma de un código de barras
        qrbox: (w, h) => ({ width: Math.floor(w * 0.9), height: Math.floor(Math.min(h * 0.45, w * 0.4)) }),
        // Más resolución para que las barras finas se distingan
        videoConstraints: {
          facingMode: 'environment',
          width: { ideal: 1920 },
          height: { ideal: 1080 },
          advanced: [{ focusMode: 'continuous' }],
        },
      },
      (text) => {
        if (!ISBN_RE.test(text)) return;
        if (navigator.vibrate) navigator.vibrate(80);
        stopScanner();
        $('#isbn-input').value = text;
        lookupAndShow(text);
      },
      () => {},
    );
    setupZoom();
  } catch (err) {
    console.error(err);
    stopScanner();
    toast('No se pudo abrir la cámara. Revisa los permisos o usa «Hacer foto».');
  }
}

// Zoom: permite alejar el móvil (para que enfoque) sin que el código se vea pequeño
function setupZoom() {
  const box = $('#zoom-controls');
  let caps = null;
  try { caps = scanner && scanner.getRunningTrackCapabilities(); } catch (e) { caps = null; }
  const z = caps && caps.zoom;
  if (!z || !z.max || z.max < 1.5) { box.classList.add('hidden'); return; }
  const levels = [1, 2, 3].filter((n) => n >= (z.min || 1) && n <= z.max);
  box.innerHTML = levels.map((n) => `<button data-zoom="${n}">${n}×</button>`).join('');
  box.classList.remove('hidden');
  setZoom(Math.min(2, z.max));
}

async function setZoom(level) {
  if (!scanner) return;
  try {
    await scanner.applyVideoConstraints({ advanced: [{ zoom: level }] });
    document.querySelectorAll('#zoom-controls button').forEach((b) =>
      b.classList.toggle('active', Number(b.dataset.zoom) === level));
  } catch (e) {
    console.warn('Zoom no disponible', e);
  }
}

$('#zoom-controls').addEventListener('click', (e) => {
  const b = e.target.closest('[data-zoom]');
  if (b) setZoom(Number(b.dataset.zoom));
});

async function stopScanner() {
  $('#btn-scan').classList.remove('hidden');
  $('#btn-photo').classList.remove('hidden');
  $('#btn-scan-stop').classList.add('hidden');
  $('#scan-tip').classList.add('hidden');
  $('#zoom-controls').classList.add('hidden');
  if (!scanner) return;
  const s = scanner;
  scanner = null;
  try { if (s.isScanning) await s.stop(); s.clear(); } catch (e) { /* ya estaba parado */ }
}

/* ---- Leer el código desde una foto (la cámara del iPhone enfoca mejor de cerca) ---- */

$('#photo-input').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  if (typeof Html5Qrcode === 'undefined') { toast('No se pudo cargar el lector. Comprueba tu conexión.'); return; }
  const box = $('#lookup-result');
  box.innerHTML = '<div class="card muted">Leyendo el código de la foto…</div>';
  const code = await decodeBarcodePhoto(file);
  if (!code) {
    box.innerHTML = `<div class="card"><p>😕 No he podido leer el código en la foto.</p>
      <p class="muted small" style="margin-bottom:0">Prueba otra vez con el código <b>recto</b>, que ocupe buena parte de la foto y sin reflejos. También puedes escribir el ISBN (los números bajo las barras).</p></div>`;
    return;
  }
  if (navigator.vibrate) navigator.vibrate(80);
  $('#isbn-input').value = code;
  lookupAndShow(code);
});

// Carga la foto (respetando su orientación) en un lienzo de tamaño manejable
async function loadImage(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file, { imageOrientation: 'from-image' }); } catch (e) { /* probar de otra forma */ }
  }
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(img.src); resolve(img); };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}

function imageToFile(img, maxSide, rotate) {
  const w = img.width;
  const h = img.height;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const sw = Math.round(w * scale);
  const sh = Math.round(h * scale);
  const canvas = document.createElement('canvas');
  const turned = rotate % 180 !== 0;
  canvas.width = turned ? sh : sw;
  canvas.height = turned ? sw : sh;
  const ctx = canvas.getContext('2d');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((rotate * Math.PI) / 180);
  ctx.drawImage(img, -sw / 2, -sh / 2, sw, sh);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(new File([b], 'codigo.jpg', { type: 'image/jpeg' })), 'image/jpeg', 0.92));
}

// Prueba varios tamaños y giros hasta encontrar un ISBN
async function decodeBarcodePhoto(file) {
  let img;
  try { img = await loadImage(file); } catch (e) { return null; }
  const reader = barcodeReader('file-scan');
  const attempts = [[1600, 0], [1600, 90], [1000, 0], [2400, 0], [1000, 90]];
  for (const [maxSide, rotate] of attempts) {
    try {
      const text = await reader.scanFile(await imageToFile(img, maxSide, rotate), false);
      if (ISBN_RE.test(text)) return text;
    } catch (e) { /* no encontrado con este intento */ }
  }
  try { reader.clear(); } catch (e) { /* nada que limpiar */ }
  return null;
}

$('#isbn-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const isbn = normalizeIsbn($('#isbn-input').value);
  if (!isbn) { toast('Ese ISBN no parece válido'); return; }
  lookupAndShow(isbn);
});

$('#btn-manual').addEventListener('click', () => {
  stopScanner();
  showCandidate({ isbn: '', title: '', authors: '', pages: null, publisher: '', year: '', cover: '' }, false);
});

function normalizeIsbn(value) {
  const clean = String(value).toUpperCase().replace(/[^0-9X]/g, '');
  return /^(\d{9}[\dX]|\d{13})$/.test(clean) ? clean : null;
}

async function lookupBook(isbn) {
  const [ol, gb] = await Promise.allSettled([
    fetch(`https://openlibrary.org/api/books?bibkeys=ISBN:${isbn}&format=json&jscmd=data`).then((r) => r.json()),
    fetch(`https://www.googleapis.com/books/v1/volumes?q=isbn:${isbn}`).then((r) => r.json()),
  ]);

  const o = ol.status === 'fulfilled' ? ol.value[`ISBN:${isbn}`] : null;
  const g = gb.status === 'fulfilled' && gb.value.items ? gb.value.items[0].volumeInfo : null;
  if (!o && !g) return null;

  const gCover = g && g.imageLinks && (g.imageLinks.thumbnail || g.imageLinks.smallThumbnail);
  const oCover = o && o.cover && (o.cover.large || o.cover.medium);
  return {
    isbn,
    title: (g && g.title) || (o && o.title) || 'Sin título',
    subtitle: (g && g.subtitle) || (o && o.subtitle) || '',
    authors: (g && g.authors && g.authors.join(', ')) || (o && o.authors && o.authors.map((a) => a.name).join(', ')) || '',
    pages: (g && g.pageCount) || (o && o.number_of_pages) || null,
    publisher: (g && g.publisher) || (o && o.publishers && o.publishers[0] && o.publishers[0].name) || '',
    year: ((g && g.publishedDate) || (o && o.publish_date) || '').match(/\d{4}/)?.[0] || '',
    cover: (oCover || gCover || '').replace('http://', 'https://'),
  };
}

// Intenta separar "One Piece, Vol. 3" → { series: "One Piece", number: 3 }
function parseVolumeTitle(title, subtitle = '') {
  const text = `${title} ${subtitle}`.trim();
  const re = /^(.*?)[\s,.:\-–#(]*(?:vol(?:ume|umen)?\.?|tomo|n[º°o]\.?|#|\()?\s*(\d{1,3})(?:\s*(?:\/|de)\s*\d+)?\)?\s*$/i;
  const m = title.match(re) || text.match(re);
  if (m && m[1].trim()) return { series: m[1].trim().replace(/[,.:\-–]+$/, ''), number: Number(m[2]) };
  return { series: title.trim(), number: null };
}

function findSeries(name) {
  const n = norm(name);
  if (!n) return null;
  return sectionItems('manga').find((s) => norm(s.title) === n)
    || sectionItems('manga').find((s) => n.startsWith(norm(s.title)) || norm(s.title).startsWith(n));
}

let pendingData = null;

async function lookupAndShow(isbn) {
  const box = $('#lookup-result');

  // ¿Ya lo tienes?
  if (ui.section === 'books') {
    const existing = sectionItems('books').find((b) => b.isbn === isbn);
    if (existing && existing.status === 'wish') {
      box.innerHTML = `<div class="card"><p>🎁 «${esc(existing.title)}» está en tu lista de deseos.</p>
        <button class="btn primary block" data-got-book="${existing.id}">¡Ya lo tengo!</button>
        <button class="btn block" data-open="${existing.id}">Ver ficha</button></div>`;
      return;
    }
    if (existing) {
      box.innerHTML = `<div class="card"><p>✅ Este libro ya está en tu biblioteca.</p>
        <button class="btn primary block" data-open="${existing.id}">Ver «${esc(existing.title)}»</button></div>`;
      return;
    }
  } else {
    for (const s of sectionItems('manga')) {
      const v = (s.volumes || []).find((x) => x.isbn === isbn);
      if (v && v.owned === false) {
        box.innerHTML = `<div class="card"><p>🎁 El tomo ${v.number} de «${esc(s.title)}» está en tu lista de deseos.</p>
          <button class="btn primary block" data-got-vol="${s.id}:${v.number}">¡Ya lo tengo!</button>
          <button class="btn block" data-open="${s.id}">Ver la serie</button></div>`;
        return;
      }
      if (v) {
        box.innerHTML = `<div class="card"><p>✅ Ya tienes el tomo ${v.number} de «${esc(s.title)}».</p>
          <button class="btn primary block" data-open="${s.id}">Ver la serie</button></div>`;
        return;
      }
    }
  }

  box.innerHTML = '<div class="card muted">Buscando…</div>';
  let data = null;
  try { data = await lookupBook(isbn); } catch (e) { console.error(e); }
  showCandidate(data || { isbn, title: '', authors: '', pages: null, publisher: '', year: '', cover: '' }, !!data);
}

function showCandidate(data, found) {
  pendingData = data;
  const box = $('#lookup-result');
  const notFound = found ? '' : `<p class="muted small" style="margin-top:0">${data.isbn
    ? 'No he encontrado este ISBN en internet. Rellena los datos a mano:' : 'Rellena los datos:'}</p>`;

  if (ui.section === 'books') {
    box.innerHTML = `
      <div class="card">
        ${notFound}
        ${found ? `
          <div class="result">
            ${coverHTML(data)}
            <div>
              <h3>${esc(data.title)}</h3>
              <div class="muted">${esc(data.authors)}</div>
              <div class="muted small">${data.pages ? data.pages + ' págs.' : ''} ${esc(data.year)}</div>
            </div>
          </div>` : `
          <label class="field" for="manual-title">Título</label>
          <input id="manual-title">
          <label class="field" for="manual-authors">Autor</label>
          <input id="manual-authors">`}
        <label class="field">¿Cómo lo añado?</label>
        <div class="seg" style="grid-template-columns:repeat(2,1fr)">
          <button data-add="pending">Pendiente</button>
          <button data-add="reading">Leyendo</button>
          <button data-add="read">Ya leído</button>
          <button data-add="wish">🎁 Lo quiero</button>
        </div>
      </div>`;
    return;
  }

  // Manga: elegir serie y número de tomo
  const parsed = found ? parseVolumeTitle(data.title, data.subtitle) : { series: '', number: null };
  const match = found ? findSeries(parsed.series) : null;
  const series = sectionItems('manga').slice().sort((a, b) => a.title.localeCompare(b.title));
  let suggested = parsed.number;
  if (!suggested && match) {
    const nums = (match.volumes || []).map((v) => v.number);
    suggested = nums.length ? Math.max(...nums) + 1 : 1;
  }

  box.innerHTML = `
    <div class="card">
      ${notFound}
      ${found ? `
        <div class="result">
          ${coverHTML(data)}
          <div>
            <h3>${esc(data.title)}</h3>
            <div class="muted">${esc(data.authors)}</div>
            <div class="muted small">${data.pages ? data.pages + ' págs. · ' : ''}${esc(data.publisher)} ${esc(data.year)}</div>
          </div>
        </div>` : ''}
      ${series.length ? `
        <label class="field" for="m-series">Serie</label>
        <select id="m-series">
          ${series.map((s) => `<option value="${s.id}" ${match && match.id === s.id ? 'selected' : ''}>${esc(s.title)}</option>`).join('')}
          <option value="__new" ${match ? '' : 'selected'}>➕ Nueva serie…</option>
        </select>` : ''}
      <div id="m-new-wrap" class="${match ? 'hidden' : ''}">
        <label class="field" for="m-new-series">${series.length ? 'Nombre de la nueva serie' : 'Serie'}</label>
        <input id="m-new-series" value="${esc(parsed.series)}" placeholder="p. ej. One Piece">
      </div>
      <label class="field" for="m-number">Tomo nº</label>
      <input id="m-number" type="number" min="1" inputmode="numeric" value="${suggested || ''}">
      <label class="field">¿Cómo lo añado?</label>
      <div class="seg" style="grid-template-columns:repeat(3,1fr)">
        <button data-add-manga="unread">Sin leer</button>
        <button data-add-manga="read">Ya leído</button>
        <button data-add-manga="wish">🎁 Lo quiero</button>
      </div>
    </div>`;
}

$('#lookup-result').addEventListener('change', (e) => {
  if (e.target.id === 'm-series') $('#m-new-wrap').classList.toggle('hidden', e.target.value !== '__new');
});

$('#lookup-result').addEventListener('click', (e) => {
  const open = e.target.closest('[data-open]');
  if (open) { openBook(open.dataset.open); return; }

  // Escaneado en la tienda algo de la lista de deseos → ¡conseguido!
  const gotBook = e.target.closest('[data-got-book]');
  if (gotBook) {
    const b = findBook(gotBook.dataset.gotBook);
    b.status = 'pending'; b.addedAt = Date.now();
    save(); resetAddView(); toast(`🎉 «${b.title}» ya está en tu estantería`);
    setFilter('all'); showView('library'); openBook(b.id);
    return;
  }
  const gotVol = e.target.closest('[data-got-vol]');
  if (gotVol) {
    const [id, num] = gotVol.dataset.gotVol.split(':');
    const s = findBook(id);
    const v = s.volumes.find((x) => x.number === Number(num));
    v.owned = true;
    if (s.status === 'wish') s.status = 'pending';
    ui.popVol = v.number;
    save(); resetAddView(); toast(`🎉 Tomo ${v.number} conseguido`);
    setFilter('all'); showView('library'); openBook(s.id);
    return;
  }
  if (!pendingData) return;

  const add = e.target.closest('[data-add]');
  if (add) {
    const data = { ...pendingData };
    const t = $('#manual-title');
    if (t) {
      data.title = t.value.trim();
      data.authors = $('#manual-authors').value.trim();
      if (!data.title) { toast('Escribe al menos el título'); return; }
    }
    addBook(data, add.dataset.add);
    return;
  }

  const addM = e.target.closest('[data-add-manga]');
  if (addM) {
    const sel = $('#m-series');
    const seriesId = sel && sel.value !== '__new' ? sel.value : null;
    const name = $('#m-new-series').value.trim();
    const number = parseInt($('#m-number').value, 10);
    if (!seriesId && !name) { toast('Escribe el nombre de la serie'); return; }
    if (!number || number < 1) { toast('Indica el número de tomo'); return; }
    addMangaVolume(pendingData, seriesId, name, number, addM.dataset.addManga);
  }
});

// Cambia el filtro de la estantería (p. ej., para ver lo que acabas de añadir)
function setFilter(filter) {
  ui.filter = filter;
  document.querySelectorAll('#status-filter .chip').forEach((c) => c.classList.toggle('active', c.dataset.status === filter));
}

function resetAddView() {
  pendingData = null;
  $('#lookup-result').innerHTML = '';
  $('#isbn-input').value = '';
}

function addBook(data, status) {
  const now = Date.now();
  const book = {
    id: uid(),
    section: 'books',
    isbn: data.isbn, title: data.title, authors: data.authors, pages: data.pages,
    publisher: data.publisher, year: data.year, cover: data.cover,
    status,
    rating: 0,
    review: '',
    sessions: [],
    quotes: [],
    currentPage: status === 'read' && data.pages ? data.pages : 0,
    addedAt: now,
    startedAt: status === 'pending' || status === 'wish' ? null : now,
    finishedAt: status === 'read' ? now : null,
  };
  state.books.push(book);
  save();
  resetAddView();
  toast(status === 'wish' ? `«${book.title}» añadido a tu lista de deseos 🎁` : `«${book.title}» añadido 📚`);
  setFilter(status === 'wish' ? 'wish' : 'all');
  showView('library');
  openBook(book.id);
}

// mode: 'unread' | 'read' | 'wish'
function addMangaVolume(data, seriesId, name, number, mode) {
  const now = Date.now();
  const read = mode === 'read';
  const wish = mode === 'wish';
  let series = seriesId ? findBook(seriesId) : findSeries(name);
  if (series && norm(series.title) !== norm(name) && !seriesId) series = null; // solo coincidencia exacta al crear
  if (!series) {
    series = {
      id: uid(),
      section: 'manga',
      title: name,
      authors: data.authors || '',
      publisher: data.publisher || '',
      cover: '',
      status: wish ? 'wish' : 'pending',
      rating: 0,
      review: '',
      sessions: [],
      quotes: [],
      volumes: [],
      addedAt: now,
      startedAt: null,
      finishedAt: null,
    };
    state.books.push(series);
  }
  if (series.volumes.some((v) => v.number === number)) {
    toast(`El tomo ${number} ya está en «${series.title}»`);
    return;
  }
  series.volumes.push({
    number, isbn: data.isbn || '', cover: data.cover || '', pages: data.pages || null,
    owned: !wish, read, readAt: read ? now : null,
  });
  if (!series.authors && data.authors) series.authors = data.authors;
  if (!wish && series.status === 'wish') series.status = 'pending';
  if (read && series.status === 'pending') { series.status = 'reading'; series.startedAt = series.startedAt || now; }
  refreshSeriesCover(series);
  save();
  resetAddView();
  toast(wish ? `Tomo ${number} de «${series.title}» en tu lista de deseos 🎁` : `Tomo ${number} añadido a «${series.title}» ⛩️`);
  setFilter(series.status === 'wish' ? 'wish' : 'all');
  showView('library');
  openBook(series.id); // si la serie es nueva, openBook busca cuántos tomos tiene
}

/* ---------------- Estadísticas ---------------- */

$('#year-prev').addEventListener('click', () => { ui.statsYear--; renderStats(); });
$('#year-next').addEventListener('click', () => { ui.statsYear++; renderStats(); });

const inYear = (ts, year) => ts && new Date(ts).getFullYear() === year;

// Calcula las cifras de una sección para un año
function sectionStats(section, year) {
  const items = sectionItems(section);
  let readingMs = 0;
  items.forEach((b) => (b.sessions || []).forEach((s) => { if (inYear(s.start, year)) readingMs += s.end - s.start; }));

  if (section === 'books') {
    const finished = items.filter((b) => b.status === 'read' && inYear(b.finishedAt, year));
    const timed = finished.filter((b) => (b.sessions || []).length);
    return {
      count: finished.length,
      dates: finished.map((b) => b.finishedAt),
      readingMs,
      pages: finished.reduce((sum, b) => sum + (b.pages || 0), 0),
      avg: timed.length ? timed.reduce((sum, b) => sum + bookTime(b), 0) / timed.length : 0,
    };
  }

  const volsRead = [];
  items.forEach((s) => (s.volumes || []).forEach((v) => { if (v.read && inYear(v.readAt, year)) volsRead.push(v); }));
  return {
    count: volsRead.length,
    dates: volsRead.map((v) => v.readAt),
    readingMs,
    pages: volsRead.reduce((sum, v) => sum + (v.pages || 0), 0),
    completed: items.filter((s) => s.status === 'read' && inYear(s.finishedAt, year)).length,
    ongoing: items.filter((s) => s.status === 'reading').length,
  };
}

function renderStats() {
  const year = ui.statsYear;
  const section = ui.section;
  const unit = SECTIONS[section].unit;
  const st = sectionStats(section, year);
  $('#stats-year').textContent = year;

  // Reto anual de la sección
  const goal = state.goals[section][year] || 0;
  const pct = goal ? Math.min(100, Math.round((st.count / goal) * 100)) : 0;
  $('#goal-box').innerHTML = `
    <label class="field" for="goal-input">Reto ${year} · ${unit}</label>
    <input id="goal-input" type="number" min="0" inputmode="numeric" placeholder="Nº de ${unit}" value="${goal || ''}">
    ${goal ? `
        <div class="progress"><div style="width:0%" data-width="${pct}"></div></div>
      <div class="row space small"><span><b>${st.count}</b> de ${goal} ${unit}</span><span>${pct}%</span></div>
      ${st.count >= goal ? '<p>🎉 ¡Reto conseguido!</p>' : ''}` :
      `<p class="muted small">Ponte una meta de ${unit} para este año.</p>`}`;

  // Gráfico por meses
  $('#chart-title').textContent = section === 'books' ? 'Libros terminados por mes' : 'Tomos leídos por mes';
  const perMonth = Array(12).fill(0);
  st.dates.forEach((ts) => { perMonth[new Date(ts).getMonth()]++; });
  const max = Math.max(1, ...perMonth);
  $('#month-chart').innerHTML = perMonth.map((n, i) => `
    <div class="col" style="--i:${i}">
      <span class="val">${n || ''}</span>
      <div class="bar" style="height:${(n / max) * 100}%"></div>
      <span class="lbl">${MONTHS[i]}</span>
    </div>`).join('');

  // Resumen de la sección
  $('#summary-title').textContent = section === 'books' ? 'Resumen de libros' : 'Resumen de manga';
  $('#stats-summary').innerHTML = section === 'books' ? `
    <div><b>${st.count}</b><span>libros leídos</span></div>
    <div><b>${fmtDuration(st.readingMs)}</b><span>tiempo leyendo</span></div>
    <div><b>${st.pages.toLocaleString('es-ES')}</b><span>páginas</span></div>
    <div><b>${st.avg ? fmtDuration(st.avg) : '—'}</b><span>media por libro</span></div>` : `
    <div><b>${st.count}</b><span>tomos leídos</span></div>
    <div><b>${fmtDuration(st.readingMs)}</b><span>tiempo leyendo</span></div>
    <div><b>${st.completed}</b><span>series completadas</span></div>
    <div><b>${st.ongoing}</b><span>series en curso</span></div>`;

  // Total (las dos secciones)
  const b = section === 'books' ? st : sectionStats('books', year);
  const m = section === 'manga' ? st : sectionStats('manga', year);
  $('#total-title').textContent = `Total ${year}`;
  $('#stats-total').innerHTML = `
    <div><b>${b.count}</b><span>libros leídos</span></div>
    <div><b>${m.count}</b><span>tomos de manga</span></div>
    <div><b>${fmtDuration(b.readingMs + m.readingMs)}</b><span>tiempo total</span></div>
    <div><b>${(b.pages + m.pages).toLocaleString('es-ES')}</b><span>páginas</span></div>`;

  // Entrada escalonada de las cifras y llenado de la barra del reto
  document.querySelectorAll('#stats-summary > div, #stats-total > div').forEach((el, i) => el.style.setProperty('--i', i % 4));
  setTimeout(() => document.querySelectorAll('.progress > div[data-width]').forEach((el) => {
    el.style.width = `${el.dataset.width}%`;
  }), 60);
}

$('#goal-box').addEventListener('change', (e) => {
  if (e.target.id !== 'goal-input') return;
  const n = Math.max(0, parseInt(e.target.value, 10) || 0);
  const goals = state.goals[ui.section];
  if (n) goals[ui.statsYear] = n; else delete goals[ui.statsYear];
  save(); renderStats();
});

/* ---------------- Racha y recordatorio diario ---------------- */

function dayKey(date) {
  const d = new Date(date);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

// Días en los que hubo lectura: sesiones de cronómetro, tomos marcados o libros terminados
function readingDays() {
  const days = new Set();
  state.books.forEach((b) => {
    (b.sessions || []).forEach((s) => days.add(dayKey(s.start)));
    (b.volumes || []).forEach((v) => { if (v.readAt) days.add(dayKey(v.readAt)); });
    if (b.finishedAt) days.add(dayKey(b.finishedAt));
  });
  if (state.activeTimer) days.add(dayKey(Date.now()));
  return days;
}

function streakInfo() {
  const days = readingDays();
  const readToday = days.has(dayKey(new Date()));
  const d = new Date();
  if (!readToday) d.setDate(d.getDate() - 1); // la racha sigue viva hasta que acabe el día
  let streak = 0;
  while (days.has(dayKey(d))) { streak++; d.setDate(d.getDate() - 1); }
  return { readToday, streak };
}

function reminderDue() {
  const r = state.reminder;
  if (!r || !r.enabled) return false;
  const [h, m] = (r.time || '21:00').split(':').map(Number);
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes() >= h * 60 + m;
}

// El libro o serie "en curso" con actividad más reciente
function currentReading() {
  const last = (b) => Math.max(b.startedAt || 0, ...(b.sessions || []).map((s) => s.end),
    ...(b.volumes || []).map((v) => v.readAt || 0));
  return state.books.filter((b) => b.status === 'reading').sort((a, b) => last(b) - last(a))[0] || null;
}

function renderDaily() {
  const { readToday, streak } = streakInfo();
  const showReminder = !readToday && reminderDue();
  ui.lastDue = showReminder;
  const current = currentReading();

  const streakText = streak
    ? `<span><span class="flame">🔥</span> <b>${streak}</b> ${streak === 1 ? 'día' : 'días'} seguidos leyendo</span>`
    : '<span class="muted">Lee hoy para empezar una racha 🔥</span>';

  $('#daily').innerHTML = `
    ${showReminder ? `
      <div class="reminder">
        <p>⏰ Aún no has leído hoy${streak ? ` — ¡no pierdas tu racha de ${streak} ${streak === 1 ? 'día' : 'días'}!` : ''}</p>
        ${current
          ? `<button class="btn" data-start-reading="${current.id}">▶️ Leer «${esc(current.title)}»</button>`
          : '<span class="small">Abre un libro y pulsa <b>Empezar a leer</b>.</span>'}
      </div>` : ''}
    <div class="streak ${streak ? 'on' : ''}">
      ${streakText}
      ${readToday ? '<span class="done">✓ Hoy ya has leído</span>' : ''}
    </div>`;
}

$('#daily').addEventListener('click', (e) => {
  const btn = e.target.closest('[data-start-reading]');
  if (!btn) return;
  const book = findBook(btn.dataset.startReading);
  if (!book) return;
  openBook(book.id);
  if (!(state.activeTimer && state.activeTimer.bookId === book.id)) toggleTimer(book);
});

// Si la app está abierta cuando llega la hora, el aviso aparece solo
setInterval(() => {
  if (ui.view !== 'library') return;
  const due = !streakInfo().readToday && reminderDue();
  if (due !== ui.lastDue) {
    renderDaily();
    if (due && navigator.vibrate) navigator.vibrate([60, 60, 60]);
  }
}, 30 * 1000);

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && ui.view === 'library') renderDaily();
});

$('#reminder-on').addEventListener('change', (e) => {
  state.reminder.enabled = e.target.checked;
  save();
  toast(e.target.checked ? `Recordatorio activado a las ${state.reminder.time}` : 'Recordatorio desactivado');
});

$('#reminder-time').addEventListener('change', (e) => {
  if (!e.target.value) return;
  state.reminder.time = e.target.value;
  save();
  toast(`Te avisaré a partir de las ${e.target.value}`);
});

/* ---------------- Copia de seguridad ---------------- */

function renderSettings() {
  $('#reminder-on').checked = !!state.reminder.enabled;
  $('#reminder-time').value = state.reminder.time;
  const last = localStorage.getItem('biblioteca.lastExport');
  const nb = sectionItems('books').length;
  const nm = sectionItems('manga').length;
  $('#backup-info').textContent = `${nb} libros y ${nm} series de manga. ` +
    (last ? `Última copia: ${fmtDate(Number(last))}.` : 'Aún no has hecho ninguna copia.');

  const backups = getAutoBackups();
  $('#auto-backups').innerHTML = backups.length ? backups.map((b, i) => {
    let count = '?';
    try { count = JSON.parse(b.data).books.length; } catch (e) { /* copia dañada */ }
    const when = new Date(b.at).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    return `<li><span><b>${when}</b> · ${count} elementos<br><span class="muted">${esc(b.reason)}</span></span>
      <button class="btn small" data-restore="${i}">Restaurar</button></li>`;
  }).join('') : '<li class="muted">Todavía no hay copias automáticas.</li>';

  $('#app-version').textContent = `Mi Biblioteca ${APP_VERSION}`;
}

$('#auto-backups').addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-restore]');
  if (!btn) return;
  const backup = getAutoBackups()[Number(btn.dataset.restore)];
  if (!backup) return;
  let data;
  try { data = JSON.parse(backup.data); } catch (err) { toast('Esa copia está dañada'); return; }
  const ok = await askConfirm(`¿Volver a la copia del ${fmtDate(backup.at)} (${data.books.length} elementos)?\n` +
    'Antes guardaré tus datos actuales como otra copia, por si quieres deshacerlo.', 'Restaurar', true);
  if (!ok) return;
  if (state.activeTimer) stopTimer();
  addAutoBackup(localStorage.getItem(STORAGE_KEY), 'Antes de restaurar una copia');
  state = migrate({ ...data, activeTimer: null });
  save();
  toast('Copia restaurada ✅');
  renderSettings();
});

$('#btn-export').addEventListener('click', async () => {
  if (state.activeTimer) stopTimer();
  const json = JSON.stringify({ ...state, exportedAt: Date.now() }, null, 2);
  const name = `biblioteca-${toDateInput(Date.now())}.json`;
  const file = new File([json], name, { type: 'application/json' });

  try {
    // En iPhone abre el menú Compartir para guardarlo en Archivos, iCloud, Drive…
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Copia de Mi Biblioteca' });
    } else {
      const url = URL.createObjectURL(file);
      const a = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    localStorage.setItem('biblioteca.lastExport', String(Date.now()));
    renderSettings();
  } catch (e) {
    if (e.name !== 'AbortError') toast('No se pudo exportar');
  }
});

$('#import-file').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data.books)) throw new Error('formato');
    const ok = await askConfirm(`La copia tiene ${data.books.length} libros y series.\n` +
      `Esto REEMPLAZARÁ todo lo que tienes ahora (${state.books.length}). ¿Continuar?`, 'Importar', true);
    if (!ok) return;
    addAutoBackup(localStorage.getItem(STORAGE_KEY), 'Antes de importar un archivo');
    state = migrate({ ...data, activeTimer: null });
    save();
    toast('Biblioteca importada ✅');
    renderSettings();
  } catch (err) {
    toast('Ese archivo no es una copia válida');
  }
});

/* ---------------- Arranque ---------------- */

setSection(ui.section);

/* ---------------- Actualizaciones ---------------- */

// Las versiones nuevas se descargan solas, pero solo se aplican cuando pulsas "Actualizar".
// Tus datos no se tocan: solo cambian los archivos de la app.
if ('serviceWorker' in navigator) {
  let reloading = false;

  const showUpdate = (worker) => {
    $('#update-banner').classList.remove('hidden');
    $('#btn-update').onclick = () => {
      $('#btn-update').disabled = true;
      $('#btn-update').textContent = 'Actualizando…';
      if (state.activeTimer) save(); // el cronómetro sigue contando tras recargar
      worker.postMessage('SKIP_WAITING');
    };
  };

  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading) return;
    reloading = true;
    location.reload();
  });

  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('sw.js');
      if (reg.waiting && navigator.serviceWorker.controller) showUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        worker.addEventListener('statechange', () => {
          // "installed" con una versión ya activa = hay actualización esperando
          if (worker.state === 'installed' && navigator.serviceWorker.controller) showUpdate(worker);
        });
      });
      // Busca versiones nuevas al volver a la app
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch (e) {
      console.warn('Sin service worker', e);
    }
  });
}
