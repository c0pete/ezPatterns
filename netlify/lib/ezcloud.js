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
       open: row => { ... }                          // abrir una receta de este tipo en esta herramienta
     });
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
  const getThumb = id => tx('thumbs', 'readonly', s => s.get(id)).catch(() => null);
  const putThumb = (id, b) => tx('thumbs', 'readwrite', s => s.put(b, id)).catch(() => {});

  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => { const r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3 | 8)).toString(16); }));
  const now = () => new Date().toISOString();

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
    renderButtons();
    if (user && user.id !== was) afterLogin();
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
    if (uid) for (const r of await allRows()) if (r.owner === uid) await delRow(r.id);
    try { localStorage.removeItem('ezcloud.sync.' + uid); } catch (e) {}
    toast(L('Saliste de tu cuenta.', 'Signed out.'));
    refreshPanel();
  }

  /* ---------- Sincronización ---------- */
  const COLS = 'id,name,kind,recipe,needs_input,tags,favorite,project_id,created_at,updated_at,deleted_at';
  const toServer = r => ({ id: r.id, name: r.name, kind: r.kind, recipe: r.recipe, needs_input: !!r.needs_input, created_at: r.created_at, updated_at: r.updated_at, deleted_at: r.deleted_at || null });
  let syncing = null;
  function sync() {
    if (!user) return Promise.resolve();
    if (syncing) return syncing;
    syncing = (async () => {
      const c = await client(), uid = user.id, key = 'ezcloud.sync.' + uid;
      let since = null; try { since = localStorage.getItem(key); } catch (e) {}
      let q = c.from('recipes').select(COLS).order('updated_at', { ascending: true }).limit(1000);
      if (since) q = q.gt('updated_at', since);
      const { data, error } = await q; if (error) throw error;
      const local = new Map((await allRows()).map(r => [r.id, r]));
      let seen = since || '';
      for (const s of data || []) {
        s.updated_at = new Date(s.updated_at).toISOString(); s.created_at = new Date(s.created_at).toISOString();
        if (s.deleted_at) s.deleted_at = new Date(s.deleted_at).toISOString();
        if (s.updated_at > seen) seen = s.updated_at;
        const l = local.get(s.id);
        if (!l || (!l.dirty && l.updated_at !== s.updated_at) || (l.dirty && s.updated_at > l.updated_at)) {
          // Las dos cambiaron: se guarda también la de acá como copia, porque una receta es barata.
          if (l && l.dirty && s.updated_at > l.updated_at) await putRow(Object.assign({}, l, { id: uuid(), name: l.name + L(' (este navegador)', ' (this browser)') }));
          await putRow(Object.assign({}, s, { owner: uid, dirty: false }));
        }
      }
      const dirty = (await allRows()).filter(r => r.owner === uid && r.dirty);
      if (dirty.length) {
        const { error: e2 } = await c.from('recipes').upsert(dirty.map(toServer)); if (e2) throw e2;
        for (const r of dirty) await putRow(Object.assign(r, { dirty: false }));
      }
      // Margen de 10 minutos por si los relojes de dos computadoras no coinciden.
      if (seen) try { localStorage.setItem(key, new Date(Date.parse(seen) - 6e5).toISOString()); } catch (e) {}
    })().finally(() => { syncing = null; refreshPanel(); });
    return syncing;
  }
  async function afterLogin() {
    const uid = user.id;
    const orphans = (await allRows()).filter(r => !r.owner && !r.deleted_at);
    if (orphans.length && confirmBox(L('Tenés ' + orphans.length + ' receta' + (orphans.length > 1 ? 's' : '') + ' guardada' + (orphans.length > 1 ? 's' : '') + ' en este navegador. ¿Las subo a tu cuenta?',
      'You have ' + orphans.length + ' recipe' + (orphans.length > 1 ? 's' : '') + ' saved in this browser. Upload them to your account?'))) {
      for (const r of orphans) await putRow(Object.assign(r, { owner: uid, dirty: true }));
    }
    sync().then(() => toast(L('Sesión iniciada: tus recetas están sincronizadas.', 'Signed in: your recipes are synced.')), e => toast(errMsg(e)));
  }
  // Por ahora confirm() nativo: es una sola pregunta, al entrar por primera vez en este navegador.
  function confirmBox(msg) { try { return window.confirm(msg); } catch (e) { return false; } }

  /* ---------- Guardar / abrir ---------- */
  const curKey = () => 'ezcloud.current.' + O.app;
  const getCurrent = () => { try { return sessionStorage.getItem(curKey()); } catch (e) { return null; } };
  const setCurrent = id => { try { id ? sessionStorage.setItem(curKey(), id) : sessionStorage.removeItem(curKey()); } catch (e) {} };

  async function save(opts = {}) {
    const cur = O.current && O.current();
    const { recipe, needs_input } = prepare(cur);
    const kind = cur.kind || APP_KIND[O.app];
    let id = opts.asNew ? null : getCurrent(), prev = id ? await getRow(id) : null;
    if (prev && (prev.deleted_at || prev.kind !== kind)) prev = null;
    const name = String(opts.name || (prev && prev.name) || cur.name || L('Sin nombre', 'Untitled')).trim().slice(0, 120) || L('Sin nombre', 'Untitled');
    const t = now();
    const row = { id: prev ? prev.id : uuid(), name, kind, recipe, needs_input, tags: [], favorite: false,
      created_at: prev ? prev.created_at : t, updated_at: t, deleted_at: null, owner: user ? user.id : null, dirty: !!user };
    await putRow(row); setCurrent(row.id);
    const th = cur.thumb && await thumbBlob(cur.thumb); if (th) await putThumb(row.id, th);
    if (user) sync().catch(e => toast(errMsg(e)));
    toast((prev ? L('Guardado: ', 'Saved: ') : L('Guardado en Mis proyectos: ', 'Saved to My projects: ')) + name
      + (needs_input ? L(' (tu imagen no se guarda: al abrirla te la va a pedir)', ' (your image is not stored: you will be asked for it when opening)') : ''));
    refreshPanel();
    return row;
  }
  async function update(id, patch) {
    const r = await getRow(id); if (!r) return;
    Object.assign(r, patch, { updated_at: now(), dirty: !!user && r.owner === (user && user.id) });
    await putRow(r); if (user) sync().catch(e => toast(errMsg(e))); refreshPanel();
  }
  async function remove(id) {
    const r = await getRow(id); if (!r) return;
    if (r.owner && user && r.owner === user.id) await update(id, { deleted_at: now() });
    else { await delRow(id); refreshPanel(); }
    if (getCurrent() === id) setCurrent(null);
  }
  async function duplicate(id) {
    const r = await getRow(id); if (!r) return;
    const t = now(), c = Object.assign({}, r, { id: uuid(), name: r.name + L(' (copia)', ' (copy)'), created_at: t, updated_at: t, dirty: !!user, owner: user ? user.id : null });
    await putRow(c); const th = await getThumb(id); if (th) await putThumb(c.id, th);
    if (user) sync().catch(e => toast(errMsg(e))); refreshPanel();
  }
  async function open(id) {
    const r = await getRow(id); if (!r) return;
    const target = KINDS[r.kind];
    closePanel();
    if (target === O.app && O.open) {
      setCurrent(r.id);
      await O.open(r);
      if (r.needs_input) toast(L('Esta receta usa una imagen tuya que no se guarda: cargala de nuevo.', 'This recipe uses an image of yours that is not stored: load it again.'));
    } else if (window.EzLab) {
      await EzLab.send(target, r.recipe, { from: O.app, newTab: true });
    }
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
.ezc-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:12px;padding:12px 18px 18px;overflow:auto}
.ezc-card{border:1px solid var(--ezc-line);border-radius:12px;overflow:hidden;background:var(--ezc-soft);display:flex;flex-direction:column;transition:border-color .15s}
.ezc-card:hover,.ezc-card:focus-within{border-color:var(--ezc-acc)}
.ezc-card.ezc-cur{border-color:var(--ezc-acc);box-shadow:0 0 0 2px color-mix(in srgb,var(--ezc-acc) 30%,transparent)}
.ezc-th{aspect-ratio:1;display:grid;place-items:center;background:repeating-conic-gradient(var(--ezc-soft) 0 25%,transparent 0 50%) 0 0/16px 16px;color:var(--ezc-mute);cursor:pointer;border:0;padding:0;width:100%;position:relative}
.ezc-th img{width:100%;height:100%;object-fit:cover;display:block}
.ezc-th .ezc-need{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px;padding:8px;text-align:center}
.ezc-th .ezc-badge{position:absolute;left:6px;bottom:6px;display:flex;align-items:center;gap:4px;padding:2px 6px;border-radius:6px;font-size:11px;background:rgba(0,0,0,.62);color:#fff}
.ezc-cb{padding:8px 10px 10px;display:flex;flex-direction:column;gap:2px}
.ezc-cn{font-size:14px;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ezc-cm{display:flex;align-items:center;gap:5px;font-size:12px;color:var(--ezc-mute)}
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
@media (max-width:640px){.ezc-grid{grid-template-columns:repeat(2,minmax(0,1fr));padding:10px}.ezc-ph,.ezc-bar{padding-left:12px;padding-right:12px}}`;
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
    let left = r.right - W; if (left < 8) left = Math.min(r.left, innerWidth - W - 8);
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
    if (!opts.splash && O.current) item(m, L('Guardar en Mis proyectos', 'Save to My projects'), () => { close(); save().catch(e => toast(errMsg(e))); });
    item(m, L('Mis proyectos…', 'My projects…'), () => { close(); openPanel(); });
    m.appendChild(Object.assign(document.createElement('div'), { className: 'ezc-sep' }));
    if (user) { item(m, L('Salir', 'Sign out'), () => { close(); logout().catch(e => toast(errMsg(e))); }); return; }
    if (!ENABLED) {
      const p = document.createElement('p'); p.className = 'ezc-note';
      p.textContent = L('Por ahora se guarda solo en este navegador. Pronto vas a poder entrar con Google o email para tenerlo en todas tus computadoras.',
        'For now everything is saved in this browser only. Soon you will be able to sign in with Google or email to have it on all your computers.');
      m.appendChild(p); return;
    }
    item(m, L('Entrar con Google', 'Sign in with Google'), () => { close(); loginGoogle().catch(e => toast(errMsg(e))); }, ICON_G);
    const f = document.createElement('form'); f.className = 'ezc-email';
    f.innerHTML = '<input type="email" required autocomplete="email"><button class="ezc-btn" type="submit"></button>';
    const inp = f.querySelector('input'); inp.placeholder = L('o tu email', 'or your email'); inp.setAttribute('aria-label', 'Email');
    f.querySelector('button').textContent = L('Enviar link', 'Send link');
    f.onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); if (!v) return;
      loginEmail(v).then(() => { close(); toast(L('Te mandamos un link a ' + v + '. Abrilo en este navegador para entrar.', 'We sent a link to ' + v + '. Open it in this browser to sign in.')); }, e2 => toast(errMsg(e2))); };
    m.appendChild(f);
    const p = document.createElement('p'); p.className = 'ezc-note';
    p.textContent = L('Guardamos solo tus recetas (el código de cada diseño), nunca tus imágenes.', 'We only store your recipes (the code of each design), never your images.');
    m.appendChild(p);
  }

  /* Panel "Mis proyectos" */
  let panel = null, filt = { kind: 'all', q: '' };
  function openPanel() {
    css(); if (panel) return;
    const ov = document.createElement('div'); ov.className = 'ezc ezc-ov'; ov.classList.toggle('ezc-dark', isDark(document.body));
    ov.innerHTML = '<div class="ezc-panel" role="dialog" aria-modal="true"><div class="ezc-ph"><h2></h2><button type="button" class="ezc-btn ezc-pri ezc-save"></button><button type="button" class="ezc-x">×</button></div>'
      + '<div class="ezc-bar"><input type="search"><div class="ezc-chips"></div></div><p class="ezc-status"></p><div class="ezc-grid"></div></div>';
    const P = ov.querySelector('.ezc-panel');
    P.setAttribute('aria-label', L('Mis proyectos', 'My projects'));
    ov.querySelector('h2').textContent = L('Mis proyectos', 'My projects');
    const sv = ov.querySelector('.ezc-save');
    if (O.current) { sv.textContent = L('Guardar lo actual', 'Save current'); sv.onclick = () => askName(); } else sv.remove();
    const x = ov.querySelector('.ezc-x'); x.setAttribute('aria-label', L('Cerrar', 'Close')); x.onclick = closePanel;
    const s = ov.querySelector('input[type=search]'); s.placeholder = L('Buscar por nombre', 'Search by name'); s.value = filt.q;
    s.oninput = () => { filt.q = s.value; draw(); };
    const chips = ov.querySelector('.ezc-chips');
    for (const [k, label] of [['all', L('Todo', 'All')], ['pattern', 'ezPatterns'], ['filter', 'filterLab'], ['material', 'Materia']]) {
      const c = document.createElement('button'); c.type = 'button'; c.className = 'ezc-chip'; c.textContent = label; c.dataset.k = k;
      c.setAttribute('aria-pressed', String(filt.kind === k)); c.onclick = () => { filt.kind = k; chips.querySelectorAll('.ezc-chip').forEach(z => z.setAttribute('aria-pressed', String(z.dataset.k === k))); draw(); };
      chips.appendChild(c);
    }
    ov.addEventListener('pointerdown', e => { if (e.target === ov) closePanel(); });
    ov._esc = e => { if (e.key === 'Escape') closePanel(); };
    document.addEventListener('keydown', ov._esc);
    document.body.appendChild(ov); panel = ov;
    draw(); s.focus({ preventScroll: true });
    if (user) sync().catch(e => toast(errMsg(e)));
    else if (ENABLED && hasStoredSession()) client().catch(() => {});
  }
  function closePanel() { if (!panel) return; document.removeEventListener('keydown', panel._esc); panel.remove(); panel = null; }
  function refreshPanel() { if (panel) draw(); }
  function askName() {
    const cur = O.current && O.current(); const id = getCurrent();
    getRow(id).then(prev => {
      const def = prev && !prev.deleted_at ? prev.name : (cur && cur.name) || '';
      const n = window.prompt(L('Nombre del proyecto', 'Project name'), def); if (n === null) return;
      return save({ name: n, asNew: !prev || n.trim() !== prev.name });
    }).catch(e => toast(errMsg(e)));
  }
  const thumbURLs = new Map();
  async function draw() {
    const P = panel; if (!P) return;
    const grid = P.querySelector('.ezc-grid'), st = P.querySelector('.ezc-status');
    st.textContent = user ? L('Sincronizado con tu cuenta (' + (user.email || '') + '). Solo recetas: tus imágenes no se suben.', 'Synced with your account (' + (user.email || '') + '). Recipes only: your images are never uploaded.')
      : L('Guardado solo en este navegador.' + (ENABLED ? ' Entrá con tu cuenta para no perderlo.' : ''), 'Saved in this browser only.' + (ENABLED ? ' Sign in to keep it safe.' : ''));
    const uid = user && user.id, q = filt.q.trim().toLowerCase(), curId = getCurrent();
    const rows = (await allRows()).filter(r => !r.deleted_at && (!r.owner || r.owner === uid)
      && (filt.kind === 'all' || r.kind === filt.kind) && (!q || r.name.toLowerCase().includes(q)))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at));
    if (P !== panel) return;
    grid.innerHTML = '';
    if (!rows.length) {
      const e = document.createElement('p'); e.className = 'ezc-empty';
      e.textContent = q || filt.kind !== 'all' ? L('No hay nada con ese filtro.', 'Nothing matches.')
        : L('Todavía no guardaste nada. Usá "Guardar lo actual" o el menú de tu usuario en cualquiera de las tres herramientas.', 'Nothing saved yet. Use "Save current" or your user menu in any of the three tools.');
      grid.appendChild(e); return;
    }
    const fmt = new Intl.DateTimeFormat(en() ? 'en' : 'es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    for (const r of rows) {
      const c = document.createElement('div'); c.className = 'ezc-card' + (r.id === curId ? ' ezc-cur' : '');
      c.innerHTML = '<button type="button" class="ezc-th"></button><div class="ezc-cb"><span class="ezc-cn"></span><span class="ezc-cm"></span><div class="ezc-ca"></div></div>';
      const th = c.querySelector('.ezc-th'), here = KINDS[r.kind] === O.app;
      th.setAttribute('aria-label', L('Abrir ', 'Open ') + r.name); th.title = here ? L('Abrir', 'Open') : L('Abrir en ', 'Open in ') + KIND_NAME()[r.kind];
      th.onclick = () => open(r.id).catch(e => toast(errMsg(e)));
      c.querySelector('.ezc-cn').textContent = r.name; c.querySelector('.ezc-cn').title = r.name;
      const meta = c.querySelector('.ezc-cm'); meta.innerHTML = ICON_KIND[r.kind] || '';
      meta.appendChild(document.createTextNode(KIND_NAME()[r.kind] + ' · ' + fmt.format(new Date(r.updated_at)) + (r.owner ? '' : (ENABLED ? L(' · local', ' · local') : ''))));
      const acts = c.querySelector('.ezc-ca');
      const act = (label, fn) => { const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.onclick = fn; acts.appendChild(b); };
      act(L('Renombrar', 'Rename'), () => { const n = window.prompt(L('Nuevo nombre', 'New name'), r.name); if (n && n.trim()) update(r.id, { name: n.trim().slice(0, 120) }); });
      act(L('Duplicar', 'Duplicate'), () => duplicate(r.id));
      act('.json', () => download(r));
      act(L('Borrar', 'Delete'), () => { if (window.confirm(L('¿Borrar "' + r.name + '"?', 'Delete "' + r.name + '"?'))) remove(r.id); });
      grid.appendChild(c);
      paintThumb(th, r);
    }
  }
  async function paintThumb(th, r) {
    let b = await getThumb(r.id);
    if (!b && r.recipe && r.recipe.ezpatterns && r.recipe.ezpatterns.code && !r.recipe.filterlab && !r.recipe.materia) b = await makeThumb(r);
    if (b) {
      let u = thumbURLs.get(r.id + r.updated_at); if (!u) { u = URL.createObjectURL(b); thumbURLs.set(r.id + r.updated_at, u); }
      th.innerHTML = '<img alt="">'; th.firstChild.src = u;
      if (r.needs_input) th.insertAdjacentHTML('beforeend', '<span class="ezc-badge">' + ICON_PHOTO.replace(/22/g, '12') + L('Necesita tu imagen', 'Needs your image') + '</span>');
    } else {
      th.innerHTML = '<span class="ezc-need">' + (r.needs_input ? ICON_PHOTO + L('Necesita tu imagen', 'Needs your image') : ICON_KIND[r.kind].replace(/14/g, '30')) + '</span>';
    }
  }

  /* ---------- Arranque ---------- */
  function init(opts) {
    O = Object.assign({ app: 'ezpatterns', lang: 'es' }, opts || {});
    const btn = makeButton();
    if (O.place) O.place(btn);
    btn.classList.toggle('ezc-dark', isDark(btn.parentElement || document.body));
    // Sesión guardada o vuelta del login: se carga Supabase ya; si no, recién cuando haga falta.
    const cbErr = callbackError();
    if (cbErr) setTimeout(() => toast(L('No se pudo iniciar sesión: ', 'Sign-in failed: ') + cbErr), 600);
    if (ENABLED && (hasStoredSession() || isCallback())) client().catch(e => toast(errMsg(e)));
    else if (!ENABLED) pendingCode = null;
    return btn;
  }
  function splashButton(box) {
    const w = makeButton({ splash: true, text: true }); w.classList.add('ezc-dark'); box.appendChild(w); return w;
  }

  window.EzCloud = { init, splashButton, save, open: openPanel, close: closePanel, sync, enabled: ENABLED,
    get user() { return user; }, strip, prepare };
})();
