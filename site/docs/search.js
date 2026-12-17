// Help center search. Loads /docs/search-index.json (written by
// scripts/docs-index.py) and searches it in the browser: no server, no
// dependencies. On the help center's home page results show as you type;
// elsewhere the search box sends you there with ?q=.
(function () {
  "use strict";

  var results = document.getElementById("docs-results");
  var input = document.getElementById("docs-q");
  if (!results || !input) return; // only the home page searches in place

  var STOP = ("a an and are as at be by can do does for from how i if in is it " +
    "me my of on or so that the this to what when where which who why will with you your").split(" ");
  var SYN = {
    list: ["contact"], audience: ["contact"], subscriber: ["contact", "signup"],
    newsletter: ["campaign"], blast: ["campaign"], template: ["email", "design"],
    price: ["plan", "credit"], cost: ["plan", "credit"], pay: ["plan", "billing", "credit"],
    invoice: ["billing"], cancel: ["plan", "unsubscribe"], optin: ["confirm"],
    journey: ["automation"], workflow: ["automation"], drip: ["automation"],
    pricing: ["plan", "credit"], free: ["plan"], paid: ["plan"],
    password: ["sign"], login: ["sign"], logon: ["sign"], token: ["key"],
    spam: ["complaint", "inbox"], dns: ["domain"], dkim: ["domain"], spf: ["domain"],
    unsubscribe: ["unsubscribed"], personalize: ["merge"], segment: ["segment"]
  };
  var W = { title: 10, headings: 5, summary: 4, body: 1 };
  var docs = null, loading = null;

  function stem(w) {
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + "y";
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  function words(s) {
    return (s.toLowerCase().replace(/[’']/g, "").match(/[a-z0-9]+/g) || []).map(stem);
  }
  function terms(q) {
    var seen = {}, out = [];
    words(q).forEach(function (w) {
      if (STOP.indexOf(w) < 0 && !seen[w]) { seen[w] = 1; out.push(w); }
    });
    return out;
  }

  function prepare(data) {
    return data.articles.map(function (a) {
      return {
        a: a,
        f: {
          title: words(a.title),
          headings: words(a.headings.join(" ")),
          summary: words(a.summary),
          body: words(a.body)
        }
      };
    });
  }

  function fieldScore(list, t, last) {
    var exact = 0, prefix = 0;
    for (var i = 0; i < list.length; i++) {
      if (list[i] === t) exact++;
      else if ((last || t.length >= 4) && list[i].lastIndexOf(t, 0) === 0) prefix++;
    }
    return Math.min(exact, 5) + Math.min(prefix, 5) * 0.5;
  }
  function termScore(d, t, last) {
    var s = 0;
    for (var k in W) s += W[k] * fieldScore(d.f[k], t, last);
    return s;
  }

  function search(q) {
    var ts = terms(q);
    if (!ts.length) return { ts: ts, hits: [], loose: false };
    // A word's other names only count when no guide uses the word itself.
    var useSyn = ts.map(function (t, i) {
      var last = i === ts.length - 1;
      return !!SYN[t] && !docs.some(function (d) { return termScore(d, t, last) > 0; });
    });
    function run(all) {
      var hits = [];
      docs.forEach(function (d) {
        var total = 0, matched = 0;
        ts.forEach(function (t, i) {
          var last = i === ts.length - 1;
          var s = termScore(d, t, last);
          if (!s && useSyn[i]) SYN[t].forEach(function (u) { s = Math.max(s, termScore(d, u, false) * 0.5); });
          if (s) { matched++; total += s; }
        });
        if (all ? matched === ts.length : matched > 0) hits.push({ d: d, s: total * matched });
      });
      return hits.sort(function (x, y) { return y.s - x.s; }).slice(0, 12);
    }
    var hits = run(true);
    if (hits.length) return { ts: ts, hits: hits, loose: false };
    return { ts: ts, hits: run(false), loose: true };
  }

  // A short piece of the article around the first word that matched, with
  // the matches marked. Built with DOM nodes, never innerHTML.
  function snippet(a, ts) {
    var text = a.body, low = text.toLowerCase(), at = -1;
    ts.forEach(function (t) {
      var re = new RegExp("\\b" + t.replace(/[^a-z0-9]/g, ""), "i");
      var m = re.exec(low);
      if (m && (at < 0 || m.index < at)) at = m.index;
    });
    if (at < 0) return document.createTextNode(a.summary);
    var start = Math.max(0, text.lastIndexOf(" ", Math.max(0, at - 70)) + 1);
    var end = text.indexOf(" ", Math.min(text.length, at + 110));
    if (end < 0) end = text.length;
    var piece = (start > 0 ? "… " : "") + text.slice(start, end) + (end < text.length ? " …" : "");
    var frag = document.createDocumentFragment();
    var re = new RegExp("\\b(" + ts.map(function (t) { return t.replace(/[^a-z0-9]/g, ""); }).join("|") + ")[a-z0-9]*", "gi");
    var last = 0, m;
    while ((m = re.exec(piece))) {
      frag.appendChild(document.createTextNode(piece.slice(last, m.index)));
      var mark = document.createElement("mark");
      mark.textContent = m[0];
      frag.appendChild(mark);
      last = m.index + m[0].length;
    }
    frag.appendChild(document.createTextNode(piece.slice(last)));
    return frag;
  }

  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function render(q) {
    results.textContent = "";
    if (!q.trim()) { results.hidden = true; return; }
    results.hidden = false;
    if (!docs) { results.appendChild(el("p", "docs-results-count", "Searching…")); return; }
    var r = search(q);
    var count = el("p", "docs-results-count");
    if (!r.hits.length) {
      count.textContent = "Nothing matched “" + q.trim() + "”. Try other words, or browse the topics below.";
      results.appendChild(count);
      return;
    }
    var n = r.hits.length;
    count.textContent = (r.loose ? "No guide matched every word. Closest matches for “" : (n === 1 ? "1 guide for “" : n + " guides for “")) + q.trim() + "”";
    results.appendChild(count);
    var ol = el("ol");
    r.hits.forEach(function (h) {
      var a = h.d.a, li = el("li"), link = el("a");
      link.href = a.url;
      link.appendChild(el("span", "r-title", a.title));
      link.appendChild(el("span", "r-section", a.section));
      var sn = el("span", "r-snippet");
      sn.appendChild(snippet(a, r.ts));
      link.appendChild(sn);
      li.appendChild(link);
      ol.appendChild(li);
    });
    results.appendChild(ol);
  }

  function load() {
    if (!loading) {
      loading = fetch("/docs/search-index.json")
        .then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); })
        .then(function (data) { docs = prepare(data); render(input.value); })
        .catch(function () {
          results.hidden = false;
          results.textContent = "";
          results.appendChild(el("p", "docs-results-count", "Search couldn't load just now. Every guide is listed below."));
        });
    }
    return loading;
  }

  function setUrl(q) {
    var url = q.trim() ? "/docs/?q=" + encodeURIComponent(q.trim()) : "/docs/";
    try { history.replaceState(null, "", url); } catch (e) { /* file:// previews */ }
  }

  var timer;
  input.addEventListener("input", function () {
    load();
    clearTimeout(timer);
    timer = setTimeout(function () { render(input.value); setUrl(input.value); }, 80);
  });
  input.addEventListener("focus", load);
  input.form.addEventListener("submit", function (e) {
    e.preventDefault();
    load();
    render(input.value);
    setUrl(input.value);
    var first = results.querySelector("li a");
    if (first) first.focus();
  });

  // Arrow keys move between the box and the results; Escape clears.
  input.addEventListener("keydown", function (e) {
    if (e.key === "ArrowDown") {
      var first = results.querySelector("li a");
      if (first) { e.preventDefault(); first.focus(); }
    } else if (e.key === "Escape" && input.value) {
      input.value = "";
      render("");
      setUrl("");
    }
  });
  results.addEventListener("keydown", function (e) {
    var links = Array.prototype.slice.call(results.querySelectorAll("li a"));
    var i = links.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === "ArrowDown" && i < links.length - 1) { e.preventDefault(); links[i + 1].focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); (i ? links[i - 1] : input).focus(); }
    else if (e.key === "Escape") { e.preventDefault(); input.focus(); }
  });

  var start = new URLSearchParams(location.search).get("q");
  if (start) {
    input.value = start;
    load();
    render(start);
  }
})();
