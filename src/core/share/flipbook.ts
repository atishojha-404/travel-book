import type { QrLink } from './spreads'

export interface FlipbookSpread { label: string; jpeg: Uint8Array; single: boolean; links: QrLink[] }

const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// Stacked layout by default (works with no script). With the script, `html.js` shows one spread at a time.
const CSS = `
*{box-sizing:border-box}
body{margin:0;background:#2b2b2b;color:#eee;font:16px/1.4 system-ui,sans-serif}
h1{font-size:1.1rem;font-weight:600;text-align:center;margin:12px 8px}
.spread{position:relative;width:100%;margin:0 auto 12px;background:#fff}
.spread.single{width:50%}
.spread img{display:block;width:100%;height:auto}
.spread a{position:absolute;display:block}
.spread a:focus-visible,.spread a:hover{outline:2px solid #e8a33d}
.bar{display:none}
.js .bar{display:flex;align-items:center;justify-content:center;gap:12px;margin:8px}
.js .bar button{font:inherit;padding:6px 14px;border-radius:6px;border:1px solid #777;background:#444;color:#eee;cursor:pointer}
.js .bar button:disabled{opacity:.4;cursor:default}
.js .spread{display:none;margin-bottom:0;opacity:1}
.js .spread.on{display:block}
.js .spread.fade{opacity:0}
.js .spread{transition:opacity .15s}
.js .spread{width:min(100vw,calc((100vh - 110px) * var(--pr) * 2));width:min(100vw,calc((100dvh - 110px) * var(--pr) * 2))}
.js .spread.single{width:min(100vw,calc((100vh - 110px) * var(--pr)));width:min(100vw,calc((100dvh - 110px) * var(--pr)))}
`

/** The flipbook's only script, written inline exactly as is (its hash in the CSP must match it byte for byte). */
export const FLIPBOOK_SCRIPT = `
(function () {
  var root = document.documentElement;
  var spreads = Array.prototype.slice.call(document.querySelectorAll('.spread'));
  if (!spreads.length) return;
  root.className += ' js';
  var prev = document.getElementById('prev'), next = document.getElementById('next'), counter = document.getElementById('counter');
  var at = 0;
  function show(i, instant) {
    if (i < 0 || i >= spreads.length) return;
    var changed = i !== at;
    at = i;
    spreads.forEach(function (s, k) { s.className = s.className.replace(/ on| fade/g, '') + (k === at ? ' on' : ''); });
    if (!instant && changed) {
      var cur = spreads[at];
      cur.className += ' fade';
      void cur.offsetWidth;
      cur.className = cur.className.replace(' fade', '');
    }
    counter.textContent = spreads[at].getAttribute('data-counter');
    prev.disabled = at === 0;
    next.disabled = at === spreads.length - 1;
  }
  prev.addEventListener('click', function () { show(at - 1); });
  next.addEventListener('click', function () { show(at + 1); });
  document.addEventListener('keydown', function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowLeft') show(at - 1);
    else if (e.key === 'ArrowRight') show(at + 1);
  });
  var x0 = null, multi = false;
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length > 1) multi = true;
    if (e.touches.length === 1) { x0 = e.touches[0].clientX; multi = false; }
  }, { passive: true });
  document.addEventListener('touchend', function (e) {
    if (e.touches.length > 0) return;
    if (x0 === null || multi || !e.changedTouches.length) { x0 = null; return; }
    var dx = e.changedTouches[0].clientX - x0;
    x0 = null;
    if (Math.abs(dx) > 40) show(dx < 0 ? at + 1 : at - 1);
  }, { passive: true });
  show(0, true);
})();
`

/** sha256 of FLIPBOOK_SCRIPT, checked by a test: change the script and this must be recomputed. */
export const FLIPBOOK_SCRIPT_HASH = 'sha256-tMXBVSuU5R9EsfnLSI4WdMbfXntmh8Rb4EgkGJsg9q4='

/** Only the inline script above may run; nothing may be loaded, framed, posted or used as a base URL. */
export const FLIPBOOK_CSP = `default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src '${FLIPBOOK_SCRIPT_HASH}'; base-uri 'none'; form-action 'none'`

function b64(bytes: Uint8Array): string {
  const CHUNK = 0x6000 // multiple of 3, so the pieces join into valid base64
  let out = ''
  for (let i = 0; i < bytes.length; i += CHUNK) out += btoa(String.fromCharCode(...bytes.subarray(i, i + CHUNK)))
  return out
}

const num = (n: number) => String(Math.round(n * 1e4) / 1e4)

/** `pageRatio`: trim width / height of one page. The whole flipbook document as Blob parts (the pictures are written one at a time, never as one giant string). */
export function flipbookParts(title: string, spreads: FlipbookSpread[], pageCount: number, pageRatio: number): BlobPart[] {
  const ratio = Number.isFinite(pageRatio) && pageRatio > 0 ? pageRatio : 0.7
  const parts: BlobPart[] = []
  parts.push(`<!DOCTYPE html>
<html lang="en" style="--pr:${num(ratio)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="${FLIPBOOK_CSP}">
<title>${esc(title)}</title>
<style>${CSS}</style>
</head>
<body>
<h1>${esc(title)}</h1>
<div class="bar"><button id="prev" type="button">Previous</button><span id="counter" aria-live="polite"></span><button id="next" type="button">Next</button></div>
<div class="stage">
`)
  for (const s of spreads) {
    const counter = /^Pages? /.test(s.label) ? `${s.label} of ${pageCount}` : s.label
    parts.push(`<div class="spread${s.single ? ' single' : ''}" data-counter="${esc(counter)}"><img alt="${esc(s.label)}" src="data:image/jpeg;base64,`)
    parts.push(b64(s.jpeg))
    let links = '">'
    for (const l of s.links) {
      links += `<a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`Open link on ${s.label}`)}" style="left:${num(l.left)}%;top:${num(l.top)}%;width:${num(l.width)}%;height:${num(l.height)}%"></a>`
    }
    parts.push(`${links}</div>\n`)
  }
  parts.push(`</div>
<script>${FLIPBOOK_SCRIPT}</script>
</body>
</html>
`)
  return parts
}
