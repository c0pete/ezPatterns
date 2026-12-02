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

   3) Motor de ezPatterns: EzLab.ezpatterns() carga ezPatterns en un iframe oculto (/?engine) y usa su propio
      renderTo. No hay copia del motor: lo que cambie en ezPatterns lo ven las otras herramientas sin tocar nada. */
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
      const m = CODE_RE.exec(x); if (m) return { code: decodeURIComponent(m[0]).replace(/[\s]+$/, '') };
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
      return s.put({ t: Date.now(), recipe: recipe(r), image: opts.image || null, from: opts.from || '' }, id);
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
      return { recipe: v.recipe, image: v.image || null, from: v.from || '' };
    } catch (e) { return null; }
  }

  /* ---------- Motor de ezPatterns (iframe oculto) ---------- */
  let ezP = null;
  function ezpatterns() {
    if (ezP) return ezP;
    ezP = new Promise((res, rej) => {
      const f = document.createElement('iframe');
      f.src = PAGES.ezpatterns + '?engine';
      f.title = 'motor de ezPatterns'; f.setAttribute('aria-hidden', 'true'); f.tabIndex = -1;
      f.style.cssText = 'position:fixed;left:-10000px;top:0;width:800px;height:600px;border:0;visibility:hidden;pointer-events:none';
      let tries = 0;
      const poll = () => {
        let E = null; try { E = f.contentWindow && f.contentWindow.ezEngine; } catch (e) {}
        if (E) return res(wrap(E, f));
        if (++tries > 300) { ezP = null; f.remove(); return rej(new Error('no se pudo cargar el motor de ezPatterns')); }
        setTimeout(poll, 100);
      };
      f.onload = poll;
      document.body.appendChild(f);
    });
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

  // Imagen (canvas o Blob) → File, para las herramientas que cargan archivos.
  function toFile(x, name) {
    if (x instanceof Blob) return Promise.resolve(new File([x], name, { type: x.type || 'image/png' }));
    return new Promise((res, rej) => x.toBlob(b => b ? res(new File([b], name, { type: 'image/png' })) : rej(new Error('no se pudo codificar la imagen')), 'image/png'));
  }

  window.EzLab = { FORMAT, VERSION, PAGES, isRecipe, recipe, extend, ezBlock, send, receive, ezpatterns, toFile };
})();
