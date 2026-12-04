/* ezcolor.js: selector de color propio de la suite, en lugar del nativo del sistema.
   Se engancha solo a todos los <input type="color"> de la página (también a los que se crean después):
   al hacer clic (o .click() / .showPicker()) abre un panel con cuadro de saturación/brillo, tono,
   hex, RGB, cuentagotas (donde el navegador lo permita) y colores recientes. Al cambiar el color escribe
   input.value y dispara 'input'; al cerrar dispara 'change', igual que el nativo.
   El color de acento sale de la variable CSS --accent de la página. */
(function () {
  'use strict';
  if (window.EzColor) return;
  const RECENT_KEY = 'ezcolor.recent';
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const hex2rgb = h => { h = String(h || '').replace('#', '').trim(); if (h.length === 3) h = h.replace(/./g, c => c + c); if (!/^[0-9a-f]{6}$/i.test(h)) return null; const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
  const rgb2hex = (r, g, b) => '#' + [r, g, b].map(v => clamp(Math.round(v), 0, 255).toString(16).padStart(2, '0')).join('');
  function rgb2hsv(r, g, b) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = 0; if (d) { if (mx === r) h = ((g - b) / d) % 6; else if (mx === g) h = (b - r) / d + 2; else h = (r - g) / d + 4; h *= 60; if (h < 0) h += 360; } return [h, mx ? d / mx : 0, mx]; }
  function hsv2rgb(h, s, v) { const c = v * s, x = c * (1 - Math.abs((h / 60) % 2 - 1)), m = v - c; let r, g, b; if (h < 60) [r, g, b] = [c, x, 0]; else if (h < 120) [r, g, b] = [x, c, 0]; else if (h < 180) [r, g, b] = [0, c, x]; else if (h < 240) [r, g, b] = [0, x, c]; else if (h < 300) [r, g, b] = [x, 0, c]; else [r, g, b] = [c, 0, x]; return [(r + m) * 255, (g + m) * 255, (b + m) * 255]; }
  const recent = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch (e) { return []; } };
  const pushRecent = hx => { try { const r = [hx, ...recent().filter(x => x !== hx)].slice(0, 10); localStorage.setItem(RECENT_KEY, JSON.stringify(r)); } catch (e) {} };

  function css() {
    if (document.getElementById('ezcolor-css')) return;
    const st = document.createElement('style'); st.id = 'ezcolor-css';
    st.textContent = `
.ezcp{position:fixed;z-index:10060;width:244px;padding:12px;border-radius:14px;background:#1c1f23;color:#eceef0;border:1px solid rgba(255,255,255,.1);box-shadow:0 18px 50px rgba(0,0,0,.5);font:12px/1.2 "IBM Plex Sans",system-ui,-apple-system,"Segoe UI",sans-serif;user-select:none;--ac:var(--accent,#e0991c)}
.ezcp *{box-sizing:border-box}
.ezcp-sv{position:relative;height:150px;border-radius:9px;cursor:crosshair;touch-action:none;background-image:linear-gradient(to top,#000,transparent),linear-gradient(to right,#fff,transparent)}
.ezcp-hue{position:relative;height:12px;margin-top:12px;border-radius:6px;cursor:pointer;touch-action:none;background:linear-gradient(to right,#f00,#ff0,#0f0,#0ff,#00f,#f0f,#f00)}
.ezcp-k{position:absolute;width:16px;height:16px;margin:-8px 0 0 -8px;border-radius:50%;border:2px solid #fff;box-shadow:0 0 0 1px rgba(0,0,0,.4),0 2px 6px rgba(0,0,0,.4);pointer-events:none}
.ezcp-hue .ezcp-k{top:50%}
.ezcp-row{display:flex;align-items:center;gap:8px;margin-top:12px}
.ezcp-sw{width:30px;height:30px;flex:none;border-radius:8px;border:1px solid rgba(255,255,255,.15)}
.ezcp-in{display:flex;flex-direction:column;gap:3px;min-width:0}.ezcp-in span{color:#8d959d;font-size:10px;text-transform:uppercase;letter-spacing:.06em;text-align:center}
.ezcp input{width:100%;height:28px;border:1px solid rgba(255,255,255,.12);border-radius:7px;background:#14171a;color:inherit;font:12px "IBM Plex Mono",ui-monospace,monospace;text-align:center;padding:0 4px;outline:none}
.ezcp input:focus{border-color:var(--ac)}
.ezcp-hex{flex:1.6}.ezcp-c{flex:1}
.ezcp-ib{width:30px;height:30px;flex:none;display:grid;place-items:center;border-radius:8px;border:1px solid rgba(255,255,255,.12);background:transparent;color:#c3c9ce;cursor:pointer;padding:0}
.ezcp-ib:hover{border-color:var(--ac);color:#fff}
.ezcp-rec{display:grid;grid-template-columns:repeat(10,1fr);gap:4px;margin-top:12px}
.ezcp-rec button{aspect-ratio:1;border-radius:5px;border:1px solid rgba(255,255,255,.12);cursor:pointer;padding:0}
.ezcp-rec button:hover{transform:scale(1.15)}
.ezcp-rec:empty{display:none}`;
    document.head.appendChild(st);
  }

  let cur = null; // { input, el, h, s, v, start }
  function open(input) {
    if (cur && cur.input === input) return close();
    close(); css();
    const rgb = hex2rgb(input.value) || [0, 0, 0];
    const [h, s, v] = rgb2hsv(...rgb);
    const el = document.createElement('div'); el.className = 'ezcp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Color');
    const eye = 'EyeDropper' in window ? '<button type="button" class="ezcp-ib" data-a="eye" title="Cuentagotas: tomar un color de la pantalla" aria-label="Cuentagotas"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="m12.5 4.5 3 3M14.2 2.8a2 2 0 0 1 2.9 2.9l-2.1 2.1-2.9-2.9z"/><path d="M12.1 4.9 4.6 12.4 4 16l3.6-.6 7.5-7.5"/></svg></button>' : '';
    el.innerHTML = '<div class="ezcp-sv"><span class="ezcp-k"></span></div><div class="ezcp-hue"><span class="ezcp-k"></span></div>'
      + '<div class="ezcp-row"><span class="ezcp-sw"></span><label class="ezcp-in ezcp-hex"><input data-f="hex" maxlength="7" spellcheck="false"><span>Hex</span></label>' + eye + '</div>'
      + '<div class="ezcp-row"><label class="ezcp-in ezcp-c"><input data-f="r" inputmode="numeric"><span>R</span></label><label class="ezcp-in ezcp-c"><input data-f="g" inputmode="numeric"><span>G</span></label><label class="ezcp-in ezcp-c"><input data-f="b" inputmode="numeric"><span>B</span></label></div>'
      + '<div class="ezcp-rec"></div>';
    document.body.appendChild(el);
    cur = { input, el, h, s, v, start: input.value };
    const rec = el.querySelector('.ezcp-rec');
    for (const c of recent()) { const b = document.createElement('button'); b.type = 'button'; b.style.background = c; b.title = c; b.onclick = () => setRGB(hex2rgb(c)); rec.appendChild(b); }
    // posición: debajo del input, o arriba si no entra
    let r = input.getBoundingClientRect(); const W = 244, H = el.offsetHeight;
    if (!r.width && !r.height) r = { left: lastPt[0], right: lastPt[0], top: lastPt[1], bottom: lastPt[1] }; // input oculto: junto al puntero
    let x = clamp(r.left, 8, innerWidth - W - 8), y = r.bottom + 6;
    if (y + H > innerHeight - 8) y = Math.max(8, r.top - H - 6);
    el.style.left = x + 'px'; el.style.top = y + 'px';
    const sv = el.querySelector('.ezcp-sv'), hue = el.querySelector('.ezcp-hue');
    drag(sv, (px, py) => { cur.s = px; cur.v = 1 - py; apply(); });
    drag(hue, px => { cur.h = px * 359.9; apply(); });
    el.querySelector('[data-f=hex]').addEventListener('change', e => { const c = hex2rgb(e.target.value); c ? setRGB(c) : paint(); });
    for (const f of ['r', 'g', 'b']) el.querySelector('[data-f=' + f + ']').addEventListener('change', () => {
      const v = ['r', 'g', 'b'].map(k => clamp(parseInt(el.querySelector('[data-f=' + k + ']').value, 10) || 0, 0, 255)); setRGB(v);
    });
    el.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') e.target.dispatchEvent(new Event('change')); });
    const eb = el.querySelector('[data-a=eye]');
    if (eb) eb.onclick = async () => { try { const res = await new window.EyeDropper().open(); const c = hex2rgb(res.sRGBHex); if (c) setRGB(c); } catch (e) {} };
    paint();
    setTimeout(() => { document.addEventListener('pointerdown', outside, true); document.addEventListener('keydown', esc, true); });
  }
  function setRGB(c) { [cur.h, cur.s, cur.v] = rgb2hsv(...c); if (!cur.s) cur.h = cur.h || 0; apply(); }
  function apply() {
    const hx = rgb2hex(...hsv2rgb(cur.h, cur.s, cur.v));
    if (cur.input.value !== hx) { cur.input.value = hx; cur.input.dispatchEvent(new Event('input', { bubbles: true })); }
    paint();
  }
  function paint() {
    const { el, h, s, v } = cur, rgb = hsv2rgb(h, s, v), hx = rgb2hex(...rgb);
    el.querySelector('.ezcp-sv').style.backgroundColor = rgb2hex(...hsv2rgb(h, 1, 1));
    const k = el.querySelector('.ezcp-sv .ezcp-k'); k.style.left = s * 100 + '%'; k.style.top = (1 - v) * 100 + '%'; k.style.background = hx;
    const hk = el.querySelector('.ezcp-hue .ezcp-k'); hk.style.left = h / 360 * 100 + '%'; hk.style.background = rgb2hex(...hsv2rgb(h, 1, 1));
    el.querySelector('.ezcp-sw').style.background = hx;
    const set = (f, val) => { const i = el.querySelector('[data-f=' + f + ']'); if (document.activeElement !== i) i.value = val; };
    set('hex', hx); set('r', Math.round(rgb[0])); set('g', Math.round(rgb[1])); set('b', Math.round(rgb[2]));
  }
  function drag(area, fn) {
    const go = e => { const r = area.getBoundingClientRect(); fn(clamp((e.clientX - r.left) / r.width, 0, 1), clamp((e.clientY - r.top) / r.height, 0, 1)); };
    area.addEventListener('pointerdown', e => { e.preventDefault(); area.setPointerCapture(e.pointerId); go(e); const mv = ev => go(ev); const up = () => { area.removeEventListener('pointermove', mv); area.removeEventListener('pointerup', up); }; area.addEventListener('pointermove', mv); area.addEventListener('pointerup', up); });
  }
  const outside = e => { if (cur && !cur.el.contains(e.target) && e.target !== cur.input) close(); };
  const esc = e => { if (e.key === 'Escape' && cur) { e.stopPropagation(); close(); } };
  function close() {
    if (!cur) return;
    const { input, el, start } = cur; cur = null; el.remove();
    document.removeEventListener('pointerdown', outside, true); document.removeEventListener('keydown', esc, true);
    if (input.value !== start) { pushRecent(input.value); input.dispatchEvent(new Event('change', { bubbles: true })); }
  }

  let lastPt = [innerWidth / 2, innerHeight / 3];
  document.addEventListener('pointerdown', e => { lastPt = [e.clientX, e.clientY]; }, true);
  const isColor = t => t instanceof HTMLInputElement && t.type === 'color' && !t.disabled;
  // Clic (también .click() desde código) y teclado: abrir el propio en vez del nativo
  document.addEventListener('click', e => { if (isColor(e.target)) { e.preventDefault(); open(e.target); } }, true);
  document.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && isColor(e.target)) { e.preventDefault(); open(e.target); } }, true);
  const sp = HTMLInputElement.prototype.showPicker;
  if (sp) HTMLInputElement.prototype.showPicker = function () { if (this.type === 'color') return open(this); return sp.apply(this, arguments); };

  window.EzColor = { open, close };
})();
