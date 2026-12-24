// Builds the website into dist/ from:
//   src/               page templates, styles and scripts
//   images/            every image (the dashboard uploads here)
//   content/projects/  one .json file per project (the dashboard writes these)
// Cloudflare Pages runs this on every change:  build command "node build.js", output "dist".

const fs = require('fs');
const path = require('path');

const ROOT = __dirname;
const SRC = path.join(ROOT, 'src');
const OUT = path.join(ROOT, 'dist');
const PROJECTS = path.join(ROOT, 'content', 'projects');
const TESTIMONIALS = path.join(ROOT, 'content', 'testimonials.json');

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const slugify = (s) => String(s).toLowerCase()
  .replace(/\.json$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'project';

// Images can be saved as "/images/a.jpg", "images/a.jpg" or {image: "..."}; make them all "/images/a.jpg".
const imgPath = (v) => {
  if (v && typeof v === 'object') v = v.image || v.src || v.path || '';
  v = String(v || '').trim();
  if (!v) return '';
  if (/^https?:\/\//.test(v)) return v;
  return '/' + v.replace(/^\/+/, '');
};
const asList = (v) => (Array.isArray(v) ? v : v ? [v] : []).map(imgPath).filter(Boolean);

// Pull the video id out of any YouTube link (watch, youtu.be, shorts, embed).
const youtubeId = (url) => {
  const m = String(url || '').match(/(?:youtu\.be\/|youtube\.com\/(?:watch\?(?:.*&)?v=|shorts\/|embed\/|live\/))([A-Za-z0-9_-]{6,})/);
  return m ? m[1] : '';
};

// Width / height of a picture in images/ (0 if it can't be read), so frames can match the artwork.
const ratioCache = new Map();
function ratioOf(src) {
  if (ratioCache.has(src)) return ratioCache.get(src);
  let r = 0;
  try {
    const b = fs.readFileSync(path.join(ROOT, src));
    if (b.readUInt32BE(0) === 0x89504e47) r = b.readUInt32BE(16) / b.readUInt32BE(20); // PNG
    else if (b.toString('latin1', 0, 3) === 'GIF') r = b.readUInt16LE(6) / b.readUInt16LE(8);
    else if (b.toString('latin1', 8, 12) === 'WEBP') {
      const t = b.toString('latin1', 12, 16);
      if (t === 'VP8X') r = (b.readUIntLE(24, 3) + 1) / (b.readUIntLE(27, 3) + 1);
      else if (t === 'VP8 ') r = (b.readUInt16LE(26) & 0x3fff) / (b.readUInt16LE(28) & 0x3fff);
      else if (t === 'VP8L') { const n = b.readUInt32LE(21); r = ((n & 0x3fff) + 1) / (((n >> 14) & 0x3fff) + 1); }
    } else if (b.readUInt16BE(0) === 0xffd8) { // JPEG: walk to the size marker, minding photos stored sideways
      let turned = false;
      for (let i = 2; i + 9 < b.length;) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        const len = b.readUInt16BE(i + 2);
        if (m === 0xe1 && b.toString('latin1', i + 4, i + 8) === 'Exif') {
          const t = i + 10, le = b.toString('latin1', t, t + 2) === 'II';
          const u16 = (o) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o)), u32 = (o) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
          const d = t + u32(t + 4);
          for (let k = 0; k < u16(d); k++) if (u16(d + 2 + k * 12) === 0x0112) turned = u16(d + 10 + k * 12) >= 5;
        }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
          const h = b.readUInt16BE(i + 5), w = b.readUInt16BE(i + 7);
          r = turned ? h / w : w / h; break;
        }
        i += 2 + len;
      }
    }
  } catch (e) { r = 0; }
  if (!Number.isFinite(r)) r = 0;
  ratioCache.set(src, r);
  return r;
}

const paragraphs = (text) => String(text || '').split(/\n\s*\n/)
  .map((p) => p.trim()).filter(Boolean)
  .map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('\n');

function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const a = path.join(from, e.name), b = path.join(to, e.name);
    e.isDirectory() ? copyDir(a, b) : fs.copyFileSync(a, b);
  }
}

// ---------- read projects ----------
const problems = [];
const RD_KINDS = { poster: 'Poster', flyer: 'Flyer', bifold: 'Bi-fold Brochure', trifold: 'Tri-fold Brochure' };
const rdSide = (x) => {
  x = x && typeof x === 'object' ? x : {};
  const file = x.pdf && '/' + String(x.pdf.file || '').trim().replace(/^\/+/, '');
  return {
    images: asList(x.images),
    pdf: file && /^\/pdfs\/[A-Za-z0-9._-]+\.pdf$/i.test(file) ? { file, thumb: imgPath(x.pdf.thumb), pages: Math.max(0, parseInt(x.pdf.pages, 10) || 0) } : null,
  };
};
const projects = (fs.existsSync(PROJECTS) ? fs.readdirSync(PROJECTS) : [])
  .filter((f) => f.endsWith('.json'))
  .map((f) => {
    let d;
    try { d = JSON.parse(fs.readFileSync(path.join(PROJECTS, f), 'utf8')); }
    catch (e) { problems.push(`${f}: not valid JSON (${e.message}) - skipped`); return null; }
    if (!d || d.draft === true) return null;
    // "hidden": uploads switched off in the admin - kept in the file, left off the website
    const hiddenRaw = (Array.isArray(d.hidden) ? d.hidden : []).map((h) => String(h || '').trim()).filter(Boolean);
    const hidden = new Set([...hiddenRaw, ...hiddenRaw.map(imgPath), ...hiddenRaw.map((h) => youtubeId(h)).filter(Boolean)]);
    const images = asList(d.images).filter((src) => !hidden.has(src));
    // "youtube" can be one link or a list of links
    const links = (Array.isArray(d.youtube) ? d.youtube : [d.youtube])
      .map((v) => String(v && typeof v === 'object' ? (v.link || v.url || '') : (v || '')))
      .filter((l) => !hidden.has(l.trim()) && !hidden.has(youtubeId(l)));
    const vids = [];
    for (const l of links) {
      const id = youtubeId(l);
      if (!id) continue;
      if (vids.some((v) => v.id === id)) { problems.push(`${f}: the same YouTube video is listed twice (${id}) - shown once`); continue; }
      vids.push({ id, short: /\/shorts\//i.test(l) });
    }
    const yts = vids.map((v) => v.id);
    // Unsolicited Redesign: { redesign: true, kind: "poster|flyer|bifold|trifold", before: side, after: side }
    // where a side is { images: [...], pdf: { file, thumb, pages } or null }.
    // "before" is someone else's original design, so it is only ever shown next to the redesign.
    const redesign = d.redesign === true;
    const kind = RD_KINDS[d.kind] ? d.kind : d.kind === 'brochure' ? 'bifold' : 'poster';
    const sides = redesign ? { before: rdSide(d.before), after: rdSide(d.after) } : null;
    const before = sides ? sides.before.images[0] || (sides.before.pdf && sides.before.pdf.thumb) || '' : '';
    const own = sides ? sides.after.images : images;
    // PDFs: each gets its own viewer page. [{file: "/pdfs/a.pdf", title, thumb: "/images/a.jpg", pages}]
    const pdfs = (Array.isArray(d.pdfs) ? d.pdfs : [])
      .map((x) => (typeof x === 'string' ? { file: x } : x || {}))
      .map((x) => ({ file: '/' + String(x.file || '').trim().replace(/^\/+/, ''), title: String(x.title || '').trim(), thumb: imgPath(x.thumb), pages: Math.max(0, parseInt(x.pages, 10) || 0), trifold: x.trifold === true }))
      .filter((x) => /^\/pdfs\/[A-Za-z0-9._-]+\.pdf$/i.test(x.file));
    // Flyers and brochures open in the same page-turning viewer as the portfolio work: the redesign first, then the original
    if (sides) for (const key of ['after', 'before']) {
      const x = sides[key], title = key === 'after' ? 'My redesign' : 'The original';
      if (x.pdf) pdfs.push({ ...x.pdf, title, side: key, trifold: kind === 'trifold', bifold: kind === 'bifold' });
      else if (kind !== 'poster' && x.images.length) pdfs.push({ imgs: x.images, title, side: key, trifold: kind === 'trifold', bifold: kind === 'bifold', thumb: x.images[0], pages: x.images.length });
    }
    // Booklets: photos of this project picked in the admin page to open like one PDF. [{title, pages: ["/images/a.jpg"], also}]
    // Their photos leave the project's picture wall, unless "also" is on.
    const inBook = new Set();
    for (const b of Array.isArray(d.booklets) ? d.booklets : []) {
      const imgs = asList(b && b.pages).filter((src, i, a) => own.includes(src) && a.indexOf(src) === i);
      if (!imgs.length) continue;
      pdfs.push({ imgs, trifold: b.trifold === true, title: String(b.title || '').trim(), thumb: imgs[0], pages: imgs.length });
      if (b.also !== true) imgs.forEach((src) => inBook.add(src));
    }
    const pickedCover = sides ? own[0] || (sides.after.pdf && sides.after.pdf.thumb) || '' : hidden.has(imgPath(d.cover)) ? '' : imgPath(d.cover);
    const cover = pickedCover || own[0] || (yts[0] ? `https://i.ytimg.com/vi/${yts[0]}/hqdefault.jpg` : '') || (pdfs.find((x) => x.thumb) || {}).thumb || before;
    return {
      slug: slugify(f),
      title: String(d.title || slugify(f).replace(/-/g, ' ')).trim(),
      // "category" is the main one; "categories" can add more (the project then shows up under each)
      ...(() => {
        const list = (redesign ? [RD_KINDS[kind]] : [d.category, ...(Array.isArray(d.categories) ? d.categories : [])])
          .map((c) => String(c || '').trim()).filter(Boolean)
          .filter((c, i, a) => a.findIndex((x) => x.toLowerCase() === c.toLowerCase()) === i);
        return { category: list[0] || '', categories: list };
      })(),
      date: String(d.date || ''),
      home: d.show_on_home !== false,
      description: String(d.description || ''),
      // software used on this project (e.g. "Adobe Photoshop"), shown on its page
      software: (Array.isArray(d.software) ? d.software : [d.software])
        .map((x) => String(x || '').trim()).filter(Boolean)
        .filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i),
      cover, images: own, yts, vids, pdfs, inBook,
      // "Making of": the steps behind the project, shown on its page as a scrolling story
      story: redesign ? [] : (Array.isArray(d.story) ? d.story : []).map((x) => ({
        title: String((x && x.title) || '').trim(), text: String((x && x.text) || '').trim(), image: imgPath(x && x.image),
      })).filter((x) => x.title || x.text || x.image).slice(0, 12),
      redesign, before, kind, sides,
      seenAt: redesign ? String(d.seen_at || '').trim() : '',
      changes: redesign ? String(d.changes || '').split(/\n/).map((x) => x.replace(/^\s*[-•*\d.)]+\s*/, '').trim()).filter(Boolean) : [],
      // every upload switched off: nothing to show, so the project is left off the site
      everythingOff: !own.length && !vids.length && !pdfs.length && !before && hiddenRaw.length > 0,
      // every single piece of work in this project, videos first
      pieces: [
        ...vids.map((v) => ({ kind: 'video', id: v.id, short: v.short })),
        ...own.map((src) => ({ kind: 'image', src })),
      ],
    };
  })
  .filter((p) => p && !p.everythingOff)
  .sort((a, b) => (b.date || '').localeCompare(a.date || '') || a.title.localeCompare(b.title));

// ---------- pieces of HTML ----------
const catSlug = (c) => slugify(c || 'other');
const swSlug = (s) => slugify(String(s || '').replace(/^adobe\s+/i, ''));
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const ytThumb = (id) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
// Shorts have a proper vertical thumbnail (oar2); fall back to the normal one if it is missing.
const thumbImg = (pc, alt, extra = '') => pc.kind === 'video'
  ? `<img src="${pc.short ? `https://i.ytimg.com/vi/${pc.id}/oar2.jpg` : ytThumb(pc.id)}"${pc.short ? ` onerror="this.onerror=null;this.src='${ytThumb(pc.id)}'"` : ''} alt="${esc(alt)}" loading="lazy" decoding="async"${extra}>`
  : `<img src="${esc(pc.src)}" alt="${esc(alt)}" loading="lazy" decoding="async"${extra}>`;
const counts = (p) => {
  if (p.redesign) return 'Before and after';
  const v = p.pieces.filter((x) => x.kind === 'video').length, i = p.pieces.length - v;
  return [v ? plural(v, 'video', 'videos') : '', i ? plural(i, 'design', 'designs') : '', p.pdfs.length ? plural(p.pdfs.length, 'PDF', 'PDFs') : ''].filter(Boolean).join(' · ');
};

// One playable/viewable tile. Opens in the on-page player (main.js); without JavaScript it is a normal link.
const piece = (p, pc, n, cls = '') => {
  const shape = pc.kind === 'image' ? 'img' : pc.short ? 'v' : 'h';
  const label = `${p.title} — ${pc.kind === 'video' ? 'video' : 'design'} ${n + 1}`;
  const href = pc.kind === 'video' ? (pc.short ? `https://www.youtube.com/shorts/${pc.id}` : `https://www.youtube.com/watch?v=${pc.id}`) : pc.src;
  const data = pc.kind === 'video' ? `data-yt="${pc.id}"${pc.short ? ' data-short' : ''}` : `data-img="${esc(pc.src)}"`;
  return `<a class="piece piece--${shape}${cls ? ' ' + cls : ''} reveal" href="${esc(href)}" ${data} data-title="${esc(p.title)}" data-project="/work/${p.slug}/" data-cats="${p.categories.map(catSlug).join(' ')}" data-sw="${p.software.map(swSlug).join(' ')}" target="_blank" rel="noopener" aria-label="${esc(pc.kind === 'video' ? 'Play ' : 'View ')}${esc(label)}">
		${thumbImg(pc, label)}
		${pc.kind === 'video' ? '<span class="piece-play" aria-hidden="true"></span>' : '<span class="piece-zoom" aria-hidden="true"></span>'}
		<span class="piece-info"><span class="piece-cat">${esc(p.category || (pc.kind === 'video' ? 'Video' : 'Design'))}</span><span class="piece-title">${esc(p.title)}</span></span>
	</a>`;
};

// All pieces, newest project first, mixed so neighbouring tiles come from different projects.
const mixPieces = (list, max = Infinity) => {
  const queues = list.map((p) => p.pieces.map((pc, n) => ({ p, pc, n })));
  const out = [];
  while (out.length < max && queues.some((q) => q.length)) for (const q of queues) if (q.length && out.length < max) out.push(q.shift());
  return out;
};

// Little icons for the counts under each card (a stats row, like on Behance)
const ICON_IMG = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><circle cx="5.5" cy="6.5" r="1.3" fill="currentColor"/><path d="M2.5 12l3.5-3.5 2.5 2.5 2-2 3 3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const ICON_VID = '<svg viewBox="0 0 16 16" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M6.5 5.6v4.8L10.4 8z" fill="currentColor"/></svg>';
const ICON_PDF = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 1.8h5.2L12.8 5.4v8.8H4z M9 1.8v3.8h3.8" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>';
const statIcons = (p) => {
  if (p.redesign) return '';
  const v = p.pieces.filter((x) => x.kind === 'video').length, i = p.pieces.length - v;
  return [i ? `<span title="${plural(i, 'design', 'designs')}">${ICON_IMG}${i}</span>` : '', v ? `<span title="${plural(v, 'video', 'videos')}">${ICON_VID}${v}</span>` : '', p.pdfs.length ? `<span title="${plural(p.pdfs.length, 'PDF', 'PDFs')}">${ICON_PDF}${p.pdfs.length}</span>` : ''].join('');
};

// Every card has the same 4:5 frame. Artwork of another shape is shown whole, on a soft blurred copy of itself.
const CARD_RATIO = 4 / 5;
const cardImg = (p) => {
  const r = ratioOf(p.cover);
  const fits = p.redesign || (r && Math.abs(r / CARD_RATIO - 1) < 0.03);
  return `${fits ? '' : `<img class="card-blur" src="${esc(p.cover)}" alt="" aria-hidden="true" loading="lazy" decoding="async">`}<img class="card-img${fits ? '' : ' card-img--whole'}" src="${esc(p.cover)}" alt="${esc(p.title)}" loading="lazy" decoding="async">`;
};

const card = (p) => `<a class="card${p.redesign ? ' card--rd' : ''} reveal" href="/work/${p.slug}/" data-cats="${p.categories.map(catSlug).join(' ')}" data-sw="${p.software.map(swSlug).join(' ')}"${p.category ? ` data-main="${esc(p.category)}"` : ''}>
	<div class="card-media">
		${p.cover ? cardImg(p) : `<span class="card-ph" aria-hidden="true">${esc(p.title.charAt(0))}</span>`}
		${p.redesign && p.before ? `<img class="card-before" src="${esc(p.before)}" alt="" loading="lazy" decoding="async"><span class="card-split" aria-hidden="true"><i class="is-b">Before</i><i class="is-a">After</i><span class="card-knob"></span></span>` : ''}
		${p.redesign ? '<span class="card-badge">Redesign</span>' : ''}
		<span class="card-hover" aria-hidden="true"><span class="card-view">${p.redesign ? 'See the redesign' : 'View project'} &rarr;</span></span>
	</div>
	<div class="card-meta">
		<span class="card-title">${esc(p.title)}</span>
		<span class="card-sub"><span class="card-cat">${esc(p.category || (p.redesign ? 'Redesign' : 'Project'))}</span><span class="card-stats">${statIcons(p)}</span></span>
	</div>
</a>`;

const empty = `<div class="empty"><span class="eyebrow">Coming soon</span><p>New work is on its way.</p></div>`;
const emptyRd = `<div class="empty empty--rd"><span class="eyebrow">Coming soon</span><p>The first redesign is on its way.</p></div>`;

// The two collections on the Portfolio page: own work, and Unsolicited Redesigns
const work = projects.filter((p) => !p.redesign);
const redesigns = projects.filter((p) => p.redesign);

// Category buttons for one collection (each tab on the Portfolio page has its own)
const filterBar = (list, scope, label) => {
  const cs = [];
  for (const p of list) for (const c of p.categories) if (!cs.some((x) => catSlug(x) === catSlug(c))) cs.push(c);
  if (cs.length < 2) return '';
  const n = (c) => list.filter((p) => p.categories.some((x) => catSlug(x) === catSlug(c))).length;
  return `<ul class="filters" data-scope="${scope}" aria-label="${esc(label)}">
			<li><button type="button" data-filter="all" aria-pressed="true">All <span class="n">${list.length}</span></button></li>
${cs.map((c) => `			<li><button type="button" data-filter="${catSlug(c)}" aria-pressed="false">${esc(c)} <span class="n">${n(c)}</span></button></li>`).join('\n')}
		</ul>`;
};

// Icons for the software chips on project pages (anything else shows as a plain text chip).
const SOFTWARE_ICONS = {
  'adobe photoshop': '/images/photoshop-300x300.png',
  'adobe illustrator': '/images/illustrator-300x300.png',
  'adobe premiere pro': '/images/premiere-pro-300x300.png',
  'adobe after effects': '/images/after-effects-300x300.png',
};
// Editable in the admin page: career timeline, tools, AI tools, the hero's timeline box, and Cue's answers
const readJson = (name, fallback) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'content', name), 'utf8')); } catch { return fallback; } };
const CAREER = readJson('career.json', { jobs: [], education: [] });
const TOOLS = readJson('tools.json', { tools: [], ai: [] });
const HERO = readJson('hero.json', null);
const CUE = readJson('cue.json', null);
const SETTINGS = readJson('settings.json', null);
const REEL = readJson('showreel.json', null);
for (const t of TOOLS.tools) if (t.icon && t.name) SOFTWARE_ICONS[t.name.toLowerCase()] = t.icon;
const softwareList = (p) => p.software.length
  ? `<div class="project-tools"><span class="project-tools-lbl">Software used</span><ul>${p.software.map((s) => {
    const ic = SOFTWARE_ICONS[s.toLowerCase()];
    return `<li class="tool-chip">${ic ? `<img src="${ic}" alt="" width="24" height="24" loading="lazy" decoding="async">` : ''}<span>${esc(s)}</span></li>`;
  }).join('')}</ul></div>`
  : '';

// Software dock on the Portfolio page: filter the work by the app it was made in.
const SW_META = {
  'photoshop': { code: 'Ps', color: '#31A8FF' },
  'illustrator': { code: 'Ai', color: '#FF9A00' },
  'premiere-pro': { code: 'Pr', color: '#EA77FF' },
  'after-effects': { code: 'Ae', color: '#9999FF' },
};
const swAll = [];
for (const p of work) for (const s of p.software) if (!swAll.some((x) => swSlug(x) === swSlug(s))) swAll.push(s);
const swOrder = Object.keys(SW_META);
swAll.sort((a, b) => ((swOrder.indexOf(swSlug(a)) + 1) || 99) - ((swOrder.indexOf(swSlug(b)) + 1) || 99));
const dock = swAll.length
  ? `<div class="sw-dock-wrap">
			<div class="sw-dock" role="group" aria-label="Filter by software">
				<span class="sw-dock-lbl">Made in</span>
${swAll.map((s) => {
    const k = swSlug(s), m = SW_META[k] || { code: s.replace(/^adobe\s+/i, '').slice(0, 2), color: '#F2AB01' };
    const n = work.filter((p) => p.software.some((x) => swSlug(x) === k)).length;
    const ic = SOFTWARE_ICONS[s.toLowerCase()];
    return `				<button type="button" class="sw-app" data-sw-filter="${k}" data-sw-name="${esc(s.replace(/^adobe\s+/i, ''))}" data-n="${n}" aria-pressed="false" style="--app:${m.color}">
					<span class="sw-app-ic">${ic ? `<img src="${ic}" alt="" width="56" height="56">` : `<b>${esc(m.code)}</b>`}</span>
					<span class="sw-app-tip">${esc(s)} <i>${n}</i></span>
					<span class="sw-app-dot" aria-hidden="true"></span>
					<span class="screen-reader-text">${esc(s)}, ${plural(n, 'project', 'projects')}</span>
				</button>`;
  }).join('\n')}
			</div>
			<p class="sw-status" aria-live="polite"><span class="sw-status-txt">Tap an app to see the work made in it</span></p>
		</div>`
  : '';

const ROLE = 'Graphic Designer &amp; Motion Graphics Video Editor';
const AVATAR = '/images/21515369481-1024x1024.jpg';
const longDate = (d) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
  if (!m) return '';
  return `${+m[3]} ${['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1]} ${m[1]}`;
};

// Before / After comparison for an Unsolicited Redesign (drag the handle, or use the arrow keys)
const compare = (p, before, after, n = 0) => {
  if (!before || !after) return '';
  const r = ratioOf(after), of = n ? `, page ${n + 1}` : '';
  return `<div class="rd-compare" style="--pos:50%${r ? `;--r:${r.toFixed(4)}` : ''}">
				<img class="rd-after" src="${esc(after)}" alt="${esc(p.title)} — my redesign${of}" loading="${n ? 'lazy' : 'eager'}">
				<img class="rd-before" src="${esc(before)}" alt="${esc(p.title)} — the original design${of}" loading="${n ? 'lazy' : 'eager'}">
				<span class="rd-line" aria-hidden="true"><span class="rd-knob"></span></span>
				<span class="rd-tag rd-tag--before" aria-hidden="true">Before</span>
				<span class="rd-tag rd-tag--after" aria-hidden="true">After</span>
				<input class="rd-range" type="range" min="0" max="100" value="50" aria-label="Compare the original and the redesign${of}: slide left to see more of the redesign">
			</div>`;
};
// A poster with several photos: photo 2 is compared with photo 2, and so on. Extra redesign photos go in the gallery.
const rdPairs = (p) => {
  if (!p.redesign || p.kind !== 'poster') return [];
  const b = p.sides.before.images, a = p.sides.after.images;
  return a.slice(1, b.length).map((src, i) => [b[i + 1], src]);
};

// Split pictures into rows that all fill the full width, so every picture keeps its own shape and the edges
// still line up. Tries every way to break the list and keeps the one with the most even row heights.
// Returns, for each picture, its share of the row and how many gaps that row has.
function rows(ratios, min, max, want) {
  const n = ratios.length, best = [0], from = [0];
  for (let end = 1; end <= n; end++) {
    best[end] = Infinity;
    for (let size = 1; size <= Math.min(max, end); size++) {
      const sum = ratios.slice(end - size, end).reduce((a, r) => a + r, 0);
      const cost = best[end - size] + Math.log(sum / want) ** 2 * size + (size < min && n >= min ? 1 : 0);
      if (cost < best[end]) { best[end] = cost; from[end] = end - size; }
    }
  }
  const out = [];
  for (let end = n; end > 0; end = from[end]) {
    const row = ratios.slice(from[end], end), sum = row.reduce((a, r) => a + r, 0);
    out.unshift(...row.map((r) => ({ share: r / sum, gaps: row.length - 1 })));
  }
  return out;
}

// How a project's pictures are shown: a 3D stage with a timeline strip (3 or more pictures; needs JavaScript),
// then a wall with every picture in its own shape.
function showcase(p, shots) {
  const n = shots.length;
  const ratios = shots.map((src) => Math.max(0.4, Math.min(2.6, ratioOf(src) || 0.8)));
  const alt = (i) => `${esc(p.title)} — image ${i + 1}`;
  const two = (x) => String(x).padStart(2, '0');
  const stage = n < 3 ? '' : `<section class="sc" aria-roledescription="carousel" aria-label="${esc(p.title)} showcase">
				<div class="sc-glow" aria-hidden="true"><i></i><i></i></div>
				<div class="sc-top"><span class="sc-name">${esc(p.title)}</span><span class="sc-count" aria-live="off"><b>01</b> / ${two(n)}</span></div>
				<div class="sc-stage">
${shots.map((src, i) => `					<button type="button" class="sc-card" style="--r:${ratios[i].toFixed(4)}" aria-label="${alt(i)}"><img data-src="${esc(src)}" alt="" draggable="false" decoding="async"></button>`).join('\n')}
				</div>
				<div class="sc-bar">
					<button type="button" class="sc-btn sc-play" aria-label="Pause the slideshow"><svg viewBox="0 0 16 16" aria-hidden="true"><path class="i-pause" d="M4.5 3h2.4v10H4.5zM9.1 3h2.4v10H9.1z"/><path class="i-play" d="M5 2.8v10.4L13 8z"/></svg></button>
					<div class="sc-tl"><div class="sc-track">
${shots.map((src, i) => `						<button type="button" class="sc-clip" style="--r:${ratios[i].toFixed(4)}" aria-label="Show image ${i + 1}"><img src="${esc(src)}" alt="" loading="lazy" decoding="async" draggable="false"></button>`).join('\n')}
						<span class="sc-head" aria-hidden="true"></span>
					</div></div>
					<button type="button" class="sc-btn sc-prev" aria-label="Previous image">&larr;</button>
					<button type="button" class="sc-btn sc-next" aria-label="Next image">&rarr;</button>
				</div>
			</section>`;
  const wide = rows(ratios, 2, 5, 3.1), phone = rows(ratios, 2, 3, 1.7);
  const wall = `<div class="pw${n === 1 ? ' pw--one' : ''}">
${shots.map((src, i) => `				<figure style="--r:${ratios[i].toFixed(4)};--w:${wide[i].share.toFixed(5)};--g:${wide[i].gaps};--mw:${phone[i].share.toFixed(5)};--mg:${phone[i].gaps}"><img src="${esc(src)}" alt="${alt(i)}" loading="${n < 3 ? 'eager' : 'lazy'}" decoding="async"></figure>`).join('\n')}
			</div>`;
  return `${stage}${n < 3 ? '' : `
			<h2 class="pw-h">All ${n} designs</h2>`}
			${wall}`;
}

function projectBody(p, i) {
  const prev = projects[i - 1], next = projects[i + 1];
  const lite = (v, n) => `<a class="yt-lite${v.short ? ' yt-lite--v' : ''}" href="${v.short ? `https://www.youtube.com/shorts/${v.id}` : `https://www.youtube.com/watch?v=${v.id}`}" data-yt="${v.id}" data-label="${esc(p.title)}${p.vids.length > 1 ? ` — video ${n + 1}` : ''}" target="_blank" rel="noopener" aria-label="Play ${esc(p.title)}${p.vids.length > 1 ? ` video ${n + 1}` : ''}">${thumbImg({ kind: 'video', ...v }, '', n < 4 ? ' loading="eager"' : '')}<span class="piece-play" aria-hidden="true"></span></a>`;
  const wide = p.vids.filter((v) => !v.short), tall = p.vids.filter((v) => v.short);
  const video = [
    ...wide.map((v) => `<div class="video">${lite(v, p.vids.indexOf(v))}</div>`),
    tall.length ? `<div class="shorts${tall.length < 3 ? ' shorts--few' : ''}">${tall.map((v) => lite(v, p.vids.indexOf(v))).join('')}</div>` : '',
  ].filter(Boolean).join('\n\t\t\t');
  // On a redesign page the first "after" image is already in the comparison, so the gallery shows the rest
  const pairs = rdPairs(p);
  const shots = p.redesign ? (p.kind === 'poster' ? p.images.slice(1 + pairs.length) : []) : p.images.filter((src) => !p.inBook.has(src));
  const gallery = shots.length ? showcase(p, shots) : '';
  const pdfs = p.pdfs.length
    ? `<div class="pdf-list">${p.pdfs.map((x, n) => `<a class="pdf-card${x.side ? ` pdf-card--${x.side}` : ''}" href="/work/${p.slug}/pdf-${n + 1}/">
				<span class="pdf-thumb">${x.thumb ? `<img src="${esc(x.thumb)}" alt="" loading="lazy" decoding="async">` : '<b>PDF</b>'}</span>
				<span class="pdf-txt">${x.side ? `<i class="pdf-side">${x.side === 'after' ? 'After' : 'Before'}</i>` : ''}<b>${esc(x.title || p.title)}</b><small>${[x.imgs ? '' : 'PDF', x.pages ? plural(x.pages, 'page', 'pages') : '', x.trifold ? 'Tri-fold' : '', x.bifold ? 'Bi-fold' : ''].filter(Boolean).join(' · ')}</small><span class="pdf-open">Open &rarr;</span></span>
			</a>`).join('\n')}</div>`
    : '';
  const crumb = p.redesign
    ? `<a href="/portfolio/#redesigns">Unsolicited Redesigns</a>`
    : `<a href="/portfolio/">Portfolio</a>`;
  const rdCase = p.redesign ? `<section class="rd-case" aria-label="Before and after">
			${compare(p, p.before, p.cover)}
			<div class="rd-side">
				${p.changes.length ? `<h2>What I changed</h2>
				<ol class="rd-changes">${p.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ol>` : ''}
				${p.seenAt ? `<p class="rd-seen"><span>Original spotted at</span>${esc(p.seenAt)}</p>` : ''}
				<p class="rd-note">A personal concept. Not affiliated with or commissioned by the original business. The original design belongs to its owner and is shown only for comparison.</p>
			</div>
		</section>` : '';
  // "More by Pavithran": same kind of work first (redesigns with redesigns), newest first
  const others = projects.filter((x) => x !== p);
  const more = [...others.filter((x) => x.redesign === p.redesign), ...others.filter((x) => x.redesign !== p.redesign)].slice(0, 4);
  const meta = [
    p.date ? `<div><dt>Published</dt><dd>${longDate(p.date)}</dd></div>` : '',
    p.categories.length ? `<div><dt>${p.redesign ? 'Type' : p.categories.length > 1 ? 'Categories' : 'Category'}</dt><dd>${p.categories.map(esc).join(', ')}</dd></div>` : '',
    counts(p) ? `<div><dt>In this project</dt><dd>${counts(p)}</dd></div>` : '',
  ].join('');
  return `	<header class="pj-head">
		<div class="wrap">
			<nav class="pj-crumbs" aria-label="Breadcrumb">${crumb}${p.category ? ` <span aria-hidden="true">/</span> <span>${esc(p.category)}</span>` : ''}</nav>
			${p.redesign ? '<span class="pj-kind">Unsolicited Redesign</span>' : ''}
			<h1>${esc(p.title)}</h1>
			<div class="pj-by">
				<a class="pj-owner" href="/about-me/"><img src="${AVATAR}" alt="" width="44" height="44"><span><b>Pavithran</b><small>${ROLE}</small></span></a>
				<a class="btn btn--gold pj-hire" href="/contact/">Hire me</a>
			</div>
			${p.description ? `<div class="project-desc">${paragraphs(p.description)}</div>` : ''}
		</div>
	</header>
	<div class="wrap pj-wrap">
		${rdCase}
		${makingOf(p)}
		<div class="entry pj-canvas" id="work">
			${video}
			${pdfs}
			${pairs.length ? `<div class="rd-pairs">${pairs.map(([b, a], n) => compare(p, b, a, n + 1)).join('\n')}</div>` : ''}
			${gallery}
		</div>
		<div class="pj-info">
			<div class="pj-info-who">
				<img src="${AVATAR}" alt="" width="64" height="64">
				<div><b>Pavithran</b><span>${ROLE}</span><a class="text-link" href="/contact/">Work with me &rarr;</a></div>
			</div>
			<dl class="pj-meta">${meta}</dl>
			${softwareList(p)}
		</div>
		${more.length ? `<section class="pj-more" aria-labelledby="pj-more-h">
			<div class="pj-more-head"><h2 id="pj-more-h">More by Pavithran</h2><a class="text-link" href="/portfolio/${p.redesign ? '#redesigns' : ''}">View all &rarr;</a></div>
			<div class="work-grid">
${more.map(card).join('\n')}
			</div>
		</section>` : ''}
		<nav class="pager" aria-label="Project navigation">
			${prev ? `<a class="text-link" href="/work/${prev.slug}/">&larr; ${esc(prev.title)}</a>` : '<span></span>'}
			<a class="text-link" href="/portfolio/">All projects</a>
			${next ? `<a class="text-link" href="/work/${next.slug}/">${esc(next.title)} &rarr;</a>` : '<span></span>'}
		</nav>
	</div>
	<div class="pj-rail" aria-label="Project actions">
		<a href="/contact/" class="pj-rail-btn pj-rail-btn--hire"><img src="${AVATAR}" alt=""><span>Hire me</span></a>
		<button type="button" class="pj-rail-btn" data-share><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="15" cy="4.5" r="2.3"/><circle cx="5" cy="10" r="2.3"/><circle cx="15" cy="15.5" r="2.3"/><path d="M7 8.9l6-3.3M7 11.1l6 3.3"/></svg><span>Share</span></button>
		<a href="#main" class="pj-rail-btn"><svg viewBox="0 0 20 20" aria-hidden="true"><path d="M10 16V4M5 9l5-5 5 5"/></svg><span>Top</span></a>
	</div>`;
}

// "Making of" story on a project page. main.js reveals each step as it scrolls into view.
const makingOf = (p) => !p.story.length ? '' : `<section class="mk" aria-labelledby="mk-h">
			<div class="mk-head"><span class="mk-tag">Making of</span><h2 id="mk-h">How it was made</h2><p>${plural(p.story.length, 'step', 'steps')} from the first idea to the final piece.</p></div>
			<ol class="mk-steps">
${p.story.map((x, i) => `				<li class="mk-step${x.image ? '' : ' mk-step--text'}">
					<div class="mk-txt"><span class="mk-no">${String(i + 1).padStart(2, '0')}</span>${x.title ? `<h3>${esc(x.title)}</h3>` : ''}${x.text ? paragraphs(x.text) : ''}</div>
					${x.image ? `<figure class="mk-img"><img src="${esc(x.image)}" alt="${esc(x.title || `${p.title}, step ${i + 1}`)}" loading="lazy" decoding="async"${ratioOf(x.image) ? ` style="aspect-ratio:${ratioOf(x.image).toFixed(4)}"` : ''}></figure>` : ''}
				</li>`).join('\n')}
			</ol>
			<a class="mk-end" href="#work">See the final work <span aria-hidden="true">&darr;</span></a>
		</section>`;

// ---------- career timeline (content/career.json) ----------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ymN = (x) => { const [y, m] = String(x || '').split('-').map(Number); return y * 12 + ((m || 1) - 1); };
const ymLabel = (x) => { const n = ymN(x); return `${MON[n % 12]} ${Math.floor(n / 12)}`; };
const ymDur = (a, b) => {
  const m = ymN(b) - ymN(a) + 1, y = Math.floor(m / 12), r = m % 12;
  return [y ? `${y} ${y === 1 ? 'yr' : 'yrs'}` : '', r ? `${r} ${r === 1 ? 'mo' : 'mos'}` : ''].filter(Boolean).join(' ') || '1 mo';
};
const COLOURS = ['soft', 'paper', 'gold', 'edu'];
const careerHtml = () => {
  const jobs = CAREER.jobs.filter((j) => j.role && /^\d{4}-\d{2}$/.test(j.start || ''));
  const edu = CAREER.education.filter((e) => e.course && /^\d{4}-\d{2}$/.test(e.start || ''));
  const n2 = (i) => String(i + 1).padStart(2, '0');
  const clips = jobs.map((j, i) => {
    const c = COLOURS.includes(j.colour) ? j.colour : 'soft';
    return `<button class="xp-clip xp-clip--${c}" type="button" data-start="${esc(j.start)}"${j.end ? ` data-end="${esc(j.end)}"` : ''} data-target="xp-${i + 1}"${j.design ? ' data-design' : ''}${j.end ? '' : ' data-current'} style="--i:${i}" tabindex="-1"><span class="n">${n2(i)}</span><span class="t">${esc(j.short || j.company || j.role)}</span></button>`;
  }).join('\n\t\t\t\t\t');
  const eduClips = edu.map((e, i) => `<button class="xp-clip xp-clip--edu" type="button" data-start="${esc(e.start)}"${e.end ? ` data-end="${esc(e.end)}"` : ''} data-target="xp-e${i + 1}" style="--i:${i}" tabindex="-1"><span class="n">${esc(e.short || 'EDU')}</span><span class="t">${esc(e.course)}</span></button>`).join('\n\t\t\t\t\t');
  const cards = jobs.map((j, i) => {
    const c = COLOURS.includes(j.colour) ? j.colour : 'soft', now = !j.end;
    return `
			<li class="xp-card${now ? ' xp-card--now' : ''} reveal" id="xp-${i + 1}" data-c="${c}">
				<div class="xp-meta"><span${now ? ' class="xp-now"' : ''}>${n2(i)} &middot; ${ymLabel(j.start)} &ndash; ${now ? 'Present' : ymLabel(j.end)}</span><span class="xp-dur"${now ? ' data-xp-dur' : ''}>${now ? ymDur(j.start, `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`) : ymDur(j.start, j.end)}</span></div>
				<h3>${esc(j.role)}</h3>
				${j.company ? `<p class="xp-co">${esc(j.company)}</p>` : ''}
				${j.summary ? `<p>${esc(j.summary)}</p>` : ''}
				${(j.tags || []).length ? `<div class="xp-tags">${j.tags.map((t) => `<span>${esc(t)}</span>`).join('')}</div>` : ''}
			</li>`;
  }).join('') + '\n\t\t';
  const year = (x) => String(x || '').slice(0, 4);
  const eduList = edu.map((e, i) => `
			<li id="xp-e${i + 1}"><span class="yr">${year(e.start)}${e.end ? ` &ndash; ${year(e.end)}` : ' &ndash; now'}</span><div><b>${esc(e.course)}</b>${e.school ? `<small>${esc(e.school)}</small>` : ''}</div></li>`).join('') + '\n\t\t';
  return { '<!--XP_ROLES-->': String(jobs.length), '<!--XP_WORK_CLIPS-->': '\n\t\t\t\t\t' + clips + '\n\t\t\t\t', '<!--XP_EDU_CLIPS-->': '\n\t\t\t\t\t' + eduClips + '\n\t\t\t\t', '<!--XP_CARDS-->': cards, '<!--XP_EDU-->': eduList };
};

// ---------- tools (content/tools.json) ----------
const LEVEL = { proficient: 'pro', intermediate: 'mid', learning: 'new' };
const SPARK = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/></svg>';
const safeSvg = (x) => (/^<svg[\s>]/.test(x || '') && !/<script|\son\w+=|javascript:/i.test(x) ? x : SPARK);
const toolsHtml = () => ({
  '<!--TOOLS-->': TOOLS.tools.filter((t) => t.name).map((t) => `
			<li class="skill skill--${LEVEL[String(t.level || '').toLowerCase()] || 'mid'} reveal"><span class="skill-ic" aria-hidden="true">${t.icon ? `<img src="${esc(t.icon)}" alt="" width="300" height="300">` : SPARK}</span><span class="skill-name">${esc(t.name)}</span><span class="skill-level">${esc(t.level || '')}</span></li>`).join('') + '\n\t\t',
  '<!--AI_TOOLS-->': TOOLS.ai.filter((t) => t.name).map((t) => `
			<li class="skill skill--ai reveal"><span class="skill-ic" aria-hidden="true">${t.icon ? `<img src="${esc(t.icon)}" alt="" width="300" height="300">` : safeSvg(t.svg)}</span><span class="skill-name">${esc(t.name)}</span><span class="skill-level">${esc(t.note || '')}</span></li>`).join('') + '\n\t\t',
});
// "Software I work with" band at the bottom of every page, from the same list
const marquee = () => {
  const items = TOOLS.tools.filter((t) => t.name).map((t) => `
			<li class="marquee-item"><span class="marquee-ic${/blender/i.test(t.name) ? ' marquee-ic--blender' : ''}">${t.icon ? `<img src="${esc(t.icon)}" alt="" width="300" height="300" loading="lazy">` : SPARK}</span><span class="marquee-name">${esc(t.name)}</span></li>`).join('');
  const set = items + items;
  return `<section class="marquee" aria-label="Software I work with">
	<div class="marquee-track">
		<ul class="marquee-set">${set}
		</ul>
		<ul class="marquee-set" aria-hidden="true">${set}
		</ul>
	</div>
</section>`;
};
const marqueeFix = (s) => (TOOLS.tools.length ? s.replace(/<section class="marquee" aria-label="Software I work with">[\s\S]*?<\/section>/, marquee()) : s);

// ---------- hero timeline box (content/hero.json) ----------
const heroHtml = () => {
  if (!HERO || !(HERO.words || []).length) return {};
  const w = HERO.words.filter(Boolean), n = w.length, step = 100 / n, out = [];
  for (let i = 0; i <= n; i++) {
    const at = (i * step).toFixed(2), hold = Math.min(100, i * step + step * 0.735).toFixed(2);
    out.push(i < n ? `${at}%, ${hold}% { transform: translateY(-${(i * 1.4).toFixed(1)}em); }` : `100% { transform: translateY(-${(n * 1.4).toFixed(1)}em); }`);
  }
  const tracks = (HERO.tracks || []).slice(0, 3).map((clips, i) => `
				<div class="tl-track tl-${'abc'[i]}">${(clips || []).filter((c) => c && c.label).map((c) => `<span style="left:${Math.max(0, Math.min(100, +c.start || 0))}%;width:${Math.max(4, Math.min(100, +c.length || 20))}%">${esc(c.label)}</span>`).join('')}</div>`).join('');
  return {
    '<!--HERO_WORDS-->': [...w, w[0]].map((x) => `<span>${esc(x)}</span>`).join(''),
    '<!--HERO_TRACKS-->': tracks,
    '<!--HERO_STYLE-->': `<style>@keyframes tl-roll { ${out.join(' ')} } .tl-roll-list { animation-duration: ${Math.max(6, n * 2)}s; }</style>`,
  };
};

// ---------- write the site ----------
fs.rmSync(OUT, { recursive: true, force: true });
copyDir(SRC, OUT);
fs.rmSync(path.join(OUT, '_project.html'));
fs.rmSync(path.join(OUT, '_pdf.html'));
if (fs.existsSync(path.join(ROOT, 'videos'))) copyDir(path.join(ROOT, 'videos'), path.join(OUT, 'videos'));
if (fs.existsSync(path.join(ROOT, 'pdfs'))) copyDir(path.join(ROOT, 'pdfs'), path.join(OUT, 'pdfs'));
copyDir(path.join(ROOT, 'images'), path.join(OUT, 'images'));

const fills = {}, heads = {}; // remembered for the editor's copies of the pages (see the end)
const fill = (file, map) => {
  fills[file] = { ...(fills[file] || {}), ...map };
  const f = path.join(OUT, file);
  let s = fs.readFileSync(f, 'utf8');
  for (const [k, v] of Object.entries(map)) s = s.split(k).join(v);
  fs.writeFileSync(f, s);
};

const homeList = projects.filter((p) => p.home);
// Redesigns are not part of the work wall or the counts: their "before" is someone else's design
const allPieces = work.reduce((a, p) => a + p.pieces.length, 0);
const allVideos = work.reduce((a, p) => a + p.vids.length, 0);
const allDesigns = allPieces - allVideos;
const homeWall = mixPieces(homeList.filter((p) => !p.redesign), 10);
// Lead with a wide piece (a landscape video or a design) as the big feature tile
const lead = homeWall.findIndex((x) => x.pc.kind === 'image' || !x.pc.short);
if (lead > 0) homeWall.unshift(homeWall.splice(lead, 1)[0]);
// Trim so the wall ends on a full row (5 columns x 2 rows per band; big/design tiles take 4 cells, others 2)
const cells = (x, i) => (i === 0 && (x.pc.kind === 'image' || !x.pc.short)) || x.pc.kind === 'image' ? 4 : 2;
while (homeWall.length > 4 && homeWall.reduce((a, x, i) => a + cells(x, i), 0) % 10) homeWall.pop();
const statLine = [plural(work.length, 'project', 'projects'), allVideos ? plural(allVideos, 'video', 'videos') : '', allDesigns ? plural(allDesigns, 'design', 'designs') : ''].filter(Boolean);
const projChip = (p) => `<a class="proj-chip" href="/work/${p.slug}/">${p.pieces[0] ? thumbImg(p.pieces[0], '') : ''}<span><b>${esc(p.title)}</b><small>${counts(p) || esc(p.category)}</small></span><i aria-hidden="true">&rarr;</i></a>`;
fill('index.html', {
  '<!--HOME_WALL-->': homeWall.length ? homeWall.map((x, i) => piece(x.p, x.pc, x.n, i === 0 && (x.pc.kind === 'image' || !x.pc.short) ? 'piece--big' : '')).join('\n') : empty,
  '<!--HOME_PROJECTS-->': homeList.map(projChip).join('\n'),
  '<!--WORK_STATS-->': statLine.map((t) => `<span>${t}</span>`).join(''),
});
const tools = swAll.map((s) => {
  const ic = SOFTWARE_ICONS[s.toLowerCase()];
  return ic ? `<li title="${esc(s)}"><img src="${ic}" alt="${esc(s)}" width="36" height="36" loading="lazy"></li>` : `<li class="pf-tool-txt" title="${esc(s)}">${esc(s.replace(/^adobe\s+/i, ''))}</li>`;
}).join('');
const pfStat = (n, one, many) => `<li><b>${n}</b><span>${n === 1 ? one : many}</span></li>`;
fill('portfolio/index.html', {
  '<!--PF_STATS-->': [pfStat(work.length, 'Project', 'Projects'), pfStat(allDesigns, 'Design', 'Designs'), pfStat(allVideos, 'Video', 'Videos'), redesigns.length ? pfStat(redesigns.length, 'Redesign', 'Redesigns') : ''].join(''),
  '<!--PF_TOOLS-->': tools,
  '<!--N_WORK-->': String(work.length),
  '<!--N_RD-->': String(redesigns.length),
  '<!--WORK_FILTERS-->': filterBar(work, 'work', 'Filter projects by category') + dock,
  '<!--WORK_CARDS-->': work.length ? work.map(card).join('\n') : empty,
  '<!--RD_FILTERS-->': filterBar(redesigns, 'rd', 'Filter redesigns by category'),
  '<!--RD_CARDS-->': redesigns.length ? redesigns.map(card).join('\n') : emptyRd,
});

// ---------- testimonials (only real ones, added in the admin page) ----------
let testimonials = [];
try {
  if (fs.existsSync(TESTIMONIALS)) {
    const d = JSON.parse(fs.readFileSync(TESTIMONIALS, 'utf8'));
    testimonials = (Array.isArray(d) ? d : d.testimonials || []).filter((t) => t && t.show !== false && String(t.name || '').trim() && String(t.quote || '').trim());
  }
} catch (e) { problems.push(`testimonials.json: not valid JSON (${e.message}) - testimonials not shown`); }
const initials = (n) => String(n).trim().split(/\s+/).slice(0, 2).map((w) => w.charAt(0).toUpperCase()).join('');
const tmSection = (eyebrow) => !testimonials.length ? '' : `<section class="tm" aria-labelledby="tm-h">
	<div class="wrap">
		<div class="section-head"><div><span class="eyebrow">${eyebrow}</span><h2 id="tm-h">What People <em>Say</em></h2></div>${testimonials.length > 1 ? '<div class="tm-nav" hidden><button type="button" class="tm-prev" aria-label="Previous testimonial">&larr;</button><button type="button" class="tm-next" aria-label="Next testimonial">&rarr;</button></div>' : ''}</div>
		<div class="tm-grid" tabindex="0" role="group" aria-label="Testimonials, scroll sideways for more">
${testimonials.map((t) => `			<figure class="tm-card">
				<blockquote>${paragraphs(t.quote)}</blockquote>
				<figcaption class="tm-who">
					<span class="tm-av" aria-hidden="true">${esc(initials(t.name))}</span>
					<span><b>${/^https:\/\//.test(t.link || '') ? `<a href="${esc(t.link)}" target="_blank" rel="noopener">${esc(t.name)}</a>` : esc(t.name)}</b><small>${esc([t.role, t.company].filter(Boolean).join(', '))}</small></span>
					${t.relation ? `<span class="tm-rel">${esc(t.relation)}</span>` : ''}
				</figcaption>
			</figure>`).join('\n')}
		</div>
	</div>
</section>`;
fill('index.html', { '<!--TESTIMONIALS-->': tmSection('04 &mdash; Testimonials') });
fill('about-me/index.html', { '<!--TESTIMONIALS-->': tmSection('Testimonials') });
fill('about-me/index.html', { ...careerHtml(), ...toolsHtml() });
fill('index.html', heroHtml());
// Showreel (admin page → Showreel): a big video right under the hero, and a "Watch showreel" button in it
{
  const R = REEL || {}, id = R.source !== 'upload' && youtubeId(R.youtube || ''), file = R.source === 'upload' && /^\/videos\/[\w.-]+\.(mp4|webm)$/i.test(R.video || '') ? R.video : '';
  const on = R.enabled && (id || file);
  const cover = R.cover || (id ? `https://i.ytimg.com/vi/${id}/maxresdefault.jpg` : '');
  const player = id
    ? `<a class="yt-lite reel-yt" href="https://www.youtube.com/watch?v=${id}" data-yt="${id}" data-label="${esc(R.title || 'Showreel')}" target="_blank" rel="noopener" aria-label="Play the showreel"><img src="${esc(cover)}" alt="" loading="lazy" decoding="async"${R.cover ? '' : ` onerror="this.onerror=null;this.src='https://i.ytimg.com/vi/${id}/hqdefault.jpg'"`}><span class="piece-play reel-play" aria-hidden="true"></span></a>`
    : `<video class="reel-video" src="${esc(file)}" controls playsinline preload="metadata"${cover ? ` poster="${esc(cover)}"` : ''}></video>`;
  fill('index.html', {
    '<!--SHOWREEL-->': on ? `<section class="section reel-sec" id="showreel" aria-labelledby="reel-h">
	<div class="wrap">
		<div class="reel-head"><span class="eyebrow">Showreel</span><h2 id="reel-h">${esc(R.title || 'Showreel')}</h2>${R.subtitle ? `<p>${esc(R.subtitle)}</p>` : ''}</div>
		<div class="reel-frame reveal">${player}</div>
	</div>
</section>` : '',
    '<!--SHOWREEL_BTN-->': on && R.hero_button !== false ? '\n\t\t\t\t<a class="btn btn--ghost reel-btn" href="#showreel"><span class="reel-btn-ic" aria-hidden="true"></span>Watch showreel</a>' : '',
  });
}
if (testimonials.length) fill('index.html', { '04 &mdash; My software': '05 &mdash; My software' });

const tpl = fs.readFileSync(path.join(SRC, '_project.html'), 'utf8');
const pdfTpl = fs.readFileSync(path.join(SRC, '_pdf.html'), 'utf8');
projects.forEach((p, i) => {
  const desc = (p.description.replace(/\s+/g, ' ').trim().slice(0, 155)) || `${p.title}${p.category ? ` — ${p.category.toLowerCase()} work` : ''} by Pavithran, Graphic Designer & Motion Graphics Video Editor in Tirupur, Tamil Nadu.`;
  const html = tpl.split('{{TITLE}}').join(esc(p.title)).split('{{DESC}}').join(esc(desc)).split('{{PROJECT}}').join(projectBody(p, i));
  const dir = path.join(OUT, 'work', p.slug);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  // The separate PDF viewer: one page per PDF, at /work/<project>/pdf-1/
  p.pdfs.forEach((x, n) => {
    const d = path.join(dir, `pdf-${n + 1}`);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'index.html'), pdfTpl.split('{{TITLE}}').join(esc(x.side ? `${p.title} (${x.side === 'after' ? 'my redesign' : 'the original'})` : x.title || p.title)).split('{{SOURCE}}').join(x.imgs ? `data-images="${esc(JSON.stringify(x.imgs.map((src) => [src, +(ratioOf(src) || 0.7071).toFixed(4)])))}"` : `data-pdf="${esc(x.file)}"`).split('{{FOLD}}').join(x.trifold ? ' data-trifold' : x.bifold ? ' data-bifold' : '').split('{{BACK}}').join(`/work/${p.slug}/`));
  });
});

// ---------- SEO: canonical links, share previews, structured data, sitemap ----------
const SITE = (process.env.SITE_URL || 'https://pavithran.pages.dev').replace(/\/+$/, '');
const abs = (u) => (/^https?:\/\//.test(u) ? u : SITE + (u.startsWith('/') ? u : '/' + u));
const PORTRAIT = '/images/21515369481-1024x1024.jpg';
const SOCIALS = [
  'https://www.linkedin.com/in/pavithran-e-wv9465445/',
  'https://www.instagram.com/ig_whitevamp/',
  'https://www.youtube.com/@pvkcreationz',
];
const person = {
  '@type': 'Person',
  '@id': SITE + '/#person',
  name: 'Pavithran',
  jobTitle: 'Graphic Designer & Motion Graphics Video Editor',
  url: SITE + '/',
  image: abs(PORTRAIT),
  email: 'mailto:Pavithranwv@gmail.com',
  address: { '@type': 'PostalAddress', addressLocality: 'Tirupur', addressRegion: 'Tamil Nadu', addressCountry: 'IN' },
  knowsAbout: ['Graphic Design', 'Motion Graphics', 'Video Editing', 'Social Media Posters', 'Branding', 'Adobe Photoshop', 'Adobe Illustrator', 'Adobe Premiere Pro', 'Adobe After Effects'],
  sameAs: SOCIALS,
};
const ldScript = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

const NOINDEX = new Set(['/thanks/', '/404.html', '/recommend/']);
const today = new Date().toISOString().slice(0, 10);
const pages = []; // for the sitemap

function seo(file, urlPath, { image, ld, lastmod } = {}) {
  const f = path.join(OUT, file);
  let s = fs.readFileSync(f, 'utf8');
  const url = SITE + urlPath;
  const tags = [];
  if (NOINDEX.has(urlPath)) {
    tags.push('<meta name="robots" content="noindex">');
  } else {
    tags.push(`<link rel="canonical" href="${url}">`);
    pages.push({ url, lastmod: lastmod || today });
  }
  tags.push(
    `<meta property="og:url" content="${url}">`,
    '<meta property="og:site_name" content="Pavithran">',
    '<meta property="og:locale" content="en_IN">',
    `<meta property="og:image" content="${esc(abs(image || PORTRAIT))}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    '<meta name="theme-color" content="#163B58">',
  );
  if (ld) tags.push(ldScript({ '@context': 'https://schema.org', '@graph': ld }));
  s = s.replace('</head>', tags.join('\n') + '\n</head>');
  heads[file] = tags.join('\n');
  fs.writeFileSync(f, s);
}

seo('index.html', '/', {
  ld: [person, { '@type': 'WebSite', '@id': SITE + '/#website', url: SITE + '/', name: 'Pavithran', publisher: { '@id': SITE + '/#person' } }],
  lastmod: projects[0] ? projects[0].date : today,
});
seo('portfolio/index.html', '/portfolio/', {
  lastmod: projects[0] ? projects[0].date : today,
  ld: [{
    '@type': 'CollectionPage', url: SITE + '/portfolio/', name: 'Portfolio – Pavithran', author: { '@id': SITE + '/#person' },
    hasPart: projects.map((p) => ({ '@type': 'CreativeWork', name: p.title, url: `${SITE}/work/${p.slug}/` })),
  }, person],
});
seo('about-me/index.html', '/about-me/', { ld: [{ '@type': 'ProfilePage', url: SITE + '/about-me/', mainEntity: { '@id': SITE + '/#person' } }, person] });
seo('contact/index.html', '/contact/', { ld: [{ '@type': 'ContactPage', url: SITE + '/contact/', about: { '@id': SITE + '/#person' } }, person] });
seo('thanks/index.html', '/thanks/');
seo('recommend/index.html', '/recommend/');
seo('404.html', '/404.html');
for (const p of projects) {
  seo(`work/${p.slug}/index.html`, `/work/${p.slug}/`, {
    image: p.cover || PORTRAIT,
    lastmod: p.date || today,
    ld: [{
      '@type': 'CreativeWork',
      name: p.title,
      url: `${SITE}/work/${p.slug}/`,
      ...(p.cover ? { image: abs(p.cover) } : {}),
      ...(p.categories.length ? { genre: p.categories.length > 1 ? p.categories : p.categories[0] } : {}),
      ...(p.date ? { dateCreated: p.date } : {}),
      ...(p.description ? { description: p.description.replace(/\s+/g, ' ').trim() } : {}),
      ...(p.yts.length ? { video: p.yts.map((id) => ({ '@type': 'VideoObject', name: p.title, embedUrl: `https://www.youtube.com/embed/${id}`, contentUrl: `https://www.youtube.com/watch?v=${id}`, thumbnailUrl: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`, ...(p.date ? { uploadDate: p.date } : {}), description: p.description ? p.description.replace(/\s+/g, ' ').trim() : `${p.title} by Pavithran` })) } : {}),
      creator: { '@id': SITE + '/#person' },
    }, person],
  });
}

fs.writeFileSync(path.join(OUT, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  pages.map((p) => `  <url><loc>${p.url}</loc><lastmod>${/^\d{4}-\d{2}-\d{2}$/.test(p.lastmod) ? p.lastmod : today}</lastmod></url>`).join('\n') +
  '\n</urlset>\n');
let cvFix = (s) => s;
// "Download CV" buttons: point at the uploaded CV (admin page → My CV), or hide them when there is none
{
  const cvFile = path.join(SRC, 'Pavithran-CV.pdf');
  const v = fs.existsSync(cvFile) ? require('crypto').createHash('md5').update(fs.readFileSync(cvFile)).digest('hex').slice(0, 8) : '';
  // the button's words can be changed in the editor, so match it by its class
  cvFix = (s) => s.replace(/<a class="btn-cv" href="#"([^>]*)>([\s\S]*?)<\/a>/g, (all, more, words) => (v ? `<a class="btn-cv" href="/Pavithran-CV.pdf?v=${v}" download="Pavithran-CV.pdf"${more}>${words}</a>` : ''));
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const f = path.join(dir, e.name);
    if (e.isDirectory()) { if (e.name !== 'admin') walk(f); return; }
    if (!e.name.endsWith('.html')) return;
    const s = fs.readFileSync(f, 'utf8'), out = marqueeFix(cvFix(s));
    if (out !== s) fs.writeFileSync(f, out);
  });
  walk(OUT);
}

// Portfolio PDF (admin page → Dashboard → Portfolio PDF): a print-ready page, one A4 page per project.
// The admin page opens it with ?p=slug,slug and the browser's "Save as PDF" makes the file.
{
  const own = projects.filter((p) => !p.redesign);
  const pics = (p) => [...p.images, ...p.pdfs.map((x) => x.thumb).filter(Boolean), ...p.yts.map(ytThumb)].filter((x, i, a) => a.indexOf(x) === i).slice(0, 7);
  const short = (t, n) => { t = t.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, t.lastIndexOf(' ', n)) + '…' : t; };
  const page = (p) => {
    const ps = pics(p), [first, ...rest] = ps;
    return `<section class="pg pj" data-slug="${esc(p.slug)}">
	<header><span class="cat">${esc(p.categories.join(' · '))}</span><h2>${esc(p.title)}</h2>${p.date ? `<span class="yr">${esc(p.date.slice(0, 4))}</span>` : ''}</header>
	${p.description ? `<p class="desc">${esc(short(p.description, 420))}</p>` : ''}
	<div class="shots n${Math.min(rest.length, 6)}">${first ? `<figure class="big"><img src="${esc(first)}" alt=""></figure>` : ''}${rest.map((s) => `<figure><img src="${esc(s)}" alt=""></figure>`).join('')}</div>
	<footer><span>${[p.yts.length ? plural(p.yts.length, 'video', 'videos') : '', p.images.length ? plural(p.images.length, 'design', 'designs') : '', p.pdfs.length ? plural(p.pdfs.length, 'PDF', 'PDFs') : ''].filter(Boolean).join(' · ')}</span><a href="${SITE}/work/${esc(p.slug)}/">${SITE.replace(/^https?:\/\//, '')}/work/${esc(p.slug)}</a></footer>
</section>`;
  };
  const tools = ['Adobe Photoshop', 'Adobe Illustrator', 'Adobe Premiere Pro', 'Adobe After Effects'];
  const html = `<!doctype html>
<html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex">
<title>Pavithran – Portfolio</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=Plus+Jakarta+Sans:wght@600;700;800&display=swap">
<link rel="stylesheet" href="/assets/css/portfolio-pdf.css">
</head><body>
<div class="bar" id="bar"><b>Your portfolio PDF</b><span id="state">Loading pictures…</span><button type="button" id="save" disabled>Save as PDF</button></div>
<section class="pg cover">
	<div class="cv-top"><img class="av" src="${AVATAR}" alt=""><span class="tag">Portfolio ${new Date().getFullYear()}</span></div>
	<h1>Pavithran</h1>
	<p class="role">${ROLE}</p>
	<p class="intro">Graphic design, motion graphics and video editing under one roof: posters, brochures, reels and full videos for brands in Tamil and English.</p>
	<ul class="tools">${tools.map((t) => `<li>${t}</li>`).join('')}</ul>
	<div class="contact"><div><small>Email</small>Pavithranwv@gmail.com</div><div><small>Phone</small>+91 74022 76130 · +91 89403 83773</div><div><small>Website</small>${SITE.replace(/^https?:\/\//, '')}</div><div><small>Based in</small>Tirupur, Tamil Nadu</div></div>
</section>
${own.map(page).join('\n')}
<section class="pg end">
	<span class="tag">Open to work</span>
	<h2>Let’s make something together.</h2>
	<p>Freelance projects, full-time roles and collaborations.</p>
	<div class="contact"><div><small>Email</small>Pavithranwv@gmail.com</div><div><small>WhatsApp</small>+91 89403 83773</div><div><small>Website</small>${SITE.replace(/^https?:\/\//, '')}</div><div><small>LinkedIn</small>${esc(((SETTINGS && SETTINGS.contact && SETTINGS.contact.linkedin) || 'https://www.linkedin.com/in/pavithran-e-wv9465445/').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''))}</div></div>
</section>
<script src="/assets/js/portfolio-pdf.js"></script>
</body></html>
`;
  const dir = path.join(OUT, 'admin', 'portfolio-pdf');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
}

fs.writeFileSync(path.join(OUT, 'robots.txt'), `User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ${SITE}/sitemap.xml\n`);

// ---------- report ----------
const missing = [];
for (const p of projects) for (const src of [p.cover, ...p.images, p.before, ...p.pdfs.flatMap((x) => [x.file || '', x.thumb])]) {
  if (src && src.startsWith('/') && !fs.existsSync(path.join(OUT, src))) missing.push(`${p.slug}: ${src}`);
}
console.log(`Built ${projects.length} project(s): ${projects.map((p) => p.slug).join(', ') || 'none'}`);
for (const m of problems) console.warn('WARNING ' + m);
for (const m of missing) console.warn('WARNING missing file ' + m);

// Cue's answers (admin page → Cue assistant), with the jobs from the career timeline for its live numbers
if (CUE) {
  fs.writeFileSync(path.join(OUT, 'assets', 'cue.json'), JSON.stringify({
    welcome: CUE.welcome, welcome_chips: CUE.welcome_chips, answers: CUE.answers,
    jobs: CAREER.jobs.filter((j) => j.role && j.start).map((j) => ({ title: j.role, company: j.company, from: j.start, to: j.end || '', design: !!j.design })),
  }));
}

// ---------- site settings (admin page → Site settings, content/settings.json) ----------
// The pages keep their original details; this last step swaps in whatever was changed in the settings,
// on every built page, the Cue assistant and the styles.
const DEF = {
  email: 'Pavithranwv@gmail.com', phones: ['+91 74022 76130', '+91 89403 83773'], whatsapp: '918940383773', location: 'Tirupur, Tamil Nadu',
  linkedin: 'https://www.linkedin.com/in/pavithran-e-wv9465445/', instagram: 'https://www.instagram.com/ig_whitevamp/', youtube: 'https://www.youtube.com/@pvkcreationz',
  icons: { icon32: '/images/cropped-Site-Icon-New-1-32x32.png', icon180: '/images/cropped-Site-Icon-New-1-180x180.png', icon192: '/images/cropped-Site-Icon-New-1-192x192.png' },
  photo: '/images/21515369481-1024x1024.jpg',
  theme: { navy: '#163B58', navy_deep: '#0F2C43', navy_soft: '#24506F', gold: '#F2AB01', paper: '#F5F5F5', text: '#333333', font_display: 'Plus Jakarta Sans', font_body: 'Inter' },
};
const telOf = (p) => 'tel:' + String(p).replace(/[^\d+]/g, '');
const swap = (text, from, to) => (from && to && from !== to ? text.split(from).join(to) : text);
const fontQ = (f) => encodeURIComponent(f).replace(/%20/g, '+');
const urlOf = (file) => '/' + file.replace(/\\/g, '/').replace(/index\.html$/, '');
function settingsFix(text, kind, file) {
  const S = SETTINGS;
  if (!S) return text;
  const c = S.contact || {}, b = S.brand || {}, t = S.theme || {};
  if (kind === 'html' && !/^admin\/(?!edit\/)/.test(file)) {
    const url = urlOf(file);
    // Google & sharing
    const seo = (S.seo && S.seo.pages && S.seo.pages[url]) || null;
    if (seo) {
      if (seo.title) text = text.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(seo.title)}</title>`).replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${esc(seo.title)}$2`).replace(/(<meta name="twitter:title" content=")[^"]*(")/, `$1${esc(seo.title)}$2`);
      if (seo.description) text = text.replace(/(<meta name="description" content=")[^"]*(")/, `$1${esc(seo.description)}$2`).replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${esc(seo.description)}$2`).replace(/(<meta name="twitter:description" content=")[^"]*(")/, `$1${esc(seo.description)}$2`);
    }
    if (S.seo && S.seo.image) text = swap(text, `<meta property="og:image" content="${abs(DEF.photo)}">`, `<meta property="og:image" content="${abs(S.seo.image)}">`);
    // menu: header and footer
    if (Array.isArray(S.menu) && S.menu.length) {
      const items = (active) => S.menu.map((m) => `\n\t\t\t\t<li><a href="${esc(m.url)}"${m.url === active ? ' aria-current="page"' : ''}>${esc(m.label)}</a></li>`).join('') + '\n\t\t\t';
      text = text.replace(/(<ul class="nav-list">)([\s\S]*?)(<\/ul>)/, (all, a, inner, z) => {
        const cur = /<a href="([^"]+)" aria-current="page"/.exec(inner);
        return a + items(cur ? cur[1] : '') + z;
      });
      text = text.replace(/(<nav aria-label="Footer">\s*<h2 class="footer-h">[^<]*<\/h2>\s*<ul>)[\s\S]*?(<\/ul>)/, (all, a, z) => a + S.menu.map((m) => `\n\t\t\t\t\t<li><a href="${esc(m.url)}">${esc(m.label)}</a></li>`).join('') + '\n\t\t\t\t' + z);
    }
    // colours and fonts
    const th = Object.keys(DEF.theme).filter((k) => t[k] && t[k] !== DEF.theme[k]);
    if (th.length) {
      const v = (k) => t[k] || DEF.theme[k], vars = [];
      if (t.navy !== DEF.theme.navy || t.navy_deep !== DEF.theme.navy_deep || t.navy_soft !== DEF.theme.navy_soft) vars.push(`--navy:${v('navy')}`, `--navy-deep:${v('navy_deep')}`, `--navy-soft:${v('navy_soft')}`);
      if (t.gold !== DEF.theme.gold) vars.push(`--gold:${v('gold')}`);
      if (t.paper !== DEF.theme.paper) vars.push(`--paper:${v('paper')}`);
      if (t.text !== DEF.theme.text) vars.push(`--charcoal:${v('text')}`);
      if (t.font_display !== DEF.theme.font_display) vars.push(`--font-display:"${v('font_display')}",ui-sans-serif,system-ui,sans-serif`);
      if (t.font_body !== DEF.theme.font_body) vars.push(`--font-body:"${v('font_body')}",ui-sans-serif,system-ui,sans-serif`);
      if (t.font_display !== DEF.theme.font_display || t.font_body !== DEF.theme.font_body) {
        text = text.replace(/https:\/\/fonts\.googleapis\.com\/css2\?[^"]+/, `https://fonts.googleapis.com/css2?family=${fontQ(v('font_body'))}:wght@400;500;600&family=${fontQ(v('font_display'))}:wght@500;600;700;800&display=swap`);
      }
      text = text.replace('</head>', `<style id="pv-theme">:root{${vars.join(';')}}</style>\n</head>`).replace(/(<meta name="theme-color" content=")#163B58(")/g, `$1${v('navy')}$2`);
    }
    if (S.form_email && S.form_email !== DEF.email) text = swap(text, `formsubmit.co/${DEF.email}`, `formsubmit.co/${S.form_email}`);
  }
  if (kind !== 'css') {
    // contact details
    text = swap(text, `mailto:${DEF.email}`, c.email && `mailto:${c.email}`);
    text = swap(text, DEF.email, c.email);
    DEF.phones.forEach((p, i) => {
      const n = (c.phones || [])[i];
      if (!n) return;
      text = swap(text, telOf(p), telOf(n));
      text = swap(text, p, n);
      text = swap(text, p.replace(/\s/g, '\u00a0'), n);
    });
    const wa = String(c.whatsapp || '').replace(/\D/g, '');
    if (wa) text = swap(text, `wa.me/${DEF.whatsapp}`, `wa.me/${wa}`).replace(`var WA_NUMBER = '${DEF.whatsapp}'`, `var WA_NUMBER = '${wa}'`);
    ['linkedin', 'instagram', 'youtube'].forEach((k) => { text = swap(text, DEF[k], c[k]); });
    text = swap(text, DEF.location, c.location);
  }
  // logo, site icon and profile photo
  Object.keys(DEF.icons).forEach((k) => { text = swap(text, DEF.icons[k], b[k]); });
  text = swap(text, DEF.photo, b.photo);
  return text;
}
function applySettings() {
  if (!SETTINGS) return;
  fs.writeFileSync(path.join(OUT, 'assets', 'site-settings.json'), JSON.stringify({ construction: SETTINGS.construction, contact: SETTINGS.contact, brand: SETTINGS.brand }));
  const walk = (dir, rel) => fs.readdirSync(dir, { withFileTypes: true }).forEach((e) => {
    const f = path.join(dir, e.name), r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!/^(info-college|pdfjs|page-flip|images|pdfs)$/.test(e.name)) walk(f, r); return; }
    const kind = /\.html$/.test(e.name) ? 'html' : /\.css$/.test(e.name) ? 'css' : /^(assistant\.js|cue\.json)$/.test(e.name) ? 'js' : '';
    if (!kind) return;
    const s = fs.readFileSync(f, 'utf8'), out = settingsFix(s, kind, r);
    if (out !== s) fs.writeFileSync(f, out);
  });
  walk(OUT, '');
}

// ---------- click-to-edit copies (admin page → Edit website) ----------
// /admin/edit/<page> is the same page with every editable text and picture marked (lib/editable.mjs).
// The editor opens it, and the admin API writes changes back into src/<page>.
import('./lib/editable.mjs').then((ed) => {
  const dir = path.join(OUT, 'admin', 'edit');
  for (const p of ed.PAGES) {
    let s = ed.mark(fs.readFileSync(path.join(SRC, p.file), 'utf8'), p.file);
    for (const [k, v] of Object.entries(fills[p.file] || {})) s = s.split(k).join(v);
    s = s.replace('</head>', (heads[p.file] || '').replace(/<link rel="canonical"[^>]*>\n?/, '') + '\n<meta name="robots" content="noindex">\n</head>');
    s = marqueeFix(cvFix(s));
    const f = path.join(dir, p.file);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f, s);
  }
  fs.writeFileSync(path.join(dir, 'pages.json'), JSON.stringify(ed.PAGES.map(({ file, url, name }) => ({ file, url, name, edit: '/admin/edit/' + file }))));
  applySettings();
}).catch((e) => { console.error('Editor copies not made:', e.message); applySettings(); });
