/**
 * T-1532：话里只写了客户名前半截、本人名下有几位名字都以它开头：给选人卡列候选（只作候选，绝不据此写入）。
 * 只看本人名下、没删、不在公海的客户（客户名 / 简称）；AI 给没给客户名都一样，直接从原话里认。
 * 只有一位对得上的不在这里处理（照原有规矩）。
 */
import { 读客户 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 在公海的客户们 } from "@/lib/enterprise/phone-mask";

const prisma = 包库("飞书");

/** 不能单靠它认客户的词：寒暄、泛称、行业词、地名。半截去掉这些以后要还剩至少 2 个字 */
const 泛词 = /印度尼西亚|想要|学校|哈萨克斯坦|乌鲁木齐|医疗器械|呼和浩特|哥伦比亚|尼日利亚|巴基斯坦|澳大利亚|马来西亚|东南亚|乌克兰|以色列|供应链|俄罗斯|内蒙古|加拿大|半导体|哈尔滨|土耳其|墨西哥|孟加拉|张家港|意大利|新加坡|新能源|新西兰|比利时|石家庄|肯尼亚|自动化|菲律宾|葡萄牙|西班牙|进出口|阿根廷|阿联酋|黑龙江|三亚|上午|上海|下午|东北|东莞|中东|中国|中山|临沂|义乌|云南|五金|亚洲|今天|他们|付款|仪器|仪表|伊朗|传媒|余姚|佛山|你好|保定|信息|光电|公司|兰州|农业|刚刚|刚才|制造|包头|包装|化工|北京|北美|医疗|医药|华东|华中|华北|华南|南京|南宁|南昌|南美|南通|南非|印刷|印尼|印度|厂家|厦门|发货|台北|台州|台湾|合同|合肥|吉林|唐山|商行|嘉兴|器械|四川|国际|埃及|塑料|塑胶|大家|大连|天津|太仓|太原|威海|宁夏|宁波|安徽|宜昌|实业|客户|家具|家居|山东|山西|工业|工厂|工程|巴西|市场|常州|常熟|广东|广州|广西|廊坊|建材|建筑|徐州|微信|德国|您好|惠州|慈溪|成都|我们|扬州|技术|投资|报价|控股|教育|文化|新乡|新疆|无锡|日本|昆山|昆明|明天|昨天|晋江|智利|智能|有限|服装|机械|机电|材料|杭州|柳州|株洲|样品|桂林|模具|欧洲|武汉|永康|汕头|江苏|江西|江门|江阴|汽车|汽配|沈阳|沙特|沟通|沧州|河北|河南|泉州|法国|波兰|泰国|泰州|洛阳|济南|浙江|浦东|海南|海口|淄博|深圳|温州|湖北|湖南|湖州|湛江|漳州|潍坊|澳洲|澳门|烟台|照明|物流|环保|珠海|瑞典|瑞士|甘肃|生物|电器|电子|电气|电话|盐城|福州|福建|科技|秘鲁|精密|纺织|绍兴|经理|绵阳|网络|美国|老板|肇庆|股份|能源|芜湖|苏州|英国|荷兰|莆田|装饰|襄阳|西北|西南|西宁|西安|西藏|订单|设备|责任|贵州|贵阳|贸易|赣州|越南|软件|辽宁|这个|这家|迪拜|那个|那家|邯郸|郑州|酒店|采购|重庆|金华|金属|银川|销售|镇江|长春|长沙|门店|陕西|集团|青岛|青海|非洲|韩国|项目|顺德|食品|餐饮|香港|区|县|市|省/g;
const 英文泛词 = new Set(["the", "new", "hello", "shanghai", "shenzhen", "beijing", "china", "global", "international", "world", "united", "national", "general", "american", "america", "usa", "european", "europe", "asia", "asian", "africa", "india", "indian", "german", "germany", "france", "italy", "spain", "japan", "korea", "vietnam", "thailand", "turkey", "russia", "brazil", "mexico", "canada", "australia", "dubai", "hong", "kong", "hongkong", "guangzhou", "guangdong", "yiwu", "ningbo", "hangzhou", "trading", "company", "group", "industrial", "industry", "tech", "technology", "solutions", "services", "and", "for", "with", "from", "first", "best", "super", "pro", "smart", "green", "blue", "north", "south", "east", "west"]);
const 规整 = (s: string): string => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const 字母数字 = /[a-z0-9]/;
/** 这一刀有没有把一个英文词 / 数字切开 */
const 切开词 = (s: string, 位: number): boolean => 字母数字.test(s[位 - 1] ?? "") && 字母数字.test(s[位] ?? "");

function 够认(半: string): boolean {
  const w = 半.trim();
  if (/^[\x00-\x7f]+$/.test(w)) return w.split(/[^a-z0-9]+/).some((x) => /[a-z]/.test(x) && x.length >= 3 && !英文泛词.has(x));
  return (w.replace(泛词, "").match(/[\p{L}\p{N}]/gu)?.length ?? 0) >= 2;
}

const 候选上限 = 5;
/** 长聊天只看前一千字：客户名多半在开头，再长逐位比对会慢 */
const 只看前 = 1000;

type 处 = { id: string; 起: number; 词: string };

/** 名字的开头在原文里出现的地方，每个起点取最长的那截 */
function 开头处(文: string, 名: string, id: string): 处[] {
  const 出: 处[] = [];
  for (let 起 = 0; 起 < 文.length; 起++) {
    if (切开词(文, 起)) continue;
    let n = 0;
    while (n < 名.length && 文[起 + n] === 名[n]) n++;
    while (n > 0 && (切开词(文, 起 + n) || 切开词(名, n))) n--;
    const 词 = 名.slice(0, n).trim();
    if (词 && 够认(词)) 出.push({ id, 起, 词 });
  }
  return 出;
}

/** 返回共用同一截开头的客户 id（至少两位）；一句话里有几组时只取一组：先取两到五位的、再取截得长的、再取先出现的。没扫全返回空 */
export async function 半截名相似的本人客户(我id: string, 原文: string): Promise<string[]> {
  const 文 = 规整(原文).slice(0, 只看前);
  const 全: 处[] = [];
  let 游标: string | undefined;
  for (let 页 = 0; 页 < 10; 页++) {
    const 批 = await 读客户("飞书").customer.findMany({
      where: { salesOwnerId: 我id, deletedAt: null },
      select: { id: true, name: true, shortName: true },
      orderBy: { id: "asc" },
      take: 2000,
      ...(游标 ? { cursor: { id: 游标 }, skip: 1 } : {}),
    });
    for (const c of 批) for (const n of [c.name, c.shortName ?? ""]) if (n) 全.push(...开头处(文, 规整(n), c.id));
    if (批.length < 2000) {
      const 海 = 全.length ? await 在公海的客户们([...new Set(全.map((x) => x.id))]) : new Set<string>();
      const 在 = 全.filter((x) => !海.has(x.id));
      // 别人对上了更长、整个盖住这一处的，这一处不算（写得更细就认更细的那截）
      const 露 = 在.filter((x) => !在.some((y) => y.id !== x.id && y.词.length > x.词.length && y.起 <= x.起 && x.起 + x.词.length <= y.起 + y.词.length));
      const 组 = new Map<string, { 起: number; 们: Set<string> }>();
      for (const x of 露) {
        const g = 组.get(x.词) ?? { 起: x.起, 们: new Set<string>() };
        g.起 = Math.min(g.起, x.起); g.们.add(x.id); 组.set(x.词, g);
      }
      const 列得下 = (n: number): number => (n <= 候选上限 ? 0 : 1);
      const 选 = [...组].filter(([, g]) => g.们.size > 1)
        .sort(([a, x], [b, y]) => 列得下(x.们.size) - 列得下(y.们.size) || b.length - a.length || x.起 - y.起)[0];
      return 选 ? [...选[1].们] : [];
    }
    游标 = 批[批.length - 1].id;
  }
  return [];
}

/** 给选人卡用：两到五位列出来挑；超过五位只说有几位；没有相近的 = null。查库出错当没有 */
export async function 半截名候选(我id: string, 原文: string): Promise<{ 列: string[]; 说: string } | null> {
  const 们 = await 半截名相似的本人客户(我id, 原文).catch(() => [] as string[]);
  if (!们.length) return null;
  return 们.length <= 候选上限
    ? { 列: 们, 说: "有几位客户的名字开头相近，请挑一位" }
    : { 列: [], 说: `有 ${们.length} 位客户的名字开头相近，请写全名或到系统里搜客户` };
}
