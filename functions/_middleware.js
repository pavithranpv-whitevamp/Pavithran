// "Under construction" mode. While it is on, visitors see only the construction page.
// Pavithran unlocks the real site on his own browser with the secret: tap the logo on the
// construction page 5 times, then type the admin password. That sets a signed cookie for 30 days.
// Switch it on or off: admin page → Dashboard → Under construction (saved in VAULT as "site:construction").

const DAYS = 30;
const COOKIE = 'pv_preview';
const OPEN = /^\/(?:admin(?:\/|$)|api\/|assets\/|images\/|info-college(?:\/|$)|robots\.txt$|favicon\.ico$)/; // always reachable (info-college is a client preview, open to everyone)
const enc = new TextEncoder();
let memo = { at: 0, v: null };
// stored value: "on", "off", or "off-until:<time>" (open to everyone until then, then back under construction)
const state = (v) => v === 'off' || (/^off-until:\d+$/.test(v || '') && +v.slice(10) > Date.now()) ? false : true;

async function isOn(env) {
  if (!env.VAULT) return false;
  if (Date.now() - memo.at > 20000) {
    try { memo = { at: Date.now(), v: await env.VAULT.get('site:construction') }; } catch { /* keep the last answer */ }
  }
  return state(memo.v);
}

const key = (env) => crypto.subtle.digest('SHA-256', enc.encode(`pv-preview|${env.ADMIN_PASSWORD}`))
  .then((raw) => crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']));
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');

async function pass(env, exp) { return `${exp}.${hex(await crypto.subtle.sign('HMAC', await key(env), enc.encode(String(exp))))}`; }
async function unlocked(env, request) {
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)pv_preview=(\d+)\.([0-9a-f]{64})/);
  if (!m || +m[1] < Date.now()) return false;
  return (await pass(env, m[1])) === `${m[1]}.${m[2]}`;
}

async function same(a, b) { // compare without leaking where they differ
  const k = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, enc.encode(String(a)))) === hex(await crypto.subtle.sign('HMAC', k, enc.encode(String(b))));
}

// 5 wrong tries an hour from one connection, counted in Cloudflare's cache
async function tries(request, origin, add) {
  try {
    const k = new Request(`${origin}/__count/unlock-${request.headers.get('CF-Connecting-IP') || ''}`);
    const hit = await caches.default.match(k);
    const n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
    if (add) await caches.default.put(k, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=3600' } }));
    return n;
  } catch { return 0; }
}

const json = (body, status = 200, extra = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra } });

async function unlock(request, env) {
  const origin = new URL(request.url).origin;
  if (request.method !== 'POST' || request.headers.get('Origin') !== origin) return json({ error: 'No.' }, 403);
  if ((await tries(request, origin)) >= 5) return json({ error: 'Too many tries. Wait an hour.' }, 429);
  const body = await request.json().catch(() => ({}));
  if (!env.ADMIN_PASSWORD || !(await same(body.code || '', env.ADMIN_PASSWORD))) {
    await tries(request, origin, true);
    await new Promise((r) => setTimeout(r, 1200));
    return json({ error: 'Not quite.' }, 401);
  }
  const exp = Date.now() + DAYS * 864e5;
  return json({ ok: true }, 200, { 'Set-Cookie': `${COOKIE}=${await pass(env, exp)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${DAYS * 86400}` });
}

export async function onRequest({ request, env, next }) {
  const url = new URL(request.url), path = url.pathname;
  if (path === '/__unlock') return unlock(request, env);
  if (path === '/__lock') return new Response(null, { status: 302, headers: { Location: '/', 'Set-Cookie': `${COOKIE}=; Path=/; Max-Age=0`, 'Cache-Control': 'no-store' } });
  if (OPEN.test(path)) return next();
  const on = await isOn(env);
  const seen = /(?:^|;\s*)pvHidden=1/.test(request.headers.get('Cookie') || '');
  if (!on) {
    const res = await next();
    if (!seen) return res;
    const out = new Response(res.body, res); // site is public again: forget the note
    out.headers.append('Set-Cookie', 'pvHidden=; Path=/; Max-Age=0');
    return out;
  }
  if (await unlocked(env, request)) {
    const res = await next(), out = new Response(res.body, res);
    // lets main.js show the small "hidden from visitors" note; Cloudflare must not cache this view
    if ((res.headers.get('Content-Type') || '').includes('text/html')) { out.headers.append('Set-Cookie', 'pvHidden=1; Path=/; Secure; SameSite=Lax'); out.headers.set('Cache-Control', 'no-store'); }
    return out;
  }
  return new Response(await page(env, url), { status: 503, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Retry-After': '86400', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
}

// The construction page's words, buttons and icon come from Site settings (build.js writes /assets/site-settings.json)
let set = { at: 0, v: null };
async function page(env, url) {
  if (Date.now() - set.at > 60000) {
    try { const r = await env.ASSETS.fetch(new URL('/assets/site-settings.json', url.origin)); set = { at: Date.now(), v: r.ok ? await r.json() : null }; } catch { set = { at: Date.now(), v: null }; }
  }
  const S = set.v;
  if (!S) return PAGE;
  const esc = (x) => String(x || '').replace(/[&<>"]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
  const k = S.construction || {}, c = S.contact || {}, b = S.brand || {};
  const btns = [c.email && `<a href="mailto:${esc(c.email)}">Email me</a>`, c.whatsapp && `<a href="https://wa.me/${String(c.whatsapp).replace(/\D/g, '')}" target="_blank" rel="noopener">WhatsApp</a>`, c.linkedin && `<a href="${esc(c.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>`].filter(Boolean).join('\n\t\t');
  let out = PAGE;
  if (k.tag) out = out.replace('<span class="tag">Under construction</span>', `<span class="tag">${esc(k.tag)}</span>`);
  if (k.title) out = out.replace('<h1>Something <em>new</em> is on the way.</h1>', `<h1>${esc(k.title).replace(/\*([^*]+)\*/g, '<em>$1</em>')}</h1>`);
  if (k.message) out = out.replace(/<p>My portfolio is getting[\s\S]*?<\/p>/, `<p>${esc(k.message)}</p>`);
  out = out.replace(/<div class="reach">[\s\S]*?<\/div>/, k.buttons === false ? '' : `<div class="reach">\n\t\t${btns}\n\t</div>`);
  if (b.icon192) out = out.split('/images/cropped-Site-Icon-New-1-192x192.png').join(b.icon192);
  if (b.icon32) out = out.split('/images/cropped-Site-Icon-New-1-32x32.png').join(b.icon32);
  if (b.icon180) out = out.split('/images/cropped-Site-Icon-New-1-180x180.png').join(b.icon180);
  return out;
}

const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Pavithran – Under construction</title>
<meta name="description" content="Pavithran’s portfolio is getting a new look. Back soon.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap">
<link rel="icon" href="/images/cropped-Site-Icon-New-1-32x32.png" sizes="32x32">
<link rel="apple-touch-icon" href="/images/cropped-Site-Icon-New-1-180x180.png">
<style>
*{box-sizing:border-box}
html,body{height:100%;margin:0}
body{min-height:100svh;display:grid;place-items:center;padding:24px;background:#0F2C43;color:#F4F1EA;font:400 1rem/1.6 Inter,system-ui,sans-serif;overflow:hidden;position:relative}
body::before{content:"";position:fixed;inset:-20%;background:radial-gradient(40% 35% at 75% 20%,rgba(242,169,0,.22),transparent 70%),radial-gradient(45% 40% at 15% 85%,rgba(60,120,170,.35),transparent 70%);animation:drift 18s ease-in-out infinite alternate;pointer-events:none}
body::after{content:"";position:fixed;inset:0;background-image:radial-gradient(rgba(255,255,255,.08) 1px,transparent 1px);background-size:22px 22px;pointer-events:none}
@keyframes drift{to{transform:translate(4%,-3%) rotate(4deg)}}
main{position:relative;z-index:1;max-width:560px;text-align:center}
.logo{width:92px;height:92px;margin:0 auto 28px;border-radius:50%;background:#fff;display:grid;place-items:center;box-shadow:0 0 0 6px rgba(242,169,0,.25),0 18px 40px -12px rgba(0,0,0,.6);cursor:default;-webkit-tap-highlight-color:transparent;user-select:none;border:0;padding:0;transition:transform .15s}
.logo:active{transform:scale(.96)}
.logo img{width:64px;height:64px;display:block;pointer-events:none}
.tag{display:inline-flex;align-items:center;gap:.55rem;font:700 .72rem/1 "Plus Jakarta Sans",sans-serif;letter-spacing:.16em;text-transform:uppercase;color:#F2A900}
.tag::before{content:"";width:8px;height:8px;border-radius:50%;background:#F2A900;animation:pulse 1.6s ease-in-out infinite}
@keyframes pulse{50%{opacity:.25}}
h1{margin:.6rem 0 .9rem;font:800 clamp(2.2rem,8vw,3.6rem)/1.05 "Plus Jakarta Sans",sans-serif;letter-spacing:-.02em}
h1 em{font-style:normal;color:#F2A900}
p{margin:0 auto;max-width:42ch;color:rgba(244,241,234,.78)}
.bar{width:min(320px,80%);height:6px;margin:30px auto 0;border-radius:99px;background:rgba(255,255,255,.12);overflow:hidden}
.bar span{display:block;height:100%;width:40%;border-radius:inherit;background:linear-gradient(90deg,#F2A900,#FFD36B);animation:load 2.4s ease-in-out infinite}
@keyframes load{0%{transform:translateX(-110%)}100%{transform:translateX(260%)}}
.reach{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:32px}
.reach a{display:inline-flex;align-items:center;gap:.5rem;padding:.75rem 1.1rem;border-radius:99px;border:1.5px solid rgba(244,241,234,.28);color:#F4F1EA;text-decoration:none;font:600 .88rem/1 "Plus Jakarta Sans",sans-serif;transition:background .2s,border-color .2s,color .2s}
.reach a:hover,.reach a:focus-visible{background:#F2A900;border-color:#F2A900;color:#0F2C43}
form{margin:26px auto 0;display:flex;gap:8px;max-width:320px}
form[hidden]{display:none}
input{flex:1;min-width:0;padding:.75rem 1rem;border-radius:99px;border:1.5px solid rgba(244,241,234,.3);background:rgba(255,255,255,.06);color:#fff;font:inherit;outline:none}
input:focus{border-color:#F2A900}
button.go{border:0;border-radius:99px;padding:0 1.1rem;background:#F2A900;color:#0F2C43;font:700 .85rem/1 "Plus Jakarta Sans",sans-serif;cursor:pointer}
.note{min-height:1.5em;margin-top:10px;font-size:.85rem;color:#FFD36B}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important}}
</style>
</head>
<body>
<main>
	<button class="logo" type="button" id="logo" aria-label="Pavithran"><img src="/images/cropped-Site-Icon-New-1-192x192.png" alt="" width="64" height="64"></button>
	<span class="tag">Under construction</span>
	<h1>Something <em>new</em> is on the way.</h1>
	<p>My portfolio is getting a fresh look. It’ll be back soon. Until then, you can still reach me directly.</p>
	<div class="bar" aria-hidden="true"><span></span></div>
	<div class="reach">
		<a href="mailto:Pavithranwv@gmail.com">Email me</a>
		<a href="https://wa.me/918940383773" target="_blank" rel="noopener">WhatsApp</a>
		<a href="https://www.linkedin.com/in/pavithran-e-wv9465445/" target="_blank" rel="noopener">LinkedIn</a>
	</div>
	<form id="key" hidden autocomplete="off">
		<input type="password" id="code" aria-label="Code" autocomplete="off">
		<button class="go" type="submit" aria-label="Open">&rarr;</button>
	</form>
	<div class="note" id="note" aria-live="polite"></div>
</main>
<script>
(function () {
	var taps = [], form = document.getElementById('key'), note = document.getElementById('note');
	document.getElementById('logo').addEventListener('click', function () {
		var now = Date.now();
		taps = taps.filter(function (t) { return now - t < 3000; }); taps.push(now);
		if (taps.length >= 5) { taps = []; form.hidden = !form.hidden; note.textContent = ''; if (!form.hidden) document.getElementById('code').focus(); }
	});
	form.addEventListener('submit', function (e) {
		e.preventDefault();
		var code = document.getElementById('code').value;
		if (!code) return;
		note.textContent = '…';
		fetch('/__unlock', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ code: code }), credentials: 'same-origin' })
			.then(function (r) { return r.json().then(function (d) { return [r.ok, d]; }); })
			.then(function (x) { if (x[0]) { note.textContent = 'Welcome back.'; location.reload(); } else { note.textContent = x[1].error || 'Not quite.'; } })
			.catch(function () { note.textContent = 'Try again.'; });
	});
})();
</script>
</body>
</html>`;
