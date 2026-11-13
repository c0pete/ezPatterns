import { json, check, FILE_RE } from '../../_lib.js';
// DELETE /api/pins/rosa-pt-0001.jpg → borra la imagen de la nube (la numeración del set sigue)
export async function onRequestDelete({ request, env, params }) {
  const bad = check(request, env); if (bad) return bad;
  if (!FILE_RE.test(params.file)) return json({ error: 'Nombre inválido.' }, 400);
  await env.PINS.delete('img:' + params.file);
  await env.PINS.delete('meta:' + params.file);
  return json({ ok: true });
}
