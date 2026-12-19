// Pruebas de regresión: historial de deshacer y guardado automático por proyecto (PR 98 + G05 de la auditoría).
// Uso:  node tests/proyectos-guardado.test.mjs     (necesita Playwright con Chromium: npm i -D playwright && npx playwright install chromium)
// Sirve netlify/ en un puerto local y usa tests/ezcloud-harness.html, una app de mentira con lib/ezcloud.js de verdad.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.woff2': 'font/woff2' };
const server = http.createServer((q, s) => {
  let u = decodeURIComponent(q.url.split('?')[0]);
  let f = u.startsWith('/__tests/') ? path.join(ROOT, 'tests', u.slice(9)) : path.join(ROOT, 'netlify', u);
  if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
  if (!f.startsWith(ROOT) || !fs.existsSync(f)) { s.writeHead(404); s.end(); return; }
  s.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(s);
});
await new Promise(r => server.listen(0, r));
const BASE = 'http://localhost:' + server.address().port;

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
let fails = 0;
async function test(name, fn) {
  const ctx = await browser.newContext(); const page = await ctx.newPage();
  page.on('pageerror', e => console.log('   (error de la página)', e.message));
  const t0 = Date.now();
  try { await fn(page); console.log('ok   ', name, `(${((Date.now() - t0) / 1000).toFixed(1)} s)`); }
  catch (e) { fails++; console.log('FALLA', name, '\n     ', e.message); }
  await ctx.close();
}
const eq = (a, b, msg) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${msg}: esperaba ${JSON.stringify(b)}, dio ${JSON.stringify(a)}`); };

// Helpers que corren dentro de la página del harness
async function harness(page) {
  await page.goto(BASE + '/__tests/ezcloud-harness.html');
  await page.waitForFunction(() => window.EzCloud && window.T);
  await page.evaluate(() => {
    window.sleep = ms => new Promise(r => setTimeout(r, ms));
    window.text = async id => { const r = await EzCloud.rows(id); return r && r.recipe.filterlab.graph.text; };
    // Crea un proyecto guardado con ese texto y lo deja sin abrir.
    window.mk = async (name, text) => { T.view = { text }; const r = await EzCloud.save({ name, asNew: true }); EzCloud.detach(); return r.id; };
    // Hace fallar las escrituras de recetas en IndexedDB (como una base llena o bloqueada).
    window.breakIDB = on => {
      const P = IDBObjectStore.prototype;
      if (!P.__put) P.__put = P.put;
      P.put = on ? function (...a) { if (this.name === 'rows') throw new DOMException('Prueba: base llena', 'QuotaExceededError'); return P.__put.apply(this, a); } : P.__put;
    };
    // Espera hasta que la condición se cumpla (o se vence el tiempo).
    window.until = async (f, ms = 15000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(200); } return false; };
  });
}
// Abre un proyecto y espera a que el guardado automático quede armado (5 s de gracia + un tic).
const openAndArm = (page, id) => page.evaluate(async id => { await EzCloud.openRow(id); await sleep(8000); }, id);

await test('un fallo de escritura no marca el proyecto como guardado y se reintenta', async page => {
  await harness(page);
  const a = await page.evaluate(() => mk('A', 'a0'));
  await openAndArm(page, a);
  const r = await page.evaluate(async a => {
    breakIDB(true); T.view = { text: 'a1' };
    await sleep(9000);                       // varios tics con la base fallando
    const during = await text(a);
    breakIDB(false);
    const ok = await until(async () => (await text(a)) === 'a1', 70000);
    return { during, ok, after: await text(a) };
  }, a);
  eq(r.during, 'a0', 'mientras falla, la receta guardada sigue siendo la anterior');
  eq(r.ok && r.after, 'a1', 'al volver la base, el cambio pendiente se guarda solo');
});

await test('cambiar de proyecto con un guardado en curso no pisa el otro proyecto', async page => {
  await harness(page);
  const [a, b] = await page.evaluate(async () => [await mk('A', 'a0'), await mk('B', 'b0')]);
  await openAndArm(page, a);
  const r = await page.evaluate(async ([a, b]) => {
    T.inputsDelay = 3000; T.view = { text: 'a1' };
    await until(() => document.querySelector('.ezc-auto[data-st="saving"]'), 10000); // arrancó el guardado de A (lento)
    await EzCloud.openRow(b);                 // se abre B mientras A todavía se guarda
    T.inputsDelay = 0;
    await sleep(8000);
    const mid = { a: await text(a), b: await text(b), view: T.view.text };
    T.view = { text: 'b1' };
    await until(async () => (await text(b)) === 'b1', 15000);
    return { mid, a: await text(a), b: await text(b) };
  }, [a, b]);
  eq(r.mid, { a: 'a1', b: 'b0', view: 'b0' }, 'A guarda lo suyo y B queda intacto');
  eq([r.a, r.b], ['a1', 'b1'], 'después, lo editado en B va solo a B');
});

await test('abrir A y B seguidos (A tarda más) deja abierto B y no guarda A en B', async page => {
  await harness(page);
  const [a, b] = await page.evaluate(async () => [await mk('A', 'a0'), await mk('B', 'b0')]);
  const r = await page.evaluate(async ([a, b]) => {
    T.delays = { A: 2500 };
    const pa = EzCloud.openRow(a), pb = EzCloud.openRow(b); // sin esperar: dos clics rápidos
    await Promise.all([pa, pb]); await sleep(8000);
    const view = T.view.text;
    T.view = { text: 'b1' };
    await until(async () => (await text(b)) === 'b1', 15000);
    return { view, a: await text(a), b: await text(b), cur: (await EzCloud.currentRow() || {}).name };
  }, [a, b]);
  eq(r.view, 'b0', 'en pantalla queda el último que se abrió');
  eq([r.cur, r.a, r.b], ['B', 'a0', 'b1'], 'el cambio va a B y A no se toca');
});

await test('una escritura en curso de un proyecto borrado no lo resucita', async page => {
  await harness(page);
  const a = await page.evaluate(() => mk('A', 'a0'));
  await openAndArm(page, a);
  const r = await page.evaluate(async a => {
    T.inputsDelay = 3000; T.view = { text: 'a1' };
    await until(() => document.querySelector('.ezc-auto[data-st="saving"]'), 10000);
    await EzCloud.remove(a); T.inputsDelay = 0; await sleep(4000);
    return await EzCloud.rows(a);
  }, a);
  eq(r == null || !!r.deleted_at, true, 'el proyecto borrado sigue borrado');
});

await test('un guardado manual que termina después de abrir otro proyecto no cambia el proyecto abierto', async page => {
  await harness(page);
  const [a, b] = await page.evaluate(async () => [await mk('A', 'a0'), await mk('B', 'b0')]);
  await openAndArm(page, a);
  const r = await page.evaluate(async ([a, b]) => {
    T.view = { text: 'a1' }; T.slowNext = [3000];
    const ps = EzCloud.save();                 // Guardar en A (lento)
    await sleep(300); await EzCloud.openRow(b); // mientras tanto se abre B
    await ps; await sleep(8000);
    const mid = { cur: (await EzCloud.currentRow() || {}).name, a: await text(a), b: await text(b) };
    T.view = { text: 'b1' };
    await until(async () => (await text(b)) === 'b1', 15000);
    return { mid, a: await text(a), b: await text(b), cur: (await EzCloud.currentRow() || {}).name };
  }, [a, b]);
  eq(r.mid, { cur: 'B', a: 'a1', b: 'b0' }, 'A guarda lo suyo y B sigue siendo el abierto');
  eq([r.cur, r.a, r.b], ['B', 'a1', 'b1'], 'lo editado después va a B y A no se toca');
});

await test('abrir otro proyecto mientras se arma la miniatura del guardado manual no cambia el proyecto abierto', async page => {
  await harness(page);
  const [a, b] = await page.evaluate(async () => [await mk('A', 'a0'), await mk('B', 'b0')]);
  await openAndArm(page, a);
  const r = await page.evaluate(async ([a, b]) => {
    // La miniatura tarda 3 s: el guardado ya escribió la receta y está esperando la miniatura cuando se abre B.
    const P = HTMLCanvasElement.prototype, orig = P.toBlob; let slow = true;
    P.toBlob = function (cb, ...x) { const d = slow ? 3000 : 0; slow = false; return orig.call(this, bl => setTimeout(() => cb(bl), d), ...x); };
    T.view = { text: 'a1' };
    const ps = EzCloud.save();
    await until(async () => (await text(a)) === 'a1', 2500); // la receta ya está escrita; falta la miniatura
    await EzCloud.openRow(b);
    await ps; await sleep(8000);
    const mid = { cur: (await EzCloud.currentRow() || {}).name, a: await text(a), b: await text(b) };
    T.view = { text: 'b1' };
    await until(async () => (await text(b)) === 'b1', 15000);
    return { mid, a: await text(a), b: await text(b) };
  }, [a, b]);
  eq(r.mid, { cur: 'B', a: 'a1', b: 'b0' }, 'B sigue siendo el abierto y A guardó lo suyo');
  eq([r.a, r.b], ['a1', 'b1'], 'lo editado después va a B');
});

await test('un guardado manual viejo no pisa un guardado automático más nuevo', async page => {
  await harness(page);
  const a = await page.evaluate(() => mk('A', 'a0'));
  await openAndArm(page, a);
  const r = await page.evaluate(async a => {
    T.view = { text: 'm1' }; T.slowNext = [9000];
    const ps = EzCloud.save();                 // Guardar toma "m1" y tarda
    await sleep(200); T.view = { text: 'm2' };  // se sigue editando: el automático guarda "m2"
    const auto = await until(async () => (await text(a)) === 'm2', 8500);
    await ps; await sleep(500);
    return { auto, final: await text(a) };
  }, a);
  eq(r.auto, true, 'el automático guardó la versión nueva mientras el manual tardaba');
  eq(r.final, 'm2', 'el manual (tomado antes) no la pisa');
});

await test('un guardado automático viejo no pisa un guardado manual más nuevo ni un cambio de nombre', async page => {
  await harness(page);
  const a = await page.evaluate(() => mk('A', 'a0'));
  await openAndArm(page, a);
  const r = await page.evaluate(async a => {
    T.slowNext = [5000]; T.view = { text: 'x1' };
    await until(() => document.querySelector('.ezc-auto[data-st="saving"]'), 10000); // el automático tomó "x1" y tarda
    T.view = { text: 'x2' }; await EzCloud.save(); // Guardar con "x2", rápido
    await EzCloud.rename(a, 'A renombrado');
    await sleep(6000);
    const row = await EzCloud.rows(a);
    return { text: row.recipe.filterlab.graph.text, name: row.name };
  }, a);
  eq(r, { text: 'x2', name: 'A renombrado' }, 'queda lo del manual y el nombre nuevo');
});

await test('un proyecto que no se puede abrir deja abierto el anterior y no se guarda nada en él', async page => {
  await harness(page);
  const [a, c] = await page.evaluate(async () => [await mk('A', 'a0'), await mk('C', 'c0')]);
  await openAndArm(page, a);
  const r = await page.evaluate(async ([a, c]) => {
    T.badOpen = ['C'];
    await EzCloud.openRow(c);                 // la app rechaza la receta de C
    const cur = (await EzCloud.currentRow() || {}).id;
    T.view = { text: 'a1' };                  // se sigue editando la mesa (que es la de A)
    const saved = await until(async () => (await text(a)) === 'a1', 20000);
    return { cur, saved, c: await text(c) };
  }, [a, c]);
  eq(r.cur === a, true, 'el proyecto abierto sigue siendo A');
  eq(r.saved, true, 'el guardado automático sigue guardando en A');
  eq(r.c, 'c0', 'C no recibe la mesa de A');
});

await test('filterLab: Ctrl+Z no vuelve al proyecto abierto antes', async page => {
  await page.goto(BASE + '/filter/');
  await page.waitForFunction(() => typeof loadGraph === 'function' && typeof undo === 'function', null, { timeout: 30000 });
  const r = await page.evaluate(() => {
    const A = { nodes: [{ uid: 1, type: 'output', x: 500, y: 0, params: {} }, { uid: 2, type: 'image', x: 0, y: 0, params: {} }], edges: [] };
    const B = { nodes: [{ uid: 1, type: 'output', x: 900, y: 300, params: {} }], edges: [] };
    loadGraph(A); G.nodes[0].x += 10; pushHistory();
    loadGraph(B); G.nodes[0].x += 10; pushHistory(); G.nodes[0].x += 10; pushHistory();
    const seen = []; for (let i = 0; i < 10; i++) { undo(); seen.push(G.nodes.length); }
    const atStart = document.querySelector('#undo').disabled;
    loadGraph(A, { keepHist: true }); undo(); // un grafo de ejemplo dentro del mismo proyecto sí se deshace
    return { seen, atStart, back: G.nodes.length };
  });
  eq(r.seen.every(n => n === 1), true, 'deshacer nunca muestra el grafo de A');
  eq(r.atStart, true, 'Deshacer queda apagado al llegar a como se abrió B');
  eq(r.back, 1, 'keepHist: el reemplazo dentro del mismo proyecto se puede deshacer');
});

await test('ezPatterns: abrir un proyecto deja el historial vacío', async page => {
  await page.goto(BASE + '/');
  await page.waitForFunction(() => window.EzCloud && document.getElementById('btnUndo'));
  const r = await page.evaluate(async () => {
    const sleep = ms => new Promise(r => setTimeout(r, ms));
    const row = await EzCloud.save({ name: 'P', asNew: true }); EzCloud.detach();
    const dice = [...document.querySelectorAll('button')].find(b => /aleatori|random/i.test((b.title || '') + (b.getAttribute('aria-label') || '')));
    for (let i = 0; i < 2; i++) { dice.click(); await sleep(600); }
    const before = document.getElementById('btnUndo').disabled;
    await EzCloud.openRow(row.id); await sleep(800);
    return { before, after: document.getElementById('btnUndo').disabled };
  });
  eq(r, { before: false, after: true }, 'Deshacer se apaga al abrir el proyecto');
});

await browser.close(); server.close();
console.log(fails ? `\n${fails} prueba(s) fallaron` : '\nTodas las pruebas pasaron');
process.exit(fails ? 1 : 0);
