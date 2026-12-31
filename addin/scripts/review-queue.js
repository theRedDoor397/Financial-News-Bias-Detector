/* addin/scripts/review-queue.js — 「待审公司」收集与导出
   兜底(source:"heuristic")识别出、尚未进 company_db 的公司名收集到 chrome.storage.local，
   去重累计出现次数/首末时间/来源站点，供定期人工回填 company_db.js。
   存储键 __FIN_REVIEW_COMPANIES__，形如 { 名字: {count,firstSeen,lastSeen,hosts:[],samples:[]} }。
   无 chrome.storage 环境（Node 测试）降级为内存实现，接口一致。三环境复用。 */
(function (root, factory) {
  var api = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
  root.__FIN_REVIEW_QUEUE__ = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  var KEY = "__FIN_REVIEW_COMPANIES__";
  var MAX_SAMPLES = 3;      // 每个名字最多保留几条上下文样本
  var MAX_ENTRIES = 500;    // 待审表上限，超出后不再新增（避免存储膨胀）

  function hasStorage() {
    try { return typeof chrome !== "undefined" && chrome.storage && chrome.storage.local; }
    catch (e) { return false; }
  }

  /* Node/无 chrome 环境的内存兜底 */
  var memStore = {};

  function load() {
    return new Promise(function (resolve) {
      if (!hasStorage()) { resolve(JSON.parse(JSON.stringify(memStore))); return; }
      try {
        chrome.storage.local.get(KEY, function (res) {
          resolve((res && res[KEY]) || {});
        });
      } catch (e) { resolve({}); }
    });
  }

  function save(map) {
    return new Promise(function (resolve) {
      if (!hasStorage()) { memStore = JSON.parse(JSON.stringify(map)); resolve(); return; }
      try {
        var obj = {}; obj[KEY] = map;
        chrome.storage.local.set(obj, function () { resolve(); });
      } catch (e) { resolve(); }
    });
  }

  /* 从一次分析结果中提取待审公司（source==="heuristic"），累加入表。
     companies: analyze().collected.companies；host: 来源站点；sample: 可选上下文片段 */
  function collect(companies, host, sample) {
    return load().then(function (map) {
      var now = new Date().toISOString();
      (companies || []).forEach(function (c) {
        if (!c || c.source !== "heuristic" || !c.name) return;
        var e = map[c.name];
        if (!e) {
          if (Object.keys(map).length >= MAX_ENTRIES) return;
          e = map[c.name] = { count: 0, firstSeen: now, lastSeen: now, hosts: [], samples: [] };
        }
        e.count += 1;
        e.lastSeen = now;
        if (host && e.hosts.indexOf(host) < 0) e.hosts.push(host);
        if (sample && e.samples.length < MAX_SAMPLES && e.samples.indexOf(sample) < 0) e.samples.push(sample);
      });
      return save(map).then(function () { return map; });
    });
  }

  function list() {
    return load().then(function (map) {
      return Object.keys(map).map(function (name) {
        return Object.assign({ name: name }, map[name]);
      }).sort(function (a, b) { return b.count - a.count; });
    });
  }

  function remove(names) {
    var set = {}; (names || []).forEach(function (n) { set[n] = true; });
    return load().then(function (map) {
      Object.keys(map).forEach(function (n) { if (set[n]) delete map[n]; });
      return save(map);
    });
  }

  function clear() { return save({}); }

  /* 导出成可直接粘进 company_db.js records 的骨架条目（省/市/行业/isSOE 留待人工填） */
  function toDbSkeleton(entries) {
    return (entries || []).map(function (e) {
      return '      { name: "' + e.name + '", aliases: [], code: "", province: "", city: "", industry: "", isSOE: false }, // 待审：出现 ' + e.count + ' 次';
    }).join("\n");
  }

  return {
    KEY: KEY,
    collect: collect,
    list: list,
    remove: remove,
    clear: clear,
    toDbSkeleton: toDbSkeleton,
    _hasStorage: hasStorage
  };
});
