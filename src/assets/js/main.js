(function () {
	'use strict';

	var root = document.documentElement;

	// Preloader: shown on the first page of a visit, then skipped so navigation stays instant.
	var pl = document.getElementById('preloader');
	function finishPreloader() {
		root.classList.add('pl-done');
		try { sessionStorage.setItem('pvcPl', '1'); } catch (e) {}
		if (pl) {
			setTimeout(function () { if (pl.parentNode) { pl.parentNode.removeChild(pl); } }, 1100);
		}
	}
	if (!pl || root.classList.contains('pl-skip')) {
		finishPreloader();
	} else {
		var counter = document.getElementById('pl-count');
		var t0 = Date.now();
		var countUp = function () {
			var p = Math.min(1, (Date.now() - t0) / 1200);
			if (counter) { counter.textContent = Math.round(p * 100); }
			if (p < 1) { requestAnimationFrame(countUp); }
		};
		requestAnimationFrame(countUp);
		var release = function () {
			var elapsed = Date.now() - t0;
			setTimeout(finishPreloader, Math.max(0, 1250 - elapsed)); // brief minimum so the icon is seen, never longer than needed
		};
		if (document.readyState === 'complete') { release(); } else { window.addEventListener('load', release); }
	}

	// Mouse-follower: a dot that tracks the pointer and a ring that trails it.
	// Only on devices with a real mouse, and not for people who ask for reduced motion.
	var hasMouse = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
	var calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	if (hasMouse && !calm) {
		var dot = document.createElement('span');
		var ring = document.createElement('span');
		dot.className = 'cursor-dot';
		ring.className = 'cursor-ring';
		dot.setAttribute('aria-hidden', 'true');
		ring.setAttribute('aria-hidden', 'true');
		document.body.appendChild(ring);
		document.body.appendChild(dot);

		var x = 0, y = 0, rx = 0, ry = 0, running = false, seen = false;
		var tick = function () {
			rx += (x - rx) * 0.16;
			ry += (y - ry) * 0.16;
			ring.style.transform = 'translate3d(' + rx + 'px,' + ry + 'px,0)';
			if (Math.abs(x - rx) > 0.1 || Math.abs(y - ry) > 0.1) {
				requestAnimationFrame(tick);
			} else {
				running = false;
			}
		};
		// a video takes over the mouse, so hide the follower instead of leaving it stuck on top
		var onVideo = function (e) { return e.target && e.target.closest && e.target.closest('iframe, .yv'); };
		document.addEventListener('mousemove', function (e) {
			if (onVideo(e)) { root.classList.remove('cursor-on'); return; }
			x = e.clientX;
			y = e.clientY;
			dot.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
			if (!seen) { seen = true; rx = x; ry = y; }
			root.classList.add('cursor-on');
			if (!running) { running = true; requestAnimationFrame(tick); }
		}, { passive: true });
		root.addEventListener('mouseleave', function () { root.classList.remove('cursor-on'); });
		document.addEventListener('mouseover', function (e) {
			if (onVideo(e)) { root.classList.remove('cursor-on'); }
			var t = e.target;
			var onLink = !!(t && t.closest && t.closest('a, button, [role="button"], input, textarea, select, label, summary, .card'));
			root.classList.toggle('cursor-link', onLink);
		});
		document.addEventListener('mousedown', function () { root.classList.add('cursor-down'); });
		document.addEventListener('mouseup', function () { root.classList.remove('cursor-down'); });
	}

	// Interactive background: reacts to mouse movement and page scroll (static for reduced motion)
	if (!calm) {
		var fx = document.createElement('div');
		fx.className = 'bg-fx';
		fx.setAttribute('aria-hidden', 'true');
		fx.innerHTML = '<i class="bg-dots"></i><i class="bg-blob bg-b1"></i><i class="bg-blob bg-b2"></i><i class="bg-blob bg-b3"></i><i class="bg-spot"></i>';
		document.body.insertBefore(fx, document.body.firstChild);
		var tmx = window.innerWidth / 2, tmy = window.innerHeight / 2, smx = tmx, smy = tmy, ssy = window.scrollY, tsy = ssy, fxRun = false;
		var fxTick = function () {
			smx += (tmx - smx) * 0.1;
			smy += (tmy - smy) * 0.1;
			ssy += (tsy - ssy) * 0.12;
			root.style.setProperty('--mx', smx.toFixed(1) + 'px');
			root.style.setProperty('--my', smy.toFixed(1) + 'px');
			root.style.setProperty('--nx', ((smx / window.innerWidth) * 2 - 1).toFixed(3));
			root.style.setProperty('--ny', ((smy / window.innerHeight) * 2 - 1).toFixed(3));
			root.style.setProperty('--sy', ssy.toFixed(1));
			if (Math.abs(tmx - smx) > 0.3 || Math.abs(tmy - smy) > 0.3 || Math.abs(tsy - ssy) > 0.3) {
				requestAnimationFrame(fxTick);
			} else {
				fxRun = false;
			}
		};
		var fxGo = function () { if (!fxRun) { fxRun = true; requestAnimationFrame(fxTick); } };
		document.addEventListener('mousemove', function (e) { tmx = e.clientX; tmy = e.clientY; fxGo(); }, { passive: true });
		window.addEventListener('scroll', function () { tsy = window.scrollY; fxGo(); }, { passive: true });
		fxGo();
	}

	// Mobile menu
	var header = document.getElementById('site-header');
	var toggle = document.querySelector('.nav-toggle');
	if (header && toggle) {
		toggle.addEventListener('click', function () {
			var open = header.classList.toggle('nav-open');
			toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
		});
		document.addEventListener('keydown', function (e) {
			if (e.key === 'Escape' && header.classList.contains('nav-open')) {
				header.classList.remove('nav-open');
				toggle.setAttribute('aria-expanded', 'false');
				toggle.focus();
			}
		});
	}

	// Under construction is on and this browser is unlocked: a small note, with a way to lock again
	if (/(?:^|;\s*)pvHidden=1/.test(document.cookie)) {
		var hid = document.createElement('a');
		hid.href = '/__lock'; hid.className = 'uc-note';
		hid.innerHTML = '<b>Hidden from visitors</b> Only you can see this &middot; Lock';
		hid.title = 'Visitors see the Under construction page. Tap to lock this browser again.';
		document.body.appendChild(hid);
	}

	// "Watch showreel" button in the hero: scroll to the showreel and start it
	document.querySelectorAll('.reel-btn').forEach(function (b) {
		b.addEventListener('click', function (e) {
			var sec = document.getElementById('showreel'); if (!sec) { return; }
			e.preventDefault();
			sec.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' });
			setTimeout(function () {
				var yt = sec.querySelector('.yt-lite'), v = sec.querySelector('video');
				if (yt) { yt.click(); } else if (v) { v.play().catch(function () {}); }
			}, calm ? 0 : 600);
		});
	});

	// Visitor counter (admin page → Visitors): each page counts once per visit. No cookies, nothing personal.
	// Not counted: the 404 page, automated browsers, and any browser that has opened the admin page.
	(function () {
		try {
			if (navigator.webdriver || !navigator.sendBeacon || document.querySelector('.nf-path')) { return; }
			if (localStorage.getItem('pvMe') || sessionStorage.getItem('pvHit:' + location.pathname)) { return; }
			sessionStorage.setItem('pvHit:' + location.pathname, '1');
			var outside = document.referrer && new URL(document.referrer).host !== location.host;
			var came = sessionStorage.getItem('pvFrom');
			if (came === null) { came = outside ? document.referrer : ''; sessionStorage.setItem('pvFrom', came); }
			navigator.sendBeacon('/api/hit', JSON.stringify({ p: location.pathname, r: came }));
		} catch (e) {}
	})();

	// Portfolio tabs: Work / Unsolicited Redesigns (both stay visible if JavaScript is off)
	var tabs = Array.prototype.slice.call(document.querySelectorAll('.pf-tab'));
	if (tabs.length) {
		var openTab = function (id, push) {
			var tab = tabs.filter(function (t) { return t.getAttribute('aria-controls') === id; })[0] || tabs[0];
			tabs.forEach(function (t) {
				var on = t === tab;
				t.setAttribute('aria-selected', on ? 'true' : 'false');
				t.tabIndex = on ? 0 : -1;
				var panel = document.getElementById(t.getAttribute('aria-controls'));
				if (panel) { panel.hidden = !on; }
				if (on && panel) { panel.querySelectorAll('.reveal').forEach(function (el) { el.classList.add('is-in'); }); }
			});
			if (push && history.replaceState) { history.replaceState(null, '', '#' + tab.getAttribute('aria-controls')); }
			return tab;
		};
		tabs.forEach(function (t, i) {
			t.addEventListener('click', function (e) { e.preventDefault(); openTab(t.getAttribute('aria-controls'), true); });
			t.addEventListener('keydown', function (e) {
				var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
				if (!d) { return; }
				e.preventDefault();
				openTab(tabs[(i + d + tabs.length) % tabs.length].getAttribute('aria-controls'), true).focus();
			});
		});
		openTab((location.hash || '').slice(1), false);
	}

	// Portfolio filters: each tab has its own category buttons; the software dock works with the Work tab
	// (all projects stay visible if JavaScript is off)
	var apps = document.querySelectorAll('[data-sw-filter]');
	var swStatus = document.querySelector('.sw-status-txt');
	var scopes = {};
	var scopeOf = function (scope) {
		if (!scopes[scope]) {
			scopes[scope] = { cat: 'all', sw: '', label: '', items: document.querySelectorAll('[data-scope="' + scope + '"] > [data-cats]') };
		}
		return scopes[scope];
	};
	var applyFilters = function (scope) {
		var cur = scopeOf(scope), shown = 0;
		cur.items.forEach(function (c) {
			var cats = (c.getAttribute('data-cats') || '').split(' ');
			var sws = (c.getAttribute('data-sw') || '').split(' ');
			c.hidden = !((cur.cat === 'all' || cats.indexOf(cur.cat) !== -1) && (!cur.sw || sws.indexOf(cur.sw) !== -1));
			if (!c.hidden) { c.classList.add('is-in'); shown++; }
			// The tag shows the category you're looking at; "All" shows the main one.
			var tag = c.querySelector('.card-cat');
			if (tag) { tag.textContent = cur.cat === 'all' ? (c.getAttribute('data-main') || tag.textContent) : cur.label; }
		});
		if (swStatus && scope === 'work') {
			var active = cur.sw && document.querySelector('[data-sw-filter="' + cur.sw + '"]');
			swStatus.parentNode.classList.toggle('is-on', !!active);
			swStatus.textContent = active
				? (shown ? shown + (shown === 1 ? ' project' : ' projects') + ' made in ' + active.getAttribute('data-sw-name') : 'Nothing made in ' + active.getAttribute('data-sw-name') + ' here yet') + ' — tap again to close'
				: 'Tap an app to see the work made in it';
		}
	};
	document.querySelectorAll('.filters').forEach(function (bar) {
		var scope = bar.getAttribute('data-scope') || 'work';
		var btns = bar.querySelectorAll('[data-filter]');
		btns.forEach(function (btn) {
			btn.addEventListener('click', function () {
				var cur = scopeOf(scope);
				cur.cat = btn.getAttribute('data-filter');
				cur.label = btn.textContent.replace(/\s*\d+\s*$/, '').trim();
				btns.forEach(function (b) { b.setAttribute('aria-pressed', b === btn ? 'true' : 'false'); });
				applyFilters(scope);
			});
		});
	});
	apps.forEach(function (app) {
		app.addEventListener('click', function () {
			var cur = scopeOf('work'), k = app.getAttribute('data-sw-filter');
			cur.sw = cur.sw === k ? '' : k;
			apps.forEach(function (a) { a.setAttribute('aria-pressed', a.getAttribute('data-sw-filter') === cur.sw ? 'true' : 'false'); });
			if (cur.sw) { app.classList.remove('is-launch'); void app.offsetWidth; app.classList.add('is-launch'); }
			applyFilters('work');
		});
		app.addEventListener('animationend', function () { app.classList.remove('is-launch'); });
	});
	// Dock magnification: icons near the pointer grow, like a real app dock
	var dockEl = document.querySelector('.sw-dock');
	if (dockEl && window.matchMedia('(hover: hover) and (prefers-reduced-motion: no-preference)').matches) {
		dockEl.addEventListener('mousemove', function (e) {
			apps.forEach(function (a) {
				var r = a.getBoundingClientRect(), d = Math.abs(e.clientX - (r.left + r.width / 2));
				a.style.setProperty('--mag', Math.max(0, 1 - d / 150).toFixed(3));
			});
		});
		dockEl.addEventListener('mouseleave', function () { apps.forEach(function (a) { a.style.setProperty('--mag', 0); }); });
	}

	// "Making of" story: each step fades in as it scrolls into view, and the gold line fills up
	document.querySelectorAll('.mk').forEach(function (mk) {
		var list = mk.querySelector('.mk-steps'), steps = mk.querySelectorAll('.mk-step');
		if (!('IntersectionObserver' in window)) { return; }
		mk.classList.add('is-js');
		var io = new IntersectionObserver(function (es) {
			es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } });
		}, { rootMargin: '0px 0px -12% 0px' });
		Array.prototype.forEach.call(steps, function (s) { io.observe(s); });
		var busy = false;
		var fill = function () {
			busy = false;
			var r = list.getBoundingClientRect(), mid = window.innerHeight * 0.6;
			list.style.setProperty('--p', Math.max(0, Math.min(1, (mid - r.top) / (r.height || 1))).toFixed(3));
		};
		window.addEventListener('scroll', function () { if (!busy) { busy = true; requestAnimationFrame(fill); } }, { passive: true });
		fill();
	});

	// Project images: click to view large, with previous/next and Esc to close
	var shots = Array.prototype.slice.call(document.querySelectorAll('.entry .pw img'));
	if (shots.length) {
		var lb = document.createElement('div');
		lb.className = 'lightbox';
		lb.setAttribute('role', 'dialog');
		lb.setAttribute('aria-modal', 'true');
		lb.setAttribute('aria-label', 'Image viewer');
		lb.innerHTML = '<button class="lb-close" type="button" aria-label="Close">&times;</button><button class="lb-prev" type="button" aria-label="Previous image">&larr;</button><img alt=""><button class="lb-next" type="button" aria-label="Next image">&rarr;</button>';
		document.body.appendChild(lb);
		var lbImg = lb.querySelector('img');
		var cur = 0;
		var show = function (i) {
			cur = (i + shots.length) % shots.length;
			lbImg.src = shots[cur].getAttribute('data-full') || shots[cur].currentSrc || shots[cur].src;
			lbImg.alt = shots[cur].alt || '';
			lb.classList.add('is-open');
			document.body.classList.add('lb-open');
		};
		var hide = function () { lb.classList.remove('is-open'); document.body.classList.remove('lb-open'); };
		shots.forEach(function (img, i) { img.addEventListener('click', function (e) { e.preventDefault(); show(i); }); });
		lb.querySelector('.lb-close').addEventListener('click', hide);
		lb.querySelector('.lb-prev').addEventListener('click', function () { show(cur - 1); });
		lb.querySelector('.lb-next').addEventListener('click', function () { show(cur + 1); });
		lb.addEventListener('click', function (e) { if (e.target === lb) { hide(); } });
		document.addEventListener('keydown', function (e) {
			if (!lb.classList.contains('is-open')) { return; }
			if (e.key === 'Escape') { hide(); }
			if (e.key === 'ArrowLeft') { show(cur - 1); }
			if (e.key === 'ArrowRight') { show(cur + 1); }
		});
	}

	// Showcase on project pages: a 3D stage you can swipe, drag or play, with a timeline strip below it.
	// "pos" is the position along the pictures (2.5 = halfway from the 3rd to the 4th) and always eases to "goal".
	document.querySelectorAll('.sc').forEach(function (sc) {
		var $$ = function (q) { return Array.prototype.slice.call(sc.querySelectorAll(q)); };
		var stage = sc.querySelector('.sc-stage'), cards = $$('.sc-card'), clips = $$('.sc-clip'), glows = $$('.sc-glow i');
		var tl = sc.querySelector('.sc-tl'), head = sc.querySelector('.sc-head'), num = sc.querySelector('.sc-count b'), playBtn = sc.querySelector('.sc-play');
		var n = cards.length, pos = 0, goal = 0, now = -1, raf = 0, W = 1, HOLD = 4000;
		var playing = !calm, seen = false, hover = false, spent = 0, last = 0, drag = null, moved = false;
		var mod = function (v) { return ((v % n) + n) % n; };
		var away = function (i, at) { return mod(i - at + n / 2) - n / 2; }; // shortest way round
		var load = function (i) { var im = cards[mod(i)].firstElementChild; if (!im.src) { im.src = im.getAttribute('data-src'); } };

		var setNow = function (i) {
			if (i === now) { return; }
			now = i;
			for (var k = -2; k <= 2; k++) { load(i + k); }
			num.textContent = (i < 9 ? '0' : '') + (i + 1);
			cards.forEach(function (c, j) { c.classList.toggle('is-now', j === i); c.tabIndex = j === i ? 0 : -1; });
			clips.forEach(function (c, j) { c.classList.toggle('is-now', j === i); if (j === i) { c.setAttribute('aria-current', 'true'); } else { c.removeAttribute('aria-current'); } });
			var off = glows[0].classList.contains('is-on') ? 1 : 0;
			glows[off].style.backgroundImage = 'url("' + cards[i].firstElementChild.getAttribute('data-src') + '")';
			glows[off].classList.add('is-on'); glows[1 - off].classList.remove('is-on');
			var c = clips[i];
			tl.scrollTo({ left: c.offsetLeft - (tl.clientWidth - c.offsetWidth) / 2, behavior: calm ? 'auto' : 'smooth' });
		};
		var render = function () {
			var side = W < 600 ? 0.44 : 0.3, next = W < 600 ? 0.2 : 0.15;
			cards.forEach(function (c, i) {
				var d = away(i, pos), a = Math.abs(d), s = d < 0 ? -1 : 1, near = Math.min(a, 1);
				var show = Math.max(0, Math.min(1, (Math.min(2.9, n / 2) - a) * 2.2));
				c.style.visibility = show ? 'visible' : 'hidden';
				c.style.opacity = show.toFixed(3);
				c.style.zIndex = 100 - Math.round(a * 10);
				c.style.setProperty('--dim', Math.min(0.62, a * 0.34).toFixed(3));
				c.style.transform = 'translate(-50%, -50%) translate3d(' + (s * (near * side + Math.max(0, a - 1) * next) * W).toFixed(1) + 'px,0,' + (-near * 190 - Math.max(0, a - 1) * 130).toFixed(1) + 'px) rotateY(' + (-s * near * 34).toFixed(2) + 'deg)';
			});
			var at = mod(Math.round(pos));
			setNow(at);
			// the playhead runs across the current clip while the slideshow plays
			var c = clips[at], part = playing ? Math.min(1, spent / HOLD) : 0.5;
			head.style.transform = 'translateX(' + (c.offsetLeft + c.offsetWidth * part).toFixed(1) + 'px)';
		};
		var tick = function (t) {
			raf = 0;
			var dt = last ? Math.min(60, t - last) : 16; last = t;
			if (!drag) {
				pos += (goal - pos) * (calm ? 1 : 1 - Math.exp(-dt / 130));
				if (Math.abs(goal - pos) < 0.0008) { pos = goal = mod(goal); }
				if (playing && seen && !hover && !document.hidden && !document.body.classList.contains('lb-open') && pos === goal) {
					spent += dt;
					if (spent >= HOLD) { spent = 0; goal += 1; }
				}
			}
			render();
			if (drag || pos !== goal || (playing && seen)) { wake(); } else { last = 0; }
		};
		var wake = function () { if (!raf) { raf = requestAnimationFrame(tick); } };
		var setPlay = function (v) { playing = v; spent = 0; sc.classList.toggle('is-still', !v); playBtn.setAttribute('aria-label', v ? 'Pause the slideshow' : 'Play the slideshow'); wake(); };
		var step = function (d) { setPlay(false); goal = Math.round(goal) + d; wake(); };
		var to = function (i) { setPlay(false); goal = Math.round(pos + away(i, pos)); wake(); };

		sc.querySelector('.sc-prev').addEventListener('click', function () { step(-1); });
		sc.querySelector('.sc-next').addEventListener('click', function () { step(1); });
		playBtn.addEventListener('click', function () { setPlay(!playing); });
		clips.forEach(function (c, i) { c.addEventListener('click', function () { to(i); }); });
		cards.forEach(function (c, i) {
			c.addEventListener('click', function () {
				if (moved) { moved = false; return; }
				if (i !== now) { to(i); return; }
				setPlay(false);
				if (shots[i]) { shots[i].click(); } // same picture in the wall below: opens it large
			});
		});
		sc.addEventListener('keydown', function (e) {
			if (document.body.classList.contains('lb-open')) { return; }
			var d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
			if (d) { e.preventDefault(); step(d); }
		});
		stage.addEventListener('pointerdown', function (e) { if (e.button) { return; } moved = false; drag = { x: e.clientX, from: pos, v: 0, lx: e.clientX, lt: e.timeStamp }; });
		window.addEventListener('pointermove', function (e) {
			if (!drag) { return; }
			var dx = e.clientX - drag.x;
			if (!moved && Math.abs(dx) < 6) { return; }
			if (!moved) { moved = true; setPlay(false); stage.classList.add('is-drag'); }
			drag.v = (e.clientX - drag.lx) / Math.max(1, e.timeStamp - drag.lt); drag.lx = e.clientX; drag.lt = e.timeStamp;
			pos = drag.from - dx / (W * (W < 600 ? 0.6 : 0.34)); wake();
		});
		var drop = function () {
			if (!drag) { return; }
			var d = drag; drag = null; stage.classList.remove('is-drag');
			if (moved) {
				goal = Math.round(pos - d.v * 0.35);
				if (goal === Math.round(d.from) && Math.abs(pos - d.from) > 0.14) { goal += pos > d.from ? 1 : -1; }
				setTimeout(function () { moved = false; }, 60); // the click that ends a drag is not a tap
			}
			wake();
		};
		window.addEventListener('pointerup', drop); window.addEventListener('pointercancel', drop);
		sc.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { hover = true; } });
		sc.addEventListener('pointerleave', function () { hover = false; });
		var size = function () { W = stage.clientWidth || 1; render(); };
		window.addEventListener('resize', size);
		sc.classList.toggle('is-still', !playing);
		if (!playing) { playBtn.setAttribute('aria-label', 'Play the slideshow'); }
		size();
		if ('IntersectionObserver' in window) {
			new IntersectionObserver(function (es) { seen = es[es.length - 1].isIntersecting; if (seen) { wake(); } }, { threshold: 0.35 }).observe(stage);
		} else { seen = true; wake(); }
	});

	// The wall's pictures rise into place one after another, the first time it is seen
	var pw = document.querySelector('.pw');
	if (pw && !calm && 'IntersectionObserver' in window && pw.getBoundingClientRect().top > window.innerHeight) {
		pw.classList.add('is-wait');
		Array.prototype.forEach.call(pw.children, function (f, i) { f.style.setProperty('--i', i); });
		var pwIo = new IntersectionObserver(function (es) {
			if (es[0].isIntersecting) { pwIo.disconnect(); pw.classList.remove('is-wait'); pw.classList.add('is-come'); }
		}, { rootMargin: '0px 0px -60px' });
		pwIo.observe(pw);
	}

	// A YouTube video with its own buttons switched off and ours on top. Ours stay hidden while it plays: they
	// show when the mouse moves over the video, or on a tap on touch screens, and fade out again after a moment.
	var ytApi = null;
	var loadYtApi = function () {
		if (!ytApi) {
			ytApi = new Promise(function (ok, no) {
				if (window.YT && window.YT.Player) { ok(window.YT); return; }
				window.onYouTubeIframeAPIReady = function () { ok(window.YT); };
				var sc = document.createElement('script'); sc.src = 'https://www.youtube.com/iframe_api';
				sc.onerror = function () { ytApi = null; no(new Error('YouTube API did not load')); };
				document.head.appendChild(sc);
			});
		}
		return ytApi;
	};
	var ytVideo = function (stage, id, title) {
		var src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0&playsinline=1';
		var box = document.createElement('div'); box.className = 'yv is-wait';
		var f = document.createElement('iframe');
		f.src = src + '&controls=0&disablekb=1&fs=0&iv_load_policy=3&enablejsapi=1&origin=' + encodeURIComponent(location.origin);
		f.title = title; f.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'; f.allowFullscreen = true;
		box.appendChild(f);
		var ui = document.createElement('div'); ui.className = 'yv-ui';
		ui.innerHTML = '<button class="yv-big" type="button" aria-label="Pause"><svg viewBox="0 0 24 24" aria-hidden="true"><path class="i-pause" d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/><path class="i-play" d="M8 4.8v14.4L19.5 12z"/></svg></button>' +
			'<div class="yv-bar"><span class="yv-now">0:00</span><input class="yv-seek" type="range" min="0" max="1000" value="0" step="1" aria-label="Position in the video"><span class="yv-len">0:00</span>' +
			'<span class="yv-vol"><button class="yv-mute" type="button" aria-label="Mute"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9.5v5h3.2L12 19V5L7.2 9.5z"/><path class="i-loud" d="M15 8.5a5 5 0 0 1 0 7M17.6 6a8.6 8.6 0 0 1 0 12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path class="i-mute" d="M15.5 9.5l5 5m0-5l-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg></button><input class="yv-volr" type="range" min="0" max="100" step="1" value="100" aria-label="Volume"></span>' +
			'<button class="yv-full" type="button" aria-label="Full screen"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg></button></div>';
		box.appendChild(ui); stage.appendChild(box);
		var q = function (c) { return ui.querySelector(c); };
		var big = q('.yv-big'), seek = q('.yv-seek'), muteB = q('.yv-mute'), fullB = q('.yv-full'), volR = q('.yv-volr');
		// iPhones and iPads don't let a web page change the volume (only the phone's own buttons can), so they keep just the mute button
		if (/iP(hone|od|ad)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)) { volR.remove(); volR = null; box.classList.add('no-vol'); }
		var vol = 100; try { var sv = parseInt(localStorage.getItem('pv-vol'), 10); if (sv >= 0 && sv <= 100) { vol = sv; } } catch (e) {}
		var paintVol = function () {
			var m = box.classList.contains('is-mute');
			if (volR) { volR.value = m ? 0 : vol; volR.style.setProperty('--at', (m ? 0 : vol) + '%'); volR.setAttribute('aria-valuetext', m ? 'Muted' : vol + '%'); }
		};
		var setMute = function (m) {
			if (yt) { if (m) { yt.mute(); } else { yt.unMute(); } }
			box.classList.toggle('is-mute', m); muteB.setAttribute('aria-label', m ? 'Turn the sound on' : 'Mute'); paintVol();
		};
		var yt = null, on = false, dead = false, hideT = null, poll = null, sliding = false, giveUp = null;
		var time = function (t) { t = Math.max(0, Math.floor(t || 0)); return Math.floor(t / 60) + ':' + ('0' + t % 60).slice(-2); };
		var hide = function () { clearTimeout(hideT); if (on && !sliding) { box.classList.remove('is-ui'); } };
		var show = function () { box.classList.add('is-ui'); clearTimeout(hideT); hideT = setTimeout(hide, 2500); };
		var update = function () {
			if (!yt || !yt.getDuration) { return; }
			var len = yt.getDuration() || 0, at = yt.getCurrentTime() || 0;
			q('.yv-len').textContent = time(len);
			if (!sliding) { q('.yv-now').textContent = time(at); seek.value = len ? Math.round(at / len * 1000) : 0; }
			seek.style.setProperty('--at', seek.value / 10 + '%');
		};
		var toggle = function () { if (!yt) { return; } if (on) { yt.pauseVideo(); } else { yt.playVideo(); } };
		var state = function (st) {
			if (dead) { return; }
			if (st === 0) { yt.seekTo(0, true); yt.pauseVideo(); } // finished: back to the start instead of YouTube's "more videos"
			if (st === 1) { box.classList.remove('is-wait'); } // until it has started, taps go to YouTube itself: iPhones insist on that
			if (st === 1 || st === 2 || st === 0) {
				var was = on; on = st === 1;
				box.classList.toggle('is-paused', !on);
				big.setAttribute('aria-label', on ? 'Pause' : 'Play');
				if (!on) { clearTimeout(hideT); box.classList.add('is-ui'); } else if (!was) { hideT = setTimeout(hide, 900); }
			}
			update();
		};
		// If our controls can't connect, fall back to YouTube's own player rather than a video nobody can control
		var plain = function () { if (dead) { return; } dead = true; clearTimeout(giveUp); clearTimeout(hideT); clearInterval(poll); ui.remove(); box.className = 'yv'; f.src = src; };
		giveUp = setTimeout(plain, 15000);
		loadYtApi().then(function (YT) {
			if (dead) { return; }
			var p = new YT.Player(f, { events: {
				onReady: function () { if (dead) { return; } clearTimeout(giveUp); yt = p; if (volR) { p.setVolume(vol); } if (p.isMuted && p.isMuted()) { setMute(true); } paintVol(); state(p.getPlayerState()); poll = setInterval(update, 250); },
				onStateChange: function (e) { if (!yt && !dead) { clearTimeout(giveUp); yt = p; } state(e.data); },
				onError: plain, // YouTube sometimes refuses the version without its buttons but plays the normal one
			} });
		}).catch(plain);

		ui.addEventListener('pointermove', function (e) { if (e.pointerType === 'mouse') { show(); } });
		box.addEventListener('pointerleave', function (e) { if (e.pointerType === 'mouse') { hide(); } });
		var touch = false;
		ui.addEventListener('pointerdown', function (e) { touch = e.pointerType !== 'mouse'; });
		ui.addEventListener('click', function (e) {
			if (e.target !== ui) { return; }
			if (!touch) { toggle(); show(); } else if (box.classList.contains('is-ui')) { hide(); } else { show(); }
		});
		big.addEventListener('click', function () { toggle(); show(); });
		seek.addEventListener('input', function () {
			if (!yt) { return; }
			sliding = true; show();
			var t = seek.value / 1000 * yt.getDuration();
			q('.yv-now').textContent = time(t); seek.style.setProperty('--at', seek.value / 10 + '%'); yt.seekTo(t, false);
		});
		seek.addEventListener('change', function () { if (yt) { yt.seekTo(seek.value / 1000 * yt.getDuration(), true); } sliding = false; show(); });
		muteB.addEventListener('click', function () {
			if (!yt) { return; }
			var m = !box.classList.contains('is-mute');
			if (!m && vol === 0) { vol = 50; if (volR) { yt.setVolume(vol); } try { localStorage.setItem('pv-vol', '50'); } catch (e) {} } // unmuting from 0 brings the sound back at half
			setMute(m); show();
		});
		if (volR) {
			volR.addEventListener('input', function () {
				vol = +volR.value; show();
				if (yt) { yt.setVolume(vol); }
				if (vol === 0) { setMute(true); vol = 0; } else if (box.classList.contains('is-mute')) { setMute(false); }
				paintVol(); try { localStorage.setItem('pv-vol', String(vol)); } catch (e) {}
			});
			volR.addEventListener('pointerdown', function () { sliding = true; });
			volR.addEventListener('change', function () { sliding = false; show(); });
			// arrow keys up/down change the volume while the player has focus
			box.addEventListener('keydown', function (e) {
				if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown' || e.target === volR) { return; }
				e.preventDefault(); volR.value = Math.max(0, Math.min(100, (box.classList.contains('is-mute') ? 0 : vol) + (e.key === 'ArrowUp' ? 10 : -10)));
				volR.dispatchEvent(new Event('input'));
			});
		}
		paintVol();
		var goFull = box.requestFullscreen || box.webkitRequestFullscreen;
		if (!goFull) { fullB.remove(); } else { // iPhones have no full screen for pages
			fullB.addEventListener('click', function () {
				if (document.fullscreenElement || document.webkitFullscreenElement) { (document.exitFullscreen || document.webkitExitFullscreen).call(document); } else { goFull.call(box); }
				show();
			});
		}
		ui.addEventListener('focusin', function (e) { if (e.target.matches(':focus-visible')) { show(); } });
		return { toggle: function () { if (!dead) { toggle(); show(); } }, destroy: function () { dead = true; clearTimeout(giveUp); clearTimeout(hideT); clearInterval(poll); box.remove(); } };
	};

	// On-page player: tap a piece on the Home page wall, or a video on a project page, to watch it large; arrows for the next one
	var pieces = Array.prototype.slice.call(document.querySelectorAll('.piece[data-yt], .piece[data-img], .yt-lite[data-yt]'));
	if (pieces.length) {
		var pv = document.createElement('div');
		pv.className = 'player';
		pv.setAttribute('role', 'dialog');
		pv.setAttribute('aria-modal', 'true');
		pv.setAttribute('aria-label', 'Work player');
		pv.innerHTML = '<div class="player-stage"></div><button class="pv-close" type="button" aria-label="Close">&times;</button><button class="pv-prev" type="button" aria-label="Previous piece">&larr;</button><button class="pv-next" type="button" aria-label="Next piece">&rarr;</button><div class="player-cap"><span class="pt"></span><span class="ct"></span><a class="pp" href="#">Open project &rarr;</a></div>';
		document.body.appendChild(pv);
		var stage = pv.querySelector('.player-stage');
		var plCur = 0, plList = [], opener = null, video = null;
		var clear = function () { if (video) { video.destroy(); video = null; } stage.innerHTML = ''; };
		var visible = function () { return pieces.filter(function (x) { return !x.hidden; }); };
		var play = function (i) {
			plCur = (i + plList.length) % plList.length;
			var el = plList[plCur], yt = el.getAttribute('data-yt');
			var lite = el.classList.contains('yt-lite');
			clear();
			pv.classList.toggle('is-short', el.hasAttribute('data-short') || el.classList.contains('yt-lite--v'));
			pv.classList.toggle('is-img', !yt);
			if (yt) {
				video = ytVideo(stage, yt, el.getAttribute('data-label') || el.getAttribute('aria-label') || 'Video');
			} else {
				var im = document.createElement('img');
				im.src = el.getAttribute('data-img'); im.alt = el.getAttribute('aria-label') || '';
				stage.appendChild(im);
			}
			pv.querySelector('.pt').textContent = el.getAttribute('data-title') || el.getAttribute('data-label') || '';
			pv.querySelector('.ct').textContent = (plCur + 1) + ' / ' + plList.length;
			var pp = pv.querySelector('.pp'); // on a project page the project is already open, so link to YouTube instead
			pp.href = lite ? el.href : el.getAttribute('data-project') || '/portfolio/';
			pp.textContent = lite ? 'YouTube ↗' : 'Open project →';
			if (lite) { pp.target = '_blank'; pp.rel = 'noopener'; } else { pp.removeAttribute('target'); }
			var many = plList.length > 1;
			pv.querySelector('.pv-prev').hidden = !many; pv.querySelector('.pv-next').hidden = !many;
		};
		var close = function () {
			pv.classList.remove('is-open'); clear(); document.body.classList.remove('lb-open');
			if (opener) { opener.focus(); }
		};
		pieces.forEach(function (el) {
			el.addEventListener('click', function (e) {
				if (e.metaKey || e.ctrlKey || e.shiftKey) { return; }
				e.preventDefault();
				opener = el;
				plList = visible();
				pv.classList.add('is-open'); document.body.classList.add('lb-open');
				play(plList.indexOf(el));
				pv.querySelector('.pv-close').focus();
			});
		});
		pv.querySelector('.pv-close').addEventListener('click', close);
		pv.querySelector('.pv-prev').addEventListener('click', function () { play(plCur - 1); });
		pv.querySelector('.pv-next').addEventListener('click', function () { play(plCur + 1); });
		pv.addEventListener('click', function (e) { if (e.target === pv) { close(); } });
		document.addEventListener('keydown', function (e) {
			if (!pv.classList.contains('is-open')) { return; }
			if (e.key === 'Escape') { close(); }
			if (e.key === ' ' && video && e.target.tagName !== 'BUTTON') { e.preventDefault(); video.toggle(); }
			if (e.target.type === 'range') { return; } // arrows move the slider there
			if (e.key === 'ArrowLeft') { play(plCur - 1); }
			if (e.key === 'ArrowRight') { play(plCur + 1); }
		});
	}

	// Testimonials: a row that scrolls by itself, with arrows and swipe. It stops for good once someone
	// takes over, waits while they read (mouse or keyboard on it), and stays still for reduced motion.
	document.querySelectorAll('.tm').forEach(function (sec) {
		var row = sec.querySelector('.tm-grid'), nav = sec.querySelector('.tm-nav');
		if (!row || !nav) { return; }
		// The cards roll past without end. Copies on both sides fill the loop; they are hidden from screen readers.
		var cards = Array.prototype.slice.call(row.children), n = cards.length;
		if (calm) { // "reduce motion" is on: no rolling, but arrows and swiping work
			var step = function (d) { row.scrollBy({ left: d * (cards[1].offsetLeft - cards[0].offsetLeft) }); };
			nav.hidden = row.scrollWidth - row.clientWidth < 5;
			nav.querySelector('.tm-prev').addEventListener('click', function () { step(-1); });
			nav.querySelector('.tm-next').addEventListener('click', function () { step(1); });
			return;
		}
		var copies = Math.max(2, Math.ceil(12 / n)), k;
		for (k = 0; k < copies; k++) {
			cards.forEach(function (c) { var x = c.cloneNode(true); x.setAttribute('aria-hidden', 'true'); x.inert = true; row.appendChild(x); });
		}
		row.classList.add('is-rolling'); nav.hidden = false;
		var loop = 0, x = 0, last = 0, rest = 0, hover = false, keys = false, touch = false, inView = true;
		var measure = function () {
			var old = loop; loop = row.children[n].offsetLeft - cards[0].offsetLeft;
			x = old ? x / old * loop : loop; row.scrollLeft = x;
		};
		// always work in the second set, so there are cards to show on either side
		var wrap = function () { if (loop && (x < loop * .5 || x >= loop * 1.5)) { x += x < loop * .5 ? loop : -loop; row.scrollLeft = x; } };
		measure(); window.addEventListener('resize', measure);
		var go = function (d) {
			var w = loop / n; x = row.scrollLeft; wrap();
			rest = performance.now() + 1600;
			row.scrollTo({ left: (Math.round(x / w) + d) * w, behavior: 'smooth' });
		};
		nav.querySelector('.tm-prev').addEventListener('click', function () { go(-1); });
		nav.querySelector('.tm-next').addEventListener('click', function () { go(1); });
		// it waits while someone reads (mouse on a card), swipes or uses the keyboard, then carries on
		row.addEventListener('pointerenter', function (e) { if (e.pointerType === 'mouse') { hover = true; } });
		row.addEventListener('pointerleave', function () { hover = false; });
		row.addEventListener('touchstart', function () { touch = true; }, { passive: true });
		['touchend', 'touchcancel'].forEach(function (t) { row.addEventListener(t, function () { touch = false; rest = performance.now() + 1800; }, { passive: true }); });
		row.addEventListener('wheel', function (e) { if (Math.abs(e.deltaX) > Math.abs(e.deltaY)) { rest = performance.now() + 1200; } }, { passive: true });
		row.addEventListener('keydown', function () { rest = performance.now() + 2500; });
		sec.addEventListener('focusin', function (e) { keys = e.target.matches(':focus-visible'); });
		sec.addEventListener('focusout', function () { keys = false; });
		if ('IntersectionObserver' in window) { new IntersectionObserver(function (es) { inView = es[es.length - 1].isIntersecting; }).observe(row); }
		var speed = window.innerWidth < 700 ? 42 : 60; // pixels a second
		var roll = function (now) {
			var dt = Math.min(50, now - last); last = now;
			if (inView && !hover && !keys && !touch && now > rest) {
				if (Math.abs(row.scrollLeft - x) > 2) { x = row.scrollLeft; } // moved by hand: carry on from there
				wrap(); x += speed * dt / 1000; row.scrollLeft = x;
			}
			requestAnimationFrame(roll);
		};
		requestAnimationFrame(roll);
	});

	// Wiper on the redesign cards: wipe left to see After, right to see Before. A plain click or tap still opens the page.
	document.querySelectorAll('.card--rd').forEach(function (card) {
		var box = card.querySelector('.card-media');
		if (!box || !box.querySelector('.card-before')) { return; }
		var pos = 50, startX = 0, down = false, wiped = false, touched = false;
		var set = function (v) {
			pos = Math.max(0, Math.min(100, v));
			box.style.setProperty('--pos', pos + '%');
			box.setAttribute('data-side', pos < 25 ? 'a' : pos > 75 ? 'b' : '');
		};
		var at = function (e) {
			var r = box.getBoundingClientRect(), v = (e.clientX - r.left) / r.width * 100;
			set(v < 4 ? 0 : v > 96 ? 100 : v);
		};
		box.addEventListener('dragstart', function (e) { e.preventDefault(); });
		card.addEventListener('dragstart', function (e) { e.preventDefault(); });
		box.addEventListener('pointerdown', function (e) { if (e.button) { return; } down = true; wiped = false; touched = true; startX = e.clientX; });
		box.addEventListener('pointermove', function (e) {
			if (down && !wiped && Math.abs(e.clientX - startX) > 6) {
				wiped = true;
				if (box.setPointerCapture) { try { box.setPointerCapture(e.pointerId); } catch (x) {} }
			}
			// a mouse moves the wiper just by passing over; a finger has to wipe
			if (wiped && down || !down && e.pointerType === 'mouse') { touched = true; at(e); }
		});
		['pointerup', 'pointercancel'].forEach(function (t) { box.addEventListener(t, function () { down = false; }); });
		card.addEventListener('click', function (e) { if (wiped) { e.preventDefault(); wiped = false; } });
		card.addEventListener('keydown', function (e) {
			var d = e.key === 'ArrowLeft' ? -10 : e.key === 'ArrowRight' ? 10 : 0;
			if (d) { e.preventDefault(); touched = true; set(pos + d); }
		});
		// the first time a card is seen, the line glides once to show that it moves
		if (!calm && 'IntersectionObserver' in window) {
			var seen = new IntersectionObserver(function (es) {
				if (!es[es.length - 1].isIntersecting) { return; }
				seen.disconnect();
				var t0 = null;
				var glide = function (t) {
					if (touched) { return; }
					if (t0 === null) { t0 = t; }
					var k = Math.min(1, (t - t0) / 1600);
					set(50 - Math.sin(k * Math.PI * 2) * 22);
					if (k < 1) { requestAnimationFrame(glide); }
				};
				setTimeout(function () { requestAnimationFrame(glide); }, 500);
			}, { threshold: 0.6 });
			seen.observe(box);
		}
	});

	// Before / After slider on redesign pages
	document.querySelectorAll('.rd-compare').forEach(function (box) {
		var range = box.querySelector('.rd-range');
		var set = function (v) { box.style.setProperty('--pos', Math.max(0, Math.min(100, v)) + '%'); };
		if (range) { range.addEventListener('input', function () { set(+range.value); }); }
		// drag anywhere on the picture (mouse or finger)
		var dragging = false, touched = false;
		var at = function (e) {
			var r = box.getBoundingClientRect(), v = (e.clientX - r.left) / r.width * 100;
			set(v); if (range) { range.value = v; }
		};
		box.addEventListener('pointerdown', function (e) {
			dragging = true; touched = true; at(e);
			if (box.setPointerCapture) { try { box.setPointerCapture(e.pointerId); } catch (x) {} }
		});
		box.addEventListener('pointermove', function (e) { if (dragging) { at(e); } });
		['pointerup', 'pointercancel', 'lostpointercapture'].forEach(function (t) { box.addEventListener(t, function () { dragging = false; }); });
		// a small hint on first view: the handle glides to show it can move
		if (!calm && 'IntersectionObserver' in window) {
			var hint = new IntersectionObserver(function (es) {
				if (!es[0].isIntersecting) { return; }
				hint.disconnect();
				var t0 = null;
				var step = function (t) {
					if (t0 === null) { t0 = t; }
					var k = Math.min(1, (t - t0) / 1400);
					if (touched || (range && document.activeElement === range)) { return; }
					var v = 50 + Math.sin(k * Math.PI * 2) * 18;
					set(v); if (range) { range.value = v; }
					if (k < 1) { requestAnimationFrame(step); }
				};
				setTimeout(function () { requestAnimationFrame(step); }, 500);
			}, { threshold: 0.5 });
			hint.observe(box);
		}
	});

	// Share button on project pages
	document.querySelectorAll('[data-share]').forEach(function (b) {
		b.addEventListener('click', function () {
			var data = { title: document.title, url: location.href.split('#')[0] };
			var label = b.querySelector('span');
			var done = function (txt) {
				if (!label) { return; }
				var old = label.textContent; label.textContent = txt; b.classList.add('is-done');
				setTimeout(function () { label.textContent = old; b.classList.remove('is-done'); }, 1800);
			};
			if (navigator.share) { navigator.share(data).catch(function () {}); return; }
			if (navigator.clipboard) { navigator.clipboard.writeText(data.url).then(function () { done('Link copied'); }, function () { done('Copy failed'); }); }
		});
	});

	// Gentle reveal on scroll
	var items = document.querySelectorAll('.reveal');
	if ('IntersectionObserver' in window) {
		var io = new IntersectionObserver(function (entries) {
			entries.forEach(function (en) {
				if (en.isIntersecting) { en.target.classList.add('is-in'); io.unobserve(en.target); }
			});
		}, { threshold: 0.12 });
		items.forEach(function (el) { io.observe(el); });
	} else {
		items.forEach(function (el) { el.classList.add('is-in'); });
	}

	// Decorative timecode in the home hero
	var tc = document.querySelector('[data-timecode]');
	if (tc && !calm) {
		var t = 0;
		var pad = function (n) { return (n < 10 ? '0' : '') + n; };
		setInterval(function () {
			t += 1;
			tc.textContent = pad(Math.floor(t / 60) % 60) + ':' + pad(t % 60);
		}, 1000);
	}
	// Career timeline: place each job clip by its dates, move the playhead to today,
	// and link clips with their cards. Durations keep themselves up to date.
	var xpMonths = function (s) { var p = s.split('-'); return (+p[0]) * 12 + (+p[1] - 1); };
	var xpFmt = function (m) {
		var y = Math.floor(m / 12), r = m % 12, out = [];
		if (y) { out.push(y + (y === 1 ? ' yr' : ' yrs')); }
		if (r) { out.push(r + (r === 1 ? ' mo' : ' mos')); }
		return out.join(' ') || '1 mo';
	};
	var xpToday = new Date();
	var xpNow = xpToday.getFullYear() * 12 + xpToday.getMonth();
	document.querySelectorAll('.xp-panel').forEach(function (panel) {
		var tl = panel.querySelector('.xp-tl');
		var clips = [].slice.call(panel.querySelectorAll('.xp-clip'));
		var len = function (c) { return (c.dataset.end ? xpMonths(c.dataset.end) : xpNow) - xpMonths(c.dataset.start) + 1; };

		// Stats and the live duration of the current job
		var design = 0;
		clips.forEach(function (c) { if (c.hasAttribute('data-design')) { design += len(c); } });
		var d = panel.querySelector('[data-xp-design]');
		if (d && design) { d.textContent = Math.floor(design / 12) + '+'; }
		var cur = panel.querySelector('.xp-clip[data-current]');
		if (cur) {
			var cm = len(cur);
			var cs = panel.querySelector('[data-xp-current]'); if (cs) { cs.textContent = Math.floor(cm / 12) + '+'; }
			var cd = panel.querySelector('[data-xp-dur]'); if (cd) { cd.textContent = xpFmt(cm); }
		}
		if (!tl || !clips.length) { return; }

		var first = Math.min.apply(null, clips.map(function (c) { return xpMonths(c.dataset.start); }));
		var start = Math.floor(first / 12) * 12;
		var end = xpNow + 5;
		var span = end - start;
		var pct = function (m) { return (m - start) / span * 100; };
		var r = panel.querySelector('[data-xp-range]'); if (r) { r.textContent = start / 12; }
		clips.forEach(function (c) {
			var a = xpMonths(c.dataset.start), b = (c.dataset.end ? xpMonths(c.dataset.end) : xpNow) + 1;
			c.style.left = pct(a) + '%';
			c.style.width = (pct(b) - pct(a)) + '%';
			c.title = c.textContent.replace(/^\s*\S+\s*/, '');
		});
		var ruler = tl.querySelector('[data-xp-ruler]');
		var years = [];
		for (var y = start / 12; y * 12 <= xpNow; y++) {
			var mark = document.createElement('span'); mark.className = 'xp-year';
			mark.style.left = pct(y * 12) + '%';
			mark.dataset.y = y;
			ruler.appendChild(mark); years.push(mark);
		}
		var ph = tl.querySelector('[data-xp-ph]');
		var body = tl.querySelector('.xp-body');
		var layout = function () {
			var w = body.offsetWidth;
			clips.forEach(function (c) { c.classList.toggle('is-narrow', c.offsetWidth < 92); });
			var short = w / span * 12 < 46;
			years.forEach(function (m) { m.textContent = short ? '’' + String(m.dataset.y).slice(2) : m.dataset.y; });
			ruler.style.setProperty('--xp-month', Math.max(3, w / span) + 'px');
			tl.style.setProperty('--xp-start', body.offsetLeft + 'px');
			tl.style.setProperty('--xp-now', (body.offsetLeft + w * pct(xpNow + xpToday.getDate() / 31) / 100) + 'px');
		};
		layout();
		window.addEventListener('resize', layout);
		if ('IntersectionObserver' in window) {
			var seen = new IntersectionObserver(function (es) {
				es.forEach(function (e) { if (e.isIntersecting) { tl.classList.add('is-in'); seen.disconnect(); } });
			}, { threshold: 0.35 });
			seen.observe(tl);
		} else { tl.classList.add('is-in'); }

		clips.forEach(function (c) {
			var card = document.getElementById(c.dataset.target);
			if (!card) { return; }
			var on = function (v) { c.classList.toggle('is-on', v); card.classList.toggle('is-on', v); };
			c.addEventListener('mouseenter', function () { on(true); });
			c.addEventListener('mouseleave', function () { on(false); });
			card.addEventListener('mouseenter', function () { on(true); });
			card.addEventListener('mouseleave', function () { on(false); });
			c.addEventListener('click', function () {
				card.classList.remove('is-flash'); void card.offsetWidth; card.classList.add('is-flash');
				card.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
			});
		});
	});
})();
