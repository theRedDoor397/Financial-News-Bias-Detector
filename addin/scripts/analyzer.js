/* addin/scripts/analyzer.js — 分析引擎核心（纯函数，不碰 DOM；三环境复用）
   流程：collectStats(词频/标点/数字) → surfaceSentiment(表面情感分)
        → univariateCorrections(一元修正) → bivariateCorrections(二元修正)
        → 可靠性 R = 100 - Σ生效修正 → 加权情感倾向 = S × R / 100（function.md 第 4 节）
   方向门控（全引擎统一）：修正条目仅在 direction==0（无条件）或 表面情感方向 signS==direction 时生效；
   否则 applied=false（报告中灰显“方向不符未生效”）。
   阈值集中在 CONF 调参区。 */
(function (root, factory) {
  var api = factory((root && root.__FIN_DATA__) || {});
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.__FIN_ANALYZER__ = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function (DB) {
  "use strict";

  /* ================= 调参区 ================= */
  var CONF = {
    /* 表面情感分：极性量纲 [-100,+100]，中性 0 */
    SURFACE_NEUTRAL: 0, POS_LABEL: 40, NEG_LABEL: -40, DAMP_SAMPLES: 3,
    /* 媒体/作者文风 */
    MEDIA_COEF_SCALE: 20, MEDIA_MAX: 15,
    AUTHOR_COEF_SCALE: 15, AUTHOR_MAX: 10,
    SENIOR_DEFAULT_COEF: 0.2, SENIOR_YEARS: 10,      // 研究结论：资历越深越偏正面
    COEF_SAMPLE_FULL: 50,                             // 样本数达到该值则偏差系数全额生效
    /* Benford */
    BENFORD_SCALE: 15, BENFORD_MIN_N: 5, BENFORD_FULL_N: 30, BENFORD_NORM: 5,
    /* 标点 */
    PUNCT_MAX: 15, EXCLAM_WEIGHT: 2, QUESTION_WEIGHT: 1, QUOTE_DIV: 4,
    /* 绝对词 */
    ABS_T8: 8, ABS_T5: 5, ABS_T3: 3, ABS_P8: 8, ABS_P5: 5, ABS_P3: 3,
    /* 模糊词（function.md：模糊词过多无条件 -10） */
    VAGUE_MIN_COUNT: 4, VAGUE_MIN_RATIO: 0.015, VAGUE_POINTS: 10,
    /* 修正合计上限与可靠性 */
    UNI_CAP: 40, BI_CAP: 30, R_MIN: 5, PENALTY_MAX: 95,
    /* 二元：地方保护主义 */
    LOCAL_SOE: 5, LOCAL_NSOE: 10,                    // 国企受保护程度弱于非国企
    LOCAL_REGION_NEG: 10, LOCAL_NE_NEG: 15,          // 东部/中部/东北媒体对本地企业更负面（东北最明显）
    LOCAL_MUNICIPALITY_NEG: 10,                      // 直辖市媒体对本地企业更负面
    LOCAL_TIER13_NEG: 8,                             // tier1/tier3 公司本地报道更负面
    LOCAL_SOUTHERN: 12,                              // 南方系媒体对本地企业显著正面
    /* 二元：同乡情怀 */
    HOMETOWN_PROVINCE: 6, HOMETOWN_CITY: 8,
    /* 二元：行业关系 */
    REL_COMPETITION: 8, REL_SUPPLY: 6, REL_COOPERATION: 4,
    /* 二元：受访者关联 */
    IV_INSIDER: 8, IV_COMPETITION: 6, IV_SUPPLY: 5, IV_COOPERATION: 3, IV_HOMETOWN: 4,
    MAX_COMPANIES: 5, MAX_INTERVIEWEES: 5
  };
  /* ======================================== */

  var R = DB.regions || {};
  var INDUSTRY = DB.industry || { codes: {}, supplyChain: [], cooperation: [] };
  var MEDIA_MANUAL = (DB.mediaDb && DB.mediaDb.records) || [];
  var MEDIA_SYNCED = (DB.mediaDbSynced && DB.mediaDbSynced.records) || [];
  var AUTHOR_MANUAL = (DB.authorDb && DB.authorDb.records) || [];
  var AUTHOR_SYNCED = (DB.authorDbSynced && DB.authorDbSynced.records) || [];
  var LEX = DB.lexicon || { positive: [], negative: [], absolute: [], vague: [] };

  /* ---------------- 工具 ---------------- */
  function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
  function buildRx(words) {
    var uniq = Array.from(new Set((words || []).filter(Boolean)));
    uniq.sort(function (a, b) { return b.length - a.length; }); // 最长优先：避免“超预期”被“预期”截断
    return uniq.length ? new RegExp(uniq.map(esc).join("|"), "g") : null;
  }
  var RX = {
    positive: buildRx(LEX.positive),
    negative: buildRx(LEX.negative),
    absolute: buildRx(LEX.absolute),
    vague: buildRx(LEX.vague)
  };
  function countAll(rx, text) { return rx ? (text.match(rx) || []).length : 0; }

  /* 地域推导 */
  function regionOf(province) { return province && R.provinceRegion ? (R.provinceRegion[province] || null) : null; }
  function tierOf(province) { return province && R.provinceTier ? (R.provinceTier[province] != null ? R.provinceTier[province] : null) : null; }
  function isMunicipality(province) { return !!province && (R.municipalities || []).indexOf(province) >= 0; }
  function isSouthern(mediaName) { return !!mediaName && (R.southernMedia || []).indexOf(mediaName) >= 0; }

  /* 库查询：synced 覆盖层优先于 manual 种子 */
  function findRecord(records, name) {
    if (!name) return null;
    for (var i = 0; i < records.length; i++) { if (records[i] && records[i].name === name) return records[i]; }
    return null;
  }
  function lookupMedia(name) {
    var s = findRecord(MEDIA_SYNCED, name), m = findRecord(MEDIA_MANUAL, name);
    if (s && m) { return Object.assign({}, m, s); }
    return s || m;
  }
  function lookupAuthor(name) {
    var s = findRecord(AUTHOR_SYNCED, name), m = findRecord(AUTHOR_MANUAL, name);
    if (s && m) { return Object.assign({}, m, s); }
    return s || m;
  }
  function sampleFactor(rec) {
    return rec && typeof rec.sampleCount === "number" ? Math.min(1, rec.sampleCount / CONF.COEF_SAMPLE_FULL) : 1;
  }

  /* ---------------- 1. 信息收集 ---------------- */
  function countQuotePairs(text) {
    var n = 0;
    var curly = text.match(/“[^”]*”/g); if (curly) n += curly.length;
    var straight = text.match(/"[^"]*"/g); if (straight) n += straight.length;
    return n;
  }

  /* Benford 输入清洗：剔年份/日期时间单位紧邻数/纯 0/个位整数 */
  function cleanNumbers(text) {
    var out = [], rx = /\d+(?:\.\d+)?/g, m;
    while ((m = rx.exec(text))) {
      var raw = m[0];
      var prev = text[m.index - 1] || "";
      var next = text[m.index + raw.length] || "";
      if (/[年月日时分点世纪]/.test(prev) || /[年月日时分点世纪]/.test(next)) continue;
      if (/^(19|20)\d{2}$/.test(raw)) continue;                       // 年份
      var v = parseFloat(raw);
      if (!isFinite(v) || v === 0) continue;
      if (Number.isInteger(v) && v < 10) continue;                    // 个位整数
      out.push(raw);
    }
    return out;
  }

  function collectStats(text) {
    var t = text || "";
    return {
      pos: countAll(RX.positive, t),
      neg: countAll(RX.negative, t),
      abs: countAll(RX.absolute, t),
      vague: countAll(RX.vague, t),
      totalChars: t.replace(/\s+/g, "").length,
      exclam: (t.match(/！|!/g) || []).length,
      question: (t.match(/？|\?/g) || []).length,
      quotePairs: countQuotePairs(t),
      numbers: cleanNumbers(t)
    };
  }

  /* ---------------- 2. 表面情感分 ----------------
     极性量纲：score ∈ [-100,+100]，0 = 中性。消极→积极为一条有正负的光谱，
     可靠性作为乘性折扣因子 (final = score × R/100) 只把结果往中性 0 收缩，方向正确。 */
  function surfaceSentiment(stats) {
    var total = stats.pos + stats.neg, score;
    if (total === 0) {
      score = CONF.SURFACE_NEUTRAL;
    } else {
      var raw = clamp(CONF.SURFACE_NEUTRAL + 100 * (stats.pos - stats.neg) / total, -100, 100);
      // 小样本阻尼：避免 1 个积极词即打出 +100 分（往中性 0 回拉）
      score = total < CONF.DAMP_SAMPLES
        ? CONF.SURFACE_NEUTRAL + (raw - CONF.SURFACE_NEUTRAL) * total / CONF.DAMP_SAMPLES
        : raw;
    }
    return {
      score: Math.round(score * 10) / 10,
      label: score >= CONF.POS_LABEL ? "积极" : (score <= CONF.NEG_LABEL ? "消极" : "中性"),
      sign: score > CONF.SURFACE_NEUTRAL ? 1 : (score < CONF.SURFACE_NEUTRAL ? -1 : 0)
    };
  }

  /* ---------------- Benford ---------------- */
  function benfordAnomaly(numbers) {
    var digits = (numbers || []).map(function (n) {
      return String(n).replace(/[^\d]/g, "").replace(/^0+/, "").charAt(0);
    }).filter(function (ch) { return /[1-9]/.test(ch); });
    var n = digits.length;
    if (n < CONF.BENFORD_MIN_N) return { n: n, ab: 0, points: 0, usable: false };
    var obs = [0, 0, 0, 0, 0, 0, 0, 0, 0];
    digits.forEach(function (ch) { obs[parseInt(ch, 10) - 1]++; });
    var chi2 = 0;
    for (var i = 1; i <= 9; i++) {
      var exp = Math.log10(1 + 1 / i);
      var diff = obs[i - 1] / n - exp;
      chi2 += (diff * diff) / (exp + 1e-9);
    }
    var ab = clamp(chi2 / CONF.BENFORD_NORM, 0, 1);
    var points = Math.round(CONF.BENFORD_SCALE * ab * Math.min(1, n / CONF.BENFORD_FULL_N));
    return { n: n, ab: Math.round(ab * 1000) / 1000, points: points, usable: true };
  }

  /* ---------------- 3. 一元修正 ---------------- */
  function univariateCorrections(stats, mediaName, authorName, signS) {
    var out = [];
    function dirText(d) { return d === 1 ? "乐观" : "悲观"; }

    /* 媒体固有文风 */
    var media = lookupMedia(mediaName);
    if (media && typeof media.biasCoef === "number" && media.biasCoef !== 0) {
      var mcoef = media.biasCoef * sampleFactor(media);
      var mpoints = clamp(Math.round(CONF.MEDIA_COEF_SCALE * Math.abs(mcoef)), 0, CONF.MEDIA_MAX);
      if (mpoints > 0) out.push({
        kind: "univariate", source: "media", direction: mcoef > 0 ? 1 : -1, points: mpoints, applied: false,
        reason: mediaName + "历史文风" + (mcoef > 0 ? "偏乐观" : "偏悲观") + "，削弱" + dirText(mcoef > 0 ? 1 : -1) + "情感表达的可靠性 " + mpoints + " 点"
      });
    }

    /* 作者长期文风 */
    var author = lookupAuthor(authorName);
    if (author) {
      var acoef = typeof author.biasCoef === "number" ? author.biasCoef : null;
      if (acoef === null && (author.seniorityYears || 0) >= CONF.SENIOR_YEARS) acoef = CONF.SENIOR_DEFAULT_COEF;
      if (acoef !== null && acoef !== 0) {
        acoef = acoef * sampleFactor(author);
        var apoints = clamp(Math.round(CONF.AUTHOR_COEF_SCALE * Math.abs(acoef)), 0, CONF.AUTHOR_MAX);
        if (apoints > 0) out.push({
          kind: "univariate", source: "author", direction: acoef > 0 ? 1 : -1, points: apoints, applied: false,
          reason: "作者" + authorName + "长期文风" + (acoef > 0 ? "偏乐观" : "偏悲观") + "，削弱" + dirText(acoef > 0 ? 1 : -1) + "情感表达的可靠性 " + apoints + " 点"
        });
      }
    }

    /* 数据量及分布（Benford） */
    var ben = benfordAnomaly(stats.numbers);
    if (ben.usable && ben.points > 0) out.push({
      kind: "univariate", source: "benford", direction: 1, points: ben.points, applied: false,
      reason: "正文 " + ben.n + " 个数字的首位分布偏离本福特定律（异常度 " + ben.ab.toFixed(2) + "），数据疑似加工，削弱正面表述可靠性 " + ben.points + " 点"
    });

    /* 标点符号 */
    if (signS !== 0 && (stats.exclam + stats.question + stats.quotePairs) > 0) {
      var ppoints = Math.min(CONF.PUNCT_MAX,
        CONF.EXCLAM_WEIGHT * stats.exclam + CONF.QUESTION_WEIGHT * stats.question + Math.floor(stats.quotePairs / CONF.QUOTE_DIV));
      if (ppoints > 0) out.push({
        kind: "univariate", source: "punct", direction: signS, points: ppoints, applied: false,
        reason: "正文含感叹号 " + stats.exclam + " 个、问号 " + stats.question + " 个、引号 " + stats.quotePairs + " 对，情绪化表达削弱" + dirText(signS) + "情感可靠性 " + ppoints + " 点"
      });
    }

    /* 绝对化词语 */
    var absPoints = stats.abs >= CONF.ABS_T8 ? CONF.ABS_P8
      : stats.abs >= CONF.ABS_T5 ? CONF.ABS_P5
      : stats.abs >= CONF.ABS_T3 ? CONF.ABS_P3 : 0;
    if (absPoints > 0 && signS !== 0) out.push({
      kind: "univariate", source: "abs", direction: signS, points: absPoints, applied: false,
      reason: "使用了 " + stats.abs + " 个绝对化词语，表述过于绝对，下调" + dirText(signS) + "情感可靠性 " + absPoints + " 点"
    });

    /* 模糊词语（无条件扣分，function.md 原文示例） */
    var vagueRatio = stats.totalChars > 0 ? stats.vague / stats.totalChars : 0;
    if (stats.vague >= CONF.VAGUE_MIN_COUNT || vagueRatio >= CONF.VAGUE_MIN_RATIO) out.push({
      kind: "univariate", source: "vague", direction: 0, points: CONF.VAGUE_POINTS, applied: true,
      reason: "使用了太多模糊词语（" + stats.vague + " 个，占正文 " + (vagueRatio * 100).toFixed(1) + "%），可靠性下调 " + CONF.VAGUE_POINTS + " 点"
    });

    return out;
  }

  /* ---------------- 行业关系 ---------------- */
  function classifyRelation(a, b) {
    if (!a || !b || a === "S" || b === "S") return null;
    if (a === b) return "competition";
    var chain = INDUSTRY.supplyChain || [], coop = INDUSTRY.cooperation || [], i, u, d, x, y;
    for (i = 0; i < chain.length; i++) {
      u = chain[i][0]; d = chain[i][1];
      if ((a === u && b === d) || (a === d && b === u)) return "supplyChain";
    }
    for (i = 0; i < coop.length; i++) {
      x = coop[i][0]; y = coop[i][1];
      if (x === "*") { if (y === a || y === b) return "cooperation"; }
      else if (y === "*") { if (x === a || x === b) return "cooperation"; }
      else if ((a === x && b === y) || (a === y && b === x)) return "cooperation";
    }
    return null;
  }

  /* ---------------- 4. 二元修正 ---------------- */
  function bivariateCorrections(article, mediaName, authorName, signS) {
    var out = [];
    function dirText(d) { return d === 1 ? "乐观" : "悲观"; }

    var companies = (article.companies || []).filter(function (c) {
      return c && c.province && c.industry;
    }).slice(0, CONF.MAX_COMPANIES);
    if (!companies.length) return out;

    var media = lookupMedia(mediaName);
    var author = lookupAuthor(authorName);
    var authorProv = author ? author.province : null;
    var authorCity = author ? author.city : null;
    var mediaProv = media ? media.province : null;
    var mediaCity = media ? media.city : null;
    var mediaRegion = regionOf(mediaProv);
    var southern = isSouthern(mediaName);

    for (var i = 0; i < companies.length; i++) {
      var comp = companies[i];
      var tier = comp.tier != null ? comp.tier : tierOf(comp.province);

      /* 地方保护主义（媒体-公司）：仅地方媒体（全国性且非南方系跳过），同省或同城触发 */
      if (media && (!(media.categories || []).includes("nationwide") || southern)) {
        var sameProvince = !!(mediaProv && comp.province && mediaProv === comp.province);
        var sameCity = !!(mediaCity && comp.city && mediaCity === comp.city);
        if (sameProvince || sameCity) {
          var base = comp.isSOE ? CONF.LOCAL_SOE : CONF.LOCAL_NSOE;
          if (sameProvince && ["东部", "中部", "东北"].indexOf(mediaRegion) >= 0) {
            base -= mediaRegion === "东北" ? CONF.LOCAL_NE_NEG : CONF.LOCAL_REGION_NEG;
          }
          if (isMunicipality(mediaProv)) base -= CONF.LOCAL_MUNICIPALITY_NEG;
          if (tier === 1 || tier === 3) base -= CONF.LOCAL_TIER13_NEG;
          if (southern) base = Math.max(base, CONF.LOCAL_SOUTHERN);
          var net = clamp(base, -20, 20);
          if (net !== 0) out.push({
            kind: "bivariate", source: "local", direction: net > 0 ? 1 : -1, points: Math.abs(net), applied: false,
            reason: "媒体" + mediaName + "与被报道公司" + comp.name + "同属" + (sameCity ? comp.city : comp.province) + "，" +
              (net > 0 ? "存在地方保护主义关联" : "该地区媒体对本地企业报道偏负面") + "，削弱" + dirText(net > 0 ? 1 : -1) + "情绪可靠性 " + Math.abs(net) + " 点"
          });
        }
      }

      /* 同乡情怀（作者-公司） */
      if (authorProv && comp.province && authorProv === comp.province) {
        var hSameCity = !!(authorCity && comp.city && authorCity === comp.city);
        var hpoints = hSameCity ? CONF.HOMETOWN_CITY : CONF.HOMETOWN_PROVINCE;
        out.push({
          kind: "bivariate", source: "hometown", direction: 1, points: hpoints, applied: false,
          reason: "作者" + authorName + "与被报道公司" + comp.name + "同属" + (hSameCity ? comp.city : comp.province) + "，存在同乡情怀，削弱乐观情绪可靠性 " + hpoints + " 点"
        });
      }

      /* 行业竞争/产业合作/产业链上下游（媒体-公司） */
      if (media && media.industry && comp.industry) {
        var rel = classifyRelation(media.industry, comp.industry);
        var indName = INDUSTRY.codes[comp.industry] || comp.industry;
        if (rel === "competition") out.push({
          kind: "bivariate", source: "competition", direction: -1, points: CONF.REL_COMPETITION, applied: false,
          reason: "媒体" + mediaName + "主办方与被报道公司" + comp.name + "同属「" + indName + "」行业，存在潜在行业竞争关联，削弱负面表述可靠性 " + CONF.REL_COMPETITION + " 点"
        });
        else if (rel === "supplyChain") out.push({
          kind: "bivariate", source: "supply", direction: 1, points: CONF.REL_SUPPLY, applied: false,
          reason: "媒体" + mediaName + "主办方与被报道公司" + comp.name + "分处产业链上下游，存在潜在利益关联，削弱乐观表述可靠性 " + CONF.REL_SUPPLY + " 点"
        });
        else if (rel === "cooperation") out.push({
          kind: "bivariate", source: "cooperation", direction: 1, points: CONF.REL_COOPERATION, applied: false,
          reason: "媒体" + mediaName + "主办方与被报道公司" + comp.name + "存在潜在产业合作关系，削弱乐观表述可靠性 " + CONF.REL_COOPERATION + " 点"
        });
      }
    }

    /* 受访者关联（受访者-公司） */
    var ivs = (article.interviewees || []).slice(0, CONF.MAX_INTERVIEWEES);
    for (var j = 0; j < ivs.length; j++) {
      var iv = ivs[j];
      if (!iv || !iv.name) continue;
      var bound = null;
      for (var k = 0; k < companies.length; k++) {
        var c = companies[k];
        var aliases = [c.name].concat(c.aliases || []);
        if (iv.org && aliases.indexOf(iv.org) >= 0) { bound = c; break; }
      }
      var ivLabel = "受访者" + iv.name + (iv.title ? "（" + iv.title + "）" : "");
      if (bound) {
        out.push({
          kind: "bivariate", source: "insider", direction: 1, points: CONF.IV_INSIDER, applied: false,
          reason: ivLabel + "任职于被报道公司" + bound.name + "，立场可能偏向公司，削弱乐观表述可靠性 " + CONF.IV_INSIDER + " 点"
        });
        if (iv.industry && bound.industry) {
          var ivRel = classifyRelation(iv.industry, bound.industry);
          if (ivRel === "competition") out.push({
            kind: "bivariate", source: "ivRelation", direction: -1, points: CONF.IV_COMPETITION, applied: false,
            reason: ivLabel + "从业机构与被报道公司" + bound.name + "存在行业竞争关系，削弱负面表述可靠性 " + CONF.IV_COMPETITION + " 点"
          });
          else if (ivRel === "supplyChain") out.push({
            kind: "bivariate", source: "ivRelation", direction: 1, points: CONF.IV_SUPPLY, applied: false,
            reason: ivLabel + "从业机构与被报道公司" + bound.name + "分处产业链上下游，削弱乐观表述可靠性 " + CONF.IV_SUPPLY + " 点"
          });
          else if (ivRel === "cooperation") out.push({
            kind: "bivariate", source: "ivRelation", direction: 1, points: CONF.IV_COOPERATION, applied: false,
            reason: ivLabel + "从业机构与被报道公司" + bound.name + "存在产业合作关系，削弱乐观表述可靠性 " + CONF.IV_COOPERATION + " 点"
          });
        }
      } else if (iv.province) {
        var sameTown = null;
        for (var t = 0; t < companies.length; t++) {
          if (companies[t].province && companies[t].province === iv.province) { sameTown = companies[t]; break; }
        }
        if (sameTown) out.push({
          kind: "bivariate", source: "ivHometown", direction: 1, points: CONF.IV_HOMETOWN, applied: false,
          reason: ivLabel + "与被报道公司" + sameTown.name + "同属" + sameTown.province + "，存在同乡情怀，削弱乐观表述可靠性 " + CONF.IV_HOMETOWN + " 点"
        });
      }
    }

    return out;
  }

  /* ---------------- 5. 汇总分析 ---------------- */
  function normalizeAuthor(author) {
    if (!author) return null;
    var a = String(author).replace(/(?:见习|实习|特约|财经)?记者[：:]*/g, "").replace(/\s+/g, "").trim();
    return a || null;
  }

  function analyze(article) {
    if (!article || !article.text) return { error: "缺少新闻正文" };

    var stats = collectStats(article.text);
    var surface = surfaceSentiment(stats);
    var signS = surface.sign;
    var mediaName = article.media || null;
    var authorName = normalizeAuthor(article.author);

    var corrections = univariateCorrections(stats, mediaName, authorName, signS)
      .concat(bivariateCorrections(article, mediaName, authorName, signS));

    /* 方向门控 + 分组上限 */
    var uniSum = 0, biSum = 0;
    corrections.forEach(function (c) {
      c.applied = c.applied || c.direction === 0 || c.direction === signS;
      if (c.applied) { if (c.kind === "univariate") uniSum += c.points; else biSum += c.points; }
    });
    uniSum = Math.min(uniSum, CONF.UNI_CAP);
    biSum = Math.min(biSum, CONF.BI_CAP);
    var totalPenalty = Math.min(uniSum + biSum, CONF.PENALTY_MAX);
    var rel = Math.max(CONF.R_MIN, 100 - totalPenalty);

    /* 加权情感倾向：极性 S ∈ [-100,+100] × 可靠性折扣，结果仍落在 [-100,+100]，
       可靠性越低越趋向中性 0（而非趋向消极）。 */
    var finalScore = surface.score * rel / 100;

    return {
      surface: {
        score: surface.score, label: surface.label, sign: signS,
        pos: stats.pos, neg: stats.neg, abs: stats.abs, vague: stats.vague
      },
      collected: {
        media: mediaName, author: authorName, publishTime: article.publishTime || null,
        title: article.title || null,
        companies: (article.companies || []).map(function (c) {
          return { name: c.name, province: c.province || null, city: c.city || null, industry: c.industry || null, isSOE: !!c.isSOE, source: c.source || null };
        }),
        interviewees: (article.interviewees || []).map(function (iv) {
          return { name: iv.name, title: iv.title || null, org: iv.org || null };
        }),
        stats: {
          n: stats.numbers.length,
          exclam: stats.exclam, question: stats.question, quotePairs: stats.quotePairs,
          totalChars: stats.totalChars,
          benford: benfordAnomaly(stats.numbers)
        }
      },
      corrections: corrections,
      reliability: { value: rel, totalPenalty: totalPenalty, uniPenalty: uniSum, biPenalty: biSum },
      final: {
        score: Math.round(finalScore * 10) / 10,
        text: "加权情感倾向 = " + surface.score + " × " + rel + " / 100 = " + (Math.round(finalScore * 10) / 10)
      }
    };
  }

  return {
    CONF: CONF, RX: RX,
    cleanNumbers: cleanNumbers,
    collectStats: collectStats,
    surfaceSentiment: surfaceSentiment,
    benfordAnomaly: benfordAnomaly,
    classifyRelation: classifyRelation,
    univariateCorrections: univariateCorrections,
    bivariateCorrections: bivariateCorrections,
    lookupMedia: lookupMedia,
    lookupAuthor: lookupAuthor,
    analyze: analyze
  };
});
