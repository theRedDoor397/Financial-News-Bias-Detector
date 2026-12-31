/* tools/smoke_test.mjs — 引擎离线冒烟测试（无需浏览器/MySQL）
   运行：node tools/smoke_test.mjs
   场景：a 模糊词密集→无条件 -10；b 正面文本+乐观媒体→媒体文风生效；
         c 负面文本+南方系本地媒体+本地公司→地方保护方向不符不生效（门控）；
         d 负面文本+同业媒体(J)+同业公司(J)→行业竞争生效；e Benford 正常 vs 8/9 集中对比；
         f 作者资历默认文风；g 解析器（公司/受访者）；h synced 覆盖层合并；i 公式与中性兜底 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const D = "../addin/data/", S = "../addin/scripts/";

/* 按 manifest 注入顺序加载数据（UMD 文件挂 globalThis.__FIN_DATA__），再加载引擎 */
["regions", "lexicon", "industry", "media_db", "company_db", "author_db", "media_db.synced", "author_db.synced"]
  .forEach((f) => require(D + f + ".js"));
const AZ = require(S + "analyzer.js");
const TP = require(S + "text-parser.js");
const DB = globalThis.__FIN_DATA__;

/* 测试隔离：真实 synced 数据（同步脚本生成）会覆盖手写种子的 biasCoef 预期。
   将用例涉及的媒体名从 synced 层剔除，保证引擎逻辑断言与真实数据无关、可重复。
   注意必须原地 splice：analyzer 在加载时已捕获 records 数组引用。 */
["财联社", "格隆汇", "东方财富"].forEach((n) => {
  const arr = DB.mediaDbSynced.records;
  for (let i = arr.length - 1; i >= 0; i--) if (arr[i] && arr[i].name === n) arr.splice(i, 1);
});

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label); }
  else { fail++; console.error("  FAIL " + label + (extra !== undefined ? "  → " + JSON.stringify(extra) : "")); }
}
function section(t) { console.log("\n== " + t + " =="); }
const POS_TEXT = "公司业绩大幅增长，营收创历史新高，利润翻倍，市场前景广阔，利好不断，订单饱满，需求旺盛。";
const NEG_TEXT = "公司业绩大幅下滑，亏损严重，股价暴跌，违规被罚，风险巨大，经营恶化。";
const findCorr = (res, source) => (res.corrections || []).filter((c) => c.source === source);

/* ---------------- g. 解析器 ---------------- */
section("g. 解析器：公司识别与受访人物");
{
  const text = "贵州茅台发布公告，董事长王五表示公司业绩增长强劲。比亚迪的总经理李明指出，新能源汽车市场或将持续增长。";
  const companies = TP.companiesFromText(text).map((c) => c.name);
  ok(companies.indexOf("贵州茅台") >= 0, "公司识别：贵州茅台");
  ok(companies.indexOf("比亚迪") >= 0, "公司识别：比亚迪");
  ok(TP.companiesFromText("茅台股价上涨，市场关注度提升。").some((c) => c.name === "贵州茅台"), "别名识别：茅台 → 贵州茅台");

  /* 兜底后缀识别：粘连前缀/修饰语须被剥离，同一公司只识别一次，纯通用词丢弃 */
  const dirty = "今年前三季度公司营收增长。锂电池行业龙头恩捷股份发布财报，恩捷股份表现亮眼。2023年恩捷股份扩产，回顾恩捷股份过去三年，恩捷股份向记者介绍了公司战略。";
  const dirtyNames = TP.companiesFromText(dirty).map((c) => c.name);
  ok(dirtyNames.filter((n) => n.indexOf("恩捷股份") >= 0).length === 1 && dirtyNames.includes("恩捷股份"),
    "兜底：恩捷股份只识别一次、无脏前缀", dirtyNames);
  ok(!dirtyNames.some((n) => ["今年前三季度公司", "锂电池行业龙头恩捷股份", "年恩捷股份", "回顾恩捷股份"].includes(n)),
    "兜底：修饰语/时间/通用词前缀被剥离或丢弃", dirtyNames);
  ok(TP.companiesFromText("宁德时代新能源科技股份有限公司公告").some((c) => c.name === "宁德时代"),
    "兜底：合法长全名专名不被切坏");
  ok(TP.companiesFromText("上市公司普遍下滑").length === 0,
    "兜底：纯通用词不识别为公司");

  const ivs = TP.intervieweesFromText(text);
  const wang = ivs.find((iv) => iv.name === "王五");
  const li = ivs.find((iv) => iv.name === "李明");
  ok(!!wang && wang.title === "董事长" && wang.org === "贵州茅台" && wang.province === "贵州",
    "受访者：职务在前「董事长王五表示」绑定机构", wang);
  ok(!!li && li.title === "总经理" && li.org === "比亚迪",
    "受访者：职务在前「总经理李明指出」绑定机构", li);
  ok(!ivs.some((iv) => iv.name === "表示" || iv.name === "分析师" || iv.name === "业内人士"),
    "受访者：标题词/名词短语不被误捕为名字", ivs.map((i) => i.name));

  /* 机构/法人不得被当作自然人受访者（首字非姓氏 + 组织尾缀过滤） */
  const orgText = "工信部称将加强监管，发改委表示支持，国家统计局指出数据平稳，研究院认为行业回暖，董事长王五表示业绩增长，张三坦言压力大。";
  const orgIvs = TP.intervieweesFromText(orgText).map((iv) => iv.name);
  ok(!orgIvs.some((n) => ["工信部", "信部", "发改委", "统计局", "研究院", "数据平稳", "业绩增长"].includes(n)),
    "受访者：机构简称/名词短语不被误判为自然人", orgIvs);
  ok(orgIvs.includes("王五") && orgIvs.includes("张三"),
    "受访者：真实人名（有姓氏）仍被保留", orgIvs);
}

/* ---------------- a. 模糊词 ---------------- */
section("a. 模糊词密集 → 无条件 -10");
{
  const text = "据悉，该公司或将推出新产品，知情人士透露，预计未来几个月可能发布新车型，市场人士认为大约会带来增长。";
  const res = AZ.analyze(TP.parse(text));
  const vague = findCorr(res, "vague");
  ok(vague.length === 1 && vague[0].applied === true && vague[0].points === 10,
    "模糊词修正存在且无条件生效 -10", vague);
  ok(res.reliability.value === 90 && res.reliability.totalPenalty === 10,
    "可靠性 R=90、累计修正 10", res.reliability);
  ok(res.final.text.indexOf("× 90 / 100") >= 0 && res.final.score === 30,
    "公式文本与最终分（33.3×90/100=30）", res.final);
}

/* ---------------- b. 媒体文风 ---------------- */
section("b. 正面文本 + 乐观媒体 → 媒体文风生效");
{
  const res = AZ.analyze(TP.parse(POS_TEXT, { media: "财联社" }));
  const m = findCorr(res, "media");
  ok(res.surface.label === "积极" && res.surface.sign === 1 && res.surface.score === 100, "表面情感为积极 +100", res.surface);
  ok(m.length === 1 && m[0].applied === true && m[0].points >= 1 && m[0].direction === 1,
    "财联社(+0.10) 文风修正方向+1 且生效", m);
  ok(res.final.score === 98, "R=98 → 最终 +98", res.final);
}

/* ---------------- h. synced 覆盖层 ---------------- */
section("h. synced 覆盖层按 name 覆盖且不抹掉种子属性");
{
  DB.authorDbSynced.records.push({ name: "临时测试作者", biasCoef: 0.4, sampleCount: 25, source: "synced" });
  DB.mediaDbSynced.records.push({ name: "财联社", biasCoef: -0.5, sampleCount: 10, source: "synced" });
  const m = AZ.lookupMedia("财联社");
  ok(m.biasCoef === -0.5 && m.province === "上海" && (m.categories || []).indexOf("nationwide") >= 0,
    "synced 覆盖 biasCoef，保留种子 province/categories", m);
  const a = AZ.lookupAuthor("临时测试作者");
  ok(a && a.biasCoef === 0.4, "synced 作者记录可查询", a);
  /* 样本阻尼：sampleCount=10 → effectiveCoef = -0.5 * 10/50 = -0.1 → 2 分，负向 */
  const negRes = AZ.analyze(TP.parse(NEG_TEXT, { media: "财联社" }));
  const mm = findCorr(negRes, "media")[0];
  ok(mm && mm.applied === true && mm.direction === -1 && mm.points === 2,
    "synced 负向文风在负面文本生效（阻尼后 2 分）", mm);
}

/* ---------------- c. 地方保护（门控） ---------------- */
section("c. 负面文本 + 格隆汇(南方系,深圳) + 比亚迪(深圳) → 地方保护方向不符不生效");
{
  const article = {
    text: NEG_TEXT, media: "格隆汇", author: null,
    companies: [{ name: "比亚迪", province: "广东", city: "深圳", industry: "C", isSOE: false }],
    interviewees: []
  };
  const res = AZ.analyze(article);
  ok(res.surface.sign === -1, "表面情感为消极", res.surface);
  const local = findCorr(res, "local");
  ok(local.length === 1 && local[0].points === 12 && local[0].direction === 1 && local[0].applied === false,
    "地方保护 12 分方向+1 未生效（门控）", local);
  ok(res.reliability.value === 100, "未生效修正不扣分，R=100", res.reliability);
}

/* ---------------- d. 行业竞争 ---------------- */
section("d. 负面文本 + 东方财富(J) + 招商银行(J) → 行业竞争生效");
{
  const article = {
    text: NEG_TEXT, media: "东方财富", author: null,
    companies: [{ name: "招商银行", province: "广东", city: "深圳", industry: "J", isSOE: true }],
    interviewees: []
  };
  const res = AZ.analyze(article);
  const comp = findCorr(res, "competition");
  ok(comp.length === 1 && comp[0].points === 8 && comp[0].direction === -1 && comp[0].applied === true,
    "行业竞争 -8 生效（负面文本方向一致）", comp);
  ok(!findCorr(res, "local").length, "全国性媒体不触发地方保护");
  ok(res.reliability.value === 92, "R=92", res.reliability);
  /* 方向性：消极文本(S=-100) 可靠性降低后仍为负、且绝对值变小（往中性0收缩，不翻正、不被抹平） */
  ok(res.surface.score === -100 && res.final.score === -92 && res.final.score < 0 && Math.abs(res.final.score) < 100,
    "消极新闻可靠性下降→趋向中性而非翻正（-100×92/100=-92）", res.final);
}

/* ---------------- e. Benford ---------------- */
section("e. Benford：正常数字 vs 8/9 集中编造数字");
{
  const text1 = "数字样本：1234亿元，1567万吨，1892万台，1456亿元，1789万吨，1324万台，1653亿元，1398万吨，1432万台，1765亿元，1102万吨，1210万台，2345亿元，2678万吨，2981万台，2456亿元，2789万吨，2314万台，2653亿元，3456万吨，3678万台，3981亿元，3452万吨，3789万台，4567亿元，4789万吨，4321万台，4653亿元，5678万吨，5345万台，5892亿元，6789万吨，6453万台，6123亿元，7890万吨，7654万台，8901亿元，8567万吨，9123万台，9345亿元。";
  const text2 = "数字样本：8876亿元，8765万吨，8989万台，8678亿元，8456万吨，8234万台，8890亿元，8761万吨，8543万台，8321亿元，8123万吨，8672万台，8987亿元，8345万吨，8567万台，8234亿元，8789万吨，8456万台，8123亿元，8672万吨，9876亿元，9765万吨，9989万台，9678亿元，9456万吨，9234万台，9890亿元，9761万吨，9543万台，9321亿元，9123万吨，9672万台，9987亿元，9345万吨，9567万台，9234亿元，9789万吨，9456万台，9123亿元，9672万吨。";
  const n1 = AZ.cleanNumbers(text1), n2 = AZ.cleanNumbers(text2);
  const b1 = AZ.benfordAnomaly(n1), b2 = AZ.benfordAnomaly(n2);
  ok(n1.length === 40 && n2.length === 40, "两组各 40 个数字", [n1.length, n2.length]);
  ok(b1.usable && b2.usable && b2.ab > b1.ab && b2.points > b1.points,
    "8/9 集中组异常度/扣分更高", { b1, b2 });
}

/* ---------------- f. 作者资历默认文风 ---------------- */
section("f. 作者资历 ≥10 年且无历史 → 默认 +0.2 文风");
{
  DB.authorDbSynced.records.push({ name: "资深张三", seniorityYears: 12, biasCoef: null, sampleCount: null, source: "synced" });
  const res = AZ.analyze(TP.parse(POS_TEXT, { author: "记者 资深张三" }));
  const a = findCorr(res, "author");
  ok(a.length === 1 && a[0].points === 3 && a[0].direction === 1 && a[0].applied === true,
    "作者默认乐观文风 +3 生效（正面文本）", a);
  ok(res.reliability.value === 97 && res.final.score === 97, "R=97 → 最终 +97", res.reliability);
}

/* ---------------- i. 中性兜底与错误路径 ---------------- */
section("i. 中性文本兜底与错误路径");
{
  const neutral = AZ.analyze(TP.parse("本公司今日召开例行会议。"));
  ok(neutral.surface.score === 0 && neutral.surface.label === "中性" && neutral.surface.sign === 0,
    "无情感词 → 0 分中性", neutral.surface);
  ok(neutral.reliability.value === 100 && neutral.final.score === 0,
    "无修正 R=100、最终 0", neutral.final);
  ok(neutral.final.text.indexOf("0 × 100 / 100 = 0") >= 0, "公式文本", neutral.final.text);
  ok(!!AZ.analyze({}).error, "空输入返回 error");
  ok(AZ.classifyRelation("J", "J") === "competition" &&
     AZ.classifyRelation("B", "C") === "supplyChain" &&
     AZ.classifyRelation("I", "C") === "cooperation" &&
     AZ.classifyRelation("S", "C") === null, "行业关系分类矩阵");
}

/* ---------------- 汇总 ---------------- */
console.log("\n==============================");
console.log("通过 " + pass + " / " + (pass + fail));
if (fail) { console.error("存在失败用例"); process.exit(1); }
console.log("全部通过 ✓");
