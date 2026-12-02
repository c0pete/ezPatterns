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
      Con opts.reply la herramienta de destino puede devolver el resultado a esta misma pestaña (EzLab.reply), por
      ejemplo: Materia manda un mapa a filterLab y filterLab lo devuelve editado al mismo mapa.

   3) Motor de ezPatterns: EzLab.ezpatterns() carga ezPatterns en un iframe oculto (/?engine) y usa su propio
      renderTo. No hay copia del motor: lo que cambie en ezPatterns lo ven las otras herramientas sin tocar nada.
      EzLab.filterlab() hace lo mismo con filterLab (/filter/?engine) para volver a correr un grafo sobre una imagen.

   4) Barra superior común: EzLab.bar({current, actions}) con las tres herramientas y los pases a la vista. */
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
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
    await idb('readwrite', s => {
      // Limpieza: pases de más de un día que nadie abrió.
      const old = Date.now() - 864e5;
      s.openCursor().onsuccess = e => { const c = e.target.result; if (!c) return; if ((c.value && c.value.t || 0) < old) c.delete(); c.continue(); };
      return s.put({ t: Date.now(), recipe: recipe(r), image: opts.image || null, from: opts.from || '', reply: opts.reply ? Object.assign({ tab: TAB }, opts.reply) : null }, id);
    });
    const url = page + '#ezlab=' + id;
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
      return { recipe: v.recipe, image: v.image || null, from: v.from || '', reply: v.reply || null };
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
  };
  // Manda payload ({image, recipe, ...}) a la pestaña de reply.tab. Devuelve true si esa pestaña lo recibió.
  function reply(r, payload) {
    if (!bc || !r || !r.tab) return Promise.resolve(false);
    const id = Math.random().toString(36).slice(2);
    return new Promise(res => {
      const t = setTimeout(() => { bc.removeEventListener('message', on); res(false); }, 1500);
      function on(e) { const m = e.data || {}; if (m.type === 'ack' && m.to === TAB && m.id === id) { clearTimeout(t); bc.removeEventListener('message', on); res(true); } }
      bc.addEventListener('message', on);
      bc.postMessage({ type: 'return', to: r.tab, from: TAB, id, reply: r, payload });
    });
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


  /* ---------- Barra superior común ----------
     EzLab.bar({ current: 'ezpatterns'|'filter'|'materia', lang, actions:[{id,label,title,primary,hidden,onClick}] })
     Pone una barra fija arriba con las tres herramientas (la actual resaltada) y las acciones de pase a la derecha.
     Corre el contenido de la página sumando su alto al padding-top del body. Devuelve {set(id, cambios), el}. */
  const BAR_H = 40;
  const TOOLS = [['ezpatterns', 'ezPatterns'], ['filter', 'filterLab'], ['materia', 'Materia']];
  function bar(o = {}) {
    if (/[?&]engine\b/.test(location.search) || window.top !== window) return null;
    if (!document.getElementById('ezbar-css')) {
      const st = document.createElement('style'); st.id = 'ezbar-css';
      st.textContent = `
.ezbar{position:fixed;top:0;left:0;right:0;height:${BAR_H}px;z-index:9000;display:flex;align-items:center;gap:6px;padding:0 max(14px,env(safe-area-inset-right,0px)) 0 max(14px,env(safe-area-inset-left,0px));
  background:#0d0e0f;border-bottom:1px solid #26292c;color:#c9cdd1;font:500 13px/1 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;box-sizing:border-box}
.ezbar *{box-sizing:border-box}
.ezbar .ezb-tools{display:flex;align-items:center;gap:2px;min-width:0}
.ezbar .ezb-tools a{color:#8d949a;text-decoration:none;padding:7px 11px;border-radius:7px;white-space:nowrap}
.ezbar .ezb-tools a:hover{color:#e8eaec;background:#1b1e21}
.ezbar .ezb-tools a[aria-current]{color:#f4f5f6;background:#22262a;box-shadow:inset 0 -2px 0 #f2cf3a}
.ezbar .ezb-sp{flex:1}
.ezbar .ezb-act{display:flex;align-items:center;gap:6px}
.ezbar .ezb-act button{display:inline-flex;align-items:center;gap:6px;height:28px;padding:0 12px;border-radius:7px;border:1px solid #33383c;background:#17191b;color:#dfe2e4;font:inherit;cursor:pointer;white-space:nowrap}
.ezbar .ezb-act button:hover{border-color:#50575c;background:#1f2225}
.ezbar .ezb-act button.primary{background:#f2cf3a;border-color:#f2cf3a;color:#141414;font-weight:600}
.ezbar .ezb-act button.primary:hover{filter:brightness(1.07)}
.ezbar .ezb-act button[hidden]{display:none}
.ezbar .ezb-act .ezb-ar{opacity:.75}
@media (max-width:560px){.ezbar .ezb-tools a{padding:7px 7px}.ezbar .ezb-act .ezb-tx{display:none}}
@media print{.ezbar{display:none}}`;
      document.head.appendChild(st);
    }
    const el = document.createElement('nav'); el.className = 'ezbar'; el.setAttribute('aria-label', o.lang === 'en' ? 'ezpatterns.app tools' : 'Herramientas de ezpatterns.app');
    const tools = document.createElement('div'); tools.className = 'ezb-tools';
    for (const [k, name] of TOOLS) {
      const a = document.createElement('a'); a.textContent = name;
      a.href = k === 'ezpatterns' && o.lang === 'en' ? '/en/' : PAGES[k];
      if (k === o.current) a.setAttribute('aria-current', 'page');
      tools.appendChild(a);
    }
    const sp = document.createElement('div'); sp.className = 'ezb-sp';
    const act = document.createElement('div'); act.className = 'ezb-act';
    const btns = {};
    const paint = (b, a) => {
      b.className = a.primary ? 'primary' : ''; b.hidden = !!a.hidden; b.title = a.title || '';
      b.innerHTML = ''; const ar = document.createElement('span'); ar.className = 'ezb-ar'; ar.textContent = a.arrow || '→';
      const tx = document.createElement('span'); tx.className = 'ezb-tx'; tx.textContent = a.label;
      b.append(ar, tx); b.setAttribute('aria-label', a.label);
    };
    for (const a of o.actions || []) {
      const b = document.createElement('button'); b.type = 'button'; b.dataset.id = a.id; paint(b, a);
      b.onclick = e => a.onClick && a.onClick(e); btns[a.id] = { b, a }; act.appendChild(b);
    }
    el.append(tools, sp, act);
    document.body.prepend(el);
    // Corre la página: el body suma el alto de la barra a su padding de arriba (las páginas usan height:100% con border-box).
    const pt = parseFloat(getComputedStyle(document.body).paddingTop) || 0;
    document.body.style.boxSizing = 'border-box';
    document.body.style.paddingTop = (pt + BAR_H) + 'px';
    document.documentElement.style.setProperty('--ezbar-h', BAR_H + 'px');
    return {
      el,
      set(id, ch) { const x = btns[id]; if (!x) return; Object.assign(x.a, ch); paint(x.b, x.a); }
    };
  }

  // Imagen (canvas o Blob) → File, para las herramientas que cargan archivos.
  function toFile(x, name) {
    if (x instanceof Blob) return Promise.resolve(new File([x], name, { type: x.type || 'image/png' }));
    return new Promise((res, rej) => x.toBlob(b => b ? res(new File([b], name, { type: 'image/png' })) : rej(new Error('no se pudo codificar la imagen')), 'image/png'));
  }

  window.EzLab = { FORMAT, VERSION, PAGES, TAB, isRecipe, recipe, extend, ezBlock, send, receive, reply, onReturn, ezpatterns, filterlab, toFile, bar };
})();
