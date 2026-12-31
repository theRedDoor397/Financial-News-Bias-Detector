/* addin/scripts/parser-generic.js — 通用财经新闻页解析（白名单站点的三级降级）
   1) JSON-LD（NewsArticle/Article/ReportageNewsArticle）
   2) meta 标签（og:title / og:site_name / article:author / article:published_time）
   3) 正文密度启发式：p 标签按“文本长度+标点密度”计分、惩罚导航/广告/侧栏/评论等容器类名，
      逐级向上累加到祖先节点，取“得分最高且层级最深”的容器为正文。
   媒体名按 hostname 反查 media_db.domains。仅在浏览器 content script 环境使用。 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.__FIN_PARSER_GENERIC__ = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function textOrNull(el) {
    try { return el ? (el.textContent || "").trim() : null; } catch (e) { return null; }
  }

  function metaContent(selectors) {
    for (var i = 0; i < selectors.length; i++) {
      var el = document.querySelector(selectors[i]);
      if (el && el.content && el.content.trim()) return el.content.trim();
    }
    return null;
  }

  function mediaByHost() {
    try {
      var host = location.hostname.replace(/^www\./, "");
      var records = ((window.__FIN_DATA__ || {}).mediaDb || {}).records || [];
      for (var i = 0; i < records.length; i++) {
        var domains = records[i].domains || [];
        for (var j = 0; j < domains.length; j++) {
          if (host === domains[j] || host === domains[j].replace(/^www\./, "")) return records[i].name;
        }
      }
    } catch (e) { /* ignore */ }
    return null;
  }

  function fromJsonLd() {
    var scripts = document.querySelectorAll('script[type="application/ld+json"]');
    for (var s = 0; s < scripts.length; s++) {
      var data;
      try { data = JSON.parse(scripts[s].textContent); } catch (e) { continue; }
      var arr = Array.isArray(data) ? data
        : (data["@graph"] && Array.isArray(data["@graph"]) ? data["@graph"] : [data]);
      for (var i = 0; i < arr.length; i++) {
        var item = arr[i];
        if (!item) continue;
        var type = item["@type"];
        if (!/NewsArticle|Article|ReportageNewsArticle|BlogPosting/i.test(type || "")) continue;
        var author = item.author;
        if (Array.isArray(author)) {
          author = author.map(function (x) { return (x && x.name) || x; }).filter(Boolean).join("、");
        } else if (author && typeof author === "object") {
          author = author.name;
        }
        return {
          title: item.headline || null,
          text: item.articleBody || null,
          author: author || null,
          publishTime: item.datePublished || null,
          media: item.publisher && item.publisher.name ? item.publisher.name : null,
          url: item.url || null
        };
      }
    }
    return null;
  }

  function fromMeta() {
    return {
      title: metaContent(['meta[property="og:title"]', 'meta[name="title"]']),
      media: metaContent(['meta[property="og:site_name"]', 'meta[name="source"]', 'meta[name="mediaid"]']),
      author: metaContent(['meta[property="article:author"]', 'meta[name="author"]']),
      publishTime: metaContent([
        'meta[property="article:published_time"]',
        'meta[name="publishdate"]', 'meta[name="pubdate"]', 'meta[name="date"]'
      ])
    };
  }

  var BAD_CLASS = /nav|menu|ad|side|footer|header|share|comment|login|toolbar|crumb|推荐|相关|热门|排行|版权|免责|声明|app|download|erweima|banner|popup|float/i;

  function visible(el) {
    try {
      var r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    } catch (e) { return false; }
  }

  function bodyTextDensity() {
    var ps = Array.prototype.slice.call(document.querySelectorAll("p")).filter(function (p) {
      if (!visible(p)) return false;
      var t = (p.textContent || "").trim();
      return t.length >= 10;
    });

    if (!ps.length) {
      var best = null, bestLen = 0;
      Array.prototype.slice.call(document.querySelectorAll("div, article")).forEach(function (d) {
        var t = (d.textContent || "").trim();
        if (t.length > bestLen && t.length < 200000 && visible(d)) { best = d; bestLen = t.length; }
      });
      return best ? best.textContent.trim() : (document.body ? document.body.innerText : "");
    }

    /* 先过滤掉祖先链命中导航/广告/侧栏/推荐等容器的段落（边栏内容直接排除，不只是降权） */
    var cleanPs = ps.filter(function (p) {
      var el = p, depth = 0;
      while (el && el !== document.body && depth < 8) {
        var cls = (typeof el.className === "string" ? el.className : (el.getAttribute && el.getAttribute("class"))) || "";
        var id = el.id || "";
        if (BAD_CLASS.test(cls) || BAD_CLASS.test(id)) return false;
        el = el.parentElement; depth++;
      }
      return true;
    });
    if (!cleanPs.length) cleanPs = ps; // 全被判脏时回退，避免误杀导致空正文

    var scoreMap = new Map(), depthMap = new Map(), pSet = new Map();
    cleanPs.forEach(function (p) {
      var t = p.textContent.trim();
      var s = t.length + ((t.match(/[，。！？；：、]/g) || []).length) * 20;

      /* 逐级向上累加得分（父节点得分 = 子段落之和），并记录层级用于“深者优先” */
      var n = p, depth = 0;
      while (n && n !== document.body && depth < 8) {
        scoreMap.set(n, (scoreMap.get(n) || 0) + s);
        depthMap.set(n, Math.max(depthMap.get(n) || 0, depth));
        var set = pSet.get(n); if (!set) { set = []; pSet.set(n, set); }
        set.push(p);
        n = n.parentElement; depth++;
      }
    });

    var bestEl = null, bestScore = 0, bestDepth = 0;
    scoreMap.forEach(function (v, el) {
      var d = depthMap.get(el) || 0;
      if (v > bestScore || (v === bestScore && d > bestDepth)) { bestScore = v; bestEl = el; bestDepth = d; }
    });
    if (!bestEl) return document.body ? document.body.innerText : "";

    /* 按最高分容器下的“干净段落”重组正文，而非取 bestEl.innerText——
       后者会把容器内夹带的推荐/相关阅读/广告等子节点一并带入。保持文档顺序、去重。 */
    var kept = pSet.get(bestEl) || [];
    var seenP = [], lines = [];
    kept.forEach(function (p) {
      if (seenP.indexOf(p) >= 0) return;
      seenP.push(p);
      var t = (p.textContent || "").trim();
      if (t) lines.push(t);
    });
    var joined = lines.join("\n").trim();
    return joined || bestEl.innerText.trim();
  }

  function parse() {
    var a = fromJsonLd();
    var meta = fromMeta();
    if (!a) a = { title: null, text: null, author: null, publishTime: null, media: null, url: null };
    /* meta 作为 JSON-LD 缺失字段的补充 */
    a.title = a.title || meta.title;
    a.media = a.media || meta.media;
    a.author = a.author || meta.author;
    a.publishTime = a.publishTime || meta.publishTime;

    var body = bodyTextDensity();
    a.text = (a.text && a.text.length >= body.length) ? a.text : body;
    if (!a.text) a.text = document.body ? document.body.innerText : "";

    if (!a.title) a.title = textOrNull(document.querySelector("h1")) || document.title || null;
    if (!a.media) a.media = mediaByHost() || null;
    a.url = a.url || location.href;

    var TP = window.__FIN_TEXT_PARSER__;
    a.companies = TP ? TP.companiesFromText(a.text) : [];
    a.interviewees = TP ? TP.intervieweesFromText(a.text) : [];
    a.numbers = TP ? TP.numbersFromText(a.text) : [];
    return a;
  }

  return { parse: parse, fromJsonLd: fromJsonLd, fromMeta: fromMeta, bodyTextDensity: bodyTextDensity, mediaByHost: mediaByHost };
});
