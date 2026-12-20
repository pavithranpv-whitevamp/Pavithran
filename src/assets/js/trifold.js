// A tri-fold brochure that folds like the printed one. It needs the two flat sheets:
//   outside: [ inner flap | back | front cover ]     inside: [ left | middle | right ]
// Four stops: 0 closed (cover) -> 1 cover opened -> 2 fully open -> 3 turned over, showing the whole outside.
// "pos" is where we are between stops (dragging moves it freely) and always eases to "goal".
const STOPS = ['Cover', 'Opening', 'Inside', 'Outside'];
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a + (b - a) * t;

export function openTrifold(host, { outside, inside, ratio, start = 0, calm, onStop }) {
	const cs = getComputedStyle(host);
	const W = host.clientWidth - parseFloat(cs.paddingLeft) * 2, H = host.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
	const panel = ratio / 3; // one panel, width / height
	const h = Math.floor(Math.min(H * 0.97, (W * 0.94) / panel)), w = Math.floor(h * panel);
	// how far to shrink so one, two or three panels fit across the screen
	const fit = (n) => Math.min(1, (W * (n === 1 ? 1 : 0.97)) / (w * n));
	const SCALE = [fit(1), fit(2), fit(3), fit(3)], SHIFT = [0, 0.5, 0, 0];

	const make = (cls, parent) => { const d = document.createElement('div'); d.className = cls; parent.append(d); return d; };
	const stage = document.createElement('div'); stage.className = 'tri-stage';
	stage.style.width = w + 'px'; stage.style.height = h + 'px';
	stage.setAttribute('role', 'img');
	const tri = make('tri', stage), faces = [];
	const side = (name, inAt, outAt) => {
		const p = make('tri-panel tri-panel--' + name, tri);
		const a = make('tri-face tri-face--in', p), b = make('tri-face tri-face--out', p);
		a.style.setProperty('--at', inAt); b.style.setProperty('--at', outAt);
		faces.push([a, inside], [b, outside]);
		return { p, a, b };
	};
	const M = side('m', 1, 1), R = side('r', 2, 0), L = side('l', 0, 2);
	host.replaceChildren(stage);
	const setImages = () => faces.forEach(([el, sheet]) => {
		if (!sheet.url || el.firstChild) return;
		const im = new Image(); im.alt = ''; im.draggable = false; im.src = sheet.url; el.append(im);
	});
	setImages();

	let pos = start, goal = start, raf = 0, last = 0, drag = null, stop = -1, gone = false;
	const render = () => {
		const a = ease(clamp(pos)), b = ease(clamp(pos - 1)), c = ease(clamp(pos - 2));
		const left = mix(179.5, 0, a), right = mix(179.2, 0, b), spin = c * 180;
		const i = Math.min(2, Math.floor(pos)), t = ease(clamp(pos - i));
		const scale = mix(SCALE[i], SCALE[i + 1], t), shift = mix(SHIFT[i], SHIFT[i + 1], t);
		tri.style.transform = `translateX(${(shift * w * scale).toFixed(2)}px) scale(${scale.toFixed(4)}) rotateY(${spin.toFixed(2)}deg)`;
		// paper has thickness: the folded panels sit a little above the middle one, the cover on top
		L.p.style.transform = `translateZ(${(7 * (1 - a) + 0.2).toFixed(2)}px) rotateY(${left.toFixed(2)}deg)`;
		R.p.style.transform = `translateZ(${(2 * (1 - b)).toFixed(2)}px) rotateY(${(-right).toFixed(2)}deg)`;
		const dim = (deg) => (Math.abs(Math.sin((deg * Math.PI) / 180)) * 0.42).toFixed(3), turn = dim(spin);
		L.a.style.setProperty('--shade', Math.max(dim(left), turn)); L.b.style.setProperty('--shade', Math.max(dim(left), turn));
		R.a.style.setProperty('--shade', Math.max(dim(right), turn)); R.b.style.setProperty('--shade', Math.max(dim(right), turn));
		// the middle is in the shadow of whatever still leans over it
		M.a.style.setProperty('--shade', Math.max(0.3 * (1 - b) * (a > 0.02 ? 1 : 0), turn)); M.b.style.setProperty('--shade', turn);
		const at = Math.round(pos);
		if (at !== stop) { stop = at; stage.setAttribute('aria-label', 'Tri-fold brochure: ' + STOPS[at]); onStop(at, STOPS[at], STOPS.length); }
	};
	const tick = (now) => {
		raf = 0;
		if (gone) return;
		const dt = last ? Math.min(50, now - last) : 16; last = now;
		if (!drag) {
			// steady speed with soft ends, about 0.9 s a fold
			const step = calm ? 9 : dt / 900;
			pos = Math.abs(goal - pos) <= step ? goal : pos + Math.sign(goal - pos) * step;
		}
		render();
		if (pos !== goal && !drag) wake(); else last = 0;
	};
	const wake = () => { if (!raf) raf = requestAnimationFrame(tick); };
	const turn = (d) => { goal = clamp((d > 0 ? Math.floor(goal + 1e-6) : Math.ceil(goal - 1e-6)) + d, 0, 3); wake(); };

	const down = (e) => { if (e.button) return; drag = { x: e.clientX, from: pos, moved: false, at: Date.now() }; };
	const move = (e) => {
		if (!drag) return;
		const dx = e.clientX - drag.x;
		if (!drag.moved && Math.abs(dx) < 6) return;
		drag.moved = true; stage.classList.add('is-drag');
		pos = clamp(drag.from - dx / Math.max(160, w * 0.9), Math.max(0, Math.ceil(drag.from) - 1), Math.min(3, Math.floor(drag.from) + 1));
		wake();
	};
	const up = (e) => {
		if (!drag) return;
		const d = drag; drag = null; stage.classList.remove('is-drag');
		if (d.moved) {
			const went = pos - d.from; // a quarter of the way is enough to finish the fold
			goal = Math.abs(went) > 0.25 ? (went > 0 ? Math.ceil(pos) : Math.floor(pos)) : Math.round(d.from);
			wake();
		} else if (e.type === 'pointerup' && host.contains(e.target)) {
			const r = host.getBoundingClientRect();
			turn(e.clientX < r.left + r.width * 0.35 ? -1 : 1);
		}
	};
	stage.addEventListener('pointerdown', down);
	window.addEventListener('pointermove', move); window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up);
	render();
	return {
		turn, setImages, get stop() { return stop; }, get goal() { return goal; },
		px: Math.ceil(w * 3), // how wide a sheet is at full size
		destroy() {
			gone = true; cancelAnimationFrame(raf); host.replaceChildren();
			window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up);
		},
	};
}
