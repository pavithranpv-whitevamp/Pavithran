// Daythread — the back end behind https://pavithran.pages.dev/admin/daythread/
// Private: needs the same login as the admin page. Entries are kept in the VAULT KV storage under "dt:",
// never in this GitHub repo, which is public.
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
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

// Must match functions/admin/api/[[path]].js so the admin login unlocks Daythread too.
async function loggedIn(env, request) {
  const m = (request.headers.get('Cookie') || '').match(/(?:^|;\s*)pv_admin=([^;]+)/);
  const [payload, sig] = m ? m[1].split('.') : [];
  if (!payload || !sig) return false;
  try {
    const raw = await crypto.subtle.digest('SHA-256', enc.encode(`pv-admin|${env.ADMIN_PASSWORD}|${env.GITHUB_TOKEN}`));
    const key = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('HMAC', key, bytes(sig), enc.encode(payload)))) return false;
    const d = JSON.parse(new TextDecoder().decode(bytes(payload)));
    return d.exp > Date.now() && d.u === env.ADMIN_USER;
  } catch { return false; }
}

async function load(env) {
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
  // saved advice: ids start with the time they were made, so the newest 40 are last
  const some = await Promise.all(long.sort().slice(-40).map(async (id) => ({ id, rec: await env.VAULT.get(PREFIX + id, { type: 'json' }) })));
  return json({ records: records.concat(some.filter((x) => x.rec)), ai: !!env.GEMINI_API_KEY });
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
  if (!(await loggedIn(env, request))) return fail(401, 'Please log in.');
  try {
    if (route === 'data' && request.method === 'GET') return await load(env);
    if (route === 'save' && post) return await save(request, env);
    if (route === 'ai' && post) return await ai(request, env);
    return fail(404, 'Not found.');
  } catch { return fail(500, 'Something went wrong. Please try again.'); }
}
