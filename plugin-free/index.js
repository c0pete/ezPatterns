// ezPatterns para Photoshop — panel nativo.
// El panel se arma con controles de Photoshop (Spectrum). La web de ezPatterns corre escondida como motor: este panel
// le manda los ajustes, ella genera el tile y lo devuelve (RGBA en base64), y acá se escribe en una capa o en una máscara.
const uxp = require('uxp');
const { app, core, imaging, action, constants } = require('photoshop');

const LAYER_NAME = 'ezPatterns';
// ---------- Edición: 'pro' (paga, completa) o 'free' (gratis, limitada). El armado de los .ccx cambia esta línea. ----------
const EDITION = 'free';
const FREE = EDITION === 'free';
const PRO_URL = 'https://exchange.adobe.com/';   // se reemplaza por el link de la publicación Pro cuando exista
const FREE_STYLES = new Set(['dots', 'hatch', 'checker', 'polygons', 'arrows', 'gradient', 'waves', 'tiles', 'herringbone', 'houndstooth', 'spiral', 'maze', 'missoni', 'scales', 'paper', 'grain', 'stipple', 'noise', 'scratch']);
const FREE_MAX = 1024;
const styleOK = id => !FREE || FREE_STYLES.has(id);
let lockNote = null;
function proOnly(what) {
  status((LANG === 'es' ? `${what}: disponible en ezPatterns Pro.` : `${what}: available in ezPatterns Pro.`), true);
  const st = $('status'); if (st) { st.style.display = ''; clearTimeout(lockNote); lockNote = setTimeout(() => { if (typeof devMode !== 'undefined' && !devMode) st.style.display = 'none'; fitBody(); }, 4000); fitBody(); }
  const b = $('getpro'); if (b) { b.classList.add('flash'); setTimeout(() => b.classList.remove('flash'), 1200); }
}
// Mensaje visible unos segundos aunque la línea de estado esté oculta (modo desarrollador apagado).
function flash(msg, err = false) {
  status(msg, err);
  const st = $('status'); if (st) { st.style.display = ''; clearTimeout(lockNote); lockNote = setTimeout(() => { if (typeof devMode !== 'undefined' && !devMode) st.style.display = 'none'; fitBody(); }, 4500); fitBody(); }
}
function openPro() { try { require('uxp').shell.openExternal(PRO_URL); } catch (e) { status(PRO_URL); } }
const $ = id => document.getElementById(id);
const engine = $('engine');

// ---------- Idioma: el de Photoshop ----------
// Si Photoshop no informa el idioma, el panel queda en inglés (no en español).
const LOCALE = String((uxp.host && uxp.host.uiLocale) || 'en_US');
try { localStorage.removeItem('ezps.lang'); } catch (e) {}   // quedó de una versión de prueba con selector de idioma
const LANG = /^es/i.test(LOCALE) ? 'es' : 'en';
const UI_EN = {
  'Vista preliminar de motivo': 'Pattern Preview', 'Previsualizar': 'Preview', 'Modo desarrollador': 'Developer mode', 'Capa «ezPatterns»': 'Layer “ezPatterns”', 'Máscara de la capa actual': 'Mask of the current layer',
  'En vivo': 'Live', 'Actualizar': 'Update', 'Fijar capa': 'Keep layer', 'Nueva capa': 'New layer', 'Máscara': 'Mask', 'Nuevo documento': 'New document', 'Nuevo motivo': 'New pattern', 'Guardar motivo': 'Save pattern', 'Restaurar': 'Reset', 'Restaurar filtros': 'Reset filters', 'Aplicar colores': 'Apply colors', 'Como objeto inteligente': 'As smart object', 'Cancelar': 'Cancel', 'Complementarios': 'Complementary', 'Análogos': 'Analogous', 'Monocromáticos': 'Monochromatic', 'Sepias': 'Sepia', 'Escala de grises': 'Grayscale', 'Blanco y negro': 'Black & white', 'Cálidos': 'Warm', 'Fríos': 'Cool', 'Alto contraste': 'High contrast', 'Bajo contraste': 'Low contrast', 'Color': 'Color', 'Limpiar': 'Clear', 'Miniaturas': 'Thumbnails', 'Filtros restaurados': 'Filters reset', 'Mapas': 'Maps', 'Al azar ×1': 'Random ×1', 'Al azar ×3': 'Random ×3', 'Nueva capa restaurada': 'New layer with defaults', 'Desactivar filtros': 'Turn filters off', 'Activar filtros': 'Turn filters on', 'Todo volvió a los valores iniciales': 'Everything back to defaults', 'Exportar .pat': 'Export .pat', 'Color base': 'Base color', 'Altura': 'Height', 'Normal': 'Normal', 'Rugosidad': 'Roughness', 'Metálico': 'Metallic', 'Oclusión ambiental': 'Ambient occlusion', 'Exportar': 'Export', 'Exportar seleccionados': 'Export selected', 'Elegir carpeta…': 'Choose folder…', 'Carpeta': 'Folder', 'Nombre': 'Name', 'Contraste': 'Contrast', 'Invertir': 'Invert', 'Mínimo': 'Min', 'Máximo': 'Max', 'Valor': 'Value', 'Ninguno': 'None', 'En la tinta': 'On the ink', 'Todo': 'All', 'Radio': 'Radius', 'Escala': 'Scale', 'Ajustar a la resolución': 'Match resolution', 'Ajustar a resolución': 'Match resolution', 'Motivo': 'Pattern', 'Filtros': 'Filters',
  'Con tu contenido': 'Your own content', 'Personalizado': 'Custom', 'Configuración': 'Settings', 'Ajustes': 'Settings', 'Restablecer': 'Reset', 'Al azar': 'Random',
  'Deformar': 'Distort', 'Fuerza': 'Strength', 'Onda': 'Wave', 'Borde': 'Edge', 'Semilla': 'Seed', 'Otra variación': 'Another variation',
  'Miniaturas con tus colores': 'Thumbnails in your colors', 'Tinta': 'Ink', 'Fondo': 'Background', 'Tinta visible': 'Ink visible', 'Fondo transparente': 'Transparent background', 'Desenfoque': 'Blur',
  'Invertir máscara': 'Invert mask', 'Colores frontal y de fondo de Photoshop': 'Photoshop foreground and background colors',
  'Fuentes': 'Fonts', 'Origen': 'Source', 'Photoshop (incluye Adobe Fonts)': 'Photoshop (includes Adobe Fonts)', 'Google Fonts': 'Google Fonts',
  'Buscar fuente…': 'Search font…', 'Categoría': 'Category', 'Cargar imagen…': 'Load image…', 'Cambiar imagen…': 'Change image…',
  'Pintado': 'Painted', 'Distorsión': 'Distortion', 'Pincel': 'Brush', 'Lienzo': 'Canvas', 'Redimensionar lienzo actual': 'Resize current canvas', 'Aberración cromática': 'Chromatic aberration',
  'Desplazamiento': 'Offset', 'Ángulo': 'Angle', 'Grano de película': 'Film grain', 'Cantidad': 'Amount', 'Tamaño': 'Size',
  'Fino': 'Fine', 'Medio': 'Medium', 'Grueso': 'Coarse', 'Ruido': 'Noise', 'Ruido de color': 'Color noise', 'Pixelado': 'Pixelate',
  'Semitono': 'Halftone', 'Modo': 'Mode', 'Una tinta': 'One ink', '3 colores (CMY)': '3 colors (CMY)', '4 colores (CMYK)': '4 colors (CMYK)',
  'Forma': 'Shape', 'Puntos': 'Dots', 'Líneas': 'Lines', 'Mapa normal': 'Normal map', 'Intensidad': 'Intensity', 'Suavizado': 'Smoothing',
  'Formato': 'Format', 'Invertir relieve': 'Invert relief', 'Posterizar': 'Posterize', 'Niveles': 'Levels', 'apagado': 'off',
};
let EN = {};
const t = s => (LANG === 'en' ? (UI_EN[s] ?? EN[s] ?? s) : s);

// ---------- Estado ----------
let schema = null, thumbs = {}, thumbsHi = {}, thumbsDim = {}, S = null, fontSource = 'system', target = 'layer', maskLayerId = null, maskInvert = false, scalePct = 100, autoRes = true, thumbColors = true;
const COLOR_TAGS = [['comp', 'Complementarios'], ['analog', 'Análogos'], ['mono', 'Monocromáticos'], ['sepia', 'Sepias'], ['gray', 'Escala de grises'], ['bw', 'Blanco y negro'], ['warm', 'Cálidos'], ['cold', 'Fríos'], ['hi', 'Alto contraste'], ['lo', 'Bajo contraste']];
const WARP_TAGS = [['warp', 'Fuerza'], ['warpScale', 'Onda'], ['rough', 'Borde']];
const FX_TAGS = [['blur', 'Desenfoque'], ['paint', 'Pintado'], ['bleed', 'Aberración cromática'], ['grain', 'Grano de película'], ['noise', 'Ruido'], ['pixel', 'Pixelado'], ['ht', 'Semitono'], ['posterize', 'Posterizar']];
let GOPEN = {}, thumbSize = 2;
const RND = { color: true, warp: true, fx: false, colorTags: COLOR_TAGS.map(x => x[0]), warpTags: WARP_TAGS.map(x => x[0]), fxTags: ['grain', 'bleed', 'noise', 'ht'], smart: true };
let fg = '#000000', bg = '#ffffff', fontFamilies = null, imageName = '';
let DEF_S = null;
const RND_DEF = JSON.stringify(RND);
const save = () => { try { localStorage.setItem('ezps.state', JSON.stringify(S)); localStorage.setItem('ezps.prefs', JSON.stringify({ fontSource, maskInvert, scalePct, autoRes, thumbColors, rnd: RND, gopen: GOPEN, thumbSize, thumbCol2: thumbColors })); } catch (e) {} };
try { const p = JSON.parse(localStorage.getItem('ezps.prefs') || 'null'); if (p) { fontSource = p.fontSource || 'system'; maskInvert = !!p.maskInvert; scalePct = Math.min(500, Math.max(100, Math.round((+p.scalePct || 100) / 50) * 50)); autoRes = p.autoRes !== false; thumbColors = p.thumbCol2 !== undefined ? p.thumbCol2 !== false : true; if (p.gopen && typeof p.gopen === 'object') GOPEN = p.gopen; if (p.thumbSize >= 1 && p.thumbSize <= 4) thumbSize = Math.round(p.thumbSize); if (p.rnd) for (const k in RND) if (p.rnd[k] !== undefined && Array.isArray(RND[k]) === Array.isArray(p.rnd[k])) RND[k] = p.rnd[k]; } } catch (e) {}

const status = (msg, err = false) => { const s = $('status'); s.textContent = msg; s.className = 'status' + (err ? ' err' : ''); };
const BY = id => schema.styles.find(s => s.id === id);
const L = () => S.layers[0];
function P() {
  const l = L(), cur = l.params[l.style] || (l.params[l.style] = {});
  for (const q of BY(l.style).params) if (!(q.k in cur)) cur[q.k] = q.def;
  return cur;
}
const defaultsOf = id => Object.fromEntries(BY(id).params.map(q => [q.k, q.def]));

// ---------- Comunicación con el motor ----------
const post = m => { try { engine.postMessage(m); } catch (e) {} };
let helloTimer = setInterval(() => post({ type: 'hello' }), 1000);
try {
  engine.addEventListener('loadstart', () => { if (!schema) status(LANG === 'es' ? 'Cargando el motor…' : 'Loading the engine…'); });
  engine.addEventListener('loadstop', () => { if (!schema) status(LANG === 'es' ? 'Motor cargado, esperando respuesta…' : 'Engine loaded, waiting for a reply…'); post({ type: 'hello' }); });
  engine.addEventListener('loaderror', ev => status((LANG === 'es' ? 'No se pudo cargar el motor: ' : 'Could not load the engine: ') + ((ev && (ev.message || ev.code)) || ''), true));
} catch (e) {}

const parseMsg = d => { if (typeof d === 'string') { try { return JSON.parse(d); } catch (e) { return null; } } return d; };
let pongTimer = null, canTalk = false;
window.addEventListener('message', e => {
  const m = parseMsg(e.data); if (!m || !m.type) return;
  if (m.type === 'ready') { status(LANG === 'es' ? 'Motor listo, conectando…' : 'Engine ready, connecting…'); post({ type: 'hello' }); }
  else if (m.type === 'pong') { canTalk = true; clearTimeout(pongTimer); }
  else if (m.type === 'schema') {
    if (schema) return;
    clearInterval(helloTimer);
    schema = m; EN = m.en || {}; DEF_S = JSON.stringify(m.state);
    let saved = null; try { saved = JSON.parse(localStorage.getItem('ezps.state') || 'null'); } catch (e) {}
    S = saved && saved.layers ? saved : m.state;
    S.layer2On = false; S.layer3On = false; if (!['l0', 'fx', '3d', 'cfg', 'rnd'].includes(S.tab)) S.tab = 'l0';
    S.bgOn = true;   // Fondo arranca siempre tildado
    S.layers[0].warp = 0; S.layers[0].rough = 0;   // Deformar arranca en 0
    if (!styleOK(S.layers[0].style)) S.layers[0].style = 'dots';
    ensureMaps();
    if (S.layers[0].blur > 0 && !(S.fx.blur > 0)) S.fx.blur = S.layers[0].blur;
    S.layers[0].blur = 0;
    post({ type: 'fonts', source: fontSource });
    translateStatic(); build();
    // ¿El panel le puede hablar al motor? Si no contesta, se avisa en la barra.
    post({ type: 'ping' });
    pongTimer = setTimeout(() => { if (!canTalk) status(LANG === 'es' ? 'El motor no recibe los mensajes del panel (sin respuesta al ping).' : 'The engine is not receiving panel messages (no ping reply).', true); }, 4000);
    requestRender();
  }
  else if (m.type === 'thumbs') {
    const first = !Object.keys(thumbs).length; thumbs = m.thumbs || {}; thumbsHi = m.hi || {}; thumbsDim = m.dim || {};
    // La primera vez se arma el panel; después solo se cambian las imágenes (no se pierde el desplazamiento).
    if (first) { lastThumbCol = ''; sendThumbColors(); if (schema && S && S.tab === 'l0') build(); }
    else document.querySelectorAll('.sty img[data-sid]').forEach(im => { const id = im.getAttribute('data-sid'), cl = im.parentNode.classList, u = cl.contains('locked') ? (thumbsDim[id] || thumbs[id]) : cl.contains('on') ? thumbs[id] : (thumbsHi[id] || thumbs[id]); if (u) im.src = u; });
  }
  else if (m.type === 'state') { const keep = S.tab; S = m.state; S.tab = keep; S.layer2On = false; S.layer3On = false; save(); build(); requestRender(); }
  else if (m.type === 'tile') onTile(m);
  else if (m.type === 'patData') savePat(m);
  else if (m.type === 'mapsPreviewData') onMapPreviews(m);
  else if (m.type === 'mapsExportData') onMapsExport(m);
  else if (m.type === 'mapSourceOk') { const f = srcWait[m.id]; if (f) { delete srcWait[m.id]; f(); } }
  else if (m.type === 'mapTileData') { if (viewMap && m.id === viewReq && S.tab === '3d') { lastTile = { n: m.n, b64: m.b64, isMap: true }; pump(); } }
  else if (m.type === 'imageReady') { imageName = m.name; L().style = 'image'; save(); build(); requestRender(); }
  else if (m.type === 'error') status(m.message, true);
});

// ---------- Colores de Photoshop (frontal = tinta, fondo = fondo) ----------
function hexOf(c) {
  try {
    let h = String(c.rgb.hexValue || '').replace('#', '');
    if (/^[0-9a-f]{6}$/i.test(h)) return '#' + h.toLowerCase();
    const r = c.rgb.red, g = c.rgb.green, b = c.rgb.blue;
    if ([r, g, b].every(v => typeof v === 'number' && isFinite(v))) return '#' + [r, g, b].map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
  } catch (e) {}
  return null;
}
function readColors() {
  const f = hexOf(app.foregroundColor), b = hexOf(app.backgroundColor);
  let changed = false;
  if (f && f !== fg) { fg = f; changed = true; }
  if (b && b !== bg) { bg = b; changed = true; }
  if (changed) { const a = $('swFg'), c = $('swBg'); if (a) a.style.backgroundColor = fg; if (c) c.style.backgroundColor = bg; if (thumbColors) sendThumbColors(); }
  return changed;
}
// Miniaturas de estilos: grises (#cecece / #313131) o con los colores frontal y de fondo de Photoshop.
let lastThumbCol = '';
// Miniaturas grises (fondo claro, dibujo oscuro) que acompañan el tema de Photoshop: cuanto más claro el tema,
// más brillantes. Si cambiás el tema en Preferencias › Interfaz, se adaptan solas.
const THEME_BG = { darkest: '#1d1d1d', dark: '#323232', light: '#b8b8b8', lightest: '#f0f0f0' };
// Logo del encabezado (ícono + nombre, como imagen para que sea igual al logo) según el tema de Photoshop.
function syncLogo() {
  try {
    const t = document.theme && document.theme.getCurrent && document.theme.getCurrent();
    const src = (t === 'darkest' || t === 'dark' || !t) ? 'icons/lockup-dark.png' : 'icons/lockup.png';
    const im = document.querySelector('.brand .logo'); if (im && im.getAttribute('src') !== src) im.setAttribute('src', src);
  } catch (e) {}
}
syncLogo(); setInterval(syncLogo, 1500);
function panelLum() {
  try { const t = document.theme && document.theme.getCurrent && document.theme.getCurrent(); const h = THEME_BG[t]; if (h) return parseInt(h.slice(1, 3), 16) / 255; } catch (e) {}
  try {
    const c = getComputedStyle(document.body).backgroundColor, m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(c || '');
    if (m) return (+m[1] * 0.3 + +m[2] * 0.59 + +m[3] * 0.11) / 255;
  } catch (e) {}
  return 0.2;
}
const hexOfRGB = a => '#' + a.map(v => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
function themeThumbColors() {
  const L = panelLum(), back = 158 + L * 82, ink = back - 128;   // tema más oscuro ≈ #a5a5a5 / #252525 · más claro ≈ #f0f0f0 / #707070
  return [hexOfRGB([ink, ink, ink]), hexOfRGB([back, back, back])];
}
function sendThumbColors() {
  if (typeof post !== 'function') return;
  const th = thumbColors ? null : ['#222222', '#dddddd'];   // miniaturas: dibujo #222 sobre #ddd
  const ink = thumbColors ? fg : th[0], back = thumbColors ? bg : th[1], k = ink + back;
  if (k === lastThumbCol) return; lastThumbCol = k;
  try { post({ type: 'thumbColors', ink, bg: back }); } catch (e) { lastThumbCol = ''; }
}
readColors();
// Si cambia el tema de Photoshop, las miniaturas se repintan con los colores nuevos.
try { if (document.theme && document.theme.onUpdated) document.theme.onUpdated.addListener(() => { lastThumbCol = ''; sendThumbColors(); }); } catch (e) {}
setInterval(() => { if (!thumbColors && Object.keys(thumbs).length) sendThumbColors(); }, 2000);
// Los colores de Photoshop ya no regeneran la capa: se toman solo al crear un motivo nuevo, o con los botones
// «Aplicar tinta» / «Aplicar fondo» (abajo de todo en Motivo). Acá solo se actualizan las muestras de color.
setInterval(() => { if (schema) readColors(); }, 800);
// Colores de la capa: los que tenía al crearse (o los que le aplicaste); si no tiene, los de Photoshop.
const layerInk = () => (S && S.inkCol) || fg;
const layerBg = () => (S && S.bgCol) || bg;
let keepColsOnce = false;   // Random ×1 ya eligió colores: no pisarlos con los de Photoshop
let forceNewLayer = false;
function willCreateLayer() { if (forceNewLayer) return true; try { const d = app.activeDocument; return !(d && activeEzLayer(d, isPixelLayer)); } catch (e) { return true; } }

// ---------- Pedir una textura al motor ----------
let renderTimer = null, reqId = 0, pending = null, busy = false, liveOn = true;
function docInfo() {
  const doc = app.activeDocument; if (!doc) return null;
  const W = Math.round(doc.width), H = Math.round(doc.height), res = +doc.resolution || 72;
  // Lienzo grande (más de 4096 × 4096 px): no se pinta píxel por píxel; se genera un tile de 10 cm a la resolución
  // del documento y se aplica como capa de relleno de motivo, que Photoshop repite sola.
  const big = W * H > 4096 * 4096;
  // Documento normal: el motivo mide lo mismo que el documento (si no es cuadrado, se repite cada "lado corto").
  const N = big ? Math.max(256, Math.min(4096, Math.round(10 / 2.54 * res))) : Math.min(4096, W === H ? W : Math.min(W, H));
  return { doc, W, H, N, res, big };
}
function requestRender(force = false) {
  if (!schema) return;
  if (!force && !liveOn) { status(LANG === 'es' ? 'Hay cambios sin aplicar: tocá Actualizar.' : 'There are unapplied changes: press Update.'); return; }
  const info = docInfo();
  if (!force && info && info.big) { $('update').style.display = ''; status(LANG === 'es' ? 'Lienzo grande: tocá Actualizar para rellenarlo con el motivo.' : 'Large canvas: press Update to fill it with the pattern.'); return; }
  clearTimeout(renderTimer);
  renderTimer = setTimeout(sendRender, 250);
}
function scaleFactor(info) { return (autoRes ? info.res / 72 : 1) * scalePct / 100; }
function scaleState(st, f) {
  if (Math.abs(f - 1) < 0.001) return;
  const l = st.layers[0], p = l.params[l.style] || {};
  for (const q of (BY(l.style) || { params: [] }).params) if (q.type === 'range' && /px/.test(q.unit || '') && typeof p[q.k] === 'number') p[q.k] = p[q.k] * f;
  l.warp = (l.warp || 0) * f;
  const F = st.fx || {};
  F.blur = Math.round((F.blur || 0) * f);
  F.bleed = Math.round((F.bleed || 0) * f); F.nmBlur = Math.round((F.nmBlur || 0) * f);
  if (F.pixel >= 2) F.pixel = Math.round(F.pixel * f);
  if (F.ht >= 2) F.ht = Math.round(F.ht * f);
}
function sendRender() {
  const info = docInfo();
  if (FREE && info && Math.max(info.W, info.H) > FREE_MAX) { proOnly(LANG === 'es' ? `Documentos de más de ${FREE_MAX} px` : `Documents over ${FREE_MAX} px`); return; }
  if (!styleOK(S.layers[0].style) && !(S.layers[0].style === 'image' && !imageName)) S.layers[0].style = 'dots';
  if (!info) { status(LANG === 'es' ? 'Abrí o creá un documento: su tamaño es el tamaño del motivo.' : 'Open or create a document: its size is the pattern size.'); return; }
  const st = JSON.parse(JSON.stringify(S));
  st.layer2On = false; st.layer3On = false; if (st.fx) st.fx.nm = 0;
  if (target === 'mask') {
    // Máscara: blanco = se ve la capa, negro = se oculta. La tinta de la textura muestra la capa (o la oculta, invertida).
    st.layers[0].ink = maskInvert ? '#000000' : '#ffffff'; st.bg = maskInvert ? '#ffffff' : '#000000'; st.bgAlpha = 100; st.layers[0].inkOff = false;
  } else {
    // Motivo nuevo (no hay capa de ezPatterns elegida): toma los colores frontal y de fondo de Photoshop.
    if (!keepColsOnce && (willCreateLayer() || !S.inkCol)) { S.inkCol = fg; S.bgCol = bg; save(); }
    keepColsOnce = false;
    st.layers[0].ink = layerInk(); st.bg = layerBg(); st.bgAlpha = S.bgOn === false ? 0 : 100; st.layers[0].inkOff = false;
  }
  scaleState(st, scaleFactor(info));
  pending = { id: ++reqId, N: info.N, big: info.big };
  status(LANG === 'es' ? 'Generando…' : 'Generating…');
  post({ type: 'render', id: pending.id, state: st, N: info.N });
}

// ---------- Escribir en Photoshop ----------
const B64 = new Uint8Array(256); 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.split('').forEach((c, i) => { B64[c.charCodeAt(0)] = i; });
function decode(b64) {
  let len = b64.length; while (len && b64.charCodeAt(len - 1) === 61) len--;
  const out = new Uint8Array((len * 3) >> 2); let j = 0;
  for (let i = 0; i < len; i += 4) {
    const n = (B64[b64.charCodeAt(i)] << 18) | (B64[b64.charCodeAt(i + 1)] << 12) | (B64[b64.charCodeAt(i + 2)] << 6) | B64[b64.charCodeAt(i + 3)];
    if (j < out.length) out[j++] = (n >> 16) & 255; if (j < out.length) out[j++] = (n >> 8) & 255; if (j < out.length) out[j++] = n & 255;
  }
  return out;
}
function encode(bytes) {
  // Rápido también para imágenes grandes: se arman los códigos en un arreglo y se pasan a texto por bloques.
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/', C = new Uint8Array(64);
  for (let i = 0; i < 64; i++) C[i] = A.charCodeAt(i);
  const len = bytes.length, o = new Uint8Array(Math.ceil(len / 3) * 4); let k = 0;
  for (let i = 0; i < len; i += 3) {
    const n = (bytes[i] << 16) | ((i + 1 < len ? bytes[i + 1] : 0) << 8) | (i + 2 < len ? bytes[i + 2] : 0);
    o[k++] = C[(n >> 18) & 63]; o[k++] = C[(n >> 12) & 63]; o[k++] = i + 1 < len ? C[(n >> 6) & 63] : 61; o[k++] = i + 2 < len ? C[n & 63] : 61;
  }
  const parts = []; for (let i = 0; i < o.length; i += 0x8000) parts.push(String.fromCharCode.apply(null, o.subarray(i, i + 0x8000)));
  return parts.join('');
}
// Repite el tile (n×n, comps canales) hasta cubrir W×H.
function tileTo(tile, n, W, H, comps) {
  const buf = new Uint8Array(W * H * comps), row = new Uint8Array(W * comps);
  for (let ty = 0; ty < Math.min(n, H); ty++) {
    const src = tile.subarray(ty * n * comps, (ty + 1) * n * comps);
    for (let x = 0; x < W; x += n) row.set(src.subarray(0, Math.min(n, W - x) * comps), x * comps);
    for (let y = ty; y < H; y += n) buf.set(row, y * W * comps);
  }
  return buf;
}
function findLayer(layers, pred) {
  for (const l of layers) { if (pred(l)) return l; if (l.layers && l.layers.length) { const f = findLayer(l.layers, pred); if (f) return f; } }
  return null;
}
// ---------- Capas de ezPatterns ----------
// El panel escribe en la capa de ezPatterns que esté seleccionada (ezPatterns, ezPatterns 2, ezPatterns copia…).
// Si la capa seleccionada no es de ezPatterns, crea una nueva encima: nunca pisa una capa tuya.
// Cada capa recuerda sus ajustes: al seleccionarla, el panel los vuelve a cargar.
const isEzLayer = l => !!l && /^ezPatterns(\s|$)/i.test(String(l.name || ''));
let LSTATE = {};
try { LSTATE = JSON.parse(localStorage.getItem('ezps.layers') || '{}') || {}; } catch (e) { LSTATE = {}; }
// Clave de cada capa: el archivo (si está guardado) + el id de la capa, que Photoshop conserva en el PSD.
// Así los ajustes se recuperan aunque cierres y vuelvas a abrir el documento. La clave por id de documento
// (válida solo en esta sesión) queda de respaldo.
const docKey = doc => { try { const p = doc.path; if (p) return 'f:' + p; } catch (e) {} return 'd:' + doc.id; };
const lkey = (doc, l) => docKey(doc) + ':' + l.id;
const lkeyAlt = (doc, l) => 'd:' + doc.id + ':' + l.id;
const savedFor = (doc, l) => (l && (LSTATE[lkey(doc, l)] || LSTATE[lkeyAlt(doc, l)] || inheritFromOriginal(doc, l))) || null;
// Capa duplicada («ezPatterns copia», «ezPatterns copy 2»…): Photoshop le da otro id, así que no tiene ajustes propios.
// Se busca la capa original por el nombre y la copia hereda sus ajustes, para poder editarla directamente.
const COPY_RE = /^(.*?)\s+(copia|copy|kopie|copie|copiar)(\s+\d+)?$/i;
function inheritFromOriginal(doc, l) {
  if (!doc || !isEzLayer(l)) return null;
  let name = String(l.name || ''), m, n = 0;
  while ((m = COPY_RE.exec(name)) && n++ < 6) {
    name = m[1];
    const base = findLayer(doc.layers, x => x.name === name && x.id !== l.id);
    const rec = base && (LSTATE[lkey(doc, base)] || LSTATE[lkeyAlt(doc, base)]);
    if (rec) {
      const c = JSON.parse(JSON.stringify(rec)), k = lkey(doc, l), k2 = lkeyAlt(doc, l);
      LSTATE[k] = c; if (k2 !== k) LSTATE[k2] = c;
      try { localStorage.setItem('ezps.layers', JSON.stringify(LSTATE)); } catch (e) {}
      return c;
    }
  }
  return null;
}
let lastActiveKey = null;
function rememberLayer(doc, l, st, ink, back) {
  if (!doc || !l) return;
  const k = lkey(doc, l), k2 = lkeyAlt(doc, l); lastActiveKey = k;
  const rec = { S: JSON.parse(JSON.stringify(st || S)), scalePct, ink: ink || layerInk(), bg: back || layerBg() };
  delete LSTATE[k]; LSTATE[k] = rec; if (k2 !== k) { delete LSTATE[k2]; LSTATE[k2] = rec; }
  const keys = Object.keys(LSTATE); while (keys.length > 150) delete LSTATE[keys.shift()];
  try { localStorage.setItem('ezps.layers', JSON.stringify(LSTATE)); } catch (e) {}
}
function activeLayer(doc) { try { const a = doc.activeLayers; return a && a.length === 1 ? a[0] : null; } catch (e) { return null; } }
function activeEzLayer(doc, kindOk) { const l = activeLayer(doc); return isEzLayer(l) && (!kindOk || kindOk(l)) ? l : null; }
function newEzName(doc) { let n = 1, name = LAYER_NAME; while (findLayer(doc.layers, l => l.name === name)) name = LAYER_NAME + ' ' + (++n); return name; }
const isPixelLayer = l => { const k = String(l.kind || 'pixel').toLowerCase(); return k === 'pixel' || k === 'normal'; };
// Cambiaste de capa: si es de ezPatterns y tiene ajustes guardados, el panel los carga (sin volver a generar).
function watchLayer() {
  if (!schema || !S) return;
  let doc = null; try { doc = app.activeDocument; } catch (e) {} if (!doc) return;
  const l = activeLayer(doc), k = l ? lkey(doc, l) : null;
  if (k === lastActiveKey) return;
  lastActiveKey = k;
  const saved = k && isEzLayer(l) && savedFor(doc, l);
  if (!saved) {
    if (l && isEzLayer(l)) flash(LANG === 'es' ? `«${l.name}» no tiene ajustes guardados: los cambios van a una capa nueva, sin tocar esta.` : `“${l.name}” has no saved settings: changes go to a new layer, leaving this one untouched.`);
    return;
  }
  const tab = S.tab; S = JSON.parse(JSON.stringify(saved.S)); S.tab = tab;
  if (saved.scalePct) scalePct = saved.scalePct;
  clearTimeout(renderTimer); save(); build();
  // Cada capa recuerda también sus colores: se pasan a los colores frontal y de fondo de Photoshop.
  if (!S.inkCol && saved.ink) { S.inkCol = saved.ink; S.bgCol = saved.bg; }
  status((LANG === 'es' ? 'Ajustes de «' : 'Settings of “') + l.name + (LANG === 'es' ? '»' : '”'));
}
setInterval(watchLayer, 600);

const isEmptyLayer = l => { try { const b = l.bounds; if (!b) return false; const w = b.width ?? (b.right - b.left), h = b.height ?? (b.bottom - b.top); return !(w > 0 && h > 0); } catch (e) { return false; } };
// 3D: mientras se ve un mapa en el lienzo, la capa va en modo normal al 100 % y las demás se ocultan
// (si no, un mapa normal en Multiplicar se ve negro). Al salir de la vista se deja todo como estaba.
let iso = null;
function allLayers(layers, out = []) { for (const l of layers) { out.push(l); if (l.layers && l.layers.length) allLayers(l.layers, out); } return out; }
async function isolate(doc, layer) {
  if (iso && iso.doc === doc.id && iso.layer === layer.id) return;
  if (iso) await unisolate(doc);
  const ancestors = new Set(); for (let p = layer.parent; p; p = p.parent) ancestors.add(p.id);
  const hidden = [];
  for (const l of allLayers(doc.layers)) {
    if (l.id === layer.id || ancestors.has(l.id) || (l.layers && l.layers.length)) continue;
    try { if (l.visible) { l.visible = false; hidden.push(l.id); } } catch (e) {}
  }
  iso = { doc: doc.id, layer: layer.id, blend: layer.blendMode, opacity: layer.opacity, hidden };
  try { layer.blendMode = constants.BlendMode.NORMAL; } catch (e) {}
  try { layer.opacity = 100; } catch (e) {}
}
async function unisolate(doc) {
  if (!iso) return;
  const s = iso; iso = null;
  if (!doc || doc.id !== s.doc) { try { doc = app.documents.find(d => d.id === s.doc); } catch (e) { doc = null; } }
  if (!doc) return;
  const all = allLayers(doc.layers), byId = id => all.find(l => l.id === id);
  for (const id of s.hidden) { const l = byId(id); if (l) try { l.visible = true; } catch (e) {} }
  const l = byId(s.layer);
  if (l) { try { if (s.blend) l.blendMode = s.blend; } catch (e) {} try { if (s.opacity != null) l.opacity = s.opacity; } catch (e) {} }
}
let lastTile = null, lastGood = null;

// ---------- 3D: los mapas salen de lo que se ve en el lienzo (todas las capas juntas) ----------
const MAP_LAYER = 'Mapa 3D (ezPatterns)';
let srcLoaded = false, srcReq = 0, srcTimer = null, srcBusy = false, srcAgain = false;
async function readComposite() {
  const payload = await captureComposite();
  if (!payload) return false;
  srcLoaded = true;
  const id = ++srcReq;
  await new Promise(res => { srcWait[id] = res; setTimeout(() => { if (srcWait[id]) { delete srcWait[id]; res(); } }, 15000); post({ type: 'mapSource', id, n: payload.n, b64: payload.b64 }); });
  return true;
}
// Lo que se ve en el lienzo (todas las capas visibles juntas), recortado a un tile: { n, b64 } en RGBA.
async function captureComposite() {
  const info = docInfo(); if (!info) return null;
  let payload = null;
  await core.executeAsModal(async (ctx) => {
    const { doc, N } = info;
    // La capa del mapa (si se está mostrando) se oculta para leer, y se vuelve atrás sin dejar pasos en la historia.
    const ml = findLayer(doc.layers, l => l.name === MAP_LAYER);
    let susp = null, hid = false;
    if (ml && ml.visible) { hid = true;
      try { susp = await ctx.hostControl.suspendHistory({ documentID: doc.id, name: 'ezPatterns' }); } catch (e) {}
      try { ml.visible = false; } catch (e) {}
    }
    try {
      const r = await imaging.getPixels({ documentID: doc.id, sourceBounds: { left: 0, top: 0, right: N, bottom: N }, colorSpace: 'RGB', componentSize: 8 });
      const im = r.imageData, data = await im.getData(), c = im.components, w = im.width, h = im.height;
      const n = Math.min(w, h), rgba = new Uint8Array(n * n * 4);
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const s = (y * w + x) * c, d = (y * n + x) * 4;
        rgba[d] = data[s]; rgba[d + 1] = data[s + 1]; rgba[d + 2] = data[s + 2]; rgba[d + 3] = c === 4 ? data[s + 3] : 255;
      }
      im.dispose();
      payload = { n, b64: encode(rgba) };
    } finally {
      if (hid) { let ok = false; if (susp != null) { try { await ctx.hostControl.resumeHistory(susp, false); ok = true; } catch (e) {} } if (!ok || !ml.visible) { try { ml.visible = true; } catch (e) {} } }
    }
  }, { commandName: LANG === 'es' ? 'ezPatterns · leer lienzo' : 'ezPatterns · read canvas' });
  return payload;
}
// Guardar motivo de lo que se ve en el lienzo (no de una capa sola).
async function saveVisiblePattern() {
  const info = docInfo();
  if (!info) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
  const d = new Date(), z = n => String(n).padStart(2, '0');
  const name = `ezPatterns ${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}.${z(d.getMinutes())}.${z(d.getSeconds())}`;
  try {
    status(LANG === 'es' ? 'Leyendo el lienzo…' : 'Reading the canvas…');
    const m = await captureComposite(); if (!m) throw new Error(LANG === 'es' ? 'No se pudo leer el lienzo.' : 'Could not read the canvas.');
    await core.executeAsModal(async () => { await definePattern(m, name, info.res); }, { commandName: LANG === 'es' ? 'ezPatterns · guardar motivo' : 'ezPatterns · save pattern' });
    status((LANG === 'es' ? 'Motivo guardado en el panel Motivos: «' : 'Pattern saved to the Patterns panel: “') + name + (LANG === 'es' ? '».' : '”.'));
  } catch (e) { status((e && e.message) || String(e), true); }
}
const srcWait = {};
// Vuelve a leer el lienzo y actualiza miniaturas (y el mapa en pantalla, si hay uno elegido).
function refresh3d(delay = 300) {
  clearTimeout(srcTimer);
  srcTimer = setTimeout(async () => {
    if (srcBusy) { srcAgain = true; return; }
    srcBusy = true;
    try { if (await readComposite()) { requestMapPreviews(); if (viewMap) requestViewMap(); } }
    catch (e) { status((e && e.message) || String(e), true); }
    srcBusy = false;
    if (srcAgain) { srcAgain = false; refresh3d(100); }
  }, delay);
}
// El mapa elegido se muestra en una capa propia, arriba de todo y en modo normal; la capa elegida no cambia.
async function writeMapLayer(m) {
  await core.executeAsModal(async (ctx) => {
    const info = docInfo(); if (!info) return;
    const { doc, W, H } = info, prev = activeLayer(doc);
    lastHist = null;
    await withHistory(ctx, doc, 'ezPatterns · mapa 3D', async () => {
    let ml = findLayer(doc.layers, l => l.name === MAP_LAYER);
    if (!ml) {
      ml = doc.createPixelLayer ? await doc.createPixelLayer({ name: MAP_LAYER }) : await doc.createLayer({ name: MAP_LAYER });
      try { if (doc.layers[0] && doc.layers[0].id !== ml.id) ml.move(doc.layers[0], constants.ElementPlacement.PLACEBEFORE); } catch (e) {}
    }
    const img = await imaging.createImageDataFromBuffer(tileTo(decode(m.b64), m.n, W, H, 4), { width: W, height: H, components: 4, colorSpace: 'RGB' });
    try { await imaging.putPixels({ documentID: doc.id, layerID: ml.id, imageData: img, replace: true, commandName: LANG === 'es' ? 'ezPatterns · mapa 3D' : 'ezPatterns · 3D map' }); } finally { img.dispose(); }
    try { ml.blendMode = constants.BlendMode.NORMAL; ml.opacity = 100; ml.visible = true; } catch (e) {}
    if (prev && prev.id !== ml.id) { try { await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: prev.id }], makeVisible: false }], {}); } catch (e) {} }
    status(LANG === 'es' ? 'Mapa en el lienzo (capa «' + MAP_LAYER + '»)' : 'Map on the canvas (layer “' + MAP_LAYER + '”)');
    });
  }, { commandName: LANG === 'es' ? 'ezPatterns · mapa 3D' : 'ezPatterns · 3D map' });
}
async function removeMapLayer() {
  try {
    await core.executeAsModal(async () => {
      let doc = null; try { doc = app.activeDocument; } catch (e) {} if (!doc) return;
      const ml = findLayer(doc.layers, l => l.name === MAP_LAYER); if (ml) await ml.delete();
    }, { commandName: LANG === 'es' ? 'ezPatterns · quitar mapa' : 'ezPatterns · remove map' });
  } catch (e) {}
}
const tileWaiters = {};
function onTile(m) {
  if (tileWaiters[m.id]) { const f = tileWaiters[m.id]; delete tileWaiters[m.id]; f(m); return; }
  if (!pending || m.id !== pending.id) return;          // llegó una vieja: hay otra más nueva en camino
  lastTile = m; pump();
}
async function pump() {
  if (busy || !lastTile) return;
  const m = lastTile; lastTile = null; busy = true;
  if (!m.isMap) lastGood = m;
  try {
    const info = docInfo();
    if (m.isMap) { await writeMapLayer(m); }
    else if (info && info.big) { if (target === 'mask') throw new Error(LANG === 'es' ? 'La máscara no está disponible en lienzos grandes (más de 4096 × 4096 px).' : 'Mask is not available on large canvases (over 4096 × 4096 px).'); await writePatternFill(m, info); }
    else await (target === 'mask' ? writeMask(m) : writeLayer(m));
  }
  catch (e) { status((e && e.message) || String(e), true); console.error(e); }
  busy = false;
  if (S.tab === '3d' && !m.isMap) refresh3d();
  if (lastTile) pump();
}
// Historia: cada cambio queda como un solo paso «ezPatterns». Si el anterior también fue del panel, en la misma capa
// y hace menos de 2,5 s (por ejemplo, arrastrando un slider), se reemplaza en vez de sumar otro.
const MERGE_MS = 2500;
let lastHist = null;
async function withHistory(ctx, doc, name, fn) {
  let susp = null;
  try { susp = await ctx.hostControl.suspendHistory({ documentID: doc.id, name }); } catch (e) {}
  try { return await fn(); }
  finally { if (susp != null) { try { await ctx.hostControl.resumeHistory(susp, true); } catch (e) {} } }
}
function stepBackIfMerging(doc) {
  try {
    const hs = doc.activeHistoryState, a = activeLayer(doc);
    if (!lastHist || !hs || lastHist.doc !== doc.id || hs.id !== lastHist.state || Date.now() - lastHist.t > MERGE_MS) return;
    if (!a || a.id !== lastHist.layer || lastHist.created) return;   // si el paso anterior creó la capa, no se junta
    const states = doc.historyStates, i = states.findIndex(s => s.id === hs.id);
    if (i > 0) {
      doc.activeHistoryState = states[i - 1];
      // Volver un paso puede cambiar la capa elegida: si pasó, se deshace la vuelta y no se junta.
      const b = activeLayer(doc);
      if (!b || b.id !== lastHist.layer) doc.activeHistoryState = hs;
    }
  } catch (e) {}
}
async function writeLayer(m) {
  await core.executeAsModal(async (ctx) => {
    const info = docInfo(); if (!info) return;
    const { doc, W, H } = info;
    if (String(doc.mode).indexOf('RGB') < 0) throw new Error(LANG === 'es' ? 'El documento tiene que estar en modo RGB.' : 'The document must be in RGB mode.');
    const forceNew = forceNewLayer && !m.isMap; if (forceNew) forceNewLayer = false;
    if (!forceNew) stepBackIfMerging(doc);
    await withHistory(ctx, doc, 'ezPatterns', async () => {
    let layer = forceNew ? null : activeEzLayer(doc, isPixelLayer), created = false;
    // Una capa de ezPatterns de la que no tenemos los ajustes (por ejemplo, de otra sesión) no se pisa: se crea una nueva.
    if (layer && !savedFor(doc, layer)) layer = null;
    if (!layer) {
      // Una capa vacía recién creada se usa directamente (y se renombra); si tiene algo, se crea una capa nueva encima.
      const a = forceNew ? null : activeLayer(doc);
      if (a && isPixelLayer(a) && !a.isBackgroundLayer && isEmptyLayer(a)) { layer = a; try { a.name = newEzName(doc); } catch (e) {} }
      else { const name = newEzName(doc); layer = doc.createPixelLayer ? await doc.createPixelLayer({ name }) : await doc.createLayer({ name }); }
      created = true;
    }
    if (!m.isMap && !viewMap) await unisolate(doc);
    const img = await imaging.createImageDataFromBuffer(tileTo(decode(m.b64), m.n, W, H, 4), { width: W, height: H, components: 4, colorSpace: 'RGB' });
    try { await imaging.putPixels({ documentID: doc.id, layerID: layer.id, imageData: img, replace: true, commandName: 'ezPatterns' }); }
    finally { img.dispose(); }
    if (m.isMap) { await isolate(doc, layer); status(LANG === 'es' ? `Mapa en «${layer.name}» (modo normal, el resto oculto)` : `Map on “${layer.name}” (normal mode, others hidden)`); return; }
    rememberLayer(doc, layer);
    status(`${LANG === 'es' ? 'Listo' : 'Done'} · «${layer.name}» · ${m.n} px`);
    lastHist = { doc: doc.id, layer: layer.id, t: Date.now(), state: null, created };
    });
    try { if (lastHist) lastHist.state = doc.activeHistoryState.id; } catch (e) { lastHist = null; }
  }, { commandName: 'ezPatterns' });
}
async function writeMask(m) {
  await core.executeAsModal(async () => {
    const info = docInfo(); if (!info) return;
    const { doc, W, H } = info;
    const layer = maskLayerId != null ? findLayer(doc.layers, l => l.id === maskLayerId) : null;
    if (!layer) throw new Error(LANG === 'es' ? 'Elegí una capa y volvé a elegir «Máscara de la capa actual».' : 'Select a layer and choose “Mask of the current layer” again.');
    const rgba = decode(m.b64), g = new Uint8Array(m.n * m.n);
    for (let i = 0, j = 0; i < g.length; i++, j += 4) g[i] = rgba[j];
    const put = async () => {
      const img = await imaging.createImageDataFromBuffer(tileTo(g, m.n, W, H, 1), { width: W, height: H, components: 1, colorSpace: 'Grayscale' });
      try { await imaging.putLayerMask({ documentID: doc.id, layerID: layer.id, imageData: img, replace: true, commandName: 'ezPatterns · ' + (LANG === 'es' ? 'máscara' : 'mask') }); }
      finally { img.dispose(); }
    };
    try { await put(); }
    catch (e) {
      // La capa no tiene máscara todavía: se le crea una ("mostrar todo") y se vuelve a intentar.
      await action.batchPlay([
        { _obj: 'select', _target: [{ _ref: 'layer', _id: layer.id }], makeVisible: false },
        { _obj: 'make', new: { _class: 'channel' }, at: { _ref: 'channel', _enum: 'channel', _value: 'mask' }, using: { _enum: 'userMaskEnabled', _value: 'revealAll' } },
      ], {});
      await put();
    }
    status(`${LANG === 'es' ? 'Máscara lista en' : 'Mask done on'} «${layer.name}» · ${m.n} px`);
  }, { commandName: 'ezPatterns' });
}

// ---------- Motivos de Photoshop: definir un motivo a partir del tile y rellenar con él ----------
// Se arma un documento temporal del tamaño del tile, se pegan los píxeles, se define el motivo y se cierra sin guardar.
async function definePattern(m, name, res) {
  const prev = app.activeDocument;
  const tmp = await app.createDocument({ name: LANG === 'es' ? 'ezPatterns (temporal)' : 'ezPatterns (temp)', width: m.n, height: m.n, resolution: res || 72, mode: 'RGBColorMode', fill: 'transparent' });
  let layer = tmp.activeLayers && tmp.activeLayers[0];
  if (!layer || layer.isBackgroundLayer) layer = tmp.createPixelLayer ? await tmp.createPixelLayer({ name: 'tile' }) : await tmp.createLayer({ name: 'tile' });
  const img = await imaging.createImageDataFromBuffer(decode(m.b64), { width: m.n, height: m.n, components: 4, colorSpace: 'RGB' });
  try { await imaging.putPixels({ documentID: tmp.id, layerID: layer.id, imageData: img, replace: true }); } finally { img.dispose(); }
  const r = await action.batchPlay([
    { _obj: 'set', _target: [{ _ref: 'channel', _property: 'selection' }], to: { _enum: 'ordinal', _value: 'allEnum' } },
    { _obj: 'make', _target: [{ _ref: 'pattern' }], using: { _ref: [{ _ref: 'property', _property: 'selection' }, { _ref: 'document', _enum: 'ordinal', _value: 'targetEnum' }] }, name },
  ], {});
  await tmp.closeWithoutSaving();
  if (prev) { try { app.activeDocument = prev; } catch (e) {} }
  const made = r && r[1];
  return made && (made.ID || (made.pattern && made.pattern.ID)) || null;
}
const FILL_PATTERN = 'ezPatterns · relleno';
async function writePatternFill(m, info) {
  await core.executeAsModal(async () => {
    const { doc } = info;
    // El motivo de relleno anterior se borra de la lista (la capa ya lo lleva adentro); así no se acumulan presets.
    try { await action.batchPlay([{ _obj: 'delete', _target: [{ _ref: 'pattern', _name: FILL_PATTERN }] }], {}); } catch (e) {}
    const id = await definePattern(m, FILL_PATTERN, info.res);
    // Si la capa seleccionada es de ezPatterns se reemplaza (con el mismo nombre); si no, se crea una nueva.
    const old = activeEzLayer(doc), name = old ? old.name : newEzName(doc);
    if (old) { try { await old.delete(); } catch (e) {} }
    const pat = { _obj: 'pattern', name: FILL_PATTERN }; if (id) pat.ID = id;
    await action.batchPlay([{ _obj: 'make', _target: [{ _ref: 'contentLayer' }], using: { _obj: 'contentLayer', name, type: { _obj: 'patternLayer', pattern: pat } } }], {});
    rememberLayer(doc, activeLayer(doc));
    status(LANG === 'es' ? `Listo · relleno de motivo con tile de ${m.n} px (10 cm a ${info.res} ppp)` : `Done · pattern fill, ${m.n} px tile (10 cm at ${info.res} ppi)`);
  }, { commandName: 'ezPatterns' });
}

// ---------- Vista previa de motivo (comando nativo de Photoshop: Vista › Vista previa de motivo) ----------
// «Vista preliminar de motivo» es el comando 1285 (el número es el mismo en cualquier idioma de Photoshop).
let previewCmd = 1285;
try { const c = +localStorage.getItem('ezps.previewCmd'); if (c > 0) previewCmd = c; } catch (e) {}
const PREVIEW_RX = /(pattern\s*preview|(vista\s+)?(previa|preliminar|previsualizaci\w+)\s+(de|del)\s+motivo|motivo.*(previ|prelim))/i;
const clean = x => String(x || '').replace(/&/g, '').replace(/\.\.\.|…/g, '').trim();
async function findPreviewCommand() {
  // 1) La estructura del menú de Photoshop (menuBarInfo).
  try {
    const r = await action.batchPlay([{ _obj: 'get', _target: [{ _property: 'menuBarInfo' }, { _ref: 'application', _enum: 'ordinal', _value: 'targetEnum' }] }], {});
    let found = null;
    const walk = o => {
      if (!o || typeof o !== 'object' || found) return;
      const name = clean(o.title || o.name || o.menuName || '');
      const id = [o.command, o.commandID, o.commandId, o.id].find(v => typeof v === 'number' && v > 0);
      if (id && (PREVIEW_RX.test(name) || /patternPreview/i.test(String(o.menuID || o.commandName || '')))) found = id;
      for (const k in o) walk(o[k]);
    };
    walk(r);
    if (found) return found;
  } catch (e) {}
  // 2) Barrido de números de comando preguntando el título de cada uno (se hace una sola vez y se recuerda).
  if (core.getMenuCommandTitle) {
    for (let start = 1; start < 12000; start += 200) {
      const ids = []; for (let i = start; i < start + 200; i++) ids.push(i);
      const titles = await Promise.all(ids.map(id => core.getMenuCommandTitle({ commandID: id }).catch(() => '')));
      const k = titles.findIndex(x => PREVIEW_RX.test(clean(x)));
      if (k >= 0) return ids[k];
    }
  }
  return null;
}
// Photoshop no dice si «Vista preliminar de motivo» está tildada (getMenuCommandState solo dice si se puede usar),
// así que el panel lleva la cuenta: arranca apagada y cambia cada vez que se toca desde acá.
async function syncPreview() { reflect('preview', previewOn); }
// Casillas de la barra. El estado lo guarda el panel (Photoshop a veces actualiza el control un instante después).
const reflect = (id, on) => { const c = $(id); if (!c) return; try { c.checked = on; } catch (e) {} if (on) c.setAttribute('checked', ''); else c.removeAttribute('checked'); };
let previewOn = false;
async function setPreview(want) {
  if (want === previewOn) { reflect('preview', previewOn); return; }
  try {
    try { await core.performMenuCommand({ commandID: previewCmd }); }
    catch (err) { await core.executeAsModal(() => core.performMenuCommand({ commandID: previewCmd }), { commandName: 'Pattern Preview' }); }
    previewOn = want;
  } catch (err) { status((err && err.message) || String(err), true); }
  reflect('preview', previewOn);
  status(LANG === 'es' ? (previewOn ? 'Previsualizar activado' : 'Previsualizar desactivado') : (previewOn ? 'Preview on' : 'Preview off'));
}
if (previewCmd) syncPreview();

// ---------- Barra de arriba ----------
function translateStatic() {
  if (FREE) {
    const bn = document.querySelector('.bname'); 
    if (bn && !$('edtag')) { const e = mk('span', 'edtag', 'FREE'); e.id = 'edtag'; bn.parentNode.insertBefore(e, bn.nextSibling); }
    if (!$('getpro')) { const g = mk('div', 'getpro', 'Pro'); g.id = 'getpro'; g.setAttribute('title', LANG === 'es' ? 'Pasate a ezPatterns Pro: todos los estilos, Al azar ×3, exportar 3D y lienzos grandes' : 'Get ezPatterns Pro: all styles, Random ×3, 3D export and large canvases'); g.addEventListener('click', openPro); const u = $('update'); u.parentNode.insertBefore(g, u); }
  }
  $('update').textContent = t('Actualizar');
  $('update').style.display = liveOn ? 'none' : '';
  $('tab-cfg').setAttribute('title', t('Configuración')); $('tab-rnd').setAttribute('title', t('Al azar')); $('rndLabel').textContent = t('Al azar'); $('hdrsave').setAttribute('title', t('Guardar motivo')); $('hdrreset').setAttribute('title', t('Restaurar'));
  $('tab-l0').textContent = t('Motivo'); $('fxLabel').textContent = t('Filtros');
}


$('update').addEventListener('click', () => requestRender(true));
function setAutoRes(on) { autoRes = on; reflect('autores', on); save(); requestRender(); }
function setLive(on) { liveOn = on; reflect('live', on); $('update').style.display = liveOn ? 'none' : ''; if (liveOn) requestRender(); }

// Nuevo motivo: documento cuadrado del tamaño elegido (desde el menú del panel); el documento es el tile.
const DOC_SIZES = [512, 1024, 2048, 4096];
async function newPatternDoc(n) {
  if (FREE && n > FREE_MAX) { proOnly(n + ' px'); return; }
  try {
    await core.executeAsModal(async () => {
      await app.createDocument({ name: `ezPatterns ${n}`, width: n, height: n, resolution: 72, mode: 'RGBColorMode', fill: 'white' });
    }, { commandName: 'ezPatterns' });
    requestRender(true);
  } catch (err) { status((err && err.message) || String(err), true); }
}

// Guardar motivo: el tile actual queda en el panel Motivos de Photoshop, para usarlo en cualquier documento.
// Guardar motivo (Configuración y menú del panel): guarda lo que se ve en el lienzo, igual que el ícono de Random.
function savePatternPreset() { return saveVisiblePattern(); }

// Exportar .pat: el motor arma el archivo de motivos de Photoshop con el tile actual y se guarda donde elijas.
let patReq = 0;
function exportPatFile() {
  const info = docInfo();
  if (!info || !schema) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
  const st = JSON.parse(JSON.stringify(S)); st.layer2On = false; st.layer3On = false; if (st.fx) st.fx.nm = 0; st.layers[0].ink = layerInk(); st.bg = layerBg(); st.bgAlpha = S.bgOn === false ? 0 : 100; st.layers[0].inkOff = false;
  scaleState(st, scaleFactor(info));
  status(LANG === 'es' ? 'Armando el .pat…' : 'Building the .pat…');
  post({ type: 'pat', id: ++patReq, state: st, N: info.N, name: 'ezPatterns' });
}
async function savePat(m) {
  try {
    const fs = uxp.storage.localFileSystem;
    const file = await fs.getFileForSaving((m.name || 'ezPatterns') + '.pat', { types: ['pat'] });
    if (!file) { status(LANG === 'es' ? 'Exportación cancelada.' : 'Export cancelled.'); return; }
    await file.write(decode(m.b64).buffer, { format: uxp.storage.formats.binary });
    status((LANG === 'es' ? 'Guardado: ' : 'Saved: ') + file.name + (LANG === 'es' ? ' (doble clic para sumarlo a Motivos)' : ' (double-click to add it to Patterns)'));
  } catch (e) { status((e && e.message) || String(e), true); }
}

for (const tb of ['l0', 'fx', '3d', 'cfg', 'rnd']) $('tab-' + tb).addEventListener('click', ev => {
  if (ev.target.id === 'fxOn') return;
  if (tb !== '3d' && viewMap) { viewMap = null; removeMapLayer(); }
  if (!S) return; const was = S.tab; S.tab = tb; save(); build();
  if (tb === '3d' && was !== '3d') refresh3d(50);
});
$('hdrsave').addEventListener('click', () => savePatternPreset());
// Restaurar: crea una capa nueva con los valores iniciales (estilo Imagen con el ícono de ezPatterns, sin filtros); la capa actual no se toca.
function resetAll() {
  if (!S || !DEF_S) return;
  if (viewMap) { viewMap = null; removeMapLayer(); }
  const tab = S.tab === '3d' ? 'l0' : S.tab;
  S = JSON.parse(DEF_S); S.tab = tab;
  S.layer2On = false; S.layer3On = false; S.bgOn = true;
  S.layers[0].warp = 0; S.layers[0].rough = 0; S.layers[0].blur = 0;
  S.layers[0].style = 'image'; S.layers[0].params.image = defaultsOf('image');   // la imagen por defecto: el ícono de ezPatterns
  imageName = ''; post({ type: 'clearImage', li: 0 });
  forceNewLayer = true;   // no toca la capa actual: crea una nueva
  S.fxOn = false;   // sin filtros
  if (S.fx) for (const k of ['ht', 'bleed', 'grain', 'noise', 'paint', 'brush', 'canvas', 'nm', 'blur']) if (typeof S.fx[k] === 'number') S.fx[k] = 0;
  if (S.fx) { S.fx.pixel = 1; S.fx.posterize = 1; }
  S.inkCol = null; S.bgCol = null;   // toma de nuevo los colores frente/fondo de Photoshop
  const r = JSON.parse(RND_DEF); for (const k in r) RND[k] = r[k];
  ensureMaps(); keepColsOnce = false;
  changed(true); flash(t('Nueva capa restaurada'));
}
$('hdrreset').addEventListener('click', resetAll);
const syncFxEye = () => { const on = !S || S.fxOn !== false, e = $('fxOn'); e.src = on ? 'icons/eye.png' : 'icons/eye-off.png'; e.setAttribute('title', on ? t('Desactivar filtros') : t('Activar filtros')); };
$('fxOn').addEventListener('click', ev => { ev.stopPropagation(); if (!S) return; S.fxOn = S.fxOn === false; syncFxEye(); save(); requestRender(); });

// ---------- Controles genéricos ----------
const mk = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function section(host, title, actions) {
  const s = mk('div', 'sec'), h = mk('div', 'sec-title');
  h.appendChild(mk('span', null, t(title))); h.appendChild(mk('span', 'line'));
  (actions || []).forEach(a => h.appendChild(a));
  s.appendChild(h); host.appendChild(s); return s;
}
const changed = (rebuild = false) => { lastRandom = null; save(); if (rebuild) build(); requestRender(); };
function slider(host, label, min, max, step, get, set, unit = '', after = null) {
  const w = mk('div', 'ctl'), s = document.createElement('sp-slider');
  s.setAttribute('min', min); s.setAttribute('max', max); s.setAttribute('step', step); s.setAttribute('value', get()); s.setAttribute('show-value', 'true');
  const lb = document.createElement('sp-label'); lb.setAttribute('slot', 'label'); lb.textContent = t(label) + (unit ? ` (${unit.trim()})` : ''); s.appendChild(lb);
  s.addEventListener('input', e => { set(+e.target.value); if (after) after(); else changed(); });
  w.appendChild(s); host.appendChild(w); return s;
}
function picker(host, label, options, get, set, rebuild = false, after = null) {
  const w = mk('div', 'ctl'); if (label) w.appendChild(mk('div', 'lbl', t(label)));
  const p = document.createElement('sp-picker'); p.setAttribute('size', 's');
  const menu = document.createElement('sp-menu'); menu.setAttribute('slot', 'options');
  options.forEach(([v, name]) => { const it = document.createElement('sp-menu-item'); it.setAttribute('value', v); it.textContent = t(name); if (String(get()) === String(v)) it.setAttribute('selected', ''); menu.appendChild(it); });
  p.appendChild(menu);
  p.addEventListener('change', e => { const i = e.target.selectedIndex; const v = (i >= 0 && options[i]) ? options[i][0] : e.target.value; set(v); if (after) after(); else changed(rebuild); });
  w.appendChild(p); host.appendChild(w); return p;
}
function check(host, label, get, set, rebuild = false, after = null) {
  const w = mk('div', 'ctl'), c = document.createElement('sp-checkbox'); c.setAttribute('size', 's'); c.textContent = t(label);
  if (get()) c.setAttribute('checked', '');
  c.addEventListener('change', e => { set(!!e.target.checked); if (after) after(); else changed(rebuild); });
  w.appendChild(c); host.appendChild(w); return c;
}
function textfield(host, label, get, set, placeholder = '') {
  const w = mk('div', 'ctl'); w.appendChild(mk('div', 'lbl', t(label)));
  const f = document.createElement('sp-textfield'); f.setAttribute('size', 's'); f.setAttribute('value', get() ?? ''); if (placeholder) f.setAttribute('placeholder', placeholder);
  f.addEventListener('input', e => { set(e.target.value); changed(); });
  w.appendChild(f); host.appendChild(w); return f;
}
const smallBtn = (label, fn) => { const b = document.createElement('sp-action-button'); b.setAttribute('size', 's'); b.setAttribute('quiet', ''); b.textContent = t(label); b.addEventListener('click', fn); return b; };

// ---------- Armado del panel ----------
function build() {
  if (!schema) return;
  $('tab-l0').className = 'tab' + (S.tab === 'l0' ? ' on' : '');
  $('tab-fx').className = 'tab' + (S.tab === 'fx' ? ' on' : '');
  $('tab-3d').className = 'tab' + (S.tab === '3d' ? ' on' : '');
  $('tab-cfg').className = 'tab tab-ico' + (S.tab === 'cfg' ? ' on' : '');
  $('tab-rnd').className = 'tab rbtn' + (S.tab === 'rnd' ? ' on' : '');
  syncFxEye();
  const host = $('body'); host.innerHTML = '';
  if (S.tab === 'fx') buildFx(host); else if (S.tab === '3d') build3d(host); else if (S.tab === 'cfg') buildCfg(host); else if (S.tab === 'rnd') buildRandom(host); else buildPattern(host);
}

function styleTile(s, sel, onClick, src = false) {
  const locked = !styleOK(s.id);
  const b = mk('div', 'sty' + (sel ? ' on' : '') + (locked ? ' locked' : ''));
  if (locked) { const inner = onClick; onClick = () => proOnly(t(s.name)); void inner; }
  // Elegir un estilo (aunque sea el mismo) toma los colores actuales de frente y fondo de Photoshop.
  else { const inner = onClick; onClick = () => { try { readColors(); } catch (e) {} if (S) { S.inkCol = fg; S.bgCol = bg; } keepColsOnce = false; inner(); }; }
  if (s.id === 'clipart' && !thumbs.clipart) { const im = document.createElement('img'); im.src = 'icons/emoji.png'; b.appendChild(im); }
  else if (thumbs[s.id]) { const im = document.createElement('img'); im.src = locked ? (thumbsDim[s.id] || thumbs[s.id]) : sel ? thumbs[s.id] : (thumbsHi[s.id] || thumbs[s.id]); im.setAttribute('data-sid', s.id); b.appendChild(im); }
  else b.appendChild(mk('div', 'ph', '·'));
  b.appendChild(mk('div', 'nm', t(s.name)));
  b.setAttribute('title', t(s.name) + (locked ? ' · Pro' : ''));
  if (locked) { const lk = document.createElement('img'); lk.className = 'lockico'; lk.src = 'icons/lock.png'; b.appendChild(lk); }
  b.addEventListener('click', onClick);
  return b;
}

function buildPattern(host) {
  const l = L();
  // Escala: la resolución se compensa sola (72 ppp = referencia) y el usuario puede agrandar o achicar todo el motivo.
  const sc = mk('div', 'sec'), info = docInfo(); host.appendChild(sc);
  slider(sc, 'Escala', 100, 500, 50, () => scalePct, v => { scalePct = v; }, '%');
  // Grilla de estilos por grupo
  for (const [gname, ids] of schema.groups) {
    // Grupos plegables: «Formas básicas» arranca abierto; el resto se abre tocando el título (se recuerda).
    const open = GOPEN[gname] ?? gname === 'Formas básicas';
    const s = section(host, gname), g = mk('div', 'grid'), title = s.querySelector('.sec-title');
    const arrow = document.createElement('img'); arrow.className = 'gchev'; arrow.src = open ? 'icons/chev-d.png' : 'icons/chev-r.png'; title.insertBefore(arrow, title.firstChild); title.classList.add('gtitle');
    if (!open && ids.includes(l.style)) title.appendChild(mk('span', 'gsel', t(BY(l.style).name)));
    title.addEventListener('click', () => { GOPEN[gname] = !open; save(); build(); });
    if (!open) continue;
    for (const id of ids) { const st = BY(id); if (st) g.appendChild(styleTile(st, l.style === id, () => { l.style = id; changed(true); })); }
    if (gname === 'Texturas' && BY(l.style) && BY(l.style).hidden) g.appendChild(styleTile(BY(l.style), true, () => {}));
    s.appendChild(g);
  }
  {
    const gname = 'Personalizado', open = GOPEN[gname] ?? false, srcs = schema.styles.filter(x => x.source && !x.hidden);
    const s2 = section(host, gname), g2 = mk('div', 'grid src'), title = s2.querySelector('.sec-title');
    const arrow = document.createElement('img'); arrow.className = 'gchev'; arrow.src = open ? 'icons/chev-d.png' : 'icons/chev-r.png'; title.insertBefore(arrow, title.firstChild); title.classList.add('gtitle');
    if (!open && srcs.some(x => x.id === l.style)) title.appendChild(mk('span', 'gsel', t(BY(l.style).name)));
    title.addEventListener('click', () => { GOPEN[gname] = !open; save(); build(); });
    if (open) { for (const st of srcs) g2.appendChild(styleTile(st, l.style === st.id, () => { l.style = st.id; changed(true); }, true)); s2.appendChild(g2); }
  }

  // Ajustes del estilo
  const p = P(), st = BY(l.style);
  const ps = section(host, t('Ajustes') + ' · ' + t(st.name), [
    smallBtn('Al azar', () => post({ type: 'randomizeStyle', state: S, li: 0 })),
    smallBtn('Restaurar', () => { l.params[l.style] = defaultsOf(l.style); changed(true); }),
  ]);
  if (l.style === 'image') {
    const row = mk('div', 'row');
    row.appendChild(smallBtn(imageName ? 'Cambiar imagen…' : 'Cargar imagen…', FREE ? () => proOnly(t('Cargar imagen…').replace('…', '')) : loadImage));
    if (imageName) row.appendChild(mk('span', 'hint', imageName));
    ps.appendChild(row);
  }
  if (l.style === 'clipart') buildEmoji(ps, p);
  const fontParams = l.style === 'text' || l.style === 'onomato';
  if (fontParams) buildFonts(ps, p, l.style);
  for (const q of st.params) {
    if (fontParams && (q.k === 'font' || q.k === 'fontCustom')) continue;   // las fuentes van en su propio bloque
    if (q.type === 'range') slider(ps, q.label, q.min, q.max, q.step, () => p[q.k], v => { p[q.k] = v; }, q.unit);
    else if (q.type === 'select') picker(ps, q.label, q.options, () => p[q.k], v => { p[q.k] = v; });
    else if (q.type === 'check') check(ps, q.label, () => p[q.k], v => { p[q.k] = v; });
    else if (q.type === 'text') textfield(ps, q.label, () => p[q.k], v => { p[q.k] = v; });
  }

  // Deformar
  const df = section(host, 'Deformar', [smallBtn('Restaurar', () => { l.warp = 0; l.warpScale = 3; l.rough = 0; changed(true); })]);
  slider(df, 'Fuerza', 0, 40, 0.5, () => l.warp, v => { l.warp = v; }, 'px');
  slider(df, 'Onda', 1, 16, 1, () => l.warpScale, v => { l.warpScale = v; });
  slider(df, 'Borde', 0, 100, 1, () => l.rough, v => { l.rough = v; }, '%');

  // Color: la capa guarda sus colores. «Aplicar colores» le pasa los de Photoshop (frontal = tinta, fondo = fondo);
  // el botón de random sortea una paleta según las etiquetas de Color de la pestaña Random.
  const cs = section(host, 'Color'), cr = mk('div', 'row colrow');
  // Orden: casilla Fondo a la izquierda, Aplicar colores al centro y colores al azar a la derecha.
  const cl = mk('div', 'colside'), crr = mk('div', 'colside colright');
  check(cl, 'Fondo', () => S.bgOn !== false, v => { S.bgOn = v; });
  cr.appendChild(cl);
  const pair = mk('div', 'pspair'), sb = mk('div', 'pssw psbg'), sf2 = mk('div', 'pssw psfg');
  sb.id = 'swBg'; sf2.id = 'swFg'; sb.style.backgroundColor = bg; sf2.style.backgroundColor = fg;
  pair.appendChild(sb); pair.appendChild(sf2);
  const ab = mk('div', 'ibtn colbtn'); ab.appendChild(pair); ab.appendChild(mk('span', null, t('Aplicar colores')));
  ab.setAttribute('title', LANG === 'es' ? 'Tinta = color frontal, fondo = color de fondo de Photoshop' : 'Ink = foreground, background = Photoshop background color');
  ab.addEventListener('click', () => { S.inkCol = fg; S.bgCol = bg; save(); requestRender(true); });
  cr.appendChild(ab);
  const rc = mk('div', 'ibtn colbtn ionly'), rci = document.createElement('img'); rci.className = 'ico'; rci.src = 'icons/shuffle.png'; rc.appendChild(rci);
  rc.setAttribute('title', LANG === 'es' ? 'Colores al azar' : 'Random colors');
  rc.addEventListener('click', () => { const was = RND.color; RND.color = true; const c = randomColors(); RND.color = was; S.inkCol = c.i1; S.bgCol = c.bg; save(); keepColsOnce = true; requestRender(true); });
  crr.appendChild(rc); cr.appendChild(crr);
  cs.appendChild(cr);
}

// Emojis: categoría + grilla; cada toque suma o saca ese emoji.
let emojiCat = null;
function splitShapes(str) {
  const all = schema.clipCats.flatMap(c => c[1]).sort((a, b) => b.length - a.length), out = [];
  let s = String(str || '').replace(/\s+/g, '');
  while (s.length) { const hit = all.find(e => s.startsWith(e)); if (hit) { out.push(hit); s = s.slice(hit.length); } else { const ch = Array.from(s)[0]; out.push(ch); s = s.slice(ch.length); } }
  return out;
}
function buildEmoji(host, p) {
  if (!emojiCat) emojiCat = schema.clipCats[3] ? schema.clipCats[3][0] : schema.clipCats[0][0];
  picker(host, 'Categoría', schema.clipCats.map(c => [c[0], c[0]]), () => emojiCat, v => { emojiCat = v; }, true);
  const chosen = splitShapes(p.shapes), wrap = mk('div', 'emo-wrap'), g = mk('div', 'grid');
  for (const e of (schema.clipCats.find(c => c[0] === emojiCat) || schema.clipCats[0])[1]) {
    const b = mk('div', 'emo' + (chosen.includes(e) ? ' on' : ''), e);
    b.addEventListener('click', () => { const cur = splitShapes(p.shapes); p.shapes = (cur.includes(e) ? cur.filter(x => x !== e) : [...cur, e]).join(''); changed(true); });
    g.appendChild(b);
  }
  wrap.appendChild(g); host.appendChild(wrap);
}

// Fuentes: las de Photoshop (incluye Adobe Fonts activadas) o la lista de Google Fonts.
function families() {
  if (fontFamilies) return fontFamilies;
  try { fontFamilies = [...new Set(app.fonts.map(f => f.family))].filter(Boolean).sort((a, b) => a.localeCompare(b)); }
  catch (e) { fontFamilies = []; }
  return fontFamilies;
}
function buildFonts(host, p, styleId) {
  const key = styleId === 'text' ? 'fontCustom' : 'font';
  picker(host, 'Origen', [['system', 'Photoshop (incluye Adobe Fonts)'], ['google', 'Google Fonts']], () => fontSource, v => {
    fontSource = v; post({ type: 'fonts', source: v });
    if (v === 'google' && styleId === 'text') p.fontCustom = '';
  }, true);
  if (fontSource === 'google') {
    const opts = styleId === 'text' ? schema.fonts.map(f => [f, f]) : BY(styleId).params.find(q => q.k === 'font').options;
    picker(host, 'Fuentes', opts, () => p.font, v => { p.font = v; });
    return;
  }
  const current = p[key] || p.font || '';
  const w = mk('div', 'ctl'); w.appendChild(mk('div', 'lbl', t('Fuentes') + (current ? ' · ' + current : '')));
  const f = document.createElement('sp-textfield'); f.setAttribute('size', 's'); f.setAttribute('placeholder', t('Buscar fuente…'));
  const list = mk('div', 'fontlist');
  const fill = q => {
    list.innerHTML = '';
    const fams = families(), qq = String(q || '').toLowerCase();
    fams.filter(x => !qq || x.toLowerCase().indexOf(qq) >= 0).slice(0, 60).forEach(name => {
      const d = mk('div', name === current ? 'on' : '', name);
      d.addEventListener('click', () => { p[key] = name; if (key === 'fontCustom') p.font = p.font || name; changed(true); });
      list.appendChild(d);
    });
  };
  f.addEventListener('input', e => fill(e.target.value));
  w.appendChild(f); w.appendChild(list); host.appendChild(w);
  setTimeout(() => fill(''), 0);
}

// Imagen propia: se elige con el diálogo de Photoshop y se le pasa al motor.
async function loadImage() {
  try {
    const fs = uxp.storage.localFileSystem;
    const file = await fs.getFileForOpening({ types: ['png', 'jpg', 'jpeg', 'webp', 'gif'] });
    if (!file) return;
    const buf = await file.read({ format: uxp.storage.formats.binary });
    const ext = String(file.name.split('.').pop() || 'png').toLowerCase(), mime = ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
    status(LANG === 'es' ? 'Cargando imagen…' : 'Loading image…');
    post({ type: 'image', li: 0, name: file.name, dataURL: `data:${mime};base64,` + encode(new Uint8Array(buf)) });
  } catch (e) { status((e && e.message) || String(e), true); }
}

// ---------- 3D: mapas para texturizar ----------
const MAPS = [
  ['basecolor', 'Color base', 'basecolor'], ['height', 'Altura', 'height'], ['normal', 'Normal', 'normal'],
  ['roughness', 'Rugosidad', 'roughness'], ['metallic', 'Metálico', 'metallic'], ['ao', 'Oclusión ambiental', 'ao'],
];
function ensureMaps() {
  const d = { sel: { basecolor: true, height: true, normal: true, roughness: true, metallic: false, ao: true },
    height: { invert: false, blur: 1, contrast: 50 }, normal: { strength: 50, format: 'gl', blur: 0 },
    roughness: { min: 30, max: 80, invert: false }, metallic: { mode: 'none', value: 100 }, ao: { strength: 60, radius: 6 }, name: 'ezPatterns' };
  S.maps = S.maps || {};
  for (const k in d) S.maps[k] = typeof d[k] === 'object' ? Object.assign({}, d[k], S.maps[k] || {}) : (S.maps[k] ?? d[k]);
}
// Los radios en px se escalan igual que la textura (resolución y escala).
function mapsCfg() {
  const info = docInfo(), f = info ? scaleFactor(info) : 1, c = JSON.parse(JSON.stringify(S.maps));
  c.height.blur = Math.round(c.height.blur * f); c.normal.blur = Math.round(c.normal.blur * f); c.ao.radius = Math.max(1, Math.round(c.ao.radius * f));
  return c;
}
let previews = {}, mapTimer = null, mapReq = 0, viewMap = null, viewReq = 0;
function requestMapPreviews() { clearTimeout(mapTimer); mapTimer = setTimeout(() => post({ type: 'mapsPreview', id: ++mapReq, cfg: mapsCfg(), dim: FREE }), 200); }
function onMapPreviews(m) {
  if (m.id !== mapReq) return;
  previews = m.previews || {};
  for (const [id] of MAPS) { const im = $('mt-' + id); if (im && previews[id]) im.src = previews[id]; }
}
const mapChanged = () => { save(); requestMapPreviews(); if (viewMap) requestViewMap(); };
// Mapa elegido: se muestra en el lienzo mientras está elegido (y la pestaña 3D abierta).
function requestViewMap() { clearTimeout(viewTimer); viewTimer = setTimeout(() => post({ type: 'mapTile', id: ++viewReq, which: viewMap, cfg: mapsCfg() }), 220); }
let viewTimer = null;
function setViewMap(id) {
  if (FREE && id && id !== 'basecolor') { proOnly(LANG === 'es' ? 'Ver el mapa en el lienzo' : 'Show the map on the canvas'); return; }
  viewMap = viewMap === id || id === 'basecolor' ? null : id;
  for (const [mid] of MAPS) { const sec = $('ms-' + mid); if (sec) sec.className = 'sec' + (viewMap === mid ? ' mapsel' : ''); }
  if (viewMap) { status(LANG === 'es' ? 'Mostrando el mapa en el lienzo.' : 'Showing the map on the canvas.'); requestViewMap(); }
  else removeMapLayer();
}
function mapSection(host, id, name, settings) {
  const s = mk('div', 'sec' + (viewMap === id ? ' mapsel' : '')), h = mk('div', 'sec-title'); s.id = 'ms-' + id;
  const c = document.createElement('sp-checkbox'); c.setAttribute('size', 's'); if (S.maps.sel[id]) c.setAttribute('checked', '');
  c.addEventListener('change', e => { S.maps.sel[id] = !!e.target.checked; save(); });
  h.appendChild(c); h.appendChild(mk('span', null, t(name))); h.appendChild(mk('span', 'line'));
  h.appendChild(smallBtn(FREE ? 'Exportar · Pro' : 'Exportar', () => exportMaps([id], false)));
  s.appendChild(h);
  const row = mk('div', 'map'), im = document.createElement('img'); im.id = 'mt-' + id; if (previews[id]) im.src = previews[id];
  // Free: la vista previa se ve en el panel, pero no se pasa al lienzo (desde ahí se podría guardar).
  const lockedMap = FREE && id !== 'basecolor';
  im.setAttribute('title', lockedMap ? (LANG === 'es' ? 'Ver en el lienzo · Pro' : 'Show on canvas · Pro') : (LANG === 'es' ? 'Ver en el lienzo' : 'Show on canvas'));
  im.addEventListener('click', () => lockedMap ? proOnly(LANG === 'es' ? 'Ver el mapa en el lienzo' : 'Show the map on the canvas') : setViewMap(id));
  const opts = mk('div', 'opts');
  if (lockedMap) { const box = mk('div', 'mapbox'), lk = document.createElement('img'); lk.className = 'maplock'; lk.src = 'icons/lock.png'; box.appendChild(im); box.appendChild(lk); row.appendChild(box); }
  else row.appendChild(im);
  row.appendChild(opts); s.appendChild(row);
  if (settings) settings(opts);
  host.appendChild(s);
}
// Controles de 3D: como los genéricos, pero sin regenerar la textura (solo las miniaturas de los mapas).
const mslider = (host, label, min, max, step, get, set, unit = '') => slider(host, label, min, max, step, get, set, unit, mapChanged);
const mcheck = (host, label, get, set) => check(host, label, get, set, false, mapChanged);
const mpicker = (host, label, options, get, set) => picker(host, label, options, get, set, false, mapChanged);
function build3d(host) {
  ensureMaps(); const M = S.maps;
  if (!srcLoaded) refresh3d(50);
  // Exportación general
  // Título «Exportar» con «Actualizar» (vuelve a leer el lienzo) a la derecha; Nombre en una línea; Elegir carpeta (izq.) y Exportar seleccionados (der.).
  const rb = smallBtn('Actualizar', () => refresh3d(0)); rb.setAttribute('title', LANG === 'es' ? 'Volver a leer el lienzo para actualizar los mapas' : 'Read the canvas again to refresh the maps');
  const ex = section(host, 'Exportar', [rb]);
  const nf = mk('div', 'row namerow'); nf.appendChild(mk('span', 'lbl nlbl', t('Nombre')));
  const nfi = document.createElement('sp-textfield'); nfi.setAttribute('size', 's'); nfi.setAttribute('value', M.name); nfi.className = 'grow';
  nfi.addEventListener('input', e => { M.name = e.target.value.trim() || 'ezPatterns'; save(); }); nf.appendChild(nfi); ex.appendChild(nf);
  let folderName = ''; try { folderName = localStorage.getItem('ezps.folderName') || ''; } catch (e) {}
  const fr = mk('div', 'row exprow');
  const ib = (label, icon, cls) => { const b = mk('div', 'ibtn' + (cls ? ' ' + cls : '')), im = document.createElement('img'); im.className = 'ico'; im.src = 'icons/' + icon; b.appendChild(im); b.appendChild(mk('span', null, label)); return b; };
  const cf = ib(t('Elegir carpeta…'), 'folder.png'); cf.addEventListener('click', async () => { if (await pickFolder(true)) build(); });
  if (folderName) cf.setAttribute('title', folderName);
  fr.appendChild(cf); fr.appendChild(mk('span', 'grow'));
  const go = ib(t('Exportar seleccionados') + (FREE ? ' · Pro' : ''), FREE ? 'lock.png' : 'export-w.png', 'primary');
  go.addEventListener('click', () => { const ids = MAPS.map(x => x[0]).filter(id => M.sel[id]); if (ids.length) exportMaps(ids, true); else status(LANG === 'es' ? 'Marcá al menos un mapa.' : 'Select at least one map.', true); });
  fr.appendChild(go); ex.appendChild(fr);
  // Separador: lo de arriba es cómo se exporta; lo de abajo, qué mapas salen.
  section(host, 'Mapas');
  mapSection(host, 'basecolor', 'Color base');
  mapSection(host, 'height', 'Altura', o => {
    mcheck(o, 'Invertir', () => M.height.invert, v => { M.height.invert = v; });
    mslider(o, 'Suavizado', 0, 8, 1, () => M.height.blur, v => { M.height.blur = v; }, 'px');
    mslider(o, 'Contraste', 0, 100, 1, () => M.height.contrast, v => { M.height.contrast = v; }, '%');
  });
  mapSection(host, 'normal', 'Normal', o => {
    mslider(o, 'Intensidad', 1, 100, 1, () => M.normal.strength, v => { M.normal.strength = v; }, '%');
    mslider(o, 'Suavizado', 0, 8, 1, () => M.normal.blur, v => { M.normal.blur = v; }, 'px');
    mpicker(o, 'Formato', [['gl', 'OpenGL (Blender, Substance)'], ['dx', 'DirectX (Unreal, 3ds Max)']], () => M.normal.format, v => { M.normal.format = v; });
  });
  mapSection(host, 'roughness', 'Rugosidad', o => {
    mslider(o, 'Mínimo', 0, 100, 1, () => M.roughness.min, v => { M.roughness.min = v; }, '%');
    mslider(o, 'Máximo', 0, 100, 1, () => M.roughness.max, v => { M.roughness.max = v; }, '%');
    mcheck(o, 'Invertir', () => M.roughness.invert, v => { M.roughness.invert = v; });
  });
  mapSection(host, 'metallic', 'Metálico', o => {
    mpicker(o, null, [['none', 'Ninguno'], ['ink', 'En la tinta'], ['all', 'Todo']], () => M.metallic.mode, v => { M.metallic.mode = v; });
    mslider(o, 'Valor', 0, 100, 1, () => M.metallic.value, v => { M.metallic.value = v; }, '%');
  });
  mapSection(host, 'ao', 'Oclusión ambiental', o => {
    mslider(o, 'Intensidad', 0, 100, 1, () => M.ao.strength, v => { M.ao.strength = v; }, '%');
    mslider(o, 'Radio', 1, 32, 1, () => M.ao.radius, v => { M.ao.radius = v; }, 'px');
  });
  void nf;
  requestMapPreviews();
}
// Carpeta de exportación: se recuerda entre sesiones.
async function pickFolder(ask) {
  const fs = uxp.storage.localFileSystem;
  if (!ask) { try { const tok = localStorage.getItem('ezps.folder'); if (tok) return await fs.getEntryForPersistentToken(tok); } catch (e) {} }
  const f = await fs.getFolder();
  if (f) { try { localStorage.setItem('ezps.folder', await fs.createPersistentToken(f)); localStorage.setItem('ezps.folderName', f.nativePath || f.name); } catch (e) {} }
  return f;
}
let exportReq = 0, exportMode = null;
function exportMaps(ids, toFolder) {
  if (FREE) { proOnly(LANG === 'es' ? 'Exportar mapas 3D' : 'Export 3D maps'); return; }
  const info = docInfo();
  if (!info || !schema) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
  const st = JSON.parse(JSON.stringify(S)); st.layer2On = false; st.layer3On = false; if (st.fx) st.fx.nm = 0; st.layers[0].ink = layerInk(); st.bg = layerBg(); st.bgAlpha = S.bgOn === false ? 0 : 100; st.layers[0].inkOff = false;
  scaleState(st, scaleFactor(info));
  exportMode = { id: ++exportReq, toFolder, ids };
  status(LANG === 'es' ? 'Leyendo el lienzo…' : 'Reading the canvas…');
  const id = exportReq;
  readComposite().catch(() => false).then(ok => {
    status(LANG === 'es' ? 'Generando mapas…' : 'Generating maps…');
    post({ type: 'mapsExport', id, state: st, N: info.N, cfg: mapsCfg(), which: ids, useSource: !!ok });
  });
}
async function onMapsExport(m) {
  if (!exportMode || m.id !== exportMode.id) return;
  const { toFolder, ids } = exportMode; exportMode = null;
  const fs = uxp.storage.localFileSystem, bin = uxp.storage.formats.binary, base = (S.maps.name || 'ezPatterns').replace(/[\\/:*?"<>|]+/g, '-');
  let suf = '';
  const fname = id => `${base}${suf}_${MAPS.find(x => x[0] === id)[2]}.png`;
  const exists = async (folder, name) => { try { await folder.getEntry(name); return true; } catch (e) { return false; } };
  try {
    if (toFolder) {
      const folder = await pickFolder(false); if (!folder) { status(LANG === 'es' ? 'Exportación cancelada.' : 'Export cancelled.'); return; }
      // Si ya hay archivos con ese nombre, no se pisan: el juego entero lleva _001, _002…
      for (let n = 0; n < 1000; n++) {
        suf = n ? '_' + String(n).padStart(3, '0') : '';
        let taken = false; for (const id of ids) if (await exists(folder, fname(id))) { taken = true; break; }
        if (!taken) break;
      }
      for (const id of ids) { const file = await folder.createFile(fname(id), { overwrite: true }); await file.write(decode(m.files[id]).buffer, { format: bin }); }
      status((LANG === 'es' ? `Exportados ${ids.length} mapas de ${m.n} px en ` : `Exported ${ids.length} maps (${m.n} px) to `) + (folder.nativePath || folder.name));
    } else {
      const id = ids[0], file = await fs.getFileForSaving(fname(id), { types: ['png'] });
      if (!file) { status(LANG === 'es' ? 'Exportación cancelada.' : 'Export cancelled.'); return; }
      await file.write(decode(m.files[id]).buffer, { format: bin });
      status((LANG === 'es' ? 'Guardado: ' : 'Saved: ') + file.name);
    }
  } catch (e) { status((e && e.message) || String(e), true); }
}


// ---------- Random ----------
// ×1: estilo al azar en la capa elegida (sin tocar su modo de fusión). ×3: tres capas al azar en una carpeta,
// la primera en modo normal con fondo y las otras solo tinta con un modo de fusión al azar, como el Random de la web.
const RGROUP_RX = /^ezPatterns random(\s|$)/i;
const RBLEND = ['MULTIPLY', 'SCREEN', 'OVERLAY', 'SOFTLIGHT', 'DARKEN', 'LIGHTEN', 'COLORBURN', 'LINEARBURN', 'HARDLIGHT', 'DIFFERENCE'];
const rr = Math.random, rpick = a => a[Math.floor(rr() * a.length)];
async function setPSColors(ink, back) {
  await core.executeAsModal(async () => {
    const f = new app.SolidColor(); f.rgb.hexValue = ink.replace('#', ''); app.foregroundColor = f;
    const b = new app.SolidColor(); b.rgb.hexValue = back.replace('#', ''); app.backgroundColor = b;
  }, { commandName: LANG === 'es' ? 'ezPatterns · colores' : 'ezPatterns · colors' });
  fg = ink; bg = back; sendThumbColors && thumbColors && sendThumbColors();
}
function randomState(base) {
  const st = JSON.parse(JSON.stringify(base)), L = st.layers[0];
  const procedural = schema.styles.filter(s => !s.source && !s.hidden && styleOK(s.id));
  L.style = rpick(procedural).id; L.seed = 1 + Math.floor(rr() * 999998);
  const p = L.params[L.style] = {};
  for (const q of BY(L.style).params) {
    if (q.type === 'range') { const v = q.def + (rr() - 0.5) * (q.max - q.min) * 0.6; p[q.k] = Math.min(q.max, Math.max(q.min, Math.round(v / q.step) * q.step)); }
    else if (q.type === 'select') p[q.k] = rpick(q.options)[0];
    else if (q.type === 'check') p[q.k] = rr() < 0.3 ? !q.def : q.def;
    else p[q.k] = q.def;
  }
  const wt = new Set(RND.warpTags || []);
  if (RND.warp) {
    if (wt.has('warp')) L.warp = rr() < 0.4 ? 0 : Math.round(rr() * 16);
    if (wt.has('warpScale')) L.warpScale = 1 + Math.floor(rr() * 8);
    if (wt.has('rough')) L.rough = Math.round(rr() * 50);
  }
  const ft = (RND.fxTags || []).slice();
  // Con «Filtros» apagado en Random, el resultado sale sin filtros (no hereda los de la pestaña Filtros).
  if (!RND.fx || !ft.length) st.fxOn = false;
  if (RND.fx && ft.length) {
    const F = st.fx = Object.assign({}, schema.fx || {}, st.fx || {}); st.fxOn = true;
    // Cada filtro elegido tiene chance de salir (al menos uno sale siempre); los no elegidos quedan como estaban.
    const on = new Set(ft.filter(() => rr() < 0.45)); if (!on.size) on.add(rpick(ft));
    // Los filtros que no están marcados en Random se apagan: el resultado lleva solo los elegidos.
    const OFF = { blur: { blur: 0 }, paint: { paint: 0, brush: 0, canvas: 0 }, bleed: { bleed: 0 }, grain: { grain: 0 }, noise: { noise: 0 }, pixel: { pixel: 1 }, ht: { ht: 0 }, posterize: { posterize: 1 } };
    for (const [k] of FX_TAGS) if (!ft.includes(k)) Object.assign(F, OFF[k]);
    const ri = (a, b) => a + Math.round(rr() * (b - a));
    for (const k of ft) {
      const y = on.has(k);
      if (k === 'blur') F.blur = y ? ri(1, 3) : 0;
      else if (k === 'paint') { F.paint = y ? ri(10, 60) : 0; F.brush = y ? ri(0, 60) : 0; F.canvas = y ? ri(0, 50) : 0; }
      else if (k === 'bleed') { F.bleed = y ? ri(1, 6) : 0; F.bleedAngle = ri(0, 71) * 5; }
      else if (k === 'grain') { F.grain = y ? ri(5, 40) : 0; F.grainSize = ri(1, 3); }
      else if (k === 'noise') { F.noise = y ? ri(5, 30) : 0; F.noiseColor = rr() < 0.3; }
      else if (k === 'pixel') F.pixel = y ? ri(2, 8) : 1;
      else if (k === 'ht') { F.ht = y ? ri(3, 10) : 0; F.htMode = rpick(['mono', 'cmy', 'cmyk']); F.htShape = rpick(['dot', 'line']); }
      else if (k === 'posterize') F.posterize = y ? ri(3, 6) : 1;
    }
  }
  return st;
}
// Colores al azar según el tipo de armonía elegido (si hay varios, se sortea uno).
const hsl = (h, s, l) => {
  h = ((h % 360) + 360) % 360; s /= 100; l /= 100;
  const k = n => (n + h / 30) % 12, a = s * Math.min(l, 1 - l), f = n => l - a * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1));
  return '#' + [f(0), f(8), f(4)].map(v => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
};
function randomColors() {
  const tags = (RND.colorTags || []).filter(k => COLOR_TAGS.some(x => x[0] === k));
  if (!RND.color || !tags.length) return { bg: layerBg(), i1: layerInk(), i2: layerInk() };
  const ri = (a, b) => a + rr() * (b - a), h = ri(0, 360), dark = rr() < 0.25, L = (light, darkL) => (dark ? darkL : light);
  const k = rpick(tags);
  const warmH = () => (rr() < 0.75 ? ri(0, 55) : ri(330, 360)), coldH = () => ri(170, 260);
  switch (k) {
    case 'comp': return { bg: hsl(h, ri(15, 35), L(ri(88, 95), ri(8, 14))), i1: hsl(h, ri(55, 80), L(ri(30, 45), ri(60, 72))), i2: hsl(h + 180, ri(60, 85), ri(45, 58)) };
    case 'analog': return { bg: hsl(h, ri(20, 40), L(ri(88, 95), ri(8, 14))), i1: hsl(h + 30, ri(55, 80), L(ri(30, 45), ri(62, 75))), i2: hsl(h - 30, ri(55, 80), ri(45, 58)) };
    case 'mono': return { bg: hsl(h, ri(25, 45), L(ri(88, 94), ri(8, 14))), i1: hsl(h, ri(50, 70), L(ri(20, 32), ri(70, 82))), i2: hsl(h, ri(45, 65), ri(45, 58)) };
    case 'sepia': { const sh = ri(22, 38); return { bg: hsl(sh, ri(30, 45), L(ri(80, 90), ri(10, 16))), i1: hsl(sh, ri(35, 50), L(ri(18, 28), ri(72, 82))), i2: hsl(sh + 8, ri(40, 55), ri(38, 50)) }; }
    case 'gray': return { bg: hsl(0, 0, L(ri(85, 95), ri(6, 14))), i1: hsl(0, 0, L(ri(8, 22), ri(78, 92))), i2: hsl(0, 0, ri(40, 60)) };
    case 'bw': return dark ? { bg: '#000000', i1: '#ffffff', i2: '#ffffff' } : { bg: '#ffffff', i1: '#000000', i2: '#000000' };
    case 'warm': return { bg: hsl(warmH(), ri(35, 60), L(ri(86, 94), ri(10, 16))), i1: hsl(warmH(), ri(65, 90), L(ri(35, 50), ri(55, 68))), i2: hsl(warmH(), ri(70, 95), ri(50, 60)) };
    case 'cold': return { bg: hsl(coldH(), ri(25, 50), L(ri(86, 94), ri(8, 14))), i1: hsl(coldH(), ri(55, 85), L(ri(28, 42), ri(60, 72))), i2: hsl(coldH(), ri(55, 85), ri(45, 58)) };
    case 'hi': return { bg: hsl(h, ri(10, 30), L(ri(94, 98), ri(3, 7))), i1: hsl(h + ri(-20, 20), ri(70, 100), L(ri(10, 20), ri(85, 92))), i2: hsl(h + 180, ri(80, 100), L(ri(35, 45), ri(60, 70))) };
    case 'lo': { const bl = ri(55, 75); return { bg: hsl(h, ri(15, 35), bl), i1: hsl(h + ri(-15, 15), ri(20, 40), bl - ri(12, 20)), i2: hsl(h + ri(-25, 25), ri(20, 40), bl + ri(8, 14)) }; }
  }
  return { bg: layerBg(), i1: layerInk(), i2: layerInk() };
}
function renderOnce(st, ink, back, bgOn, info) {
  const s = JSON.parse(JSON.stringify(st)); s.layer2On = false; s.layer3On = false; if (s.fx) s.fx.nm = 0;
  s.layers[0].ink = ink; s.bg = back; s.bgAlpha = bgOn ? 100 : 0; s.layers[0].inkOff = false;
  scaleState(s, scaleFactor(info));
  const id = ++reqId;
  return new Promise((res, rej) => { tileWaiters[id] = res; setTimeout(() => { if (tileWaiters[id]) { delete tileWaiters[id]; rej(new Error('Sin respuesta del motor')); } }, 30000); post({ type: 'render', id, state: s, N: info.N }); });
}
async function randomX1() {
  if (!schema || !docInfo()) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
  const c = randomColors(), st = randomState(S); st.tab = S.tab;
  st.inkCol = c.i1; st.bgCol = c.bg;   // los colores van a la capa, no a los de Photoshop
  S = st; save(); keepColsOnce = true; requestRender(true); lastRandom = { kind: 'x1' };
  status(t('Al azar ×1') + ' · ' + t(BY(S.layers[0].style).name));
}
// Último Random aplicado: «Otra variación» rehace ese mismo resultado con otra semilla.
let lastRandom = null;   // { kind: 'x1' } | { kind: 'x3', plan, c }
async function randomX3() {
  const c = randomColors(), plan = [
    { st: randomState(S), ink: c.i1, bgOn: true, blend: 'NORMAL', opacity: 100 },
    // Capas 2 y 3: siempre con fondo, nunca en modo normal y con al menos 20 % de opacidad.
    { st: randomState(S), ink: c.i2, bgOn: true, blend: rpick(RBLEND), opacity: 40 + Math.round(rr() * 60) },
    { st: randomState(S), ink: rr() < 0.5 ? c.i1 : c.i2, bgOn: true, blend: rpick(RBLEND), opacity: 20 + Math.round(rr() * 80) },
  ];
  await applyX3(plan, c);
}
// Arma (o rehace) las 3 capas de un plan; se usa en Random ×3 y en «Otra variación» después de un ×3.
async function applyX3(plan, c) {
  const info = docInfo();
  if (!schema || !info) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
  if (info.big) { status(LANG === 'es' ? 'Al azar ×3 no está disponible en lienzos grandes (más de 4096 × 4096 px).' : 'Random ×3 is not available on large canvases.', true); return; }
  status(LANG === 'es' ? 'Generando 3 capas…' : 'Generating 3 layers…');
  lastRandom = { kind: 'x3', c, plan: plan.map(p => ({ st: JSON.parse(JSON.stringify(p.st)), ink: p.ink, bgOn: p.bgOn, blend: p.blend, opacity: p.opacity })) };
  try {
    for (const p of plan) { p.st.bgOn = p.bgOn; p.st.inkCol = p.ink; p.st.bgCol = c.bg; p.tile = await renderOnce(p.st, p.ink, c.bg, p.bgOn, info); }
    let keepLayer = null;
    await core.executeAsModal(async (ctx) => {
      const { doc, W, H } = docInfo();
      await withHistory(ctx, doc, 'ezPatterns · Al azar ×3', async () => {
      await unisolate(doc);
      // Si estás dentro de una carpeta de Random ×3 (o la tenés elegida), se regeneran sus capas en vez de crear otra.
      const a = activeLayer(doc), isRG = l => !!l && !!l.layers && RGROUP_RX.test(String(l.name || ''));
      // Objeto inteligente: si el elegido ya es uno de Random, se arma uno nuevo encima y se borra el viejo (no se abre nada).
      const isSO = l => !!l && /smart/i.test(String(l.kind || '')) && RGROUP_RX.test(String(l.name || ''));
      const oldSO = RND.smart && isSO(a) ? a : null;
      let group = RND.smart ? null : (isRG(a) ? a : (a && isEzLayer(a) && isRG(a.parent) ? a.parent : null));
      let olds = [];
      if (group) { olds = group.layers.filter(l => isEzLayer(l) && isPixelLayer(l) && !(l.layers && l.layers.length)).reverse(); if (isEzLayer(a) && !isRG(a)) keepLayer = a.id; }
      else {
        let n = 1, gname = 'ezPatterns random'; while (findLayer(doc.layers, l => l.name === gname)) gname = 'ezPatterns random ' + (++n);
        group = await doc.createLayerGroup({ name: gname });
      }
      for (let i = 0; i < plan.length; i++) {
        const p = plan[i];
        let layer = olds[i];
        if (!layer) { const name = newEzName(doc); layer = doc.createPixelLayer ? await doc.createPixelLayer({ name }) : await doc.createLayer({ name }); try { layer.move(group, constants.ElementPlacement.PLACEINSIDE); } catch (e) {} }
        const img = await imaging.createImageDataFromBuffer(tileTo(decode(p.tile.b64), p.tile.n, W, H, 4), { width: W, height: H, components: 4, colorSpace: 'RGB' });
        try { await imaging.putPixels({ documentID: doc.id, layerID: layer.id, imageData: img, replace: true, commandName: 'ezPatterns' }); } finally { img.dispose(); }
        try { layer.blendMode = constants.BlendMode[p.blend]; } catch (e) {}
        try { layer.opacity = p.opacity; } catch (e) {}
        rememberLayer(doc, layer, p.st, p.ink, c.bg);
        p.layer = layer;
      }
      if (RND.smart) {
        // Se convierte la carpeta en un objeto inteligente y, si había uno de Random elegido, este ocupa su lugar.
        const name = oldSO ? oldSO.name : group.name;
        await action.batchPlay([{ _obj: 'select', _target: [{ _ref: 'layer', _id: group.id }], makeVisible: false }, { _obj: 'newPlacedLayer' }], {});
        const so = activeLayer(doc);
        if (oldSO) { try { await oldSO.delete(); } catch (e) {} }
        try { so.name = name; } catch (e) {}
        lastActiveKey = so ? lkey(doc, so) : null; keepLayer = -1;
        return;
      }
      if (!keepLayer) { try { doc.activeLayers.forEach(l => { l.selected = false; }); plan[2].layer.selected = true; } catch (e) {} keepLayer = plan[2].layer.id; }
      const k = plan.find(p => p.layer.id === keepLayer); if (k) lastActiveKey = lkey(doc, k.layer);
      });
      lastHist = null;
    }, { commandName: LANG === 'es' ? 'ezPatterns · Al azar ×3' : 'ezPatterns · Random ×3' });
    // El panel queda con la última capa (la de arriba) y sus colores.
    const last = plan.find(p => p.layer && p.layer.id === keepLayer) || plan[2]; const tab = S.tab; S = JSON.parse(JSON.stringify(last.st)); S.tab = tab; save();
    if (S.tab === '3d') refresh3d();
    if (RND.smart) { status((LANG === 'es' ? 'Listo · objeto inteligente con: ' : 'Done · smart object with: ') + plan.map(p => t(BY(p.st.layers[0].style).name)).join(' + ')); return; }
    status(LANG === 'es' ? 'Listo · 3 capas: ' + plan.map(p => t(BY(p.st.layers[0].style).name)).join(' + ') : 'Done · 3 layers: ' + plan.map(p => t(BY(p.st.layers[0].style).name)).join(' + '));
  } catch (e) { status((e && e.message) || String(e), true); console.error(e); }
}
function buildRandom(host) {
  const s = section(host, 'Al azar');
  // Cada grupo: casilla (lo activa) y debajo sus etiquetas; una etiqueta marcada se ve rellena.
  const group = (label, k, tagsKey, list) => {
    const head = mk('div', 'row taghead'); s.appendChild(head);
    check(head, label, () => RND[k], v => { RND[k] = v; save(); wrap.className = 'tags' + (v ? '' : ' off'); head.className = 'row taghead' + (v ? '' : ' off'); }, false, () => {});
    if (!RND[k]) head.className = 'row taghead off';
    head.appendChild(mk('span', 'grow'));
    const setAll = on => { RND[tagsKey] = on ? list.map(x => x[0]) : []; save(); wrap.querySelectorAll('.tag').forEach(tg => { tg.className = 'tag' + (on ? ' on' : ''); }); };
    const lk = (txt, on) => { const a = mk('span', 'taglink', t(txt)); a.addEventListener('click', () => { if (RND[k]) setAll(on); }); head.appendChild(a); };
    lk('Todo', true); lk('Limpiar', false);
    const wrap = mk('div', 'tags' + (RND[k] ? '' : ' off'));
    for (const [id, name] of list) {
      const tg = mk('div', 'tag' + (RND[tagsKey].includes(id) ? ' on' : ''), t(name));
      tg.addEventListener('click', () => {
        if (!RND[k]) return;   // grupo apagado: las etiquetas no se tocan
        const a = RND[tagsKey], i = a.indexOf(id);
        if (i >= 0) a.splice(i, 1); else a.push(id);
        tg.className = 'tag' + (i >= 0 ? '' : ' on'); save();
      });
      wrap.appendChild(tg);
    }
    s.appendChild(wrap);
  };
  group('Color', 'color', 'colorTags', COLOR_TAGS);
  group('Deformar', 'warp', 'warpTags', WARP_TAGS);
  group('Filtros', 'fx', 'fxTags', FX_TAGS);
  // Random ×3 como objeto inteligente (una sola capa) o como carpeta con 3 capas editables: casilla en el título.
  const sc = document.createElement('sp-checkbox'); sc.setAttribute('size', 's'); sc.textContent = t('Como objeto inteligente'); if (RND.smart) sc.setAttribute('checked', '');
  sc.addEventListener('change', e => { RND.smart = !!e.target.checked; save(); });
  const so = section(host, 'Al azar ×3', [sc]); so.classList.add('rnd3');
  const btns = mk('div', 'cfg-btns rnd-btns');
  const bt = (label, fn) => { const b = mk('div', 'ibtn'), im = document.createElement('img'); im.className = 'ico'; im.src = 'icons/shuffle.png'; b.appendChild(im); const lb = t(label), sp = lb.lastIndexOf(' '); b.appendChild(mk('span', 'rw', lb.slice(0, sp + 1))); b.appendChild(mk('span', null, lb.slice(sp + 1))); b.addEventListener('click', fn); btns.appendChild(b); };
  bt('Al azar ×1', randomX1); bt('Al azar ×3', FREE ? () => proOnly(t('Al azar ×3')) : randomX3);
  if (FREE) { const b3 = btns.children[1]; b3.classList.add('locked'); b3.querySelector('img').src = 'icons/lock.png'; b3.querySelector('img').classList.add('lockbtn'); sc.setAttribute('disabled', ''); }
  // Guardar motivo de lo que se ve (todas las capas), solo ícono.
  const sv = mk('div', 'ibtn ionly'), si = document.createElement('img'); si.className = 'ico'; si.src = 'icons/disk.png'; sv.appendChild(si);
  sv.setAttribute('title', LANG === 'es' ? 'Guardar motivo (lo que se ve en el lienzo)' : 'Save pattern (what you see on the canvas)');
  sv.addEventListener('click', saveVisiblePattern); btns.appendChild(sv);
  so.appendChild(btns);
  // Semilla (debajo de los botones): «Otra variación» rehace lo último aplicado con otra semilla, sin tocar estilo,
  // efectos, colores ni deformación. Después de un Random ×3, rehace las 3 capas.
  const l = L(), sr = mk('div', 'row seedrow');
  sr.appendChild(mk('span', 'lbl', t('Semilla')));
  const sf = document.createElement('sp-textfield'); sf.setAttribute('size', 's'); sf.setAttribute('value', String(l.seed)); sf.value = String(l.seed); sf.style.width = '68px';
  sf.addEventListener('change', e => { L().seed = Math.max(1, Math.min(999999, Math.round(+e.target.value) || 1)); lastRandom = { kind: 'x1' }; changed(); });
  sr.appendChild(sf);
  const rv = mk('div', 'ibtn colbtn'), ri = document.createElement('img'); ri.className = 'ico'; ri.src = 'icons/shuffle.png'; rv.appendChild(ri); rv.appendChild(mk('span', null, t('Otra variación')));
  rv.addEventListener('click', () => otherVariation(sf));
  sr.appendChild(rv); so.appendChild(sr);
}
function otherVariation(sf) {
  const ns = () => 1 + Math.floor(Math.random() * 999998);
  if (lastRandom && lastRandom.kind === 'x3' && !FREE) {
    const plan = lastRandom.plan.map(p => { const q = JSON.parse(JSON.stringify(p)); q.st.layers[0].seed = ns(); return q; });
    applyX3(plan, lastRandom.c);
    return;
  }
  L().seed = ns(); if (sf) { sf.value = String(L().seed); sf.setAttribute('value', String(L().seed)); }
  save(); keepColsOnce = true; requestRender(true);
}

// ---------- Configuración (ficha con la rueda dentada) ----------
// Tamaño del lienzo: redimensiona el documento (cuadrado) y vuelve a generar el motivo a ese tamaño.
async function resizeDoc(n) {
  const info = docInfo();
  if (!info) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
  if (info.W === n && info.H === n) return;
  try {
    await core.executeAsModal(async () => { await info.doc.resizeImage(n, n); }, { commandName: (LANG === 'es' ? 'ezPatterns · tamaño ' : 'ezPatterns · size ') + n });
    status((LANG === 'es' ? 'Lienzo: ' : 'Canvas: ') + n + ' × ' + n + ' px');
    if (S.tab === 'cfg') build();
    requestRender(true);
  } catch (e) { status((e && e.message) || String(e), true); }
}
let pvKey = '';
function updatePreviewWarn(force = true) {
  const el = $('pvwarn'); if (!el) return;
  const info = docInfo(), k = info ? info.W + 'x' + info.H : '';
  if (!force && k === pvKey) return; pvKey = k;
  el.innerHTML = ''; el.className = 'pvwarn';
  if (!info) { el.style.display = 'none'; return; }
  if (info.W !== info.H) {
    el.className = 'pvwarn warnbox'; el.style.display = '';
    el.appendChild(mk('div', null, LANG === 'es' ? `Para que la vista previa se vea sin cortes, el documento tiene que ser cuadrado (ahora mide ${info.W} × ${info.H} px).` : `For a seamless preview the document must be square (it is ${info.W} × ${info.H} px now).`));
    const n = FREE ? 1024 : 1024, b = mk('div', 'ibtn', LANG === 'es' ? `Redimensionar a ${n} × ${n} px` : `Resize to ${n} × ${n} px`);
    const row = mk('div', 'cfg-btns'); row.appendChild(b); el.appendChild(row);
    // Antes de redimensionar se confirma: al pasar a cuadrado, el documento se estira.
    b.addEventListener('click', () => {
      row.innerHTML = '';
      el.appendChild(mk('div', null, LANG === 'es' ? 'El contenido se va a estirar para quedar cuadrado. Se puede deshacer con Ctrl+Z.' : 'The content will be stretched to square. You can undo it with Ctrl+Z.'));
      const ok = mk('div', 'ibtn', LANG === 'es' ? 'Redimensionar' : 'Resize'), no = mk('div', 'ibtn', t('Cancelar'));
      ok.addEventListener('click', () => { pvKey = ''; resizeDoc(n); }); no.addEventListener('click', () => updatePreviewWarn(true));
      const r2 = mk('div', 'cfg-btns'); r2.appendChild(ok); r2.appendChild(no); el.appendChild(r2);
    });
  } else if (info.W < 256) {
    el.className = 'pvwarn hint pvsmall'; el.style.display = '';
    el.textContent = LANG === 'es' ? 'En documentos muy chicos algunos estilos no entran en el motivo; probá con 512 px o más.' : 'On very small documents some styles do not fit the tile; try 512 px or more.';
  } else el.style.display = 'none';
}
setInterval(() => { if (S && S.tab === 'cfg') updatePreviewWarn(false); }, 1000);
function buildCfg(host) {
  // Tamaño de las miniaturas de estilos: 4 pasos, con una flechita debajo del paso elegido.
  const ms = section(host, 'Miniaturas'), wrapS = mk('div', 'ctl tsz'), sl = document.createElement('sp-slider');
  sl.setAttribute('min', 1); sl.setAttribute('max', 4); sl.setAttribute('step', 1); sl.setAttribute('value', thumbSize);
  const marks = mk('div', 'tsmarks');
  const drawMarks = () => { marks.innerHTML = ''; for (let i = 1; i <= 4; i++) { const d = mk('div'); if (i === thumbSize) { const im = document.createElement('img'); im.src = 'icons/chev-u.png'; d.appendChild(im); } marks.appendChild(d); } };
  sl.addEventListener('input', e => { const v = Math.round(+e.target.value); if (v === thumbSize) return; thumbSize = v; save(); drawMarks(); fitBody(); });
  wrapS.appendChild(sl); wrapS.appendChild(marks); drawMarks(); ms.appendChild(wrapS);
  const lz = section(host, 'Redimensionar lienzo actual'), info0 = docInfo(), tags = mk('div', 'tags sizes');
  for (const n of [256, 512, 1024, 2048]) {
    const on = info0 && info0.W === n && info0.H === n, lockedN = FREE && n > FREE_MAX, tg = mk('div', 'tag' + (on ? ' on' : '') + (lockedN ? ' locked' : ''), n + 'px');
    tg.addEventListener('click', () => lockedN ? proOnly(n + ' px') : askResize(n));
    tags.appendChild(tg);
  }
  lz.appendChild(tags);
  // Aviso antes de redimensionar: qué va a pasar con este documento, y confirmar o cancelar.
  const warn = mk('div', 'warnbox'); warn.style.display = 'none'; lz.appendChild(warn);
  const askResize = n => {
    const info = docInfo();
    if (!info) { status(LANG === 'es' ? 'Abrí o creá un documento primero.' : 'Open or create a document first.', true); return; }
    if (info.W === n && info.H === n) return;
    const others = allLayers(info.doc.layers).filter(l => !(l.layers && l.layers.length) && !isEzLayer(l) && l.name !== MAP_LAYER).length;
    const lines = [LANG === 'es' ? `El documento pasa de ${info.W} × ${info.H} a ${n} × ${n} px.` : `The document goes from ${info.W} × ${info.H} to ${n} × ${n} px.`];
    if (info.W !== info.H) lines.push(LANG === 'es' ? 'No es cuadrado: se va a estirar para quedar cuadrado.' : 'It is not square: it will be stretched to square.');
    if (others) lines.push(LANG === 'es' ? `${others} capa${others > 1 ? 's' : ''} que no ${others > 1 ? 'son' : 'es'} de ezPatterns se ${others > 1 ? 'van' : 'va'} a reescalar y ${n < Math.max(info.W, info.H) ? 'puede perder detalle' : 'puede verse menos nítida'}.` : `${others} non-ezPatterns layer(s) will be resampled and may lose detail.`);
    lines.push(LANG === 'es' ? 'Se puede deshacer con Ctrl+Z.' : 'You can undo it with Ctrl+Z.');
    warn.innerHTML = '';
    for (const ln of lines) warn.appendChild(mk('div', null, ln));
    const row = mk('div', 'cfg-btns');
    const b1 = mk('div', 'ibtn', LANG === 'es' ? `Redimensionar a ${n} px` : `Resize to ${n} px`); b1.addEventListener('click', () => { warn.style.display = 'none'; resizeDoc(n); });
    const b2 = mk('div', 'ibtn', t('Cancelar')); b2.addEventListener('click', () => { warn.style.display = 'none'; });
    row.appendChild(b1); row.appendChild(b2); warn.appendChild(row);
    warn.style.display = '';
  };
  const s = section(host, 'Configuración');
  const item = (label, get, set, hint) => {
    const c = check(s, label, get, set, false, () => {});
    s.appendChild(mk('div', 'hint cfg-hint', hint));
    return c;
  };
  const p = item('Previsualizar', () => previewOn, v => setPreview(v), LANG === 'es' ? 'Activa Vista › Vista preliminar de motivo: el documento se ve repetido.' : 'Turns on View › Pattern Preview: the document is shown tiled.');
  p.id = 'preview';
  // Aviso de vista previa: documento no cuadrado (ámbar, con acceso a redimensionar) o muy chico (gris).
  const pw = mk('div', 'pvwarn'); pw.id = 'pvwarn'; s.appendChild(pw); updatePreviewWarn();
  const a = item('Ajustar a resolución', () => autoRes, v => setAutoRes(v), LANG === 'es' ? 'La textura mide lo mismo en tamaño físico, sin importar los ppp del documento. Apagado: píxeles puros (web, 3D, redes).' : 'The texture keeps its physical size whatever the document ppi. Off: plain pixels (web, 3D, social).');
  a.id = 'autores';
  const l = item('En vivo', () => liveOn, v => setLive(v), LANG === 'es' ? 'Cada cambio se aplica al instante. Apagado: los cambios esperan hasta tocar Actualizar.' : 'Every change is applied at once. Off: changes wait until you press Update.');
  l.id = 'live';
  item('Miniaturas con tus colores', () => thumbColors, v => { thumbColors = v; save(); lastThumbCol = ''; sendThumbColors(); }, LANG === 'es' ? 'Las miniaturas de los estilos usan tus colores frontal y de fondo. Apagado: grises que acompañan el tema de Photoshop.' : 'Style thumbnails use your foreground and background colors. Off: Photoshop theme colors.');
  // Motivo: guardarlo en el panel Motivos de Photoshop o exportarlo como archivo .pat.
  const mp = section(host, 'Motivo'), btns = mk('div', 'cfg-btns');
  const bt = (label, icon, fn) => { const b = mk('div', 'ibtn'), im = document.createElement('img'); im.className = 'ico'; im.src = 'icons/' + icon; b.appendChild(im); b.appendChild(mk('span', null, t(label))); b.addEventListener('click', fn); btns.appendChild(b); };
  bt('Guardar motivo', 'disk.png', savePatternPreset); bt('Exportar .pat', 'export.png', exportPatFile);
  mp.appendChild(btns);
  mp.appendChild(mk('div', 'hint', LANG === 'es' ? 'Guardar motivo suma a tu panel Motivos lo que se ve en el lienzo (todas las capas). Exportar .pat crea un archivo para usar en otra PC o compartir.' : 'Save pattern adds what you see on the canvas (all layers) to your Patterns panel. Export .pat creates a file to use on another computer or share.'));
  syncPreview();
}

// ---------- Filtros ----------
function buildFx(host) {
  const F = S.fx, off = v => (v < 2 ? t('apagado') : v);
  // Cada filtro tiene «Restaurar» en su título: vuelve sus valores a los de fábrica.
  const D = Object.assign({ blur: 0 }, schema.fx || {});
  const sec = (title, keys) => section(host, title, [smallBtn('Restaurar', () => { for (const k of keys) F[k] = D[k] ?? 0; changed(true); })]);
  let s = sec('Desenfoque', ['blur']);
  slider(s, 'Desenfoque', 0, 8, 1, () => F.blur || 0, v => { F.blur = v; }, 'px');
  s = sec('Pintado', ['paint', 'brush', 'canvas']);
  slider(s, 'Distorsión', 0, 100, 1, () => F.paint, v => { F.paint = v; }, '%');
  slider(s, 'Pincel', 0, 100, 1, () => F.brush, v => { F.brush = v; }, '%');
  slider(s, 'Lienzo', 0, 100, 1, () => F.canvas, v => { F.canvas = v; }, '%');
  s = sec('Aberración cromática', ['bleed', 'bleedAngle']);
  slider(s, 'Desplazamiento', 0, 16, 1, () => F.bleed, v => { F.bleed = v; }, 'px');
  slider(s, 'Ángulo', 0, 355, 5, () => F.bleedAngle, v => { F.bleedAngle = v; }, '°');
  s = sec('Grano de película', ['grain', 'grainSize']);
  slider(s, 'Cantidad', 0, 100, 1, () => F.grain, v => { F.grain = v; }, '%');
  picker(s, 'Tamaño', [['1', 'Fino'], ['2', 'Medio'], ['3', 'Grueso']], () => F.grainSize, v => { F.grainSize = +v; });
  s = sec('Ruido', ['noise', 'noiseColor']);
  slider(s, 'Cantidad', 0, 100, 1, () => F.noise, v => { F.noise = v; }, '%');
  check(s, 'Ruido de color', () => F.noiseColor, v => { F.noiseColor = v; });
  s = sec('Pixelado', ['pixel', 'pixelBlur']);
  slider(s, 'Tamaño', 1, 64, 1, () => F.pixel, v => { F.pixel = v; }, 'px');
  check(s, 'Desenfoque', () => F.pixelBlur, v => { F.pixelBlur = v; });
  s = sec('Semitono', ['ht', 'htMode', 'htShape']);
  slider(s, 'Tamaño', 1, 40, 1, () => F.ht, v => { F.ht = v; }, 'px');
  picker(s, 'Modo', [['mono', 'Una tinta'], ['cmy', '3 colores (CMY)'], ['cmyk', '4 colores (CMYK)']], () => F.htMode, v => { F.htMode = v; });
  picker(s, 'Forma', [['dot', 'Puntos'], ['line', 'Líneas']], () => F.htShape, v => { F.htShape = v; });
  s = sec('Posterizar', ['posterize']);
  slider(s, 'Niveles', 1, 12, 1, () => F.posterize, v => { F.posterize = v; });
  // Al final: restaurar todos los filtros de una vez (quedan en cero, sin efecto).
  const rw = mk('div', 'cfg-btns fxreset'), rb = mk('div', 'ibtn'), ri = document.createElement('img');
  ri.className = 'ico'; ri.src = 'icons/reset.png'; rb.appendChild(ri); rb.appendChild(mk('span', null, t('Restaurar filtros')));
  rb.addEventListener('click', () => {
    for (const k of ['blur', 'paint', 'brush', 'canvas', 'bleed', 'bleedAngle', 'grain', 'noise', 'ht']) F[k] = 0;
    F.pixel = 1; F.posterize = 1; F.pixelBlur = false; F.noiseColor = false;
    F.grainSize = D.grainSize ?? 1; F.htMode = D.htMode ?? 'cmy'; F.htShape = D.htShape ?? 'dot';
    changed(true); flash(t('Filtros restaurados'));
  });
  rw.appendChild(rb); host.appendChild(rw);
  void off;
}

// Alto del área de controles: el del panel menos la barra de arriba. Se recalcula al cambiar el tamaño del panel.
function fitBody() {
  const top = $('top'), body = $('body');
  const H = window.innerHeight || document.documentElement.clientHeight || (document.body.getBoundingClientRect().height) || 800;
  const h = Math.max(120, Math.round(H - (top.offsetHeight || top.getBoundingClientRect().height || 150)));
  if (body.style.height !== h + 'px') body.style.height = h + 'px';
  // Panel angosto: los botones de Random muestran solo «×1» y «×3» (el ícono ya dice random).
  const W = window.innerWidth || document.documentElement.clientWidth || 400;
  document.body.className = (W < 290 ? 'narrow ' : '') + 'ts' + thumbSize;
}
window.addEventListener('resize', fitBody);
setInterval(fitBody, 700);
fitBody();

// ---------- Menú del panel (las tres rayas) ----------
let devMode = false; try { devMode = localStorage.getItem('ezps.dev') === '1'; } catch (e) {}
const applyDev = () => { $('status').style.display = devMode ? '' : 'none'; fitBody(); };
const PANEL_ID = 'ezpatterns-panel';
const MENU = [
  ...DOC_SIZES.map(n => ({ id: 'newdoc-' + n, label: `${t('Nuevo motivo')} ${n} × ${n}` })),
  { id: 'sep0', label: '-' },
  { id: 'savePat', label: t('Guardar motivo') },
  { id: 'exportPat', label: t('Exportar .pat') + '…' },
  { id: 'sep1', label: '-' },
  { id: 'dev', label: t('Modo desarrollador'), checked: devMode },
];
function onMenu(id) {
  if (id.indexOf('newdoc-') === 0) newPatternDoc(+id.slice(7));
  else if (id === 'savePat') savePatternPreset();
  else if (id === 'exportPat') exportPatFile();
  else if (id === 'dev') {
    devMode = !devMode; try { localStorage.setItem('ezps.dev', devMode ? '1' : '0'); } catch (e) {}
    applyDev();
    try { uxp.entrypoints.getPanel(PANEL_ID).menuItems.getItem('dev').checked = devMode; } catch (e) {}
  }
}
try { uxp.entrypoints.setup({ panels: { [PANEL_ID]: { menuItems: MENU, invokeMenu: onMenu } } }); }
catch (e) { console.error('menú del panel', e); }
applyDev();

status(LANG === 'es' ? 'Iniciando el motor…' : 'Starting the engine…');
