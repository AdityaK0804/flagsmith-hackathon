/**
 * Generates the zero-dependency, Shadow-DOM floating DevTools widget script
 * served at `/_devproxy/widget.js`.
 *
 * Works seamlessly in both same-origin mode (e.g. single-origin cloud preview)
 * and cross-origin mode (embedded in any external web app via <script>).
 * Also honors `?_devproxy_session=<id>` so Split-Screen A/B Preview panes stay isolated.
 */
export function buildWidgetScript(fallbackOrigin: string): string {
  const safeFallback = JSON.stringify(fallbackOrigin.replace(/\/+$/, ''));
  return `(function () {
  if (window.__FLAGSMITH_DEVPROXY_WIDGET__) return;
  window.__FLAGSMITH_DEVPROXY_WIDGET__ = true;

  var scriptEl = document.currentScript;
  var PROXY_ORIGIN = ${safeFallback};
  try {
    if (scriptEl && scriptEl.src) {
      PROXY_ORIGIN = new URL(scriptEl.src, window.location.href).origin;
    } else if (window.location.origin && window.location.origin !== 'null') {
      PROXY_ORIGIN = window.location.origin;
    }
  } catch (e) {}

  var STORAGE_KEY = 'flagsmith_devproxy_session';

  function getSessionId() {
    try {
      var params = new URLSearchParams(window.location.search);
      var forced = params.get('_devproxy_session');
      if (forced && forced.trim()) return forced.trim();
      var id = sessionStorage.getItem(STORAGE_KEY);
      if (!id) {
        id = 'tab-' + Math.random().toString(36).slice(2, 6);
        sessionStorage.setItem(STORAGE_KEY, id);
      }
      return id;
    } catch (e) {
      return 'tab-anon';
    }
  }

  var SESSION_ID = getSessionId();
  window.__FLAGSMITH_DEVPROXY_SESSION__ = SESSION_ID;

  // Hide floating pill inside split-screen embed when requested
  var hidePill = false;
  try {
    hidePill = new URLSearchParams(window.location.search).get('_devproxy_embed') === '1';
  } catch (e) {}

  var host = document.createElement('div');
  host.id = 'flagsmith-devproxy-root';
  host.style.cssText = 'position:fixed;bottom:16px;right:16px;z-index:2147483647;font-family:Inter,ui-sans-serif,system-ui,-apple-system,sans-serif;';
  function mount() {
    if (!hidePill && document.body && !document.getElementById('flagsmith-devproxy-root')) {
      document.body.appendChild(host);
    }
  }
  document.addEventListener('DOMContentLoaded', mount);
  mount();

  var shadow = host.attachShadow({ mode: 'open' });
  var isOpen = false;
  var latestState = null;

  var style = document.createElement('style');
  style.textContent = \`
    * { box-sizing: border-box; margin: 0; padding: 0; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px;
      background: linear-gradient(135deg, #0f172a, #1e1b4b);
      color: #f8fafc; border: 1px solid rgba(129, 140, 248, 0.45);
      border-radius: 9999px; padding: 9px 14px; font-size: 12px; font-weight: 600;
      cursor: pointer; box-shadow: 0 10px 28px rgba(0,0,0,0.42);
      transition: transform .15s ease, box-shadow .15s ease;
    }
    .pill:hover { transform: translateY(-1px); box-shadow: 0 14px 32px rgba(99,102,241,0.35); }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #34d399; }
    .dot.warn { background: #fbbf24; }
    .dot.crit { background: #f87171; }
    .badge {
      background: rgba(99,102,241,0.28); color: #c7d2fe;
      padding: 2px 7px; border-radius: 999px; font-size: 10.5px; font-family: ui-monospace, monospace;
    }
    .override-badge {
      background: #f59e0b; color: #111827;
      padding: 2px 6px; border-radius: 999px; font-size: 10.5px; font-weight: 700;
    }
    .panel {
      width: 376px; max-height: 550px; display: flex; flex-direction: column;
      background: #0f172a; color: #e2e8f0;
      border: 1px solid rgba(148, 163, 184, 0.25); border-radius: 14px;
      box-shadow: 0 22px 50px rgba(0,0,0,0.58); overflow: hidden; margin-bottom: 10px;
    }
    .header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 14px; background: #1e293b; border-bottom: 1px solid rgba(148,163,184,0.16);
    }
    .title { font-size: 13px; font-weight: 700; color: #fff; display: flex; align-items: center; gap: 6px; }
    .close-btn {
      background: transparent; border: none; color: #94a3b8; cursor: pointer; font-size: 16px; padding: 2px 6px;
    }
    .close-btn:hover { color: #fff; }
    .body { padding: 12px 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 12px; }
    .section-label {
      font-size: 10.5px; text-transform: uppercase; letter-spacing: .06em; color: #94a3b8; font-weight: 700; margin-bottom: 6px;
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
    select, input[type="text"] {
      width: 100%; background: #1e293b; color: #f8fafc; border: 1px solid #334155;
      border-radius: 7px; padding: 6px 8px; font-size: 12px; outline: none;
    }
    select:focus, input[type="text"]:focus { border-color: #818cf8; }
    .flag-card {
      background: #1e293b; border: 1px solid #334155; border-radius: 9px; padding: 9px 10px;
      display: flex; flex-direction: column; gap: 6px;
    }
    .flag-card.overridden { border-color: #f59e0b; background: rgba(245,158,11,0.08); }
    .flag-name { font-family: ui-monospace, monospace; font-size: 12px; font-weight: 600; color: #f8fafc; }
    .btn { border: none; border-radius: 6px; padding: 5px 9px; font-size: 11px; font-weight: 600; cursor: pointer; }
    .btn-on { background: #10b981; color: #052e16; }
    .btn-off { background: #475569; color: #f8fafc; }
    .btn-reset { background: transparent; color: #fbbf24; border: 1px solid rgba(251,191,36,0.4); }
    .btn-chaos { background: #ef4444; color: #fff; }
    .btn-subtle { background: #334155; color: #e2e8f0; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip {
      background: #0f172a; color: #cbd5e1; border: 1px solid #334155;
      border-radius: 5px; padding: 2px 6px; font-size: 10.5px; font-family: ui-monospace, monospace; cursor: pointer;
    }
    .chip:hover { border-color: #818cf8; color: #fff; }
    .footer {
      padding: 10px 14px; background: #1e293b; border-top: 1px solid rgba(148,163,184,0.16);
      display: flex; align-items: center; justify-content: space-between; font-size: 11.5px;
    }
    .footer a { color: #818cf8; text-decoration: none; font-weight: 600; }
    .footer a:hover { text-decoration: underline; }
    .muted { color: #94a3b8; font-size: 11px; }
  \`;
  shadow.appendChild(style);

  var container = document.createElement('div');
  shadow.appendChild(container);

  function api(path, method, body) {
    return fetch(PROXY_ORIGIN + path, {
      method: method || 'GET',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    }).then(function (r) { return r.json(); });
  }

  function emitChange() {
    window.dispatchEvent(new CustomEvent('flagsmith-devproxy:change', {
      detail: { sessionId: SESSION_ID, state: latestState }
    }));
  }

  function render() {
    if (hidePill) return;
    var s = latestState;
    var sessionOverrides = (s && s.overrides && s.overrides[SESSION_ID]) || {};
    var overrideCount = Object.keys(sessionOverrides).length;
    var score = s && s.audit ? s.audit.score : 100;
    var status = s && s.audit ? s.audit.status : 'healthy';
    var dotClass = status === 'critical' ? 'dot crit' : status === 'warning' ? 'dot warn' : 'dot';

    container.innerHTML = '';

    if (isOpen && s) {
      var panel = document.createElement('div');
      panel.className = 'panel';

      var header = document.createElement('div');
      header.className = 'header';
      header.innerHTML = '<div class="title"><span>Flagsmith DevProxy</span><span class="badge">' + SESSION_ID + '</span></div>';
      var closeBtn = document.createElement('button');
      closeBtn.className = 'close-btn';
      closeBtn.textContent = '×';
      closeBtn.onclick = function () { isOpen = false; render(); };
      header.appendChild(closeBtn);
      panel.appendChild(header);

      var body = document.createElement('div');
      body.className = 'body';

      // Persona selector
      var pWrap = document.createElement('div');
      pWrap.innerHTML = '<div class="section-label">Persona Impersonation (This Tab)</div>';
      var pSelect = document.createElement('select');
      var optNone = document.createElement('option');
      optNone.value = '';
      optNone.textContent = 'Real User (No Impersonation)';
      pSelect.appendChild(optNone);
      var activePersona = (s.activePersonas && s.activePersonas[SESSION_ID]) || '';
      (s.personas || []).forEach(function (p) {
        var opt = document.createElement('option');
        opt.value = p.id;
        opt.textContent = p.name + ' (' + p.identifier + ')';
        if (p.id === activePersona) opt.selected = true;
        pSelect.appendChild(opt);
      });
      pSelect.onchange = function () {
        api('/_devproxy/api/persona', 'POST', {
          sessionId: SESSION_ID,
          personaId: pSelect.value || null,
        }).then(function () { emitChange(); });
      };
      pWrap.appendChild(pSelect);
      body.appendChild(pWrap);

      // Chaos toggle
      var cWrap = document.createElement('div');
      cWrap.className = 'row';
      cWrap.innerHTML = '<div><div class="section-label" style="margin:0">Chaos / Offline Mode</div><div class="muted">Test SDK defaultFlags fallback</div></div>';
      var cBtn = document.createElement('button');
      var chaosOn = s.chaos && s.chaos.enabled;
      cBtn.className = 'btn ' + (chaosOn ? 'btn-chaos' : 'btn-subtle');
      cBtn.textContent = chaosOn ? 'Offline: ON' : 'Offline: OFF';
      cBtn.onclick = function () {
        api('/_devproxy/api/chaos', 'POST', { enabled: !chaosOn, mode: 'offline' }).then(function () { emitChange(); });
      };
      cWrap.appendChild(cBtn);
      body.appendChild(cWrap);

      // Flags list
      var fWrap = document.createElement('div');
      var fHeader = document.createElement('div');
      fHeader.className = 'row';
      fHeader.style.marginBottom = '6px';
      fHeader.innerHTML = '<div class="section-label" style="margin:0">Tab Flag Overrides (' + overrideCount + ')</div>';
      if (overrideCount > 0) {
        var clearBtn = document.createElement('button');
        clearBtn.className = 'btn btn-reset';
        clearBtn.textContent = 'Reset Tab';
        clearBtn.onclick = function () {
          api('/_devproxy/api/overrides/clear', 'POST', { sessionId: SESSION_ID }).then(function () { emitChange(); });
        };
        fHeader.appendChild(clearBtn);
      }
      fWrap.appendChild(fHeader);

      (s.discoveredFlags || []).forEach(function (flag) {
        var ov = sessionOverrides[flag.name];
        var isOv = Boolean(ov);
        var effEnabled = ov && ov.enabled !== undefined ? ov.enabled : flag.upstreamEnabled;
        var effVal = ov && ov.value !== undefined ? ov.value : flag.upstreamValue;

        var card = document.createElement('div');
        card.className = 'flag-card' + (isOv ? ' overridden' : '');

        var top = document.createElement('div');
        top.className = 'row';
        top.innerHTML = '<span class="flag-name">' + flag.name + '</span>';

        var actions = document.createElement('div');
        actions.style.cssText = 'display:flex;gap:5px;';

        var toggleBtn = document.createElement('button');
        toggleBtn.className = 'btn ' + (effEnabled ? 'btn-on' : 'btn-off');
        toggleBtn.textContent = effEnabled ? 'ON' : 'OFF';
        toggleBtn.onclick = function () {
          api('/_devproxy/api/overrides', 'POST', {
            sessionId: SESSION_ID,
            flagName: flag.name,
            enabled: !effEnabled,
          }).then(function () { emitChange(); });
        };
        actions.appendChild(toggleBtn);

        if (isOv) {
          var rBtn = document.createElement('button');
          rBtn.className = 'btn btn-reset';
          rBtn.textContent = '↺';
          rBtn.onclick = function () {
            api('/_devproxy/api/overrides/clear', 'POST', {
              sessionId: SESSION_ID,
              flagName: flag.name,
            }).then(function () { emitChange(); });
          };
          actions.appendChild(rBtn);
        }

        top.appendChild(actions);
        card.appendChild(top);

        if (flag.seenValues && flag.seenValues.length > 0) {
          var chips = document.createElement('div');
          chips.className = 'chips';
          flag.seenValues.forEach(function (val) {
            var c = document.createElement('button');
            c.className = 'chip';
            c.textContent = String(val);
            c.onclick = function () {
              api('/_devproxy/api/overrides', 'POST', {
                sessionId: SESSION_ID,
                flagName: flag.name,
                enabled: true,
                value: val,
              }).then(function () { emitChange(); });
            };
            chips.appendChild(c);
          });
          card.appendChild(chips);
        }

        fWrap.appendChild(card);
      });
      body.appendChild(fWrap);
      panel.appendChild(body);

      var footer = document.createElement('div');
      footer.className = 'footer';
      footer.innerHTML = '<span class="muted">Health: <strong style="color:#fff">' + score + '/100</strong></span>' +
        '<a href="' + PROXY_ORIGIN + '/_inspector/" target="_blank" rel="noreferrer">Open Workbench ↗</a>';
      panel.appendChild(footer);

      container.appendChild(panel);
    }

    var pill = document.createElement('button');
    pill.className = 'pill';
    pill.innerHTML =
      '<span class="' + dotClass + '"></span>' +
      '<span>DevProxy</span>' +
      '<span class="badge">' + SESSION_ID + '</span>' +
      (overrideCount > 0 ? '<span class="override-badge">' + overrideCount + ' ov</span>' : '') +
      '<span class="badge">Health ' + score + '</span>';
    pill.onclick = function () {
      isOpen = !isOpen;
      render();
    };
    container.appendChild(pill);
  }

  var lastRelevantHash = null;

  function connect() {
    api('/_devproxy/api/state').then(function (data) {
      latestState = data;
      render();
    }).catch(function () { render(); });

    try {
      var wsUrl = PROXY_ORIGIN.replace(/^http/, 'ws') + '/_devproxy/ws';
      var ws = new WebSocket(wsUrl);
      ws.onmessage = function (ev) {
        try {
          var msg = JSON.parse(ev.data);
          if (msg.type === 'state') {
            latestState = msg.payload;
            render();
            // Only notify the host app when something that changes flag evaluation
            // for THIS tab changed. Re-emitting on every broadcast creates a feedback
            // loop (refetch -> proxied request -> broadcast -> refetch).
            var p = msg.payload || {};
            var relevant = JSON.stringify({
              ov: (p.overrides || {})[SESSION_ID] || {},
              def: (p.overrides || {})['default'] || {},
              persona: (p.activePersonas || {})[SESSION_ID] || null,
              chaos: p.chaos || null
            });
            if (lastRelevantHash !== null && relevant !== lastRelevantHash) {
              emitChange();
            }
            lastRelevantHash = relevant;
          }
        } catch (e) {}
      };
      ws.onclose = function () { setTimeout(connect, 2500); };
    } catch (e) {}
  }

  render();
  connect();
})();
`;
}
