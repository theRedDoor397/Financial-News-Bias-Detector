/* addin/scripts/content.js — 站点路由与 popup 桥
   按 hostname 路由解析器（财联社专用 / 通用三级降级），调用 analyzer 后
   经 window.__FIN_SENT_ANALYZE__ 暴露结果（保留 v0.1 桥名以兼容 popup）。 */
(function () {
  "use strict";
  if (window.__FIN_SENT_ANALYZE__) return; // 已注入（静态注入后又被动态注入时防重复）

  var ANALYZER = window.__FIN_ANALYZER__;
  var PARSER_CLS = window.__FIN_PARSER_CLS__;
  var PARSER_GENERIC = window.__FIN_PARSER_GENERIC__;
  if (!ANALYZER) return; // 数据/引擎未加载

  function analyzeCurrentPage() {
    try {
      var host = location.hostname;
      var article;
      if (/cls\.cn$/i.test(host) && PARSER_CLS) {
        article = PARSER_CLS.parse();
      } else if (PARSER_GENERIC) {
        article = PARSER_GENERIC.parse();
      } else {
        return { error: "解析器不可用" };
      }
      if (!article || article.error) return article || { error: "解析失败" };
      if (!article.text) return { error: "未能提取到正文内容" };
      return ANALYZER.analyze(article);
    } catch (e) {
      return { error: String((e && e.message) || e) };
    }
  }

  window.__FIN_SENT_ANALYZE__ = analyzeCurrentPage;
})();
