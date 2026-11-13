// Ayudas comunes para las funciones de Pins (Cloudflare Pages Functions + Workers KV).
// Configuración en Cloudflare Pages › Settings:
//   - Bindings › KV namespace: nombre de variable PINS → namespace "ezpatterns-pins" (plan gratis, sin tarjeta)
//   - Variables and Secrets › Secret: PIN_KEY = la clave que se pide en /p/
export const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
export function check(request, env) {
  if (!env.PINS) return json({ error: 'Falta conectar el KV (variable PINS).' }, 500);
  if (!env.PIN_KEY) return json({ error: 'Falta cargar la clave PIN_KEY.' }, 500);
  const k = request.headers.get('x-pin-key') || '';
  const a = new TextEncoder().encode(k), b = new TextEncoder().encode(env.PIN_KEY);
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a[i] || 0) ^ (b[i] || 0);
  if (diff) return json({ error: 'Clave incorrecta.' }, 401);
  return null;
}
export const FILE_RE = /^[a-z0-9-]{1,40}-pt-\d{4,}\.jpg$/;
// Claves en KV: img:<archivo> = el JPG, meta:<archivo> = datos para el CSV, n:<set> = último número usado.
export async function listAll(kv, prefix) {
  const keys = []; let cursor;
  do { const r = await kv.list({ prefix, cursor }); keys.push(...r.keys); cursor = r.list_complete ? null : r.cursor; } while (cursor);
  return keys;
}
// Nombre de tablero prolijo: espacios simples y cada palabra con mayúscula inicial ("pink  patterns" → "Pink Patterns").
export const boardName = b => String(b || '').trim().replace(/\s+/g, ' ').toLowerCase().replace(/(^|[\s\-\/(])(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
// Campos de cada pin que se pueden guardar o editar, con su largo máximo (límites de Pinterest).
export const META_FIELDS = [['title', 100], ['description', 500], ['board', 80], ['keywords', 400], ['alt', 300], ['link', 200], ['code', 3000]];
