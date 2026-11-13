import { json, check, FILE_RE, boardName, META_FIELDS } from '../../_lib.js';
// DELETE /api/pins/rosa-pt-0001.jpg → borra la imagen de la nube (la numeración del set sigue).
// El diseño (d:<código>) NO se borra: el link del pin en Pinterest tiene que seguir abriendo el mismo patrón.
export async function onRequestDelete({ request, env, params }) {
  const bad = check(request, env); if (bad) return bad;
  if (!FILE_RE.test(params.file)) return json({ error: 'Nombre inválido.' }, 400);
  await env.PINS.delete('img:' + params.file);
  await env.PINS.delete('meta:' + params.file);
  return json({ ok: true });
}
// PATCH /api/pins/rosa-pt-0001.jpg  { title, description, board, keywords, alt, link } → corrige los datos del pin
export async function onRequestPatch({ request, env, params }) {
  const bad = check(request, env); if (bad) return bad;
  if (!FILE_RE.test(params.file)) return json({ error: 'Nombre inválido.' }, 400);
  const row = await env.PINS.get('meta:' + params.file, 'json');
  if (!row) return json({ error: 'No existe ese pin.' }, 404);
  let body = {}; try { body = await request.json(); } catch (e) { return json({ error: 'Datos inválidos.' }, 400); }
  for (const [k, max] of META_FIELDS) if (typeof body[k] === 'string') row[k] = body[k].replace(/[\r\n]+/g, ' ').trim().slice(0, max);
  if (row.board) row.board = boardName(row.board);
  // design: los ajustes del diseño (JSON), para que el código del pin lo vuelva a generar igual.
  if (body.design && typeof body.design === 'object') {
    const d = JSON.stringify(body.design);
    if (d.length > 200000) return json({ error: 'Ajustes demasiado grandes.' }, 413);
    await env.PINS.put('d:' + params.file.replace(/\.jpg$/, ''), d); row.design = true;
  }
  await env.PINS.put('meta:' + params.file, JSON.stringify(row));
  return json({ row });
}
