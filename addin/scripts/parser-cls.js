/* addin/scripts/parser-cls.js — 财联社（cls.cn/detail/*）专用解析器
   迁移 v0.1 content.js 的启发式选择器：标题/媒体/作者/时间/正文；
   公司识别与受访人物识别改为复用 text-parser（公司库优先）。 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.__FIN_PARSER_CLS__ = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  function textOrNull(el) {
    return el ? (el.textContent || "").trim() : null;
  }

  function parse() {
    /* 标题：财联社详情页标题选择器 */
    var title = textOrNull(document.querySelector(".detail-title-content")) ||
                textOrNull(document.querySelector("h1, .title, .article-title"));

    /* 媒体：优先页面来源标记，默认财联社 */
    var media = "财联社";
    var metaSource = document.querySelector('[class*="source"], .article-source');
    if (metaSource) {
      var txt = metaSource.textContent || "";
      var m = txt.match(/来源[:：]\s*([^\s|]+)/);
      if (m && m[1]) media = m[1].trim();
    }

    /* 作者/时间：财联社详情页 .f-l 容器（含“记者/编辑”与日期行） */
    var author = null, publishTime = null;
    Array.prototype.slice.call(document.querySelectorAll(".f-l")).forEach(function (div) {
      var text = (div.textContent || "").trim();
      if (!author && /(记者|编辑|研究员)/.test(text) && text.length < 30) {
        author = text.replace(/(?:见习|实习|特约|财经)?记者[：:]*/g, "").replace(/(?:责任编辑|编辑)[：:]*/g, "").trim() || text.trim();
      }
      if (!publishTime && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}/.test(text)) publishTime = text;
    });
    if (!author) {
      var metaAuthor = document.querySelector('[class*="author"], .article-author');
      if (metaAuthor) {
        var m2 = (metaAuthor.textContent || "").match(/作者[:：]\s*([^\s|]+)/);
        if (m2 && m2[1]) author = m2[1].trim();
      }
    }
    if (!publishTime) publishTime = textOrNull(document.querySelector("time, [class*='time'], .article-time"));

    /* 正文：财联社详情页 content 选择器 */
    var bodyEl = document.querySelector(".detail-content") ||
                 document.querySelector(".article-content, article, .content");
    var bodyText = bodyEl ? bodyEl.innerText : document.body.innerText;

    var TP = window.__FIN_TEXT_PARSER__;
    return {
      title: title,
      media: media,
      author: author,
      publishTime: publishTime,
      url: location.href,
      text: bodyText,
      companies: TP ? TP.companiesFromText(bodyText) : [],
      interviewees: TP ? TP.intervieweesFromText(bodyText) : [],
      numbers: TP ? TP.numbersFromText(bodyText) : []
    };
  }

  return { parse: parse };
});
