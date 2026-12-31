/* Top bar: open header at the top of the page, boxed and pinned once you scroll; mobile menu.
   Also runs the docs sidebar's section tracker and the blog category filter when the page has them.
   No inline scripts, so it works under the dashboard's Content-Security-Policy (script-src 'self'). */
(function () {
  "use strict";
  var wrap = document.querySelector(".nav-wrap");
  if (wrap) {
    var links = document.getElementById("bar-links");
    var toggle = wrap.querySelector(".bar-toggle");
    var ticking = false;

    function setOpen(open) {
      if (!toggle || !links) return;
      toggle.setAttribute("aria-expanded", open ? "true" : "false");
      toggle.setAttribute("aria-label", open ? "Close menu" : "Open menu");
      links.classList.toggle("is-open", open);
    }
    function isOpen() { return toggle && toggle.getAttribute("aria-expanded") === "true"; }

    // Two thresholds, so the bar can't flip back and forth around a single point.
    function onScroll() {
      var y = window.scrollY;
      if (y > 24) wrap.classList.add("is-scrolled");
      else if (y < 4) wrap.classList.remove("is-scrolled");
      ticking = false;
    }
    window.addEventListener("scroll", function () {
      if (!ticking) { ticking = true; window.requestAnimationFrame(onScroll); }
    }, { passive: true });
    onScroll();

    if (toggle && links) {
      toggle.addEventListener("click", function () { setOpen(!isOpen()); });
      links.addEventListener("click", function (e) { if (e.target.closest("a")) setOpen(false); });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape" && isOpen()) { setOpen(false); toggle.focus(); }
      });
      document.addEventListener("click", function (e) { if (isOpen() && !wrap.contains(e.target)) setOpen(false); });
      window.matchMedia("(min-width: 641px)").addEventListener("change", function (m) { if (m.matches) setOpen(false); });
    }
  }

  // Docs sidebar: a white bar slides to the section you're reading.
  var side = document.querySelector(".docs-side");
  if (side) {
    var here = location.pathname.replace(/index\.html$/, "");
    var items = [];                      // { link, target } for this page's links, in page order
    side.querySelectorAll("a").forEach(function (a) {
      var url = new URL(a.getAttribute("href"), location.href);
      if (url.pathname.replace(/index\.html$/, "") !== here) return;
      var id = url.hash.slice(1);
      a.removeAttribute("aria-current");
      items.push({ link: a, target: id ? document.getElementById(id) : null });
    });
    if (items.length) {
      var list = items[0].link.closest("ul");
      var ind = document.createElement("span");
      ind.className = "ind";
      ind.setAttribute("aria-hidden", "true");
      list.appendChild(ind);
      side.classList.add("has-ind");
      var current = null, spyTick = false;

      var setCurrent = function (item) {
        if (item === current) return;
        if (current) current.link.removeAttribute("aria-current");
        current = item;
        item.link.setAttribute("aria-current", "location");
        var li = item.link.parentNode;
        ind.style.height = li.offsetHeight + "px";
        ind.style.transform = "translateY(" + li.offsetTop + "px)";
      };
      var spy = function () {
        spyTick = false;
        var line = 140, pick = items[0];   // the last heading that has scrolled past this line
        items.forEach(function (it) {
          if (it.target && it.target.getBoundingClientRect().top <= line) pick = it;
        });
        // At the very bottom, the last section may never reach the line: select it anyway.
        if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
          for (var i = items.length - 1; i >= 0; i--) {
            if (items[i].target) { if (items[i].target.getBoundingClientRect().top < window.innerHeight) pick = items[i]; break; }
          }
        }
        setCurrent(pick);
      };
      window.addEventListener("scroll", function () {
        if (!spyTick) { spyTick = true; window.requestAnimationFrame(spy); }
      }, { passive: true });
      window.addEventListener("resize", function () { var c = current; current = null; if (c) setCurrent(c); });
      spy();
    }
  }

  // Blog index: filter cards by category.
  var chips = document.querySelector(".filters");
  if (chips) {
    var cards = document.querySelectorAll(".post-card");
    var empty = document.querySelector(".posts-empty");
    // Hide filters for categories that have no posts yet.
    chips.querySelectorAll("button").forEach(function (b) {
      var c = b.getAttribute("data-cat");
      if (c !== "all" && !document.querySelector('.post-card[data-cat="' + c + '"]')) b.hidden = true;
    });
    chips.addEventListener("click", function (e) {
      var btn = e.target.closest("button");
      if (!btn) return;
      var cat = btn.getAttribute("data-cat");
      chips.querySelectorAll("button").forEach(function (b) { b.setAttribute("aria-pressed", b === btn ? "true" : "false"); });
      var shown = 0;
      cards.forEach(function (c) {
        var match = cat === "all" || c.getAttribute("data-cat") === cat;
        c.hidden = !match;
        if (match) shown++;
      });
      if (empty) empty.hidden = shown > 0;
    });
  }
})();
