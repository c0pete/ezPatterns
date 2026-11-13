import { FILE_RE } from '../_lib.js';
// GET /pins/rosa-pt-0001.jpg → la imagen pública (Pinterest la toma de acá con el CSV)
export async function onRequestGet({ env, params }) {
  if (!env.PINS || !FILE_RE.test(params.file)) return new Response('Not found', { status: 404 });
  const img = await env.PINS.get('img:' + params.file, 'stream');
  if (!img) return new Response('Not found', { status: 404 });
  return new Response(img, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
}
