/* addin/data/company_db.js — A股上市公司库（手写种子，~140 家知名公司）
   schema: { name, aliases: [简称（2 字别名须不与库内其他公司名/别名互为子串，否则引擎自动弃用）],
             code, province, city, industry: 证监会一级门类字母, isSOE: 是否国有企业 }
   经济梯队 tier 由 province 经 data/regions.js 运行时推导，不冗余存储。
   覆盖 19 个门类（O 居民服务业 A 股稀缺暂缺）中的 18 个 + 财经新闻高频股。
   三环境复用：content script / popup / Node */
(function (root, factory) {
  var data = factory();
  if (typeof module !== "undefined" && module.exports) { module.exports = data; }
  root.__FIN_DATA__ = root.__FIN_DATA__ || {};
  root.__FIN_DATA__.companyDb = data;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";
  return {
    records: [
      /* A 农、林、牧、渔业 */
      { name: "牧原股份", aliases: [], code: "002714", province: "河南", city: "南阳", industry: "A", isSOE: false },
      { name: "温氏股份", aliases: [], code: "300498", province: "广东", city: "云浮", industry: "A", isSOE: false },
      { name: "北大荒", aliases: [], code: "600598", province: "黑龙江", city: "哈尔滨", industry: "A", isSOE: true },
      { name: "隆平高科", aliases: [], code: "000998", province: "湖南", city: "长沙", industry: "A", isSOE: true },
      { name: "海大集团", aliases: [], code: "002311", province: "广东", city: "广州", industry: "A", isSOE: false },
      /* B 采矿业 */
      { name: "中国神华", aliases: [], code: "601088", province: "北京", city: "北京", industry: "B", isSOE: true },
      { name: "中国石油", aliases: ["中石油"], code: "601857", province: "北京", city: "北京", industry: "B", isSOE: true },
      { name: "中国石化", aliases: ["中石化"], code: "600028", province: "北京", city: "北京", industry: "B", isSOE: true },
      { name: "紫金矿业", aliases: [], code: "601899", province: "福建", city: "龙岩", industry: "B", isSOE: true },
      { name: "陕西煤业", aliases: [], code: "601225", province: "陕西", city: "西安", industry: "B", isSOE: true },
      { name: "洛阳钼业", aliases: [], code: "603993", province: "河南", city: "洛阳", industry: "B", isSOE: false },
      { name: "山东黄金", aliases: [], code: "600547", province: "山东", city: "济南", industry: "B", isSOE: true },
      { name: "中国铝业", aliases: [], code: "601600", province: "北京", city: "北京", industry: "B", isSOE: true },
      { name: "中金黄金", aliases: [], code: "600489", province: "北京", city: "北京", industry: "B", isSOE: true },
      /* C 制造业 —— 食品饮料 */
      { name: "贵州茅台", aliases: ["茅台"], code: "600519", province: "贵州", city: "遵义", industry: "C", isSOE: true },
      { name: "五粮液", aliases: [], code: "000858", province: "四川", city: "宜宾", industry: "C", isSOE: true },
      { name: "山西汾酒", aliases: [], code: "600809", province: "山西", city: "吕梁", industry: "C", isSOE: true },
      { name: "泸州老窖", aliases: [], code: "000568", province: "四川", city: "泸州", industry: "C", isSOE: true },
      { name: "洋河股份", aliases: [], code: "002304", province: "江苏", city: "宿迁", industry: "C", isSOE: true },
      /* C 制造业 —— 新能源车与电池 */
      { name: "比亚迪", aliases: [], code: "002594", province: "广东", city: "深圳", industry: "C", isSOE: false },
      { name: "宁德时代", aliases: ["宁王"], code: "300750", province: "福建", city: "宁德", industry: "C", isSOE: false },
      { name: "隆基绿能", aliases: [], code: "601012", province: "陕西", city: "西安", industry: "C", isSOE: false },
      { name: "阳光电源", aliases: [], code: "300274", province: "安徽", city: "合肥", industry: "C", isSOE: false },
      { name: "通威股份", aliases: [], code: "600438", province: "四川", city: "成都", industry: "C", isSOE: false },
      { name: "亿纬锂能", aliases: [], code: "300014", province: "广东", city: "惠州", industry: "C", isSOE: false },
      { name: "赣锋锂业", aliases: [], code: "002460", province: "江西", city: "新余", industry: "C", isSOE: false },
      { name: "天齐锂业", aliases: [], code: "002466", province: "四川", city: "遂宁", industry: "C", isSOE: false },
      { name: "华友钴业", aliases: [], code: "603799", province: "浙江", city: "嘉兴", industry: "C", isSOE: false },
      { name: "赛力斯", aliases: [], code: "601127", province: "重庆", city: "重庆", industry: "C", isSOE: false },
      /* C 制造业 —— 家电与电子 */
      { name: "美的集团", aliases: [], code: "000333", province: "广东", city: "佛山", industry: "C", isSOE: false },
      { name: "格力电器", aliases: [], code: "000651", province: "广东", city: "珠海", industry: "C", isSOE: true },
      { name: "海尔智家", aliases: [], code: "600690", province: "山东", city: "青岛", industry: "C", isSOE: false },
      { name: "立讯精密", aliases: ["立讯"], code: "002475", province: "广东", city: "深圳", industry: "C", isSOE: false },
      { name: "工业富联", aliases: [], code: "601138", province: "广东", city: "深圳", industry: "C", isSOE: false },
      { name: "京东方A", aliases: ["京东方"], code: "000725", province: "北京", city: "北京", industry: "C", isSOE: true },
      { name: "TCL科技", aliases: [], code: "000100", province: "广东", city: "惠州", industry: "C", isSOE: false },
      { name: "歌尔股份", aliases: [], code: "002241", province: "山东", city: "潍坊", industry: "C", isSOE: false },
      { name: "汇川技术", aliases: [], code: "300124", province: "广东", city: "深圳", industry: "C", isSOE: false },
      { name: "三花智控", aliases: [], code: "002050", province: "浙江", city: "绍兴", industry: "C", isSOE: false },
      /* C 制造业 —— 半导体 */
      { name: "中芯国际", aliases: [], code: "688981", province: "上海", city: "上海", industry: "C", isSOE: true },
      { name: "海康威视", aliases: ["海康"], code: "002415", province: "浙江", city: "杭州", industry: "C", isSOE: true },
      { name: "韦尔股份", aliases: [], code: "603501", province: "上海", city: "上海", industry: "C", isSOE: false },
      { name: "兆易创新", aliases: [], code: "603986", province: "北京", city: "北京", industry: "C", isSOE: false },
      { name: "北方华创", aliases: [], code: "002371", province: "北京", city: "北京", industry: "C", isSOE: true },
      { name: "中微公司", aliases: [], code: "688012", province: "上海", city: "上海", industry: "C", isSOE: false },
      { name: "闻泰科技", aliases: [], code: "600745", province: "湖北", city: "黄石", industry: "C", isSOE: false },
      /* C 制造业 —— 机械与装备 */
      { name: "三一重工", aliases: [], code: "600031", province: "湖南", city: "长沙", industry: "C", isSOE: false },
      { name: "徐工机械", aliases: [], code: "000425", province: "江苏", city: "徐州", industry: "C", isSOE: true },
      { name: "中联重科", aliases: [], code: "000157", province: "湖南", city: "长沙", industry: "C", isSOE: true },
      { name: "潍柴动力", aliases: [], code: "000338", province: "山东", city: "潍坊", industry: "C", isSOE: true },
      { name: "恒立液压", aliases: [], code: "601100", province: "江苏", city: "常州", industry: "C", isSOE: false },
      { name: "中航光电", aliases: [], code: "002179", province: "河南", city: "洛阳", industry: "C", isSOE: true },
      { name: "中航沈飞", aliases: [], code: "600760", province: "辽宁", city: "沈阳", industry: "C", isSOE: true },
      { name: "中国船舶", aliases: [], code: "600150", province: "上海", city: "上海", industry: "C", isSOE: true },
      /* C 制造业 —— 医药 */
      { name: "恒瑞医药", aliases: ["恒瑞"], code: "600276", province: "江苏", city: "连云港", industry: "C", isSOE: false },
      { name: "药明康德", aliases: [], code: "603259", province: "江苏", city: "无锡", industry: "C", isSOE: false },
      { name: "迈瑞医疗", aliases: ["迈瑞"], code: "300760", province: "广东", city: "深圳", industry: "C", isSOE: false },
      { name: "长春高新", aliases: [], code: "000661", province: "吉林", city: "长春", industry: "C", isSOE: true },
      { name: "云南白药", aliases: [], code: "000538", province: "云南", city: "昆明", industry: "C", isSOE: true },
      { name: "片仔癀", aliases: [], code: "600436", province: "福建", city: "漳州", industry: "C", isSOE: true },
      { name: "复星医药", aliases: [], code: "600196", province: "上海", city: "上海", industry: "C", isSOE: false },
      /* C 制造业 —— 化工建材汽车 */
      { name: "万华化学", aliases: [], code: "600309", province: "山东", city: "烟台", industry: "C", isSOE: true },
      { name: "荣盛石化", aliases: [], code: "002493", province: "浙江", city: "杭州", industry: "C", isSOE: false },
      { name: "恒力石化", aliases: [], code: "600346", province: "辽宁", city: "大连", industry: "C", isSOE: false },
      { name: "海螺水泥", aliases: [], code: "600585", province: "安徽", city: "芜湖", industry: "C", isSOE: true },
      { name: "福耀玻璃", aliases: [], code: "600660", province: "福建", city: "福州", industry: "C", isSOE: false },
      { name: "东方雨虹", aliases: [], code: "002271", province: "北京", city: "北京", industry: "C", isSOE: false },
      { name: "长城汽车", aliases: [], code: "601633", province: "河北", city: "保定", industry: "C", isSOE: false },
      { name: "上汽集团", aliases: [], code: "600104", province: "上海", city: "上海", industry: "C", isSOE: true },
      { name: "长安汽车", aliases: [], code: "000625", province: "重庆", city: "重庆", industry: "C", isSOE: true },
      { name: "广汽集团", aliases: [], code: "601238", province: "广东", city: "广州", industry: "C", isSOE: true },
      { name: "恩捷股份", aliases: [], code: "002812", province: "云南", city: "玉溪", industry: "C", isSOE: false }, // 待审：出现 1 次
      /* D 电力、热力、燃气及水生产和供应业 */
      { name: "长江电力", aliases: [], code: "600900", province: "北京", city: "北京", industry: "D", isSOE: true },
      { name: "华能国际", aliases: [], code: "600011", province: "北京", city: "北京", industry: "D", isSOE: true },
      { name: "三峡能源", aliases: [], code: "600905", province: "北京", city: "北京", industry: "D", isSOE: true },
      { name: "中国核电", aliases: [], code: "601985", province: "北京", city: "北京", industry: "D", isSOE: true },
      /* E 建筑业 */
      { name: "中国建筑", aliases: [], code: "601668", province: "北京", city: "北京", industry: "E", isSOE: true },
      { name: "中国中铁", aliases: [], code: "601390", province: "北京", city: "北京", industry: "E", isSOE: true },
      { name: "中国交建", aliases: [], code: "601800", province: "北京", city: "北京", industry: "E", isSOE: true },
      { name: "中国电建", aliases: [], code: "601669", province: "北京", city: "北京", industry: "E", isSOE: true },
      /* F 批发和零售业 */
      { name: "永辉超市", aliases: [], code: "601933", province: "福建", city: "福州", industry: "F", isSOE: false },
      { name: "苏宁易购", aliases: [], code: "002024", province: "江苏", city: "南京", industry: "F", isSOE: false },
      { name: "中国中免", aliases: ["中免"], code: "601888", province: "北京", city: "北京", industry: "F", isSOE: true },
      { name: "王府井", aliases: [], code: "600859", province: "北京", city: "北京", industry: "F", isSOE: true },
      { name: "老凤祥", aliases: [], code: "600612", province: "上海", city: "上海", industry: "F", isSOE: true },
      /* G 交通运输、仓储和邮政业 */
      { name: "中远海控", aliases: [], code: "601919", province: "上海", city: "上海", industry: "G", isSOE: true },
      { name: "顺丰控股", aliases: ["顺丰"], code: "002352", province: "广东", city: "深圳", industry: "G", isSOE: false },
      { name: "京沪高铁", aliases: [], code: "601816", province: "北京", city: "北京", industry: "G", isSOE: true },
      { name: "上海机场", aliases: [], code: "600009", province: "上海", city: "上海", industry: "G", isSOE: true },
      { name: "春秋航空", aliases: [], code: "601021", province: "上海", city: "上海", industry: "G", isSOE: false },
      { name: "圆通速递", aliases: [], code: "600233", province: "辽宁", city: "大连", industry: "G", isSOE: false },
      { name: "韵达股份", aliases: [], code: "002120", province: "浙江", city: "宁波", industry: "G", isSOE: false },
      /* H 住宿和餐饮业 */
      { name: "锦江酒店", aliases: [], code: "600754", province: "上海", city: "上海", industry: "H", isSOE: true },
      { name: "首旅酒店", aliases: [], code: "600258", province: "北京", city: "北京", industry: "H", isSOE: true },
      { name: "全聚德", aliases: [], code: "002186", province: "北京", city: "北京", industry: "H", isSOE: true },
      /* I 信息传输、软件和信息技术服务业 */
      { name: "中国移动", aliases: [], code: "600941", province: "北京", city: "北京", industry: "I", isSOE: true },
      { name: "中国电信", aliases: [], code: "601728", province: "北京", city: "北京", industry: "I", isSOE: true },
      { name: "中国联通", aliases: [], code: "600050", province: "北京", city: "北京", industry: "I", isSOE: true },
      { name: "用友网络", aliases: ["用友"], code: "600588", province: "北京", city: "北京", industry: "I", isSOE: false },
      { name: "科大讯飞", aliases: ["讯飞"], code: "002230", province: "安徽", city: "合肥", industry: "I", isSOE: false },
      { name: "三六零", aliases: [], code: "601360", province: "天津", city: "天津", industry: "I", isSOE: false },
      { name: "金山办公", aliases: [], code: "688111", province: "北京", city: "北京", industry: "I", isSOE: false },
      { name: "同花顺", aliases: [], code: "300033", province: "浙江", city: "杭州", industry: "I", isSOE: false },
      { name: "恒生电子", aliases: [], code: "600570", province: "浙江", city: "杭州", industry: "I", isSOE: false },
      /* J 金融业 */
      { name: "工商银行", aliases: ["工行"], code: "601398", province: "北京", city: "北京", industry: "J", isSOE: true },
      { name: "建设银行", aliases: ["建行"], code: "601939", province: "北京", city: "北京", industry: "J", isSOE: true },
      { name: "农业银行", aliases: ["农行"], code: "601288", province: "北京", city: "北京", industry: "J", isSOE: true },
      { name: "中国银行", aliases: ["中行"], code: "601988", province: "北京", city: "北京", industry: "J", isSOE: true },
      { name: "招商银行", aliases: ["招行"], code: "600036", province: "广东", city: "深圳", industry: "J", isSOE: true },
      { name: "平安银行", aliases: [], code: "000001", province: "广东", city: "深圳", industry: "J", isSOE: false },
      { name: "兴业银行", aliases: [], code: "601166", province: "福建", city: "福州", industry: "J", isSOE: true },
      { name: "中信证券", aliases: [], code: "600030", province: "广东", city: "深圳", industry: "J", isSOE: true },
      { name: "华泰证券", aliases: [], code: "601688", province: "江苏", city: "南京", industry: "J", isSOE: true },
      { name: "东方财富", aliases: ["东财"], code: "300059", province: "上海", city: "上海", industry: "J", isSOE: false },
      { name: "中国平安", aliases: ["平安集团"], code: "601318", province: "广东", city: "深圳", industry: "J", isSOE: false },
      { name: "中国人寿", aliases: [], code: "601628", province: "北京", city: "北京", industry: "J", isSOE: true },
      { name: "中国太保", aliases: [], code: "601601", province: "上海", city: "上海", industry: "J", isSOE: true },
      { name: "中金公司", aliases: [], code: "601995", province: "北京", city: "北京", industry: "J", isSOE: true },
      /* K 房地产业 */
      { name: "万科A", aliases: ["万科"], code: "000002", province: "广东", city: "深圳", industry: "K", isSOE: true },
      { name: "保利发展", aliases: ["保利"], code: "600048", province: "广东", city: "广州", industry: "K", isSOE: true },
      { name: "招商蛇口", aliases: [], code: "001979", province: "广东", city: "深圳", industry: "K", isSOE: true },
      { name: "绿地控股", aliases: ["绿地"], code: "600606", province: "上海", city: "上海", industry: "K", isSOE: true },
      { name: "华夏幸福", aliases: [], code: "600340", province: "河北", city: "廊坊", industry: "K", isSOE: false },
      /* L 租赁和商务服务业 */
      { name: "分众传媒", aliases: ["分众"], code: "002027", province: "广东", city: "广州", industry: "L", isSOE: false },
      { name: "怡亚通", aliases: [], code: "002183", province: "广东", city: "深圳", industry: "L", isSOE: true },
      /* M 科学研究和技术服务业 */
      { name: "华测检测", aliases: [], code: "300012", province: "广东", city: "深圳", industry: "M", isSOE: false },
      { name: "泰格医药", aliases: [], code: "300347", province: "浙江", city: "杭州", industry: "M", isSOE: false },
      { name: "国检集团", aliases: [], code: "603060", province: "北京", city: "北京", industry: "M", isSOE: true },
      /* N 水利、环境和公共设施管理业 */
      { name: "碧水源", aliases: [], code: "300070", province: "北京", city: "北京", industry: "N", isSOE: true },
      { name: "兴蓉环境", aliases: [], code: "000598", province: "四川", city: "成都", industry: "N", isSOE: true },
      { name: "瀚蓝环境", aliases: [], code: "600323", province: "广东", city: "佛山", industry: "N", isSOE: true },
      /* P 教育 */
      { name: "中公教育", aliases: [], code: "002607", province: "北京", city: "北京", industry: "P", isSOE: false },
      { name: "昂立教育", aliases: [], code: "600661", province: "上海", city: "上海", industry: "P", isSOE: false },
      /* Q 卫生和社会工作 */
      { name: "爱尔眼科", aliases: ["爱尔"], code: "300015", province: "湖南", city: "长沙", industry: "Q", isSOE: false },
      { name: "通策医疗", aliases: [], code: "600763", province: "浙江", city: "杭州", industry: "Q", isSOE: false },
      { name: "美年健康", aliases: [], code: "002044", province: "江苏", city: "南通", industry: "Q", isSOE: false },
      /* R 文化、体育和娱乐业 */
      { name: "芒果超媒", aliases: ["芒果"], code: "300413", province: "湖南", city: "长沙", industry: "R", isSOE: true },
      { name: "光线传媒", aliases: [], code: "300251", province: "北京", city: "北京", industry: "R", isSOE: false },
      { name: "万达电影", aliases: [], code: "002739", province: "北京", city: "北京", industry: "R", isSOE: false },
      { name: "中国电影", aliases: [], code: "600977", province: "北京", city: "北京", industry: "R", isSOE: true },
      { name: "视觉中国", aliases: [], code: "000681", province: "江苏", city: "常州", industry: "R", isSOE: false },
      /* S 综合 */
      { name: "中国宝安", aliases: [], code: "000009", province: "广东", city: "深圳", industry: "S", isSOE: false },
      { name: "综艺股份", aliases: [], code: "600770", province: "江苏", city: "南通", industry: "S", isSOE: false },
      { name: "复旦复华", aliases: [], code: "600624", province: "上海", city: "上海", industry: "S", isSOE: true }
    ]
  };
});
