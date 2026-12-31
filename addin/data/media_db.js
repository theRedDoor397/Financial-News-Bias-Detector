/* addin/data/media_db.js — 网络媒体属性库（手写种子，~37 家）
   schema: { name, categories: [nationwide|financial|large|southern|local 可多值],
             domains: [域名反查（通用解析器按 hostname 归因媒体）], province, city,
             industry: 网站主办方所属证监会一级门类, biasCoef: 固有情感倾向系数,
             biasSource: "manual", sampleCount: null }
   固有情感倾向系数依据《研究结论.md》合成：
     全国性网站 +0.10；金融机构下属网站 -0.10；大型网站 -0.10；南方系 +0.10（叠加后 clamp ±0.4）
   注意：本文件为手写种子，data/media_db.synced.js（同步脚本生成）按 name 优先覆盖 biasCoef/sampleCount。
   三环境复用：content script / popup / Node */
(function (root, factory) {
  var data = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = data; }
  root.__FIN_DATA__ = root.__FIN_DATA__ || {};
  root.__FIN_DATA__.mediaDb = data;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return {
    records: [
      { name: "财联社", categories: ["nationwide"], domains: ["www.cls.cn", "cls.cn", "m.cls.cn"],
        province: "上海", city: "上海", industry: "I", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "界面新闻", categories: ["nationwide"], domains: ["www.jiemian.com", "jiemian.com"],
        province: "上海", city: "上海", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "澎湃新闻", categories: ["nationwide"], domains: ["www.thepaper.cn", "thepaper.cn", "m.thepaper.cn"],
        province: "上海", city: "上海", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "证券时报", categories: ["nationwide", "financial"], domains: ["www.stcn.com", "stcn.com", "epaper.stcn.com"],
        province: "广东", city: "深圳", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "中国证券报", categories: ["nationwide", "financial"], domains: ["www.cs.com.cn", "cs.com.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "上海证券报", categories: ["nationwide", "financial"], domains: ["www.cnstock.com", "cnstock.com"],
        province: "上海", city: "上海", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "证券日报", categories: ["nationwide", "financial"], domains: ["www.zqrb.cn", "zqrb.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "每日经济新闻", categories: ["nationwide", "large"], domains: ["www.nbd.com.cn", "nbd.com.cn"],
        province: "四川", city: "成都", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "第一财经", categories: ["nationwide"], domains: ["www.yicai.com", "yicai.com"],
        province: "上海", city: "上海", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "21经济网", categories: ["nationwide", "southern"], domains: ["www.21jingji.com", "21jingji.com", "m.21jingji.com"],
        province: "广东", city: "广州", industry: "R", biasCoef: 0.20, biasSource: "manual", sampleCount: null },
      { name: "经济观察报", categories: ["nationwide"], domains: ["www.eeo.com.cn", "eeo.com.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "新浪财经", categories: ["nationwide"], domains: ["finance.sina.com.cn"],
        province: "北京", city: "北京", industry: "I", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "东方财富", categories: ["nationwide", "financial"], domains: ["www.eastmoney.com", "eastmoney.com", "finance.eastmoney.com"],
        province: "上海", city: "上海", industry: "J", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "金融界", categories: ["nationwide", "financial"], domains: ["www.jrj.com.cn", "jrj.com.cn", "finance.jrj.com.cn"],
        province: "北京", city: "北京", industry: "J", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "华尔街见闻", categories: ["nationwide"], domains: ["wallstreetcn.com", "www.wallstreetcn.com"],
        province: "上海", city: "上海", industry: "I", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "36氪", categories: ["nationwide"], domains: ["36kr.com", "www.36kr.com", "m.36kr.com"],
        province: "北京", city: "北京", industry: "I", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "人民网", categories: ["nationwide", "large"], domains: ["www.people.com.cn", "finance.people.com.cn", "people.com.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "中国经济网", categories: ["nationwide", "large"], domains: ["www.ce.cn", "ce.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "中国新闻网", categories: ["nationwide", "large"], domains: ["www.chinanews.com.cn", "chinanews.com.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "中国新闻周刊", categories: ["nationwide", "large"], domains: ["www.inewsweek.cn", "inewsweek.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "中国基金报", categories: ["nationwide", "large", "financial"], domains: ["www.chnfund.com", "chnfund.com"],
        province: "广东", city: "深圳", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "中新经纬", categories: ["nationwide", "large"], domains: ["www.jwview.com", "jwview.com"],
        province: "北京", city: "北京", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "北京日报", categories: ["large", "local"], domains: ["www.bjd.com.cn", "bjd.com.cn"],
        province: "北京", city: "北京", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "南方都市报", categories: ["southern", "large"], domains: ["www.oeeee.com", "oeeee.com"],
        province: "广东", city: "广州", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "南方日报", categories: ["southern", "local"], domains: ["epaper.southcn.com"],
        province: "广东", city: "广州", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "南方网", categories: ["southern", "local"], domains: ["www.southcn.com", "southcn.com"],
        province: "广东", city: "广州", industry: "I", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "南方财经网", categories: ["southern", "local"], domains: ["www.sfccn.com", "sfccn.com"],
        province: "广东", city: "广州", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "读创", categories: ["southern", "local"], domains: ["www.dutenews.com", "dutenews.com"],
        province: "广东", city: "深圳", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "格隆汇", categories: ["southern", "local"], domains: ["www.gelonghui.com", "gelonghui.com"],
        province: "广东", city: "深圳", industry: "I", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "金羊网", categories: ["southern", "local"], domains: ["www.ycwb.com", "ycwb.com"],
        province: "广东", city: "广州", industry: "R", biasCoef: 0.10, biasSource: "manual", sampleCount: null },
      { name: "券中社", categories: ["southern", "financial", "local"], domains: [],
        province: "广东", city: "深圳", industry: "R", biasCoef: 0.00, biasSource: "manual", sampleCount: null },
      { name: "红星新闻", categories: ["large", "local"], domains: [],
        province: "四川", city: "成都", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "红网", categories: ["large", "local"], domains: ["www.rednet.cn", "rednet.cn"],
        province: "湖南", city: "长沙", industry: "I", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "齐鲁晚报", categories: ["large", "local"], domains: ["www.qlwb.com.cn", "qlwb.com.cn"],
        province: "山东", city: "济南", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "西部决策", categories: ["large", "local"], domains: [],
        province: "陕西", city: "西安", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "时间视频", categories: ["large", "local"], domains: [],
        province: "北京", city: "北京", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null },
      { name: "长安街知事", categories: ["large", "local"], domains: [],
        province: "北京", city: "北京", industry: "R", biasCoef: -0.10, biasSource: "manual", sampleCount: null }
    ]
  };
});
