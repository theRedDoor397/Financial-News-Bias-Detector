/* addin/popup/popup.js — 双模式分析 + 报告渲染
   模式A 当前页：先探测页面内桥（__FIN_SENT_ANALYZE__），无桥（白名单外/未注入）则按
      INJECT_FILES 动态注入后再调用 —— activeTab 授权下 MV3 保证单次 files 数组按序注入。
   模式B 粘贴文本：popup.html 已加载同一批数据/引擎文件，本地直接分析。
   注意：INJECT_FILES 顺序必须与 manifest.json content_scripts.js 保持一致。 */
"use strict";

/* 与 manifest.json 的 content_scripts.js 保持同步 */
const INJECT_FILES = [
  "data/regions.js",
  "data/lexicon.js",
  "data/industry.js",
  "data/media_db.js",
  "data/company_db.js",
  "data/author_db.js",
  "data/media_db.synced.js",
  "data/author_db.synced.js",
  "scripts/analyzer.js",
  "scripts/text-parser.js",
  "scripts/parser-generic.js",
  "scripts/parser-cls.js",
  "scripts/content.js"
];

/* ---------------- 当前页分析 ---------------- */
function getActiveTab() {
  return new Promise((resolve) => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => resolve(tabs[0]));
  });
}

function callPageAnalyzer(tabId) {
  return chrome.scripting.executeScript({
    target: { tabId },
    func: () => {
      try {
        if (typeof window.__FIN_SENT_ANALYZE__ === "function") return window.__FIN_SENT_ANALYZE__();
        return null;
      } catch (e) {
        return { error: String((e && e.message) || e) };
      }
    }
  });
}

async function runPageAnalysis() {
  const tab = await getActiveTab();
  if (!tab || tab.id == null) return { error: "未找到活动标签页" };
  if (!/^https?:/.test(tab.url || "")) return { error: "当前页不是网页（可能是浏览器内置页）" };

  let res = await callPageAnalyzer(tab.id);
  let result = res && res[0] && res[0].result;

  if (!result) {
    /* 无桥：动态注入同一批文件后重试 */
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: INJECT_FILES });
      res = await callPageAnalyzer(tab.id);
      result = res && res[0] && res[0].result;
    } catch (e) {
      return { error: "注入失败：" + String((e && e.message) || e) };
    }
    if (!result) return { error: "该页面无法分析（未提取到新闻内容）" };
  }
  return result;
}

/* ---------------- 粘贴文本分析 ---------------- */
function runTextAnalysis() {
  const text = document.getElementById("textInput").value;
  const meta = {
    media: document.getElementById("mediaInput").value.trim() || null,
    author: document.getElementById("authorInput").value.trim() || null
  };
  const TP = window.__FIN_TEXT_PARSER__;
  const AZ = window.__FIN_ANALYZER__;
  if (!TP || !AZ) return { error: "分析引擎未加载" };
  const article = TP.parse(text, meta);
  if (article.error) return article;
  return AZ.analyze(article);
}

/* ---------------- 报告渲染（六区块） ---------------- */
function escHtml(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
}

function render(root, data) {
  if (!data || data.error) {
    root.innerHTML = `<div class="placeholder">${escHtml((data && data.error) || "无结果")}</div>`;
    return;
  }
  const s = data.surface, rel = data.reliability, f = data.final, cs = data.collected;
  const cls = s.label === "积极" ? "pos" : (s.label === "消极" ? "neg" : "neu");
  const uni = data.corrections.filter((c) => c.kind === "univariate");
  const bi = data.corrections.filter((c) => c.kind === "bivariate");
  const corrItem = (c) => `<li class="corr ${c.applied ? "" : "muted"}">
      <span class="ptag">-${c.points}</span>
      <span class="creason">${escHtml(c.reason)}${c.applied ? "" : "（情感方向不符，未生效）"}</span>
    </li>`;
  const corrBlock = (title, list) => {
    const applied = list.filter((c) => c.applied).length;
    return `<div class="block"><h4>${title}（${applied}/${list.length} 生效）</h4>
      ${list.length ? `<ul class="corrs">${list.map(corrItem).join("")}</ul>` : '<div class="none">无</div>'}</div>`;
  };
  const companiesText = (cs.companies || []).slice(0, 6).map((c) => c.name + (c.province ? "[" + c.province + "]" : "")).join("、") || "—";
  const ivText = (cs.interviewees || []).slice(0, 6).map((iv) => iv.name + (iv.title ? "（" + iv.title + "）" : "")).join("、") || "—";

  root.innerHTML = `
    <div class="block surface">
      <div class="bigscore ${cls}">${s.score >= 0 ? "+" : ""}${s.score}</div>
      <div class="surfmeta">
        <span><span class="label ${cls}">${s.label}</span>（${s.score >= 0 ? "+" : ""}${s.score} 分）</span>
        <span>积极词 ${s.pos} · 消极词 ${s.neg} · 绝对词 ${s.abs} · 模糊词 ${s.vague}</span>
      </div>
    </div>
    <details class="block">
      <summary>采集信息</summary>
      <div class="kv">
        <div class="k">媒体</div><div class="v">${escHtml(cs.media || "—")}</div>
        <div class="k">作者</div><div class="v">${escHtml(cs.author || "—")}</div>
        <div class="k">发布时间</div><div class="v">${escHtml(cs.publishTime || "—")}</div>
        <div class="k">涉及公司</div><div class="v">${escHtml(companiesText)}</div>
        <div class="k">受访者</div><div class="v">${escHtml(ivText)}</div>
        <div class="k">数字/标点</div><div class="v">数字 ${cs.stats.n} · 感叹号 ${cs.stats.exclam} · 问号 ${cs.stats.question} · 引号 ${cs.stats.quotePairs} 对</div>
        <div class="k">Benford</div><div class="v">异常度 ${cs.stats.benford.ab.toFixed(2)}${cs.stats.benford.usable ? "" : "（样本不足）"}</div>
      </div>
    </details>
    ${corrBlock("一元修正（媒体/作者文风·数据·标点·用词）", uni)}
    ${corrBlock("二元修正（地方保护·同乡·行业关联）", bi)}
    <div class="block">
      <h4>可靠性 R = ${rel.value}（累计修正 -${rel.totalPenalty}）</h4>
      <div class="bar"><div class="fill" style="width:${rel.value}%"></div></div>
      <div class="penalty">一元 -${rel.uniPenalty} / 二元 -${rel.biPenalty}</div>
    </div>
    <div class="block final">
      <div class="formula">${escHtml(f.text)}</div>
      <div class="verdict ${cls}">加权情感倾向 ${f.score >= 0 ? "+" : ""}${f.score} 分（-100 消极 ~ +100 积极）</div>
    </div>`;
}

/* ---------------- 事件绑定 ---------------- */
document.addEventListener("DOMContentLoaded", () => {
  const tabPage = document.getElementById("tabPage");
  const tabText = document.getElementById("tabText");
  const panelPage = document.getElementById("panelPage");
  const panelText = document.getElementById("panelText");

  function switchTab(page) {
    const isPage = page === "page";
    tabPage.classList.toggle("active", isPage);
    tabText.classList.toggle("active", !isPage);
    panelPage.classList.toggle("hidden", !isPage);
    panelText.classList.toggle("hidden", isPage);
  }
  tabPage.addEventListener("click", () => switchTab("page"));
  tabText.addEventListener("click", () => switchTab("text"));

  const btnPage = document.getElementById("analyzeBtn");
  const resultPage = document.getElementById("resultPage");
  btnPage.addEventListener("click", async () => {
    resultPage.innerHTML = '<div class="placeholder">分析中…</div>';
    const data = await runPageAnalysis();
    render(resultPage, data);
    await collectHeuristics(data);
  });

  const btnText = document.getElementById("analyzeTextBtn");
  const resultText = document.getElementById("resultText");
  btnText.addEventListener("click", async () => {
    resultText.innerHTML = '<div class="placeholder">分析中…</div>';
    const data = runTextAnalysis();
    render(resultText, data);
    await collectHeuristics(data, "（粘贴文本）");
  });

  initReviewPanel();
});

/* ---------------- 待审公司收集与面板 ---------------- */
async function collectHeuristics(data, hostOverride) {
  const RQ = window.__FIN_REVIEW_QUEUE__;
  if (!RQ || !data || data.error || !data.collected) return;
  const companies = data.collected.companies || [];
  if (!companies.some((c) => c.source === "heuristic")) return;
  const host = hostOverride || (data.collected.url ? safeHost(data.collected.url) : null) || "未知来源";
  const sample = data.collected.title || null;
  try { await RQ.collect(companies, host, sample); } catch (e) { /* ignore */ }
  await renderReviewPanel();
}

function safeHost(url) {
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch (e) { return null; }
}

function initReviewPanel() {
  const RQ = window.__FIN_REVIEW_QUEUE__;
  if (!RQ) return;
  const exportBtn = document.getElementById("reviewExportBtn");
  const clearBtn = document.getElementById("reviewClearBtn");
  const exportBox = document.getElementById("reviewExport");

  exportBtn.addEventListener("click", async () => {
    const entries = await RQ.list();
    if (!entries.length) { exportBox.value = "（暂无待审公司）"; }
    else { exportBox.value = RQ.toDbSkeleton(entries); }
    exportBox.classList.remove("hidden");
    exportBox.select();
    try { document.execCommand("copy"); } catch (e) { /* ignore */ }
  });

  clearBtn.addEventListener("click", async () => {
    await RQ.clear();
    exportBox.classList.add("hidden");
    exportBox.value = "";
    await renderReviewPanel();
  });

  renderReviewPanel();
}

async function renderReviewPanel() {
  const RQ = window.__FIN_REVIEW_QUEUE__;
  const listEl = document.getElementById("reviewList");
  const countEl = document.getElementById("reviewCount");
  if (!RQ || !listEl) return;
  const entries = await RQ.list();
  countEl.textContent = entries.length ? "（" + entries.length + "）" : "";
  if (!entries.length) {
    listEl.innerHTML = '<div class="none">暂无——分析非白名单公司后自动累积</div>';
    return;
  }
  listEl.innerHTML = entries.map((e) => `
    <div class="rqitem">
      <span class="rqname">${escHtml(e.name)}</span>
      <span class="rqmeta">${e.count} 次${e.hosts && e.hosts.length ? " · " + escHtml(e.hosts.slice(0, 2).join("、")) : ""}</span>
    </div>`).join("");
}
