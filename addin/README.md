# 财经新闻情感偏差检测（Chrome 扩展，MV3）

检测财经新闻的**可靠性**、潜在**情感偏差**与失真原因，输出按 `function.md` 第 4 节格式的加权报告：

```
加权情感倾向 = 表面情感分 S × 可靠性 R / 10000 = 百分比
```

## 安装

1. Chrome → `chrome://extensions/` → 开启“开发者模式”
2. “加载已解压的扩展程序” → 选择本 `addin/` 文件夹
3. 打开白名单财经新闻页（财联社/证券时报/21经济网/一财/每经/新浪财经/东方财富/华尔街见闻/澎湃等约 20 个站点），点击扩展图标 →「当前页分析」
4. 白名单之外的网页会通过 activeTab 动态注入分析（需为新闻正文页）；也可切换到「粘贴文本」直接分析正文

## 报告结构（popup 六区块）

1. **表面情感分 S**：`clamp(50 + 50×(积极词-消极词)/(总数), 0, 100)`，词数 <3 时向 50 阻尼；≥60 积极 / ≤40 消极
2. **采集信息**（折叠）：媒体/作者/时间/涉及公司/受访者/数字与标点/Benford 异常度
3. **一元修正**（上限 40 分）：媒体固有文风、作者长期文风、Benford 数据分布、标点（！？！引号）、绝对化词语、模糊词（**无条件 -10**）
4. **二元修正**（上限 30 分）：地方保护主义（媒体-公司）、同乡情怀（作者-公司）、行业竞争/合作/产业链上下游（媒体-公司）、受访者关联
5. **可靠性 R**：`max(5, 100 - Σ生效修正)`，进度条 + 一元/二元分项
6. **最终加权**：`S × R / 10000 = x%` 公式展示

**方向门控**：每条修正带有情感方向（乐观 +/悲观 -）。只有当修正方向与表面情感方向一致（或无条件）时才计入扣分；方向不符的条目灰显“未生效”。例如：南方系媒体对本地企业一贯吹捧，其发布的**负面**报道不受该偏差扣分。

## 架构

```
addin/
  manifest.json            MV3；content_scripts 按序注入全部数据+引擎（白名单 ~20 站点）
  data/                    内置数据库（UMD 包装，三种环境复用：content script / popup / Node）
    regions.js             地区/梯队/直辖市/南方系/大型站/城市→省
    lexicon.js             积极/消极/绝对化/模糊 四类词表
    industry.js            证监会 19 门类 + 产业链上下游边表 + 产业合作对
    media_db.js            媒体种子库（类别/地域/行业/手写 biasCoef）
    company_db.js          约 145 家 A 股公司（名称/别名/省市/行业/国企）
    author_db.js           作者种子库（主体由同步脚本填充）
    media_db.synced.js     同步脚本生成的覆盖层（按 name 优先覆盖 biasCoef/sampleCount）
    author_db.synced.js    同上；为空占位时不影响使用
  scripts/
    analyzer.js            分析引擎（纯函数）：词频→表面分→一元/二元修正→可靠性→加权
    text-parser.js         纯文本→article：公司识别、受访人物（职务+引语动词启发式）、数字
    review-queue.js        待审公司队列：收集兜底(source:heuristic)识别的新公司，导出 company_db 骨架
    parser-cls.js          财联社详情页选择器
    parser-generic.js      通用页面：JSON-LD → meta → 正文密度启发式（排除导航/广告/侧栏）
    content.js             路由 + 暴露 window.__FIN_SENT_ANALYZE__（兼容 v0.1 桥名）
  popup/                   双模式 UI：当前页分析 / 粘贴文本
```

- **数据不暴露给网页**：数据与引擎运行在 isolated world，页面脚本看不到。
- **synced 覆盖层规则**：按 `name` 优先于手写种子，仅覆盖 `biasCoef/sampleCount` 字段；引擎中实际生效系数为 `biasCoef × min(1, sampleCount/50)`（小样本阻尼）。
- 阈值集中在 `analyzer.js` 顶部 `CONF` 调参区。

## 数据库同步（tools/）

后台数据库（作者历史文风、媒体历史文风）由独立脚本从 MySQL 拉取并生成 `*.synced.js`，**凭据不进扩展**：

```bash
cd tools
npm install                # 安装 mysql2
node sync_mysql.mjs --dry-run    # 探测 schema + 统计预览，不写文件
node sync_mysql.mjs              # 正式生成 addin/data/*.synced.js
node sync_mysql.mjs --offline    # 无需 MySQL：合成数据演练管线
node smoke_test.mjs              # 引擎离线冒烟测试（37 用例）
node test_review_queue.mjs       # 待审公司队列单测（10 用例）
```

### 待审公司回填 company_db

通用解析遇到不在 `company_db` 的公司时，用后缀规则兜底识别并标 `source:"heuristic"`。popup 底部「待审公司」面板累计这些名字（出现次数、来源站点），点「导出库条目」生成可直接粘进 `data/company_db.js` 的骨架（省/市/行业/isSOE 留空待填），填好后该公司即走精确库匹配、不再走兜底。数据存于 `chrome.storage.local`，不离开本机。

- 凭据文件 `tools/sync_config.json`（不入库；模板见 `sync_config.example.json`），支持 `--config <path>`、`--limit <n>`、`--out <dir>`。
- **自动探测**：无需知道表结构 —— 单条查询拉取 `information_schema` 全部表/列后在本地打分（表名关键词 ±、列分类 content/author/media/time/sentiment + 预聚合统计列 poscount/negcount/defcount/ambcount/标点计数），≥15 分且含情感来源的候选表全部参与聚合；探测明细写入 `tools/sync_report.log`。
- **实测 media 库为「媒体_栏目」预聚合统计表**：每行一句（`sentence`），已含四类词计数 `poscount/negcount/defcount/ambcount`（与扩展词表的积极/消极/绝对/模糊一一对应）与标点计数，无正文列；媒体身份取自表名前缀（如 `财联社_股市` → 财联社）。
- **情感统计**（按可用性优先）：① poscount+negcount 计数对 → SQL 直接聚合 `(pos-neg)/(pos+neg)`；② sentiment 列 → 探测值域归一化到 [-1,1]；③ content 列 → 抽最多 1 万条正文用扩展词表本地计算。媒体组 = 表名前缀（每表聚合一次），作者组按 author 列 GROUP BY；多表/多库按名称加权合并后，`biasCoef = clamp((avg - 总体均值) / max(std, 0.15), -1, 1)`（作者 COUNT≥20、媒体 COUNT≥10）。
- 生成文件经 `node --check` 校验后才替换原文件。

> 注意：MySQL 服务器（202.120.22.28）可能仅在校园网/VPN 环境可达。连接失败时脚本会记入报告日志并以非零码退出，扩展本身不受影响（占位空文件保证扩展可加载）。

## 数据文件格式（手写种子）

```js
// media_db.js 记录
{ name, categories: ["nationwide"|"financial"|"large"|"southern"|"local"], domains: [],
  province, city, industry, biasCoef, biasSource: "manual", sampleCount: null }
// company_db.js 记录
{ name, aliases, code, province, city, industry, isSOE }
// author_db.js 记录
{ name, media, province, city, seniorityYears, biasCoef, sampleCount, source }
```

## 已知边界

- 受访人物识别为无 NER 启发式（职务/引语动词 + 黑名单 + 机构绑定），存在漏报与少量误报；不满足条件时不产生二元修正。
- 公司识别优先库内名称/别名，未命中走后缀正则兜底；兜底公司无地域/行业信息，不参与二元修正。
- 通用页面正文抽取为启发式（JSON-LD → meta → 密度评分），复杂布局可能抽取到噪声，可在 `parser-generic.js` 中补充站点适配。
