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
    :host { all: initial; }
    .pill {
      display: inline-flex; align-items: center; gap: 8px;
      background: #ffffff; color: #141518;
      border: 1px solid #e4e4de; border-radius: 10px; padding: 8px 12px 8px 10px;
      font: 600 12.5px/1 Inter, ui-sans-serif, system-ui, sans-serif;
      cursor: pointer; box-shadow: 0 1px 2px rgba(20,21,24,.06), 0 8px 24px -8px rgba(20,21,24,.22);
      transition: transform 150ms cubic-bezier(0.23,1,0.32,1), box-shadow 150ms;
    }
    .pill:hover { box-shadow: 0 1px 2px rgba(20,21,24,.08), 0 12px 28px -8px rgba(20,21,24,.28); }
    .pill:active { transform: scale(0.97); }
    .dot { width: 8px; height: 8px; border-radius: 50%; background: #17803d; }
    .dot.warn { background: #b7791f; }
    .dot.crit { background: #c0352b; }
    .badge {
      background: #f1f1ec; color: #3f4249; border-radius: 5px;
      padding: 3px 6px; font: 500 11px/1 "IBM Plex Mono", ui-monospace, monospace;
    }
    .override-badge {
      background: #141518; color: #fff; border-radius: 5px;
      padding: 3px 6px; font: 600 11px/1 Inter, sans-serif;
    }
    .panel {
      width: 360px; max-height: 560px; display: flex; flex-direction: column;
      background: #ffffff; color: #141518;
      font: 400 13px/1.45 Inter, ui-sans-serif, system-ui, sans-serif;
      border: 1px solid #e4e4de; border-radius: 12px;
      box-shadow: 0 1px 2px rgba(20,21,24,.06), 0 24px 48px -16px rgba(20,21,24,.28);
      overflow: hidden; margin-bottom: 10px;
    }
    .header {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 14px; border-bottom: 1px solid #ececE6; background: #fbfbf9;
    }
    .title { font-size: 13.5px; font-weight: 600; color: #141518; display: flex; align-items: center; gap: 8px; letter-spacing: -0.01em; }
    .close-btn {
      display: inline-flex; align-items: center; justify-content: center;
      width: 28px; height: 28px; border-radius: 7px;
      background: transparent; border: none; color: #6b6e76; cursor: pointer; font-size: 16px;
    }
    .close-btn:hover { background: #f1f1ec; color: #141518; }
    .body { padding: 14px; overflow-y: auto; display: flex; flex-direction: column; gap: 16px; }
    .section-label {
      font: 500 11px/16px "IBM Plex Mono", ui-monospace, monospace; color: #8a8a8a; margin-bottom: 6px;
      text-transform: none; letter-spacing: 0;
    }
    .row { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
    select, input[type="text"] {
      width: 100%; height: 34px; background: #fff; color: #141518; border: 1px solid #d4d4cc;
      border-radius: 8px; padding: 0 10px; font: 400 12.5px Inter, sans-serif; outline: none;
    }
    select:focus, input[type="text"]:focus { border-color: #141518; box-shadow: 0 0 0 3px rgba(20,21,24,.08); }
    .flag-card {
      background: #fff; border: 1px solid #ececE6; border-radius: 10px; padding: 10px 12px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .flag-card.overridden { border-color: #141518; background: #fbfbf9; }
    .flag-name { font: 500 12px/1.3 "IBM Plex Mono", ui-monospace, monospace; color: #141518; }
    .btn {
      border: none; border-radius: 7px; padding: 0 10px; height: 28px;
      font: 500 12px/1 Inter, sans-serif; cursor: pointer;
      transition: transform 150ms cubic-bezier(0.23,1,0.32,1);
    }
    .btn:active { transform: scale(0.97); }
    /* ON / OFF render as switches */
    .btn-on, .btn-off {
      position: relative; width: 40px; height: 23px; padding: 0; border-radius: 999px;
      font-size: 0; color: transparent; transition: background-color 150ms cubic-bezier(0.23,1,0.32,1);
    }
    .btn-on { background: #17803d; }
    .btn-off { background: #d6d6d2; }
    .btn-on::after, .btn-off::after {
      content: ""; position: absolute; top: 3px; left: 3px; width: 17px; height: 17px; border-radius: 50%;
      background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25);
      transition: transform 200ms cubic-bezier(0.23,1,0.32,1);
    }
    .btn-on::after { transform: translateX(17px); }
    .btn-reset { background: #fff; color: #141518; box-shadow: inset 0 0 0 1px #d4d4cc; }
    .btn-chaos { background: #b42318; color: #fff; }
    .btn-subtle { background: #f1f1ec; color: #141518; }
    .chips { display: flex; flex-wrap: wrap; gap: 4px; }
    .chip {
      background: #f6f6f2; color: #3f4249; border: 1px solid #ececE6;
      border-radius: 6px; padding: 3px 7px; font: 400 11px/1.3 "IBM Plex Mono", ui-monospace, monospace; cursor: pointer;
    }
    .chip:hover { border-color: #141518; color: #141518; }
    .footer {
      padding: 10px 14px; background: #fbfbf9; border-top: 1px solid #ececE6;
      display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: #3f4249;
    }
    .footer a { color: #141518; text-decoration: none; font-weight: 600; }
    .footer a:hover { text-decoration: underline; }
    .muted { color: #6b6e76; font-size: 11.5px; }
    @media (prefers-reduced-motion: reduce) { .btn-on::after, .btn-off::after, .pill, .btn { transition: none; } }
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
      pWrap.innerHTML = '<div class="section-label">Persona for this tab</div>';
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
      cWrap.innerHTML = '<div><div class="section-label" style="margin:0">Simulate an outage</div><div class="muted">Checks your defaultFlags fallback</div></div>';
      var cBtn = document.createElement('button');
      var chaosOn = s.chaos && s.chaos.enabled;
      cBtn.className = 'btn ' + (chaosOn ? 'btn-chaos' : 'btn-subtle');
      cBtn.textContent = chaosOn ? 'Outage on' : 'Outage off';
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
      fHeader.innerHTML = '<div class="section-label" style="margin:0">Flag overrides for this tab (' + overrideCount + ')</div>';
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
      footer.innerHTML = '<span class="muted">Health: <strong style="color:#141518">' + score + '/100</strong></span>' +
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
