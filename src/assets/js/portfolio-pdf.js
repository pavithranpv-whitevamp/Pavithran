// Portfolio PDF page (made by build.js). ?p=slug,slug picks the projects and their order.
// Waits for every picture, then opens the browser's print window, where "Save as PDF" makes the file.
(function () {
	var want = (new URLSearchParams(location.search).get('p') || '').split(',').filter(Boolean);
	var all = Array.prototype.slice.call(document.querySelectorAll('.pj'));
	if (want.length) {
		var end = document.querySelector('.end');
		all.forEach(function (s) { s.hidden = want.indexOf(s.dataset.slug) === -1; });
		want.forEach(function (slug) { var s = all.filter(function (x) { return x.dataset.slug === slug; })[0]; if (s) end.parentNode.insertBefore(s, end); });
	}
	var shown = document.querySelectorAll('.pg:not([hidden])').length;
	var imgs = Array.prototype.slice.call(document.querySelectorAll('.pg:not([hidden]) img'));
	var state = document.getElementById('state'), save = document.getElementById('save');
	var left = imgs.length;
	var ready = function () {
		save.disabled = false;
		state.textContent = shown + ' pages ready. In the print window, choose “Save as PDF” as the printer.';
		if (!sessionStorage.getItem('pvPdf' + location.search)) { sessionStorage.setItem('pvPdf' + location.search, '1'); setTimeout(function () { window.print(); }, 400); }
	};
	// big photos are shrunk to print size, so the PDF stays small enough to email
	var shrink = function (im) {
		try {
			if (im.src.indexOf(location.origin) !== 0 || /\.gif/i.test(im.src)) { return; }
			var max = 1600, k = Math.min(1, max / Math.max(im.naturalWidth, im.naturalHeight));
			if (k > 0.9) { return; }
			var c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
			var x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height);
			im.src = c.toDataURL('image/jpeg', 0.85);
		} catch (e) {}
	};
	var one = function () { left--; state.textContent = 'Loading pictures… ' + (imgs.length - left) + ' of ' + imgs.length; if (!left) ready(); };
	imgs.forEach(function (im) { im.loading = 'eager'; var done1 = function () { if (im.dataset.done) { return; } im.dataset.done = '1'; shrink(im); one(); };
		if (im.complete && im.naturalWidth) { done1(); } else { im.addEventListener('load', done1); im.addEventListener('error', function () { im.closest('figure').remove(); one(); }); } });
	if (!imgs.length) ready();
	save.addEventListener('click', function () { window.print(); });
})();
