/* ezlab.js — lo que comparten ezPatterns, filterLab y Materia dentro de ezpatterns.app.
   Script clásico, sin build: <script src="/lib/ezlab.js"></script> deja window.EzLab.

   1) Receta común (format "ezlab.recipe"): un bloque por herramienta, todos opcionales.
      {
        "format": "ezlab.recipe", "version": 1,
        "ezpatterns": { "code": "ezp1~..." },          // código de diseño de ezPatterns (o { "settings": {...} })
        "filterlab":  { "graph": { app:"filterlab-nodos", nodes, edges, ... } },
        "materia":    { "params": {...} }               // los params de material.json de Materia
      }
      La receta describe cómo se generó la imagen; cada herramienta usa los bloques que entiende y conserva los demás
      para pasarlos a la siguiente.

   2) Pase entre herramientas (mismo origen): EzLab.send("materia" | "filter", receta, { image }) guarda la receta
      (y una imagen opcional, para cuando la fuente es una foto) en IndexedDB y abre la otra herramienta con
      #ezlab=<id>. La herramienta de destino llama a EzLab.receive() al arrancar.
      Con opts.back se manda de vuelta lo que la herramienta de origen necesita para rearmarse (por ejemplo, la sesión de
      Materia cuando el pase es en la misma pestaña); opts.data lleva datos sueltos del pase.
      Con opts.reply la herramienta de destino puede devolver el resultado a esta misma pestaña (EzLab.reply), por
      ejemplo: Materia manda un mapa a filterLab y filterLab lo devuelve editado al mismo mapa.

   3) Motor de ezPatterns: EzLab.ezpatterns() carga ezPatterns en un iframe oculto (/?engine) y usa su propio
      renderTo. No hay copia del motor: lo que cambie en ezPatterns lo ven las otras herramientas sin tocar nada.
      EzLab.filterlab() hace lo mismo con filterLab (/filter/?engine) para volver a correr un grafo sobre una imagen.

   4) Botón común "Enviar a…": EzLab.sendMenu({items}) arma el mismo botón con menú en las tres herramientas.
      Los pases abren una pestaña nueva; si la herramienta de destino es la que abrió a esta, el pase vuelve a esa pestaña. */
(function () {
  'use strict';
  const FORMAT = 'ezlab.recipe', VERSION = 1;
  const PAGES = { ezpatterns: '/', materia: '/materia/', filter: '/filter/' };
  const CODE_RE = /ezp1~[^\s&#"']*/;

  /* ---------- Receta ---------- */
  function isRecipe(j) { return !!j && typeof j === 'object' && j.format === FORMAT; }
  function recipe(blocks) {
    const r = { format: FORMAT, version: VERSION };
    for (const k of ['ezpatterns', 'filterlab', 'materia']) if (blocks && blocks[k]) r[k] = blocks[k];
    return r;
  }
  // Une una receta anterior con bloques nuevos (los nuevos pisan a los viejos).
  function extend(prev, blocks) { return recipe(Object.assign({}, isRecipe(prev) ? prev : {}, blocks)); }
  // Bloque de ezPatterns a partir de lo que pegue el usuario: código ezp1~, link con ?c=, o el .json viejo de "Guardar ajustes".
  function ezBlock(x) {
    if (!x) return null;
    if (typeof x === 'string') {
      const m = CODE_RE.exec(x); if (m) return { code: m[0] }; // tal cual: el código ya viene escapado (%20…)
      try { return ezBlock(JSON.parse(x)); } catch (e) { return null; }
    }
    if (typeof x !== 'object') return null;
    if (isRecipe(x)) return x.ezpatterns || null;
    if (typeof x.code === 'string' && CODE_RE.test(x.code)) return { code: x.code };
    const s = x.settings || x;
    if (s && Array.isArray(s.layers)) return { settings: s };
    return null;
  }

  /* ---------- Pase entre herramientas (IndexedDB) ---------- */
  const DB = 'ezlab', STORE = 'handoff';
  function db() {
    return new Promise((res, rej) => {
      const q = indexedDB.open(DB, 1);
      q.onupgradeneeded = () => q.result.createObjectStore(STORE);
      q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error);
    });
  }
  async function idb(mode, fn) {
    const d = await db();
    return new Promise((res, rej) => {
      const t = d.transaction(STORE, mode), s = t.objectStore(STORE), r = fn(s);
      t.oncomplete = () => { d.close(); res(r && r.result); }; t.onerror = () => { d.close(); rej(t.error); };
    });
  }
  async function send(target, r, opts = {}) {
    const page = PAGES[target]; if (!page) throw new Error('destino desconocido: ' + target);
    // Volver: si la herramienta de destino es la pestaña que abrió a esta (o una anterior en la cadena), el pase va
    // ahí y se la trae al frente, en vez de abrir otra pestaña.
    if (!opts.sameTab && !opts.newTab) {
      const w = findApp(target);
      if (w) {
        const ok = await deliver(w.EzLab.TAB, { type: 'handoff', payload: { recipe: recipe(r), image: opts.image || null, from: opts.from || '', reply: opts.reply ? Object.assign({ tab: TAB }, opts.reply) : null, back: opts.back || null, data: opts.data || null } });
        if (ok) { try { w.focus(); } catch (e) {} return 'returned'; }
      }
    }
    // ezPatterns abre diseños por link (?c=código): no hace falta guardar nada.
    const rr = recipe(r);
    if (target === 'ezpatterns' && rr.ezpatterns && rr.ezpatterns.code) {
      const url = page + '?c=' + rr.ezpatterns.code; const w = opts.sameTab ? null : window.open(url, '_blank'); if (!w) location.href = url; return 'link';
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await idb('readwrite', s => {
      // Limpieza: pases de más de un día que nadie abrió.
      const old = Date.now() - 864e5;
      s.openCursor().onsuccess = e => { const c = e.target.result; if (!c) return; if ((c.value && c.value.t || 0) < old) c.delete(); c.continue(); };
      return s.put({ t: Date.now(), recipe: recipe(r), image: opts.image || null, from: opts.from || '', reply: opts.reply ? Object.assign({ tab: TAB }, opts.reply) : null, back: opts.back || null, data: opts.data || null }, id);
    });
    const url = page + '#ezlab=' + id;
    // Pestaña nueva (lo que había acá queda como estaba); sin noopener, para poder volver a esta pestaña después.
    const w = opts.sameTab ? null : window.open(url, '_blank');
    if (!w) location.href = url;
    return id;
  }
  async function receive() {
    const m = /[#&]ezlab=([a-z0-9]+)/.exec(location.hash); if (!m) return null;
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
    try {
      const v = await idb('readonly', s => s.get(m[1]));
      if (!v) return null;
      idb('readwrite', s => s.delete(m[1])).catch(() => {});
      return { recipe: v.recipe, image: v.image || null, from: v.from || '', reply: v.reply || null, back: v.back || null, data: v.data || null };
    } catch (e) { return null; }
  }

  /* ---------- Devolver un resultado a la pestaña que lo pidió (BroadcastChannel) ---------- */
  const TAB = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('ezlab') : null;
  const handlers = [];
  if (bc) bc.onmessage = async e => {
    const m = e.data || {};
    if (m.type === 'return' && m.to === TAB) {
      bc.postMessage({ type: 'ack', to: m.from, id: m.id });
      for (const h of handlers) { try { await h(m.payload, m.reply); } catch (err) { console.warn(err); } }
    }
    if (m.type === 'handoff' && m.to === TAB && handoffFn) {
      bc.postMessage({ type: 'ack', to: m.from, id: m.id });
      try { await handoffFn(m.payload); } catch (err) { console.warn(err); }
    }
  };
  // Manda un mensaje a una pestaña puntual y espera que confirme.
  function deliver(tab, msg) {
    if (!bc || !tab) return Promise.resolve(false);
    const id = Math.random().toString(36).slice(2);
    return new Promise(res => {
      const t = setTimeout(() => { bc.removeEventListener('message', on); res(false); }, 1500);
      function on(e) { const m = e.data || {}; if (m.type === 'ack' && m.to === TAB && m.id === id) { clearTimeout(t); bc.removeEventListener('message', on); res(true); } }
      bc.addEventListener('message', on);
      bc.postMessage(Object.assign({ to: tab, from: TAB, id }, msg));
    });
  }
  /* Cada herramienta se nombra al arrancar (window.name = "ezlab-<app>") y dice qué hacer con un pase que le llega a
     una pestaña ya abierta (mismo formato que receive()). */
  let handoffFn = null, APP = '';
  function register(app, onHandoff) { APP = app; try { window.name = 'ezlab-' + app; } catch (e) {} handoffFn = onHandoff || null; }
  // La pestaña de esa herramienta en la cadena de pestañas que abrieron a esta (opener), si sigue abierta.
  function findApp(app) {
    let w = null; try { w = window.opener; } catch (e) {}
    for (let i = 0; i < 8 && w; i++) {
      try { if (!w.closed && w.name === 'ezlab-' + app && w.EzLab && w.EzLab.TAB) return w; w = w.opener; } catch (e) { return null; }
    }
    return null;
  }
  function focusApp(app) { const w = findApp(app); if (!w) return false; try { w.focus(); } catch (e) {} return true; }
  // Manda payload ({image, recipe, ...}) a la pestaña de reply.tab. Devuelve true si esa pestaña lo recibió.
  function reply(r, payload) {
    if (!r || !r.tab) return Promise.resolve(false);
    return deliver(r.tab, { type: 'return', reply: r, payload });
  }
  function onReturn(fn) { handlers.push(fn); }

  /* ---------- Motores en iframes ocultos (mismo origen) ---------- */
  function engineFrame(page, global, name) {
    return new Promise((res, rej) => {
      const f = document.createElement('iframe');
      f.src = page + '?engine';
      f.title = 'motor de ' + name; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-10000px;top:0;width:1200px;height:800px;border:0;visibility:hidden;pointer-events:none';
      let tries = 0;
      const poll = () => {
        let E = null; try { E = f.contentWindow && f.contentWindow[global]; } catch (e) {}
        if (E) return res({ E, f });
        if (++tries > 300) { f.remove(); return rej(new Error('no se pudo cargar el motor de ' + name)); }
        setTimeout(poll, 100);
      };
      f.onload = poll;
      document.body.appendChild(f);
    });
  }
  let flP = null;
  // filterLab: render(graph, imagen) → Blob PNG con la salida del grafo, al tamaño de la imagen.
  function filterlab() {
    if (!flP) flP = engineFrame(PAGES.filter, 'filterEngine', 'filterLab').then(({ E }) => {
      let q = Promise.resolve();
      // De a uno por vez: el motor usa un solo grafo.
      // El Blob se rehace en esta página: el del iframe es de otro realm y instanceof Blob da false acá.
      const local = async b => new Blob([await b.arrayBuffer()], { type: b.type || 'image/png' });
      return { render: (graph, image) => (q = q.catch(() => {}).then(() => E.render(graph, image)).then(local)) };
    }).catch(e => { flP = null; throw e; });
    return flP;
  }

  /* ---------- Motor de ezPatterns (iframe oculto) ---------- */
  let ezP = null;
  function ezpatterns() {
    if (!ezP) ezP = engineFrame(PAGES.ezpatterns, 'ezEngine', 'ezPatterns').then(({ E, f }) => wrap(E, f)).catch(e => { ezP = null; throw e; });
    return ezP;
  }
  function wrap(E, frame) {
    const doc = frame.contentDocument;
    const cfgFor = (block, N) => {
      const b = ezBlock(block); if (!b) throw new Error('no parece un código de ezPatterns');
      const cfg = b.code ? E.parseCode(b.code) : E.normalizeState(JSON.parse(JSON.stringify(b.settings)));
      if (N) cfg.N = N;
      return cfg;
    };
    // Dibuja y copia a un canvas de esta página. Las fuentes de Google que use un estilo de texto se cargan
    // la primera vez: si cambió algo, se vuelve a dibujar.
    async function render(block, N) {
      const cfg = cfgFor(block, N), c = doc.createElement('canvas');
      const draw = () => {
        E.render(c, cfg);
        const out = document.createElement('canvas'); out.width = c.width; out.height = c.height;
        out.getContext('2d').drawImage(c, 0, 0); return out;
      };
      let out = draw();
      if (doc.fonts && doc.fonts.status !== 'loaded') {
        await Promise.race([doc.fonts.ready, new Promise(r => setTimeout(r, 2000))]);
        out = draw();
      }
      return out;
    }
    const styles = cfg => cfg.layers.filter((L, i) => cfg['layer' + (i + 1) + 'On'] !== false).map(L => L.style);
    return {
      render, version: E.version,
      code: block => { const b = ezBlock(block); return b && b.code ? b.code : E.designCode(cfgFor(b)); },
      describe: block => styles(cfgFor(block)).join('+')
    };
  }


  /* ---------- Botón "Enviar a…" (el mismo en las tres herramientas) ----------
     EzLab.sendMenu({ lang, items:[{id, label, hint, disabled, onClick}], onOpen, height, radius }) → { el, set(id, cambios) }.
     Devuelve el botón con su menú; cada página lo pone arriba a la derecha. Se ve igual en todas: trae su propio estilo. */
  const ICON_SEND = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';
  const ICON_TOOL = {
    ezpatterns: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/></svg>',
    filter: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9" cy="9" r="6"/><circle cx="15" cy="9" r="6"/><circle cx="12" cy="15" r="6"/></svg>',
    materia: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2 3 7l9 5 9-5-9-5Z"/><path d="m3 17 9 5 9-5"/><path d="m3 12 9 5 9-5"/></svg>'
  };
  function sendMenu(o = {}) {
    if (!document.getElementById('ezsend-css')) {
      const st = document.createElement('style'); st.id = 'ezsend-css';
      st.textContent = `
.ezsend{position:relative;display:inline-flex;flex:none;font:500 13px/1.2 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;text-transform:none}
.ezsend *{box-sizing:border-box}
.ezsend>.ezs-btn{display:inline-flex;align-items:center;gap:7px;height:var(--ezsend-h,36px);padding:0 14px 0 12px;border-radius:var(--ezsend-r,9px);border:1px solid var(--ezsuite,#e0991c);background:transparent;color:var(--ezsuite,#e0991c);font-family:inherit;font-weight:600;font-size:13px;line-height:1;cursor:pointer;white-space:nowrap;box-shadow:0 1px 0 rgba(0,0,0,.08)}
.ezsend>.ezs-btn:hover,.ezsend>.ezs-btn[aria-expanded="true"]{background:color-mix(in srgb,var(--ezsuite,#e0991c) 14%,transparent)}
.ezsend>.ezs-btn .ezs-car{margin-left:1px;opacity:.7;transition:transform .15s}
.ezsend>.ezs-btn[aria-expanded="true"] .ezs-car{transform:rotate(180deg)}
.ezsend>.ezs-menu{position:absolute;top:calc(100% + 6px);right:0;z-index:9500;min-width:250px;padding:5px;border-radius:11px;background:#17191b;border:1px solid #2c3034;box-shadow:0 14px 40px rgba(0,0,0,.4);display:grid;gap:2px}
.ezsend>.ezs-menu[hidden]{display:none}
.ezsend .ezs-it{display:grid;grid-template-columns:30px 1fr;align-items:center;gap:2px 8px;width:100%;padding:8px 10px 8px 6px;border:0;border-radius:8px;background:none;color:#e9ebed;text-align:left;cursor:pointer;font:inherit}
.ezsend .ezs-it:hover:not(:disabled),.ezsend .ezs-it:focus-visible{background:#24282b;outline:none}
.ezsend .ezs-it:disabled{cursor:default;opacity:.45}
.ezsend .ezs-ic{grid-row:span 2;display:grid;place-items:center;width:30px;height:30px;border-radius:8px;background:#24282b;color:var(--ezsuite,#e0991c)}
.ezsend .ezs-l{font-weight:600}
.ezsend .ezs-h{font-size:11.5px;color:#9aa1a7;font-weight:400}
@media (max-width:560px){.ezsend>.ezs-btn .ezs-tx{display:none}.ezsend>.ezs-btn{padding:0 10px}}`;
      document.head.appendChild(st);
    }
    const en = o.lang === 'en';
    const el = document.createElement('div'); el.className = 'ezsend';
    // Mismo color en toda la suite (el amarillo de ezPatterns); alto y radio se ajustan a los botones de cada página.
    if (o.height) el.style.setProperty('--ezsend-h', o.height + 'px');
    if (o.radius) el.style.setProperty('--ezsend-r', o.radius + 'px');
    const btn = document.createElement('button'); btn.type = 'button'; btn.className = 'ezs-btn';
    btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = ICON_SEND + '<span class="ezs-tx">' + (en ? 'Send to…' : 'Enviar a…') + '</span><svg class="ezs-car" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
    btn.title = en ? 'Take this to another ezpatterns.app tool' : 'Llevar esto a otra herramienta de ezpatterns.app';
    const menu = document.createElement('div'); menu.className = 'ezs-menu'; menu.setAttribute('role', 'menu'); menu.hidden = true;
    const its = {};
    const paint = (b, it) => {
      b.disabled = !!it.disabled; b.title = it.title || '';
      b.innerHTML = '<span class="ezs-ic">' + (ICON_TOOL[it.tool || it.id] || ICON_SEND) + '</span><span class="ezs-l"></span><span class="ezs-h"></span>';
      b.querySelector('.ezs-l').textContent = it.label; b.querySelector('.ezs-h').textContent = it.hint || '';
    };
    const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
    for (const it of o.items || []) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ezs-it'; b.setAttribute('role', 'menuitem'); paint(b, it);
      b.onclick = e => { close(); it.onClick && it.onClick(e); };
      its[it.id] = { b, it }; menu.appendChild(b);
    }
    btn.onclick = e => { e.stopPropagation(); const open = menu.hidden; if (open && o.onOpen) o.onOpen(); menu.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) { const f = menu.querySelector('.ezs-it:not(:disabled)'); f && f.focus(); } };
    document.addEventListener('pointerdown', e => { if (!el.contains(e.target)) close(); });
    el.addEventListener('keydown', e => { if (e.key === 'Escape' && !menu.hidden) { e.stopPropagation(); close(); btn.focus(); } });
    el.append(btn, menu);
    return { el, set(id, ch) { const x = its[id]; if (!x) return; Object.assign(x.it, ch); paint(x.b, x.it); } };
  }

  /* ---------- Botones "Enviar a" (de a dos, con flecha al final) ----------
     EzLab.sendButtons({ lang, items:[{id, tool, label, title, disabled, onClick}], height, radius, fill }) → { el, set(id, cambios) }.
     Igual en las tres herramientas: contorno amarillo, ícono de la app, "Enviar a" + nombre, y una flecha. */
  const ICON_ARROW = '<svg class="ezsb-ar" viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14"/><path d="m13 6 6 6-6 6"/></svg>';
  function sendButtons(o = {}) {
    if (!document.getElementById('ezsb-css')) {
      const st = document.createElement('style'); st.id = 'ezsb-css';
      st.textContent = `
.ezsends{display:flex;gap:8px;flex:none;font-family:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;letter-spacing:0;text-transform:none}
.ezsends.fill{display:grid;grid-template-columns:1fr 1fr}
.ezsends .ezsb{display:inline-flex;align-items:center;gap:8px;height:var(--ezsend-h,36px);padding:0 10px 0 9px;border-radius:var(--ezsend-r,9px);border:1px solid var(--ezsuite,#e0991c);background:transparent;color:var(--ezsuite,#e0991c);cursor:pointer;white-space:nowrap;font:inherit;text-align:left;box-sizing:border-box}
.ezsends.fill .ezsb{height:auto;min-height:46px;padding:7px 10px}
.ezsends .ezsb:hover:not(:disabled){background:color-mix(in srgb,var(--ezsuite,#e0991c) 14%,transparent)}
.ezsends .ezsb:disabled{opacity:.42;cursor:default}
.ezsends .ezsb svg{flex:none}
.ezsends .ezsb-t{display:flex;flex-direction:column;line-height:1.1;flex:1;min-width:0}
.ezsends .ezsb-t small{font-size:10.5px;font-weight:500;opacity:.8}
.ezsends .ezsb-t b{font-size:13px;font-weight:600}
.ezsends .ezsb-ar{margin-left:2px;opacity:.9}
@media (max-width:760px){.ezsends:not(.fill) .ezsb-t small{display:none}}`;
      document.head.appendChild(st);
    }
    const en = o.lang === 'en';
    const el = document.createElement('div'); el.className = 'ezsends' + (o.fill ? ' fill' : '');
    if (o.height) el.style.setProperty('--ezsend-h', o.height + 'px');
    if (o.radius) el.style.setProperty('--ezsend-r', o.radius + 'px');
    const its = {};
    const paint = (b, it) => {
      b.disabled = !!it.disabled; b.title = it.title || '';
      b.innerHTML = (ICON_TOOL[it.tool || it.id] || '') + '<span class="ezsb-t"><small>' + (en ? 'Send to' : 'Enviar a') + '</small><b></b></span>' + ICON_ARROW;
      b.querySelector('b').textContent = it.label; b.setAttribute('aria-label', (en ? 'Send to ' : 'Enviar a ') + it.label);
    };
    for (const it of o.items || []) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'ezsb'; b.dataset.id = it.id; paint(b, it);
      b.onclick = e => it.onClick && it.onClick(e); its[it.id] = { b, it }; el.appendChild(b);
    }
    return { el, set(id, ch) { const x = its[id]; if (!x) return; Object.assign(x.it, ch); paint(x.b, x.it); } };
  }

  /* ---------- Splash de la suite (al entrar a ezpatterns.app) ----------
     Se muestra solo al entrar directo: no si llega un pase (#ezlab=, ?c=), si se viene de otra herramienta de la suite
     (referrer del mismo sitio o pestaña abierta por otra), ni más de una vez por sesión de la pestaña. */
  // Logos de cada herramienta para el splash (el de ezPatterns con lo oscuro aclarado, porque el fondo es oscuro)
  const LOGOS = { ezpatterns: '<svg viewBox="92.08 482.38 153.13 153.15" aria-hidden="true"><path d="M233.33,504.59l6.68-11.07-136.61-3.61v131.41h10.33l5.45,14.21h118.57c4.12,0,7.46-3.34,7.46-7.46v-112.84l-11.88-10.64ZM149.03,601.58l-3.22-2.85,3.12-3.29v-54.93l57.88-1.32,6.58,4.6-64.37,57.79Z" fill="#e0991c"/> <g> <path d="M238.32,482.39H98.97c-3.81,0-6.89,3.09-6.89,6.89v139.34c0,3.81,3.09,6.89,6.89,6.89h27.05l119.19-119.19v-27.05c0-3.81-3.09-6.89-6.89-6.89ZM154.55,571.14v-23.4c0-1.59,1.29-2.88,2.88-2.88h23.4c.78,0,1.18.95.62,1.5l-25.4,25.4c-.55.55-1.5.16-1.5-.62ZM203.98,523.63h-62.76c-4.36,0-7.9,3.54-7.9,7.9v62.76l-22.81,22.81v-108.38c0-4.36,3.54-7.9,7.9-7.9h108.38l-22.81,22.81Z" fill="#eceef0"/> <polygon points="156.4 635.52 190.36 635.52 245.21 578.02 245.21 545.07 156.4 635.52" fill="#eceef0"/> <path d="M245.21,628.06v-23.1l-30.63,30.56h23.16c4.12,0,7.46-3.34,7.46-7.46Z" fill="#eceef0"/> </g></svg>', filter: '<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="11" cy="11" r="7" fill="none" stroke="#4fc3d3" stroke-width="2"/><circle cx="17" cy="11" r="7" fill="none" stroke="#e2508f" stroke-width="2"/><circle cx="14" cy="16" r="7" fill="none" stroke="#e9cf3a" stroke-width="2"/><path d="M14 2v24M2 14h24" stroke="#ece8de" stroke-width="1"/></svg>', materia: '<svg viewBox="0 0 24 24" fill="none" stroke="#e0991c" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.5 3 7.2l9 4.7 9-4.7z" fill="rgba(224,153,28,.18)"/><path d="m3 12 9 4.7 9-4.7"/><path d="m3 16.8 9 4.7 9-4.7"/></svg>' };
  function splash(o = {}) {
    const en = o.lang === 'en';
    let seen = false; try { seen = sessionStorage.getItem('ezlab.splash') === '1'; sessionStorage.setItem('ezlab.splash', '1'); } catch (e) {}
    let fromSuite = false; try { fromSuite = !!document.referrer && new URL(document.referrer).origin === location.origin; } catch (e) {}
    let opened = false; try { opened = !!window.opener; } catch (e) {}
    if (!o.force && (seen || fromSuite || opened || /[#&]ezlab=/.test(location.hash) || /[?&](c|engine)=?/.test(location.search) || window.top !== window)) return null;
    if (!document.getElementById('ezsplash-css')) {
      const st = document.createElement('style'); st.id = 'ezsplash-css';
      st.textContent = `
.ezsplash{position:fixed;inset:0;z-index:10000;display:grid;place-items:center;padding:16px;background:rgba(0,0,0,.4);-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);font-family:"IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;animation:ezsp-in .18s ease-out}
@keyframes ezsp-in{from{opacity:0}to{opacity:1}}
.ezsplash .ezsp-box{position:relative;overflow:hidden;width:min(880px,100%);border-radius:18px;padding:22px 26px 22px;background:radial-gradient(120% 70% at 50% -10%,rgba(224,153,28,.16),transparent 60%),rgba(22,24,27,.85);border:1px solid rgba(224,153,28,.4);box-shadow:0 0 0 1px rgba(0,0,0,.3),0 0 60px rgba(224,153,28,.14),0 30px 80px rgba(0,0,0,.45);color:#eceef0;box-sizing:border-box;animation:ezsp-up .28s cubic-bezier(.2,.8,.2,1)}
.ezsplash .ezsp-box::before{content:"";position:absolute;left:0;right:0;top:0;height:3px;background:linear-gradient(90deg,transparent,#e0991c 20%,#f5c25a 50%,#e0991c 80%,transparent)}
@keyframes ezsp-up{from{opacity:0;transform:translateY(10px) scale(.985)}to{opacity:1;transform:none}}
.ezsplash h2{margin:0 0 6px;font-size:24px;font-weight:700;letter-spacing:-.01em;text-align:center}.ezsplash h2 span{color:#e0991c}
.ezsplash .ezsp-sub{margin:4px 0 16px;color:#aab1b7;font-size:14px;text-align:center}
.ezsplash .ezsp-apps{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.ezsplash .ezsp-app{display:flex;flex-direction:column;align-items:center;gap:12px;padding:24px 18px 20px;text-align:center;border-radius:14px;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.04);color:inherit;text-decoration:none;text-align:left;cursor:pointer;font:inherit;transition:border-color .15s,background .15s,transform .15s}
.ezsplash .ezsp-app{--c:224,153,28}.ezsplash .ezsp-app[data-app=filter]{--c:198,224,43}.ezsplash .ezsp-app[data-app=materia]{--c:34,189,224}
.ezsplash .ezsp-app:hover,.ezsplash .ezsp-app:focus-visible{border-color:rgb(var(--c));background:rgba(var(--c),.1);outline:none;transform:translateY(-2px)}
.ezsplash .ezsp-lock{display:flex;align-items:center;justify-content:center;gap:10px;height:52px}
.ezsplash .ezsp-ic{display:grid;place-items:center;width:44px;height:44px;flex:none}
.ezsplash .ezsp-ic svg{width:40px;height:40px}
.ezsplash .ezsp-name{font-size:25px;font-weight:700;letter-spacing:-.02em;line-height:1;white-space:nowrap}.ezsplash .ezsp-name b{color:#e0991c;font-weight:inherit}.ezsplash .ezsp-name sup{color:#e0991c;font-size:11px;font-weight:600;letter-spacing:.04em;margin-left:3px;vertical-align:top;position:relative;top:1px}
.ezsplash .ezsp-mark{display:block;width:auto;height:24px;max-width:100%}.ezsplash .ezsp-mark-m{height:21px}
.ezsplash .ezsp-desc{font-size:13px;line-height:1.45;color:#b9c0c6}
.ezsplash .ezsp-x{position:absolute;top:12px;right:12px;width:32px;height:32px;border-radius:8px;border:0;background:transparent;color:#aab1b7;cursor:pointer;display:grid;place-items:center}
.ezsplash .ezsp-x:hover{background:rgba(255,255,255,.08);color:#fff}
@media (max-width:640px){.ezsplash .ezsp-apps{grid-template-columns:1fr}.ezsplash .ezsp-box{padding:22px 16px 16px}.ezsplash .ezsp-app{align-items:flex-start;text-align:left;padding:14px;gap:6px}.ezsplash .ezsp-lock{justify-content:flex-start;height:40px}.ezsplash .ezsp-ic,.ezsplash .ezsp-ic svg{width:32px;height:32px}.ezsplash .ezsp-name{font-size:21px}.ezsplash .ezsp-sub{padding:0 30px}.ezsplash .ezsp-mark{height:21px}.ezsplash .ezsp-mark-m{height:18px}}`;
      document.head.appendChild(st);
    }
    const WORD = { ezpatterns: '<b>ez</b>Patterns', filter: 'filterLab', materia: 'Materia<sup>PBR</sup>' };
    // cada herramienta usa su logo (wordmark); el color de cada una se usa al pasar el mouse
    const MARK = { ezpatterns: '<img class="ezsp-mark" src="/lib/logos/ezpatterns-dark.svg" alt="" width="178" height="24">', filter: '<img class="ezsp-mark" src="/lib/logos/filterlab-dark.svg" alt="" width="180" height="31">', materia: '<img class="ezsp-mark ezsp-mark-m" src="/lib/logos/materia.svg" alt="" width="180" height="20">' };
    const apps = [
      ['ezpatterns', 'ezPatterns', en ? 'Procedural patterns and textures' : 'Patrones y texturas procedurales', en ? '/en/' : '/'],
      ['filter', 'filterLab', en ? 'Effects and styles with nodes' : 'Efectos y estilos con nodos', PAGES.filter],
      ['materia', 'Materia', en ? 'PBR materials' : 'Materiales PBR', PAGES.materia]
    ];
    const el = document.createElement('div'); el.className = 'ezsplash'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', 'ezpatterns.app');
    const box = document.createElement('div'); box.className = 'ezsp-box';
    box.innerHTML = '<button type="button" class="ezsp-x" aria-label="' + (en ? 'Close' : 'Cerrar') + '"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>'
      + '<p class="ezsp-sub">' + (en ? 'Create patterns, style them and turn them into 3D materials' : 'Creá patrones, estilizalos y convertilos en materiales 3D') + '</p><div class="ezsp-apps"></div>';
    const grid = box.querySelector('.ezsp-apps');
    const close = () => { el.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = e => { if (e.key === 'Escape') close(); };
    for (const [id, name, desc, href] of apps) {
      const a = document.createElement('a'); a.className = 'ezsp-app'; a.href = href; a.dataset.app = id;
      a.innerHTML = '<span class="ezsp-lock">' + (MARK[id] || '<span class="ezsp-ic">' + LOGOS[id] + '</span><span class="ezsp-name">' + WORD[id] + '</span>') + '</span><span class="ezsp-desc"></span>';
      a.setAttribute('aria-label', name); a.querySelector('.ezsp-desc').textContent = desc;
      if (id === o.current) a.onclick = e => { e.preventDefault(); close(); };
      grid.appendChild(a);
    }
    box.querySelector('.ezsp-x').onclick = close;
    if (window.EzCloud && EzCloud.splashButton) EzCloud.splashButton(box); // usuario arriba a la derecha (lib/ezcloud.js)
    el.addEventListener('pointerdown', e => { if (e.target === el) close(); });
    document.addEventListener('keydown', onKey);
    el.appendChild(box); document.body.appendChild(el);
    const first = grid.querySelector('.ezsp-app'); first && first.focus({ preventScroll: true });
    return { el, close };
  }

  // Imagen (canvas o Blob) → File, para las herramientas que cargan archivos.
  function toFile(x, name) {
    if (x instanceof Blob) return Promise.resolve(new File([x], name, { type: x.type || 'image/png' }));
    return new Promise((res, rej) => x.toBlob(b => b ? res(new File([b], name, { type: 'image/png' })) : rej(new Error('no se pudo codificar la imagen')), 'image/png'));
  }

  window.EzLab = { FORMAT, VERSION, PAGES, TAB, isRecipe, recipe, extend, ezBlock, send, receive, reply, onReturn, ezpatterns, filterlab, toFile, sendMenu, sendButtons, splash, register, findApp, focusApp };
})();
