/* ezcloud.js — cuenta y "Mis proyectos" para ezPatterns, filterLab y Materia (ezpatterns.app).
   Script clásico, sin build: <script src="/lib/ezcloud.js"></script> deja window.EzCloud. Va después de /lib/ezlab.js.

   Regla de la suite: en la nube se guardan SOLO recetas (código generativo, formato ezlab.recipe), nunca imágenes.
   - Las miniaturas se hacen en el navegador y quedan en este navegador (IndexedDB); el servidor no las ve.
   - Si una receta depende de una foto del usuario, se guarda igual con needs_input y al abrirla se pide la foto.
   - Cualquier "data:..." (imagen en base64) que aparezca dentro de una receta se saca antes de guardar.

   Sin cuenta todo funciona y se guarda en este navegador. Con cuenta (Google o link por email, vía Supabase) se
   sincroniza: se escribe primero acá y después se sube; gana la versión más nueva de cada receta.

   Uso en cada herramienta:
     EzCloud.init({
       app: 'ezpatterns' | 'filter' | 'materia', lang: 'es' | 'en',
       place: btn => contenedor.prepend(btn),        // dónde va el botón de usuario
       current: () => ({ name, kind, recipe, needsInput, thumb }),   // lo que se guarda (thumb: canvas o imagen, opcional)
       open: row => { ... },                         // abrir una receta de este tipo en esta herramienta
       inputs: (files, recipe) => { ... }            // opcional: volver a poner las imágenes del usuario (ver abajo)
     });
     EzCloud.received(inc)      // en el receptor de EzLab: si el pase vino de "Mis proyectos", trae las imágenes

   Imágenes del usuario (fotos cargadas, mapas propios): current() puede devolver inputs: { ranura: canvas | Blob | {src, name} }.
   Al guardar, cada imagen se guarda en ESTE navegador (IndexedDB "ezmedia", por su huella SHA-256) y, si el usuario lo
   activó, en SU Google Drive (carpeta "ezSuite", permiso drive.file: la app solo ve lo que ella misma creó). La receta
   lleva solo la referencia, en el bloque de la herramienta: recipe.<bloque>.inputs = { ranura: { id: "sha256:…", name,
   type, w, h, bytes, drive?: "<id de archivo de Drive>" } }. Al abrir, se buscan acá; si faltan y están en Drive, se
   bajan (pide un clic para el permiso de Google). Nuestro servidor nunca recibe la imagen.
     EzCloud.splashButton(box)  // el botón dentro del splash de la suite

   Para activar el login: completar SUPABASE_URL y SUPABASE_KEY (la "anon public key", es pública por diseño: la
   seguridad la dan las reglas RLS de supabase/schema.sql). Vacías = solo guardado local. */
(function () {
  'use strict';
  const SUPABASE_URL = 'https://irklbkbwjejawsrhkyve.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_q8f2xQ9js_8ZRqBvoSeNoA_JZak1uM0';   // publishable key (pública por diseño)
  const SUPABASE_JS = '/lib/supabase-2.119.2.min.js';
  const ENABLED = !!(SUPABASE_URL && SUPABASE_KEY);
  const MAX_BYTES = 64 * 1024;
  const KINDS = { pattern: 'ezpatterns', filter: 'filter', material: 'materia' };
  const APP_KIND = { ezpatterns: 'pattern', filter: 'filter', materia: 'material' };
  const BLOCK = { ezpatterns: 'ezpatterns', filter: 'filterlab', materia: 'materia' };   // bloque de la receta de cada herramienta
  // Google Drive (opcional): ID de cliente OAuth "Aplicación web" de Google Cloud. Es público (va en el HTML).
  // Vacío = no se ofrece Drive y las imágenes quedan solo en el navegador. Pasos en supabase/LEEME.md.
  const GOOGLE_CLIENT_ID = '566995596064-ptmu3fmb91krpk2ea8rkn8ebldfmouit.apps.googleusercontent.com';
  const DRIVE_ON = !!GOOGLE_CLIENT_ID;
  const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.file';
  const DRIVE_FOLDER = 'ezSuite';

  let O = { app: 'ezpatterns', lang: 'es' };
  const en = () => O.lang === 'en';
  const L = (es, eng) => en() ? eng : es;

  /* ---------- Base local (IndexedDB) ---------- */
  const DB = 'ezcloud';
  let dbp = null;
  function db() {
    if (dbp) return dbp;
    dbp = new Promise((res, rej) => {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => { q.result.createObjectStore('rows', { keyPath: 'id' }); q.result.createObjectStore('thumbs'); };
      q.onsuccess = () => res(q.result); q.onerror = () => { dbp = null; rej(q.error); };
    });
    return dbp;
  }
  async function tx(store, mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), s = t.objectStore(store); let out;
      const r = fn(s); if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  const allRows = () => tx('rows', 'readonly', s => s.getAll()).then(a => a || []);
  const getRow = id => tx('rows', 'readonly', s => s.get(id));
  const putRow = r => tx('rows', 'readwrite', s => s.put(r));
  const delRow = id => tx('rows', 'readwrite', s => s.delete(id));
  // Leer y escribir una receta en una sola transacción (IndexedDB las ejecuta de a una): nadie escribe en el medio.
  // fn(fila actual, store) devuelve la fila nueva, o null para no tocar nada. Resuelve con lo que devolvió fn.
  async function casRow(id, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction('rows', 'readwrite'), s = t.objectStore('rows'); let out = null;
      const g = s.get(id);
      g.onsuccess = () => { try { out = fn(g.result || null, s); if (out) s.put(out); } catch (e) { rej(e); try { t.abort(); } catch (_) {} } };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error || new Error('transacción cancelada'));
    });
  }
  // Huella de cuándo se tomó lo que se guarda (no de cuándo se escribió): crece siempre en esta pestaña. Una receta tomada
  // antes que la que ya está guardada nunca la pisa. Las que bajan del servidor usan su updated_at. No viaja al servidor.
  let lastSnap = 0;
  const nextSnap = () => (lastSnap = Math.max(Date.now(), lastSnap + 1));
  const snapOf = r => r ? (r.snap || Date.parse(r.updated_at) || 0) : 0;
  const getThumb = id => tx('thumbs', 'readonly', s => s.get(id)).catch(() => null);
  const putThumb = (id, b) => tx('thumbs', 'readwrite', s => s.put(b, id)).catch(() => {});

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const now = () => new Date().toISOString();

  /* ---------- Grupos de Mis proyectos (tabla "projects" de Supabase) ---------- */
  // Base aparte ("ezgroups") para no tener que migrar la de recetas (una pestaña vieja abierta trabaría la migración).
  // Cada receta lleva project_id = id del grupo (o null). Un grupo borrado queda con deleted hasta que se sincroniza.
  let gdbp = null;
  function gdb() {
    if (gdbp) return gdbp;
    gdbp = new Promise((res, rej) => {
      const q = indexedDB.open('ezgroups', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('groups', { keyPath: 'id' });
      q.onsuccess = () => res(q.result); q.onerror = () => { gdbp = null; rej(q.error); };
    });
    return gdbp;
  }
  async function gtx(mode, fn) {
    const d = await gdb();
    return new Promise((res, rej) => {
      const t = d.transaction('groups', mode), s = t.objectStore('groups'); let out;
      const r = fn(s); if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  const allGroups = () => gtx('readonly', s => s.getAll()).then(a => a || []).catch(() => []);
  const putGroup = g => gtx('readwrite', s => s.put(g));
  const delGroup = id => gtx('readwrite', s => s.delete(id)).catch(() => {});

  /* ---------- Receta: limpiar y validar (sin imágenes) ---------- */
  // Saca todo string "data:..." (imágenes embebidas). Devuelve cuántos sacó.
  function strip(x) {
    let n = 0;
    (function walk(o) {
      if (!o || typeof o !== 'object') return;
      for (const k of Object.keys(o)) {
        const v = o[k];
        if (typeof v === 'string' && /^data:[a-z]+\//i.test(v)) { if (Array.isArray(o)) o[k] = null; else delete o[k]; n++; }
        else if (v && typeof v === 'object') walk(v);
      }
    })(x);
    return n;
  }
  function prepare(cur) {
    if (!cur || !cur.recipe) throw new Error(L('No hay nada para guardar.', 'Nothing to save.'));
    const recipe = JSON.parse(JSON.stringify(cur.recipe));
    if (recipe.format !== 'ezlab.recipe') throw new Error('receta inválida');
    const stripped = strip(recipe);
    const size = new Blob([JSON.stringify(recipe)]).size;
    if (size > MAX_BYTES) throw new Error(L('La receta pesa ' + Math.round(size / 1024) + ' KB (máximo 64 KB).', 'The recipe is ' + Math.round(size / 1024) + ' KB (max 64 KB).'));
    return { recipe, needs_input: !!(cur.needsInput || stripped) };
  }

  /* ---------- Imágenes del usuario: en este navegador (IndexedDB) y, si quiere, en su Google Drive ---------- */
  // Base aparte ("ezmedia") para no tener que migrar la de recetas. Clave: la huella del archivo ("sha256:<hex>").
  let mdbp = null;
  function mdb() {
    if (mdbp) return mdbp;
    mdbp = new Promise((res, rej) => {
      const q = indexedDB.open('ezmedia', 1);
      q.onupgradeneeded = () => q.result.createObjectStore('media');
      q.onsuccess = () => res(q.result); q.onerror = () => { mdbp = null; rej(q.error); };
    });
    return mdbp;
  }
  async function mtx(mode, fn) {
    const d = await mdb();
    return new Promise((res, rej) => {
      const t = d.transaction('media', mode), s = t.objectStore('media'); let out;
      const r = fn(s); if (r && 'onsuccess' in r) r.onsuccess = () => { out = r.result; };
      t.oncomplete = () => res(out); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
    });
  }
  const getMedia = id => mtx('readonly', s => s.get(id)).catch(() => null);
  const putMedia = (id, v) => mtx('readwrite', s => s.put(v, id));
  const mediaKeys = () => mtx('readonly', s => s.getAllKeys()).then(a => a || []).catch(() => []);
  const delMedia = id => mtx('readwrite', s => s.delete(id)).catch(() => {});
  let persisted = false;
  function persist() { if (persisted) return; persisted = true; try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {} }

  const isBlob = x => !!x && typeof x.arrayBuffer === 'function' && typeof x.size === 'number';   // también Blobs de otra pestaña o iframe
  function asBlob(x) {
    if (isBlob(x)) return Promise.resolve(x);
    if (x && typeof x.toBlob === 'function') return new Promise((res, rej) => x.toBlob(b => b ? res(b) : rej(new Error(L('No se pudo leer la imagen.', 'Could not read the image.'))), 'image/png'));
    const w = x && (x.naturalWidth || x.width), h = x && (x.naturalHeight || x.height);
    if (!w || !h) return Promise.reject(new Error(L('Imagen vacía.', 'Empty image.')));
    const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(x, 0, 0); return asBlob(c);
  }
  async function sizeOf(b) { try { const bm = await createImageBitmap(b); const r = { w: bm.width, h: bm.height }; if (bm.close) bm.close(); return r; } catch (e) { return { w: 0, h: 0 }; } }
  // Huella del archivo: SHA-256 (o, fuera de https, donde no hay crypto.subtle, un FNV-1a doble que alcanza para no duplicar).
  async function hashOf(b) {
    const buf = await b.arrayBuffer();
    if (window.crypto && crypto.subtle) { const d = await crypto.subtle.digest('SHA-256', buf); return 'sha256:' + Array.from(new Uint8Array(d), x => x.toString(16).padStart(2, '0')).join(''); }
    const u = new Uint8Array(buf); let h1 = 0x811c9dc5, h2 = 0x01000193 ^ u.length;
    for (let i = 0; i < u.length; i++) { h1 = Math.imul(h1 ^ u[i], 16777619); h2 = Math.imul(h2 ^ u[u.length - 1 - i], 16777619); }
    return 'fnv:' + (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0') + u.length.toString(16);
  }
  const blockOf = (recipe, app) => recipe && recipe[BLOCK[app]];
  const refsOf = (recipe, app) => { const b = blockOf(recipe, app); return b && b.inputs && typeof b.inputs === 'object' ? b.inputs : null; };
  const kindApp = kind => KINDS[kind] || O.app;

  // Guarda en este navegador lo que la herramienta dio como inputs y devuelve las referencias para la receta.
  // fast (guardado automático): una imagen que ya se guardó en esta página no se vuelve a leer ni a calcular su huella.
  const keptIds = new WeakMap();
  async function keepInputs(inputs, prevRefs, fast) {
    const refs = {};
    for (const slot of Object.keys(inputs || {})) {
      const v = inputs[slot]; if (!v) continue;
      const src = v.src || v, known = fast && typeof src === 'object' && keptIds.get(src);
      let m = known ? await getMedia(known) : null, id = m ? known : null;
      if (!m) { const b = await asBlob(src); id = await hashOf(b); m = await getMedia(id);
      if (typeof src === 'object') keptIds.set(src, id);
      if (!m) {
        const wh = !isBlob(src) && src.width && src.height ? { w: src.naturalWidth || src.width, h: src.naturalHeight || src.height } : await sizeOf(b);
        m = { blob: b, type: b.type || 'image/png', name: String(v.name || src.name || slot).slice(0, 80), w: wh.w, h: wh.h, bytes: b.size, at: now() };
        await putMedia(id, m); persist();
      } }
      const ref = { id, name: String(v.name || m.name || slot).slice(0, 80), type: m.type, w: m.w, h: m.h, bytes: m.bytes };
      const old = prevRefs && Object.values(prevRefs).find(r => r && r.id === id && r.drive);
      if (old) ref.drive = old.drive;
      refs[slot] = ref;
    }
    return refs;
  }
  // Las referencias de una receta → archivos de este navegador; lo que no está queda en missing.
  async function resolveInputs(refs) {
    const files = {}, missing = [];
    for (const slot of Object.keys(refs || {})) {
      const r = refs[slot]; if (!r || !r.id) continue;
      const m = await getMedia(r.id);
      if (m && m.blob) files[slot] = new File([m.blob], r.name || m.name || slot, { type: m.type || m.blob.type });
      else missing.push(slot);
    }
    return { files, missing };
  }
  // Estado de las imágenes de una receta, para la ficha: none | local | drive | missing
  async function inputState(r) {
    const refs = refsOf(r.recipe, kindApp(r.kind));
    if (!refs || !Object.keys(refs).length) return r.needs_input ? 'missing' : 'none';
    const { missing } = await resolveInputs(refs);
    if (!missing.length) return 'local';
    return DRIVE_ON && missing.every(s => refs[s].drive) ? 'drive' : 'missing';
  }
  // Borra del navegador las imágenes que ya no usa ninguna receta guardada acá.
  async function gcMedia() {
    try {
      const used = new Set();
      for (const r of await allRows()) if (!r.deleted_at) { const refs = refsOf(r.recipe, kindApp(r.kind)); if (refs) for (const k in refs) if (refs[k] && refs[k].id) used.add(refs[k].id); }
      for (const id of await mediaKeys()) if (!used.has(id)) { const m = await getMedia(id); if (!m || !m.lib) await delMedia(id); }   // las de Archivos (lib) se quedan
    } catch (e) {}
  }

  /* ---------- Archivos: las imágenes del usuario que ya están en este navegador, para reusarlas ----------
     Solo imágenes que cargó el usuario (nunca resultados). lib: 1 = está en Archivos aunque ningún proyecto la use.
     Carpetas: con Drive, son las mismas que en ezSuite/<App> del Drive (se crean, renombran, mueven y borran allá);
     sin Drive, quedan en este navegador y se suben a Drive cuando se conecta. folder = id local de la carpeta. */
  const hexOf = id => String(id).replace(/^[a-z0-9]+:/, '');
  const FKEY = () => 'ezcloud.files.folders.' + O.app;
  function fileFolders() { try { const a = JSON.parse(localStorage.getItem(FKEY()) || '[]'); return Array.isArray(a) ? a.filter(f => f && f.id && f.name) : []; } catch (e) { return []; } }
  function writeFolders(a) { try { localStorage.setItem(FKEY(), JSON.stringify(a)); } catch (e) {} }
  const driveReadyNow = () => !!(DRIVE_ON && user && hasGoogle() && cachedToken());
  const lid = () => 'f' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  async function folderDriveId(fid) { if (!fid) return driveFolder(O.app); const f = fileFolders().find(x => x.id === fid); return f && f.drive ? f.drive : null; }
  async function makeDriveFolder(name, parentDrive) {
    const r = await gfetch('files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name, mimeType: 'application/vnd.google-apps.folder', parents: [parentDrive] }) });
    return (await r.json()).id;
  }
  async function addFolder(name, parent) {
    name = String(name || '').trim().slice(0, 60); if (!name) return null;
    const f = { id: lid(), name, parent: parent || null };
    if (driveReadyNow()) { try { const p = await folderDriveId(f.parent); if (p) f.drive = await makeDriveFolder(name, p); } catch (e) { console.warn('ezcloud: carpeta en Drive', e); } }
    writeFolders(fileFolders().concat(f)); return f;
  }
  async function renameFolder(id, name) {
    name = String(name || '').trim().slice(0, 60); if (!name) return;
    const f = fileFolders().find(x => x.id === id);
    if (f && f.drive && driveReadyNow()) await gfetch('files/' + encodeURIComponent(f.drive) + '?fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name }) });
    writeFolders(fileFolders().map(x => x.id === id ? Object.assign({}, x, { name }) : x));
  }
  // Borrar una carpeta: lo que tenía (imágenes y subcarpetas) sube a la carpeta de arriba; no se borra ninguna imagen.
  async function removeFolder(id) {
    const all = fileFolders(), f = all.find(x => x.id === id); if (!f) return;
    const up = f.parent || null;
    for (const m of await fileList()) if (m.folder === id) await setFileFolder(m.id, up);
    for (const s of all.filter(x => x.parent === id)) await moveFolder(s.id, up);
    if (f.drive && driveReadyNow()) { try { await gfetch('files/' + encodeURIComponent(f.drive) + '?fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); } catch (e) { console.warn(e); } }
    writeFolders(fileFolders().filter(x => x.id !== id));
  }
  async function moveDrive(fid, parentDrive) {
    const j = await (await gfetch('files/' + encodeURIComponent(fid) + '?fields=parents')).json();
    const old = (j.parents || []).filter(p => p !== parentDrive);
    if (!old.length && (j.parents || []).includes(parentDrive)) return;
    await gfetch('files/' + encodeURIComponent(fid) + '?fields=id&addParents=' + encodeURIComponent(parentDrive) + (old.length ? '&removeParents=' + encodeURIComponent(old.join(',')) : ''), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  }
  async function moveFolder(id, parent) {
    if (id === parent) return; const all = fileFolders(); let p = parent; while (p) { if (p === id) return; p = (all.find(x => x.id === p) || {}).parent; }   // no meter una carpeta adentro de sí misma
    const f = all.find(x => x.id === id); if (!f) return;
    if (f.drive && driveReadyNow()) { const pd = await folderDriveId(parent); if (pd) await moveDrive(f.drive, pd); }
    writeFolders(fileFolders().map(x => x.id === id ? Object.assign({}, x, { parent: parent || null }) : x));
  }
  async function patchMedia(id, patch) { const m = await getMedia(id); if (!m) return null; Object.assign(m, patch); await putMedia(id, m); return m; }
  async function fileList() {
    const d = await mdb().catch(() => null); if (!d) return [];
    return new Promise(res => {
      const out = [], t = d.transaction('media', 'readonly'), q = t.objectStore('media').openCursor();
      q.onsuccess = () => { const c = q.result; if (!c) return; const m = c.value || {}; out.push({ id: c.key, name: m.name || 'imagen', type: m.type, w: m.w, h: m.h, bytes: m.bytes, at: m.at || '', lib: !!m.lib, folder: m.folder || null, drive: m.drive || null, acct: m.acct || null }); c.continue(); };
      t.oncomplete = () => res(out); t.onerror = () => res(out);
    });
  }
  async function fileBlob(id) { const m = await getMedia(id); return m && m.blob ? new File([m.blob], m.name || 'imagen', { type: m.type || m.blob.type }) : null; }
  // Sube a Drive (a su carpeta) una imagen de Archivos que todavía no esté.
  async function fileToDrive(id) {
    const m = await getMedia(id); if (!m) return;
    const pd = await folderDriveId(m.folder); if (!pd) return;
    if (!m.drive) { m.drive = await driveUpload(id, m, O.app, false, pd); await patchMedia(id, { drive: m.drive }); }
    await moveDrive(m.drive, pd);
  }
  function toDriveLater(id) {
    if (!(DRIVE_ON && user && driveWanted() && cachedToken())) return;
    setTimeout(() => fileToDrive(id).catch(e => console.warn('ezcloud: Archivos a Drive', e)), 400);
  }
  // Guarda una imagen que el usuario cargó (si ya estaba, solo la marca para Archivos). Devuelve su id.
  async function keepFile(file, folder) {
    if (!file || !isBlob(file)) return null;
    const id = await hashOf(file); const m = await getMedia(id);
    if (m) { if (!m.lib || (folder && m.folder !== folder)) { m.lib = 1; if (folder) m.folder = folder; await putMedia(id, m); if (folder && m.drive) toDriveLater(id); } if (!m.drive) toDriveLater(id); return id; }
    const wh = await sizeOf(file);
    await putMedia(id, { blob: file, type: file.type || 'image/png', name: String(file.name || 'imagen').replace(/\.[a-z0-9]{2,5}$/i, '').slice(0, 80), w: wh.w, h: wh.h, bytes: file.size, at: now(), lib: 1, folder: folder || null });
    persist(); toDriveLater(id); return id;
  }
  async function setFileFolder(id, folder) {
    const m = await patchMedia(id, { folder: folder || null, lib: 1 }); if (!m) return;
    if (driveReadyNow() && (m.drive || driveWanted())) await fileToDrive(id).catch(e => console.warn('ezcloud: mover en Drive', e));
  }
  const renameFile = (id, name) => { name = String(name || '').trim().slice(0, 80); return name ? patchMedia(id, { name }) : null; };
  /* Qué usan los proyectos guardados. Mira la receta entera (una de Materia puede traer adentro imágenes de filterLab) y todas
     las filas de este navegador, también las de otra cuenta: ante la duda, una imagen cuenta como usada.
     use: { huella: [{ id, name, kind }] } · drive: ids de Drive nombrados · blind: proyectos que no dicen qué imagen usan. */
  async function fileUsage() {
    const use = {}, drive = new Set(), blind = [];
    for (const r of await allRows()) {
      if (r.deleted_at) continue;
      let n = 0;
      (function walk(o) {
        if (!o || typeof o !== 'object') return;
        if (typeof o.drive === 'string') drive.add(o.drive);
        if (typeof o.id === 'string' && /^(sha256|fnv):/.test(o.id)) { n++; const a = use[o.id] = use[o.id] || []; if (!a.some(p => p.id === r.id)) a.push({ id: r.id, name: r.name, kind: r.kind }); }
        for (const k of Object.keys(o)) walk(o[k]);
      })(r.recipe);
      // Guardados antes de que se guardaran las imágenes, o con un nodo Imagen apagado (su imagen no va en la receta).
      const g = r.kind === 'filter' && r.recipe && r.recipe.filterlab && r.recipe.filterlab.graph, refs = refsOf(r.recipe, kindApp(r.kind)) || {};
      const off = g && Array.isArray(g.nodes) && g.nodes.filter(x => x && x.type === 'image').some((x, i) => x.bypass && !refs['img:' + i]);
      if ((r.needs_input && !n) || off) blind.push({ id: r.id, name: r.name, kind: r.kind });
    }
    return { use, drive, blind };
  }
  const fileProjects = async () => (await fileUsage()).use;
  // Con cuenta, antes de decir que algo no se usa hay que tener los proyectos guardados en otras computadoras. Si no se puede, tira error.
  async function fileCheck() {
    if (!ENABLED || !(user || hasStoredSession())) return;
    await client(); if (!user) return;
    if (syncing) await syncing.catch(() => {});
    await sync();
  }
  // Imágenes que no se pueden dar por sin uso desde acá: son de una cuenta que no es la que está abierta.
  const fileLocked = m => !!((m.acct && m.acct !== (user && user.id)) || (m.drive && !(DRIVE_ON && user && hasGoogle())));
  /* Borra de verdad imágenes que no usa ningún proyecto: de este navegador y, si están, a la papelera del Drive (si no, volverían
     a aparecer al sincronizar). items: de list() o de sync(). inUse: huellas (o su promesa) que se usan sin guardar (la mesa abierta).
     Se llama desde un clic (puede pedir permiso a Google). El uso se vuelve a mirar acá, justo antes de borrar. */
  async function purgeFiles(items, inUse) {
    const drv = !!(DRIVE_ON && user && hasGoogle()) && (driveWanted() || items.some(m => m.drive));
    if (drv) await driveToken(true);
    await fileCheck();
    const u = await fileUsage(), res = { gone: [], used: 0, fail: 0, bytes: 0, error: null };
    const hexUse = new Set(Object.keys(u.use).concat([...((await inUse) || [])]).map(hexOf));
    for (const m of items) {
      const hex = m.remote ? m.hex : hexOf(m.id);
      if (!hex || hexUse.has(hex) || (m.drive && u.drive.has(m.drive)) || fileLocked(m)) { res.used++; continue; }
      try {
        if (drv) {
          const j = await (await gfetch(dq("appProperties has { key='ezhash' and value='" + hex + "' } and trashed=false"))).json();
          for (const fid of new Set((j.files || []).map(f => f.id).concat(m.drive || []))) {
            try { await gfetch('files/' + encodeURIComponent(fid) + '?fields=id', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) }); }
            catch (e) { if (e.status !== 404) throw e; }   // ya no estaba en el Drive
          }
        }
        if (!m.remote) await mtx('readwrite', s => s.delete(m.id));
        res.gone.push(m); res.bytes += m.bytes || 0;
      } catch (e) { console.warn('ezcloud: borrar imagen', m.name, e); res.fail++; res.error = e; }
    }
    return res;
  }
  // Quitar de Archivos: si un proyecto guardado la usa, solo deja de estar en Archivos; si no, se borra de este navegador (en Drive queda).
  async function removeFile(id) {
    const used = (await fileProjects())[id];
    if (used && used.length) { await patchMedia(id, { lib: 0, folder: null }); return 'used'; }
    await delMedia(id); return 'gone';
  }
  /* Sincroniza con Drive: las carpetas de ezSuite/<App> (las que creó la app) pasan a ser las de Archivos, tal cual,
     y cada imagen queda en la carpeta donde está en el Drive. Devuelve las imágenes del Drive que no están en este navegador. */
  async function driveSync(interactive) {
    if (!DRIVE_ON || !user || !hasGoogle()) return { ok: false, why: 'login', files: [] };
    if (!cachedToken() && !interactive) return { ok: false, why: 'token', files: [] };
    if (interactive) await driveToken(true);
    const dir = await driveFolder(O.app);
    const all = async (q, fields) => { const out = []; let page = '';
      do { const j = await (await gfetch('files?spaces=drive&pageSize=500&fields=nextPageToken,files(' + fields + ')&q=' + encodeURIComponent(q) + (page ? '&pageToken=' + encodeURIComponent(page) : ''))).json();
        out.push(...(j.files || [])); page = j.nextPageToken || ''; } while (page); return out; };
    const dfs = await all("mimeType='application/vnd.google-apps.folder' and trashed=false", 'id,name,parents');
    // Árbol debajo de ezSuite/<App>, sin la carpeta de miniaturas
    const kids = new Map(); dfs.forEach(f => (f.parents || []).forEach(p => { if (!kids.has(p)) kids.set(p, []); kids.get(p).push(f); }));
    const tree = []; (function walk(pid) { for (const f of kids.get(pid) || []) { if (pid === dir && f.name === 'thumbs') continue; tree.push({ drive: f.id, name: f.name, pdrive: pid === dir ? null : pid }); walk(f.id); } })(dir);
    // Carpetas creadas sin Drive: se crean allá (de arriba hacia abajo)
    let loc = fileFolders();
    for (let pass = 0; pass < 8; pass++) { let any = false;
      for (const f of loc) { if (f.drive) continue; const par = f.parent ? loc.find(x => x.id === f.parent) : null; if (f.parent && (!par || !par.drive)) continue;
        f.drive = await makeDriveFolder(f.name, par ? par.drive : dir); tree.push({ drive: f.drive, name: f.name, pdrive: par ? par.drive : null }); any = true; }
      if (!any) break; }
    // Drive manda: nombres y lugares de allá; las que ya no están allá se van
    const byDrive = new Map(loc.filter(f => f.drive).map(f => [f.drive, f]));
    const next = tree.map(t => { const o = byDrive.get(t.drive); return { id: o ? o.id : lid(), name: t.name, drive: t.drive, _p: t.pdrive }; });
    const idOf = new Map(next.map(f => [f.drive, f.id]));
    next.forEach(f => { f.parent = f._p ? idOf.get(f._p) || null : null; delete f._p; });
    const gone = new Set(loc.filter(f => f.drive && !idOf.has(f.drive)).map(f => f.id));
    writeFolders(next);
    // Imágenes: cada una en su carpeta del Drive
    const imgs = await all("mimeType contains 'image/' and trashed=false", 'id,name,mimeType,size,parents,appProperties,imageMediaMetadata(width,height),thumbnailLink');
    const inTree = p => p === dir || idOf.has(p);
    const mine = imgs.filter(f => (f.parents || []).some(inTree));
    const local = new Map(); for (const m of await fileList()) local.set(String(m.id).replace(/^[a-z0-9]+:/, ''), m);
    const remote = [];
    for (const f of mine) {
      const hex = f.appProperties && f.appProperties.ezhash, p = (f.parents || []).find(inTree), folder = p === dir ? null : idOf.get(p);
      const m = hex && local.get(hex);
      if (m) { if (m.folder !== folder || m.drive !== f.id || !m.lib) await patchMedia(m.id, { folder, drive: f.id, lib: 1 }); continue; }
      remote.push({ drive: f.id, folder, name: String(f.name || 'imagen').replace(/\.[a-z0-9]{2,5}$/i, ''), type: f.mimeType, bytes: +f.size || 0, w: f.imageMediaMetadata && f.imageMediaMetadata.width, h: f.imageMediaMetadata && f.imageMediaMetadata.height, hex, thumb: f.thumbnailLink || null });
    }
    // Las de este navegador que estaban en una carpeta borrada en el Drive vuelven a la raíz
    for (const m of local.values()) if (m.folder && (gone.has(m.folder) || !next.some(f => f.id === m.folder))) await patchMedia(m.id, { folder: null });
    // Las de Archivos que todavía no subieron (con Drive activado)
    if (driveWanted()) for (const m of local.values()) if (m.lib && !m.drive) await fileToDrive(m.id).catch(() => {});
    return { ok: true, files: remote };
  }
  // Miniatura de Drive (el enlace de miniatura pide el mismo token).
  async function driveFileThumb(f) {
    if (f.thumb) { try { const b = await (await gfetch(f.thumb.replace(/=s\d+$/, '=s320'))).blob(); if (b && b.size) return b; } catch (e) {} }
    if (f.bytes && f.bytes < 6e6) { try { return await (await gfetch('files/' + encodeURIComponent(f.drive) + '?alt=media')).blob(); } catch (e) {} }
    return null;
  }
  // Trae una imagen del Drive y la deja en Archivos de este navegador, en su carpeta.
  async function driveFileGet(f) {
    const b = await (await gfetch('files/' + encodeURIComponent(f.drive) + '?alt=media')).blob();
    const type = f.type || b.type || 'image/png', blob = b.type ? b : new Blob([b], { type });
    const id = await hashOf(blob); const old = await getMedia(id);
    if (old) { old.lib = 1; old.drive = old.drive || f.drive; old.folder = f.folder || null; await putMedia(id, old); }
    else { const wh = await sizeOf(blob); await putMedia(id, { blob, type, name: f.name, w: wh.w, h: wh.h, bytes: blob.size, at: now(), drive: f.drive, lib: 1, folder: f.folder || null }); persist(); }
    return { id, file: new File([blob], f.name || 'imagen', { type }) };
  }

  /* Google Drive: Google Identity Services pide un token con drive.file (dura 1 hora, sin servidor de por medio). */
  const DRIVE_PREF = () => 'ezcloud.drive.' + (user ? user.id : '');
  // Con cuenta de Google viene prendido; si el usuario lo apaga, queda apagado ('0').
  const driveWanted = () => { if (!DRIVE_ON || !user || !hasGoogle()) return false; try { return localStorage.getItem(DRIVE_PREF()) !== '0'; } catch (e) { return true; } };
  const setDriveWanted = on => { try { localStorage.setItem(DRIVE_PREF(), on ? '1' : '0'); } catch (e) {} };
  let gisp = null, tok = null, tokWait = null;
  const gisReady = () => !!(window.google && google.accounts && google.accounts.oauth2);
  function gis() {
    if (gisReady()) return Promise.resolve();
    return gisp || (gisp = loadScript('https://accounts.google.com/gsi/client').catch(e => { gisp = null; throw e; }));
  }
  // El permiso de Drive dura una hora y sirve para todas las pestañas del sitio (así abrir otra app no lo vuelve a pedir).
  const TOKKEY = () => 'ezcloud.gtok.' + (user ? user.id : '');
  function cachedToken() {
    if (tok && tok.exp > Date.now() + 6e4) return tok.v;
    try { const s = JSON.parse(localStorage.getItem(TOKKEY()) || 'null'); if (s && s.exp > Date.now() + 6e4) { tok = s; return s.v; } } catch (e) {}
    return null;
  }
  function dropToken() { tok = null; folders.clear(); try { localStorage.removeItem(TOKKEY()); sessionStorage.removeItem('ezcloud.gtok'); } catch (e) {} }
  // interactive: true solo desde un clic (abre la ventanita de Google si hace falta).
  function driveToken(interactive) {
    const c = cachedToken(); if (c) return Promise.resolve(c);
    if (!interactive) return Promise.reject(Object.assign(new Error('drive-auth'), { auth: true }));
    if (tokWait) return tokWait;
    tokWait = new Promise((res, rej) => {
      const go = () => {
        const tc = google.accounts.oauth2.initTokenClient({
          client_id: GOOGLE_CLIENT_ID, scope: DRIVE_SCOPE, prompt: '', login_hint: (user && user.email) || undefined,
          callback: r => {
            tokWait = null;
            if (!r || r.error) return rej(new Error((r && (r.error_description || r.error)) || 'Google'));
            if (google.accounts.oauth2.hasGrantedAllScopes && !google.accounts.oauth2.hasGrantedAllScopes(r, DRIVE_SCOPE))
              return rej(new Error(L('No se dio permiso para Google Drive.', 'Google Drive permission was not granted.')));
            tok = { v: r.access_token, exp: Date.now() + (+r.expires_in || 3600) * 1000 };
            try { localStorage.setItem(TOKKEY(), JSON.stringify(tok)); } catch (e) {}
            res(tok.v);
          },
          error_callback: e => {
            tokWait = null; const t = e && e.type;
            rej(new Error(t === 'popup_failed_to_open' ? L('El navegador bloqueó la ventana de Google. Permití ventanas emergentes para este sitio y probá de nuevo.', 'The browser blocked the Google window. Allow pop-ups for this site and try again.')
              : t === 'popup_closed' ? L('Se cerró la ventana de Google sin dar permiso.', 'The Google window was closed without granting access.') : (e && e.message) || 'Google'));
          }
        });
        tc.requestAccessToken();
      };
      // Si la librería ya está, la ventana se abre dentro del mismo clic (así el navegador no la bloquea).
      if (gisReady()) go(); else gis().then(go, e => { tokWait = null; rej(e); });
    });
    return tokWait;
  }
  async function gfetch(url, opts = {}) {
    const t = await driveToken(false);
    const r = await fetch(/^https:/.test(url) ? url : 'https://www.googleapis.com/drive/v3/' + url,
      Object.assign({}, opts, { headers: Object.assign({ Authorization: 'Bearer ' + t }, opts.headers || {}) }));
    if (r.status === 401) { dropToken(); throw Object.assign(new Error('drive-auth'), { auth: true }); }
    if (!r.ok) { let m = ''; try { m = (await r.json()).error.message; } catch (e) {} throw Object.assign(new Error('Google Drive: ' + (m || r.status)), { status: r.status }); }
    return r;
  }
  const dq = q => 'files?spaces=drive&fields=files(id)&q=' + encodeURIComponent(q);
  // Carpetas: ezSuite y adentro una por herramienta (ezSuite/ezPatterns, ezSuite/filterLab, ezSuite/Materia).
  // drive.file alcanza: la app crea sus propias carpetas y solo ve lo que creó ella.
  const folders = new Map();
  function findOrMake(name, parent, desc) {
    const key = (parent || '') + '/' + name;
    if (!folders.has(key)) folders.set(key, (async () => {
      const q = "name='" + name.replace(/'/g, "\\'") + "' and mimeType='application/vnd.google-apps.folder' and trashed=false" + (parent ? " and '" + parent + "' in parents" : '');
      const j = await (await gfetch(dq(q))).json();
      if (j.files && j.files[0]) return j.files[0].id;
      const r = await gfetch('files?fields=id', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(Object.assign({ name, mimeType: 'application/vnd.google-apps.folder' }, parent ? { parents: [parent] } : {}, desc ? { description: desc } : {})) });
      return (await r.json()).id;
    })().catch(e => { folders.delete(key); throw e; }));
    return folders.get(key);
  }
  // ezSuite/<App> para las imágenes y ezSuite/<App>/thumbs para las miniaturas (una imagen puede estar en varios proyectos).
  async function driveFolder(app, thumbs) {
    const root = await findOrMake(DRIVE_FOLDER, null, 'Imágenes de ezPatterns, filterLab y Materia (ezpatterns.app)');
    const sub = KIND_NAME()[APP_KIND[app]], dir = sub ? await findOrMake(sub, root) : root;
    return thumbs ? findOrMake('thumbs', dir) : dir;
  }
  const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif', 'image/bmp': '.bmp' };
  // Sube una imagen (si ya está en el Drive, por su huella, devuelve ese archivo) y devuelve su id de Drive.
  async function driveUpload(id, m, app, thumbs, parent) {
    const hex = id.replace(/^[a-z0-9]+:/, '');
    const j = await (await gfetch(dq("appProperties has { key='ezhash' and value='" + hex + "' } and trashed=false"))).json();
    if (j.files && j.files[0]) return j.files[0].id;
    const type = m.type || 'image/png';
    const meta = { name: String(m.name || 'imagen').replace(/\.[a-z0-9]{2,5}$/i, '') + (EXT[type] || ''), parents: [parent || await driveFolder(app || O.app, thumbs)], mimeType: type, appProperties: { ezhash: hex } };
    const UP = 'https://www.googleapis.com/upload/drive/v3/files';
    if (m.blob.size <= 4.5e6) {
      const bd = 'ezsuite' + Math.random().toString(36).slice(2);
      const body = new Blob(['--' + bd + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n' + JSON.stringify(meta) + '\r\n--' + bd + '\r\nContent-Type: ' + type + '\r\n\r\n', m.blob, '\r\n--' + bd + '--']);
      return (await (await gfetch(UP + '?uploadType=multipart&fields=id', { method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + bd }, body })).json()).id;
    }
    const r1 = await gfetch(UP + '?uploadType=resumable&fields=id', { method: 'POST', body: JSON.stringify(meta),
      headers: { 'Content-Type': 'application/json; charset=UTF-8', 'X-Upload-Content-Type': type } });
    const loc = r1.headers.get('Location'); if (!loc) throw new Error('Google Drive: sin URL de subida');
    return (await (await gfetch(loc, { method: 'PUT', body: m.blob })).json()).id;
  }
  // Sube las imágenes de unas referencias que todavía no estén en Drive. Devuelve cuántas cambiaron.
  async function uploadRefs(refs, app) {
    let n = 0;
    for (const slot of Object.keys(refs || {})) {
      const r = refs[slot]; if (!r || r.drive) continue;
      const m = await getMedia(r.id); if (!m) continue;
      r.drive = await driveUpload(r.id, m, app); n++;
    }
    return n;
  }
  // Trae de Drive las que faltan en este navegador y las deja guardadas acá.
  async function downloadRefs(refs, slots) {
    const files = {}, gone = [];
    for (const slot of slots) {
      const r = refs[slot]; if (!r || !r.drive) continue;
      try {
        const b = await (await gfetch('files/' + encodeURIComponent(r.drive) + '?alt=media')).blob();
        const type = r.type || b.type || 'image/png', blob = b.type ? b : new Blob([b], { type });
        await putMedia(r.id, { blob, type, name: r.name, w: r.w, h: r.h, bytes: blob.size, at: now(), drive: r.drive }); persist();
        files[slot] = new File([blob], r.name || slot, { type });
      } catch (e) { if (e.auth) throw e; gone.push(r.name || slot); }
    }
    return { files, gone };
  }
  // Sube a Drive las imágenes de todas las recetas de esta cuenta que todavía no estén (al activar la opción).
  async function driveBackfill() {
    if (!driveWanted()) return 0;
    let n = 0;
    for (const r of await allRows()) {
      if (r.deleted_at || r.owner !== user.id) continue;
      const refs = refsOf(r.recipe, kindApp(r.kind)); if (!refs) continue;
      const k = await uploadRefs(refs, kindApp(r.kind)); if (k) { n += k; await mergeDrive(r.id, r.recipe, kindApp(r.kind)); }
    }
    return n;
  }
  async function toggleDrive() {
    if (driveWanted()) {
      setDriveWanted(false); dropToken();
      toast(L('Listo: tus imágenes se guardan solo en este navegador. Las que ya están en tu Drive quedan ahí.', 'Done: your images are saved in this browser only. The ones already in your Drive stay there.'));
      refreshPanel(); return;
    }
    await driveToken(true);
    setDriveWanted(true);
    toast(L('Google Drive conectado: tus imágenes se guardan también en tu Drive, en la carpeta ' + DRIVE_FOLDER + '.', 'Google Drive connected: your images are also saved to your Drive, in the ' + DRIVE_FOLDER + ' folder.'));
    refreshPanel();
    const n = await driveBackfill();
    if (n) toast(L('Subí a tu Drive ' + n + ' imagen' + (n > 1 ? 'es' : '') + ' de tus proyectos.', 'Uploaded ' + n + ' image' + (n > 1 ? 's' : '') + ' from your projects to your Drive.'));
  }

  /* Volver a poner las imágenes de una receta en la herramienta (al abrir desde Mis proyectos). */
  // still(): sigue abierto el mismo proyecto. Si mientras se buscaban las imágenes se abrió otro, no se le ponen las de este.
  async function restoreInputs(recipe, still = () => true) {
    const refs = refsOf(recipe, O.app); if (!refs || !O.inputs) return false;
    const { files, missing } = await resolveInputs(refs);
    if (!still()) return false;
    if (Object.keys(files).length) await O.inputs(files, recipe);
    if (!missing.length) return true;
    const inDrive = missing.filter(s => refs[s].drive);
    if (DRIVE_ON && inDrive.length) {
      const fetchNow = async () => {
        const { files: f2, gone } = await downloadRefs(refs, inDrive);
        if (!still()) return;
        if (Object.keys(f2).length) await O.inputs(f2, recipe);
        if (gone.length) toast(L('No encontré en tu Drive: ' + gone.join(', ') + '. Cargala de nuevo.', 'Not found in your Drive: ' + gone.join(', ') + '. Load it again.'));
        else toast(L('Imágenes traídas de tu Google Drive.', 'Images loaded from your Google Drive.'));
      };
      if (tokWait) await tokWait.catch(() => {});
      if (cachedToken()) { try { await fetchNow(); return true; } catch (e) { if (!e.auth) { toast(errMsg(e)); return true; } } }
      askBar(L('Este proyecto usa ' + (inDrive.length > 1 ? inDrive.length + ' imágenes tuyas que están' : 'una imagen tuya que está') + ' en tu Google Drive.', 'This project uses ' + (inDrive.length > 1 ? inDrive.length + ' of your images' : 'an image of yours') + ' stored in your Google Drive.'),
        L('Traer de Drive', 'Get from Drive'), () => driveToken(true).then(fetchNow));
      return true;
    }
    toast(L('Este proyecto usa una imagen tuya que no está en este navegador: cargala de nuevo.', 'This project uses an image of yours that is not in this browser: load it again.'));
    return true;
  }
  async function needsDrive(r) {
    if (!DRIVE_ON || !user || !hasGoogle()) return false;
    const refs = refsOf(r.recipe, kindApp(r.kind)); if (!refs) return false;
    const { missing } = await resolveInputs(refs);
    return missing.some(sl => refs[sl] && refs[sl].drive);
  }
  // Barra con un botón (abrir la ventana de Google tiene que salir de un clic del usuario).
  function askBar(text, label, fn) {
    css(); document.querySelectorAll('.ezc-ask').forEach(x => x.remove());
    const b = document.createElement('div'); b.className = 'ezc ezc-ask'; b.setAttribute('role', 'status');
    b.innerHTML = '<span></span><button type="button" class="ezc-btn ezc-pri"></button><button type="button" class="ezc-x" aria-label="Cerrar">×</button>';
    b.querySelector('span').textContent = text; const go = b.querySelector('.ezc-pri'); go.textContent = label;
    go.onclick = () => { go.disabled = true; fn().then(() => b.remove(), e => { go.disabled = false; toast(errMsg(e)); }); };
    b.querySelector('.ezc-x').onclick = () => b.remove();
    document.body.appendChild(b);
  }


  /* ---------- Recargar imágenes (botón de la biblioteca) ----------
     Para cada proyecto de tu cuenta: trae de Drive la miniatura que falte acá; si no existe en ningún lado, la arma
     (ezPatterns con su motor, filterLab corriendo el grafo sobre su imagen, Materia con su imagen base); y con Drive
     prendido sube a ezSuite/<App>/thumbs las miniaturas y a ezSuite/<App> las imágenes que todavía no estén. */
  let refreshing = null;
  function refreshImages(opts = {}) {
    if (refreshing) return refreshing;
    const useDrive = DRIVE_ON && !!user && hasGoogle() && driveWanted();
    const tokP = useDrive && !cachedToken() ? driveToken(true) : Promise.resolve();   // dentro del clic
    refreshing = (async () => {
      let drive = useDrive;
      try { await tokP; } catch (e) { drive = false; toast(L('Sin permiso de Drive: solo se arman las miniaturas en este navegador. ', 'No Drive permission: thumbnails are only built in this browser. ') + errMsg(e)); }
      const uid = user && user.id;
      const rows = (await allRows()).filter(r => !r.deleted_at && (!r.owner || r.owner === uid) && (!opts.kind || r.kind === opts.kind));
      let made = 0, fetched = 0, up = 0, fail = 0, i = 0;
      for (const r of rows) {
        i++; if (opts.progress) try { opts.progress(i, rows.length); } catch (e) {}
        try {
          const app = kindApp(r.kind), blk = BLOCK[app];
          let b = await getThumb(r.id);
          if (!b && drive) { b = await driveThumb(r); if (b) fetched++; }
          if (!b) { b = await buildThumb(r, drive).catch(e => { console.warn('ezcloud: miniatura', r.name, e); return null; }); if (b) { await putThumb(r.id, b); made++; } else fail++; }
          if (!drive || r.owner !== uid) continue;
          let ch = 0; const refs = refsOf(r.recipe, app);
          if (refs) ch += await uploadRefs(refs, app);
          if (b && !(r.recipe[blk] && r.recipe[blk].thumb && r.recipe[blk].thumb.drive)) {
            const fid = await driveUpload(await hashOf(b), { blob: b, type: b.type || 'image/webp', name: r.name + ' (miniatura)' }, app, true);
            r.recipe[blk] = Object.assign({}, r.recipe[blk], { thumb: { drive: fid } }); ch++;
          }
          if (ch) { up += ch; await mergeDrive(r.id, r.recipe, app); }
        } catch (e) { fail++; console.warn('ezcloud: recargar', r.name, e); if (e && e.auth) drive = false; }
      }
      changed(); refreshPanel();
      const parts = [];
      if (made) parts.push(L(made + ' miniatura' + (made > 1 ? 's armadas' : ' armada'), made + ' thumbnail' + (made > 1 ? 's' : '') + ' built'));
      if (fetched) parts.push(L(fetched + ' traída' + (fetched > 1 ? 's' : '') + ' de Drive', fetched + ' from Drive'));
      if (up) parts.push(L(up + ' archivo' + (up > 1 ? 's subidos' : ' subido') + ' a Drive', up + ' file' + (up > 1 ? 's' : '') + ' uploaded to Drive'));
      if (fail) parts.push(L(fail + ' sin imagen (abrilos y cargá la imagen)', fail + ' without image (open them and load the image)'));
      toast(parts.length ? L('Imágenes recargadas: ', 'Images reloaded: ') + parts.join(' · ') + '.' : L('Todo al día: no faltaba ninguna imagen.', 'All up to date: no image was missing.'));
      return { made, fetched, up, fail };
    })().finally(() => { refreshing = null; });
    return refreshing;
  }
  // Las imágenes de un proyecto como archivos (de este navegador o, si hace falta, de Drive).
  async function projectFiles(r, app, drive) {
    const refs = refsOf(r.recipe, app); if (!refs) return {};
    const { files, missing } = await resolveInputs(refs);
    if (missing.length && drive) Object.assign(files, (await downloadRefs(refs, missing.filter(sl => refs[sl].drive))).files);
    return files;
  }
  async function bitmapThumb(blob) { const bm = await createImageBitmap(blob); const t = await thumbBlob(bm); if (bm.close) bm.close(); return t; }
  async function buildThumb(r, drive) {
    const app = kindApp(r.kind), rc = r.recipe || {};
    if (r.kind === 'pattern') return makeThumb(r);
    const files = await projectFiles(r, app, drive);
    const ezImg = async () => { const cv = await (await EzLab.ezpatterns()).render(rc.ezpatterns, 768); return new Promise(res => cv.toBlob(res, 'image/png')); };
    if (r.kind === 'filter') {
      const g = rc.filterlab && rc.filterlab.graph; if (!g || !window.EzLab || !EzLab.filterlab) return null;
      const img = files['img:0'] || (rc.ezpatterns ? await ezImg() : null); if (!img) return null;
      return bitmapThumb(await (await EzLab.filterlab()).render(g, img));
    }
    // Materia: la imagen base (o el diseño de ezPatterns del que sale).
    const src = files.src || (rc.ezpatterns && window.EzLab ? await ezImg() : null);
    return src ? bitmapThumb(src) : null;
  }
  const ICON_RELOAD = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 4v5h-5"/></svg>';
  // Botón "Recargar imágenes" para poner en una biblioteca.
  function reloadButton(opts = {}) {
    css();
    const b = document.createElement('button'); b.type = 'button'; b.className = 'ezc-reload ' + (opts.className || '');
    b.innerHTML = ICON_RELOAD + '<span></span>'; const t = b.querySelector('span'), label = L('Recargar imágenes', 'Reload images');
    t.textContent = label; b.title = L('Arma las miniaturas que falten y las sube a tu Google Drive', 'Builds missing thumbnails and uploads them to your Google Drive');
    b.onclick = () => { b.disabled = true; b.classList.add('ezc-spin');
      refreshImages({ kind: opts.kind, progress: (i, n) => { t.textContent = L('Recargando ', 'Reloading ') + i + '/' + n + '…'; } })
        .catch(e => toast(errMsg(e))).finally(() => { b.disabled = false; b.classList.remove('ezc-spin'); t.textContent = label; }); };
    return b;
  }

  /* ---------- Supabase (se carga solo si hace falta) ---------- */
  let sbp = null, user = null;
  const tokenKey = () => { try { return 'sb-' + new URL(SUPABASE_URL).hostname.split('.')[0] + '-auth-token'; } catch (e) { return ''; } };
  const hasStoredSession = () => { try { return !!localStorage.getItem(tokenKey()); } catch (e) { return false; } };
  const isCallback = () => !!pendingCode;
  // Si Supabase o Google devolvieron un error (?error_description=... o #error_description=...), se muestra en vez de fallar callado.
  function callbackError() {
    const m = /[?&#]error_description=([^&#]*)/.exec(location.search + location.hash); if (!m) return null;
    let t = m[1]; try { t = decodeURIComponent(t.replace(/\+/g, ' ')); } catch (e) {}
    try { history.replaceState(null, '', location.pathname); } catch (e) {}
    return t;
  }
  function loadScript(src) {
    return new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(new Error('no se pudo cargar ' + src)); document.head.appendChild(s); });
  }
  // El ?code= de la vuelta del login se toma apenas carga este script (antes de que la herramienta toque la URL)
  // y se cambia por la sesión a mano, así un error se muestra en vez de perderse.
  let pendingCode = null;
  try { const u = new URL(location.href); pendingCode = u.searchParams.get('code');
    if (pendingCode) { u.searchParams.delete('code'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); } } catch (e) {}
  function client() {
    if (!ENABLED) return Promise.reject(new Error(L('El inicio de sesión todavía no está activado.', 'Sign-in is not enabled yet.')));
    if (sbp) return sbp;
    sbp = (async () => {
      if (!window.supabase) await loadScript(SUPABASE_JS);
      const c = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false } });
      if (pendingCode) {
        const code = pendingCode; pendingCode = null;
        const { error } = await c.auth.exchangeCodeForSession(code);
        if (error) { console.warn('ezcloud: exchangeCodeForSession', error); setTimeout(() => toast(L('No se pudo iniciar sesión: ', 'Sign-in failed: ') + errMsg(error)), 600); }
      }
      const { data } = await c.auth.getSession();
      setUser(data && data.session ? data.session.user : null);
      c.auth.onAuthStateChange((ev, session) => setUser(session ? session.user : null));
      return c;
    })();
    sbp.catch(() => { sbp = null; });
    return sbp;
  }
  function setUser(u) {
    const was = user && user.id; user = u || null;
    renderButtons(); if ((user && user.id) !== was) changed();
    if (user && user.id !== was) afterLogin();
    if (user && DRIVE_ON && hasGoogle()) setTimeout(() => gis().catch(() => {}), 800);   // así la ventana de Google sale dentro del clic
  }
  function returnTo() { return location.origin + location.pathname + location.search.replace(/([?&])code=[^&]*&?/, '$1').replace(/[?&]$/, ''); }
  async function loginGoogle() {
    const c = await client();
    const { error } = await c.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: returnTo() } });
    if (error) throw error;
  }
  async function loginEmail(email) {
    const c = await client();
    const { error } = await c.auth.signInWithOtp({ email, options: { emailRedirectTo: returnTo() } });
    if (error) throw error;
  }
  async function logout() {
    const c = await client(); const uid = user && user.id;
    await c.auth.signOut();
    // Lo de esta cuenta deja de estar en este navegador (lo que no tiene dueño queda).
    // Sus imágenes de Archivos quedan anotadas: sin los proyectos parecerían sin uso (ver fileLocked).
    if (uid) {
      const mine = await fileUsage(), rows = new Set((await allRows()).filter(r => r.owner === uid).map(r => r.id));
      for (const id of Object.keys(mine.use)) if (mine.use[id].some(p => rows.has(p.id))) await patchMedia(id, { acct: uid });
      for (const id of rows) await delRow(id);
    }
    try { localStorage.removeItem('ezcloud.sync.' + uid); } catch (e) {}
    dropToken(); gcMedia();
    toast(L('Saliste de tu cuenta.', 'Signed out.'));
    refreshPanel();
  }

  /* ---------- Sincronización ---------- */
  const COLS = 'id,name,kind,recipe,needs_input,tags,favorite,project_id,created_at,updated_at,deleted_at';
  const toServer = (r, gids) => ({ id: r.id, name: r.name, kind: r.kind, recipe: r.recipe, needs_input: !!r.needs_input, project_id: r.project_id && gids.has(r.project_id) ? r.project_id : null, created_at: r.created_at, updated_at: r.updated_at, deleted_at: r.deleted_at || null });
  let syncing = null;
  function sync() {
    if (!user) return Promise.resolve();
    if (syncing) return syncing;
    syncing = (async () => {
      const c = await client(), uid = user.id, key = 'ezcloud.sync.' + uid;
      const gids = await syncGroups(c, uid);
      let since = null; try { since = localStorage.getItem(key); } catch (e) {}
      let q = c.from('recipes').select(COLS).order('updated_at', { ascending: true }).limit(1000);
      if (since) q = q.gt('updated_at', since);
      const { data, error } = await q; if (error) throw error;
      let seen = since || '';
      for (const s of data || []) {
        s.updated_at = new Date(s.updated_at).toISOString(); s.created_at = new Date(s.created_at).toISOString();
        if (s.deleted_at) s.deleted_at = new Date(s.deleted_at).toISOString();
        if (s.updated_at > seen) seen = s.updated_at;
        // Se decide con la fila de este momento (no con la leída al empezar): un guardado hecho mientras tanto no se pisa.
        await casRow(s.id, (l, st) => {
          if (!(!l || (!l.dirty && l.updated_at !== s.updated_at) || (l.dirty && s.updated_at > l.updated_at))) return null;
          // Las dos cambiaron: se guarda también la de acá como copia, porque una receta es barata.
          if (l && l.dirty && s.updated_at > l.updated_at) st.put(Object.assign({}, l, { id: uuid(), name: l.name + L(' (este navegador)', ' (this browser)') }));
          return Object.assign({}, s, { owner: uid, dirty: false, snap: Date.parse(s.updated_at) || 0 });
        });
      }
      const dirty = (await allRows()).filter(r => r.owner === uid && r.dirty);
      if (dirty.length) {
        const { error: e2 } = await c.from('recipes').upsert(dirty.map(r => toServer(r, gids))); if (e2) throw e2;
        // Solo se marca como subida si no cambió mientras subía; si cambió, queda pendiente para la próxima.
        for (const r of dirty) await casRow(r.id, l => l && l.dirty && l.updated_at === r.updated_at ? Object.assign({}, l, { dirty: false }) : null);
      }
      // Margen de 10 minutos por si los relojes de dos computadoras no coinciden.
      if (seen) try { localStorage.setItem(key, new Date(Date.parse(seen) - 6e5).toISOString()); } catch (e) {}
    })().finally(() => { syncing = null; refreshPanel(); });
    return syncing;
  }
  // Grupos: son pocos, así que se suben los cambios de acá y después se trae la lista entera. Devuelve los ids que existen en el
  // servidor (una receta que apunte a un grupo que ya no está se sube sin grupo, para no chocar con la clave foránea).
  async function syncGroups(c, uid) {
    const mine = (await allGroups()).filter(g => g.owner === uid);
    const del = mine.filter(g => g.deleted);
    if (del.length) { const { error } = await c.from('projects').delete().in('id', del.map(g => g.id)); if (error) throw error; for (const g of del) await delGroup(g.id); }
    const dirty = mine.filter(g => g.dirty && !g.deleted);
    if (dirty.length) {
      const { error } = await c.from('projects').upsert(dirty.map(g => ({ id: g.id, name: g.name, created_at: g.created_at, updated_at: g.updated_at })));
      if (error) throw error;
      for (const g of dirty) await putGroup(Object.assign(g, { dirty: false }));
    }
    const { data, error } = await c.from('projects').select('id,name,color,created_at,updated_at'); if (error) throw error;
    const ids = new Set((data || []).map(g => g.id)), local = new Map((await allGroups()).map(g => [g.id, g]));
    for (const g of local.values()) if (g.owner === uid && !g.dirty && !g.deleted && !ids.has(g.id)) await delGroup(g.id);
    for (const sg of data || []) { const l = local.get(sg.id); if (!l || (!l.dirty && !l.deleted)) await putGroup(Object.assign({}, sg, { owner: uid, dirty: false })); }
    return ids;
  }
  async function afterLogin() {
    const uid = user.id;
    const orphans = (await allRows()).filter(r => !r.owner && !r.deleted_at);
    if (orphans.length && confirmBox(L('Tenés ' + orphans.length + ' receta' + (orphans.length > 1 ? 's' : '') + ' guardada' + (orphans.length > 1 ? 's' : '') + ' en este navegador. ¿Las subo a tu cuenta?',
      'You have ' + orphans.length + ' recipe' + (orphans.length > 1 ? 's' : '') + ' saved in this browser. Upload them to your account?'))) {
      for (const r of orphans) await putRow(Object.assign(r, { owner: uid, dirty: true }));
    }
    for (const g of await allGroups()) if (!g.owner) await putGroup(Object.assign(g, { owner: uid, dirty: true }));
    sync().then(() => toast(L('Sesión iniciada: tus recetas están sincronizadas.', 'Signed in: your recipes are synced.')), e => toast(errMsg(e)));
  }
  // Por ahora confirm() nativo: es una sola pregunta, al entrar por primera vez en este navegador.
  function confirmBox(msg) { try { return window.confirm(msg); } catch (e) { return false; } }

  /* ---------- Guardar / abrir ---------- */
  const curKey = () => 'ezcloud.current.' + O.app;
  const getCurrent = () => { try { return sessionStorage.getItem(curKey()); } catch (e) { return null; } };
  const setCurrent = id => { try { id ? sessionStorage.setItem(curKey(), id) : sessionStorage.removeItem(curKey()); } catch (e) {} };

  async function save(opts = {}) {
    // auto: guardado automático. Sin avisos, sin ventana de Google y sin subir ya: eso lo hace autoCloud cada 2 minutos.
    // Devuelve null si no cambió nada respecto de lo guardado.
    const auto = !!opts.auto;
    // El permiso de Drive se pide ya, dentro del clic (después el navegador bloquearía la ventana de Google).
    const tokP = !auto && driveWanted() ? driveToken(true).catch(e => e) : null;
    // Todo lo que se guarda se lee ya, antes del primer await: si mientras tanto se abre otro proyecto, esta receta, sus
    // imágenes y el id siguen siendo del mismo proyecto. gen: la sesión de guardado automático a la que pertenece.
    const cur = O.current && O.current();
    const { recipe, needs_input } = prepare(cur);
    const kind = cur.kind || APP_KIND[O.app];
    const gen = autoGen, inpNow = cur.inputs ? (typeof cur.inputs === 'function' ? cur.inputs() : cur.inputs) : null;
    const thumbNow = auto ? null : cur.thumb; // en el automático la miniatura se toma al final, solo si no se cambió de proyecto
    let sigNow = null; if (!auto) try { sigNow = autoSig(); } catch (e) {} // lo que se cambie mientras se guarda queda pendiente
    // snap: cuándo se tomó esta receta. startCur: qué proyecto estaba abierto al apretar Guardar.
    const snap = nextSnap(), startCur = getCurrent();
    let id = auto ? autoId : opts.asNew ? null : startCur, prev = id ? await getRow(id) : null;
    if (prev && (prev.deleted_at || prev.kind !== kind)) prev = null;
    if (auto && !prev) return null;
    // Imágenes del usuario: quedan en este navegador; la receta guarda solo la referencia.
    let refs = null;
    if (cur.inputs) {
      const inp = await inpNow;
      refs = await keepInputs(inp, prev && refsOf(prev.recipe, kindApp(kind)), auto);
      const blk = BLOCK[kindApp(kind)];
      if (Object.keys(refs).length) { recipe[blk] = Object.assign({}, recipe[blk], { inputs: refs }); }
      else { refs = null; if (recipe[blk]) delete recipe[blk].inputs; }
    }
    if (auto) {
      // La miniatura de Drive se mantiene hasta que autoCloud suba la nueva.
      const blk = BLOCK[kindApp(kind)], pt = prev.recipe && prev.recipe[blk] && prev.recipe[blk].thumb;
      if (pt) recipe[blk] = Object.assign({}, recipe[blk], { thumb: pt });
      if (canon(noThumb(recipe, blk)) === canon(noThumb(prev.recipe, blk)) && !!prev.needs_input === needs_input) return null;
    }
    const name = String(opts.name || (prev && prev.name) || cur.name || L('Sin nombre', 'Untitled')).trim().slice(0, 120) || L('Sin nombre', 'Untitled');
    const t = now();
    const rid = prev ? prev.id : uuid();
    // Se escribe sobre la fila de ESTE momento, en una sola transacción: se conservan el grupo, el nombre o la estrella
    // que se hayan cambiado mientras tanto, y si ya hay guardada una receta tomada después que esta, no se pisa.
    let newer = null;
    const wrote = await casRow(rid, old => {
      if (old && old.deleted_at) return null;          // borrado mientras se guardaba: no se resucita
      if (prev && !old) return null;
      if (old && snapOf(old) > snap) { newer = old; return null; }
      return Object.assign({ tags: [], favorite: false, created_at: t }, old || {}, {
        id: rid, name: opts.name ? name : old ? old.name : name, kind, recipe, needs_input,
        updated_at: t, deleted_at: null, owner: user ? user.id : null, dirty: !!user, snap });
    });
    if (auto) {
      // Guardado automático: escribe solo en su proyecto y nunca cambia cuál está abierto (puede haberse abierto otro).
      // STALE: ya había una versión más nueva; no cuenta como guardado y el próximo tic vuelve a mirar.
      if (!wrote) return newer ? STALE : null;
      const th = gen === autoGen && autoId === rid && cur.thumb && await thumbBlob(cur.thumb).catch(() => null);
      if (th) await putThumb(rid, th);
      refreshPanel(); return wrote;
    }
    if (!wrote && !newer) throw new Error(L('El proyecto se borró mientras se guardaba.', 'The project was deleted while saving.'));
    const row = wrote || newer;
    // Solo pasa a ser el proyecto abierto si mientras se guardaba no se abrió otro: un guardado viejo no cambia de proyecto.
    // Se mira antes de la miniatura y otra vez justo antes de cambiar de proyecto: la miniatura también tarda.
    const same = () => gen === autoGen && getCurrent() === startCur;
    const th = same() && thumbNow && await thumbBlob(thumbNow); if (th && wrote) await putThumb(rid, th);
    if (same()) { setCurrent(rid); bumpAuto(); autoId = rid; autoArm = 0; cloudDue = driveDue = false; autoSaved = autoSeen = sigNow; startAuto(); }
    if (user) sync().catch(e => toast(errMsg(e)));
    const toDrive = !!(tokP && refs && Object.values(refs).some(r => !r.drive));
    toast((prev ? L('Guardado: ', 'Saved: ') : L('Guardado en Mis proyectos: ', 'Saved to My projects: ')) + name
      + (refs ? (toDrive ? L(' · subiendo tus imágenes a tu Google Drive…', ' · uploading your images to your Google Drive…') : tokP ? '' : L(' · tus imágenes quedan en este navegador', ' · your images stay in this browser'))
        : needs_input ? L(' (tu imagen no se guarda: al abrirla te la va a pedir)', ' (your image is not stored: you will be asked for it when opening)') : ''));
    refreshPanel();
    // Con Drive: las imágenes y también la miniatura (para verla en Mis proyectos desde otra computadora).
    if (tokP) tokP.then(async t => {
      if (t instanceof Error) throw t;
      await pushDrive(row, th, refs);
      if (toDrive) toast(L('Imágenes guardadas en tu Google Drive (carpeta ' + DRIVE_FOLDER + ').', 'Images saved to your Google Drive (' + DRIVE_FOLDER + ' folder).'));
    }).catch(e => { if (toDrive) toast(L('No se pudieron subir las imágenes a Drive (quedan en este navegador): ', 'Could not upload the images to Drive (they stay in this browser): ') + errMsg(e)); else console.warn('ezcloud: miniatura a Drive', e); });
    return row;
  }
  // Sube a Drive las imágenes que falten y la miniatura actual; la miniatura anterior va a la papelera de Drive.
  async function pushDrive(row, th, refs) {
    const app = kindApp(row.kind), blk = BLOCK[app];
    refs = refs || (row.recipe[blk] && row.recipe[blk].inputs) || null;
    let ch = refs ? await uploadRefs(refs, app) : 0;
    th = th || await getThumb(row.id);
    if (th) {
      const fid = await driveUpload(await hashOf(th), { blob: th, type: th.type || 'image/webp', name: row.name + ' (miniatura)' }, app, true);
      const old = row.recipe[blk] && row.recipe[blk].thumb && row.recipe[blk].thumb.drive;
      if (old !== fid) { row.recipe[blk] = Object.assign({}, row.recipe[blk], { thumb: { drive: fid } }); ch++; if (old) trashDrive(old, row.id); }
    }
    if (ch) await mergeDrive(row.id, row.recipe, app);
    return ch;
  }
  async function trashDrive(fid, rowId) {
    try {
      const used = (await allRows()).some(r => r.id !== rowId && !r.deleted_at && JSON.stringify(r.recipe || {}).includes('"' + fid + '"'));
      if (!used) await gfetch('files/' + encodeURIComponent(fid), { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ trashed: true }) });
    } catch (e) { console.warn('ezcloud: miniatura vieja en Drive', e); }
  }
  const canon = v => Array.isArray(v) ? '[' + v.map(canon).join(',') + ']' : v && typeof v === 'object'
    ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + canon(v[k])).join(',') + '}' : JSON.stringify(v);
  function noThumb(recipe, blk) {
    const r = Object.assign({}, recipe || {}); if (r[blk] && r[blk].thumb) { r[blk] = Object.assign({}, r[blk]); delete r[blk].thumb; } return r;
  }

  /* ---------- Guardado automático ---------- */
  // Solo el proyecto que se abrió o se guardó en esta página (ya tiene nombre): al recargar nunca se pisa con lo que haya.
  // En este navegador: unos segundos después de cada cambio. En la cuenta (y Drive): cada 2 minutos si hubo cambios, y al salir de la pestaña.
  const AUTO_TICK = 2500, AUTO_QUIET = 2000, AUTO_CLOUD = 12e4;
  // autoGen cambia cada vez que cambia el proyecto del guardado automático: lo que termina tarde de un guardado anterior
  // no toca el estado del nuevo. autoFail/autoRetry: tras un error se reintenta, esperando cada vez más (hasta 1 minuto).
  let autoGen = 0, autoFail = 0, autoRetry = 0;
  const STALE = { stale: true };
  function bumpAuto() { autoGen++; autoFail = 0; autoRetry = 0; }
  let autoId = null, autoSeen = null, autoSaved = null, autoAt = 0, autoArm = 0, autoBusy = null, autoTimer = null,
    cloudDue = false, driveDue = false, cloudAt = 0, mainBtn = null, badgeEl = null, badgeT = 0;
  const objIds = new WeakMap(); let objN = 0;
  const oid = o => { if (!o || typeof o !== 'object') return String(o); if (!objIds.has(o)) objIds.set(o, ++objN); return objIds.get(o); };
  // Huella barata de lo que se ve: la receta y qué imagen hay en cada ranura (por identidad, sin leer los píxeles).
  function autoSig() {
    const cur = O.current && O.current(); if (!cur || !cur.recipe) return null;
    let s = JSON.stringify(cur.recipe);
    try {
      const inp = typeof cur.inputs === 'function' ? cur.inputs() : cur.inputs;
      if (inp && typeof inp.then !== 'function') for (const k of Object.keys(inp).sort()) { const v = inp[k]; if (v) s += '|' + k + ':' + oid(v.src || v) + ':' + (v.name || ''); }
    } catch (e) {}
    return s;
  }
  function arm(id) { bumpAuto(); autoId = id; autoSeen = autoSaved = null; autoArm = Date.now() + 5000; cloudDue = driveDue = false; startAuto(); }
  function startAuto() {
    if (autoTimer) return;
    autoTimer = setInterval(autoTick, AUTO_TICK);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') autoFlush(); });
    window.addEventListener('pagehide', autoFlush);
  }
  function autoLive() { if (autoId && getCurrent() !== autoId) stopAuto(); return !!autoId; }
  function stopAuto() { bumpAuto(); autoId = null; }
  function autoTick() {
    if (!autoLive() || autoBusy || document.visibilityState === 'hidden') return;
    let s; try { s = autoSig(); } catch (e) { return; } if (s == null) return;
    const t = Date.now();
    // Recién abierto: la app todavía está dibujando y poniendo las imágenes; eso no es un cambio.
    if (t < autoArm || autoSaved == null) { autoSaved = autoSeen = s; return; }
    if (s !== autoSeen) { autoSeen = s; autoAt = t; return; }
    if (s !== autoSaved) { if (t - autoAt >= AUTO_QUIET && t >= autoRetry) autoSave(s); }
    else if ((cloudDue || driveDue) && t - cloudAt >= AUTO_CLOUD) autoCloud();
  }
  function autoSave(s) {
    badge('saving');
    const gen = autoGen;
    autoBusy = save({ auto: true }).then(r => {
      if (gen !== autoGen) return; // mientras guardaba se abrió otro proyecto: su estado no se toca
      if (r === STALE) { badge('saved'); return; } // ya hay guardada una versión más nueva: el próximo tic compara de nuevo
      autoSaved = s; autoFail = 0; autoRetry = 0;
      if (r) { cloudDue = !!user; driveDue = DRIVE_ON && !!user && driveWanted(); }
      badge('saved');
    }, e => {
      // Un error (IndexedDB llena o bloqueada, etc.) NO cuenta como guardado: autoSaved queda como estaba y se reintenta.
      console.warn('ezcloud: guardado automático', e);
      if (gen !== autoGen) return;
      autoFail++; autoRetry = Date.now() + Math.min(60000, 2500 * 2 ** (autoFail - 1));
      badge('error', errMsg(e));
    }).finally(() => { autoBusy = null; });
    return autoBusy;
  }
  function autoCloud(quick) {
    cloudAt = Date.now();
    const wantSync = cloudDue, wantDrive = driveDue && DRIVE_ON && !!user && driveWanted() && !!cachedToken();
    cloudDue = false; if (wantDrive) driveDue = false;
    const p = (async () => {
      if (wantSync) await sync();
      const r = wantDrive && autoId && await getRow(autoId);
      if (r && !r.deleted_at) { const d = pushDrive(r); if (!quick) await d; else d.catch(() => {}); }
    })().catch(e => { console.warn('ezcloud: subida automática', e); if (wantSync) cloudDue = true; if (wantDrive) driveDue = true; });
    if (!quick) autoBusy = p.finally(() => { autoBusy = null; });
    return p;
  }
  // Al cambiar de pestaña o cerrar: lo que falte se guarda ya y se sube a la cuenta sin esperar los 2 minutos.
  async function autoFlush() {
    if (!autoLive()) return;
    try {
      if (autoBusy) await autoBusy;
      const s = autoSig();
      if (s != null && autoSaved != null && Date.now() >= autoArm && s !== autoSaved) await autoSave(s);
      if (cloudDue || driveDue) await autoCloud(true);
    } catch (e) {}
  }
  // Indicador chico al lado del botón de la cuenta: "Guardando…" y después "Guardado", que se apaga solo.
  function badge(st, why) {
    if (!mainBtn || !mainBtn.isConnected) return;
    if (!badgeEl) { badgeEl = document.createElement('span'); badgeEl.className = 'ezc-auto'; badgeEl.setAttribute('role', 'status'); mainBtn.appendChild(badgeEl); }
    clearTimeout(badgeT);
    badgeEl.dataset.st = st;
    badgeEl.textContent = st === 'saving' ? L('Guardando…', 'Saving…') : st === 'saved' ? '✓ ' + L('Guardado', 'Saved') : L('No se guardó', 'Not saved');
    badgeEl.title = st === 'error' ? (why || '') : L('Guardado automático en Mis proyectos', 'Autosaved to My projects');
    badgeEl.classList.add('ezc-on');
    if (st !== 'saving') badgeT = setTimeout(() => badgeEl.classList.remove('ezc-on'), st === 'error' ? 6000 : 2500);
  }
  async function update(id, patch) {
    const r = await casRow(id, r => r && Object.assign({}, r, typeof patch === 'function' ? patch(r) : patch, { updated_at: now(), dirty: !!user && r.owner === (user && user.id) }));
    if (!r) return; if (user) sync().catch(e => toast(errMsg(e))); refreshPanel();
  }
  // Lo subido a Drive (ids de las imágenes y de la miniatura) se suma a la receta que esté guardada AHORA: si mientras se
  // subía se guardó una versión más nueva, no se vuelve a la vieja. Solo se marca una imagen si sigue siendo la misma.
  function mergeDrive(id, recipe, app) {
    const blk = BLOCK[app], src = (recipe && recipe[blk]) || {};
    return update(id, r => {
      const rec = JSON.parse(JSON.stringify(r.recipe || {})), b = rec[blk] = rec[blk] || {};
      if (src.thumb && src.thumb.drive) b.thumb = { drive: src.thumb.drive };
      for (const [slot, ref] of Object.entries(src.inputs || {})) {
        const cur = b.inputs && b.inputs[slot];
        if (ref && ref.drive && cur && cur.id === ref.id && !cur.drive) cur.drive = ref.drive;
      }
      return { recipe: rec };
    });
  }
  /* Grupos */
  const gName = n => String(n || '').trim().slice(0, 120) || L('Grupo sin nombre', 'Untitled group');
  async function groups() {
    const uid = user && user.id, col = new Intl.Collator(en() ? 'en' : 'es', { numeric: true, sensitivity: 'base' });
    return (await allGroups()).filter(g => !g.deleted && (!g.owner || g.owner === uid)).sort((a, b) => col.compare(a.name, b.name));
  }
  async function addGroup(name) {
    const t = now(), g = { id: uuid(), name: gName(name || L('Grupo nuevo', 'New group')), created_at: t, updated_at: t, owner: user ? user.id : null, dirty: !!user };
    await putGroup(g); if (user) sync().catch(e => toast(errMsg(e))); refreshPanel(); return g;
  }
  async function renameGroup(id, name) {
    const g = (await allGroups()).find(x => x.id === id); if (!g) return;
    Object.assign(g, { name: gName(name), updated_at: now(), dirty: !!user && g.owner === user.id });
    await putGroup(g); if (user) sync().catch(e => toast(errMsg(e))); refreshPanel();
  }
  // Borrar un grupo no borra sus proyectos: quedan sin grupo.
  async function removeGroup(id) {
    const g = (await allGroups()).find(x => x.id === id); if (!g) return;
    const t = now(), mine = !!user && g.owner === user.id;
    for (const r of await allRows()) if (r.project_id === id) await putRow(Object.assign(r, { project_id: null, updated_at: t, dirty: !!user && r.owner === user.id }));
    if (mine) await putGroup(Object.assign(g, { deleted: true, updated_at: t })); else await delGroup(id);
    if (user) sync().catch(e => toast(errMsg(e))); refreshPanel();
  }
  async function setGroup(id, gid) {
    const r = await getRow(id); if (!r || (r.project_id || null) === (gid || null)) return;
    await update(id, { project_id: gid || null });
  }
  // Vista del panel y de la Biblioteca de filterLab: 'big' (fichas grandes), 'small' (chicas) o 'list' (filas). Grupos plegados.
  const VIEWS = ['big', 'small', 'list'];
  function getView() { try { const v = localStorage.getItem('ezcloud.view'); return VIEWS.includes(v) ? v : 'small'; } catch (e) { return 'small'; } }
  function setView(v) { if (!VIEWS.includes(v)) return; try { localStorage.setItem('ezcloud.view', v); } catch (e) {} refreshPanel(); }
  function folded() { try { return new Set(JSON.parse(localStorage.getItem('ezcloud.folded') || '[]')); } catch (e) { return new Set(); } }
  function setFolded(gid, on) { const f = folded(); on ? f.add(gid) : f.delete(gid); try { localStorage.setItem('ezcloud.folded', JSON.stringify([...f])); } catch (e) {} }
  async function remove(id) {
    const r = await getRow(id); if (!r) return;
    if (r.owner && user && r.owner === user.id) await update(id, { deleted_at: now() });
    else { await delRow(id); refreshPanel(); }
    if (getCurrent() === id) setCurrent(null);
    if (autoId === id) stopAuto();
    gcMedia();
  }
  async function duplicate(id) {
    const r = await getRow(id); if (!r) return;
    const t = now(), c = Object.assign({}, r, { id: uuid(), name: r.name + L(' (copia)', ' (copy)'), created_at: t, updated_at: t, dirty: !!user, owner: user ? user.id : null });
    await putRow(c); const th = await getThumb(id); if (th) await putThumb(c.id, th);
    if (user) sync().catch(e => toast(errMsg(e))); refreshPanel();
  }
  // Los proyectos se abren de a uno y en el orden en que se pidieron: si uno tarda (Drive, servidor) y mientras tanto se abre
  // otro, el lento no puede terminar de dibujarse encima del nuevo (y el guardado automático guardaría uno en el otro).
  let openChain = Promise.resolve();
  function open(id) { const p = openChain.then(() => openNow(id)); openChain = p.catch(() => {}); return p; }
  async function openNow(id) {
    const r = await getRow(id); if (!r) return;
    const target = KINDS[r.kind];
    // Otra computadora: si faltan imágenes que están en tu Drive, el permiso se pide ya, dentro del clic que abre el
    // proyecto (fuera de un clic el navegador bloquea la ventana de Google). Con permiso vigente se traen solas.
    const pre = await needsDrive(r);
    if (pre && !cachedToken()) driveToken(true).catch(() => {});
    closePanel();
    if (target === O.app && O.open) {
      // Si la receta no se puede abrir, la app deja su mesa como estaba: el proyecto abierto sigue siendo el anterior, con su
      // guardado automático tal cual (si no, el próximo guardado escribiría la mesa vieja dentro del proyecto que falló).
      const prevId = getCurrent(), prevAuto = { autoId, autoSeen, autoSaved, autoArm, autoAt, cloudDue, driveDue };
      setCurrent(r.id); stopAuto();
      try { await O.open(r); }
      catch (e) {
        if (getCurrent() === r.id) {
          setCurrent(prevId);
          if (prevId && prevAuto.autoId === prevId) { bumpAuto(); ({ autoId, autoSeen, autoSaved, autoArm, autoAt, cloudDue, driveDue } = prevAuto); startAuto(); }
        }
        toast(errMsg(e)); return;
      }
      const had = await restoreInputs(r.recipe, () => getCurrent() === r.id);
      if (getCurrent() === r.id) arm(r.id);
      // Sin miniatura en este navegador: se arma con lo que se ve, cuando termina de dibujar.
      getThumb(r.id).then(b => { if (!b) setTimeout(async () => { try { const cur = O.current && O.current(); const t = cur && cur.thumb && await thumbBlob(cur.thumb);
        if (t && getCurrent() === r.id) { await putThumb(r.id, t); changed(); refreshPanel(); } } catch (e) {} }, 2500); });
      if (!had && r.needs_input) toast(L('Este proyecto se guardó sin su imagen (de antes de que se guardaran las imágenes). Cargala de nuevo y tocá Guardar: desde ahí queda guardada.', 'This project was saved without its image (from before images were stored). Load it again and press Save: from then on it is kept.'));
    } else if (window.EzLab) {
      // data.ezcloud: la otra herramienta llama a EzCloud.received() y busca las imágenes de la receta.
      await EzLab.send(target, r.recipe, { from: O.app, newTab: true, data: { ezcloud: r.id } });
    }
  }
  // En el receptor de EzLab de cada herramienta: si el pase vino de "Mis proyectos" de otra, pone las imágenes.
  async function received(inc) {
    if (!inc || !inc.recipe || !inc.data || !inc.data.ezcloud) return false;
    const id = typeof inc.data.ezcloud === 'string' ? inc.data.ezcloud : null;
    if (id) { setCurrent(id); stopAuto(); }
    const ok = await restoreInputs(inc.recipe, () => !id || getCurrent() === id).catch(e => { toast(errMsg(e)); return false; });
    if (id && getCurrent() === id) arm(id);
    return ok;
  }
  function download(r) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(r.recipe, null, 2)], { type: 'application/json' }));
    a.download = (r.name || 'receta').replace(/[^\w\-. ]+/g, '_') + '.ezlab.json';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  /* ---------- Miniaturas (solo en este navegador) ---------- */
  function thumbBlob(src) {
    try {
      const w0 = src.width || src.naturalWidth, h0 = src.height || src.naturalHeight; if (!w0 || !h0) return null;
      const s = 256 / Math.max(w0, h0), c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(w0 * s)); c.height = Math.max(1, Math.round(h0 * s));
      c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
      return new Promise(res => c.toBlob(b => res(b), 'image/webp', 0.82));
    } catch (e) { return null; }
  }
  // Recetas de patrón sin miniatura (por ejemplo, guardadas en otra computadora): se dibujan con el motor de ezPatterns.
  const making = new Map();
  function makeThumb(r) {
    if (making.has(r.id)) return making.get(r.id);
    const p = (async () => {
      const b = r.recipe && r.recipe.ezpatterns; if (!b || !b.code) return null;
      let cv = null;
      if (window.ezEngine && window.ezEngine.parseCode && window.ezEngine.render) {
        const cfg = window.ezEngine.parseCode(b.code); cfg.N = 768; cv = document.createElement('canvas'); window.ezEngine.render(cv, cfg);
      } else if (window.EzLab && EzLab.ezpatterns) cv = await (await EzLab.ezpatterns()).render(b, 768);
      const blob = cv && await thumbBlob(cv); if (blob) await putThumb(r.id, blob);
      return blob;
    })().catch(() => null);
    making.set(r.id, p); return p;
  }

  /* ---------- Interfaz ---------- */
  const ICON_USER = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
  const ICON_G = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5a5.6 5.6 0 0 1-2.4 3.6v3h3.9c2.2-2.1 3.5-5.1 3.5-8.8z"/><path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-2.9l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.7-5H1.3v3.1A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.3 14.3a7.2 7.2 0 0 1 0-4.6V6.6h-4a12 12 0 0 0 0 10.8l4-3.1z"/><path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4A12 12 0 0 0 1.3 6.6l4 3.1c.9-2.9 3.6-4.9 6.7-4.9z"/></svg>';
  const ICON_DRIVE = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="#0066DA" d="M2.6 18.9 3.7 20.8c.2.4.5.6.9.8L8.5 15H.8c0 .4.1.8.3 1.2z"/><path fill="#00AC47" d="M12 8.5 8.2 2c-.4.2-.7.5-.9.8L.3 14.8c-.2.4-.3.8-.3 1.2h7.7z"/><path fill="#EA4335" d="M19.4 21.6c.4-.2.7-.5.9-.8l.4-.7 2.1-3.6c.2-.4.3-.8.3-1.2h-7.7l1.6 3.2z"/><path fill="#00832D" d="M12 8.5 15.8 2c-.4-.2-.8-.3-1.3-.3H9.5c-.5 0-.9.1-1.3.3z"/><path fill="#2684FC" d="M16.3 15H7.7l-3.8 6.6c.4.2.8.3 1.3.3h13.6c.5 0 .9-.1 1.3-.3z"/><path fill="#FFBA00" d="m20.3 9-3.5-6.2c-.2-.4-.5-.6-.9-.8L12 8.5l4.3 6.5h7.7c0-.4-.1-.8-.3-1.2z"/></svg>';
  const ICON_KIND = {
    pattern: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
    filter: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="9" cy="9" r="6"/><circle cx="15" cy="9" r="6"/><circle cx="12" cy="15" r="6"/></svg>',
    material: '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12c3 2 15 2 18 0M12 3c-3 3-3 15 0 18"/></svg>'
  };
  const KIND_NAME = () => ({ pattern: 'ezPatterns', filter: 'filterLab', material: 'Materia' });
  const ICON_PHOTO = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 8"/></svg>';

  function css() {
    if (document.getElementById('ezcloud-css')) return;
    const st = document.createElement('style'); st.id = 'ezcloud-css';
    st.textContent = `
.ezc{--ezc-bg:#fff;--ezc-fg:#1d2125;--ezc-mute:#68717a;--ezc-line:rgba(0,0,0,.12);--ezc-soft:rgba(0,0,0,.04);--ezc-acc:var(--ezc-app,#e0991c);--ezc-shadow:0 18px 50px rgba(0,0,0,.18);font-family:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;color:var(--ezc-fg)}
.ezc.ezc-dark{--ezc-bg:#1c1f23;--ezc-fg:#eceef0;--ezc-mute:#9aa3ab;--ezc-line:rgba(255,255,255,.12);--ezc-soft:rgba(255,255,255,.05);--ezc-shadow:0 18px 50px rgba(0,0,0,.5)}
.ezc-user{position:relative;display:inline-flex;flex:none}
.ezc-auto{position:absolute;right:calc(100% + 8px);top:50%;transform:translateY(-50%);white-space:nowrap;pointer-events:none;font-size:12px;line-height:1;padding:5px 8px;border-radius:7px;background:var(--ezc-bg);border:1px solid var(--ezc-line);color:var(--ezc-mute);opacity:0;transition:opacity .3s;z-index:5}
.ezc-auto.ezc-on{opacity:1}
.ezc-auto[data-st=saved]{color:var(--ezc-acc)}
.ezc-auto[data-st=error]{color:#d4483b}
.ezc-ubtn{width:36px;height:36px;border-radius:9px;border:1px solid var(--ezc-line);background:var(--ezc-soft);color:var(--ezc-fg);display:grid;place-items:center;cursor:pointer;padding:0;overflow:hidden;transition:border-color .15s,box-shadow .15s}
.ezc-ubtn:hover,.ezc-ubtn:focus-visible,.ezc-ubtn[aria-expanded=true]{border-color:var(--ezc-acc);outline:none;box-shadow:0 0 0 3px color-mix(in srgb,var(--ezc-acc) 25%,transparent)}
.ezc-ubtn img{width:100%;height:100%;object-fit:cover}
.ezc-ubtn .ezc-ini{font-weight:700;font-size:14px;color:#1d2125;background:var(--ezc-acc);width:100%;height:100%;display:grid;place-items:center}
.ezc-menu{position:absolute;top:calc(100% + 8px);right:0;z-index:10050;width:280px;padding:10px;border-radius:12px;background:var(--ezc-bg);border:1px solid var(--ezc-line);box-shadow:var(--ezc-shadow);text-align:left}
.ezc-menu[hidden]{display:none}
.ezc-who{padding:6px 8px 10px;border-bottom:1px solid var(--ezc-line);margin-bottom:6px;font-size:13px}
.ezc-who b{display:block;font-size:14px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ezc-who span{color:var(--ezc-mute)}
.ezc-mi{display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;font-size:14px;cursor:pointer;text-align:left}
.ezc-mi:hover,.ezc-mi:focus-visible{background:var(--ezc-soft);outline:none}
.ezc-mi:disabled{opacity:.5;cursor:default}
.ezc-sep{height:1px;background:var(--ezc-line);margin:6px 0}
.ezc-note{font-size:12px;line-height:1.45;color:var(--ezc-mute);padding:4px 10px 6px;margin:0}
.ezc-email{display:flex;gap:6px;padding:4px 6px}
.ezc-email input{flex:1;min-width:0;height:34px;padding:0 10px;border-radius:8px;border:1px solid var(--ezc-line);background:transparent;color:inherit;font:inherit;font-size:13px}
.ezc-btn{height:34px;padding:0 12px;border-radius:8px;border:1px solid var(--ezc-line);background:var(--ezc-soft);color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer;white-space:nowrap}
.ezc-btn:hover{border-color:var(--ezc-acc)}
.ezc-btn.ezc-pri{background:var(--ezc-acc);border-color:var(--ezc-acc);color:#1d2125}
.ezc-ov{position:fixed;inset:0;z-index:10040;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.4);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px)}
.ezc-panel{width:min(980px,100%);max-height:min(760px,calc(100vh - 32px));display:flex;flex-direction:column;border-radius:16px;background:var(--ezc-bg);border:1px solid var(--ezc-line);box-shadow:var(--ezc-shadow);overflow:hidden}
.ezc-ph{display:flex;align-items:center;gap:10px;padding:16px 18px;border-bottom:1px solid var(--ezc-line);flex-wrap:wrap}
.ezc-ph h2{margin:0;font-size:18px;flex:1;min-width:140px}
.ezc-ph .ezc-x{width:34px;height:34px;border:0;border-radius:8px;background:none;color:var(--ezc-mute);cursor:pointer;font-size:20px;line-height:1}
.ezc-ph .ezc-x:hover{background:var(--ezc-soft);color:var(--ezc-fg)}
.ezc-bar{display:flex;gap:8px;align-items:center;padding:10px 18px;border-bottom:1px solid var(--ezc-line);flex-wrap:wrap}
.ezc-bar input[type=search]{flex:1;min-width:160px;height:34px;padding:0 10px;border-radius:8px;border:1px solid var(--ezc-line);background:transparent;color:inherit;font:inherit;font-size:13px}
.ezc-chips{display:flex;gap:4px;flex-wrap:wrap}
.ezc-chip{height:30px;padding:0 10px;border-radius:15px;border:1px solid var(--ezc-line);background:none;color:inherit;font:inherit;font-size:13px;cursor:pointer}
.ezc-chip[aria-pressed=true]{background:var(--ezc-acc);border-color:var(--ezc-acc);color:#1d2125}
.ezc-status{font-size:12px;color:var(--ezc-mute);padding:8px 18px 0}
.ezc-body{padding:12px 18px 18px;overflow:auto;display:flex;flex-direction:column;gap:6px;min-height:120px}
.ezc-list{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px}
.ezc-body[data-view=small] .ezc-list{grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px}
.ezc-body[data-view=list] .ezc-list{grid-template-columns:1fr;gap:6px}
.ezc-card{position:relative;border:1px solid var(--ezc-line);border-radius:12px;overflow:hidden;background:var(--ezc-soft);display:flex;flex-direction:column;transition:border-color .15s,opacity .15s}
.ezc-card[draggable=true]{cursor:grab}.ezc-card.ezc-dragging{opacity:.4}
.ezc-ct{display:flex;flex-direction:column;gap:2px;min-width:0}
.ezc-more{position:absolute;top:6px;right:6px;width:28px;height:24px;border:0;border-radius:7px;background:rgba(0,0,0,.55);color:#fff;font:700 15px/1 system-ui,sans-serif;cursor:pointer;opacity:0;transition:opacity .15s}
.ezc-card:hover .ezc-more,.ezc-more:focus-visible{opacity:1}
@media (hover:none){.ezc-more{opacity:1}}
.ezc-body[data-view=small] .ezc-card{border-radius:10px}
.ezc-body[data-view=small] .ezc-cb{padding:6px 8px 7px}
.ezc-body[data-view=small] .ezc-cn{font-size:12.5px}
.ezc-body[data-view=small] .ezc-cm{font-size:11px}
.ezc-body[data-view=small] .ezc-ca{display:none}
.ezc-body[data-view=small] .ezc-th .ezc-badge{font-size:10px;left:4px;bottom:4px}
.ezc-body[data-view=list] .ezc-card{flex-direction:row;align-items:center;border-radius:10px}
.ezc-body[data-view=list] .ezc-th{width:64px;flex:none}
.ezc-body[data-view=list] .ezc-th .ezc-badge{display:none}
.ezc-body[data-view=list] .ezc-th .ezc-need{font-size:0;gap:0}
.ezc-body[data-view=list] .ezc-cb{flex:1;min-width:0;flex-direction:row;align-items:center;gap:12px;padding:6px 44px 6px 14px}
.ezc-body[data-view=list] .ezc-ct{flex:1}
.ezc-body[data-view=list] .ezc-ca{margin-top:0;flex:none}
.ezc-body[data-view=list] .ezc-ca button{flex:none;padding:0 8px}
.ezc-body[data-view=list] .ezc-more{top:50%;transform:translateY(-50%);background:none;color:var(--ezc-mute);opacity:1}
.ezc-body[data-view=list] .ezc-more:hover{background:var(--ezc-soft);color:var(--ezc-fg)}
.ezc-sec{border-radius:12px;padding:2px 6px 8px;margin:0 -6px;transition:background .15s,box-shadow .15s}
.ezc-sh{display:flex;align-items:center;gap:2px;min-height:34px}
.ezc-fold{display:flex;align-items:center;gap:7px;min-width:0;flex:0 1 auto;height:30px;padding:0 8px 0 4px;border:0;border-radius:7px;background:none;color:inherit;font:inherit;font-size:14px;font-weight:600;cursor:pointer;text-align:left}
.ezc-fold:hover{background:var(--ezc-soft)}
.ezc-fold>svg:first-child{color:var(--ezc-mute);transition:transform .15s;flex:none}
.ezc-fold>svg+svg{color:var(--ezc-acc);flex:none}
.ezc-folded .ezc-fold>svg:first-child{transform:rotate(-90deg)}
.ezc-gn{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ezc-loose .ezc-gn{color:var(--ezc-mute)}
.ezc-gc{font-size:12px;font-weight:500;color:var(--ezc-mute);background:var(--ezc-soft);border:1px solid var(--ezc-line);border-radius:9px;padding:0 6px;line-height:16px}
.ezc-gb{width:28px;height:28px;border:0;border-radius:7px;background:none;color:var(--ezc-mute);cursor:pointer;display:grid;place-items:center;opacity:0;transition:opacity .15s}
.ezc-sh:hover .ezc-gb,.ezc-gb:focus-visible{opacity:1}.ezc-gb:hover{background:var(--ezc-soft);color:var(--ezc-fg)}
@media (hover:none){.ezc-gb{opacity:1}}
.ezc-gin{height:28px;min-width:0;width:min(280px,60%);padding:0 8px;border-radius:7px;border:1px solid var(--ezc-acc);background:transparent;color:var(--ezc-fg);font:inherit;font-size:14px;font-weight:600;outline:none}
.ezc-folded>.ezc-list,.ezc-folded>.ezc-hint{display:none}
.ezc-hint{margin:2px 0 0;padding:14px;border:1px dashed var(--ezc-line);border-radius:10px;color:var(--ezc-mute);font-size:12.5px;text-align:center}
.ezc-dnd .ezc-sec{box-shadow:inset 0 0 0 1px var(--ezc-line)}
.ezc-sec.ezc-drop,.ezc-newg.ezc-drop{background:color-mix(in srgb,var(--ezc-acc) 12%,transparent);box-shadow:inset 0 0 0 2px var(--ezc-acc)}
.ezc-newg{flex:none}
.ezc-vw{display:flex;gap:2px;padding:2px;border:1px solid var(--ezc-line);border-radius:9px}
.ezc-vw button{width:30px;height:28px;border:0;border-radius:7px;background:none;color:var(--ezc-mute);display:grid;place-items:center;cursor:pointer}
.ezc-vw button:hover{color:var(--ezc-fg)}
.ezc-vw button[aria-pressed=true]{background:var(--ezc-acc);color:#1d2125}
.ezc-pop{z-index:10070;width:auto;min-width:200px;max-width:280px;max-height:min(420px,calc(100vh - 16px));overflow:auto;padding:6px}
.ezc-pop .ezc-mi{padding:7px 10px;font-size:13.5px}
.ezc-pop .ezc-mi[aria-checked=true]::after{content:"✓";margin-left:auto;color:var(--ezc-acc);font-weight:700}
.ezc-pop .ezc-mi svg{color:var(--ezc-acc);flex:none}
.ezc-mh{padding:6px 10px 2px;font-size:11.5px;font-weight:600;letter-spacing:.03em;text-transform:uppercase;color:var(--ezc-mute)}
.ezc-plus{width:15px;text-align:center;font-weight:700;color:var(--ezc-acc)}
.ezc-mi.ezc-danger{color:#d4483b}
.ezc-card:hover,.ezc-card:focus-within{border-color:var(--ezc-acc)}
.ezc-card.ezc-cur{border-color:var(--ezc-acc);box-shadow:0 0 0 2px color-mix(in srgb,var(--ezc-acc) 30%,transparent)}
.ezc-th{aspect-ratio:1;display:grid;place-items:center;background:repeating-conic-gradient(var(--ezc-soft) 0 25%,transparent 0 50%) 0 0/16px 16px;color:var(--ezc-mute);cursor:pointer;border:0;padding:0;width:100%;position:relative}
.ezc-th img{width:100%;height:100%;object-fit:cover;display:block}
.ezc-th .ezc-need{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;padding:8px;text-align:center}
.ezc-th .ezc-badge{position:absolute;left:6px;bottom:6px;display:flex;align-items:center;gap:4px;padding:2px 6px;border-radius:6px;font-size:11px;background:rgba(0,0,0,.62);color:#fff}
.ezc-cb{padding:8px 10px 10px;display:flex;flex-direction:column;gap:2px}
.ezc-cn{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ezc-cm{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--ezc-mute);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.ezc-cm svg{flex:none}
.ezc-ca{display:flex;gap:2px;margin-top:6px}
.ezc-ca button{flex:1 1 auto;min-width:0;padding:0 4px;height:28px;border:0;border-radius:6px;background:none;color:var(--ezc-mute);font:inherit;font-size:12px;cursor:pointer}
.ezc-ca button:hover{background:var(--ezc-soft);color:var(--ezc-fg)}
.ezc-empty{grid-column:1/-1;text-align:center;color:var(--ezc-mute);padding:40px 10px;font-size:14px;line-height:1.5}
.ezc-toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:10060;max-width:min(560px,calc(100vw - 32px));padding:10px 16px;border-radius:10px;background:#1d2125;color:#eceef0;font:14px/1.4 "IBM Plex Sans",system-ui,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.35)}
.ezsplash .ezc-user{display:flex;justify-content:center;margin:14px auto 0}
.ezsplash .ezc-ubtn.ezc-link{display:inline-block;white-space:nowrap;width:auto;height:auto;border:0;border-radius:6px;background:none;box-shadow:none;padding:4px 8px;font:inherit;font-size:14px;color:#c3c9ce;overflow:visible}
.ezsplash .ezc-ubtn.ezc-link b{color:#e0991c;font-weight:600}
.ezsplash .ezc-ubtn.ezc-link:hover b,.ezsplash .ezc-ubtn.ezc-link:focus-visible b,.ezsplash .ezc-ubtn.ezc-link[aria-expanded=true] b{text-decoration:underline;text-underline-offset:3px}
.ezsplash .ezc-user .ezc-menu{top:auto;bottom:calc(100% + 8px);right:auto;left:50%;transform:translateX(-50%)}
.ezc-reload{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 9px;margin-left:6px;border-radius:7px;border:1px solid var(--ezc-line,rgba(128,128,128,.3));background:none;color:inherit;font:inherit;font-size:12px;cursor:pointer;vertical-align:middle;white-space:nowrap}
.ezc-reload:hover{border-color:var(--ezc-acc,#e0991c)}.ezc-reload:disabled{opacity:.7;cursor:default}
.ezc-spin svg{animation:ezc-rot 1s linear infinite}@keyframes ezc-rot{to{transform:rotate(360deg)}}
.ezc-sw{display:flex;align-items:flex-start;gap:10px;width:100%;padding:9px 10px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;cursor:pointer;text-align:left}
.ezc-sw:hover,.ezc-sw:focus-visible{background:var(--ezc-soft);outline:none}
.ezc-sw>svg{flex:none;margin-top:1px}
.ezc-swt{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
.ezc-swt b{font-size:14px;font-weight:600}
.ezc-swt small,.ezc-ck small{font:12px/1.45 "IBM Plex Sans",system-ui,sans-serif;color:var(--ezc-mute)}
.ezc-tog{flex:none;position:relative;width:34px;height:20px;margin-top:1px;border-radius:10px;background:var(--ezc-line);transition:background .15s}
.ezc-tog::after{content:"";position:absolute;top:2px;left:2px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.3);transition:transform .15s}
.ezc-sw[aria-checked=true] .ezc-tog{background:var(--ezc-acc)}
.ezc-sw[aria-checked=true] .ezc-tog::after{transform:translateX(14px)}
.ezc-ask{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);z-index:10055;display:flex;align-items:center;gap:10px;max-width:min(620px,calc(100vw - 32px));padding:8px 8px 8px 16px;border-radius:12px;background:#1d2125;color:#eceef0;font-size:14px;line-height:1.4;box-shadow:0 10px 30px rgba(0,0,0,.35);--ezc-line:rgba(255,255,255,.14);--ezc-soft:rgba(255,255,255,.06)}
.ezc-ask span{flex:1}
.ezc-ask .ezc-x{width:30px;height:30px;border:0;border-radius:8px;background:none;color:#9aa3ab;font-size:20px;line-height:1;cursor:pointer}
.ezc-ask .ezc-x:hover{background:var(--ezc-soft);color:#fff}
.ezc-dlg{position:relative;width:min(400px,100%);padding:22px 22px 18px;border-radius:16px;background:var(--ezc-bg);border:1px solid var(--ezc-line);box-shadow:var(--ezc-shadow)}
.ezc-dlg h2{margin:0 30px 14px 0;font-size:17px;font-weight:600;line-height:1.3}
.ezc-dlg h2.ezc-dlgmsg{font-size:16px}
.ezc-dlg .ezc-x{position:absolute;top:12px;right:12px;width:30px;height:30px;border:0;border-radius:8px;background:none;color:var(--ezc-mute);font-size:20px;line-height:1;cursor:pointer}
.ezc-dlg .ezc-x:hover{background:var(--ezc-soft);color:var(--ezc-fg)}
.ezc-sf{display:flex;flex-direction:column;gap:14px}
.ezc-fl{display:flex;flex-direction:column;gap:6px;font-size:13px;color:var(--ezc-mute)}
.ezc-fl input{height:38px;padding:0 12px;border-radius:9px;border:1px solid var(--ezc-line);background:transparent;color:var(--ezc-fg);font:inherit;font-size:14px}
.ezc-fl input:focus{outline:none;border-color:var(--ezc-acc);box-shadow:0 0 0 3px color-mix(in srgb,var(--ezc-acc) 25%,transparent)}
.ezc-ck{display:flex;gap:10px;align-items:flex-start;cursor:pointer;font-size:14px}
.ezc-ck input{margin:2px 0 0;width:16px;height:16px;accent-color:var(--ezc-acc);flex:none}
.ezc-ck span{display:flex;flex-direction:column;gap:3px}.ezc-ck b{font-weight:600}.ezc-ck small{font-size:12px;line-height:1.45;color:var(--ezc-mute)}
.ezc-ck.ezc-off{cursor:default}.ezc-ck.ezc-off b{color:var(--ezc-mute)}
.ezc-swd{padding:10px 12px;border:1px solid var(--ezc-line)}
.ezc-sw.ezc-off{cursor:default;opacity:.75}.ezc-sw.ezc-off b{color:var(--ezc-mute)}.ezc-sw.ezc-off>svg{filter:grayscale(1);opacity:.6}
.ezc-fa{display:flex;justify-content:flex-end;gap:8px;margin-top:4px}
@media (max-width:640px){.ezc-body{padding:10px}.ezc-body[data-view=big] .ezc-list{grid-template-columns:repeat(2,minmax(0,1fr))}.ezc-body[data-view=list] .ezc-ca{display:none}.ezc-ph,.ezc-bar{padding-left:12px;padding-right:12px}}`;
    document.head.appendChild(st);
  }
  // Tema según el fondo de la página (cada herramienta tiene el suyo).
  function isDark(el) {
    for (let n = el; n; n = n.parentElement) {
      const c = getComputedStyle(n).backgroundColor, m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(c);
      if (m && (m[4] === undefined || +m[4] > 0.5)) return (0.2126 * m[1] + 0.7152 * m[2] + 0.0722 * m[3]) < 128;
    }
    return false;
  }
  let tt = null;
  function toast(msg) {
    if (O.toast) return O.toast(msg);
    let t = document.querySelector('.ezc-toast');
    if (!t) { t = document.createElement('div'); t.className = 'ezc-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.textContent = msg; t.hidden = false; clearTimeout(tt); tt = setTimeout(() => { t.hidden = true; }, 4200);
  }
  const errMsg = e => (e && (e.message || e.error_description)) || String(e);

  /* Botón de usuario + menú */
  const buttons = new Set();
  function makeButton(opts = {}) {
    css();
    const w = document.createElement('div'); w.className = 'ezc ezc-user';
    w.innerHTML = '<button type="button" class="ezc-ubtn" aria-haspopup="true" aria-expanded="false"></button><div class="ezc-menu" role="menu" hidden></div>';
    const b = w.querySelector('.ezc-ubtn'), m = w.querySelector('.ezc-menu');
    const close = () => { m.hidden = true; b.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc); };
    const outside = e => { if (!w.contains(e.target)) close(); };
    const esc = e => { if (e.key === 'Escape') { close(); b.focus(); } };
    b.onclick = e => {
      e.stopPropagation();
      if (!m.hidden) return close();
      w.classList.toggle('ezc-dark', isDark(w.parentElement || document.body));
      fillMenu(m, close, opts); m.hidden = false; b.setAttribute('aria-expanded', 'true');
      if (!opts.text) placeMenu(b, m); // fijo a la pantalla: así no lo recorta una barra con scroll
      document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc);
    };
    w._paint = () => {
      const name = user && (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name) || user.email) || '';
      const pic = user && user.user_metadata && (user.user_metadata.avatar_url || user.user_metadata.picture);
      b.title = user ? L('Tu cuenta: ', 'Your account: ') + name : L('Entrar · Mis proyectos', 'Sign in · My projects');
      b.setAttribute('aria-label', b.title);
      if (user && pic) { b.innerHTML = '<img alt="" referrerpolicy="no-referrer">'; b.firstChild.src = pic; b.firstChild.onerror = () => { b.innerHTML = '<span class="ezc-ini"></span>'; b.firstChild.textContent = (name[0] || '?').toUpperCase(); }; }
      else if (user) { b.innerHTML = '<span class="ezc-ini"></span>'; b.firstChild.textContent = (name[0] || '?').toUpperCase(); }
      else b.innerHTML = ICON_USER;
      if (opts.text) { // en el splash: texto en vez de ícono
        b.classList.add('ezc-link'); b.innerHTML = user ? L('Conectado como ', 'Signed in as ') + '<b></b>' : L('<b>Iniciá sesión</b> o <b>registrate</b>', '<b>Sign in</b> or <b>sign up</b>');
        if (user) b.querySelector('b').textContent = name;
      }
    };
    w._paint(); buttons.add(w);
    return w;
  }
  function placeMenu(b, m) {
    const r = b.getBoundingClientRect(), W = m.offsetWidth || 280, H = m.offsetHeight;
    // Hacia la derecha del botón; si no entra, alineado a su borde derecho.
    let left = r.left; if (left + W > innerWidth - 8) left = Math.max(8, r.right - W);
    let top = r.bottom + 8; if (top + H > innerHeight - 8) top = Math.max(8, r.top - H - 8);
    Object.assign(m.style, { position: 'fixed', left: left + 'px', top: top + 'px', right: 'auto', bottom: 'auto' });
  }
  function renderButtons() { for (const w of buttons) if (w.isConnected) w._paint(); else buttons.delete(w); }
  function item(m, label, fn, html) {
    const x = document.createElement('button'); x.type = 'button'; x.className = 'ezc-mi'; x.setAttribute('role', 'menuitem');
    x.innerHTML = html || ''; x.appendChild(document.createTextNode(label)); x.onclick = fn; m.appendChild(x); return x;
  }
  function fillMenu(m, close, opts) {
    m.innerHTML = '';
    if (user) {
      const who = document.createElement('div'); who.className = 'ezc-who';
      who.innerHTML = '<b></b><span></span>';
      who.querySelector('b').textContent = (user.user_metadata && (user.user_metadata.full_name || user.user_metadata.name)) || user.email;
      who.querySelector('span').textContent = user.email || '';
      m.appendChild(who);
    }
    if (!opts.splash && O.current) item(m, L('Guardar en Mis proyectos', 'Save to My projects'), () => { close(); if (O.saveDialog) saveDialog(); else save().catch(e => toast(errMsg(e))); });
    item(m, L('Mis proyectos…', 'My projects…'), () => { close(); openPanel(); });
    m.appendChild(Object.assign(document.createElement('div'), { className: 'ezc-sep' }));
    if (user && DRIVE_ON) {
      gis().catch(() => {});   // así la ventana de Google sale dentro del clic
      const on = driveWanted(), app = KIND_NAME()[APP_KIND[O.app]] || 'ezSuite';
      const d = document.createElement('button'); d.type = 'button'; d.className = 'ezc-sw';
      d.setAttribute('role', 'menuitemcheckbox'); d.setAttribute('aria-checked', String(on));
      d.innerHTML = ICON_DRIVE + '<span class="ezc-swt"><b></b><small></small></span><span class="ezc-tog" aria-hidden="true"></span>';
      d.querySelector('b').textContent = L('Almacenar origen en Google Drive', 'Store source in Google Drive');
      d.querySelector('small').textContent = L('Permitir a ' + app + ' usar tus imágenes de origen desde Google Drive, no solo desde esta computadora.',
        'Let ' + app + ' use your source images from Google Drive, not only from this computer.');
      if (hasGoogle()) d.onclick = () => { close(); toggleDrive().catch(e => toast(errMsg(e))); };
      else { d.disabled = true; d.classList.add('ezc-off'); d.querySelector('small').textContent = L('Para usar Google Drive tenés que entrar con una cuenta de Google.', 'To use Google Drive you need to sign in with a Google account.'); }
      m.appendChild(d);
      m.appendChild(Object.assign(document.createElement('div'), { className: 'ezc-sep' }));
    }
    if (user) { item(m, L('Salir', 'Sign out'), () => { close(); logout().catch(e => toast(errMsg(e))); }); return; }
    if (!ENABLED) {
      const p = document.createElement('p'); p.className = 'ezc-note';
      p.textContent = L('Por ahora se guarda solo en este navegador. Pronto vas a poder entrar con Google o email para tenerlo en todas tus computadoras.',
        'For now everything is saved in this browser only. Soon you will be able to sign in with Google or email to have it on all your computers.');
      m.appendChild(p); return;
    }
    loginBlock(m, close);
  }

  // Entrar con Google o con un link por email (menú, ventana de login y biblioteca de filterLab).
  function loginBlock(box, done) {
    item(box, L('Entrar con Google', 'Sign in with Google'), () => { done && done(); loginGoogle().catch(e => toast(errMsg(e))); }, ICON_G);
    const f = document.createElement('form'); f.className = 'ezc-email';
    f.innerHTML = '<input type="email" required autocomplete="email"><button class="ezc-btn" type="submit"></button>';
    const inp = f.querySelector('input'); inp.placeholder = L('o tu email', 'or your email'); inp.setAttribute('aria-label', 'Email');
    f.querySelector('button').textContent = L('Enviar link', 'Send link');
    f.onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); if (!v) return;
      loginEmail(v).then(() => { done && done(); toast(L('Te mandamos un link a ' + v + '. Abrilo en este navegador para entrar.', 'We sent a link to ' + v + '. Open it in this browser to sign in.')); }, e2 => toast(errMsg(e2))); };
    box.appendChild(f);
    const p = document.createElement('p'); p.className = 'ezc-note';
    p.textContent = L('Guardamos solo tus recetas (el código de cada diseño), nunca tus imágenes: esas quedan en tu navegador o, si querés, en tu Google Drive.', 'We only store your recipes (the code of each design), never your images: those stay in your browser or, if you want, in your Google Drive.');
    box.appendChild(p);
    if (DRIVE_ON) {
      const q = document.createElement('p'); q.className = 'ezc-note';
      q.textContent = L('Con email se guardan tus proyectos, pero para guardar tus imágenes en la nube tenés que registrarte con una cuenta de Google.', 'With email your projects are saved, but to save your images to the cloud you need to sign up with a Google account.');
      box.appendChild(q);
    }
  }

  /* ---------- Ventanas: guardar con nombre y pedir login ---------- */
  function dialog(title) {
    css();
    const ov = document.createElement('div'); ov.className = 'ezc ezc-ov ezc-dlgov'; ov.classList.toggle('ezc-dark', isDark(document.body));
    ov.innerHTML = '<div class="ezc-dlg" role="dialog" aria-modal="true"><button type="button" class="ezc-x">×</button><h2></h2></div>';
    const box = ov.firstChild; box.querySelector('h2').textContent = title; box.setAttribute('aria-label', title);
    const close = () => { document.removeEventListener('keydown', esc); ov.remove(); };
    const esc = e => { if (e.key === 'Escape') close(); };
    box.querySelector('.ezc-x').setAttribute('aria-label', L('Cerrar', 'Close')); box.querySelector('.ezc-x').onclick = close;
    ov.addEventListener('pointerdown', e => { if (e.target === ov) close(); });
    document.addEventListener('keydown', esc); document.body.appendChild(ov);
    return { box, close };
  }
  function loginDialog(msg) {
    const { box, close } = dialog(msg || L('Iniciá sesión o registrate', 'Sign in or sign up'));
    if (msg) box.querySelector('h2').classList.add('ezc-dlgmsg');
    loginBlock(box, close);
    const b = box.querySelector('.ezc-mi'); if (b) b.focus();
  }
  // Con Google: solo así se pueden guardar las imágenes en su Drive.
  function hasGoogle() {
    if (!user) return false; const a = user.app_metadata || {};
    return a.provider === 'google' || (a.providers || []).includes('google') || (user.identities || []).some(i => i.provider === 'google');
  }
  // Nombre por defecto: el que propone la herramienta (estilos, nombre del material…) o la herramienta y la fecha.
  function defaultName(cur) {
    const n = String((cur && cur.name) || '').trim();
    const d = new Intl.DateTimeFormat(en() ? 'en' : 'es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date());
    return (n && !/^(ezPatterns|filterLab|material|imagen|Sin nombre|Untitled)$/i.test(n) ? n : KIND_NAME()[APP_KIND[O.app]] + ' ' + d).slice(0, 120);
  }
  async function saveDialog() {
    try {
      // Sesión guardada que todavía está cargando: se espera, así no se le pide entrar a quien ya entró.
      if (ENABLED && !user && hasStoredSession()) await client().catch(() => null);
      if (ENABLED && !user) { loginDialog(L('Iniciá sesión o registrate para guardar tus proyectos', 'Sign in or sign up to save your projects')); return; }
      const cur = O.current && O.current(); if (!cur) { toast(L('No hay nada para guardar.', 'Nothing to save.')); return; }
      const cid = getCurrent(); let prev = cid ? await getRow(cid).catch(() => null) : null; if (prev && (prev.deleted_at || KINDS[prev.kind] !== O.app)) prev = null;
      const g = DRIVE_ON && hasGoogle();
      if (g) gis().catch(() => {});   // así la ventana de Google sale dentro del clic
      const { box, close } = dialog(L('Guardar proyecto', 'Save project'));
      const f = document.createElement('form'); f.className = 'ezc-sf';
      f.innerHTML = '<label class="ezc-fl"><span></span><input type="text" maxlength="120" required></label>'
        + (DRIVE_ON && user ? '<button type="button" class="ezc-sw ezc-swd"></button>' : '')
        + '<div class="ezc-fa"><button type="button" class="ezc-btn ezc-cancel"></button><button type="submit" class="ezc-btn ezc-pri"></button></div>';
      f.querySelector('.ezc-fl span').textContent = L('Nombre del proyecto', 'Project name');
      const inp = f.querySelector('input[type=text]'); inp.value = (prev && prev.name) || defaultName(cur);
      const sw = f.querySelector('.ezc-sw'); let on = g && driveWanted();
      if (sw) {
        sw.innerHTML = ICON_DRIVE + '<span class="ezc-swt"><b></b><small></small></span><span class="ezc-tog" aria-hidden="true"></span>';
        sw.setAttribute('role', 'switch'); sw.setAttribute('aria-checked', String(on));
        sw.querySelector('b').textContent = L('Guardar en Google Drive', 'Save to Google Drive');
        sw.querySelector('small').textContent = g ? L('La imagen de origen va a tu Drive (carpeta ' + DRIVE_FOLDER + '/' + KIND_NAME()[APP_KIND[O.app]] + ') para abrir el proyecto desde cualquier computadora.', 'The source image goes to your Drive (' + DRIVE_FOLDER + '/' + KIND_NAME()[APP_KIND[O.app]] + ' folder) so you can open the project on any computer.')
          : L('Para guardar en Google Drive tenés que entrar con una cuenta de Google. Con email la imagen queda solo en este navegador.', 'To save to Google Drive you need to sign in with a Google account. With email the image stays in this browser only.');
        if (g) sw.onclick = () => { on = !on; sw.setAttribute('aria-checked', String(on)); };
        else { sw.disabled = true; sw.classList.add('ezc-off'); }
      }
      const cancel = f.querySelector('.ezc-cancel'); cancel.textContent = L('Cancelar', 'Cancel'); cancel.onclick = close;
      f.querySelector('.ezc-pri').textContent = L('Guardar', 'Save');
      f.onsubmit = e => {
        e.preventDefault(); const n = inp.value.trim(); if (!n) return;
        if (g) setDriveWanted(on);
        close();
        save({ name: n, asNew: !prev || n !== prev.name }).catch(e2 => toast(errMsg(e2)));
      };
      box.appendChild(f); inp.focus(); inp.select();
    } catch (e) { console.error('ezcloud: saveDialog', e); toast(L('No se pudo abrir Guardar: ', 'Could not open Save: ') + errMsg(e)); }
  }

  /* ---------- Lista para bibliotecas propias (filterLab) ---------- */
  async function list(kind) {
    const uid = user && user.id;
    return (await allRows()).filter(r => !r.deleted_at && (!r.owner || r.owner === uid) && (!kind || r.kind === kind))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
  }
  // Miniatura que no está en este navegador (proyecto guardado en otra computadora): se trae de Drive si ya hay permiso.
  const driveThumbs = new Map();
  function driveThumb(r) {
    const b = r.recipe && r.recipe[BLOCK[kindApp(r.kind)]], fid = b && b.thumb && b.thumb.drive;
    if (!fid || !DRIVE_ON || !user || !cachedToken()) return Promise.resolve(null);
    if (!driveThumbs.has(r.id)) driveThumbs.set(r.id, (async () => {
      const blob = await (await gfetch('files/' + encodeURIComponent(fid) + '?alt=media')).blob();
      if (!blob || !blob.size) return null;
      await putThumb(r.id, blob); return blob;
    })().catch(() => { driveThumbs.delete(r.id); return null; }));
    return driveThumbs.get(r.id);
  }
  async function thumbURL(r) {
    const b = (await getThumb(r.id)) || (await driveThumb(r)); if (!b) return null;
    let u = thumbURLs.get(r.id + r.updated_at); if (!u) { u = URL.createObjectURL(b); thumbURLs.set(r.id + r.updated_at, u); }
    return u;
  }
  // Agrega una receta que vino de otro lado (por ejemplo, configs viejas de este navegador).
  async function add(o) {
    const { recipe, needs_input } = prepare({ recipe: o.recipe, needsInput: o.needsInput });
    const t = now(), row = { id: uuid(), name: String(o.name || L('Sin nombre', 'Untitled')).slice(0, 120), kind: o.kind || APP_KIND[O.app], recipe, needs_input,
      tags: [], favorite: false, created_at: t, updated_at: t, deleted_at: null, owner: user ? user.id : null, dirty: !!user };
    await putRow(row);
    if (o.thumb) { try { const b = typeof o.thumb === 'string' ? await (await fetch(o.thumb)).blob() : await thumbBlob(o.thumb); if (b) await putThumb(row.id, b); } catch (e) {} }
    if (user) sync().catch(e => toast(errMsg(e)));
    refreshPanel(); return row;
  }
  async function currentRow() { const cid = getCurrent(); const r = cid ? await getRow(cid) : null; return r && !r.deleted_at && KINDS[r.kind] === O.app ? r : null; }

  /* Panel "Mis proyectos" */
  let panel = null, filt = { kind: 'all', q: '' };
  function openPanel() {
    css(); if (panel) return;
    const ov = document.createElement('div'); ov.className = 'ezc ezc-ov'; ov.classList.toggle('ezc-dark', isDark(document.body));
    ov.innerHTML = '<div class="ezc-panel" role="dialog" aria-modal="true"><div class="ezc-ph"><h2></h2><button type="button" class="ezc-btn ezc-pri ezc-save"></button><button type="button" class="ezc-x">×</button></div>'
      + '<div class="ezc-bar"><input type="search"><div class="ezc-chips"></div><button type="button" class="ezc-btn ezc-newg"></button><div class="ezc-vw" role="group"></div></div><p class="ezc-status"></p><div class="ezc-body"></div></div>';
    const P = ov.querySelector('.ezc-panel');
    P.setAttribute('aria-label', L('Mis proyectos', 'My projects'));
    ov.querySelector('h2').textContent = L('Mis proyectos', 'My projects');
    const sv = ov.querySelector('.ezc-save');
    if (O.current) { sv.textContent = L('Guardar lo actual', 'Save current'); sv.onclick = () => { if (O.saveDialog) { closePanel(); saveDialog(); } else askName(); }; } else sv.remove();
    const x = ov.querySelector('.ezc-x'); x.setAttribute('aria-label', L('Cerrar', 'Close')); x.onclick = closePanel;
    const s = ov.querySelector('input[type=search]'); s.placeholder = L('Buscar por nombre', 'Search by name'); s.value = filt.q;
    s.oninput = () => { filt.q = s.value; draw(); };
    const chips = ov.querySelector('.ezc-chips');
    for (const [k, label] of [['all', L('Todo', 'All')], ['pattern', 'ezPatterns'], ['filter', 'filterLab'], ['material', 'Materia']]) {
      const c = document.createElement('button'); c.type = 'button'; c.className = 'ezc-chip'; c.textContent = label; c.dataset.k = k;
      c.setAttribute('aria-pressed', String(filt.kind === k)); c.onclick = () => { filt.kind = k; chips.querySelectorAll('.ezc-chip').forEach(z => z.setAttribute('aria-pressed', String(z.dataset.k === k))); draw(); };
      chips.appendChild(c);
    }
    const ng = ov.querySelector('.ezc-newg'); ng.textContent = '+ ' + L('Grupo', 'Group'); ng.title = L('Crear un grupo (o soltá un proyecto acá para crear uno con él)', 'Create a group (or drop a project here to make one with it)');
    ng.onclick = async () => { const g = await addGroup(); renameNext = g.id; refreshPanel(); };
    dropTarget(ng, async id => { const g = await addGroup(); renameNext = g.id; await setGroup(id, g.id); refreshPanel(); });
    const vw = ov.querySelector('.ezc-vw'); vw.setAttribute('aria-label', L('Vista', 'View'));
    for (const v of VIEWS) { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.innerHTML = ICON_VIEW[v]; b.title = VIEW_NAME()[v]; b.setAttribute('aria-label', VIEW_NAME()[v]); b.onclick = () => setView(v); vw.appendChild(b); }
    ov.addEventListener('pointerdown', e => { if (e.target === ov) closePanel(); });
    ov._esc = e => { if (e.key === 'Escape') closePanel(); };
    document.addEventListener('keydown', ov._esc);
    document.body.appendChild(ov); panel = ov;
    draw(); s.focus({ preventScroll: true });
    if (user) sync().catch(e => toast(errMsg(e)));
    else if (ENABLED && hasStoredSession()) client().catch(() => {});
  }
  function closePanel() { if (!panel) return; document.removeEventListener('keydown', panel._esc); panel.remove(); panel = null; }
  const listeners = new Set();
  function changed() { for (const f of listeners) try { f(); } catch (e) { console.error(e); } }
  function refreshPanel() { if (panel) draw(); changed(); }
  function askName() {
    const cur = O.current && O.current(); const id = getCurrent();
    getRow(id).then(prev => {
      const def = prev && !prev.deleted_at ? prev.name : (cur && cur.name) || '';
      const n = window.prompt(L('Nombre del proyecto', 'Project name'), def); if (n === null) return;
      return save({ name: n, asNew: !prev || n.trim() !== prev.name });
    }).catch(e => toast(errMsg(e)));
  }
  const thumbURLs = new Map();
  const ICON_VIEW = {
    big: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2" y="2" width="5" height="5" rx="1"/><rect x="9" y="2" width="5" height="5" rx="1"/><rect x="2" y="9" width="5" height="5" rx="1"/><rect x="9" y="9" width="5" height="5" rx="1"/></svg>',
    small: '<svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><rect x="1.5" y="1.5" width="3.4" height="3.4" rx=".7"/><rect x="6.3" y="1.5" width="3.4" height="3.4" rx=".7"/><rect x="11.1" y="1.5" width="3.4" height="3.4" rx=".7"/><rect x="1.5" y="6.3" width="3.4" height="3.4" rx=".7"/><rect x="6.3" y="6.3" width="3.4" height="3.4" rx=".7"/><rect x="11.1" y="6.3" width="3.4" height="3.4" rx=".7"/><rect x="1.5" y="11.1" width="3.4" height="3.4" rx=".7"/><rect x="6.3" y="11.1" width="3.4" height="3.4" rx=".7"/><rect x="11.1" y="11.1" width="3.4" height="3.4" rx=".7"/></svg>',
    list: '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><rect x="2" y="2.5" width="3.5" height="3" rx=".7"/><rect x="2" y="10.5" width="3.5" height="3" rx=".7"/><path d="M7.5 4h6.5M7.5 12h6.5"/></svg>'
  };
  const VIEW_NAME = () => ({ big: L('Fichas grandes', 'Large cards'), small: L('Fichas chicas', 'Small cards'), list: L('Lista', 'List') });
  const ICON_FOLDER = '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 4.2c0-.7.5-1.2 1.2-1.2h3l1.4 1.6H13c.7 0 1.2.5 1.2 1.2v6.2c0 .7-.5 1.2-1.2 1.2H3c-.7 0-1.2-.5-1.2-1.2z"/></svg>';
  const ICON_CHEV = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m4.5 6 3.5 3.5L11.5 6"/></svg>';
  let dragId = null, renameNext = null;
  // Menú flotante (acciones de una ficha). Va en el overlay para que no lo recorte la ficha.
  function popMenu(anchor, entries) {
    const host = anchor.closest('.ezc-ov') || document.body;
    host.querySelectorAll('.ezc-pop').forEach(m => m.remove());
    css(); const m = document.createElement('div'); m.className = 'ezc ezc-menu ezc-pop'; m.setAttribute('role', 'menu'); const skin = anchor.closest('.ezc'); m.classList.toggle('ezc-dark', skin ? skin.classList.contains('ezc-dark') : isDark(anchor.parentElement || document.body));
    const close = () => { m.remove(); document.removeEventListener('pointerdown', out, true); };
    const out = e => { if (!m.contains(e.target)) close(); };
    for (const it of entries) {
      if (it === '-') { m.appendChild(Object.assign(document.createElement('div'), { className: 'ezc-sep' })); continue; }
      if (it.head) { const h = document.createElement('div'); h.className = 'ezc-mh'; h.textContent = it.head; m.appendChild(h); continue; }
      const x = item(m, it.label, () => { close(); it.fn(); }, it.icon || '');
      if (it.on) x.setAttribute('aria-checked', 'true');
      if (it.danger) x.classList.add('ezc-danger');
    }
    host.appendChild(m);
    const r = anchor.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
    m.style.position = 'fixed'; m.style.right = 'auto';
    m.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.right - w)) + 'px';
    m.style.top = (r.bottom + 4 + h > innerHeight - 8 ? Math.max(8, r.top - h - 4) : r.bottom + 4) + 'px';
    setTimeout(() => document.addEventListener('pointerdown', out, true));
    m._close = close; return m;
  }
  // Entradas de "Mover a grupo" (sirven también en filterLab, que arma su propio menú).
  async function groupEntries(r) {
    const gs = await groups(), cur = r.project_id && gs.some(g => g.id === r.project_id) ? r.project_id : null;
    const out = [{ head: L('Mover a grupo', 'Move to group') }, { label: L('Sin grupo', 'No group'), on: !cur, fn: () => setGroup(r.id, null) }];
    for (const g of gs) out.push({ label: g.name, icon: ICON_FOLDER, on: cur === g.id, fn: () => setGroup(r.id, g.id) });
    out.push({ label: L('Grupo nuevo…', 'New group…'), icon: '<span class="ezc-plus" aria-hidden="true">+</span>', fn: async () => { const g = await addGroup(); renameNext = g.id; await setGroup(r.id, g.id); refreshPanel(); } });
    return out;
  }
  // Arrastrar fichas a un grupo: cualquier elemento puede ser destino (sección, botón "+ Grupo").
  function dropTarget(el, fn) {
    el.addEventListener('dragover', e => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = 'move'; el.classList.add('ezc-drop'); });
    el.addEventListener('dragleave', e => { if (!el.contains(e.relatedTarget)) el.classList.remove('ezc-drop'); });
    el.addEventListener('drop', e => { if (!dragId) return; e.preventDefault(); e.stopPropagation(); el.classList.remove('ezc-drop'); const id = dragId; dragId = null; fn(id); });
  }
  function dragSource(el, id) {
    el.draggable = true;
    el.addEventListener('dragstart', e => { dragId = id; e.dataTransfer.effectAllowed = 'move'; try { e.dataTransfer.setData('text/plain', id); } catch (x) {} el.classList.add('ezc-dragging'); document.documentElement.classList.add('ezc-dnd'); });
    el.addEventListener('dragend', () => { dragId = null; el.classList.remove('ezc-dragging'); document.documentElement.classList.remove('ezc-dnd'); document.querySelectorAll('.ezc-drop').forEach(x => x.classList.remove('ezc-drop')); });
  }
  // Edición en línea del nombre de un grupo.
  function editName(span, value, done) {
    const inp = document.createElement('input'); inp.className = 'ezc-gin'; inp.value = value; inp.maxLength = 120;
    span.replaceWith(inp); inp.focus(); inp.select(); let fin = false;
    const end = ok => { if (fin) return; fin = true; const v = inp.value.trim(); done(ok && v && v !== value ? v : null); };
    inp.onkeydown = e => { e.stopPropagation(); if (e.key === 'Enter') end(true); else if (e.key === 'Escape') end(false); };
    inp.onblur = () => end(true); inp.onclick = e => e.stopPropagation(); inp.onpointerdown = e => e.stopPropagation();
  }
  async function draw() {
    const P = panel; if (!P) return;
    const body = P.querySelector('.ezc-body'), st = P.querySelector('.ezc-status');
    st.textContent = user ? L('Sincronizado con tu cuenta (' + (user.email || '') + '). Solo recetas: tus imágenes quedan ' + (driveWanted() ? 'en este navegador y en tu Google Drive.' : 'en este navegador.'), 'Synced with your account (' + (user.email || '') + '). Recipes only: your images stay ' + (driveWanted() ? 'in this browser and in your Google Drive.' : 'in this browser.'))
      : L('Guardado solo en este navegador.' + (ENABLED ? ' Entrá con tu cuenta para no perderlo.' : ''), 'Saved in this browser only.' + (ENABLED ? ' Sign in to keep it safe.' : ''));
    if (user || !ENABLED) st.appendChild(P._rb || (P._rb = reloadButton()));
    const uid = user && user.id, q = filt.q.trim().toLowerCase(), curId = getCurrent();
    const base = (await allRows()).filter(r => !r.deleted_at && (!r.owner || r.owner === uid)).sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    const rows = base.filter(r => (filt.kind === 'all' || r.kind === filt.kind) && (!q || r.name.toLowerCase().includes(q)));
    const gs = await groups();
    if (P !== panel) return;
    const view = getView(), filtering = !!q || filt.kind !== 'all', fold = folded(), known = new Set(gs.map(g => g.id));
    body.dataset.view = view;
    P.querySelectorAll('.ezc-vw button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.v === view)));
    const keep = body.scrollTop; body.innerHTML = '';
    if (!rows.length && (!gs.length || filtering)) {
      const e = document.createElement('p'); e.className = 'ezc-empty';
      e.textContent = filtering ? L('No hay nada con ese filtro.', 'Nothing matches.')
        : L('Todavía no guardaste nada. Usá "Guardar lo actual" o el menú de tu usuario en cualquiera de las tres herramientas.', 'Nothing saved yet. Use "Save current" or your user menu in any of the three tools.');
      body.appendChild(e); return;
    }
    const fmt = new Intl.DateTimeFormat(en() ? 'en' : 'es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const card = r => {
      const c = document.createElement('div'); c.className = 'ezc-card' + (r.id === curId ? ' ezc-cur' : '');
      c.innerHTML = '<button type="button" class="ezc-th"></button><div class="ezc-cb"><div class="ezc-ct"><span class="ezc-cn"></span><span class="ezc-cm"></span></div><div class="ezc-ca"></div></div><button type="button" class="ezc-more">⋯</button>';
      const th = c.querySelector('.ezc-th'), here = KINDS[r.kind] === O.app;
      th.setAttribute('aria-label', L('Abrir ', 'Open ') + r.name); th.title = here ? L('Abrir', 'Open') : L('Abrir en ', 'Open in ') + KIND_NAME()[r.kind];
      th.onclick = () => open(r.id).catch(e => toast(errMsg(e)));
      c.querySelector('.ezc-cn').textContent = r.name; c.querySelector('.ezc-cn').title = r.name;
      const meta = c.querySelector('.ezc-cm'); meta.innerHTML = ICON_KIND[r.kind] || '';
      meta.appendChild(document.createTextNode(KIND_NAME()[r.kind] + ' · ' + fmt.format(new Date(r.updated_at)) + (r.owner ? '' : (ENABLED ? L(' · local', ' · local') : ''))));
      const ren = () => { const n = window.prompt(L('Nuevo nombre', 'New name'), r.name); if (n && n.trim()) update(r.id, { name: n.trim().slice(0, 120) }); };
      const del = () => { if (window.confirm(L('¿Borrar "' + r.name + '"?', 'Delete "' + r.name + '"?'))) remove(r.id); };
      const acts = c.querySelector('.ezc-ca');
      const act = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = fn; acts.appendChild(b); };
      act(L('Renombrar', 'Rename'), ren); act(L('Duplicar', 'Duplicate'), () => duplicate(r.id)); act('.json', () => download(r)); act(L('Borrar', 'Delete'), del);
      const more = c.querySelector('.ezc-more'); more.title = L('Más acciones', 'More actions'); more.setAttribute('aria-label', L('Más acciones: ', 'More actions: ') + r.name);
      more.onclick = async () => popMenu(more, [{ label: L('Abrir', 'Open'), fn: () => open(r.id).catch(e => toast(errMsg(e))) },
        { label: L('Renombrar', 'Rename'), fn: ren }, { label: L('Duplicar', 'Duplicate'), fn: () => duplicate(r.id) }, { label: L('Descargar .json', 'Download .json'), fn: () => download(r) },
        '-', ...(await groupEntries(r)), '-', { label: L('Borrar', 'Delete'), danger: true, fn: del }]);
      dragSource(c, r.id);
      paintThumb(th, r);
      return c;
    };
    const listOf = items => { const l = document.createElement('div'); l.className = 'ezc-list'; for (const r of items) l.appendChild(card(r)); return l; };
    if (!gs.length) { body.appendChild(listOf(rows)); body.scrollTop = keep; return; }
    const section = (g, items) => {
      const key = g ? g.id : 'none', sec = document.createElement('section'); sec.className = 'ezc-sec' + (fold.has(key) ? ' ezc-folded' : '') + (g ? '' : ' ezc-loose');
      const h = document.createElement('div'); h.className = 'ezc-sh';
      h.innerHTML = '<button type="button" class="ezc-fold">' + ICON_CHEV + (g ? ICON_FOLDER : '') + '<span class="ezc-gn"></span><span class="ezc-gc"></span></button>';
      const fb = h.firstChild, gn = h.querySelector('.ezc-gn');
      gn.textContent = g ? g.name : L('Sin grupo', 'No group'); h.querySelector('.ezc-gc').textContent = items.length;
      fb.setAttribute('aria-expanded', String(!fold.has(key)));
      fb.onclick = () => { const on = !sec.classList.contains('ezc-folded'); sec.classList.toggle('ezc-folded', on); fb.setAttribute('aria-expanded', String(!on)); setFolded(key, on); };
      if (g) {
        const ren = () => editName(gn, g.name, v => v ? renameGroup(g.id, v) : draw());
        gn.ondblclick = e => { e.stopPropagation(); ren(); };
        const ib = (label, svg, fn) => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ezc-gb'; b.title = label; b.setAttribute('aria-label', label + ': ' + g.name); b.innerHTML = svg; b.onclick = fn; h.appendChild(b); };
        ib(L('Renombrar grupo', 'Rename group'), '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M11 2.5 13.5 5 6 12.5H3.5V10z"/><path d="m9.5 4 2.5 2.5"/></svg>', ren);
        ib(L('Borrar grupo', 'Delete group'), '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.7 9h5.6l.7-9"/></svg>',
          () => { if (window.confirm(L('¿Borrar el grupo "' + g.name + '"? Sus proyectos no se borran: quedan sin grupo.', 'Delete the group "' + g.name + '"? Its projects are kept, without a group.'))) removeGroup(g.id); });
        if (renameNext === g.id) { renameNext = null; setTimeout(ren); }
      }
      sec.appendChild(h);
      if (items.length) sec.appendChild(listOf(items));
      else { const p = document.createElement('p'); p.className = 'ezc-hint'; p.textContent = g ? L('Arrastrá proyectos acá.', 'Drag projects here.') : L('Arrastrá un proyecto acá para sacarlo de su grupo.', 'Drag a project here to take it out of its group.'); sec.appendChild(p); }
      dropTarget(sec, id => setGroup(id, g ? g.id : null));
      return sec;
    };
    // Primero lo que no tiene grupo (ahí cae lo recién guardado, para arrastrarlo a un grupo), después los grupos.
    const loose = rows.filter(r => !r.project_id || !known.has(r.project_id));
    if (loose.length || !filtering) body.appendChild(section(null, loose));
    for (const g of gs) {
      const items = rows.filter(r => r.project_id === g.id);
      if (!items.length && filtering) continue;
      body.appendChild(section(g, items));
    }
    body.scrollTop = keep;
  }
  async function paintThumb(th, r) {
    let b = await getThumb(r.id);
    const ist = await inputState(r).catch(() => r.needs_input ? 'missing' : 'none');
    if (!b && r.recipe && r.recipe.ezpatterns && r.recipe.ezpatterns.code && !r.recipe.filterlab && !r.recipe.materia) b = await makeThumb(r);
    if (!b) b = await driveThumb(r);
    if (b) {
      let u = thumbURLs.get(r.id + r.updated_at); if (!u) { u = URL.createObjectURL(b); thumbURLs.set(r.id + r.updated_at, u); }
      th.innerHTML = '<img alt="" draggable="false">'; th.firstChild.src = u;
      if (ist === 'missing') th.insertAdjacentHTML('beforeend', '<span class="ezc-badge">' + ICON_PHOTO.replace(/22/g, '12') + L('Necesita tu imagen', 'Needs your image') + '</span>');
      else if (ist === 'drive') th.insertAdjacentHTML('beforeend', '<span class="ezc-badge">' + ICON_DRIVE.replace(/18/g, '12') + L('En tu Drive', 'In your Drive') + '</span>');
    } else {
      th.innerHTML = '<span class="ezc-need">' + (ist === 'missing' ? ICON_PHOTO + L('Necesita tu imagen', 'Needs your image')
        : ist === 'drive' ? ICON_DRIVE.replace(/18/g, '30') + L('En tu Drive', 'In your Drive') : ICON_KIND[r.kind].replace(/14/g, '30')) + '</span>';
    }
  }

  /* ---------- Arranque ---------- */
  function init(opts) {
    O = Object.assign({ app: 'ezpatterns', lang: 'es' }, opts || {});
    const btn = makeButton(); mainBtn = btn;
    if (O.place) O.place(btn);
    btn.classList.toggle('ezc-dark', isDark(btn.parentElement || document.body));
    // Sesión guardada o vuelta del login: se carga Supabase ya; si no, recién cuando haga falta.
    const cbErr = callbackError();
    if (cbErr) setTimeout(() => toast(L('No se pudo iniciar sesión: ', 'Sign-in failed: ') + cbErr), 600);
    if (ENABLED && (hasStoredSession() || isCallback())) client().catch(e => toast(errMsg(e)));
    else if (!ENABLED) pendingCode = null;
    if (DRIVE_ON && hasStoredSession()) setTimeout(() => { if (driveWanted()) gis().catch(() => {}); }, 1500);
    return btn;
  }
  function splashButton(box) {
    const w = makeButton({ splash: true, text: true }); w.classList.add('ezc-dark'); box.appendChild(w); return w;
  }

  window.EzCloud = { init, splashButton, save, open: openPanel, close: closePanel, sync, enabled: ENABLED, received,
    drive: DRIVE_ON, get user() { return user; }, strip, prepare,
    saveDialog: () => saveDialog().catch(e => toast(errMsg(e))), loginDialog, loginBlock, hasGoogle, list, thumb: thumbURL, add, currentRow,
    openRow: id => open(id), rename: (id, name) => update(id, { name: String(name).trim().slice(0, 120) }), duplicate, remove,
    detach: () => { setCurrent(null); stopAuto(); }, refreshImages,
    files: { list: fileList, blob: fileBlob, keep: keepFile, idOf: hashOf, setFolder: setFileFolder, rename: renameFile, remove: removeFile, projects: fileProjects, usage: fileUsage, check: fileCheck, locked: fileLocked, purge: purgeFiles, folders: fileFolders, addFolder, renameFolder, removeFolder, moveFolder, sync: driveSync, driveThumb: driveFileThumb, driveGet: driveFileGet, get driveOn() { return !!(DRIVE_ON && user && hasGoogle()); }, get driveReady() { return driveReadyNow(); } }, groups, addGroup, renameGroup, removeGroup, setGroup, groupEntries, popMenu, getView, setView, folded, setFolded, dragSource, dropTarget, rows: id => getRow(id), reloadButton, onChange: f => { listeners.add(f); return () => listeners.delete(f); } };
})();
