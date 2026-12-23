// Menu button (phones) and the one-line drawings in the hero
(function () {
  document.documentElement.classList.remove('no-js');
  var btn = document.querySelector('.menu'), nav = document.getElementById('nav');
  function menu(open) { nav.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); btn.textContent = open ? 'Close' : 'Menu'; }
  btn.addEventListener('click', function () { menu(!nav.classList.contains('open')); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && nav.classList.contains('open')) { menu(false); btn.focus(); } });

  var line = document.getElementById('line');
  if (!line) return;
  var C = 200, PI = Math.PI;
  function at(r, a) { return [C + r * Math.cos(a), C + r * Math.sin(a)]; }
  // Every drawing is one unbroken line: a list of points in a 400 x 400 box
  var draw = {
    cse: function () { // a tree, walked branch by branch
      var p = [];
      (function go(x, y, w, d) { p.push([x, y]); if (d) [-1, 1].forEach(function (s) { go(x + s * w, y + 92, w / 2, d - 1); p.push([x, y]); }); })(C, 62, 92, 3);
      return p;
    },
    aids: function () { // a small neural network
      var L = [[40, 3], [200, 5], [360, 3]].map(function (l) { return Array.from({ length: l[1] }, function (_, i) { return [l[0], C + (i - (l[1] - 1) / 2) * 76]; }); }), p = [];
      for (var k = 0; k < 2; k++) { L[k].forEach(function (a) { L[k + 1].forEach(function (b) { p.push(a, b); }); }); p.push(L[k][0], L[k + 1][0]); }
      return p;
    },
    it: function () { // seven computers, all connected
      var p = [], i = 0;
      [1, 2, 3].forEach(function (s) { for (var k = 0; k < 7; k++) { p.push(at(168, -PI / 2 + i * 2 * PI / 7)); i += s; } });
      p.push(p[0]); return p;
    },
    ece: function () { // a chip with its pins
      var p = [], h = 105, i, s;
      for (s = 0; s < 4; s++) {
        var a = s * PI / 2, put = function (x, y) { p.push([C + x * Math.cos(a) - y * Math.sin(a), C + x * Math.sin(a) + y * Math.cos(a)]); };
        put(-h, -h);
        for (i = 0; i < 5; i++) { var x = -76 + i * 38; put(x - 8, -h); put(x - 8, -h - 50); put(x + 8, -h - 50); put(x + 8, -h); }
        put(h, -h);
      }
      p.push([95, 95]);
      for (var r = 78; r > 10; r -= 20) p.push([C - r, C - r], [C + r, C - r], [C + r, C + r], [C - r, C + r], [C - r, C - r + 20]);
      return p;
    },
    eee: function () { // three-phase power
      var p = [];
      for (var k = 0; k < 3; k++) for (var i = 0; i <= 120; i++) { var t = (k % 2 ? 120 - i : i) / 120; p.push([20 + 360 * t, C - 125 * Math.sin(t * 4 * PI - k * 2 * PI / 3)]); }
      return p;
    },
    mech: function () { // a gear
      var p = [], n = 14, i, j, s = 2 * PI / n;
      for (i = 0; i < n; i++) { var a = i * s; p.push(at(140, a), at(140, a + s * .28), at(172, a + s * .4), at(172, a + s * .78), at(140, a + s * .9)); }
      p.push(at(140, 0));
      for (i = 0; i < 6; i++) { var b = i * PI / 3 + .12, e = (i + 1) * PI / 3 - .12; for (j = 0; j <= 12; j++) p.push(at(112, b + (e - b) * j / 12)); for (j = 12; j >= 0; j--) p.push(at(44, b + .1 + (e - b - .2) * j / 12)); p.push(at(112, b)); for (j = 0; j <= 12; j++) p.push(at(112, b + (e - b) * j / 12)); }
      for (j = 0; j <= 24; j++) p.push(at(22, j * PI / 12));
      return p;
    }
  };
  var N = 800;
  function even(p) { // same number of points for every drawing, evenly spaced
    var d = [0], i, out = [];
    for (i = 1; i < p.length; i++) d[i] = d[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    for (var k = 0, j = 0; k < N; k++) {
      var t = d[d.length - 1] * k / (N - 1);
      while (j < p.length - 2 && d[j + 1] < t) j++;
      var f = d[j + 1] > d[j] ? (t - d[j]) / (d[j + 1] - d[j]) : 0;
      out.push([p[j][0] + (p[j + 1][0] - p[j][0]) * f, p[j][1] + (p[j + 1][1] - p[j][1]) * f]);
    }
    return out;
  }
  function path(p) { return 'M' + p.map(function (q) { return q[0].toFixed(1) + ' ' + q[1].toFixed(1); }).join('L'); }
  var still = matchMedia('(prefers-reduced-motion: reduce)'), now, frame, say = document.getElementById('say');
  var buttons = [].slice.call(document.querySelectorAll('.pick button'));
  function show(b, first) {
    var exact = draw[b.dataset.fig](), to = even(exact), from = now;
    buttons.forEach(function (x) { x.setAttribute('aria-pressed', x === b); });
    say.textContent = b.dataset.say;
    cancelAnimationFrame(frame);
    if (first || still.matches) { now = to; line.setAttribute('d', path(exact)); return; }
    var t0 = performance.now();
    (function step(t) {
      var k = Math.min(1, Math.max(0, (t - t0) / 900)), e = k < .5 ? 4 * k * k * k : 1 - Math.pow(2 - 2 * k, 3) / 2;
      now = to.map(function (q, i) { return [from[i][0] + (q[0] - from[i][0]) * e, from[i][1] + (q[1] - from[i][1]) * e]; });
      line.setAttribute('d', path(k < 1 ? now : exact));
      if (k < 1) frame = requestAnimationFrame(step);
    })(t0);
  }
  buttons.forEach(function (b) { b.addEventListener('click', function () { show(b); }); });
  show(buttons[buttons.length - 1], true);
})();
