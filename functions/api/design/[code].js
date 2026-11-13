import { json, FILE_RE } from '../../_lib.js';
// GET /api/design/yellow-pt-0001 → los ajustes con los que se hizo ese pin (público: el link del pin abre el mismo diseño).
export async function onRequestGet({ env, params }) {
  const code = String(params.code || '').toLowerCase();
  if (!env.PINS || !FILE_RE.test(code + '.jpg')) return json({ error: 'Código inválido.' }, 404);
  const state = await env.PINS.get('d:' + code, 'json');
  if (!state) return json({ error: 'No existe ese código.' }, 404);
  return new Response(JSON.stringify({ code, state }), { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
