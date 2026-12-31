// Daythread on pavithran.pages.dev. The page itself (index.html) asks for "db", "user" and "sample" (the AI);
// this file provides them from /admin/daythread-api/, behind the same login as the admin page.
(function () {
  var API = '/admin/daythread-api/', JOURNAL = 'dt-recent', listener = null, failed = null, lastLoad = 0;
  window.DT_SITE = true;
  window.DT_NOAI = 'The coach and photos need a Gemini key. In Cloudflare: Workers & Pages, pavithran, Settings, Variables and Secrets, add a Secret named GEMINI_API_KEY, then redeploy. Everything else works without it.';

  function call(path, body, opts) {
    return fetch(API + path, Object.assign({ method: body ? 'POST' : 'GET', credentials: 'same-origin', cache: 'no-store', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }, opts || {})).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (d) {
        if (r.status === 401) return login().then(function () { return call(path, body, opts); });
        if (!r.ok) { var e = new Error(d.error || 'error'); e.say = d.error; throw e; }
        return d;
      });
    });
  }

  // ---------- login (same username and password as the admin page) ----------
  var waiting = null;
  function login() {
    if (waiting) return waiting;
    waiting = new Promise(function (done) {
      var d = document.createElement('dialog');
      d.innerHTML = '<form><h2 style="margin:0 0 4px">Log in to Daythread</h2><p class="dim">Same login as your website admin.</p><div style="display:grid;gap:12px;margin-bottom:16px"><label>Username<input name="u" autocomplete="username" autocapitalize="off" required></label><label>Password<input name="p" type="password" autocomplete="current-password" required></label></div><p role="alert" style="color:var(--red)" hidden></p><button class="main" style="width:100%">Log in</button></form>';
      document.body.appendChild(d);
      d.addEventListener('cancel', function (e) { e.preventDefault(); });
      d.querySelector('form').addEventListener('submit', function (e) {
        e.preventDefault();
        var f = e.target, m = f.querySelector('[role=alert]'), b = f.querySelector('button');
        b.disabled = true; m.hidden = true;
        fetch('/admin/api/login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: f.u.value.trim(), password: f.p.value }) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (x) { if (!r.ok) throw new Error(x.error || 'That login did not work.'); }); })
          .then(function () { d.close(); d.remove(); waiting = null; done(); })
          .catch(function (x) { b.disabled = false; m.hidden = false; m.textContent = x.message; });
      });
      d.showModal();
    });
    return waiting;
  }

  // ---------- storage ----------
  // Cloudflare can take up to a minute to show a new save everywhere, so the last few minutes of changes are
  // remembered in this browser and laid over what the server returns.
  function recent() { try { var j = JSON.parse(localStorage.getItem(JOURNAL)) || {}; Object.keys(j).forEach(function (k) { if (Date.now() - j[k].t > 180000) delete j[k]; }); return j; } catch (e) { return {}; } }
  function remember(ops) { try { var j = recent(); ops.forEach(function (o) { j[o.id] = { t: Date.now(), rec: o.rec }; }); localStorage.setItem(JOURNAL, JSON.stringify(j)); } catch (e) { /* private window */ } }

  function load() {
    return call('data').then(function (d) {
      lastLoad = Date.now();
      var j = recent(), o = {};
      d.records.forEach(function (r) { o[r.id] = r.rec; });
      Object.keys(j).forEach(function (k) { if (j[k].rec) o[k] = j[k].rec; else delete o[k]; });
      return { ai: d.ai, records: o };
    });
  }
  function tell(o) { if (listener) listener({ docs: Object.keys(o).map(function (k) { return { id: k, data: function () { return o[k]; } }; }), metadata: { fromCache: false } }); }

  // Changes are grouped and sent at most every 1.2 seconds (one storage key can only be written once a second)
  var queue = {}, timer = null, sending = false, lastSend = 0;
  function save(id, rec) {
    return new Promise(function (ok, no) {
      var q = queue[id] || (queue[id] = { cbs: [] });
      q.rec = rec; q.cbs.push([ok, no]);
      plan();
    });
  }
  function plan() { if (!timer && !sending && Object.keys(queue).length) timer = setTimeout(flush, Math.max(60, 1200 - (Date.now() - lastSend))); }
  function flush(last) {
    clearTimeout(timer); timer = null;
    var ids = Object.keys(queue).slice(0, 40), batch = ids.map(function (i) { var q = queue[i]; delete queue[i]; return { id: i, rec: q.rec, cbs: q.cbs }; });
    if (!batch.length) return;
    var ops = batch.map(function (b) { return { id: b.id, rec: b.rec }; });
    sending = true;
    call('save', { ops: ops }, last === true ? { keepalive: true } : null).then(function () { remember(ops); batch.forEach(function (b) { b.cbs.forEach(function (c) { c[0](); }); }); }, function (e) { batch.forEach(function (b) { b.cbs.forEach(function (c) { c[1](e); }); }); })
      .then(function () { sending = false; lastSend = Date.now(); plan(); });
  }
  addEventListener('pagehide', function () { flush(true); });

  var first = load();
  first.catch(function () {});
  document.addEventListener('visibilitychange', function () { // pick up changes made on another device
    if (document.visibilityState !== 'visible' || Date.now() - lastLoad < 60000 || sending || Object.keys(queue).length) return;
    load().then(function (d) { if (!sending && !Object.keys(queue).length) tell(d.records); }, function () {});
  });

  var db = {
    doc: function (p) { var id = p.split('/').pop(); return { set: function (r) { return save(id, r); }, delete: function () { return save(id, null); } }; },
    collection: function () { return { onSnapshot: function (cb, err) { listener = cb; failed = err; first.then(function (d) { tell(d.records); }, function (e) { if (failed) failed(e); }); } }; }
  };

  // ---------- AI (Gemini, through the site's own server so the key stays secret) ----------
  function amounts(q) { // "1,20,000", "1.2 lakh", "50k"
    var out = [], m, re = /(\d[\d,]*(?:\.\d+)?)\s*(lakhs?|lacs?|k\b|crores?)?/gi;
    while ((m = re.exec(q))) { var n = parseFloat(m[1].replace(/,/g, '')), u = (m[2] || '').toLowerCase(); n *= u[0] === 'l' ? 1e5 : u[0] === 'c' ? 1e7 : u[0] === 'k' ? 1e3 : 1; if (n >= 500) out.push(n); }
    return out.slice(0, 3);
  }
  function b64(blob) { return new Promise(function (ok, no) { var r = new FileReader(); r.onload = function () { ok(String(r.result).split(',')[1]); }; r.onerror = no; r.readAsDataURL(blob); }); }
  function askAI(input, o, json) {
    o = o || {};
    var msgs = typeof input === 'string' ? [{ role: 'user', content: input }] : input.map(function (m) { return { role: m.role, content: m.content }; });
    var tool = o.tools && o.tools[0], l = msgs[msgs.length - 1], sums = tool ? amounts(l.content.split('QUESTION: ').pop()).map(function (n) { return { amount: n, result: tool.execute({ price: n }) }; }) : [];
    msgs[0].content = msgs[0].content.replace(' Use the afford tool for any purchase or new EMI.', '');
    if (sums.length) l.content += '\n\nExact sums from the app, if an amount above is a purchase price: ' + JSON.stringify(sums);
    return (o.images && o.images[0] ? b64(o.images[0]) : Promise.resolve(null)).then(function (img) { return call('ai', { messages: msgs, image: img, json: !!json }, o.signal ? { signal: o.signal } : null); });
  }
  var sample = function (i, o) { return askAI(i, o).then(function (d) { return { text: d.text }; }); };
  sample.json = function (i, o) { return askAI(i, o, true).then(function (d) { return JSON.parse(d.text.replace(/^```(?:json)?\s*|\s*```$/g, '')); }); };
  sample.limits = function () { return Promise.resolve({ images: true }); };

  window.claude = { use: function (n) {
    if (n === 'db') return Promise.resolve(db);
    if (n === 'user') return Promise.resolve({ id: function () { return Promise.resolve('me'); } });
    if (n === 'sample') return first.then(function (d) { return d.ai ? sample : null; }, function () { return null; });
    return Promise.resolve(null);
  } };
})();
