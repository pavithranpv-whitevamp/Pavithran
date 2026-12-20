// The separate PDF viewer. Pages are drawn with pdf.js (src/assets/pdfjs/), so it works on phones
// that can't show a PDF inside a website. Only pages near the screen are drawn, to save memory.
// Opens as a book whose pages turn (src/assets/page-flip/); "All pages" shows them in a list, with zoom.
// Tri-folds (data-trifold) fold open in 3D instead: see trifold.js.
// Bi-folds (data-bifold) saved as two flat sheets are cut at the fold, so they open as a four-page book.
// It also shows booklets: photos from a project, one per page (data-images instead of data-pdf).
const box = document.getElementById('pages');
const msg = document.getElementById('msg');
const $ = (id) => document.getElementById(id);
const file = document.body.dataset.pdf;
const LIB = '/assets/pdfjs/';

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

let zoom = 1, current = 1, pages = [];
let book = null; // the open book: { flip, leaves, single, ... }, or null in the "All pages" list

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
	if (book) return;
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


// ---------- the book ----------
const middle = () => pages.map((p) => p.ratio).sort((a, b) => a - b)[Math.floor((pages.length - 1) / 2)];
// Pages of a very different shape (a flat print sheet after the folded panels) don't fit in a book; the list still has them.
// A bi-fold's flat sheets are [ back | cover ] and [ inside left | inside right ]: cut them into pages in reading order.
let halves = null;
const bifold = () => {
	if (!('bifold' in document.body.dataset) || pages.length !== 2 || pages.some((p) => p.ratio < 1.15)) return null;
	const half = (sheet, right) => ({ sheet, right, pdf: sheet.pdf, src: sheet.src, ratio: sheet.ratio / 2 });
	const [out, inn] = pages;
	return halves = halves || [half(out, true), half(inn, false), half(inn, true), half(out, false)];
};
// show one half of a sheet's picture
const place = (p, im) => { if (p.sheet) im.style.cssText = `width:200%;max-width:none;height:100%;object-fit:fill;margin-left:${p.right ? '-100%' : '0'}`; return im; };
const bookPages = () => { if (bifold()) return halves; const m = middle(); return pages.filter((p) => p.ratio / m < 1.35 && m / p.ratio < 1.35); };

function drop(l) {
	if (l.task) l.task.cancel();
	if (l.url) URL.revokeObjectURL(l.url);
	l.task = l.url = null; l.el.replaceChildren();
}

// Draw the pages around the open one; drop the ones far away to save memory.
function fillLeaves() {
	const b = book, at = b.flip.getCurrentPageIndex();
	b.leaves.forEach((l, i) => {
		const near = Math.abs(i - at) <= 4;
		if (!l.p.pdf) { if (near && !l.el.firstChild) { const im = new Image(); im.alt = ''; im.draggable = false; im.src = l.p.src; l.el.append(place(l.p, im)); } return; }
		if (!near) { drop(l); return; }
		if (l.task) return;
		const base = l.p.pdf.getViewport({ scale: 1 });
		const scale = Math.min((Math.min(b.w, b.h * l.p.ratio) * (l.p.sheet ? 2 : 1) / base.width) * Math.min(window.devicePixelRatio || 1, 2) * 1.15, Math.sqrt(8e6 / (base.width * base.height)));
		const viewport = l.p.pdf.getViewport({ scale }), canvas = document.createElement('canvas');
		canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
		const task = l.task = l.p.pdf.render({ canvas, canvasContext: canvas.getContext('2d'), viewport });
		// as a picture, because the turning page is a copy and a copied canvas comes out blank
		task.promise.then(() => new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.93))).then((blob) => {
			canvas.width = canvas.height = 0;
			if (l.task !== task || !blob) return;
			const im = new Image();
			im.alt = ''; im.draggable = false; im.src = l.url = URL.createObjectURL(blob);
			l.el.replaceChildren(place(l.p, im));
		}, (e) => { if (e.name !== 'RenderingCancelledException') console.error(e); });
	});
}

// A closed book shows only its front (or back) cover, so slide that page to the middle.
function centre(i) {
	const b = book, n = b.leaves.length;
	const x = b.single ? 0 : i === 0 ? -25 : i === n - 1 && n % 2 === 0 ? 25 : 0;
	b.move.style.transform = `translateX(${x}%)`;
}

function bookCount() {
	const b = book, n = b.leaves.length, i = b.flip.getCurrentPageIndex();
	const two = !b.single && i > 0 && i + 1 < n;
	current = pages.indexOf(b.leaves[i].p.sheet || b.leaves[i].p) + 1;
	$('count').textContent = (two ? `${i + 1}–${i + 2}` : i + 1) + ' / ' + n;
	$('prev').disabled = i === 0; $('next').disabled = (two ? i + 1 : i) >= n - 1;
}

function turn(d) {
	if (book.tri) { book.tri.turn(d); return; }
	const b = book, n = b.leaves.length, i = b.flip.getCurrentPageIndex();
	if (b.flip.getState() !== 'read') return;
	if (d > 0 ? $('next').disabled : $('prev').disabled) return;
	const to = b.single ? i + d : d > 0 ? (i === 0 ? 1 : i + 2) : Math.max(0, i === 1 ? 0 : i - 2);
	centre(Math.min(n - 1, to));
	if (calm) { b.flip.turnToPage(to); } else if (d > 0) { b.flip.flipNext('bottom'); } else { b.flip.flipPrev('bottom'); }
}

// ---------- the tri-fold ----------
// The two widest sheets, in order: the outside, then the inside
const flatSheets = () => ('trifold' in document.body.dataset ? pages.filter((p) => p.ratio > 1.15).slice(0, 2) : []);
let trifold = null; // trifold.js, once loaded
let lastStop = 0;

function openTri() {
	const [out, inn] = flatSheets(), host = $('book');
	box.hidden = true; host.hidden = false;
	out.url = out.src || out.url; inn.url = inn.src || inn.url;
	const t = trifold.openTrifold(host, { outside: out, inside: inn, ratio: out.ratio, start: lastStop, calm, onStop: (i, name, n) => {
		lastStop = i; current = pages.indexOf(i === 1 || i === 2 ? inn : out) + 1;
		$('count').textContent = name;
		$('prev').disabled = i === 0; $('next').disabled = i === n - 1;
		if (i) $('tip').hidden = true;
	} });
	book = { tri: t, W: innerWidth, H: innerHeight };
	document.body.classList.add('is-book', 'is-tri');
	$('view').textContent = `All ${pages.length} pages`;
	for (const p of [out, inn]) {
		if (p.url || !p.pdf) continue;
		const base = p.pdf.getViewport({ scale: 1 });
		const scale = Math.min((t.px / base.width) * Math.min(window.devicePixelRatio || 1, 2), Math.sqrt(11e6 / (base.width * base.height)));
		const viewport = p.pdf.getViewport({ scale }), canvas = document.createElement('canvas');
		canvas.width = Math.floor(viewport.width); canvas.height = Math.floor(viewport.height);
		p.pdf.render({ canvas, canvasContext: canvas.getContext('2d'), viewport }).promise
			.then(() => new Promise((ok) => canvas.toBlob(ok, 'image/jpeg', 0.93)))
			.then((blob) => { canvas.width = canvas.height = 0; if (blob) { p.url = URL.createObjectURL(blob); if (book && book.tri) book.tri.setImages(); } })
			.catch((e) => console.error(e));
	}
}

let PageFlip = null;
function openBook() {
	closeBook();
	if (trifold) { openTri(); return; }
	const list = bookPages(), host = $('book'), ratio = bifold() ? halves[0].ratio : middle();
	box.hidden = true; host.hidden = false;
	const cs = getComputedStyle(host);
	const W = host.clientWidth - parseFloat(cs.paddingLeft) * 2, H = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
	// two pages side by side on wide screens; one page at a time on phones and for wide pages
	const single = W < 640 || ratio > 1.15;
	const h = Math.floor(Math.min(H, W / (single ? 1 : 2) / ratio)), w = Math.floor(h * ratio);
	const move = document.createElement('div'), root = document.createElement('div');
	move.className = 'book-move' + (single ? ' is-single' : '');
	move.style.width = (single ? w : w * 2) + 'px'; move.style.height = h + 'px';
	move.append(root); host.replaceChildren(move);
	const leaves = list.map((p) => {
		const el = document.createElement('div');
		el.className = 'leaf'; el.setAttribute('role', 'img'); el.setAttribute('aria-label', `Page ${list.indexOf(p) + 1}`);
		return { p, el, task: null };
	});
	root.append(...leaves.map((l) => l.el));
	const start = Math.max(0, list.findIndex((p) => (p.sheet || p) === pages[current - 1]));
	const flip = new PageFlip(root, {
		width: w, height: h, size: 'fixed', showCover: true, usePortrait: single, startPage: start,
		flippingTime: 800, maxShadowOpacity: 0.45, mobileScrollSupport: false, swipeDistance: 20, showPageCorners: !calm, autoSize: false,
	});
	flip.loadFromHTML(leaves.map((l) => l.el));
	leaves.forEach((l, i) => flip.getPage(i).setDensity('soft')); // covers bend like paper, not like board
	// Two things the library gets wrong while a page turns, put right after each frame it draws.
	const render = flip.getRender(), frame = render.drawFrame;
	render.drawFrame = function () {
		frame.call(this);
		const sheet = this.flippingPage, forward = this.direction === 0;
		if (!sheet) return;
		if (single) {
			// one page on screen: the back of the sheet was a second copy of the same page; show paper instead
			if (forward) sheet.getElement().classList.add('is-back');
			return;
		}
		// turning to a cover: nothing lies underneath, so the old page stayed put until the end; cut away what has lifted
		if (this.bottomPage !== sheet) return;
		const old = forward ? this.rightPage : this.leftPage, calc = flip.getFlipController().calc;
		if (!old || old === sheet || !calc) return;
		const lifted = calc.getBottomClipArea().filter(Boolean).map((q) => `${(forward ? q.x : w - q.x).toFixed(1)} ${q.y.toFixed(1)}`);
		if (lifted.length > 2) old.getElement().style.clipPath = `path(evenodd, "M0 0H${w}V${h}H0Z M${lifted.join('L')}Z")`;
		this.outerShadow.style.display = 'none'; // no page there for it to fall on
	};
	// With one page on screen the library only turns it if dragged right off the edge; a third of the way is enough.
	if (single) {
		const fc = flip.getFlipController(), stop = fc.stopMove;
		fc.stopMove = function () {
			const pos = this.calc && this.calc.getPosition(), r = this.getBoundsRect();
			if (pos && pos.x > 0 && pos.x < r.pageWidth * 0.67 && this.state === 'user_fold') {
				this.animateFlippingTo(pos, { x: -r.pageWidth, y: this.calc.getCorner() === 'bottom' ? r.height : 0 }, true);
			} else { stop.call(this); }
		};
	}
	// the library skips quick taps on touch screens: right half = next page, left half = back
	let tap = null;
	root.addEventListener('touchstart', (e) => { const t = e.changedTouches[0]; tap = e.touches.length === 1 ? { x: t.clientX, y: t.clientY, at: Date.now() } : null; }, { passive: true });
	root.addEventListener('touchend', (e) => {
		const t = e.changedTouches[0];
		if (!tap || Date.now() - tap.at > 240 || Math.hypot(t.clientX - tap.x, t.clientY - tap.y) > 10) return;
		const r = root.getBoundingClientRect();
		turn(t.clientX < r.left + r.width * (single ? 0.35 : 0.5) ? -1 : 1);
	});
	book = { flip, leaves, single, move, w, h, W: innerWidth, H: innerHeight };
	document.body.classList.add('is-book');
	const sync = () => { centre(flip.getCurrentPageIndex()); bookCount(); fillLeaves(); };
	flip.on('flip', () => { $('tip').hidden = true; sync(); });
	sync();
	$('view').textContent = bifold() ? 'Flat sheets' : `All ${pages.length} pages`;
}

function closeBook() {
	if (!book) return;
	const b = book; book = null;
	if (b.tri) { b.tri.destroy(); } else {
		b.leaves.forEach(drop);
		try { b.flip.destroy(); } catch (e) { /* already gone */ }
	}
	$('book').replaceChildren(); $('book').hidden = true; $('tip').hidden = true; box.hidden = false;
	document.body.classList.remove('is-book', 'is-tri');
	$('view').textContent = trifold ? 'Fold' : 'Book';
}

// Leave the book for the list, at the same page
function openList(z) {
	const at = current;
	closeBook();
	zoom = z || 1; current = at; layout();
	box.scrollTop = pages[at - 1].el.offsetTop - 16;
	count();
}

$('view').onclick = () => { if (book) { openList(1); } else { openBook(); } };
$('prev').onclick = () => (book ? turn(-1) : go(current - 1));
$('next').onclick = () => (book ? turn(1) : go(current + 1));
$('in').onclick = () => (book ? openList(1.5) : setZoom(zoom + 0.5));
$('out').onclick = () => setZoom(zoom - 0.5);
$('fit').onclick = () => setZoom(1);
document.addEventListener('keydown', (e) => {
	if (e.ctrlKey || e.metaKey || e.altKey) return;
	if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); $('next').onclick(); }
	if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); $('prev').onclick(); }
	if (e.key === '+' || e.key === '=') $('in').onclick();
	if (e.key === '-' && !book) setZoom(zoom - 0.5);
	if (e.key === '0' && !book) setZoom(1);
});

function start(list) {
	pages = list;
	msg.remove();
	box.append(...pages.map((p) => p.el));
	$('bar').hidden = false;
	layout(); count();
	box.addEventListener('scroll', count, { passive: true });
	let t; window.addEventListener('resize', () => { clearTimeout(t); t = setTimeout(() => {
		if (!book) { layout(); count(); return; }
		// a phone's address bar sliding away is not worth rebuilding the book for
		if (innerWidth !== book.W || Math.abs(innerHeight - book.H) > 120) openBook();
	}, 150); });
	if (flatSheets().length === 2) {
		import('/assets/js/trifold.js').then((m) => {
			trifold = m;
			$('view').hidden = false;
			if (!box.scrollTop) current = 1; // short pages all fit on a phone screen, which counted as being at the end
			openBook();
			if (!calm) { $('tip').textContent = 'Tap, drag or swipe to unfold'; $('tip').hidden = false; }
		}).catch((e) => console.error(e));
	} else if (bookPages().length > 1) {
		import('/assets/page-flip/page-flip.module.js').then((m) => {
			PageFlip = m.PageFlip;
			$('view').hidden = false;
			if (!box.scrollTop) current = 1; // short pages all fit on a phone screen, which counted as being at the end
			openBook();
			if (!calm) $('tip').hidden = false;
		}).catch((e) => console.error(e)); // the list still works without it
	}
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
				return { el, ratio, src };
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
