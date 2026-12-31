/* tools/test_review_queue.mjs — 待审公司队列单测（Node 内存兜底，无需浏览器）
   运行：node tools/test_review_queue.mjs
   覆盖：heuristic 入队/db 不入队、去重累计、hosts/samples、list 排序、remove、clear、导出骨架 */
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const D = "../addin/data/", S = "../addin/scripts/";

["regions", "lexicon", "industry", "media_db", "company_db", "author_db", "media_db.synced", "author_db.synced"]
  .forEach((f) => require(D + f + ".js"));
const AZ = require(S + "analyzer.js");
const TP = require(S + "text-parser.js");
const RQ = require(S + "review-queue.js");

let pass = 0, fail = 0;
function ok(cond, label, extra) {
  if (cond) { pass++; console.log("  PASS " + label); }
  else { fail++; console.error("  FAIL " + label + (extra !== undefined ? "  → " + JSON.stringify(extra) : "")); }
}

(async () => {
  await RQ.clear();

  /* 解析含库内(比亚迪/赛力斯)与兜底(恩捷股份)的文本 */
  const data = AZ.analyze(TP.parse("恩捷股份发布财报，赛力斯集团扩产，比亚迪稳健。"));
  const srcMap = {};
  data.collected.companies.forEach((c) => { srcMap[c.name] = c.source; });
  ok(srcMap["比亚迪"] === "db" && srcMap["赛力斯"] === "db", "库内公司标记 source=db", srcMap);
  ok(srcMap["恩捷股份"] === "heuristic", "兜底公司标记 source=heuristic", srcMap);

  /* 收集两次：db 公司不入队，heuristic 去重累计 */
  await RQ.collect(data.collected.companies, "cls.cn", "标题A");
  await RQ.collect(data.collected.companies, "stcn.com");
  let list = await RQ.list();
  ok(list.length === 1 && list[0].name === "恩捷股份", "仅 heuristic 公司入队", list.map((e) => e.name));
  ok(list[0].count === 2, "同名去重累计出现次数", list[0]);
  ok(list[0].hosts.length === 2 && list[0].hosts.indexOf("cls.cn") >= 0 && list[0].hosts.indexOf("stcn.com") >= 0,
    "记录多来源站点", list[0].hosts);
  ok(list[0].samples.indexOf("标题A") >= 0, "记录上下文样本", list[0].samples);

  /* 导出骨架：可粘贴的 company_db 条目格式 */
  const skel = RQ.toDbSkeleton(list);
  ok(/name:\s*"恩捷股份"/.test(skel) && /aliases:\s*\[\]/.test(skel) && /出现 2 次/.test(skel),
    "导出骨架含名称/占位字段/次数注释", skel);

  /* remove 单项 */
  await RQ.remove(["恩捷股份"]);
  ok((await RQ.list()).length === 0, "remove 移除指定项");

  /* 再入队后 clear 清空 */
  await RQ.collect(data.collected.companies, "yicai.com");
  ok((await RQ.list()).length === 1, "clear 前有数据");
  await RQ.clear();
  ok((await RQ.list()).length === 0, "clear 清空队列");

  console.log("\n==============================");
  console.log("通过 " + pass + " / " + (pass + fail));
  if (fail) { console.error("存在失败用例"); process.exit(1); }
  console.log("全部通过 ✓");
})();
