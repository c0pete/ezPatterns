import { json } from '../_lib.js';
// POST /api/share  (cuerpo: JPG 1200x630, cabecera x-share-code: ezp1~…, x-share-lang: es|en)
// Público: guarda la imagen de vista previa de un diseño compartido y devuelve un link corto /s/<id>.
// El id sale del código, así el mismo diseño reutiliza la misma imagen (no gasta escrituras).
// Claves en KV: s:<id> = { code, lang, t } · si:<id> = el JPG.
const MAX_IMG = 400 * 1024;
export async function onRequestPost({ request, env }) {
  if (!env.PINS) return json({ error: 'Sin KV.' }, 500);
  const code = (request.headers.get('x-share-code') || '').trim();
  const lang = request.headers.get('x-share-lang') === 'en' ? 'en' : 'es';
  if (!/^ezp1~[A-Za-z0-9_~.%@=\-]{0,2995}$/.test(code)) return json({ error: 'Código inválido.' }, 400);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(lang + '|' + code)));
  const id = [...hash.slice(0, 6)].map(b => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
  if (await env.PINS.get('s:' + id)) return json({ id });
  const img = new Uint8Array(await request.arrayBuffer());
  if (img.length < 100 || img.length > MAX_IMG || img[0] !== 0xFF || img[1] !== 0xD8) return json({ error: 'Imagen inválida.' }, 400);
  try {
    await env.PINS.put('si:' + id, img);
    await env.PINS.put('s:' + id, JSON.stringify({ code, lang, t: Date.now() }));
  } catch (e) { return json({ error: 'No se pudo guardar (límite diario).' }, 503); }
  return json({ id });
}
