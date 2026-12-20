// Visitor counter: main.js calls this once for each page someone opens.
// No cookies, no names and no IP addresses are saved. What is saved: the page, the day and time, the country,
// phone/computer, which site they came from, and a code that only tells visitors of the same day apart.
// Shown in the admin page → Visitors. Each entry deletes itself after 90 days.

const KEEP_SECONDS = 90 * 86400;
const MAX_PER_PERSON = 40;  // an hour, from one connection
const MAX_PER_DAY = 400;    // in each Cloudflare location. The free plan allows 1,000 saves a day, shared with the vault
const BOTS = /bot|crawl|spider|slurp|preview|headless|lighthouse|monitor|curl|wget|python|facebookexternalhit|whatsapp\//i;
const done = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

// A small counter kept in Cloudflare's cache, so counting costs no storage. Returns false once the limit is reached.
async function under(limit, name, seconds, origin) {
  try {
    const key = new Request(`${origin}/__count/${name}`);
    const hit = await caches.default.match(key);
    const n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
    if (n >= limit) return false;
    await caches.default.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': `max-age=${seconds}` } }));
  } catch { /* no cache here: carry on */ }
  return true;
}

export async function onRequestPost({ request, env }) {
  const origin = new URL(request.url).origin;
  const ua = request.headers.get('User-Agent') || '';
  if (!env.VAULT || request.headers.get('Origin') !== origin || !ua || BOTS.test(ua)) return done();
  const text = await request.text().catch(() => '');
  if (text.length > 1000) return done();
  let body;
  try { body = JSON.parse(text) || {}; } catch { return done(); }
  const page = String(body.p || '');
  if (!/^\/[a-z0-9\-/]{0,100}$/.test(page) || page.startsWith('/admin')) return done();
  let from = '';
  try { from = body.r ? new URL(String(body.r)).hostname.replace(/^(?:www|m|l|lm)\./, '').slice(0, 60) : ''; } catch { /* not an address */ }

  const now = new Date(), day = now.toISOString().slice(0, 10);
  const ip = request.headers.get('CF-Connecting-IP') || '';
  const secret = await crypto.subtle.importKey('raw', new TextEncoder().encode(`pv-visits|${env.ADMIN_PASSWORD || ''}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mark = new Uint8Array(await crypto.subtle.sign('HMAC', secret, new TextEncoder().encode(`${day}|${ip}|${ua}`)));
  const who = [...mark.slice(0, 5)].map((x) => x.toString(16).padStart(2, '0')).join('');
  if (!(await under(MAX_PER_PERSON, `who-${who}-${now.getUTCHours()}`, 3600, origin))) return done();
  if (!(await under(MAX_PER_DAY, `day-${day}`, 86400, origin))) return done();

  const id = now.getTime().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
  const device = /ipad|tablet/i.test(ua) ? 't' : /mobi|android|iphone/i.test(ua) ? 'm' : 'c';
  try {
    await env.VAULT.put('hit:' + id, '', { expirationTtl: KEEP_SECONDS, metadata: { p: page, v: who, r: from, d: device, c: (request.cf && request.cf.country) || '' } });
  } catch { /* today's free saves are used up: the visit just isn't counted */ }
  return done();
}

export const onRequest = () => new Response('Not found', { status: 404 });
