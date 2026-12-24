// Website admin — the back end behind https://pavithran.pages.dev/admin/
// A Cloudflare Pages Function. Every change is saved to the GitHub repo as one commit,
// and Cloudflare then rebuilds the site automatically.
//
// Settings (Cloudflare → Workers & Pages → pavithran → Settings → Variables and Secrets):
//   ADMIN_USER      the username for the admin page
//   ADMIN_PASSWORD  the password for the admin page            (add as "Secret")
//   GITHUB_TOKEN    a fine-grained GitHub token for this repo,
//                   with "Contents: Read and write" permission  (add as "Secret")
// Optional: GITHUB_REPO (default "pavithranpv-whitevamp/Pavithran"), GITHUB_BRANCH (default "main").

import { PAGES as EDIT_PAGES, apply as applyEdits, cleanRich } from '../../../lib/editable.mjs';

const COOKIE = 'pv_admin';
const SESSION_DAYS = 30;
const PROJECTS_DIR = 'content/projects';
const IMAGES_DIR = 'images';
const MAX_IMAGE_BYTES = 12 * 1024 * 1024;
const PDFS_DIR = 'pdfs';
const MAX_PDF_BYTES = 10 * 1024 * 1024;
const PDF_PATH_RE = /^\/pdfs\/[A-Za-z0-9._-]+\.pdf$/i;
const IMAGE_TYPES = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

// ---------- small helpers ----------
const enc = new TextEncoder();

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=UTF-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', ...headers },
  });
}
const fail = (status, error) => json({ error }, status);

const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64url = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

// UTF-8 text -> base64 (GitHub wants file contents in base64)
function textToBase64(text) {
  const bytes = enc.encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

async function hmacKey(env) {
  const raw = await crypto.subtle.digest('SHA-256', enc.encode(`pv-admin|${env.ADMIN_PASSWORD}|${env.GITHUB_TOKEN}`));
  return crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}

// Compare two strings without leaking where they differ.
async function sameText(a, b) {
  const key = await crypto.subtle.importKey('raw', crypto.getRandomValues(new Uint8Array(32)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const [x, y] = await Promise.all([crypto.subtle.sign('HMAC', key, enc.encode(String(a))), crypto.subtle.sign('HMAC', key, enc.encode(String(b)))]);
  const ua = new Uint8Array(x), ub = new Uint8Array(y);
  let diff = 0;
  for (let i = 0; i < ua.length; i++) diff |= ua[i] ^ ub[i];
  return diff === 0;
}

async function makeSession(env, user) {
  const payload = b64url(enc.encode(JSON.stringify({ u: user, exp: Date.now() + SESSION_DAYS * 864e5 })));
  const sig = b64url(await crypto.subtle.sign('HMAC', await hmacKey(env), enc.encode(payload)));
  return `${payload}.${sig}`;
}

async function readSession(env, request) {
  const m = (request.headers.get('Cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  if (!m) return null;
  const [payload, sig] = m[1].split('.');
  if (!payload || !sig) return null;
  try {
    const sigBytes = Uint8Array.from(fromB64url(sig), (c) => c.charCodeAt(0));
    const ok = await crypto.subtle.verify('HMAC', await hmacKey(env), sigBytes, enc.encode(payload));
    if (!ok) return null;
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(fromB64url(payload), (c) => c.charCodeAt(0))));
    return data.exp > Date.now() && data.u === env.ADMIN_USER ? data : null;
  } catch { return null; }
}

const cookie = (value, maxAge) => `${COOKIE}=${value}; Path=/admin; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAge}`;

// ---------- GitHub ----------
function gh(env) {
  const repo = env.GITHUB_REPO || 'pavithranpv-whitevamp/Pavithran';
  const branch = env.GITHUB_BRANCH || 'main';
  const headers = {
    Authorization: `Bearer ${env.GITHUB_TOKEN}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
    'User-Agent': 'pavithran-website-admin',
    'Content-Type': 'application/json',
  };
  async function call(method, path, body) {
    const r = await fetch(`https://api.github.com${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text }; }
    if (!r.ok) {
      const err = new Error(`GitHub ${r.status}: ${(data && data.message) || 'error'}`);
      err.status = r.status;
      throw err;
    }
    return data;
  }
  const [owner, name] = repo.split('/');
  return {
    repo, branch, owner, name, call,
    // Read every project file in one request.
    async listProjects() {
      const q = `query($o:String!,$n:String!,$e:String!){repository(owner:$o,name:$n){object(expression:$e){... on Tree{entries{name object{... on Blob{text}}}}}}}`;
      const data = await call('POST', '/graphql', { query: q, variables: { o: owner, n: name, e: `${branch}:${PROJECTS_DIR}` } });
      if (data.errors && data.errors.length) throw new Error('GitHub: ' + data.errors[0].message);
      const entries = (data.data && data.data.repository && data.data.repository.object && data.data.repository.object.entries) || [];
      return entries.filter((e) => e.name.endsWith('.json') && e.object && typeof e.object.text === 'string');
    },
    async createBlob(base64) {
      return (await call('POST', `/repos/${repo}/git/blobs`, { content: base64, encoding: 'base64' })).sha;
    },
    // Apply file changes as a single commit on the branch. changes: [{path, content?|sha?|delete?}]
    async commit(message, changes) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const ref = await call('GET', `/repos/${repo}/git/ref/heads/${branch}`);
        const head = ref.object.sha;
        const baseTree = (await call('GET', `/repos/${repo}/git/commits/${head}`)).tree.sha;
        const tree = changes.map((c) => c.delete
          ? { path: c.path, mode: '100644', type: 'blob', sha: null }
          : c.sha ? { path: c.path, mode: '100644', type: 'blob', sha: c.sha }
            : { path: c.path, mode: '100644', type: 'blob', content: c.content });
        const newTree = await call('POST', `/repos/${repo}/git/trees`, { base_tree: baseTree, tree });
        const commit = await call('POST', `/repos/${repo}/git/commits`, { message, tree: newTree.sha, parents: [head] });
        try {
          await call('PATCH', `/repos/${repo}/git/refs/heads/${branch}`, { sha: commit.sha, force: false });
          return commit.sha;
        } catch (e) {
          if (e.status !== 422 || attempt === 2) throw e; // 422 = someone else saved at the same moment; try again
        }
      }
      return null;
    },
  };
}

// ---------- project data ----------
const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const IMAGE_PATH_RE = /^\/images\/[A-Za-z0-9._@-]+\.(?:jpe?g|png|webp|gif)$/i;

const slugify = (s) => String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '');

const clean = (s, max) => String(s == null ? '' : s).replace(/\r\n?/g, '\n').trim().slice(0, max);

function normaliseProject(input) {
  const images = (Array.isArray(input.images) ? input.images : []).map((p) => String(p || '').trim()).filter((p) => IMAGE_PATH_RE.test(p)).slice(0, 200);
  const youtube = (Array.isArray(input.youtube) ? input.youtube : [input.youtube]).map((u) => clean(u, 300)).filter((u) => /^https?:\/\/(?:www\.|m\.)?(?:youtube\.com|youtu\.be)\//i.test(u)).slice(0, 50);
  // PDFs, each with a picture of its first page (made in the admin page)
  const pdfs = (Array.isArray(input.pdfs) ? input.pdfs : []).map((x) => ({
    file: String((x && x.file) || '').trim(),
    title: clean(x && x.title, 120),
    thumb: IMAGE_PATH_RE.test(String((x && x.thumb) || '').trim()) ? String(x.thumb).trim() : '',
    pages: Math.max(0, Math.min(9999, parseInt(x && x.pages, 10) || 0)),
    ...(x && x.trifold === true ? { trifold: true } : {}),
  })).filter((x) => PDF_PATH_RE.test(x.file)).slice(0, 20);
  // Booklets: photos of this project that open together like one PDF
  const booklets = (Array.isArray(input.booklets) ? input.booklets : []).map((b) => ({
    title: clean(b && b.title, 120),
    pages: (Array.isArray(b && b.pages) ? b.pages : []).map((x) => String(x || '').trim()).filter((x, i, a) => images.includes(x) && a.indexOf(x) === i),
    also: !!b && b.also === true,
    ...(b && b.trifold === true ? { trifold: true } : {}),
  })).filter((b) => b.pages.length).slice(0, 20);
  // "Making of" steps: title, text and an optional picture each
  const story = (Array.isArray(input.story) ? input.story : []).map((x) => ({
    title: clean(x && x.title, 120),
    text: clean(x && x.text, 1500),
    image: IMAGE_PATH_RE.test(String((x && x.image) || '').trim()) ? String(x.image).trim() : '',
  })).filter((x) => x.title || x.text || x.image).slice(0, 12);
  let cover = String(input.cover || '').trim();
  if (!IMAGE_PATH_RE.test(cover)) cover = '';
  const date = /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || '')) ? input.date : new Date().toISOString().slice(0, 10);
  // Main category first, then any extra ones (no duplicates, ignoring capitals).
  const categories = [input.category, ...(Array.isArray(input.categories) ? input.categories : [])]
    .map((c) => clean(c, 60)).filter(Boolean)
    .filter((c, i, a) => a.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i).slice(0, 12);
  // uploads switched off: only keep entries that are still in this project
  const hidden = (Array.isArray(input.hidden) ? input.hidden : []).map((h) => String(h || '').trim())
    .filter((h, i, a) => h && a.indexOf(h) === i && (images.includes(h) || youtube.includes(h))).slice(0, 250);
  return {
    title: clean(input.title, 120),
    category: categories[0] || '',
    categories,
    date,
    show_on_home: input.show_on_home !== false,
    cover,
    description: clean(input.description, 5000),
    software: (Array.isArray(input.software) ? input.software : []).map((x) => clean(x, 60)).filter(Boolean)
      .filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i).slice(0, 12),
    youtube,
    images,
    ...(pdfs.length ? { pdfs } : {}),
    ...(booklets.length ? { booklets } : {}),
    ...(story.length ? { story } : {}),
    hidden,
  };
}

// ---------- Unsolicited Redesigns (saved next to the projects, with "redesign": true) ----------
const RD_KINDS = ['poster', 'flyer', 'bifold', 'trifold'];

// One side ("before" or "after"): photos, or one PDF
function normaliseSide(x) {
  x = x && typeof x === 'object' ? x : {};
  const file = String((x.pdf && x.pdf.file) || '').trim(), thumb = String((x.pdf && x.pdf.thumb) || '').trim();
  const pdf = PDF_PATH_RE.test(file) && IMAGE_PATH_RE.test(thumb) ? { file, thumb, pages: Math.max(0, Math.min(9999, parseInt(x.pdf.pages, 10) || 0)) } : null;
  return {
    images: pdf ? [] : (Array.isArray(x.images) ? x.images : []).map((p) => String(p || '').trim()).filter((p, i, a) => IMAGE_PATH_RE.test(p) && a.indexOf(p) === i).slice(0, 60),
    pdf,
  };
}
const sideFiles = (x) => [...x.images, ...(x.pdf ? [x.pdf.file, x.pdf.thumb] : [])];

function normaliseRedesign(input) {
  const kind = RD_KINDS.includes(input.kind) ? input.kind : '';
  return {
    title: clean(input.title, 120),
    redesign: true,
    kind,
    date: /^\d{4}-\d{2}-\d{2}$/.test(String(input.date || '')) ? input.date : new Date().toISOString().slice(0, 10),
    show_on_home: false,
    before: normaliseSide(input.before),
    after: normaliseSide(input.after),
    seen_at: clean(input.seen_at, 120),
    changes: clean(input.changes, 1500),
    software: (Array.isArray(input.software) ? input.software : []).map((x) => clean(x, 60)).filter(Boolean).slice(0, 12),
  };
}

function parseProjectFile(name, text) {
  let d = {};
  try { d = JSON.parse(text) || {}; } catch { d = { title: name.replace(/\.json$/, ''), _broken: true }; }
  const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (x && typeof x === 'object' ? x.image || x.link || x.url || '' : String(x || ''))).filter(Boolean);
  return {
    slug: name.replace(/\.json$/, ''),
    title: d.title || name.replace(/\.json$/, ''),
    category: d.category || '',
    categories: [d.category, ...(Array.isArray(d.categories) ? d.categories : [])].map((c) => String(c || '').trim()).filter(Boolean)
      .filter((c, i, a) => a.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i),
    date: d.date || '',
    show_on_home: d.show_on_home !== false,
    cover: d.cover ? '/' + String(d.cover).replace(/^\/+/, '') : '',
    description: d.description || '',
    software: (Array.isArray(d.software) ? d.software : []).map((x) => String(x || '').trim()).filter(Boolean),
    youtube: asList(d.youtube),
    images: asList(d.images).map((p) => (/^https?:/.test(p) ? p : '/' + p.replace(/^\/+/, ''))),
    pdfs: (Array.isArray(d.pdfs) ? d.pdfs : []).map((x) => (typeof x === 'string' ? { file: x } : x || {}))
      .map((x) => ({ file: '/' + String(x.file || '').replace(/^\/+/, ''), title: x.title || '', thumb: x.thumb || '', pages: x.pages || 0, trifold: x.trifold === true })),
    booklets: (Array.isArray(d.booklets) ? d.booklets : []).map((b) => ({ title: (b && b.title) || '', also: !!b && b.also === true, trifold: !!b && b.trifold === true, pages: asList(b && b.pages).map((x) => '/' + x.replace(/^\/+/, '')) })),
    story: (Array.isArray(d.story) ? d.story : []).map((x) => ({ title: (x && x.title) || '', text: (x && x.text) || '', image: x && x.image ? '/' + String(x.image).replace(/^\/+/, '') : '' })),
    hidden: (Array.isArray(d.hidden) ? d.hidden : []).map((h) => { h = String(h || '').trim(); return /^https?:|^\//.test(h) || !h ? h : '/' + h; }).filter(Boolean),
    redesign: d.redesign === true,
    ...(d.redesign === true ? { kind: RD_KINDS.includes(d.kind) ? d.kind : d.kind === 'brochure' ? 'bifold' : 'poster', before: normaliseSide(d.before), after: normaliseSide(d.after) } : {}),
    seen_at: d.seen_at || '',
    changes: d.changes || '',
    broken: !!d._broken,
  };
}

// ---------- testimonials (content/testimonials.json) ----------
const TESTIMONIALS_FILE = 'content/testimonials.json';
const RELATIONS = ['Colleague', 'Teammate', 'Manager', 'Client', 'Mentor', 'Other'];

function normaliseTestimonial(t) {
  t = t || {};
  let link = clean(t.link, 300);
  if (link && !/^https:\/\/[^\s]+$/i.test(link)) link = '';
  const relation = RELATIONS.find((r) => r.toLowerCase() === String(t.relation || '').toLowerCase()) || '';
  return {
    name: clean(t.name, 80),
    role: clean(t.role, 80),
    company: clean(t.company, 100),
    relation,
    quote: clean(t.quote, 1200),
    link,
    show: t.show !== false,
  };
}

function base64ToText(b64) {
  const bin = atob(String(b64 || '').replace(/\s/g, ''));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

async function getTestimonials(env) {
  const api = gh(env);
  try {
    const f = await api.call('GET', `/repos/${api.repo}/contents/${TESTIMONIALS_FILE}?ref=${encodeURIComponent(api.branch)}`);
    const d = JSON.parse(base64ToText(f.content));
    const list = Array.isArray(d) ? d : Array.isArray(d.testimonials) ? d.testimonials : [];
    return json({ testimonials: list.map(normaliseTestimonial).filter((t) => t.name || t.quote) });
  } catch (e) {
    if (e.status === 404) return json({ testimonials: [] });
    throw e;
  }
}

async function saveTestimonials(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || !Array.isArray(body.testimonials)) return fail(400, 'Nothing to save.');
  const list = body.testimonials.slice(0, 60).map(normaliseTestimonial);
  const bad = list.find((t) => !t.name || !t.quote);
  if (bad) return fail(400, 'Every testimonial needs a name and their words.');
  const shown = list.filter((t) => t.show).length;
  await gh(env).commit(`Update testimonials (${shown} shown) via website admin`, [
    { path: TESTIMONIALS_FILE, content: JSON.stringify({ testimonials: list }, null, 2) + '\n' },
  ]);
  return json({ ok: true, count: list.length, shown });
}

// New testimonials sent by colleagues from /recommend/ (stored in the VAULT KV by functions/api/recommend.js)
async function listSubmissions(env) {
  if (!env.VAULT) return json({ submissions: [], note: 'Storage (VAULT) is not connected.' });
  const keys = [];
  let cursor;
  do {
    const r = await env.VAULT.list({ prefix: 'tsub:', cursor, limit: 1000 });
    keys.push(...r.keys);
    cursor = r.list_complete ? null : r.cursor;
  } while (cursor);
  const items = await Promise.all(keys.slice(0, 100).map(async (k) => {
    const v = await env.VAULT.get(k.name, { type: 'json' }).catch(() => null);
    return v ? { id: k.name.slice(5), ...v } : null;
  }));
  return json({ submissions: items.filter(Boolean).sort((a, b) => String(b.at).localeCompare(String(a.at))) });
}

async function dismissSubmissions(request, env) {
  if (!env.VAULT) return fail(503, 'Storage (VAULT) is not connected.');
  const body = await request.json().catch(() => ({}));
  const ids = (Array.isArray(body.ids) ? body.ids : []).map(String).filter((i) => /^[a-z0-9]+-[0-9a-f]{12}$/.test(i)).slice(0, 100);
  await Promise.all(ids.map((i) => env.VAULT.delete('tsub:' + i)));
  return json({ ok: true, removed: ids.length });
}

// ---------- visitor statistics (counted by functions/api/hit.js) ----------
async function visits(request, env) {
  if (!env.VAULT) return json({ days: [], note: 'Storage (VAULT) is not connected.' });
  const q = new URL(request.url).searchParams;
  const range = [7, 30, 90].includes(+q.get('days')) ? +q.get('days') : 30;
  const shift = Math.max(-840, Math.min(840, parseInt(q.get('tz'), 10) || 0)) * 60000; // minutes ahead of UTC, so days match your clock
  const dayOf = (ms) => new Date(ms + shift).toISOString().slice(0, 10);
  const now = Date.now();
  const days = new Map();
  for (let i = range - 1; i >= 0; i--) days.set(dayOf(now - i * 864e5), { views: 0, who: new Set() });
  const tally = { pages: {}, from: {}, devices: {}, countries: {} };
  const add = (t, k) => { if (k) t[k] = (t[k] || 0) + 1; };
  const seen = new Set();
  let cursor, first = 0;
  for (let n = 0; n < 40; n++) {
    const r = await env.VAULT.list({ prefix: 'hit:', cursor, limit: 1000 });
    for (const k of r.keys) {
      const m = k.metadata, at = parseInt(k.name.slice(4).split('-')[0], 36);
      if (!m || !at) continue;
      if (!first) first = at;
      const key = dayOf(at), day = days.get(key);
      if (!day) continue;
      day.views++; day.who.add(m.v);
      add(tally.pages, m.p);
      if (seen.has(key + m.v)) continue;
      // these are counted once for each visitor, not for each page
      seen.add(key + m.v);
      add(tally.from, m.r || 'direct'); add(tally.devices, m.d); add(tally.countries, m.c);
    }
    cursor = r.list_complete ? null : r.cursor;
    if (!cursor) break;
  }
  const top = (t, n) => Object.entries(t).sort((a, b) => b[1] - a[1]).slice(0, n).map(([name, count]) => ({ name, count }));
  return json({
    days: [...days].map(([date, x]) => ({ date, views: x.views, visitors: x.who.size })),
    pages: top(tally.pages, 10), from: top(tally.from, 8), devices: top(tally.devices, 3), countries: top(tally.countries, 8),
    since: first ? dayOf(first) : '',
  });
}

// ---------- CV (the "Download CV" buttons; build.js links them to this file) ----------
const CV_PATH = 'src/Pavithran-CV.pdf';
async function cv(request, env, method) {
  const api = gh(env);
  if (method === 'POST') {
    const body = await request.json().catch(() => ({}));
    if (body.remove) {
      await api.commit('Remove CV (via website admin)', [{ path: CV_PATH, delete: true }]).catch((e) => { if (e.status !== 422) throw e; });
      return json({ exists: false });
    }
    if (typeof body.data !== 'string' || !body.data.startsWith('JVBER')) return fail(400, 'That file is not a PDF. Save your CV as a PDF and try again.');
    if (body.data.length * 0.75 > MAX_PDF_BYTES) return fail(413, 'That PDF is too large (over 10 MB).');
    const sha = await api.createBlob(body.data);
    await api.commit('Update CV (via website admin)', [{ path: CV_PATH, sha }]);
    return json({ exists: true, updated: new Date().toISOString() });
  }
  const list = await api.call('GET', `/repos/${api.repo}/commits?path=${encodeURIComponent(CV_PATH)}&sha=${api.branch}&per_page=1`).catch(() => []);
  const last = Array.isArray(list) && list[0];
  let exists = !!last;
  if (exists) exists = await api.call('GET', `/repos/${api.repo}/contents/${CV_PATH}?ref=${api.branch}`).then(() => true, () => false);
  return json({ exists, updated: exists ? last.commit.committer.date : '' });
}

// ---------- Edit website (click-to-edit; see lib/editable.mjs) ----------
const fromB64 = (b) => new TextDecoder().decode(Uint8Array.from(atob(String(b).replace(/\s/g, '')), (c) => c.charCodeAt(0)));
async function readSrc(api, file) {
  const r = await api.call('GET', `/repos/${api.repo}/contents/src/${file}?ref=${api.branch}`);
  return fromB64(r.content);
}
async function siteEdit(request, env, method) {
  const api = gh(env);
  const undoKey = 'edit:undo';
  if (method === 'GET') {
    const u = env.VAULT ? await env.VAULT.get(undoKey, 'json').catch(() => null) : null;
    return json({ undo: u && u.files ? { at: u.at, pages: Object.keys(u.files).length } : null });
  }
  const body = await request.json().catch(() => ({}));
  if (body.undo) {
    const u = env.VAULT && await env.VAULT.get(undoKey, 'json');
    if (!u || !u.files) return fail(404, 'There is nothing to undo.');
    await api.commit('Undo the last website edit (via website admin)', Object.entries(u.files).map(([file, content]) => ({ path: `src/${file}`, content })));
    await env.VAULT.delete(undoKey);
    return json({ ok: true });
  }
  // { pages: { "about-me/index.html": { texts: [{n,h,html}], images: [{n,h,src}] } }, uploads: [{path, sha}] }
  const pages = body.pages && typeof body.pages === 'object' ? body.pages : {};
  const files = Object.keys(pages).filter((f) => EDIT_PAGES.some((p) => p.file === f));
  if (!files.length) return fail(400, 'There are no changes to publish.');
  const changes = [], before = {}, fresh = {};
  for (const file of files) {
    const src = await readSrc(api, file);
    let out;
    try { out = applyEdits(src, pages[file]); } catch (e) {
      if (e.message === 'stale') return fail(409, `The ${EDIT_PAGES.find((p) => p.file === file).name} page was changed somewhere else. Reload the editor and make your change again.`);
      if (e.message === 'empty') return fail(400, 'A text can’t be left empty. Type something, or undo that change.');
      if (e.message === 'link') return fail(400, 'One of the links isn’t a web address. Use something like https://…, /contact/, mailto:… or tel:….');
      return fail(400, 'That picture can’t be used.');
    }
    before[file] = src; fresh[file] = out.fresh;
    if (out.html !== src) changes.push({ path: `src/${file}`, content: out.html });
  }
  const used = JSON.stringify(pages);
  for (const u of Array.isArray(body.uploads) ? body.uploads : []) {
    if (u && IMAGE_PATH_RE.test(u.path) && /^[0-9a-f]{40}$/.test(u.sha) && used.includes(u.path)) changes.push({ path: u.path.replace(/^\//, ''), sha: u.sha });
  }
  if (!changes.length) return json({ ok: true, fresh });
  await api.commit(`Edit website: ${files.map((f) => EDIT_PAGES.find((p) => p.file === f).name).join(', ')} (via website admin)`, changes);
  if (env.VAULT) await env.VAULT.put(undoKey, JSON.stringify({ at: new Date().toISOString(), files: before })).catch(() => {});
  return json({ ok: true, fresh });
}

// ---------- site content edited with forms: career timeline, tools, hero box, Cue ----------
const CHIP_KEYS = ['exp', 'skills', 'avail', 'work', 'edu', 'contact', 'services', 'cv', 'lang', 'where', 'waHire', 'waCv', 'mail', 'form', 'portfolio', 'about'];
const ymOk = (x) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(String(x || '')) ? String(x) : '');
const str = (x, n) => clean(x, n);
const arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []);
const svgOk = (x) => (typeof x === 'string' && x.length < 5000 && /^<svg[\s>]/.test(x) && !/<script|\son\w+\s*=|javascript:|<foreignObject/i.test(x) ? x : '');
const iconOk = (x) => (IMAGE_PATH_RE.test(String(x || '').trim()) ? String(x).trim() : '');
const FONTS = ['Plus Jakarta Sans', 'Inter', 'Poppins', 'Montserrat', 'Outfit', 'Sora', 'Manrope', 'DM Sans', 'Space Grotesk', 'Urbanist', 'Lexend', 'Raleway', 'Work Sans', 'Rubik', 'Nunito Sans', 'Playfair Display'];
const SEO_PAGES = ['/', '/portfolio/', '/about-me/', '/contact/'];
const emailOk = (x) => (/^[^\s@"<>]+@[^\s@"<>]+\.[a-z]{2,}$/i.test(String(x || '').trim()) ? String(x).trim() : '');
const webOk = (x) => (/^https:\/\/[^\s"<>]+$/i.test(String(x || '').trim()) ? String(x).trim() : '');
const hexOk = (x, d) => (/^#[0-9a-f]{6}$/i.test(String(x || '')) ? String(x).toUpperCase() : d);
const CONTENT = {
  showreel: (d) => {
    const yt = str(d.youtube, 300), video = /^\/videos\/[\w.-]+\.(mp4|webm)$/i.test(String(d.video || '')) ? d.video : '';
    const source = d.source === 'upload' ? 'upload' : 'youtube';
    if (d.enabled === true && source === 'youtube' && !/(youtube\.com|youtu\.be)\//i.test(yt)) throw new Error('Paste a YouTube link for the showreel, or switch it off.');
    if (d.enabled === true && source === 'upload' && !video) throw new Error('Upload the showreel video, or switch it off.');
    return { enabled: d.enabled === true, source, youtube: yt, video, cover: iconOk(d.cover), title: str(d.title, 80), subtitle: str(d.subtitle, 200), hero_button: d.hero_button !== false };
  },
  settings: (d) => {
    const c = d.contact || {}, t = d.theme || {}, k = d.construction || {}, b = d.brand || {}, seo = d.seo || {};
    const email = emailOk(c.email);
    if (!email) throw new Error('Enter a valid email address in Contact details.');
    const menu = arr(d.menu, 8).map((m) => ({ label: str(m.label, 30), url: String(m.url || '').trim().slice(0, 300) })).filter((m) => m.label && /^(\/[^\s"<>]*|https?:\/\/[^\s"<>]+|#[\w-]*|mailto:[^\s"<>]+)$/i.test(m.url));
    if (!menu.length) throw new Error('The menu needs at least one link.');
    const pages = {};
    for (const p of SEO_PAGES) { const x = (seo.pages || {})[p] || {}; pages[p] = { title: str(x.title, 120), description: str(x.description, 300) }; }
    return {
      contact: { email, phones: arr(c.phones, 2).map((p) => str(p, 30)), whatsapp: str(c.whatsapp, 24), location: str(c.location, 80), linkedin: webOk(c.linkedin), instagram: webOk(c.instagram), youtube: webOk(c.youtube) },
      form_email: emailOk(d.form_email) || email,
      menu,
      seo: { pages, image: iconOk(seo.image) },
      theme: { navy: hexOk(t.navy, '#163B58'), navy_deep: hexOk(t.navy_deep, '#0F2C43'), navy_soft: hexOk(t.navy_soft, '#24506F'), gold: hexOk(t.gold, '#F2AB01'), paper: hexOk(t.paper, '#F5F5F5'), text: hexOk(t.text, '#333333'), font_display: FONTS.includes(t.font_display) ? t.font_display : 'Plus Jakarta Sans', font_body: FONTS.includes(t.font_body) ? t.font_body : 'Inter' },
      construction: { tag: str(k.tag, 40), title: str(k.title, 120), message: str(k.message, 400), buttons: k.buttons !== false },
      brand: { icon: iconOk(b.icon), icon32: iconOk(b.icon32), icon180: iconOk(b.icon180), icon192: iconOk(b.icon192), photo: iconOk(b.photo) },
    };
  },
  career: (d) => {
    const jobs = arr(d.jobs, 20).map((j) => ({
      role: str(j.role, 120), company: str(j.company, 160), short: str(j.short, 60), start: ymOk(j.start), end: ymOk(j.end),
      summary: str(j.summary, 600), tags: arr(j.tags, 8).map((t) => str(t, 40)).filter(Boolean),
      colour: ['soft', 'paper', 'gold', 'edu'].includes(j.colour) ? j.colour : 'soft', design: j.design === true,
    })).filter((j) => j.role && j.start);
    const education = arr(d.education, 10).map((e) => ({ course: str(e.course, 120), short: str(e.short, 8), school: str(e.school, 160), start: ymOk(e.start), end: ymOk(e.end) })).filter((e) => e.course && e.start);
    if (jobs.some((j) => j.end && j.end < j.start) || education.some((e) => e.end && e.end < e.start)) throw new Error('An end date is before its start date.');
    return { jobs, education };
  },
  tools: (d) => ({
    tools: arr(d.tools, 40).map((t) => ({ name: str(t.name, 60), level: str(t.level, 40), icon: iconOk(t.icon) })).filter((t) => t.name),
    ai: arr(d.ai, 40).map((t) => ({ name: str(t.name, 60), note: str(t.note, 80), icon: iconOk(t.icon), svg: svgOk(t.svg) })).filter((t) => t.name),
  }),
  hero: (d) => {
    const words = arr(d.words, 12).map((w) => str(w, 60)).filter(Boolean);
    if (!words.length) throw new Error('Add at least one rolling word.');
    const num = (x, lo, hi) => Math.max(lo, Math.min(hi, Math.round(+x || 0)));
    return { words, tracks: [0, 1, 2].map((i) => arr((d.tracks || [])[i], 4).map((c) => ({ label: str(c.label, 40), start: num(c.start, 0, 96), length: num(c.length, 4, 100) })).filter((c) => c.label)) };
  },
  cue: (d) => {
    const seen = new Set();
    const answers = arr(d.answers, 60).map((a, i) => {
      let id = String(a.id || '').toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 40) || `faq-${i + 1}`;
      while (seen.has(id)) id += '-2';
      seen.add(id);
      return { id, title: str(a.title, 80), keys: arr(a.keys, 60).map((k) => str(k, 60).toLowerCase()).filter(Boolean), html: cleanRich(a.html), chips: arr(a.chips, 8).filter((c) => CHIP_KEYS.includes(c)) };
    }).filter((a) => a.html);
    if (!answers.some((a) => a.id === 'fallback')) throw new Error('The answer for “When Cue has no answer” is missing.');
    return { welcome: cleanRich(d.welcome), welcome_chips: arr(d.welcome_chips, 8).filter((c) => CHIP_KEYS.includes(c)), answers };
  },
};
async function siteContent(request, env, method) {
  const api = gh(env), q = new URL(request.url).searchParams;
  const name = method === 'GET' ? q.get('name') : null;
  if (method === 'GET') {
    if (!CONTENT[name]) return fail(404, 'Unknown section.');
    const r = await api.call('GET', `/repos/${api.repo}/contents/content/${name}.json?ref=${api.branch}`).catch(() => null);
    return json({ data: r ? JSON.parse(fromB64(r.content)) : null });
  }
  const body = await request.json().catch(() => ({}));
  if (!CONTENT[body.name]) return fail(404, 'Unknown section.');
  let data;
  try { data = CONTENT[body.name](body.data || {}); } catch (e) { return fail(400, e.message); }
  const text = JSON.stringify(data, null, 2) + '\n', changes = [{ path: `content/${body.name}.json`, content: text }];
  for (const u of Array.isArray(body.uploads) ? body.uploads : []) {
    if (u && (IMAGE_PATH_RE.test(u.path) || /^\/videos\/[\w.-]+\.(mp4|webm)$/i.test(u.path)) && /^[0-9a-f]{40}$/.test(u.sha) && text.includes(u.path)) changes.push({ path: u.path.replace(/^\//, ''), sha: u.sha });
  }
  const label = { showreel: 'showreel', settings: 'site settings', career: 'career timeline', tools: 'tools', hero: 'hero timeline box', cue: 'Cue’s answers' }[body.name];
  await api.commit(`Update ${label} (via website admin)`, changes);
  return json({ ok: true, data });
}

// ---------- code editor: every text file in src/ and content/ (not the admin's own engine) ----------
const CODE_RE = /^(src|content)\/(?!.*\.\.)[\w@ .()+\/-]+\.(html|css|js|mjs|json|md|txt|svg|xml|webmanifest)$/i;
const CODE_LOCKED = /^src\/(assets\/(pdfjs|page-flip)\/|admin\/restore\/)/; // libraries, and the restore page that must always work
const codeOk = (p) => CODE_RE.test(p) && !CODE_LOCKED.test(p);
async function codeFiles(request, env, method, route) {
  const api = gh(env), q = new URL(request.url).searchParams;
  if (route === 'files') {
    const t = await api.call('GET', `/repos/${api.repo}/git/trees/${api.branch}?recursive=1`);
    return json({ files: (t.tree || []).filter((x) => x.type === 'blob' && codeOk(x.path)).map((x) => ({ path: x.path, size: x.size })) });
  }
  if (route === 'file-history') {
    const p = q.get('path') || '';
    if (!CODE_RE.test(p)) return fail(400, 'That file can’t be opened here.');
    const list = await api.call('GET', `/repos/${api.repo}/commits?path=${encodeURIComponent(p)}&sha=${api.branch}&per_page=20`).catch(() => []);
    return json({ versions: (Array.isArray(list) ? list : []).map((c) => ({ ref: c.sha, date: c.commit.committer.date, message: c.commit.message.split('\n')[0] })) });
  }
  // route === 'file'
  if (method === 'GET') {
    const p = q.get('path') || '', ref = q.get('ref') || api.branch;
    if (!CODE_RE.test(p) || !/^[\w.\/-]+$/.test(ref)) return fail(400, 'That file can’t be opened here.');
    const r = await api.call('GET', `/repos/${api.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}?ref=${encodeURIComponent(ref)}`).catch(() => null);
    if (!r) return fail(404, 'That file wasn’t found in this version.');
    if (r.size > 1048576) return fail(413, 'That file is too big to edit here.');
    return json({ path: p, content: fromB64(r.content), sha: r.sha, locked: !codeOk(p) });
  }
  const body = await request.json().catch(() => ({}));
  const p = String(body.path || '');
  // the restore page may put back any editable file, or itself
  const restoring = body.restore === true && CODE_RE.test(p);
  if (!codeOk(p) && !restoring) return fail(403, 'That file is protected, so it can’t be changed here.');
  if (typeof body.content !== 'string' || body.content.length > 1048576) return fail(400, 'That file is too big.');
  if (/\.json$/i.test(p)) { try { JSON.parse(body.content); } catch (e) { return fail(400, 'That isn’t valid JSON: ' + e.message); } }
  if (body.sha) {
    const now = await api.call('GET', `/repos/${api.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}?ref=${api.branch}`).catch(() => null);
    if (now && now.sha !== body.sha) return fail(409, 'This file was changed somewhere else after you opened it. Copy your changes, reload, and try again.');
  }
  await api.commit(`${restoring ? 'Restore' : 'Edit'} ${p} (via website admin)`, [{ path: p, content: body.content }]);
  const after = await api.call('GET', `/repos/${api.repo}/contents/${p.split('/').map(encodeURIComponent).join('/')}?ref=${api.branch}`).catch(() => null);
  return json({ ok: true, sha: after ? after.sha : '' });
}

// ---------- full backup: the whole website as a ZIP, straight from GitHub ----------
async function backup(env) {
  const api = gh(env);
  const r = await fetch(`https://api.github.com/repos/${api.repo}/zipball/${api.branch}`, { headers: { Authorization: `Bearer ${env.GITHUB_TOKEN}`, 'User-Agent': 'pavithran-website-admin', Accept: 'application/vnd.github+json' } });
  if (!r.ok) return fail(502, 'GitHub didn’t send the backup. Try again in a minute.');
  const day = new Date().toISOString().slice(0, 10);
  return new Response(r.body, { headers: { 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="pavithran-website-backup-${day}.zip"`, 'Cache-Control': 'no-store' } });
}

// ---------- dashboard layout (which boxes show, and in what order), the same on every device ----------
async function dashLayout(request, env, method) {
  if (!env.VAULT) return json({ layout: null });
  if (method === 'POST') {
    const b = await request.json().catch(() => ({}));
    const ids = (x) => arr(x, 30).map((v) => String(v).replace(/[^a-z0-9-]/g, '').slice(0, 30)).filter(Boolean);
    await env.VAULT.put('admin:dash', JSON.stringify({ order: ids(b.order), hidden: ids(b.hidden) }));
  }
  return json({ layout: await env.VAULT.get('admin:dash', 'json').catch(() => null) });
}

// ---------- routes ----------
async function login(request, env) {
  const body = await request.json().catch(() => ({}));
  const okUser = await sameText(body.username || '', env.ADMIN_USER);
  const okPass = await sameText(body.password || '', env.ADMIN_PASSWORD);
  if (!(okUser && okPass)) {
    await new Promise((r) => setTimeout(r, 1200)); // slow down password guessing
    return fail(401, 'Wrong username or password.');
  }
  const token = await makeSession(env, env.ADMIN_USER);
  return json({ ok: true, user: env.ADMIN_USER }, 200, { 'Set-Cookie': cookie(token, SESSION_DAYS * 86400) });
}

async function listProjects(env) {
  const files = await gh(env).listProjects();
  const projects = files.map((f) => parseProjectFile(f.name, f.object.text))
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));
  return json({ projects });
}

async function uploadImage(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || typeof body.data !== 'string') return fail(400, 'No image received.');
  const ext = String(body.ext || '').toLowerCase().replace(/^\./, '');
  const isPdf = ext === 'pdf', isVideo = ext === 'mp4' || ext === 'webm';
  if (isVideo) { // the showreel file
    if (body.data.length * 0.75 > 20 * 1024 * 1024) return fail(413, 'That video is too large (over 20 MB). Export it smaller, or use a YouTube link.');
    if (!/^[A-Za-z0-9+/]+=*$/.test(body.data)) return fail(400, 'The file data is damaged. Please try again.');
    const vpath = `videos/${slugify(body.name || 'video').slice(0, 40) || 'video'}-${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}.${ext}`;
    return json({ path: '/' + vpath, sha: await gh(env).createBlob(body.data) });
  }
  if (!isPdf && !IMAGE_TYPES[ext]) return fail(400, 'Only JPG, PNG, WebP or GIF images, or PDF files, can be uploaded.');
  if (isPdf && !body.data.startsWith('JVBER')) return fail(400, 'That file is not a real PDF.'); // "%PDF" in base64
  if (isPdf && body.data.length * 0.75 > MAX_PDF_BYTES) return fail(413, 'That PDF is too large (over 10 MB).');
  if (!isPdf && body.data.length * 0.75 > MAX_IMAGE_BYTES) return fail(413, 'That image is too large (over 12 MB).');
  if (!isPdf && !/^[A-Za-z0-9+/]+=*$/.test(body.data)) return fail(400, 'The file data is damaged. Please try again.');
  const base = slugify(body.name || 'image').slice(0, 40) || 'image';
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  const rand = Math.random().toString(36).slice(2, 6);
  const path = `${isPdf ? PDFS_DIR : IMAGES_DIR}/${base}-${stamp}-${rand}.${ext === 'jpeg' ? 'jpg' : ext}`;
  const sha = await gh(env).createBlob(body.data);
  return json({ path: '/' + path, sha });
}

async function saveProject(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || !body.project) return fail(400, 'Nothing to save.');
  const project = normaliseProject(body.project);
  if (!project.title) return fail(400, 'Please give the project a title.');
  const pdfFiles = (project.pdfs || []).flatMap((x) => [x.file, x.thumb]);
  if (!project.images.length && !project.youtube.length && !pdfFiles.length) return fail(400, 'Add at least one image, PDF or YouTube link.');
  return store(env, body, project, project.images.concat(project.cover, pdfFiles, (project.story || []).map((x) => x.image).filter(Boolean)), 'project');
}

async function saveRedesign(request, env) {
  const body = await request.json().catch(() => null);
  if (!body || !body.redesign) return fail(400, 'Nothing to save.');
  const rd = normaliseRedesign(body.redesign);
  if (!rd.title) return fail(400, 'Please give the redesign a name.');
  if (!rd.kind) return fail(400, 'Choose whether it is a poster, flyer, bi-fold or tri-fold.');
  if (!sideFiles(rd.before).length) return fail(400, 'Add the original design under Before.');
  if (!sideFiles(rd.after).length) return fail(400, 'Add your redesign under After.');
  return store(env, body, rd, [...sideFiles(rd.before), ...sideFiles(rd.after)], 'redesign');
}

// Save a project or a redesign, with its new uploads, as one commit. "files" = every file it uses.
async function store(env, body, project, files, what) {
  // New files uploaded in this session: [{path: "/images/x.jpg", sha}]
  const uploads = (Array.isArray(body.uploads) ? body.uploads : [])
    .filter((u) => u && (IMAGE_PATH_RE.test(u.path) || PDF_PATH_RE.test(u.path)) && /^[0-9a-f]{40}$/.test(u.sha) && files.includes(u.path));

  const api = gh(env);
  const saved = await api.listProjects();
  const existing = saved.map((f) => f.name.replace(/\.json$/, ''));
  let slug = body.slug ? String(body.slug) : '';
  const isNew = !slug;
  if (isNew) {
    const base = slugify(project.title) || 'project';
    slug = base;
    for (let n = 2; existing.includes(slug); n++) slug = `${base}-${n}`;
  } else if (!SLUG_RE.test(slug) || !existing.includes(slug)) {
    return fail(404, `That ${what} no longer exists. Reload the page and try again.`);
  } else if (parseProjectFile(`${slug}.json`, saved.find((f) => f.name === `${slug}.json`).object.text).redesign !== (what === 'redesign')) {
    return fail(409, 'This page is out of date. Reload it and try again.');
  }

  const changes = uploads.map((u) => ({ path: u.path.slice(1), sha: u.sha }));
  changes.push({ path: `${PROJECTS_DIR}/${slug}.json`, content: JSON.stringify(project, null, 2) + '\n' });
  await api.commit(`${isNew ? 'Add' : 'Update'} ${what} "${project.title}" (via website admin)`, changes);
  return json({ ok: true, slug, url: `/work/${slug}/` });
}

async function deleteProject(request, env) {
  const body = await request.json().catch(() => ({}));
  const slug = String(body.slug || '');
  if (!SLUG_RE.test(slug)) return fail(400, 'Unknown project.');
  const api = gh(env);
  const files = await api.listProjects();
  const file = files.find((f) => f.name === `${slug}.json`);
  if (!file) return fail(404, 'That project was already deleted.');
  const title = parseProjectFile(file.name, file.object.text).title;
  await api.commit(`Delete "${title}" (via website admin)`, [{ path: `${PROJECTS_DIR}/${slug}.json`, delete: true }]);
  return json({ ok: true });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  const route = (Array.isArray(params.path) ? params.path : [params.path]).filter(Boolean).join('/');
  const method = request.method;

  if (!env.ADMIN_USER || !env.ADMIN_PASSWORD || !env.GITHUB_TOKEN) {
    return fail(503, 'The admin page is not set up yet: ADMIN_USER, ADMIN_PASSWORD and GITHUB_TOKEN must be added in Cloudflare.');
  }

  // Requests that change something must come from this site (blocks cross-site form tricks).
  if (method !== 'GET') {
    const origin = request.headers.get('Origin');
    if (origin && origin !== new URL(request.url).origin) return fail(403, 'Blocked.');
  }

  try {
    if (route === 'login' && method === 'POST') return await login(request, env);
    if (route === 'logout' && method === 'POST') return json({ ok: true }, 200, { 'Set-Cookie': cookie('', 0) });

    const session = await readSession(env, request);
    if (!session) return fail(401, 'Please log in.');

    if (route === 'me' && method === 'GET') return json({ user: session.u });
    if (route === 'projects' && method === 'GET') return await listProjects(env);
    if (route === 'upload' && method === 'POST') return await uploadImage(request, env);
    if (route === 'save' && method === 'POST') return await saveProject(request, env);
    if (route === 'save-redesign' && method === 'POST') return await saveRedesign(request, env);
    if (route === 'visits' && method === 'GET') return await visits(request, env);
    if (route === 'site') {
      // "Under construction", read by functions/_middleware.js: "on", "off", or "off-until:<time>"
      if (!env.VAULT) return fail(500, 'Storage (VAULT) is not connected.');
      if (method === 'POST') {
        const b = await request.json().catch(() => ({}));
        const until = parseInt(b.until, 10);
        if (b.mode === 'until' && !(until > Date.now() + 60000 && until < Date.now() + 366 * 864e5)) return fail(400, 'Pick a time in the future (up to a year).');
        await env.VAULT.put('site:construction', b.mode === 'off' ? 'off' : b.mode === 'until' ? `off-until:${until}` : 'on');
      }
      const v = (await env.VAULT.get('site:construction')) || 'on';
      const until = /^off-until:\d+$/.test(v) ? +v.slice(10) : 0;
      return json({ construction: v === 'on' || (until > 0 && until <= Date.now()), until: until > Date.now() ? until : 0 });
    }
    if (route === 'cv') return await cv(request, env, method);
    if (route === 'site-edit') return await siteEdit(request, env, method);
    if (route === 'content') return await siteContent(request, env, method);
    if (route === 'files' || route === 'file' || route === 'file-history') return await codeFiles(request, env, method, route);
    if (route === 'dash-layout') return await dashLayout(request, env, method);
    if (route === 'backup' && method === 'GET') return await backup(env);
    if (route === 'preview' && method === 'POST') {
      // "Unlock this browser": the same signed pass the secret unlock gives (see functions/_middleware.js)
      const b = await request.json().catch(() => ({}));
      if (!b.on) return json({ ok: true }, 200, { 'Set-Cookie': 'pv_preview=; Path=/; Max-Age=0' });
      const exp = Date.now() + 30 * 864e5;
      const k = await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode(`pv-preview|${env.ADMIN_PASSWORD}`)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const sig = [...new Uint8Array(await crypto.subtle.sign('HMAC', k, enc.encode(String(exp))))].map((x) => x.toString(16).padStart(2, '0')).join('');
      return json({ ok: true }, 200, { 'Set-Cookie': `pv_preview=${exp}.${sig}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${30 * 86400}` });
    }
    if (route === 'delete' && method === 'POST') return await deleteProject(request, env);
    if (route === 'testimonials' && method === 'GET') return await getTestimonials(env);
    if (route === 'testimonials' && method === 'POST') return await saveTestimonials(request, env);
    if (route === 'submissions' && method === 'GET') return await listSubmissions(env);
    if (route === 'submissions-dismiss' && method === 'POST') return await dismissSubmissions(request, env);
    return fail(404, 'Not found.');
  } catch (e) {
    const msg = String(e && e.message || e);
    if (/GitHub 401|Bad credentials/i.test(msg)) return fail(502, 'GitHub rejected the access key (GITHUB_TOKEN). It may have expired — create a new one and update it in Cloudflare.');
    if (/GitHub 403|GitHub 404|Resource not accessible/i.test(msg)) return fail(502, 'The GitHub access key cannot write to the Pavithran repo. Check it has "Contents: Read and write" for that repo.');
    return fail(500, 'Something went wrong: ' + msg);
  }
}
