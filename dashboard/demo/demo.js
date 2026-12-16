/* Varlin demo page. The demo runs on the presenter's machine (python -m demo.present); this page only shows
   its state and sends "next", "approve" and "restart". The local address and token ride in the #fragment,
   which a browser never sends to a server. Built with DOM methods and textContent, never innerHTML. */
(function () {
  "use strict";

  // ---------------------------------------------------------------- helpers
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
  function add(el) {                // add(el, child, child, ...): children may be nodes, text or arrays
    for (var i = 1; i < arguments.length; i++) {
      var c = arguments[i];
      if (c == null || c === false) continue;
      if (Array.isArray(c)) c.forEach(function (x) { add(el, x); });
      else el.appendChild(typeof c === "string" || typeof c === "number" ? document.createTextNode(String(c)) : c);
    }
  }
  function num(x) { return typeof x === "number" && isFinite(x); }
  function chip(text, tone) { return h("span", { class: "chip", "data-tone": tone || null, text: text }); }
  function secs(ms) { return num(ms) ? (ms / 1000).toFixed(ms < 10000 ? 1 : 0) + "\u00a0s" : "—"; }
  function count(x) { return num(x) ? Math.round(x).toLocaleString("en-US") : "—"; }
  function one(x) { return num(x) ? (Math.round(x * 10) / 10).toLocaleString("en-US") : "—"; }
  function usd(x) {           // tiny amounts keep two significant digits: $0.00002, not $0.0000
    if (!num(x)) return "—";
    return "$" + (x >= 0.1 ? x.toFixed(3) : x >= 0.001 ? x.toFixed(4) : String(parseFloat(x.toPrecision(2))));
  }
  function avg(rows, k) {
    var v = rows.map(function (r) { return r[k]; });
    return v.length && v.every(num) ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null;
  }
  function plural(n, w) { return n + " " + w + (n === 1 ? "" : "s"); }

  var BEATS = ["intro", "cold", "identify", "code", "approve", "warm", "fallback", "summary"];
  var STEPS = ["The agent at work", "Varlin finds the pattern", "Python generated", "Human approval",
               "Guarded execution", "Fallback"];
  var NEXT = { intro: "Start the agent →", cold: "Find the pattern →", identify: "Show the code →",
               code: "Send for approval →", approve: "Run new tickets →", warm: "Send an unusual ticket →",
               fallback: "Results →", summary: "Done" };

  // ---------------------------------------------------------------- connection
  var q = new URLSearchParams(location.hash.slice(1));
  var API = q.get("api"), TOKEN = q.get("t");
  var $ = function (id) { return document.getElementById(id); };
  var stage = $("stage"), stepsEl = $("steps"), status = $("status"), busyEl = $("busy");
  var nextBtn = $("next"), restartBtn = $("restart"), modeEl = $("mode");

  var S = null, lastJson = "", viewing = null, shownBeat = null, reviewer = q.get("name") || "", seen = {};
  if (q.get("video")) document.body.classList.add("video");     // recording a video: no presenter controls

  function poll() {
    fetch(API + "/demo/state?t=" + encodeURIComponent(TOKEN), { cache: "no-store" })
      .then(function (r) { if (!r.ok) throw new Error("HTTP " + r.status); return r.text(); })
      .then(function (txt) {
        status.textContent = "";
        if (txt !== lastJson) { lastJson = txt; S = JSON.parse(txt); draw(); }
      })
      .catch(function () {
        status.textContent = "Cannot reach the demo on this machine. Is python -m demo.present still running?";
      })
      .finally(function () { setTimeout(poll, S && S.busy ? 300 : 700); });
  }
  function act(action, extra) {
    var body = Object.assign({ action: action }, extra || {});
    viewing = null;
    return fetch(API + "/demo/action?t=" + encodeURIComponent(TOKEN), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body)
    }).then(function (r) { return r.json(); })
      .then(function (r) { if (!r.ok) status.textContent = r.message; })
      .catch(function () { status.textContent = "Could not reach the demo."; });
  }

  // ---------------------------------------------------------------- frame
  function draw() {
    var cur = BEATS[S.beat], view = viewing || cur;
    modeEl.textContent = "";
    add(modeEl, S.recorded_at ? chip("Recorded live run · " + new Date(S.recorded_at).toLocaleDateString("en-US",
        { month: "short", day: "numeric", year: "numeric" }) + (S.offline ? " (offline)" : ""), S.offline ? "warning" : "good")
      : S.offline ? chip("OFFLINE rehearsal", "warning") : chip("LIVE: real model calls", "good"));

    stepsEl.textContent = "";
    STEPS.forEach(function (label, i) {
      var b = BEATS[i + 1], idx = i + 1;
      var cls = idx < S.beat ? "done" : idx === S.beat ? "now" : "";
      if (view === b && view !== cur) cls += " viewing";
      add(stepsEl, h("li", { class: cls || null, "aria-current": idx === S.beat ? "step" : null, text: label,
        on: { click: function () { if (idx < S.beat) { viewing = b; draw(); } } } }));
    });

    var fresh = shownBeat !== view;
    shownBeat = view;
    stage.setAttribute("data-beat", view);
    if (fresh) stage.textContent = "";
    var out = h("div");
    if (S.error) add(out, h("div", { class: "banner", role: "alert" }, h("strong", { text: "Stopped: " }), S.error,
      " — press Restart to run it again."));
    (RENDER[view] || function () {})(out, S.beats[view] || {}, view === cur);
    if (!fresh) out.style.animation = "none";
    stage.textContent = "";
    add(stage, out);

    var busy = S.busy, waiting = S.waiting === "approval";
    busyEl.textContent = busy ? busy : waiting ? "Waiting for a person to approve the code." : "";
    busyEl.className = "busy" + (busy ? " on" : "");
    if (viewing && viewing !== cur) { nextBtn.textContent = "Back to the live step"; nextBtn.disabled = false; }
    else {
      nextBtn.textContent = busy ? "Working…" : NEXT[cur];
      nextBtn.disabled = !!(busy || waiting || S.error || cur === "summary");
    }
    restartBtn.disabled = !!busy;
  }

  // ---------------------------------------------------------------- pieces
  function pills(calls, canon) {
    if (!calls.length) return h("div", { class: "pills" }, h("span", { class: "none", text: "no tool calls" }));
    var same = canon && calls.length === canon.length && calls.every(function (c, i) { return c.tool === canon[i]; });
    var row = h("div", { class: "pills" });
    calls.forEach(function (c, i) {
      if (i) add(row, h("span", { class: "arr", "aria-hidden": "true", text: "→" }));
      add(row, h("span", { class: "pill" + (c.effect === "write" ? " write" : "") + (c.by === "code" ? " code" : "") +
        (same ? " match" : ""), title: c.effect + (c.by === "code" ? ", by the compiled code" : ", by the agent"), text: c.tool }));
    });
    return row;
  }
  function stats(t) {
    var el = h("div", { class: "stats" });
    add(el, h("b", { class: t.planner_calls === 0 ? "zero" : null, text: String(t.planner_calls) }), " agent (planner) calls");
    if (t.judge_calls) add(el, " · ", h("b", { text: String(t.judge_calls) }), " judge call");
    if (!S.offline) {
      add(el, " · ", h("b", { text: secs(t.ms) }));
      add(el, " · ", h("b", { text: count(t.tokens) }), " tokens");
      if (num(t.cost)) add(el, " · ", h("b", { text: usd(t.cost) }));
    }
    return el;
  }
  function ticket(t, beat, canon) {
    var key = beat + ":" + t.n, isNew = !seen[key];
    seen[key] = true;
    var who = t.mode === "cold" ? "the agent" : t.mode === "warm" ? "compiled code" : t.mode === "deopt" ? "handed back to the agent" : "shadow check";
    var oc = t.mode === "deopt" ? chip("guard tripped", "warning")
      : t.writes.indexOf("issue_refund") >= 0 ? chip("refunded", "good") : chip("escalated", "warning");
    var el = h("article", { class: "ticket " + t.mode },
      h("div", { class: "th" }, h("span", { text: "#" + t.n + " · " + who }), oc),
      h("q", { text: t.text }),
      pills(t.calls, canon), stats(t),
      t.shadow ? h("div", { class: "stats", text: "shadow verdict: " + t.shadow }) : null,
      h("div", { class: "reply", text: t.reply || "" }));
    if (!isNew) el.style.animation = "none";
    return el;
  }
  function tiles(list) {
    return h("div", { class: "vs" }, list.map(function (x) {
      return h("div", { class: "tile" }, h("div", { class: "tk", text: x[0] }),
        h("div", { class: "tv" }, h("span", { text: x[1] }), x[2] != null ? [h("small", { text: "→" }), h("span", { class: "after", text: x[2] })] : null),
        h("div", { class: "td", text: x[3] || "" }));
    }));
  }
  function coldRefunds() {
    return ((S.beats.cold || {}).tickets || []).filter(function (t) { return t.writes.indexOf("issue_refund") >= 0; });
  }
  function offlineNote() {
    return S.offline ? h("p", { class: "offline-note" }, "Offline rehearsal: a scripted stand-in plays the LLM, so " +
      "the steps are real but time, tokens and cost are not measured. Run without ", h("code", { text: "--offline" }),
      " for real numbers.") : null;
  }

  // ---------------------------------------------------------------- the beats
  var RENDER = {
    intro: function (out) {
      add(out, h("h1", { text: "A refund agent, before and after Varlin" }),
        h("p", { class: "big lead" }, "This support agent resolves refund tickets with an LLM. For every ticket it ",
          "reasons from scratch, ", h("b", { text: "even though it does the same five steps every time." })),
        h("p", { class: "lead", text: "Watch Varlin spot the repetition, write the Python, get a person's sign-off, " +
          "take over the routine tickets, and hand anything unusual straight back to the agent." }),
        offlineNote());
    },

    cold: function (out, b) {
      var ts = b.tickets || [], refunds = coldRefunds();
      add(out, h("h1", { text: "1. The agent at work" }),
        h("p", { class: "lead", text: "Seven tickets go through the existing LLM agent, unchanged. Varlin only " +
          "watches, recording every tool call it makes." }),
        h("div", { class: "tickets" }, ts.map(function (t) { return ticket(t, "cold"); })));
      if (refunds.length && !S.busy) add(out, h("p", { class: "note" }, "Each refund took ",
        h("strong", { text: one(avg(refunds, "planner_calls")) + " LLM calls" }),
        S.offline ? "" : " and " + secs(avg(refunds, "ms")), ". Look at the tool calls: the same five, every time."));
    },

    identify: function (out, b) {
      add(out, h("h1", { text: "2. Varlin finds the repeated sequence" }));
      if (!b.steps) return;
      var cold = (S.beats.cold || {}).tickets || [];
      add(out, h("p", { class: "big" }, h("b", { text: b.same + " of " + b.refunds }),
          " refund tickets made the same " + b.canonical.length + " calls, in the same order."),
        h("div", { class: "tickets" }, cold.map(function (t) {
          return h("div", { class: "ticket" }, h("div", { class: "th" }, h("span", { text: "#" + t.n }),
            t.writes.indexOf("issue_refund") >= 0 ? chip("same sequence", "good") : chip("escalated: kept as a counter-example", null)),
            pills(t.calls, b.canonical));
        })),
        h("h2", { style: "margin-top:32px", text: "The workflow, and where every value comes from" }),
        h("div", { class: "flow" }, b.steps.map(function (s, i) {
          return h("div", { class: "node " + s.effect, style: "animation-delay:" + (i * 90) + "ms" },
            h("div", { class: "nk", text: "step " + (i + 1) + " · " + (s.effect === "write" ? "changes something" : "reads") }),
            h("div", { class: "nt", text: s.tool }),
            h("ul", null, s.args.map(function (a) { return h("li", null, h("code", { text: a.name }), " ", a.from); })));
        })),
        h("p", { class: "note", text: "Nothing customer-specific is copied in: every value is read from the message " +
          "or from an earlier tool result, so the same steps work for the next customer." }));
      (b.notes || []).forEach(function (n) { add(out, h("p", { class: "note", text: n })); });
    },

    code: function (out, b) {
      add(out, h("h1", { text: "3. Generated Python" }));
      if (!b.code) return;
      var lines = b.code.replace(/\n+$/, "").split("\n"), depth = 0, kind = "";
      var pre = h("pre", { class: "code" + (lines.length > 24 ? " dense" : "") });
      lines.forEach(function (line, i) {
        if (depth <= 0) kind = /ctx\.guard\(/.test(line) ? "guard" : /ctx\.write\(/.test(line) ? "write" : /ctx\.judge\(/.test(line) ? "judge" : "";
        depth = (depth > 0 ? depth : 0) + (line.match(/[([{]/g) || []).length - (line.match(/[)\]}]/g) || []).length;
        add(pre, h("span", { class: kind || null, style: "animation-delay:" + (i * 25) + "ms" },
          h("i", { class: "ln", "aria-hidden": "true", text: String(i + 1) }), line));
      });
      var r = b.replays || {};
      add(out, h("p", { class: "lead", text: "Plain Python a person can read in a minute. It does the five steps itself, " +
          "but only after the guards agree. If any guard says no, the ticket goes back to the agent." }),
        h("div", { class: "code-wrap" },
          h("div", null, pre, h("div", { class: "legend-row" },
            h("span", { style: "--c:var(--warning)", text: "guard: must hold, or hand back" }),
            h("span", { style: "--c:var(--s-varlin)", text: "write: changes something" }),
            h("span", { style: "--c:var(--s-agent)", text: "judge: one small LLM check" }))),
          h("ul", { class: "checks" },
            h("li", { "data-tone": b.lint_ok ? "good" : "critical" }, h("strong", { text: b.lint_ok ? "Lint passed" : "Lint failed" }),
              h("span", { class: "muted", text: b.lint_ok ? "no imports, eval or file access: it can only reach the tools, through ctx" : (b.lint_errors || []).join("; ") })),
            h("li", { "data-tone": r.ok === r.total ? "good" : "critical" },
              h("strong", { text: "Replayed against " + plural(r.total, "past ticket") }),
              h("span", { class: "muted", text: r.writes_ok + "/" + r.writes + " refunds made exactly the same changes; " +
                r.deopt_ok + "/" + r.deopt + " escalations correctly handed back" +
                (r.deopt_reasons && r.deopt_reasons.length ? " (" + r.deopt_reasons.join("; ") + ")" : "") })),
            h("li", { "data-tone": "good" }, h("strong", { text: "Compiled once" }),
              h("span", { class: "muted", text: plural(b.compile_calls, "LLM call") +
                (S.offline ? "" : ", " + count(b.compile_tokens) + " tokens") + (num(b.compile_cost) ? ", " + usd(b.compile_cost) : "") +
                ": a one-time cost" })),
            h("li", null, h("strong", { text: plural((b.guards || []).length, "guard") }),
              h("span", { class: "muted", text: (b.guards || []).join(" · ") })))));
    },

    approve: function (out, b, live) {
      add(out, h("h1", { text: "4. Human approval" }));
      if (!b.sha256) return;
      if (b.decision == null && S.waiting === "approval") {
        var input = h("input", { type: "text", value: reviewer, placeholder: "Your name", "aria-label": "Reviewer name",
          on: { input: function (e) { reviewer = e.target.value; } } });
        add(out, h("div", { class: "approval" },
          h("p", { class: "big", style: "margin:0" }, "Nothing runs until a person approves ", h("b", { text: "this exact code." })),
          h("dl", null,
            h("dt", { text: "Code" }), h("dd", { class: "mono", text: "refund v" + b.version + " · sha256 " + b.sha256.slice(0, 16) + "…" }),
            h("dt", { text: "Can change" }), h("dd", null, b.write_tools.map(function (w) {
              return h("div", null, h("code", { text: w }), " ", (b.limits || {})[w] || ""); })),
            h("dt", { text: "Hands back when" }), h("dd", null, b.guards.map(function (g) { return h("div", { text: g }); }))),
          h("div", { class: "btn-row" }, input,
            h("button", { class: "btn good", type: "button", text: "Approve",
              on: { click: function () { act("approve", { reviewer: reviewer || "Presenter" }); } } }),
            h("button", { class: "btn", type: "button", text: "Reject",
              on: { click: function () { act("reject"); } } }))));
        return;
      }
      add(out, h("p", { class: "lead", text: b.decision === "rejected" ? "Rejected: the code is never used." :
          "Approved. It still has to earn its place: first it runs in shadow, where the agent serves every customer " +
          "and the code is only compared, then its judge is tested on known risky messages." }),
        h("ul", { class: "checks", style: "max-width:760px;margin-top:18px" }, (b.steps || []).map(function (s) {
          return h("li", { "data-tone": s.tone }, h("strong", { text: s.title }), h("span", { class: "muted", text: s.detail }));
        })));
    },

    warm: function (out, b) {
      var ts = b.tickets || [], refunds = coldRefunds();
      add(out, h("h1", { text: "5. Guarded execution" }),
        h("p", { class: "lead", text: "New tickets. The compiled code serves them: no agent reasoning, just one small " +
          "judge call to confirm it really is a plain refund request." }),
        h("div", { class: "tickets" }, ts.map(function (t) { return ticket(t, "warm"); })));
      if (ts.length && refunds.length) {
        var list = [["Agent (planner) calls per refund", one(avg(refunds, "planner_calls")), one(avg(ts, "planner_calls")), "before → with Varlin"]];
        if (!S.offline) {
          list.push(["Time per refund", secs(avg(refunds, "ms")), secs(avg(ts, "ms")), "before → with Varlin"]);
          list.push(["Tokens per refund", count(avg(refunds, "tokens")), count(avg(ts, "tokens")), "before → with Varlin"]);
        }
        add(out, tiles(list));
      }
    },

    fallback: function (out, b) {
      add(out, h("h1", { text: "6. Fallback: a ticket that isn't routine" }));
      var t = (b.tickets || [])[0];
      if (!t) return;
      var handed = t.calls.filter(function (c) { return c.by === "code"; }).map(function (c) { return c.tool; });
      add(out, h("div", { class: "quote-big", text: "“" + t.text + "”" }),
        h("div", { class: "trip" },
          handed.length
            ? h("div", { class: "node ok" }, h("div", { class: "nk", text: "1 · compiled code" }),
                h("div", { class: "nt", text: "Read the order" }), h("ul", null, h("li", { text: handed.join(", ") })))
            : h("div", { class: "node ok" }, h("div", { class: "nk", text: "1 · compiled code" }),
                h("div", { class: "nt", text: "Checked the message first" }),
                h("ul", null, h("li", { text: "before reading or changing anything" }))),
          h("div", { class: "node bad" }, h("div", { class: "nk", text: "2 · guard tripped" }),
            h("div", { class: "nt", text: t.deopt_reason || "—" })),
          h("div", { class: "node ok" }, h("div", { class: "nk", text: "3 · nothing changed" }),
            h("div", { class: "nt", text: t.writes.length ? "writes: " + t.writes.join(", ") : "No refund issued" }),
            h("ul", null, h("li", { text: "refund ledger " + b.ledger_before + " → " + (b.ledger_after != null ? b.ledger_after : "…") +
              (b.ledger_after === b.ledger_before ? " (unchanged)" : "") }),
              t.dropped_writes.length ? h("li", { text: "dropped before sending: " + t.dropped_writes.join(", ") }) : null)),
          h("div", { class: "node ok" }, h("div", { class: "nk", text: "4 · the agent took over" }),
            h("div", { class: "nt", text: handed.length ? "With the reads already done" : "And handled it as usual" }),
            h("ul", null, h("li", { text: t.reply })))),
        h("p", { class: "note", text: "The code never guesses. When a guard does not hold, it stops before changing " +
          "anything and the agent handles the ticket the way it always has." }));
    },

    summary: function (out, b) {
      if (b.rejected) {
        add(out, h("h1", { text: "Not approved" }), h("p", { class: "lead", text: "Nothing was compiled into production: " +
          "the agent keeps serving every ticket. Press Restart to run the demo again." }));
        return;
      }
      add(out, h("h1", { text: "Results" }));
      if (!b.cold) return;
      var c = b.cold, w = b.warm, list = [
        ["Agent (planner) calls per refund", one(c.planner_calls), one(w.planner_calls), "before → with Varlin"],
        ["LLM calls per refund, all kinds", one(c.llm_calls), one(w.llm_calls), "the one left is the small judge check"]];
      if (!S.offline) {
        list.push(["Time per refund", secs(c.ms), secs(w.ms), num(c.ms) && num(w.ms) && w.ms ? (c.ms / w.ms).toFixed(1) + "× faster" : ""]);
        list.push(["Tokens per refund", count(c.tokens), count(w.tokens), num(c.tokens) && num(w.tokens) && w.tokens ? Math.round(c.tokens / w.tokens) + "× fewer" : ""]);
        if (num(c.cost) && num(w.cost)) list.push(["Model cost per refund", usd(c.cost), usd(w.cost),
          w.cost ? "about " + Number((c.cost / w.cost).toPrecision(2)).toLocaleString("en-US") + "× cheaper" : ""]);
      }
      list.push(["Unusual tickets handed back", String(b.handed_back), null, "to the agent, before any change was made"]);
      add(out, tiles(list), offlineNote(),
        h("p", { class: "note", style: "margin-top:22px" }, "In production these numbers stream into the Varlin dashboard: ",
          h("code", { text: "python -m varlin dashboard" }), "."));
    }
  };

  // ---------------------------------------------------------------- controls
  nextBtn.addEventListener("click", function () {
    if (viewing && viewing !== BEATS[S.beat]) { viewing = null; shownBeat = null; draw(); return; }
    act("next");
  });
  restartBtn.addEventListener("click", function () {
    if (S && S.beat > 0 && !confirm("Start the demo over?")) return;
    seen = {}; act("restart");
  });
  document.addEventListener("keydown", function (e) {
    var tag = document.activeElement ? document.activeElement.tagName : "";
    if (tag === "INPUT" || tag === "TEXTAREA" || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === " " && tag === "BUTTON") return;              // the focused button handles its own space
    if ((e.key === "ArrowRight" || e.key === " ") && !nextBtn.disabled) { e.preventDefault(); nextBtn.click(); }
    else if (e.key === "r" || e.key === "R") restartBtn.click();
  });

  if (!API || !TOKEN) {
    stage.textContent = "";
    add(stage, h("section", { class: "drop" }, h("h2", { text: "Start the demo" }),
      h("ol", null, h("li", null, "In the varlin repo: ", h("code", { text: "python -m demo.present" }),
        " (add ", h("code", { text: "--offline" }), " to rehearse without an API key)."),
        h("li", { text: "It opens this page with the link to your machine." }))));
    nextBtn.disabled = restartBtn.disabled = true;
    return;
  }
  poll();
})();
