// GET /s/<id>      → página mínima con la vista previa del diseño (X, Facebook, WhatsApp…) que redirige al diseño
// GET /s/<id>.jpg  → la imagen de esa vista previa
const ID_RE = /^[a-z0-9]{6,12}$/;
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export async function onRequestGet({ env, params, request }) {
  const raw = String(params.id || ''), isImg = raw.endsWith('.jpg'), id = raw.replace(/\.jpg$/, '');
  if (!env.PINS || !ID_RE.test(id)) return Response.redirect(new URL('/', request.url), 302);
  if (isImg) {
    const img = await env.PINS.get('si:' + id, 'stream');
    if (!img) return new Response('Not found', { status: 404 });
    return new Response(img, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=31536000, immutable' } });
  }
  const d = await env.PINS.get('s:' + id, 'json');
  if (!d) return Response.redirect(new URL('/', request.url), 302);
  const origin = new URL(request.url).origin, en = d.lang === 'en';
  const target = (en ? '/en/' : '/') + '?c=' + d.code, img = origin + '/s/' + id + '.jpg';
  const title = en ? 'ezPatterns — Create your own patterns!' : 'ezPatterns — ¡Crea tus propios patrones!';
  const desc = en ? 'Open this seamless pattern in ezPatterns and make it yours. Free, in the browser.' : 'Abre este patrón seamless en ezPatterns y hazlo tuyo. Gratis, en el navegador.';
  const html = `<!doctype html><html lang="${en ? 'en' : 'es'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(desc)}">
<meta property="og:type" content="website"><meta property="og:site_name" content="ezPatterns"><meta property="og:url" content="${esc(origin + '/s/' + id)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(desc)}"><meta name="twitter:image" content="${esc(img)}">
<meta http-equiv="refresh" content="0;url=${esc(target)}"><link rel="canonical" href="${esc(origin + target)}">
</head><body><script>location.replace(${JSON.stringify(target)})</script><p><a href="${esc(target)}">ezPatterns</a></p></body></html>`;
  return new Response(html, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=3600' } });
}
