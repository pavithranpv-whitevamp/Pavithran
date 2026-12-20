// The separate PDF viewer. Pages are drawn with pdf.js (src/assets/pdfjs/), so it works on phones
// that can't show a PDF inside a website. Only pages near the screen are drawn, to save memory.
// It also shows booklets: photos from a project, one per page (data-images instead of data-pdf).
const box = document.getElementById('pages');
const msg = document.getElementById('msg');
const $ = (id) => document.getElementById(id);
const file = document.body.dataset.pdf;
const LIB = '/assets/pdfjs/';

let zoom = 1, current = 1, pages = [];

const fitWidth = (p) => {
	const cs = getComputedStyle(box);
	const w = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
	// whole width on phones; on a wide screen also keep a full page in view
	const h = box.clientHeight - 32;
	return box.clientWidth < 700 ? w : Math.min(w, Math.max(h * p.ratio, Math.min(w, 560)));
};

async function draw(p) {
	const width = Math.round(p.el.clientWidth);
	if (!p.pdf || !p.near || p.drawn === width) return;
	p.drawn = width;
	if (p.task) p.task.cancel();
	const base = p.pdf.getViewport({ scale: 1 });
	let scale = (width / base.width) * Math.min(window.devicePixelRatio || 1, 2);
	scale = Math.min(scale, Math.sqrt(12e6 / (base.width * base.height))); // phones refuse very large canvases
	const viewport = p.pdf.getViewport({ scale });
	const canvas = document.createElement('canvas');
	canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
	const task = p.task = p.pdf.render({ canvas, canvasContext: canvas.getContext('2d'), viewport });
	try {
		await task.promise;
		if (p.task === task && p.near) p.el.replaceChildren(canvas);
	} catch (e) {
		if (e.name !== 'RenderingCancelledException') { p.drawn = 0; console.error(e); }
	}
}

function clear(p) {
	if (p.task) p.task.cancel();
	p.task = null; p.drawn = 0;
	const c = p.el.querySelector('canvas');
	if (c) { c.width = c.height = 0; c.remove(); }
}

function layout() {
	const at = pages[current - 1];
	const inside = at ? (box.scrollTop - at.el.offsetTop) / (at.el.offsetHeight || 1) : 0;
	const midX = (box.scrollLeft + box.clientWidth / 2) / (box.scrollWidth || 1);
	for (const p of pages) {
		const w = fitWidth(p) * zoom;
		p.el.style.width = w + 'px'; p.el.style.height = w / p.ratio + 'px';
	}
	if (at) box.scrollTop = at.el.offsetTop + inside * at.el.offsetHeight;
	box.scrollLeft = midX * box.scrollWidth - box.clientWidth / 2;
	$('fit').textContent = Math.round(zoom * 100) + '%';
	$('out').disabled = zoom <= 1; $('in').disabled = zoom >= 4;
	pages.forEach(draw);
}

function count() {
	const mid = box.scrollTop + box.clientHeight / 2;
	let n = pages.findIndex((p) => p.el.offsetTop + p.el.offsetHeight + 8 > mid) + 1;
	const atEnd = box.scrollTop > 0 && box.scrollTop + box.clientHeight >= box.scrollHeight - 2;
	current = atEnd || !n ? pages.length : n;
	$('count').textContent = current + ' / ' + pages.length;
	$('prev').disabled = current === 1; $('next').disabled = current === pages.length;
}

const go = (n) => {
	const p = pages[n - 1];
	if (p) box.scrollTo({ top: p.el.offsetTop - 16, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};
const setZoom = (z) => { zoom = Math.max(1, Math.min(4, z)); layout(); count(); };

$('prev').onclick = () => go(current - 1);
$('next').onclick = () => go(current + 1);
$('in').onclick = () => setZoom(zoom + 0.5);
$('out').onclick = () => setZoom(zoom - 0.5);
$('fit').onclick = () => setZoom(1);
document.addEventListener('keydown', (e) => {
	if (e.ctrlKey || e.metaKey || e.altKey) return;
	if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); go(current + 1); }
	if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); go(current - 1); }
	if (e.key === '+' || e.key === '=') setZoom(zoom + 0.5);
	if (e.key === '-') setZoom(zoom - 0.5);
	if (e.key === '0') setZoom(1);
});

function start(list) {
	pages = list;
	msg.remove();
	box.append(...pages.map((p) => p.el));
	$('bar').hidden = false;
	layout(); count();
	box.addEventListener('scroll', count, { passive: true });
	let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => { layout(); count(); }, 120); });
}
function pageBox(i, total) {
	const el = document.createElement('div');
	el.className = 'page'; el.dataset.n = i + 1;
	el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'Page ' + (i + 1) + ' of ' + total);
	return el;
}

(async () => {
	try {
		if (document.body.dataset.images) {
			const list = JSON.parse(document.body.dataset.images);
			start(list.map(([src, ratio], i) => {
				const el = pageBox(i, list.length), img = new Image();
				img.alt = ''; img.decoding = 'async'; img.loading = i < 2 ? 'eager' : 'lazy'; img.src = src;
				el.append(img);
				return { el, ratio };
			}));
			return;
		}
		const pdfjs = await import(LIB + 'pdf.min.mjs');
		pdfjs.GlobalWorkerOptions.workerSrc = LIB + 'pdf.worker.min.mjs';
		const doc = await pdfjs.getDocument({ url: file, wasmUrl: LIB + 'wasm/', iccUrl: LIB + 'iccs/', standardFontDataUrl: LIB + 'standard_fonts/' }).promise;
		const loaded = await Promise.all(Array.from({ length: doc.numPages }, (_, i) => doc.getPage(i + 1)));
		const near = new IntersectionObserver((es) => es.forEach((e) => {
			const p = pages[+e.target.dataset.n - 1];
			p.near = e.isIntersecting;
			p.near ? draw(p) : clear(p);
		}), { root: box, rootMargin: '100% 0px' });
		start(loaded.map((pdf, i) => {
			const v = pdf.getViewport({ scale: 1 });
			return { pdf, el: pageBox(i, doc.numPages), ratio: v.width / v.height, near: false, drawn: 0, task: null };
		}));
		pages.forEach((p) => near.observe(p.el));
	} catch (e) {
		console.error(e);
		msg.textContent = 'These pages could not be shown. Please refresh and try again.';
		if (!msg.isConnected) box.prepend(msg);
	}
})();
