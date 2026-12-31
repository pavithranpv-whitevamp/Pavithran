// Dori on pavithran.pages.dev. The page itself (index.html) asks for "db", "user" and "sample" (the AI);
// this file provides them from /admin/dori-api/, and draws the login screen.
(function () {
  var API = '/admin/dori-api/', JOURNAL = 'dt-recent', listener = null, failed = null, lastLoad = 0;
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

  // ---------- opening screen and login ----------
  var logo = document.querySelector('header h1 svg').outerHTML, gate = document.createElement('div'), waiting = null;
  gate.id = 'gate';
  gate.innerHTML = '<style>#gate{position:fixed;inset:0;z-index:50;overflow:auto;background:radial-gradient(80% 50% at 50% 0,light-dark(#dbe6ff,#1b2850),var(--bg) 75%);display:grid;place-items:center;padding:max(24px,env(safe-area-inset-top)) 20px max(24px,env(safe-area-inset-bottom));transition:opacity .3s}#gate.off{opacity:0;pointer-events:none}#gate .in{width:100%;max-width:380px}#gate .lg svg{width:84px;height:84px;display:block;margin:0 auto 18px}#gate .nm{font-size:38px;font-weight:800;letter-spacing:-.04em;line-height:1.05;text-align:center;margin:0 0 6px;display:block}#gate .tag{text-align:center;color:var(--dim);margin:0 auto 28px}#gate form{display:grid;gap:14px}#gate input:not([type=checkbox]){margin-top:6px;background:var(--card);border-color:var(--line);min-height:56px}#gate .pw{position:relative}#gate .pw button{position:absolute;right:6px;bottom:6px;background:none;color:var(--dim);padding:0 12px;font-size:14px}#gate .pw input{padding-right:76px}#gate .rm{display:flex;align-items:center;gap:12px;min-height:44px;color:var(--ink);cursor:pointer}#gate .rm input{appearance:none;flex:none;width:52px;height:32px;min-height:0;padding:0;border:0;border-radius:16px;background:var(--soft);position:relative;cursor:pointer;transition:background .2s}#gate .rm input::after{content:"";position:absolute;left:3px;top:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px #0005;transition:transform .2s}#gate .rm input:checked{background:var(--blue)}#gate .rm input:checked::after{transform:translateX(20px)}#gate .main{min-height:56px;border-radius:18px;font-size:16px}#gate .er{color:var(--red);font-weight:600;margin:0}#gate .ft{text-align:center;color:var(--dim);font-size:13px;margin:18px auto 0}</style><div class="in"><div class="lg">' + logo + '</div><h1 class="nm">Dori</h1><p class="tag">Money and life on one thread</p><form hidden><label>Username<input id="g-user" name="username" autocomplete="username" autocapitalize="off" spellcheck="false" required></label><label class="pw">Password<input id="g-pass" name="password" type="password" autocomplete="current-password" required><button type="button" aria-label="Show password">Show</button></label><label class="rm"><input type="checkbox" id="g-keep" checked>Remember me on this device</label><p class="er" role="alert" hidden></p><button class="main">Log in</button></form><p class="ft" hidden>Forgot it? Your website admin login always works here.</p></div>';
  document.body.appendChild(gate);
  var form = gate.querySelector('form'), eye = gate.querySelector('.pw button');
  eye.onclick = function () { var i = form.password, show = i.type === 'password'; i.type = show ? 'text' : 'password'; eye.textContent = show ? 'Hide' : 'Show'; eye.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); };
  function openGate() { document.querySelectorAll('dialog[open]').forEach(function (d) { d.close(); }); gate.hidden = false; gate.classList.remove('off'); document.documentElement.style.overflow = 'hidden'; }
  function closeGate() { gate.classList.add('off'); document.documentElement.style.overflow = ''; setTimeout(function () { if (gate.classList.contains('off')) gate.hidden = true; }, 350); }
  function login() {
    if (waiting) return waiting;
    waiting = new Promise(function (done) {
      openGate(); form.hidden = false; gate.querySelector('.ft').hidden = false;
      form.onsubmit = function (e) {
        e.preventDefault();
        var er = gate.querySelector('.er'), b = form.querySelector('.main');
        b.disabled = true; b.textContent = 'Checking…'; er.hidden = true;
        fetch(API + 'login', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username: form.username.value.trim(), password: form.password.value, remember: document.getElementById('g-keep').checked }) })
          .then(function (r) { return r.json().catch(function () { return {}; }).then(function (x) { if (!r.ok) throw new Error(x.error || 'That login did not work.'); }); })
          .then(function () { form.password.value = ''; waiting = null; done(); closeGate(); }, function (x) { er.hidden = false; er.textContent = x.message === 'Failed to fetch' ? 'No connection. Try again.' : x.message; })
          .then(function () { b.disabled = false; b.textContent = 'Log in'; });
      };
    });
    return waiting;
  }
  function leave() { try { localStorage.removeItem(JOURNAL); } catch (e) { /* private window */ } queue = {}; location.reload(); }
  window.DT_AUTH = {
    user: '', own: false,
    out: function () { return flushAll().then(function () { return call('logout', {}); }).then(leave); },
    everywhere: function () { return flushAll().then(function () { return call('account', { everywhere: true }); }).then(leave); },
    change: function (x) { return call('account', x).then(function (d) { window.DT_AUTH.user = d.user; window.DT_AUTH.own = true; return d; }); }
  };

  // ---------- storage ----------
  // Cloudflare can take up to a minute to show a new save everywhere, so the last few minutes of changes are
  // remembered in this browser and laid over what the server returns.
  function recent() { try { var j = JSON.parse(localStorage.getItem(JOURNAL)) || {}; Object.keys(j).forEach(function (k) { if (Date.now() - j[k].t > 180000) delete j[k]; }); return j; } catch (e) { return {}; } }
  function remember(ops) { try { var j = recent(); ops.forEach(function (o) { j[o.id] = { t: Date.now(), rec: o.rec }; }); localStorage.setItem(JOURNAL, JSON.stringify(j)); } catch (e) { /* private window */ } }

  function load() {
    return call('data').then(function (d) {
      lastLoad = Date.now(); window.DT_AUTH.user = d.user; window.DT_AUTH.own = d.own;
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
  function flushAll() { return new Promise(function (ok) { var n = 0; (function wait() { if ((!sending && !Object.keys(queue).length) || n++ > 40) ok(); else setTimeout(wait, 150); })(); }); }
  addEventListener('pagehide', function () { flush(true); });

  var first = load();
  first.then(function () { if (!waiting) closeGate(); }, closeGate);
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
