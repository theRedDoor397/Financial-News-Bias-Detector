**30/30 全部通过 ✓**。收尾汇报：

## 同步脚本重构完成（适配真实 schema）

**关键发现与修复**（三轮 dry-run 迭代）：

| 问题 | 修复 |
|---|---|
| media 库 424 张表实为「媒体_栏目」预聚合统计表：每行一句（`sentence`），含 `poscount/negcount/defcount/ambcount`（与扩展词表四类一一对应），无正文列 | 统计路径改为直接用计数对：SQL 聚合 `(Σpos-Σneg)/(Σpos+Σneg)`，无需词典计算 |
| `id` 是**句子行号**不是文章 id（探查：2931 行=2931 个 id，仅 62 篇文章） | 文章键 = `title+publish_time`，先 GROUP BY 成文章级再按作者/媒体统计 |
| author 列混入标题/机构名/长文本（"险企理赔半年报"、"记者黄宇昆万亿…"） | 合并前清洗：剥职务前缀、仅留 2–4 汉字人名、过滤媒体词，变体自动归并 |
| 长连接 ~6 分钟被 ECONNRESET；之后服务器一度整体不可达 | TCP keepalive + 每表断线自动重连重试；端口探活确认恢复后再跑 |

## 正式生成结果（真实数据）

- [author_db.synced.js](addin/data/author_db.synced.js)：**487 条**作者文风；[media_db.synced.js](addin/data/media_db.synced.js)：**66 条**媒体文风
- 来源：media 库 424 张表、**207,826 篇文章**；写文件前均过 `node --check`
- coef 分布健康：作者 24.6% 饱和（±1，属"极端一致"作者，引擎有小样本阻尼兜底）、媒体仅 15.2%；正负平衡（作者 255/232、媒体 37/29）
- 实测例：财联社 biasCoef **-0.0923**（n=1618）——比手写种子 +0.10 更可信，覆盖层按 name 优先生效且不抹掉 province/categories ✓

## 验证

- 全部 JS/MJS 语法检查通过；冒烟测试 **30/30**（测试已隔离真实 synced 数据，保证断言确定性——真实数据加载不影响引擎逻辑验证）
- [README.md](addin/README.md) 同步章节已更新为真实 schema 说明

## 留待你处理

1. **media2**（2204 端口）持续 ETIMEDOUT，需在校园网/VPN 环境重跑 `node tools/sync_mysql.mjs`（会自动合并多来源）
2. **Chrome 手动测试**：加载扩展 → 财联社/21经济网等真实页面分析；现在真实作者/媒体库已就位，报告中的"媒体文风/作者文风"修正将基于实际历史数据
3. 后续数据刷新：随时重跑 `node tools/sync_mysql.mjs`（探测、统计、校验、替换全自动）