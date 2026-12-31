/* addin/data/industry.js — 证监会一级行业分类（19 门类，字母编码）+ 产业链邻接矩阵
   supplyChain: [上游, 下游] 定向边表，任一方向命中均视为产业链关系（媒体侧或公司侧谁在上游均可）
   cooperation: 非上下游的合作关系，'*' 为全行业通配（如金融业对任何行业提供投融资服务）
   三环境复用：content script / popup / Node */
(function (root, factory) {
  var data = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = data; }
  root.__FIN_DATA__ = root.__FIN_DATA__ || {};
  root.__FIN_DATA__.industry = data;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return {
    /* 证监会《上市公司行业分类指引》一级门类（字母编码） */
    codes: {
      "A": "农、林、牧、渔业",
      "B": "采矿业",
      "C": "制造业",
      "D": "电力、热力、燃气及水生产和供应业",
      "E": "建筑业",
      "F": "批发和零售业",
      "G": "交通运输、仓储和邮政业",
      "H": "住宿和餐饮业",
      "I": "信息传输、软件和信息技术服务业",
      "J": "金融业",
      "K": "房地产业",
      "L": "租赁和商务服务业",
      "M": "科学研究和技术服务业",
      "N": "水利、环境和公共设施管理业",
      "O": "居民服务、修理和其他服务业",
      "P": "教育",
      "Q": "卫生和社会工作",
      "R": "文化、体育和娱乐业",
      "S": "综合"
    },
    /* 产业链上下游边表：B采矿→C制造、C制造→F批发/K地产/Q医疗、A农业→C制造/H餐饮/F批发、
       D电力→C制造、I信息技术→J金融/F批发/Q医疗、E建筑→K地产、M科研→C制造/B采矿… */
    supplyChain: [
      ["B", "C"], ["B", "D"], ["C", "F"], ["C", "G"], ["C", "H"], ["C", "K"], ["C", "Q"],
      ["D", "C"], ["D", "K"], ["D", "I"], ["A", "C"], ["A", "H"], ["A", "F"],
      ["G", "F"], ["G", "H"], ["G", "B"], ["I", "F"], ["I", "J"], ["I", "G"], ["I", "Q"],
      ["M", "C"], ["M", "K"], ["M", "B"], ["L", "J"], ["L", "K"], ["L", "F"],
      ["E", "K"], ["E", "G"], ["E", "D"], ["N", "D"], ["N", "K"], ["N", "C"]
    ],
    /* 合作关系（'*' 全行业通配） */
    cooperation: [
      ["J", "*"], ["L", "*"], ["M", "*"],
      ["I", "C"], ["I", "A"], ["I", "E"], ["I", "P"], ["I", "Q"]
    ]
  };
});
