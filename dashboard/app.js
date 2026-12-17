/* Varlin dashboards: one renderer for /dashboard/ (a company's live view) and /console/ (the Varlin team's
   view across deployments). This file is only code: the numbers come from the company's own machine
   (python -m varlin dashboard) or from a metrics file dropped on the page, and never pass through varlin.dev.
   Everything is built with DOM methods and textContent, never innerHTML: a metrics file is untrusted input. */
(function () {
  "use strict";
  var SCHEMA = "varlin.metrics/1";
  var SVGNS = "http://www.w3.org/2000/svg";

  // ---------------------------------------------------------------- small helpers
  function h(tag, attrs) {
    var el = document.createElement(tag);
    for (var k in (attrs || {})) {
      if (attrs[k] == null || attrs[k] === false) continue;
      if (k === "text") el.textContent = attrs[k];
      else if (k === "on") for (var ev in attrs.on) el.addEventListener(ev, attrs.on[ev]);
      else el.setAttribute(k, attrs[k]);
    }
    for (var i = 2; i < arguments.length; i++) add(el, arguments[i]);
    return el;
  }
  function add(el, c) {
    if (c == null || c === false) return;
    if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
    else el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
  }
  function s(tag, attrs) {
    var el = document.createElementNS(SVGNS, tag);
    for (var k in (attrs || {})) if (attrs[k] != null) el.setAttribute(k, attrs[k]);
    return el;
  }
  function num(x) { return typeof x === "number" && isFinite(x); }
  function usd(x, digits) {
    if (!num(x)) return "unavailable";
    var a = Math.abs(x), d = digits != null ? digits : (a >= 100 ? 0 : a >= 1 ? 2 : a >= 0.01 ? 3 : 5);
    return (x < 0 ? "−$" : "$") + a.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }
  function count(x) { return num(x) ? Math.round(x).toLocaleString("en-US") : "—"; }
  function pct(x) { return num(x) ? Math.round(x * 100) + "%" : "—"; }
  function when(iso) {
    if (!iso) return "—";
    var d = new Date(iso);
    return isNaN(d) ? String(iso) : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
  }
  function ago(iso) {
    var t = Date.parse(iso);
    if (isNaN(t)) return "";
    var m = Math.round((Date.now() - t) / 60000);
    return m < 2 ? "just now" : m < 120 ? m + " min ago" : m < 2880 ? Math.round(m / 60) + " h ago" : Math.round(m / 1440) + " days ago";
  }
  function chip(text, tone) { return h("span", { class: "chip", "data-tone": tone || null, text: text }); }

  var MODE = { active: "good", shadow: null, disabled: "serious", approved: null };
  var CLASS = {
    saves: ["saves money", "good"], on_track: ["on track", "good"], undetermined: ["too close to call", "warning"],
    loses: ["costs more", "critical"], blocked: ["blocked", "critical"], insufficient_data: ["not enough data yet", null]
  };
  var ICON = { critical: "!!", serious: "!", warning: "i" };

  function validate(m) {
    if (!m || typeof m !== "object" || m.schema !== SCHEMA) throw new Error("not a Varlin metrics file (expected " + SCHEMA + ")");
    if (!Array.isArray(m.workflows)) m.workflows = [];
    if (!Array.isArray(m.alerts)) m.alerts = [];
    if (!Array.isArray(m.events)) m.events = [];
    m.deployment = m.deployment || {};
    return m;
  }

  // ---------------------------------------------------------------- one deployment
  function render(root, m) {
    root.textContent = "";
    var dep = m.deployment, wfs = m.workflows;
    var modes = dep.by_mode || {};
    var served = (modes.warm || 0), total = dep.requests || 0;

    add(root, h("div", { class: "source" },
      h("span", null, h("span", { class: "dot " + (m.bypassed ? "off" : "live") }), m.bypassed ? "Varlin bypassed" : "Varlin on"),
      h("span", { text: "updated " + when(m.generated_at) + " (" + ago(m.generated_at) + ")" }),
      h("span", { text: "Varlin " + (m.varlin_version || "?") })));

    if (m.bypassed) add(root, h("div", { class: "banner", role: "status" },
      h("strong", { text: "Varlin is switched off. " }),
      "Every request goes straight to your agent and nothing is recorded. Turn it back on with ",
      h("code", { text: "python -m varlin bypass off --by \"Your name\"" }), "."));

    // what needs a person
    add(root, h("h2", { text: "Needs attention" }));
    if (!m.alerts.length) add(root, h("p", { class: "note", text: "Nothing needs attention." }));
    else add(root, h("ul", { class: "alerts" }, m.alerts.map(function (a) {
      return h("li", null, h("span", { class: "icon", "data-tone": a.level, "aria-hidden": "true", text: ICON[a.level] || "i" }),
        h("span", null, h("span", { class: "sr-only", text: a.level + ": " }), a.text));
    })));

    // headline numbers
    var net = dep.net_usd_to_date;
    add(root, h("div", { class: "tiles" },
      tile("Net saving to date", num(net) ? usd(net, 2) : "unavailable",
           num(net) ? (net >= 0 ? "after every one-time cost" : "one-time costs not yet recovered") + (dep.net_basis && dep.net_basis !== "measured" ? " · " + dep.net_basis : "") : "set prices to see it"),
      tile("Requests seen", count(total), count(modes.cold) + " agent · " + count(modes.warm) + " compiled · " + count(modes.deopt) + " handed back"),
      tile("Served by compiled code", total ? pct(served / total) : "—", "of all requests"),
      tile("Writes with unknown outcome", m.unknown_writes == null ? "unavailable" : count(m.unknown_writes),
           m.unknown_writes ? "check each by hand" : "none to check")));

    // workflows
    add(root, h("h2", { text: "Workflows" }));
    if (!wfs.length) add(root, h("p", { class: "note", text: "No compiled workflows yet. Varlin compiles a workflow once your agent has handled it a few times; it then runs in shadow, where it never acts." }));
    else {
      add(root, h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null,
          h("th", { scope: "col", text: "Workflow" }), h("th", { scope: "col", text: "Mode" }),
          h("th", { scope: "col", class: "num", text: "Shadow: matched" }), h("th", { scope: "col", class: "num", text: "handed back" }),
          h("th", { scope: "col", class: "num", text: "wrong change" }), h("th", { scope: "col", class: "num", text: "made-up figure" }),
          h("th", { scope: "col", class: "num", text: "Live runs" }), h("th", { scope: "col", class: "num", text: "handed back" }),
          h("th", { scope: "col", text: "Savings" }))),
        h("tbody", null, wfs.map(function (w) {
          var sh = w.shadow || {}, rp = w.reply || {}, lv = w.live || {}, e = w.economics || {};
          var cls = CLASS[e.classification] || [e.classification || "—", null];
          var mode = w.mode + (w.mode === "active" && num(w.rollout_percent) && w.rollout_percent < 100 ? " " + w.rollout_percent + "%" : "");
          return h("tr", null,
            h("td", null, h("span", { class: "mono", text: w.name }), h("span", { class: "reason", text: "v" + w.version + (w.fresh === false ? " · stale: recompile" : "") })),
            h("td", null, chip(mode, MODE[w.mode])),
            h("td", { class: "num", text: count(sh.match) }),
            h("td", { class: "num", text: count((sh.agree_handback || 0) + (sh.missed || 0)) }),
            h("td", { class: "num", text: count((sh.mismatch || 0) + (sh.early || 0)) }),
            h("td", { class: "num", text: count(rp.unsupported) }),
            h("td", { class: "num", text: count(lv.runs) }),
            h("td", { class: "num", text: count(lv.handed_back) }),
            h("td", null, chip(cls[0], cls[1]), e.reason ? h("span", { class: "reason", text: e.reason }) : null));
        })))));
      add(root, h("p", { class: "note", text: "Shadow: the compiled code runs beside your agent on the same requests and never acts. A wrong change or a made-up figure blocks it from going live. Handed back means the code passed the request to your agent, which is safe." }));
    }

    // cost per run
    var priced = wfs.filter(function (w) { var e = w.economics || {}; return num(e.baseline_usd_per_exec) && num(e.compiled_usd_per_exec); });
    add(root, h("h2", { text: "Cost per request" }));
    if (!priced.length) add(root, h("p", { class: "note", text: "Shown once a workflow has at least " + (m.min_samples || 30) + " requests served by your agent and " + (m.min_samples || 30) + " by compiled code, with prices set." }));
    else add(root, costChart(priced));

    // economics detail
    var econ = wfs.filter(function (w) { return w.economics; });
    if (econ.length) {
      add(root, h("h2", { text: "Payback" }));
      add(root, h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null,
          h("th", { scope: "col", text: "Workflow" }), h("th", { scope: "col", class: "num", text: "One-time cost" }),
          h("th", { scope: "col", class: "num", text: "Agent / request" }), h("th", { scope: "col", class: "num", text: "Varlin / request" }),
          h("th", { scope: "col", class: "num", text: "Saving / request (95% range)" }), h("th", { scope: "col", class: "num", text: "Pays back after" }),
          h("th", { scope: "col", class: "num", text: "Net so far" }))),
        h("tbody", null, econ.map(function (w) {
          var e = w.economics, ci = Array.isArray(e.net_ci95) ? e.net_ci95 : null;
          var back = num(e.break_even_executions) ? count(Math.ceil(e.break_even_executions)) + " requests" +
            (num(e.payback_days) && e.payback_days > 0 ? " (~" + Math.ceil(e.payback_days) + " days more)" : "") : "—";
          return h("tr", null,
            h("td", { class: "mono", text: w.name }),
            h("td", { class: "num", text: usd(e.one_time_usd, 2) + (e.one_time_is_lower_bound ? " or more" : "") }),
            h("td", { class: "num", text: num(e.baseline_usd_per_exec) ? usd(e.baseline_usd_per_exec) : "—" }),
            h("td", { class: "num", text: num(e.compiled_usd_per_exec) ? usd(e.compiled_usd_per_exec) : "—" }),
            h("td", { class: "num", text: num(e.net_usd_per_exec) ? usd(e.net_usd_per_exec) + (ci ? " (" + usd(ci[0]) + " to " + usd(ci[1]) + ")" : "") : "—" }),
            h("td", { class: "num", text: back }),
            h("td", { class: "num", text: num(e.realised_net_usd) ? usd(e.realised_net_usd, 2) : "—" }));
        })))));
      add(root, h("p", { class: "note", text: "Model tokens only. Not counted: " + ((m.excluded_costs || []).join("; ") || "compute, storage, people's time") +
        ". Payback is paced by requests compiled code actually served, so a small rollout pays back more slowly." }));
    }

    // history
    if (m.events.length) {
      add(root, h("h2", { text: "Recent changes" }));
      add(root, h("ul", { class: "events" }, m.events.map(function (e) {
        return h("li", null, h("time", { datetime: e.at || "", text: when(e.at) }),
          h("span", null, h("span", { class: "mono", text: e.workflow === "*" ? "all workflows" : e.workflow + (e.version ? " v" + e.version : "") }),
            " · " + String(e.event || "").replace(/_/g, " ") + (e.automatic ? " (automatic)" : "")));
      })));
    }
  }

  function niceStep(x) {        // 1, 2 or 5 times a power of ten: round axis ticks
    var p = Math.pow(10, Math.floor(Math.log10(x))), f = x / p;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
  }
  function tile(k, v, d) { return h("div", { class: "tile" }, h("div", { class: "tk", text: k }), h("div", { class: "tv", text: v }), h("div", { class: "td", text: d })); }

  // Horizontal grouped bars: agent alone vs with Varlin, per workflow. One axis (dollars per request).
  function costChart(rows) {
    var wrap = h("div", { class: "chart" });
    add(wrap, h("div", { class: "legend" },
      h("span", { style: "--c: var(--s-agent)", text: "Your agent alone" }),
      h("span", { style: "--c: var(--s-varlin)", text: "With Varlin (incl. hand-backs)" })));
    var W = 1080, barH = 12, gap = 2, groupH = barH * 2 + gap, rowGap = 22, top = 8, axisH = 24;
    var H = top + rows.length * (groupH + rowGap) + axisH;
    var peak = Math.max.apply(null, rows.map(function (w) { return Math.max(w.economics.baseline_usd_per_exec, w.economics.compiled_usd_per_exec); })) || 1;
    var step = niceStep(peak / 4), max = step * Math.ceil(peak / step), ticks = Math.round(max / step);
    var plotX = 260, plotW = W - plotX - 100;
    var svg = s("svg", { viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Cost per request by workflow, your agent alone and with Varlin" });
    // gridlines (recessive) and axis ticks
    for (var i = 0; i <= ticks; i++) {
      var x = plotX + plotW * i / ticks;
      svg.appendChild(s("line", { x1: x, x2: x, y1: top - 4, y2: H - axisH, stroke: "var(--grid)", "stroke-width": 1 }));
      var t = s("text", { x: x, y: H - 6, "text-anchor": "middle" }); t.textContent = i === 0 ? "$0" : usd(step * i); svg.appendChild(t);
    }
    var tip = h("div", { class: "tip", role: "tooltip" });
    rows.forEach(function (w, r) {
      var y0 = top + r * (groupH + rowGap);
      var name = s("text", { x: plotX - 12, y: y0 + groupH / 2 + 4, "text-anchor": "end", class: "lbl" });
      name.textContent = w.name.length > 36 ? w.name.slice(0, 35) + "…" : w.name; svg.appendChild(name);
      [["Your agent alone", w.economics.baseline_usd_per_exec, "var(--s-agent)"],
       ["With Varlin", w.economics.compiled_usd_per_exec, "var(--s-varlin)"]].forEach(function (b, j) {
        var y = y0 + j * (barH + gap), len = Math.max(2, plotW * b[1] / max);
        // 4px rounded data end, square at the baseline
        var d = "M" + plotX + "," + y + "h" + (len - 4) + "a4,4 0 0 1 4,4v" + (barH - 8) + "a4,4 0 0 1 -4,4h" + (-(len - 4)) + "z";
        svg.appendChild(s("path", { d: d, fill: b[2] }));
        var v = s("text", { x: plotX + len + 6, y: y + barH - 2 }); v.textContent = usd(b[1]); svg.appendChild(v);
        var hit = s("rect", { x: plotX, y: y - 2, width: plotW, height: barH + 4, fill: "transparent" });
        hit.addEventListener("pointermove", function (ev) {
          tip.textContent = "";
          add(tip, [h("b", { text: w.name }), h("br"), b[0] + ": " + usd(b[1]) + " per request"]);
          var r0 = wrap.getBoundingClientRect();
          tip.style.left = Math.min(ev.clientX - r0.left + 12, r0.width - 240) + "px";
          tip.style.top = (ev.clientY - r0.top + 12) + "px"; tip.style.opacity = 1;
        });
        hit.addEventListener("pointerleave", function () { tip.style.opacity = 0; });
        svg.appendChild(hit);
      });
    });
    svg.appendChild(s("line", { x1: plotX, x2: plotX, y1: top - 4, y2: H - axisH, stroke: "var(--axis)", "stroke-width": 1 }));
    add(wrap, svg); add(wrap, tip);
    return wrap;
  }

  // ---------------------------------------------------------------- reading files
  function readFiles(files, done) {
    Array.prototype.forEach.call(files, function (f) {
      var r = new FileReader();
      r.onload = function () { try { done(validate(JSON.parse(r.result)), f.name); } catch (e) { done(null, f.name, e); } };
      r.readAsText(f);
    });
  }
  function dropZone(el, onFiles) {
    ["dragenter", "dragover"].forEach(function (t) { el.addEventListener(t, function (e) { e.preventDefault(); el.classList.add("over"); }); });
    ["dragleave", "drop"].forEach(function (t) { el.addEventListener(t, function (e) { e.preventDefault(); el.classList.remove("over"); }); });
    el.addEventListener("drop", function (e) { if (e.dataTransfer && e.dataTransfer.files.length) onFiles(e.dataTransfer.files); });
  }

  // ---------------------------------------------------------------- /dashboard/: one company
  function startDashboard() {
    var out = document.getElementById("out"), status = document.getElementById("status"), drop = document.getElementById("drop");
    var title = document.getElementById("title"), input = document.getElementById("file");
    var params = new URLSearchParams(location.hash.slice(1)), src = params.get("src"), timer = null;
    function show(m) { title.textContent = m.label || "Varlin"; document.title = (m.label || "Varlin") + " | Varlin dashboard"; render(out, m); }
    function say(text) { status.textContent = text; }
    // only a local address: this page never fetches numbers from anywhere else
    var local = src && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/metrics\.json(\?|$)/.test(src);
    if (src && !local) say("That link does not point at this computer, so it was not opened.");
    if (local) {
      drop.hidden = true;
      var poll = function () {
        fetch(src, { cache: "no-store", credentials: "omit", targetAddressSpace: "loopback" })
          .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); })
          .then(function (m) { show(validate(m)); say(""); })
          .catch(function () {
            // Served by `python -m varlin dashboard` itself (same origin): no browser permission is involved.
            if (src.indexOf(location.origin + "/") === 0) {
              say("Lost the connection to Varlin. Check that `python -m varlin dashboard` is still running, then reload. " +
                  "Or run `python -m varlin metrics --out metrics.json` and drop the file here.");
              drop.hidden = false;
              return;
            }
            say("Can't reach Varlin on this computer. If your browser asked to let varlin.dev access devices on your " +
                "local network, choose Allow (or allow it in the site settings next to the address bar), then reload. " +
                "Also check that `python -m varlin dashboard` is still running. If your browser or company settings " +
                "block this (Safari often does), run `python -m varlin metrics --out metrics.json` and drop the file here.");
            drop.hidden = false;
          });
      };
      poll(); timer = setInterval(poll, 15000);
      document.addEventListener("visibilitychange", function () { if (!document.hidden) poll(); });
    }
    function files(fs) {
      readFiles(fs, function (m, name, err) {
        if (!m) return say(name + ": " + (err && err.message || "could not read it"));
        if (timer) clearInterval(timer);
        drop.hidden = true; say("Showing " + name + " (a file: it does not update)."); show(m);
      });
    }
    dropZone(drop, files);
    input.addEventListener("change", function () { files(input.files); });
  }

  // ---------------------------------------------------------------- /console/: every deployment
  var KEY = "varlin-console-v1";
  function startConsole() {
    var list = document.getElementById("list"), detail = document.getElementById("detail"), status = document.getElementById("status");
    var drop = document.getElementById("drop"), input = document.getElementById("file");
    var store = {};
    try { store = JSON.parse(localStorage.getItem(KEY) || "{}") || {}; } catch (e) { store = {}; }
    var picked = null;
    function save() { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { status.textContent = "Could not save in this browser: " + e.message; } }
    function worst(m) {
      var lv = m.alerts.map(function (a) { return a.level; });
      return lv.indexOf("critical") >= 0 ? "critical" : lv.indexOf("serious") >= 0 ? "serious" : lv.indexOf("warning") >= 0 ? "warning" : "good";
    }
    function draw() {
      list.textContent = "";
      var keys = Object.keys(store).sort(function (a, b) {
        var o = { critical: 0, serious: 1, warning: 2, good: 3 };
        return o[worst(store[a])] - o[worst(store[b])] || a.localeCompare(b);
      });
      if (!keys.length) { add(list, h("p", { class: "note", text: "No deployments yet. Drop metrics files above." })); detail.textContent = ""; return; }
      var total = 0, known = true;
      keys.forEach(function (k) { var n = store[k].deployment.net_usd_to_date; if (num(n)) total += n; else known = false; });
      add(list, h("div", { class: "tiles" },
        tile("Deployments", count(keys.length), keys.filter(function (k) { return store[k].bypassed; }).length + " bypassed"),
        tile("Net saving, all deployments", usd(total, 2), known ? "sum of each report" : "some deployments have no prices"),
        tile("Need attention", count(keys.filter(function (k) { var w = worst(store[k]); return w === "critical" || w === "serious"; }).length), "critical or serious alerts")));
      add(list, h("div", { class: "table-wrap" }, h("table", null,
        h("thead", null, h("tr", null,
          h("th", { scope: "col", text: "Deployment" }), h("th", { scope: "col", text: "State" }), h("th", { scope: "col", text: "Report from" }),
          h("th", { scope: "col", class: "num", text: "Active / shadow" }), h("th", { scope: "col", class: "num", text: "Requests" }),
          h("th", { scope: "col", class: "num", text: "Net saving" }), h("th", { scope: "col", text: "" }))),
        h("tbody", null, keys.map(function (k) {
          var m = store[k], w = worst(m), stale = Date.now() - Date.parse(m.generated_at) > 7 * 864e5;
          var act = m.workflows.filter(function (x) { return x.mode === "active"; }).length;
          var sh = m.workflows.filter(function (x) { return x.mode === "shadow"; }).length;
          var row = h("tr", { class: "pick", tabindex: "0", "aria-selected": String(picked === k),
              on: { click: function () { picked = k; draw(); }, keydown: function (e) { if (e.key === "Enter") { picked = k; draw(); } } } },
            h("td", null, h("strong", { text: m.label })),
            h("td", null, m.bypassed ? [chip("bypassed", "serious"), " "] : null,
              chip(w === "good" ? "ok" : m.alerts.length + " alert" + (m.alerts.length > 1 ? "s" : ""), w)),
            h("td", null, when(m.generated_at), stale ? h("span", { class: "reason", text: "over a week old: ask for a fresh file" }) : null),
            h("td", { class: "num", text: act + " / " + sh }),
            h("td", { class: "num", text: count(m.deployment.requests) }),
            h("td", { class: "num", text: num(m.deployment.net_usd_to_date) ? usd(m.deployment.net_usd_to_date, 2) : "—" }),
            h("td", null, h("button", { class: "btn", type: "button", text: "Remove",
              on: { click: function (e) { e.stopPropagation(); delete store[k]; if (picked === k) picked = null; save(); draw(); } } })));
          return row;
        })))));
      detail.textContent = "";
      if (picked && store[picked]) { add(detail, h("h2", { text: store[picked].label })); var d = h("div"); add(detail, d); render(d, store[picked]); }
    }
    function files(fs) {
      readFiles(fs, function (m, name, err) {
        if (!m) { status.textContent = name + ": " + (err && err.message || "could not read it"); return; }
        var k = m.label || name, prev = store[k];
        if (!prev || Date.parse(m.generated_at) >= Date.parse(prev.generated_at)) store[k] = m;
        picked = k; save(); status.textContent = "Loaded " + name + "."; draw();
      });
    }
    dropZone(drop, files);
    input.addEventListener("change", function () { files(input.files); input.value = ""; });
    document.getElementById("clear").addEventListener("click", function () {
      if (confirm("Remove every deployment from this browser?")) { store = {}; picked = null; save(); draw(); }
    });
    draw();
  }

  window.VarlinDashboard = { render: render, validate: validate, startDashboard: startDashboard, startConsole: startConsole };
})();
