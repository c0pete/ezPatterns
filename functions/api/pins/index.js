import { json, check, listAll } from '../../_lib.js';
// GET  /api/pins                 → lista de pins guardados (con sus datos para el CSV)
// POST /api/pins?set=rosa[&min=3] → sube un JPG; el servidor le da el número: rosa-pt-0001.jpg
export async function onRequestGet({ request, env }) {
  const bad = check(request, env); if (bad) return bad;
  const keys = await listAll(env.PINS, 'meta:');
  const rows = (await Promise.all(keys.map(k => env.PINS.get(k.name, 'json')))).filter(Boolean);
  rows.sort((a, b) => String(a.uploaded).localeCompare(String(b.uploaded)));
  return json({ rows });
}
export async function onRequestPost({ request, env }) {
  const bad = check(request, env); if (bad) return bad;
  const url = new URL(request.url);
  const set = (url.searchParams.get('set') || '').toLowerCase();
  if (!/^[a-z0-9-]{1,40}$/.test(set)) return json({ error: 'Nombre de set inválido.' }, 400);
  if (!/^image\/jpeg/.test(request.headers.get('content-type') || '')) return json({ error: 'Se espera un JPG.' }, 400);
  const body = await request.arrayBuffer();
  if (!body.byteLength || body.byteLength > 20e6) return json({ error: 'Imagen vacía o demasiado grande.' }, 400);
  let meta = {};
  try { meta = JSON.parse(decodeURIComponent(request.headers.get('x-pin-meta') || '%7B%7D')); } catch (e) {}
  const row = {};
  for (const [k, max] of [['title', 100], ['description', 500], ['board', 80], ['keywords', 400], ['alt', 300], ['link', 200]]) if (meta[k]) row[k] = String(meta[k]).slice(0, max);
  // Siguiente número: el mayor entre el contador, los archivos que ya hay y el que manda el navegador.
  let n = Math.max(0, +(await env.PINS.get('n:' + set)) || 0, +url.searchParams.get('min') || 0);
  for (const k of await listAll(env.PINS, `img:${set}-pt-`)) { const m = k.name.match(/-pt-(\d+)\.jpg$/); if (m) n = Math.max(n, +m[1]); }
  let file;
  do { file = `${set}-pt-${String(++n).padStart(4, '0')}.jpg`; } while (await env.PINS.get('img:' + file, 'stream').then(v => { if (v) v.cancel(); return !!v; }));
  const now = new Date().toISOString();
  Object.assign(row, { file, set, date: now.slice(0, 10), uploaded: now });
  await env.PINS.put('img:' + file, body);
  await env.PINS.put('meta:' + file, JSON.stringify(row));
  await env.PINS.put('n:' + set, String(n));
  return json({ file, n, url: `${url.origin}/pins/${file}` });
}
