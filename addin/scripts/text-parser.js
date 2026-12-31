/* addin/scripts/text-parser.js — 纯文本 → article（popup 粘贴模式与通用解析共用）
   公司识别：company_db 名称/别名优先匹配（2 字别名须不与库内其他名称互为子串），未命中走后缀正则兜底。
   受访人物识别（无外部 NER 的启发式）：
     模式1 职务优先：「名字(2-4字)+[的]?职务 … 引语动词」；模式2 直呼：「名字+引语动词」；
     名字经停用词/名词黑名单过滤；名字前 60 字符窗口绑定机构（公司库名称/别名 → 继承其省/市/行业；
     组织后缀词 → 仅记机构名）。三环境复用：content script / popup / Node */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.__FIN_TEXT_PARSER__ = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  var DB = (typeof globalThis !== "undefined" ? globalThis.__FIN_DATA__ : null) || {};

  var TITLES = "董事长|副董事长|首席执行官|首席财务官|首席技术官|首席运营官|董事会秘书|首席经济学家|首席分析师|总经理|总裁|副总裁|创始人|联合创始人|行长|副行长|部长|局长|主任|教授|博士|分析师|研究员|负责人|发言人|CEO|CFO|CTO|COO|董秘";
  var QUOTE_VERBS = "表示|指出|认为|透露|坦言|强调|介绍|回应|称|说道|说";
  var ORG_SUFFIX = "公司|集团|银行|证券|基金|保险|信托|期货|研究院|研究所|大学|学院|协会|商会|中心|部|委员会|局";

  /* 常见中文姓氏（百家姓高频 + 复姓）。人名识别的强启发：候选名首字须是姓氏，
     用以区分自然人与机构简称/名词短语（如“工信”“央企”“市场”均非姓氏，被排除）。 */
  var SURNAMES = ("王李张刘陈杨黄赵吴周徐孙马朱胡郭何高林罗郑梁谢宋唐许韩冯邓曹彭曾萧田董袁潘于蒋蔡余杜叶程苏魏吕丁任沈姚卢姜崔钟谭陆汪范金石廖贾夏韦付方白邹孟熊秦邱江尹薛闫段雷侯龙史陶黎贺顾毛郝龚邵万钱严覃武戴莫孔向汤").split("");
  var COMPOUND_SURNAMES = ["欧阳", "司马", "上官", "诸葛", "东方", "令狐", "皇甫", "尉迟", "公孙", "慕容", "长孙", "宇文", "司徒", "鲜于", "闻人", "夏侯", "万俟"];
  function hasSurname(name) {
    if (!name) return false;
    for (var i = 0; i < COMPOUND_SURNAMES.length; i++) {
      if (name.indexOf(COMPOUND_SURNAMES[i]) === 0) return true;
    }
    return SURNAMES.indexOf(name.charAt(0)) >= 0;
  }
  /* 机构/法人角色兜底：名字以组织后缀结尾视为非自然人（如“信息部”“研究院”被截 2-4 字时） */
  var ORG_TAIL_RX = new RegExp("(?:" + ORG_SUFFIX + ")$");

  /* 名字候选停用/黑名单（含单字虚词与常见名词短语） */
  var BAD_NAME_CHARS = "的了在地在是与和对为将已被并而或且等从到于以中内外上下前后第次个名位家及向由把让给使同如若虽但因所其之者也都还又再更最很太非无未可会要得着过该此这那哪何谁什么怎样今昨日年月时分秒百千万亿元点成";
  var NAME_BLACKLIST = [
    "公司", "企业", "媒体", "记者", "人士", "部门", "方面", "双方", "官方", "消息", "市场",
    "机构", "银行", "证券", "新闻", "报道", "公告", "数据", "情况", "问题", "机会", "上述",
    "相关", "知情", "业内", "这家", "该公", "此次", "本次", "此前", "目前", "当日", "当天",
    "今年", "明年", "去年", "前年", "上半年", "下半年", "一季度", "二季度", "三季度", "四季度",
    "同期", "其中", "另外", "同时", "此外", "因此", "所以", "而且", "但是", "不过", "然而",
    "对于", "随着", "多位", "多名", "部分", "大量", "一些", "不少", "许多", "编辑", "作者",
    "来源", "版权", "免责", "声明", "点击", "关注", "推荐", "阅读", "原文", "链接", "图片",
    "视频", "文字", "内容", "全文", "摘要", "标题", "发布时间", "责编", "审核", "校对",
    "对此", "为此", "我们", "他们", "她们", "你们", "大家", "有人", "无人", "没人", "我方",
    "对方", "中方", "美方", "欧方", "俄方", "央行", "政府", "监管", "证监会", "交易所",
    "行业", "发言人", "负责人", "高管", "管理层", "董事会", "监事会", "股东", "投资者",
    "客户", "用户", "消费者", "采购商", "供应商", "经销商", "合作方", "合作伙伴", "相关方",
    "利益方", "当事", "涉案", "受访", "内部", "外部", "国内", "国外", "海外", "境外",
    "境内", "线上", "线下", "他们", "它们", "其称", "自称", "宣称", "统称", "简称",
    "人们", "接近人士", "相关人士", "有关人士", "权威人士", "内部人士", "多位人士",
    "多名人士", "分析人士", "观察人士", "评论人士", "机构人士", "券商人士", "基金人士",
    "市场人士", "消息人士", "知情人士"
  ].concat(TITLES.split("|")) /* 职务词本身不作为名字（如“分析师表示”） */
   .concat(companyRecords().reduce(function (acc, r) { return acc.concat([r.name].concat(r.aliases || [])); }, []));
  /* 公司名/别名不作为受访者名字（如“比亚迪总经理李明指出”中“比亚迪”不是人名） */

  function isBadName(name) {
    if (!name) return true;
    if (NAME_BLACKLIST.indexOf(name) >= 0) return true;
    if (ORG_TAIL_RX.test(name)) return true;            // 以组织后缀结尾 → 机构/法人，非自然人
    for (var i = 0; i < name.length; i++) {
      if (BAD_NAME_CHARS.indexOf(name.charAt(i)) >= 0) return true;
    }
    return false;
  }
  /* 严格自然人校验：在 isBadName 基础上额外要求首字为常见姓氏。
     用于缺少职务词托底的宽松模式（模式2 直呼引语），拦截机构简称/名词短语误判为人名。 */
  function isPersonName(name) {
    return !isBadName(name) && hasSurname(name);
  }

  function companyRecords() {
    return ((DB.companyDb && DB.companyDb.records) || []);
  }
  function cityToProvince(city) {
    return DB.regions && DB.regions.cityToProvince ? (DB.regions.cityToProvince[city] || null) : null;
  }
  function tierOf(province) {
    return DB.regions && DB.regions.provinceTier ? (DB.regions.provinceTier[province] != null ? DB.regions.provinceTier[province] : null) : null;
  }

  /* ---------- 公司识别 ---------- */
  function companiesFromText(text) {
    var records = companyRecords();
    var found = [], i, j;

    /* 2 字别名安全校验：不与库内其他公司名/别名互为子串 */
    var allNames = [];
    records.forEach(function (r) { allNames.push(r.name); (r.aliases || []).forEach(function (a) { allNames.push(a); }); });
    function safeAlias(alias, ownerName) {
      if (alias.length >= 3) return true;
      for (var k = 0; k < allNames.length; k++) {
        var n = allNames[k];
        if (n !== alias && n !== ownerName && n.indexOf(alias) >= 0) return false;
      }
      return true;
    }

    for (i = 0; i < records.length; i++) {
      var rec = records[i];
      var names = [rec.name].concat((rec.aliases || []).filter(function (a) { return safeAlias(a, rec.name); }));
      for (j = 0; j < names.length; j++) {
        if (text.indexOf(names[j]) >= 0) {
          found.push({
            name: rec.name, province: rec.province, city: rec.city, industry: rec.industry,
            isSOE: !!rec.isSOE, tier: tierOf(rec.province), source: "db"
          });
          break;
        }
      }
    }

    /* 兜底：后缀正则（未命中库的公司）。先用贪婪匹配拿到“后缀左侧连续汉字串”，
       再从右向左剥离粘连的修饰语/动词/时间/数量词，收缩到真正的公司专名。 */
    var suffixRx = /[\u4e00-\u9fa5]{2,20}(?:股份|集团|科技|有限公司|公司)/g;
    /* 纯通用词后缀（无专名）：这类不是专有公司名 */
    var STOP_SUFFIX = /^(?:股东|控股|上市|基金公司|证券公司|保险公司|信托公司|期货公司|投资公司|咨询公司|管理公司|有限公司|本公司|该公司|其他公司|多家公司|母公司|子公司|分公司|上市公司|相关公司|这家公司|整个公司)$/;
    /* 仅保留几乎不会出现在公司专名内部的“硬边界字”（标点/虚词/明确动词），用作切分锚点。
       刻意不含“时/代/国/大/龙/年…”等既可作修饰又常见于专名的歧义字，避免切坏“宁德时代”。 */
    var HARD_BOUNDARY = "的了和与及或并而且等从对为将把被给使向到于在是据悉回顾展望关注表示指出介绍透露认为发布公告称说";
    /* 词级前缀修饰：候选串若以这些词开头，逐个剥离（处理“锂电池行业龙头/今年前三季度/2023年”等） */
    var PREFIX_MODIFIERS = [
      "今年前三季度", "今年上半年", "今年下半年", "上半年", "下半年", "前三季度", "第一季度", "第二季度",
      "第三季度", "第四季度", "一季度", "二季度", "三季度", "四季度", "行业龙头", "锂电池", "新能源",
      "龙头", "巨头", "大型", "中型", "小型", "知名", "著名", "国内", "国外", "海外", "境内", "境外",
      "全球", "领先", "头部", "本土", "这家", "那家", "整个", "多家", "各家"
    ];
    function stripPrefixModifiers(s) {
      var changed = true;
      while (changed) {
        changed = false;
        for (var i = 0; i < PREFIX_MODIFIERS.length; i++) {
          if (s.indexOf(PREFIX_MODIFIERS[i]) === 0) {
            s = s.slice(PREFIX_MODIFIERS[i].length); changed = true; break;  // 允许剥到空，空则后续按“无专名”丢弃
          }
        }
      }
      /* 剥掉残留的前导数字/年份（“2023年X股份” → 先经硬边界切“年”再兜底） */
      s = s.replace(/^[0-9０-９]+(?:年|月|日)?/, "");
      return s;
    }
    function trimCompanyName(raw, suffixLen) {
      var core = raw.slice(0, raw.length - suffixLen);
      var suffix = raw.slice(raw.length - suffixLen);
      /* 1) 硬边界字：取最后一个之后的部分 */
      var cut = -1;
      for (var p = core.length - 1; p >= 0; p--) {
        if (HARD_BOUNDARY.indexOf(core.charAt(p)) >= 0) { cut = p; break; }
      }
      var trimmedCore = cut >= 0 ? core.slice(cut + 1) : core;
      /* 2) 词级前缀剥离 */
      trimmedCore = stripPrefixModifiers(trimmedCore);
      return trimmedCore + suffix;
    }

    var seenNames = found.map(function (f) { return f.name; });
    function isSubsumed(nm) {
      /* 已识别的名字若是 nm 的子串（nm 带脏前缀），或 nm 是已识别名字的子串，则视为重复 */
      for (var s = 0; s < seenNames.length; s++) {
        if (seenNames[s] === nm) return true;
        if (nm.indexOf(seenNames[s]) >= 0 && seenNames[s].length >= 2) return true; // 库内/已净化名是 nm 的核心
      }
      return false;
    }
    var m;
    while ((m = suffixRx.exec(text))) {
      var rawMatch = m[0];
      /* 确定命中的后缀长度（最长优先，避免“有限公司”被当成“公司”） */
      var suffixLen = /有限公司$/.test(rawMatch) ? 4
        : /(?:股份|集团|科技|公司)$/.test(rawMatch) ? 2 : 0;
      if (!suffixLen) continue;
      var nm = trimCompanyName(rawMatch, suffixLen);
      if (nm.length < 4) continue;                 // 专名过短（如仅“X公司”）丢弃
      if (STOP_SUFFIX.test(nm)) continue;          // 纯通用词，无专名
      /* 专名部分（去掉后缀）长度须 ≥2，且不以通用后缀语素独立成词（防“前三季度公司”） */
      var proper = nm.slice(0, nm.length - suffixLen);
      if (proper.length < 2) continue;
      if (isSubsumed(nm)) continue;
      seenNames.push(nm);
      /* source:"heuristic" — 兜底识别、未进 company_db，供“待审公司”收集/回填 */
      found.push({ name: nm, province: null, city: null, industry: null, isSOE: null, tier: null, source: "heuristic" });
      if (found.length >= 20) break;
    }
    return found;
  }

  /* ---------- 受访人物识别 ---------- */
  function bindOrg(ctx) {
    var records = companyRecords(), i, j, best = null, bestIdx = -1;
    /* 取窗口中最后出现（离人物最近）的公司，而非库序第一个 */
    for (i = 0; i < records.length; i++) {
      var rec = records[i];
      var names = [rec.name].concat(rec.aliases || []);
      for (j = 0; j < names.length; j++) {
        if (!names[j]) continue;
        var idx = ctx.lastIndexOf(names[j]);
        if (idx >= 0 && idx > bestIdx) {
          bestIdx = idx;
          best = { org: rec.name, province: rec.province, city: rec.city, industry: rec.industry };
        }
      }
    }
    if (best) return best;
    /* 组织后缀词（取窗口中最后一次出现） */
    var orgRx = new RegExp("([\\u4e00-\\u9fa5A-Za-z0-9]{2,20}(?:" + ORG_SUFFIX + "))", "g");
    var last = null, m;
    while ((m = orgRx.exec(ctx))) last = m[1];
    return last ? { org: last, province: null, city: null, industry: null }
                : { org: null, province: null, city: null, industry: null };
  }

  function intervieweesFromText(text) {
    var out = [], seen = {}, m, i;

    /* 模式1：名字+[，,]?职务 … 引语动词（优先级高；公司名已入黑名单防“比亚迪总经理”误捕）。
       名字须过自然人校验：含可选逗号分隔时，姓氏门槛可防止把前一分句尾部（如“…数据平稳，董事长”
       中的“数据平稳”）误当人名。 */
    var titleRx = new RegExp("([\\u4e00-\\u9fa5]{2,4})[，,]?(" + TITLES + ")", "g");
    while ((m = titleRx.exec(text))) {
      var name1 = m[1];
      if (!isPersonName(name1) || seen[name1]) continue;
      var after = text.slice(m.index + m[0].length, m.index + m[0].length + 40);
      if (!new RegExp(QUOTE_VERBS).test(after)) continue;
      seen[name1] = true;
      var ctx1 = text.slice(Math.max(0, m.index - 60), m.index);
      var b1 = bindOrg(ctx1);
      out.push({ name: name1, title: m[2], org: b1.org, province: b1.province, city: b1.city, industry: b1.industry });
    }

    /* 模式1b：职务+名字+引语动词（如“董事长王五表示”，须紧跟引语动词防止误捕） */
    var titleFirstRx = new RegExp("(" + TITLES + ")([\\u4e00-\\u9fa5]{2,4})(?=[，,]?(" + QUOTE_VERBS + "))", "g");
    while ((m = titleFirstRx.exec(text))) {
      var name1b = m[2];
      if (!isPersonName(name1b) || seen[name1b]) continue;
      seen[name1b] = true;
      var ctx1b = text.slice(Math.max(0, m.index - 60), m.index);
      var b1b = bindOrg(ctx1b);
      out.push({ name: name1b, title: m[1], org: b1b.org, province: b1b.province, city: b1b.city, industry: b1b.industry });
    }

    /* 模式2：名字+引语动词（未在模式1捕获过的）。无职务词托底，强制自然人校验（首字须为姓氏），
       拦截“工信部称/某机构说”这类机构简称被截成伪人名。 */
    var verbRx = new RegExp("([\\u4e00-\\u9fa5]{2,4})(" + QUOTE_VERBS + ")", "g");
    while ((m = verbRx.exec(text))) {
      var name2 = m[1];
      if (!isPersonName(name2) || seen[name2]) continue;
      seen[name2] = true;
      var ctx2 = text.slice(Math.max(0, m.index - 60), m.index);
      var b2 = bindOrg(ctx2);
      out.push({ name: name2, title: null, org: b2.org, province: b2.province, city: b2.city, industry: b2.industry });
      if (out.length >= 10) break;
    }
    return out;
  }

  /* ---------- 数字（与 analyzer.cleanNumbers 同规则，供 article.numbers 使用） ---------- */
  function numbersFromText(text) {
    var out = [], rx = /\d+(?:\.\d+)?/g, m;
    while ((m = rx.exec(text))) {
      var raw = m[0];
      var prev = text[m.index - 1] || "";
      var next = text[m.index + raw.length] || "";
      if (/[年月日时分点世纪]/.test(prev) || /[年月日时分点世纪]/.test(next)) continue;
      if (/^(19|20)\d{2}$/.test(raw)) continue;
      var v = parseFloat(raw);
      if (!isFinite(v) || v === 0) continue;
      if (Number.isInteger(v) && v < 10) continue;
      out.push(raw);
    }
    return out;
  }

  /* ---------- 文本 → article ---------- */
  function parse(text, meta) {
    meta = meta || {};
    var t = String(text || "").replace(/^﻿/, "").trim();
    if (!t) return { error: "文本为空" };
    var title = null;
    var firstLine = t.split(/\r?\n/, 1)[0].trim();
    if (firstLine && firstLine.length > 4 && firstLine.length <= 40) title = firstLine;

    return {
      title: title,
      text: t,
      media: meta.media || null,
      author: meta.author || null,
      publishTime: meta.publishTime || null,
      url: meta.url || null,
      companies: companiesFromText(t),
      interviewees: intervieweesFromText(t),
      numbers: numbersFromText(t)
    };
  }

  return {
    parse: parse,
    companiesFromText: companiesFromText,
    intervieweesFromText: intervieweesFromText,
    numbersFromText: numbersFromText,
    cityToProvince: cityToProvince,
    tierOf: tierOf
  };
});
