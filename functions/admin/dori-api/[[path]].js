// Dori — the back end behind https://pavithran.pages.dev/admin/dori/
// Private, with a login of its own (set in the app: Settings → your name). Until one is set, and as the way back in
// if it is forgotten, the website admin username and password work. Entries are kept in the VAULT KV storage under "dt:",
// never in this GitHub repo, which is public.
//   POST login, logout, account → the login itself
//   GET  data  → every entry, and whether the AI is connected
//   POST save  → { ops: [{ id, rec }] }   rec: null deletes
//   POST ai    → { messages, image, json } sent to Gemini with the GEMINI_API_KEY secret
// Small entries sit in the KV metadata, so one list call loads them all; long ones (saved advice) in the value.

const PREFIX = 'dt:';
const ID_RE = /^[\w-]{1,60}$/;
const MODELS = ['gemini-3.5-flash', 'gemini-2.5-flash']; // first one that exists is used; override with GEMINI_MODEL
const enc = new TextEncoder();
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' } });
const fail = (status, error) => json({ error }, status);

// ---------- login ----------
const COOKIE = 'dori_session', LONG = 60 * 864e5, SHORT = 12 * 36e5; // remembered: 60 days, renewed as it is used
const hex = (b) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const hmac = async (secret) => crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
const same = async (a, b) => { const k = await hmac(crypto.randomUUID()); return hex(await crypto.subtle.sign('HMAC', k, enc.encode(String(a)))) === hex(await crypto.subtle.sign('HMAC', k, enc.encode(String(b)))); };
// The password is never stored: only this salted hash, mixed with a secret that isn't in the storage.
async function hashPw(env, pw, salt) {
  const k = await crypto.subtle.importKey('raw', enc.encode(pw), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: enc.encode(salt), iterations: 20000 }, k, 256);
  return hex(await crypto.subtle.sign('HMAC', await hmac(`dori-pw|${env.ADMIN_PASSWORD}`), bits));
}
const account = async (env) => (await env.VAULT.get('dori:login', { type: 'json' })) || { ver: 0 };
const sessionKey = (env) => hmac(`dori-session|${env.ADMIN_PASSWORD}|${env.GITHUB_TOKEN}`);

async function cookie(env, ver, remember) {
  const body = btoa(JSON.stringify({ x: Date.now() + (remember ? LONG : SHORT), v: ver, r: remember ? 1 : 0 }));
  const sig = hex(await crypto.subtle.sign('HMAC', await sessionKey(env), enc.encode(body)));
  return `${COOKIE}=${body}.${sig}; Path=/admin/dori-api; HttpOnly; Secure; SameSite=Strict${remember ? `; Max-Age=${LONG / 1000}` : ''}`;
}
const gone = `${COOKIE}=; Path=/admin/dori-api; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;

async function session(env, request) {
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)dori_session=([A-Za-z0-9+/=]+)\.([0-9a-f]{64})/);
  if (!m) return null;
  try {
    const sig = Uint8Array.from(m[2].match(/../g), (x) => parseInt(x, 16));
    if (!(await crypto.subtle.verify('HMAC', await sessionKey(env), sig, enc.encode(m[1])))) return null;
    const d = JSON.parse(atob(m[1]));
    return d.x > Date.now() && d.v >= (await account(env)).ver ? d : null; // "log out everywhere" raises ver
  } catch { return null; }
}

// 8 wrong tries per 15 minutes from one connection, counted in Cloudflare's cache
async function tries(request, add) {
  try {
    const k = new Request(`${new URL(request.url).origin}/__count/dori-${request.headers.get('CF-Connecting-IP') || ''}`);
    const hit = await caches.default.match(k), n = hit ? parseInt(await hit.text(), 10) || 0 : 0;
    if (add) await caches.default.put(k, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=900' } }));
    return n;
  } catch { return 0; }
}
async function check(env, user, pass) {
  const a = await account(env), u = String(user || '').trim().toLowerCase(), p = String(pass || '').slice(0, 200);
  if (a.hash && await same(u, a.user.toLowerCase()) && await same(await hashPw(env, p, a.salt), a.hash)) return true;
  return (await same(u, env.ADMIN_USER.toLowerCase())) && (await same(p, env.ADMIN_PASSWORD));
}
const withCookie = (data, c) => { const res = json(data); res.headers.append('Set-Cookie', c); return res; };

async function login(request, env) {
  if ((await tries(request)) >= 8) return fail(429, 'Too many wrong tries. Wait 15 minutes.');
  const b = await request.json().catch(() => ({}));
  if (!(await check(env, b.username, b.password))) {
    await tries(request, true);
    await new Promise((ok) => setTimeout(ok, 1000));
    return fail(401, 'Wrong username or password.');
  }
  return withCookie({ ok: true }, await cookie(env, (await account(env)).ver, !!b.remember));
}

async function setAccount(request, env, s) {
  const b = await request.json().catch(() => ({})), a = await account(env);
  if (b.everywhere) { // log out every device
    await env.VAULT.put('dori:login', JSON.stringify({ ...a, ver: a.ver + 1 }));
    return withCookie({ ok: true }, gone);
  }
  if ((await tries(request)) >= 8) return fail(429, 'Too many wrong tries. Wait 15 minutes.');
  const user = String(b.username || '').trim(), pw = String(b.password || '');
  if (!/^[\w.@-]{3,40}$/.test(user)) return fail(400, 'Use 3 to 40 letters, numbers, dots or dashes for the username.');
  if (pw.length < 8 || pw.length > 200) return fail(400, 'The new password needs at least 8 characters.');
  if (!(await check(env, a.hash ? a.user : env.ADMIN_USER, b.current)) && !(await check(env, env.ADMIN_USER, b.current))) { await tries(request, true); return fail(400, 'The current password is not right.'); }
  const salt = crypto.randomUUID(), ver = a.ver + 1;
  await env.VAULT.put('dori:login', JSON.stringify({ user, salt, hash: await hashPw(env, pw, salt), ver }));
  return withCookie({ ok: true, user }, await cookie(env, ver, !!s.r));
}

async function load(env, s) {
  const records = [], long = [];
  let cursor;
  do {
    const r = await env.VAULT.list({ prefix: PREFIX, cursor, limit: 1000 });
    for (const k of r.keys) {
      const id = k.name.slice(PREFIX.length);
      if (k.metadata && k.metadata.r) records.push({ id, rec: k.metadata.r }); else long.push(id);
    }
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  // saved advice: ids start with "n" and the time they were made, so the newest 40 are last
  const notes = long.filter((i) => i[0] === 'n').sort().slice(-40);
  const some = await Promise.all(long.filter((i) => i[0] !== 'n').slice(0, 40).concat(notes).map(async (id) => ({ id, rec: await env.VAULT.get(PREFIX + id, { type: 'json' }) })));
  const a = await account(env), data = { records: records.concat(some.filter((x) => x.rec)), ai: !!env.GEMINI_API_KEY, user: a.user || env.ADMIN_USER, own: !!a.hash };
  // a remembered login that is over a week old gets a fresh 60 days
  return s.r && s.x - Date.now() < LONG - 7 * 864e5 ? withCookie(data, await cookie(env, s.v, true)) : json(data);
}

async function save(request, env) {
  const { ops } = await request.json().catch(() => ({}));
  if (!Array.isArray(ops) || !ops.length || ops.length > 50) return fail(400, 'Nothing to save.');
  for (const o of ops) {
    if (!o || !ID_RE.test(o.id) || (o.rec !== null && (typeof o.rec !== 'object' || Array.isArray(o.rec)))) return fail(400, 'That entry is not valid.');
    if (o.rec && JSON.stringify(o.rec).length > 20000) return fail(413, 'That entry is too long.');
  }
  await Promise.all(ops.map(({ id, rec }) => {
    if (!rec) return env.VAULT.delete(PREFIX + id);
    const s = JSON.stringify(rec);
    return enc.encode(s).length < 950 ? env.VAULT.put(PREFIX + id, '', { metadata: { r: rec } }) : env.VAULT.put(PREFIX + id, s);
  }));
  return json({ ok: true });
}

async function ai(request, env) {
  if (!env.GEMINI_API_KEY) return fail(503, 'The AI is not connected yet. Add GEMINI_API_KEY in Cloudflare.');
  const b = await request.json().catch(() => ({}));
  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-12).map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: String(m.content || '').slice(0, 60000) }] }));
  if (!msgs.length) return fail(400, 'No question received.');
  if (typeof b.image === 'string' && b.image) {
    if (b.image.length > 6e6) return fail(413, 'That photo is too large.');
    msgs[msgs.length - 1].parts.push({ inlineData: { mimeType: 'image/jpeg', data: b.image } });
  }
  const body = JSON.stringify({ contents: msgs, generationConfig: b.json ? { responseMimeType: 'application/json' } : {} });
  for (const model of env.GEMINI_MODEL ? [env.GEMINI_MODEL] : MODELS) {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY }, body });
    if (r.status === 404) continue; // this model was retired: try the next
    if (r.status === 429) return fail(429, 'Gemini’s free limit is used up for now. Try again later.');
    if (r.status === 400 || r.status === 401 || r.status === 403) return fail(502, 'Gemini refused the request. Check that GEMINI_API_KEY in Cloudflare is right.');
    if (!r.ok) return fail(502, 'Gemini is busy. Please try again.');
    const d = await r.json();
    const text = ((d.candidates && d.candidates[0] && d.candidates[0].content && d.candidates[0].content.parts) || []).filter((p) => !p.thought).map((p) => p.text || '').join('');
    return text ? json({ text }) : fail(502, 'Gemini sent back an empty answer. Please try again.');
  }
  return fail(502, 'That Gemini model is no longer available. Set GEMINI_MODEL in Cloudflare to a current one.');
}

export async function onRequest({ request, env, params }) {
  const route = [].concat(params.path || []).join('/'), post = request.method === 'POST';
  if (!env.ADMIN_USER || !env.ADMIN_PASSWORD) return fail(503, 'Admin login is not set up.');
  if (!env.VAULT) return fail(503, 'The VAULT storage is not connected.');
  if (request.method !== 'GET' && request.headers.get('Origin') !== new URL(request.url).origin) return fail(403, 'Blocked.');
  try {
    if (route === 'login' && post) return await login(request, env);
    if (route === 'logout' && post) return withCookie({ ok: true }, gone);
    const s = await session(env, request);
    if (!s) return fail(401, 'Please log in.');
    if (route === 'account' && post) return await setAccount(request, env, s);
    if (route === 'data' && request.method === 'GET') return await load(env, s);
    if (route === 'save' && post) return await save(request, env);
    if (route === 'ai' && post) return await ai(request, env);
    return fail(404, 'Not found.');
  } catch { return fail(500, 'Something went wrong. Please try again.'); }
}
