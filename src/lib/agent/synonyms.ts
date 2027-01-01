/**
 * 同义词。
 *
 * 起因是一道真问题：用户问「谁提到过预算？」，而跟进记录里写的是「关注上岸率和**费用**」。
 * 字段再清楚也救不了这一步——这是两个词之间的距离，不是模型不懂表。
 *
 * 所以把它做成**确定的**：搜索类工具自己把同义词一起搜了，而不是指望模型想起来换个词。
 * 模型那边少一次判断，用户那边少一次「要不要换个词再搜一遍」的来回。
 *
 * 只收**业务上真的等价**的词。「价格」和「预算」在销售语境里指的是同一件事的两面，
 * 收进来；「意向」和「预算」不是，别收——同义词表一旦开始收「相关词」，
 * 搜什么都能搜出一堆，那比搜不到更糟。
 */
import { 分片 } from "@/lib/sql-chunk";

/** 一组里的词互为同义。全部小写比对，中文没有大小写问题，英文缩写有 */
const 组: string[][] = [
  // 排最前：「样品报价」这种先按样品扩（T-1232）。「打样费用」也会搜到，工具结果带原话，由回答分开说
  ["样品", "打样", "寄样", "样件"],
  ["预算", "费用", "学费", "价格", "多少钱", "报价"],
  ["试听", "体验课", "试课", "演示", "demo"],
  ["签约", "报名", "下单", "成交", "付款"],
  ["犹豫", "再想想", "考虑一下", "商量", "对比"],
  ["家长", "父母", "爸爸", "妈妈", "家里"],
  ["微信", "加微", "vx", "wx"],
  ["转介绍", "推荐", "介绍来的", "朋友介绍"],
  ["合同", "协议", "条款"],
  ["发票", "开票", "税号"],
  ["退费", "退款", "退课"],
];

/** 企业版（外贸、工厂设备）那组（T-1827）。英文缩写按整词对，见 是缩写 */
const 企业组: string[][] = [
  ["账期", "付款方式", "付款条件", "结算方式", "付款", "定金", "订金", "预付", "尾款", "首款", "月结", "信用证", "TT", "T/T", "LC", "L/C"],
  ["交期", "交货期", "货期", "工期", "发货时间", "什么时候到"],
  ["样品", "打样", "寄样", "样件"],
  ["报价", "价格", "预算", "多少钱", "单价", "底价"],
  ["合同", "协议", "PI", "形式发票"],
  ["发票", "开票", "税号", "专票"],
  ["运费", "物流费", "海运费", "FOB", "CIF", "EXW"],
  ["安装", "调试", "安调", "装机"],
  ["质保", "保修", "售后", "维修"],
  ["犹豫", "再想想", "考虑一下", "对比", "比价"],
  ["微信", "加微", "vx", "wx", "WhatsApp", "WA"],
  ["签约", "成交", "下单"],
  ["转介绍", "推荐"],
  ["退费", "退款"],
];

const 缩写们 = new Set(企业组.flat().filter((x) => /^[a-z/]+$/i.test(x)).map((x) => x.toLowerCase()));
const 是缩写 = (x: string) => 缩写们.has(x.toLowerCase());
/** 前后不挨着英文字母、数字才算（挨着汉字算）：「pi」不命中 pipe、copied */
const 整词 = (缩写: string) => new RegExp(`(?<![a-z0-9])${缩写}(?![a-z0-9])`, "gi");

/** 长的词先对，对上的字划掉：「形式发票」不再算「发票」，「定金发票」两组都扩 */
function 扩企业词(w: string): string[] {
  let 剩 = w.toLowerCase();
  const 命中 = new Set<string[]>();
  for (const { x, g } of 企业组.flatMap((g) => g.map((x) => ({ x: x.toLowerCase(), g }))).sort((a, b) => b.x.length - a.x.length)) {
    const 后 = 剩.replace(是缩写(x) ? 整词(x) : x, " ");
    if (后 !== 剩) { 剩 = 后; 命中.add(g); }
  }
  return [w, ...[...命中].flat().filter((x) => x.toLowerCase() !== w.toLowerCase())];
}

/** 缩写先捞的上限：不把全库正文读进内存；id 清单也要在 999 以内（带否定条件时超了会报错） */
const 缩写上限 = 900;
/** 最多往前翻几批：碰巧含这两个字母的（copied、want）先占满一批时，接着往前找整词的 */
const 最多几批 = 4;

type 话 = { id: string; title: string | null; content: string | null };
/**
 * 跟进记录里「提到这些词」的查法。数据库只会「包含」，分不出整词：企业版的缩写先捞出含它的，在这里筛过再按 id 查。
 * @param 捞 按「包含其中任一」从新到旧取 最多 条记录，跳过前 跳过 条；要带上看的人的可见范围
 * @returns 任一：提到任何一个词；原词：提到用户问的那个；说明：还有更早的没搜时要告诉用户的那句
 */
export async function 词条件(词们: string[], 企: boolean, 捞: (或: Record<string, unknown>[], 最多: number, 跳过: number) => Promise<话[]>) {
  const 含 = (w: string) => [{ content: { contains: w } }, { title: { contains: w } }];
  const 缩 = 企 ? 词们.filter(是缩写) : [];
  const 是整词 = (f: 话, 对: RegExp[]) => 对.some((r) => [f.title, f.content].some((t) => t != null && t.search(r) !== -1));
  const 捞到: 话[] = [];
  let 读过 = 0, 还有 = 缩.length > 0;
  for (let 批 = 0; 还有 && 批 < 最多几批 && 捞到.length < 缩写上限; 批++) {
    const 行 = await 捞(缩.flatMap(含), 缩写上限 + 1, 读过); // 多取一条，看后面还有没有
    还有 = 行.length > 缩写上限;
    for (const f of 行.slice(0, 缩写上限)) {
      if (捞到.length >= 缩写上限) { 还有 = true; break; }
      读过++;
      if (是整词(f, 缩.map(整词))) 捞到.push(f);
    }
  }
  const 查 = (ws: string[]): Record<string, unknown>[] => {
    const 短 = ws.filter((w) => 缩.includes(w));
    const 长: Record<string, unknown>[] = ws.filter((w) => !缩.includes(w)).flatMap(含);
    if (!短.length) return 长;
    const 对 = 短.map(整词);
    const ids = 捞到.filter((f) => 是整词(f, 对)).map((f) => f.id);
    for (const 段 of 分片(ids)) 长.push({ id: { in: 段 } });
    if (!ids.length) 长.push({ id: { in: [] } });
    return 长;
  };
  const 说明 = 还有 ? `缩写只搜了最近 ${读过} 条` : undefined;
  return { 任一: 查(词们), 原词: 查(词们.slice(0, 1)), 说明 };
}

/**
 * 一个关键词要搜哪些词：它自己 + 同组的其他词。
 * 不在表里就只搜它自己——**不猜**。
 * @param 企 企业版用自己那组词（T-1827），别的版本照旧
 */
export function 扩同义词(词: string, 企 = false): string[] {
  const w = 词.trim();
  if (!w) return [];
  if (企) return 扩企业词(w);
  const 命中 = 组.find((g) => g.some((x) => x === w || w.includes(x)));
  if (!命中) return [w];
  // 原词排第一：命中它的结果最该排在前面，也让调用方知道「用户问的是哪个」
  return [w, ...命中.filter((x) => x !== w)];
}

/**
 * 只列得下最近几条时，带原词的先列，剩下的位置再给同义词命中的（T-1236）：不然搜「样品」会被更新的「打样机」挤掉。
 * @param 查 按「另加的条件」取最近 n 条
 */
export async function 原词先列<T extends { id: string }>(词们: string[], 原词: Record<string, unknown>[], 最多: number, 查: (另加: Record<string, unknown>[], n: number) => Promise<T[]>): Promise<T[]> {
  if (词们.length < 2) return 查([], 最多);
  const 原 = await 查([原词.length ? { OR: 原词 } : { id: { in: [] } }], 最多);
  if (原.length >= 最多) return 原;
  // 取最近 最多 条里去掉原词已列的，够补满剩下的位置
  const 列过 = new Set(原.map((x) => x.id));
  return [...原, ...(await 查([], 最多)).filter((x) => !列过.has(x.id)).slice(0, 最多 - 原.length)];
}
