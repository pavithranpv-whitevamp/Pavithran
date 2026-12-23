// Full menu, highlight pop-ups, search boxes and the "Copy code" button
(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, all = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  all('[data-open]').forEach(function (b) { b.addEventListener('click', function () { $('#' + b.dataset.open).showModal(); }); });
  all('dialog').forEach(function (d) {
    d.addEventListener('click', function (e) { if (e.target === d || e.target.closest('[data-close]') || (d.id === 'menu' && e.target.closest('a'))) d.close(); });
  });

  // type to filter: the full menu
  var find = $('#find');
  find.addEventListener('input', function () {
    var q = find.value.trim().toLowerCase(), hits = 0;
    all('.dir > div').forEach(function (g) {
      var head = $('h3', g).textContent.toLowerCase().indexOf(q) > -1, any = head;
      all('li', g).forEach(function (li) { var ok = head || li.textContent.toLowerCase().indexOf(q) > -1; li.hidden = !ok; any = any || ok; });
      g.hidden = !any; if (any) hits++;
    });
    $('#menu .none').hidden = hits > 0;
  });

  // type to filter: the highlights (searches the full text too)
  var hfind = $('#hfind');
  if (hfind) hfind.addEventListener('input', function () {
    var q = hfind.value.trim().toLowerCase(), hits = 0;
    all('#all .list > *').forEach(function (x) { var ok = x.textContent.toLowerCase().indexOf(q) > -1; x.hidden = !ok; if (ok) hits++; });
    $('#all .none').hidden = hits > 0;
  });

  // photo stories open their full text in a pop-up
  all('[data-story]').forEach(function (a) {
    a.addEventListener('click', function (e) {
      var src = document.getElementById(a.dataset.story), box = $('#story'), out = $('#story > div');
      if (!src || !box.showModal) return;
      e.preventDefault(); out.textContent = '';
      var h = document.createElement('h2'); h.textContent = $('summary', src).textContent;
      var pic = $('img', a.closest('li')).cloneNode(); pic.className = '';
      out.appendChild(pic); out.appendChild(h);
      all('p', src).forEach(function (p) { out.appendChild(p.cloneNode(true)); });
      box.showModal(); box.scrollTop = 0;
    });
  });

  all('[data-copy]').forEach(function (b) {
    b.addEventListener('click', function () {
      if (!navigator.clipboard) return;
      navigator.clipboard.writeText(b.dataset.copy).then(function () { b.textContent = 'Copied'; setTimeout(function () { b.textContent = 'Copy code'; }, 2000); });
    });
  });

  // the recruiter windows light up once, as you scroll to them
  var rooms = all('.block li');
  if (rooms.length && window.IntersectionObserver && !matchMedia('(prefers-reduced-motion:reduce)').matches) {
    var watch = new IntersectionObserver(function (es) {
      es.forEach(function (e) {
        if (!e.isIntersecting) return;
        watch.unobserve(e.target);
        setTimeout(function () { e.target.classList.remove('off'); }, rooms.indexOf(e.target) * 7 % 5 * 130);
      });
    }, { threshold: .35 });
    rooms.forEach(function (r) { r.classList.add('off'); watch.observe(r); });
  }
})();
