#!/usr/bin/env node
/* tools/sync_mysql.mjs — 从 MySQL 拉取媒体/作者历史情感统计，生成 addin/data/{author_db,media_db}.synced.js
   用法：
     node tools/sync_mysql.mjs                       # 探测 + 统计 + 生成 synced 文件
     node tools/sync_mysql.mjs --dry-run             # 同上，但不写 synced 文件（探测明细仍写入 sync_report.log）
     node tools/sync_mysql.mjs --offline             # 无需 MySQL：用合成数据演练完整管线（验证逻辑用）
     node tools/sync_mysql.mjs --config <path>       # 指定凭据文件（默认 tools/sync_config.json）
     node tools/sync_mysql.mjs --limit 10000         # 词典回退模式最多采样的正文条数
     node tools/sync_mysql.mjs --out <dir>           # 指定输出目录（默认 ../addin/data）
   流程：
     1) 探测：单条查询拉取 information_schema 全部表/列，按表名关键词与列分类打分。
        实测 media 库为「媒体_栏目」预聚合统计表：poscount/negcount/defcount/ambcount（四类词计数）、
        exclamation/question/quotation_count（标点计数），无正文列；媒体身份取自表名前缀。
     2) 统计（按可用性优先）：
        a) poscount+negcount 列 → SQL 直接聚合 (pos-neg)/(pos+neg)；
        b) sentiment 列 → 探测值域归一化到 [-1,1] 后聚合；
        c) content 列 → 抽 --limit 条正文，复用扩展词表本地计算。
        媒体组 = 表名前缀（每表聚合一次）；作者组按 author 列 GROUP BY（作者 COUNT≥20、媒体 COUNT≥10）。
     3) 系数：biasCoef = clamp((avg - grandMean) / max(std, 0.15), -1, 1)，多来源加权合并。
     4) 生成：UMD 外壳 synced 文件（仅 name/biasCoef/sampleCount/source 字段，避免覆盖手写种子的
        地域/行业等属性），写临时文件经 node --check 校验后替换。 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const HERE = path.dirname(fileURLToPath(import.meta.url));
const ADDIN_DATA = path.resolve(HERE, "..", "addin", "data");
const REPORT = path.join(HERE, "sync_report.log");

/* 复用扩展数据与引擎（词表 → 正则，仅词典回退路径使用） */
require(path.join(ADDIN_DATA, "lexicon.js"));
const SCR_DIR = path.resolve(HERE, "..", "addin", "scripts");
const AZ = require(path.join(SCR_DIR, "analyzer.js"));
const RX = AZ.RX;

/* ---------------- 参数 ---------------- */
const args = process.argv.slice(2);
function argVal(flag, def) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] && !args[i + 1].startsWith("--") ? args[i + 1] : def;
}
const CONFIG_PATH = path.resolve(argVal("--config", path.join(HERE, "sync_config.json")));
const OUT_DIR = path.resolve(argVal("--out", ADDIN_DATA));
const OUT_IS_DEFAULT = !args.includes("--out");
const DRY_RUN = args.includes("--dry-run");
const OFFLINE = args.includes("--offline");
const LIMIT = parseInt(argVal("--limit", "10000"), 10) || 10000;
const AUTHOR_MIN = 20;   /* 作者最少篇数 */
const MEDIA_MIN = 10;    /* 媒体最少篇数 */

/* ---------------- 日志 ---------------- */
const logLines = [];
function log(msg) {
  const line = "[" + new Date().toISOString() + "] " + msg;
  console.log(line);
  logLines.push(line);
}
function flushReport() {
  fs.appendFileSync(REPORT, logLines.join("\n") + "\n", "utf8");
}

function clamp(x, lo, hi) { return Math.max(lo, Math.min(hi, x)); }
function round4(x) { return Math.round(x * 10000) / 10000; }

/* ---------------- 1. Schema 探测 ---------------- */
const TABLE_KEYWORDS = [
  [/news|article|content|report|story|资讯|新闻|文章|快讯|报道|正文|财经|股市|证券|金融|要闻/i, 4],
  [/stat|log|comment|tag|user|admin|config|统计|日志|评论|标签|用户|配置|收藏|点赞|导航/i, -6]
];

function classifyColumn(name, dataType) {
  const n = String(name || "").toLowerCase();
  const t = String(dataType || "").toLowerCase();
  const isText = /text|char|blob/.test(t);
  if (/^(id|pid|fid|cid|aid|nid|uuid)$/.test(n)) return { key: "id", score: 1 };
  /* 实测 media 库：poscount/negcount/defcount/ambcount + 标点计数（预聚合统计列） */
  if (/^(poscount|pos_count|pos|positive|positive_count)$/.test(n)) return { key: "poscount", score: 6 };
  if (/^(negcount|neg_count|neg|negative|negative_count)$/.test(n)) return { key: "negcount", score: 6 };
  if (/(defcount|def_count|definite|absolute_count|绝对|肯定词)/.test(n)) return { key: "defcount", score: 4 };
  if (/(ambcount|amb_count|ambig|vague_count|模糊|不确定)/.test(n)) return { key: "ambcount", score: 4 };
  if (/(exclamation|question|quotation|感叹|问号|引号)/.test(n)) return { key: "punct", score: 3 };
  if (/^(word_count|wordcount|digit_count|字数|数字数)/.test(n)) return { key: "count", score: 2 };
  if (/(company|org|firm|corp|公司|企业|机构)/.test(n)) return { key: "company", score: 3 };
  if (/(content|body|sentence|^text$|detail|context|digest|summary|全文|正文|内容|文章)/.test(n)) {
    if (!isText) return null;
    return { key: "content", score: /(text|blob)/.test(t) ? 10 : 6 };
  }
  if (/(title|headline|subject|标题|题目)/.test(n)) return { key: "title", score: 3 };
  if (/(author|reporter|editor|journalist|writer|source_name|作者|记者|编辑|撰稿)/.test(n)) return { key: "author", score: 6 };
  if (/(media|source|website|newspaper|portal|media_name|媒体|来源|机构|网站)/.test(n)) return { key: "media", score: 4 };
  if (/(publish_time|pub_time|create_time|ctime|pubdate|^time$|^date$|时间|日期|发布)/.test(n)) return { key: "time", score: 4 };
  if (/(sentiment|emotion|polarity|^score$|情感|情绪|倾向)/.test(n)) return { key: "sentiment", score: 6 };
  return null;
}

/* 单条查询拉取全部表/列，JS 内分组打分（避免逐表查询：424 张表一次往返） */
async function probe(conn, dbName) {
  const [rows] = await conn.query(
    "SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM information_schema.COLUMNS " +
    "WHERE TABLE_SCHEMA = ? ORDER BY TABLE_NAME, ORDINAL_POSITION", [dbName]);
  const byTable = new Map();
  for (const r of rows) {
    if (!byTable.has(r.TABLE_NAME)) byTable.set(r.TABLE_NAME, []);
    byTable.get(r.TABLE_NAME).push(r);
  }
  const candidates = [];
  for (const [table, cols] of byTable) {
    let score = 0;
    for (const kw of TABLE_KEYWORDS) if (kw[0].test(table)) score += kw[1];
    const found = {};
    for (const c of cols) {
      const cls = classifyColumn(c.COLUMN_NAME, c.DATA_TYPE);
      if (cls) {
        score += cls.score;
        if (!found[cls.key]) found[cls.key] = c.COLUMN_NAME;
      }
    }
    /* 情感来源：pos+neg 计数对 > sentiment 列 > 正文列 */
    const hasCounts = !!found.poscount && !!found.negcount;
    const usable = (hasCounts || found.sentiment || found.content) && score >= 15;
    const fallback = found.content && score >= 8 && score < 15;
    if (usable || fallback) {
      /* 媒体身份 = 表名前缀（如「财联社_股市」→ 财联社） */
      candidates.push({ table, score, cols: found, mediaName: String(table).split("_")[0] || table, fallback });
    } else if (score >= 15) {
      log("  [probe:无情感来源] " + dbName + "." + table + " 得分 " + score + " 映射=" + JSON.stringify(found));
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  log("  [probe] " + dbName + ": 表 " + byTable.size + " 张，可用 " + candidates.length + " 张" +
    (candidates.length ? "，最高分 " + candidates[0].score + "（" + candidates[0].table + "）" : ""));
  return candidates;
}

/* ---------------- 2. 统计 ---------------- */
/* 词典回退：单篇情感 = (pos-neg)/(pos+neg)，无词为 0 */
function sentimentOf(text) {
  const pos = RX.positive ? (text.match(RX.positive) || []).length : 0;
  const neg = RX.negative ? (text.match(RX.negative) || []).length : 0;
  return pos + neg === 0 ? 0 : (pos - neg) / (pos + neg);
}

const AUTHOR_TOKEN_STOP = new Set([
  "记者", "编辑", "责编", "作者", "撰稿", "见习", "实习", "特约", "报道", "综合", "文", "图", "等", "来源"
]);
/* 剥离职务/机构前缀后提取 2-4 汉字人名（author 列实测混有标题/机构名/长文本） */
function cleanAuthorName(raw) {
  const s = String(raw || "");
  const tokens = s.split(/[，,、;；\s/|·]+/).filter(Boolean);
  for (const t of tokens) {
    let tt = t.replace(/[（）()]/g, "").trim();
    tt = tt.replace(/^(本报|通讯员|见习记者|实习记者|特约记者|记者|编辑|责编|撰稿)+/, "");
    if (!/^[一-龥]{2,4}$/.test(tt)) continue;
    if (AUTHOR_TOKEN_STOP.has(tt)) continue;
    if (/新闻|日报|时报|证券|银行|基金|保险|网$|报$|社$/.test(tt)) continue;
    return tt; /* 取第一个有效名字 */
  }
  return null;
}
function splitAuthors(raw) {
  if (!raw) return [];
  const out = [];
  for (const t of String(raw).split(/[，,、;；\s/|·]+/).filter(Boolean)) {
    const nm = cleanAuthorName(t);
    if (nm) out.push(nm);
  }
  return out;
}

function addGroup(map, name, s) {
  if (!name) return;
  let g = map.get(name);
  if (!g) { g = { n: 0, sum: 0, sumsq: 0 }; map.set(name, g); }
  g.n += 1; g.sum += s; g.sumsq += s * s;
}
function groupsOf(map) {
  const out = [];
  for (const [name, g] of map) {
    const avg = g.sum / g.n;
    out.push({ name, avg, std: Math.sqrt(Math.max(0, g.sumsq / g.n - avg * avg)), n: g.n });
  }
  return out;
}

/* 数值列是否可作情感刻度归一化到 [-1,1]；不可用返回 null */
async function detectSentimentScale(conn, table, col) {
  const [rows] = await conn.query(
    "SELECT `" + col + "` AS v FROM `" + table + "` WHERE `" + col + "` IS NOT NULL AND `" + col + "` REGEXP '^-?[0-9.]+$' LIMIT 2000");
  if (rows.length < 100) return null;
  let mn = Infinity, mx = -Infinity;
  for (const r of rows) {
    const v = parseFloat(r.v);
    if (v < mn) mn = v;
    if (v > mx) mx = v;
  }
  if (mn >= 0 && mx <= 1) return { scale: 2, shift: -1 };   /* [0,1] → 2v-1 */
  if (mn >= -1.1 && mx <= 1.1) return { scale: 1, shift: 0 }; /* 已是 [-1,1] */
  if (mn >= -101 && mx <= 101) return { scale: 1 / 100, shift: 0 };
  if (mn >= -11 && mx <= 11) return { scale: 1 / 10, shift: 0 };
  if (mn >= -6 && mx <= 6) return { scale: 1 / 5, shift: 0 };
  return null;
}

/* pos/neg 计数对：文章级 SQL 聚合由 collectFromTable 构建（id=文章 id 先 GROUP BY） */

/* 按表聚合：先文章级汇总（实测 id=句子行 id；文章键 = title+publish_time，句子行 GROUP BY 展开），
   再按作者分组；媒体 = 表名前缀（整表一个组） */
async function collectFromTable(conn, table, cand, extra) {
  const groups = { authors: [], medias: [] };
  let grp = "";
  if (cand.cols.title && cand.cols.time) grp = " GROUP BY `" + cand.cols.title + "`, `" + cand.cols.time + "`";
  else if (cand.cols.title) grp = " GROUP BY `" + cand.cols.title + "`";
  /* sAgg：与 GROUP BY 配套的聚合表达式；sRaw：无法分组时逐行表达式 */
  let sAgg, sRaw, filter;

  if (cand.cols.poscount && cand.cols.negcount) {
    const p = "`" + cand.cols.poscount + "`", n = "`" + cand.cols.negcount + "`";
    filter = " WHERE " + p + " >= 0 AND " + n + " >= 0";
    sAgg = "CASE WHEN SUM(" + p + ") + SUM(" + n + ") = 0 THEN 0 " +
      "ELSE (SUM(" + p + ") - SUM(" + n + ")) / (SUM(" + p + ") + SUM(" + n + ")) END";
    sRaw = "CASE WHEN " + p + " + " + n + " = 0 THEN 0 ELSE (" + p + " - " + n + ") / (" + p + " + " + n + ") END";
  } else if (cand.cols.sentiment) {
    const spec = extra.spec, col = "`" + cand.cols.sentiment + "`";
    filter = " WHERE " + col + " IS NOT NULL AND " + col + " REGEXP '^-?[0-9.]+$'";
    sAgg = "AVG(" + col + ") * " + spec.scale + " + (" + spec.shift + ")";
    sRaw = col + " * " + spec.scale + " + (" + spec.shift + ")";
  } else {
    return null; /* content 词典回退在 collectByLexicon 中处理 */
  }
  const sExpr = grp ? sAgg : sRaw;

  /* 媒体（整表文章级聚合） */
  const mInner = "SELECT " + sExpr + " AS s FROM `" + table + "`" + filter + grp;
  const [mrows] = await conn.query(
    "SELECT COUNT(*) AS cnt, AVG(art.s) AS avg_s, STDDEV(art.s) AS std_s FROM (" + mInner + ") art");
  const mr = mrows[0];
  if (mr && mr.cnt > 0) {
    groups.medias.push({
      name: cand.mediaName, n: mr.cnt,
      avg: parseFloat(mr.avg_s) || 0, std: parseFloat(mr.std_s) || 0
    });
  }

  /* 作者（文章级：MIN(author) 取文章作者；清洗在 processSource 合并前进行） */
  if (cand.cols.author) {
    const aCol = "`" + cand.cols.author + "`";
    const aInner = "SELECT MIN(" + aCol + ") AS author, " + sExpr + " AS s FROM `" + table + "`" + filter +
      " AND " + aCol + " IS NOT NULL AND " + aCol + " != ''" + grp;
    const [arows] = await conn.query(
      "SELECT art.author AS name, COUNT(*) AS cnt, AVG(art.s) AS avg_s, STDDEV(art.s) AS std_s " +
      "FROM (" + aInner + ") art GROUP BY art.author ORDER BY cnt DESC LIMIT 20000");
    for (const r of arows) {
      groups.authors.push({
        name: r.name, n: r.cnt,
        avg: parseFloat(r.avg_s) || 0, std: parseFloat(r.std_s) || 0
      });
    }
  }
  return groups;
}

async function collectByLexicon(conn, table, cand, limit) {
  const cols = cand.cols;
  const sels = ["`" + cols.content + "` AS content"];
  if (cols.author) sels.push("`" + cols.author + "` AS author");
  const [rows] = await conn.query(
    "SELECT " + sels.join(", ") + " FROM `" + table + "` WHERE `" + cols.content + "` IS NOT NULL AND `" + cols.content + "` != '' LIMIT " + limit);
  const author = new Map(), media = new Map();
  const vals = [];
  for (const r of rows) {
    const s = sentimentOf(String(r.content));
    vals.push(s);
    for (const a of splitAuthors(r.author)) addGroup(author, a, s);
  }
  /* 词典回退下媒体情感 = 整表均值/方差（逐行计算） */
  if (vals.length) {
    const m = vals.reduce((a, b) => a + b, 0) / vals.length;
    const varr = vals.reduce((a, b) => a + (b - m) * (b - m), 0) / vals.length;
    media.set(cand.mediaName, { n: vals.length, sum: m * vals.length, sumsq: (varr + m * m) * vals.length });
  }
  return { authors: groupsOf(author), medias: groupsOf(media) };
}

/* 多来源合并：按 name 加权合并 n/sum/sumsq */
function mergeInto(pool, groups) {
  for (const g of groups) {
    const e = pool.get(g.name);
    if (!e) {
      pool.set(g.name, { name: g.name, n: g.n, sum: g.avg * g.n, sumsq: (g.std * g.std + g.avg * g.avg) * g.n });
    } else {
      e.n += g.n; e.sum += g.avg * g.n; e.sumsq += (g.std * g.std + g.avg * g.avg) * g.n;
    }
  }
}

function finalize(pool, grandMean, minN) {
  const out = [];
  for (const e of pool.values()) {
    if (e.n < minN) continue;
    const avg = e.sum / e.n;
    const std = Math.sqrt(Math.max(0, e.sumsq / e.n - avg * avg));
    out.push({
      name: e.name,
      biasCoef: round4(clamp((avg - grandMean) / Math.max(std, 0.15), -1, 1)),
      sampleCount: e.n,
      source: "synced"
    });
  }
  out.sort((a, b) => Math.abs(b.biasCoef) - Math.abs(a.biasCoef));
  return out;
}

/* ---------------- 3. 生成 synced 文件 ---------------- */
function safeJson(obj) {
  var json = JSON.stringify(obj).replace(/</g, "\\u003c");
  /* U+2028/U+2029 在旧 JS 引擎中被当作换行符，需转义（用码点构造避免源文件里出现真实字符） */
  var LS = String.fromCharCode(0x2028), PS = String.fromCharCode(0x2029);
  return json.split(LS).join("\\u2028").split(PS).join("\\u2029");
}

function makeSyncedFile(key, records, note) {
  return "/* addin/data/" + key + ".js — 由 tools/sync_mysql.mjs 生成（覆盖层：按 name 优先覆盖手写种子）\n" +
    "   生成时间：" + new Date().toISOString() + "（本地 " + new Date().toString() + "）\n" +
    "   来源：" + note + "\n" +
    "   记录数：" + records.length + " 条（作者 COUNT>=" + AUTHOR_MIN + "、媒体 COUNT>=" + MEDIA_MIN + "）\n" +
    "   规则：仅含 name/biasCoef/sampleCount/source 字段；不覆盖种子库中的地域/行业/categories 等属性。 */\n" +
    "(function (root, factory) {\n" +
    "  var data = factory();\n" +
    "  if (typeof module !== \"undefined\" && module.exports) { module.exports = data; }\n" +
    "  root.__FIN_DATA__ = root.__FIN_DATA__ || {};\n" +
    "  root.__FIN_DATA__." + key + " = data;\n" +
    "})(typeof globalThis !== \"undefined\" ? globalThis : this, function () {\n" +
    '  "use strict";\n' +
    "  return { records: " + safeJson(records) + " };\n" +
    "});\n";
}

function writeVerified(file, content) {
  const tmp = file.replace(/\.js$/, ".tmp.js");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(tmp, content, "utf8");
  try {
    execFileSync(process.execPath, ["--check", tmp], { stdio: "pipe" });
  } catch (e) {
    fs.unlinkSync(tmp);
    throw new Error("生成文件语法校验失败（未替换原文件）: " + (e.stderr ? e.stderr.toString() : e.message));
  }
  fs.renameSync(tmp, file);
}

/* ---------------- 4. 数据源 ---------------- */
const CONN_ERR_CODES = new Set([
  "ECONNRESET", "EPIPE", "ETIMEDOUT", "ECONNREFUSED", "ENOTFOUND",
  "PROTOCOL_CONNECTION_LOST", "PROTOCOL_SEQUENCE_TIMEOUT", "ER_CON_COUNT_ERROR"
]);
function isConnError(e) { return !!(e && CONN_ERR_CODES.has(e.code)); }

async function processSource(cfg, mysql) {
  log("连接 " + cfg.name + "@" + cfg.host + ":" + cfg.port + "/" + cfg.database + " ...");
  const connCfg = {
    host: cfg.host, port: cfg.port, user: cfg.user, password: cfg.password,
    database: cfg.database, charset: cfg.charset || "utf8", connectTimeout: 15000,
    enableKeepAlive: true, keepAliveInitialDelay: 10000
  };
  let conn = null;
  try {
    conn = await mysql.createConnection(connCfg);
    let candidates;
    try {
      candidates = await probe(conn, cfg.database);
    } catch (e) {
      if (!isConnError(e)) throw e;
      log("  [warn] 探测时连接中断，重连后重试一次");
      await conn.end().catch(() => {});
      conn = await mysql.createConnection(connCfg);
      candidates = await probe(conn, cfg.database);
    }
    if (!candidates.length) {
      log("  [skip] " + cfg.name + ": 未找到候选表");
      return null;
    }

    /* 逐表聚合（每张表 2 条统计查询）；断线时重连并重试该表一次，仍失败则跳过继续 */
    let nTables = 0, nArticles = 0;
    const authorAll = new Map(), mediaAll = new Map();
    for (const cand of candidates) {
      let mode = "pos/neg 计数对";
      const collect = async () => {
        if (cand.cols.poscount && cand.cols.negcount) return await collectFromTable(conn, cand.table, cand, null);
        if (cand.cols.sentiment) {
          const spec = await detectSentimentScale(conn, cand.table, cand.cols.sentiment);
          if (!spec) { log("  [warn] " + cand.table + " sentiment 列刻度无法判断，跳过"); return null; }
          mode = "sentiment 列（scale=" + spec.scale + "）";
          return await collectFromTable(conn, cand.table, cand, { spec });
        }
        mode = "词典计算（采样 " + LIMIT + "）";
        return await collectByLexicon(conn, cand.table, cand, LIMIT);
      };
      let groups = null;
      try {
        groups = await collect();
      } catch (e) {
        if (!isConnError(e)) {
          log("  [skip] " + cand.table + " 查询失败: " + (e.code || e.message));
          continue;
        }
        log("  [warn] 连接中断（" + (e.code || e.message) + "），重连并重试 " + cand.table);
        try { await conn.end(); } catch (_) { /* 忽略 */ }
        conn = await mysql.createConnection(connCfg);
        try {
          groups = await collect();
        } catch (e2) {
          log("  [skip] " + cand.table + " 重试仍失败: " + (e2.code || e2.message));
          continue;
        }
      }
      if (!groups) continue;
      for (const g of groups.authors) {
        const clean = cleanAuthorName(g.name);
        if (!clean) continue; /* 标题/机构名/长文本等非人名丢弃 */
        const e = authorAll.get(clean) || { n: 0, sum: 0, sumsq: 0 };
        e.n += g.n; e.sum += g.avg * g.n; e.sumsq += (g.std * g.std + g.avg * g.avg) * g.n;
        authorAll.set(clean, e);
      }
      for (const g of groups.medias) {
        const e = mediaAll.get(g.name) || { n: 0, sum: 0, sumsq: 0 };
        e.n += g.n; e.sum += g.avg * g.n; e.sumsq += (g.std * g.std + g.avg * g.avg) * g.n;
        mediaAll.set(g.name, e);
      }
      nTables++;
      for (const g of groups.medias) nArticles += g.n;
      if (nTables % 50 === 0) log("  [progress] " + cfg.name + ": 已聚合 " + nTables + "/" + candidates.length + " 张表（" + mode + "）");
    }
    const authors = groupsOf(authorAll), medias = groupsOf(mediaAll);
    log("  [done] " + cfg.name + ": 聚合 " + nTables + " 张表（约 " + nArticles + " 篇文章）；作者组 " + authors.length + "、媒体组 " + medias.length);
    return {
      label: cfg.name + "@" + cfg.host + ":" + cfg.port + "." + cfg.database + "（" + nTables + " 张表）",
      authors, medias
    };
  } catch (e) {
    log("  [fail] " + cfg.name + " 连接/查询失败: " + (e.code || "") + " " + (e.message || e));
    return null;
  } finally {
    if (conn) { try { await conn.end(); } catch (_) { /* 忽略 */ } }
  }
}

/* --offline：合成数据演练完整管线（无需 MySQL，验证 merge/coef/文件生成逻辑） */
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function offlineSource() {
  const rnd = mulberry32(20261017);
  const authors = [], medias = [];
  for (let i = 0; i < 45; i++) {
    const n = 20 + Math.floor(rnd() * 180);
    authors.push({ name: "记者" + i + "号", avg: (rnd() - 0.45) * 0.6, std: 0.1 + rnd() * 0.3, n });
  }
  for (let i = 0; i < 25; i++) {
    const n = 10 + Math.floor(rnd() * 150);
    medias.push({ name: "测试媒体" + i + "号", avg: (rnd() - 0.5) * 0.5, std: 0.1 + rnd() * 0.3, n });
  }
  return { label: "offline 合成数据（45 作者 / 25 媒体，伪随机）", authors, medias };
}

function preview(pool, minN, title) {
  console.log("\n—— " + title + "（样本数≥" + minN + "，按 |biasCoef| 前 20）——");
  const list = finalize(pool, 0, minN).slice(0, 20);
  if (!list.length) { console.log("  （无达标记录）"); return; }
  for (const r of list) {
    console.log("  " + r.name.padEnd(16) + " coef=" + String(r.biasCoef).padStart(6) + "  n=" + r.sampleCount);
  }
}

/* ---------------- 主流程 ---------------- */
async function main() {
  log("==== 同步开始 " + (DRY_RUN ? "（--dry-run 不写文件）" : "") + (OFFLINE ? "（--offline 合成数据）" : "") + " ====");
  const results = [];

  if (OFFLINE) {
    log("[offline] 跳过 MySQL，使用合成 schema 演练管线");
    results.push(offlineSource());
  } else {
    if (!fs.existsSync(CONFIG_PATH)) {
      console.error("配置文件不存在: " + CONFIG_PATH + "（可复制 sync_config.example.json 修改后使用 --config 指定）");
      process.exit(2);
    }
    let cfg;
    try { cfg = JSON.parse(fs.readFileSync(CONFIG_PATH, "utf8")); }
    catch (e) { console.error("配置文件解析失败: " + e.message); process.exit(2); }
    const sources = cfg.sources || [];
    if (!sources.length) { console.error("配置中 sources 为空"); process.exit(2); }
    const mysql = await import("mysql2/promise");
    for (const s of sources) {
      const r = await processSource(s, mysql);
      if (r) results.push(r);
    }
  }

  if (!results.length) {
    log("无可用数据源（全部连接失败或未找到候选表）——不生成文件。若服务器需要校园网/VPN，请在有网环境重试。");
    flushReport();
    process.exit(1);
  }

  /* 合并 → 全局均值 → 系数 */
  const authorPool = new Map(), mediaPool = new Map();
  for (const r of results) {
    mergeInto(authorPool, r.authors);
    mergeInto(mediaPool, r.medias);
  }
  function grandMeanOf(pool) {
    let n = 0, sum = 0;
    for (const e of pool.values()) { n += e.n; sum += e.sum; }
    return n ? sum / n : 0;
  }
  const authorGM = grandMeanOf(authorPool), mediaGM = grandMeanOf(mediaPool);
  log("合并来源 " + results.length + " 个；作者全局均值 " + round4(authorGM) + "，媒体全局均值 " + round4(mediaGM));

  preview(authorPool, AUTHOR_MIN, "作者文风（预览）");
  preview(mediaPool, MEDIA_MIN, "媒体文风（预览）");

  const authors = finalize(authorPool, authorGM, AUTHOR_MIN);
  const medias = finalize(mediaPool, mediaGM, MEDIA_MIN);
  log("达标记录：作者 " + authors.length + " 条、媒体 " + medias.length + " 条");

  if (DRY_RUN) {
    log("--dry-run：未写 synced 文件。确认预览合理后去掉该参数正式生成。");
    flushReport();
    return;
  }
  if (OFFLINE && OUT_IS_DEFAULT) {
    log("[offline] 合成数据不写入默认 addin/data（避免污染扩展数据）；如需演练写文件请加 --out <目录>。");
    flushReport();
    return;
  }

  const note = results.map((r) => r.label).join("；");
  const outA = path.join(OUT_DIR, "author_db.synced.js");
  const outM = path.join(OUT_DIR, "media_db.synced.js");
  writeVerified(outA, makeSyncedFile("authorDbSynced", authors, note));
  writeVerified(outM, makeSyncedFile("mediaDbSynced", medias, note));
  log("生成完成（已通过 node --check）: " + outA + "、 " + outM);
  flushReport();
}

main().catch((e) => {
  log("未捕获错误: " + (e && e.stack ? e.stack : e));
  flushReport();
  process.exit(1);
});
