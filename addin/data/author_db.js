/* addin/data/author_db.js — 作者数据库（手写种子，当前为空）
   schema: { name, media: 常驻媒体, province, city, seniorityYears: 资历（年）,
             biasCoef: 历史文风偏差系数（[-1,1]，正=偏乐观，负=偏悲观；无历史统计时为 null）,
             sampleCount: 历史发稿样本数, source: "manual"|"sync" }
   研究结论：作者资历越深，报道越倾向正面 —— 引擎对“无 biasCoef 但资历≥10 年”的作者默认按 +0.2 处理。
   主体数据由 tools/sync_mysql.mjs 从 MySQL 统计生成，写入 data/author_db.synced.js（按 name 优先于本文件）。
   三环境复用：content script / popup / Node */
(function (root, factory) {
  var data = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = data; }
  root.__FIN_DATA__ = root.__FIN_DATA__ || {};
  root.__FIN_DATA__.authorDb = data;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return {
    records: [
      /* 示例（可取消注释手工添加）：
      { name: "张三", media: "财联社", province: "上海", city: "上海", seniorityYears: 8,
        biasCoef: 0.21, sampleCount: 120, source: "manual" }
      */
    ]
  };
});
