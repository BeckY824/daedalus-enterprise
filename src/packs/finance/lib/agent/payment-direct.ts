/**
 * 问回款由程序直接答：靠提示词约束模型改了三轮，真模型仍会补一句「已回款 ¥0」、算错还差多少、把别人的数进「你名下」。
 * 认得出的几种问法不问模型：数只用 回款合计（和数据页同一算法）算好的，可见范围走 query_records 同一套出口。
 * 宁可少接：带时间段、为什么、指代、两件事、对上几位不同客户的，一律返回 null 照旧交给模型。
 * 比较只接「两位客户谁回款多」（T-1256），见 比两位。
 * 不说还差多少、应收多少；任何情况不写 0 元。
 */
import { 读客户, 读人员, 读项目, 事务里读 } from "@/lib/pack-read";
import { 分段查 } from "@/lib/sql-chunk";
import dayjs from "dayjs";
import { 包库 } from "@/lib/pack-db";
import { 合计文字 } from "@/lib/currency";
import { 要写东西 } from "@/lib/agent/empty-answer";
import { 看全部 } from "@/lib/team-scope";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 露客户条件 } from "@/lib/project-core/list";
import { 在公海的客户们 } from "@/lib/enterprise/phone-mask";
import type { Prisma } from "@/generated/prisma";
import type { BusinessConfig } from "@/lib/business-config";
import type { 提到的客户 } from "@/lib/agent/run";
import type { ToolContext } from "@/lib/agent/tool-context";
import { TOOLS } from "@/lib/agent/tools";
import { 回款合计, type 回款料 } from "@/packs/finance/lib/agent/payment-totals";

const prisma = 包库("财务");

/** 疑 = 名字里带「公司」「合同」这类字，可能问的不只是名字：只在原样等于一位客户或一个项目时接。
 *  类 = 末尾是「客户」「项目」又没带引号（「重点客户」「本地的项目」），多半问的是一类：要原样相等，或「客户 + 项目里的词」对得上才接。整个名字正好在一对引号里的不受这两条限制 */
export type 回款问法 = { 我: boolean; 名: string; 明细: boolean; 疑?: true; 类?: true };

const 套话 = /^(?:请问|请|麻烦|劳驾|帮我|帮忙|给我|替我|我想知道|我想问|想问|想知道|告诉我|问一下|问下|查一下|查下|查查|查询|查(?=项目|客户|[「“"])|看一下|看下|看看|一下|[，,：:\s])+/;
const 总 = "(?:一共|总共|总计|累计|目前|现在|到现在|到目前为止|已经|已)*";
const 问多少 = `${总}(?:(?:回了|收了|到账了?)多少(?:回款|款项|款|钱)?|(?:的)?回款(?:金额|总额|合计)?(?:了)?(?:是)?多少(?:钱)?|有回款(?:吗|么|没有?)|有没有回款|回款了(?:吗|么|没有?)|回过款(?:吗|么)|(?:有|回了)?(?:几笔|多少笔)(?:回款|款))`;
const 问明细 = `${总}(?:的回款(?:明细|记录|情况)?|回款(?:明细|记录|情况))(?:是什么|有哪些|怎么样)?`;
/** 句尾：语气词最多两个（「呢呀」），再跟标点 */
const 尾 = "(?:呢|啊|呀|吗|吧|嘛|啦){0,2}[？?。！!\\s]*$";
const 我问 = new RegExp(`^我(?:的)?${总}(?:(?:有)?(?:几笔|多少笔)回款|(?:回了|收了)多少(?:回款|款|钱)?|(?:的)?(?:总)?回款(?:总额|合计)?(?:是)?多少(?:钱)?|有多少回款)${尾}`);
const 名问 = new RegExp(`^(.{2,40}?)(?:(${问多少})|(${问明细}))${尾}`);
/** 名字那一段里出现这些 = 问的不只是「这个名字回了多少款」 */
const 不接 = /今天|昨天|前天|明天|本周|这周|上周|下周|本月|这个?月|上个?月|下个?月|月份|今年|去年|前年|明年|季度|半年|最近|近期|以来|之后|之前|以后|以前|期间|[0-9０-９一二三四五六七八九十]+\s*(?:月|年|号|日|天|周)|比|最多|最少|排名|哪|谁|为什么|为啥|怎么|是否|能不能|那个|这个|这些|那些|它|他|她|上面|刚才|其中|另一|别的|其他|其它|该|我|你|咱|大家|团队|同事|名下|负责|所有|全部|整体|各|每|[，,。；;？?！!、\n]|和|跟|与|及|还|另外|顺便|没|未|不|应收|欠|差|合同|订单|开票|发票|退款|预计|计划|催|跟进|登记|录入|提醒|确认|核对|对账|汇总|统计|导出|^[记删改加]|业务线|公海|内贸|外贸|线索|商机|渠道|(?:公司|部|组|区|类)$/;

/** 只认整句；认不出返回 null */
export function 认回款问法(问: string): 回款问法 | null {
  const q = 问.trim().replace(套话, "");
  if (q.length > 60 || 要写东西(q)) return null;
  if (我问.test(q)) return { 我: true, 名: "", 明细: false };
  const m = 名问.exec(q);
  if (!m) return null;
  const 引 = /^(?:项目|客户)?[「『“《【"＂'‘][^「」『』“”《》【】"＂'‘’]+[」』”》】"＂'’]$/.test(m[1].trim());
  let 类 = false;
  const 名 = m[1].replace(/^(?:项目|客户)(?=[「『“《【"])/, "").replace(/[「」『』“”《》【】"＂'‘’]/g, "").trim()
    .replace(/^(?:项目|客户)(?:[:：\s]+|(?=.{4}))/, "").replace(/的$/, "")
    .replace(/(?:这个|这家|这一个)(?:项目|客户|单子)?$/, "").replace(/(?:项目|客户)$/, () => { 类 = !引; return ""; }).replace(/的$/, "").replace(/(?:一共|总共|总计|累计|目前|现在|到现在)+$/, "").trim();
  if (名.length < 2) return null;
  return { 我: false, 名, 明细: /明细|记录/.test(m[3] ?? ""), ...(!引 && 不接.test(名) ? { 疑: true as const } : {}), ...(类 ? { 类: true as const } : {}) };
}

type 一组 = Record<string, unknown>;
type 查到 = { data: 一组; 料: 回款料 };
type 条 = { 字段: string; 值: string };

async function 查(条件: 条[], o: { userId: string; userName: string; b: BusinessConfig; 问: string }): Promise<查到 | null> {
  let 料: 回款料 | undefined;
  const ctx = { userId: o.userId, userName: o.userName, 问题: o.问, b: o.b, recordOffset: 0, proposals: [], 收回款: (x: 回款料) => { 料 = x; } } as unknown as ToolContext;
  const r = await TOOLS.find((t) => t.name === "query_records")!.run({ 表: "项目回款", 条件: 条件.map((c) => ({ ...c, 运算: "包含" })), 取: 1 }, ctx);
  const data = r.data as 一组;
  return 料?.问到?.项目们.length ? { data, 料 } : null;
}

const 号串 = (x: 查到) => x.料.问到!.项目们.map((p) => p.id).sort().join(",");
const 客户数 = (x: 查到) => new Set(x.料.问到!.项目们.map((p) => p.customerId)).size;

/** 名字对上哪一批项目：项目名、客户名、「客户 + 项目里的词」。"分不清" = 交给模型；null = 没对上 */
async function 对名字(名: string, o: Parameters<typeof 查>[1], 疑 = false, 类 = false): Promise<查到 | "分不清" | null> {
  // 名字正好是某位客户的全称或简称（建项目默认同名）：按客户算。看不看得到仍由查询那一层判
  const 正好 = await 读客户("财务").customer.findMany({ where: { OR: [{ name: 名 }, { shortName: 名 }] }, select: { id: true, name: true }, take: 5 });
  const 认到: 查到[] = [];
  for (const c of 正好) {
    const r = await 查([{ 字段: "客户名称", 值: c.name }], o);
    if (r?.料.问到!.项目们.some((p) => p.customerId === c.id)) 认到.push(r);
  }
  if (认到.length) return 认到.length === 1 && 客户数(认到[0]) === 1 ? 认到[0] : "分不清";
  const 按项目 = await 查([{ 字段: "项目名称", 值: 名 }], o);
  const 项目原样 = 按项目?.料.问到!.项目们.every((p) => p.项目 === 名) ? 按项目 : null;
  if (项目原样 && (疑 || 类)) return 项目原样;
  if (疑) return "分不清";
  if (!类) {
    const 按客户 = await 查([{ 字段: "客户名称", 值: 名 }], o);
    if (按客户 && 客户数(按客户) > 1) return "分不清";
    if (按项目 && 按客户) {
      if (按项目.料.问到!.项目们.some((p) => p.项目 === 名)) return 按项目;
      const 客 = new Set(按客户.料.问到!.项目们.map((p) => p.id));
      return 按项目.料.问到!.项目们.every((p) => 客.has(p.id)) ? 按客户 : "分不清";
    }
    if (按项目 || 按客户) return 按项目 ?? 按客户;
  }
  const 切 = 名.lastIndexOf("的");
  const 切点 = 切 > 0 ? [[名.slice(0, 切), 名.slice(切 + 1)]] : Array.from({ length: Math.max(0, Math.min(名.length, 24) - 3) }, (_, i) => [名.slice(0, i + 2), 名.slice(i + 2)]);
  const 中: 查到[] = [];
  for (const [客, 词] of 切点) {
    if (客.length < (类 ? 3 : 2) || 词.length < 2) continue;
    const r = await 查([{ 字段: "客户名称", 值: 客 }, { 字段: "项目名称", 值: 词 }], o);
    if (r) 中.push(r);
  }
  if (!中.length) return null;
  return 中.every((x) => 客户数(x) === 1 && 号串(x) === 号串(中[0])) ? 中[0] : "分不清";
}

/** 是同事或部门的名字：问的是人，不是项目、客户 */
const 是人或部门 = async (名: string) => (await 读人员("财务").user.count({ where: { name: 名 } })) + (await 事务里读("财务", "人员", prisma).entDept.count({ where: { name: 名 } })) > 0;

type 笔 = 回款料["笔"][number];
const 钱 = (x: { amount: number; currency: string }, 本位币: string) => 合计文字([{ 币种: x.currency, 合计: x.amount }], 本位币);
const 逐笔 = (笔们: 笔[], 本位币: string, 缩 = "", 项目名?: (x: 笔) => string) =>
  笔们.map((x) => `${缩}- ${dayjs(x.paidAt).format("YYYY-MM-DD")} ${钱(x, 本位币)}${项目名 ? `（项目「${项目名(x)}」）` : ""}`).join("\n");
/** 外币没折算的到账：照原币写 */
const 原币话 = (笔们: 笔[], 本位币: string) => `有到账 ${笔们.length} 笔，共 ${合计文字([...new Set(笔们.map((x) => x.currency))].map((币种) => ({ 币种, 合计: 笔们.filter((x) => x.currency === 币种).reduce((n, x) => n + x.amount, 0) })), 本位币)}，没有折算成 ${本位币}、没计入合计`;
const 去外币句 = (口径: string[]) => 口径.filter((s) => !/别的币种|没有汇率/.test(s));
const 要列 = (明细: boolean, n: number) => n > 0 && (明细 || n === 2 || n === 3);
/** 合计那几个数照抄 回款合计 算好的；退完了不写 0 */
const 数话 = (组: 一组, 笔数: number) => {
  if (!组.净回款) return `已回款 ${组.已回款}，共 ${笔数} 笔`;
  const 头 = `到账 ${组.到账合计}（${笔数} 笔），已确认退款 ${组.退款合计}`;
  return /[1-9]/.test(String(组.净回款)) ? `${头}，净回款 ${组.净回款}` : `${头}，到账已全部退掉`;
};
const 另说 = (口径: unknown) => String(口径 ?? "").split("；").filter((s) => /^(另有|退款算|其中)/.test(s))
  .map((s) => s.replace("（明细里标了「不计入合计」）", "").replace("同数据页不计入", "不计入"));
const 另句 = (话: string[]) => (话.length ? `\n\n${话.join("；")}。` : "");
const 外币话 = (笔们: 笔[], 本位币: string) => (笔们.some((x) => x.currency !== 本位币) ? [`外币按各笔款到日汇率折成 ${本位币}`] : []);

function 退款行(data: 一组, 本位币: string): string {
  const 们 = (data.退款明细 ?? []) as { 所属项目: string; 退款金额: number; 币种: string; 退款日期?: string }[];
  if (!们.length) return "";
  return `\n\n退款：\n${们.map((r) => `- ${r.退款日期 ?? "日期未记"} ${钱({ amount: r.退款金额, currency: r.币种 }, 本位币)}（项目「${r.所属项目}」）`).join("\n")}${data.退款明细只列 ? `\n${data.退款明细只列}` : ""}`;
}

async function 我的(o: { userId: string; b: BusinessConfig }, 明细: boolean): Promise<string> {
  let 料: 回款料 | undefined;
  const data = await 回款合计({ project: { is: { ownerId: o.userId } } }, o.b.currency, await 开AI口(o.userId), new Map(), o.userId, false, true, undefined, false, (x) => { 料 = x; });
  const 组 = data.回款合计 as 一组, 笔们 = 料!.笔, 本位币 = o.b.currency;
  const 口径 = 另说(组.口径);
  if (!笔们.length && 料!.未折.length) return `您负责的项目${原币话(料!.未折, 本位币)}。${要列(明细, 料!.未折.length) ? `\n\n${逐笔(料!.未折, 本位币)}` : ""}${另句(去外币句(口径))}`;
  if (!笔们.length) return `您负责的项目目前没有${口径.length ? "计入合计的回款" : "回款记录"}。${另句(口径)}`;
  const 打 = await 名字打码器(o.userId);
  return `您负责的项目：${数话(组, 笔们.length)}。${要列(明细, 笔们.length) ? `\n\n${逐笔(笔们, 本位币, "", (x) => 打.名(x.项目))}` : ""}${退款行(data, 本位币)}${另句([...外币话(笔们, 本位币), ...口径])}`;
}

/** 合计算的是哪几个项目、怎么称呼它们；单问一位和两位比较用同一套写法 */
function 算哪些(料: 回款料, 打: Awaited<ReturnType<typeof 名字打码器>>) {
  const 项目们 = 料.问到!.项目们;
  const 客名 = (p: (typeof 项目们)[number]) => (p.客户 ? 打.名(p.客户, p.customerId) : "");
  const 称 = (p: (typeof 项目们)[number]) => `项目「${打.名(p.项目, p.customerId)}」${p.客户 ? `（客户「${客名(p)}」）` : ""}`;
  const 名们 = (们: typeof 项目们) => 们.map((p) => `「${打.名(p.项目, p.customerId)}」`).join("");
  const 看得到 = 项目们.filter((p) => !p.钱看不到), 内 = 看得到.filter((p) => 料.计项目.has(p.id)), 计 = 内.length ? 内 : 看得到, 外 = 内.length ? 看得到.filter((p) => !料.计项目.has(p.id)) : [], 藏 = 项目们.filter((p) => p.钱看不到);
  const 主 = !计.length ? "" : 计.length === 1 ? 称(计[0]) : `客户「${客名(计[0])}」的 ${计.length} 个项目${名们(计)}合计`;
  const 外话 = 外.length ? [`项目${名们(外)}在公海或建档在统计起算日前，不计入合计`] : [];
  return { 客名, 称, 名们, 计, 藏, 主, 外话 };
}

async function 成文(x: 查到, 明细: boolean, userId: string, 本位币: string): Promise<{ text: string; customers: 提到的客户[] }> {
  const { data, 料 } = x, 问到 = 料.问到!;
  const 打 = await 名字打码器(userId);
  const { 客名, 称, 名们, 计, 藏, 主, 外话 } = 算哪些(料, 打);
  const customers = [...new Map(问到.项目们.filter((p) => p.客户).map((p) => [p.customerId, { id: p.customerId, name: 客名(p), followStatus: "" }])).values()];
  const 认错 = 问到.不是这位客户的 ? 打.名(问到.不是这位客户的.名) : "";
  const 回 = (text: string) => ({ text: `${认错 ? `按项目名「${认错}」对上的，不是客户「${认错}」的：` : ""}${text}`, customers });
  if (typeof data.没有到账 === "string") return 回(data.没有到账);
  if (data.各项目回款) {
    const 全段 = (data.各项目回款 as 一组[]).map((组, i) => {
      const p = 问到.项目们[i], 外币 = 料.未折.filter((y) => y.projectId === p.id), 笔们 = 料.笔.filter((y) => y.projectId === p.id), 口径 = 另说(组.口径);
      if (p.钱看不到) return `- ${称(p)}：回款金额您看不到`;
      if (!笔们.length && 外币.length) {
        const 剩 = 去外币句(口径);
        return `- ${称(p)}：${原币话(外币, 本位币)}${剩.length ? `（${剩.join("；")}）` : ""}${要列(明细, 外币.length) ? `\n${逐笔(外币, 本位币, "  ")}` : ""}`;
      }
      if (!笔们.length) return `- ${称(p)}：没有${口径.length ? "计入合计的回款" : "回款记录"}${口径.length ? `（${口径.join("；")}）` : ""}`;
      const 尾话 = [...外币话(笔们, 本位币), ...口径];
      return `- ${称(p)}：${数话(组, 笔们.length)}${尾话.length ? `（${尾话.join("；")}）` : ""}${要列(明细, 笔们.length) ? `\n${逐笔(笔们, 本位币, "  ")}` : ""}`;
    });
    // 公海、起算日前的项目不数进「N 个项目」，另起一段
    const 内 = 问到.项目们.map((p) => p.钱看不到 || 料.计项目.has(p.id)), 有内 = 内.some(Boolean);
    const 段 = 全段.filter((_, i) => !有内 || 内[i]), 外 = 有内 ? 全段.filter((_, i) => !内[i]) : [];
    return 回(`${段.length > 1 ? `对上了 ${段.length} 个项目，分开列，不合计：\n\n` : ""}${段.join("\n")}${外.length ? `\n\n另有公海或统计起算日前的项目，不计入合计：\n${外.join("\n")}` : ""}${退款行(data, 本位币)}`);
  }
  const 组 = data.回款合计 as 一组;
  if (!计.length) return 回(`${名们(藏)}的回款金额您看不到。`);
  const 口径 = [...另说(组.口径), ...(藏.length ? [`${名们(藏)}的回款金额您看不到，没计入`] : []), ...外话];
  const 笔们 = 料.笔;
  if (!笔们.length && 料.未折.length) return 回(`${主}${原币话(料.未折, 本位币)}。${要列(明细, 料.未折.length) ? `\n\n${逐笔(料.未折, 本位币)}` : ""}${另句(去外币句(口径))}`);
  if (!笔们.length) return 回(`${主}没有计入合计的回款。${另句(口径)}`);
  const 哪个 = 计.length > 1 ? (y: 笔) => 打.名(y.项目, 计.find((p) => p.id === y.projectId)?.customerId) : undefined;
  return 回(`${主}${数话(组, 笔们.length)}。${要列(明细, 笔们.length) ? `\n\n${逐笔(笔们, 本位币, "", 哪个)}` : ""}${退款行(data, 本位币)}${另句([...外币话(笔们, 本位币), ...口径])}`);
}

const 问比 = new RegExp(`^(.{5,80}?)(?:哪个|哪位|哪家|谁)(?:的)?(?:回款|回的款|回了(?:的)?款)(?:的)?(?:更)?(?:多|少)(?:一点|一些)?${尾}`);
const 比一下 = new RegExp(`^(?:比较|对比|比)(?:一下|下)?(.{5,80}?)的回款(?:金额|情况)?${尾}`);

type 一位 = { id: string; 归本人: boolean; 查到: 查到 };

const 公司后缀 = /(?:集团)?(?:股份)?有限(?:责任)?公司$|集团$|公司$/;

/** 比较只认完整客户名、简称，或去掉公司后缀的名字（只含其中几个字不认）：对到两位、对不上、这位的名字或任一项目的钱看不到 = null */
async function 认客户(名: string, o: Parameters<typeof 查>[1]): Promise<一位 | null> {
  if (名.length < 2 || (await 是人或部门(名))) return null;
  const select = { id: true, name: true, shortName: true, salesOwnerId: true } as const;
  // 客户归同事、本人在下面有项目的也认（客户名项目页本来就给看，同 露客户；公海客户名要打码，不在内）
  const 找 = async (where: Prisma.CustomerWhereInput) => {
    const 看得到 = await 读客户("财务").customer.findMany({ where, select });
    const 项目的 = (await 读项目("财务").project.findMany({ where: { ownerId: o.userId, ...项目不在公海, deletedAt: null, customer: { is: where } }, select: { customer: { select } } })).map((p) => p.customer);
    const 藏 = await 在公海的客户们(项目的.map((c) => c.id));
    return [...new Map([...看得到, ...项目的.filter((c) => !藏.has(c.id))].map((c) => [c.id, c])).values()];
  };
  let 们 = await 找({ OR: [{ name: 名 }, { shortName: 名 }] });
  if (!们.length) 们 = (await 找({ OR: [{ name: { startsWith: 名 } }, { shortName: { startsWith: 名 } }] }))
    .filter((x) => [x.name, x.shortName].some((n) => n?.replace(公司后缀, "") === 名));
  if (们.length !== 1 || !们[0].name) return null;
  const c = 们[0], r = await 查([{ 字段: "客户名称", 值: c.name! }], o);
  const 问到 = r?.料.问到;
  if (!r || !问到 || 问到.没列 || !问到.项目们.every((p) => p.customerId === c.id && p.客户 && !p.钱看不到)) return null;
  return { id: c.id, 归本人: c.salesOwnerId === o.userId, 查到: r };
}

/** 名字里可能本来就带「和」「与」「跟」：整段就是一位客户、或者切得出不止一种，都不接 */
async function 认两位(段: string, o: Parameters<typeof 查>[1]): Promise<[一位, 一位] | null> {
  const 净 = (s: string) => s.replace(/[「」『』“”《》【】"＂'‘’]/g, "").trim();
  if (await 认客户(净(段), o)) return null;
  const 中: [一位, 一位][] = [];
  for (const m of 段.matchAll(/[和与跟]/g)) {
    const 甲 = await 认客户(净(段.slice(0, m.index)), o);
    const 乙 = 甲 && (await 认客户(净(段.slice(m.index + 1)), o));
    if (甲 && 乙 && 甲.id !== 乙.id) 中.push([甲, 乙]);
  }
  return 中.length === 1 ? 中[0] : null;
}

/** 两位客户比回款：数就是单问一位时的那份合计。任一方有没计入合计的回款，只给数和口径、不比；一方没有回款记录不下结论。
 *  提问人全都看得到的不写口径前缀（T-1416）。别人结论前固定带「按您看得到的项目算」，有没有看不到的项目都带；真有看不到的，末尾再说一句，不报几个、不报名字和金额。
 *  有一位客户不归本人、本人又不是什么都看得到的：只写「只按您看得到的项目算。」，有没有同事的项目不透出（T-1416） */
async function 比两位(两: [一位, 一位], userId: string, 本位币: string): Promise<{ text: string; customers: 提到的客户[] }> {
  const 打 = await 名字打码器(userId);
  const 们 = 两.map((x) => {
    const { data, 料 } = x.查到, { 客名, 计, 主, 外话 } = 算哪些(料, 打), 名 = 客名(计[0]);
    const 组 = (data.回款合计 ?? {}) as 一组, 口径 = 另说(组.口径);
    const 话 = [...外币话(料.笔, 本位币), ...(料.未折.length ? 去外币句(口径) : 口径), ...外话];
    const 款 = [
      ...(料.笔.length ? [数话(组, 料.笔.length)] : []),
      ...(料.未折.length ? [原币话(料.未折, 本位币)] : []),
    ].join("；另");
    // 净额从合计文字里取回数，不另算
    const 数 = 料.笔.length ? Number(String(组.净回款 ?? 组.已回款).replace(/[^\d.-]/g, "")) : null;
    const 外币 = 料.未折.length > 0 || 口径.some((s) => /外币退款/.test(s));
    return {
      id: x.id, 名, 数, 外币, 缺: 口径.some((s) => s.startsWith("另有")),
      行: `- ${款 ? 主 : 主.replace(/合计$/, "")}：${款 || (口径.length ? "没有计入合计的回款" : "没有回款记录")}${话.length ? `（${话.join("；")}）` : ""}`,
    };
  });
  const [甲, 乙] = 们;
  let 结 = "";
  if (甲.外币 || 乙.外币) 结 = "有没折算的外币，不比大小。";
  else if (甲.缺 || 乙.缺) 结 = "有回款没计入合计，不比大小。";
  else if (甲.数 !== null && 乙.数 !== null) {
    const 差 = Math.round((甲.数 - 乙.数) * 100) / 100;
    const [多, 少] = 差 > 0 ? [甲, 乙] : [乙, 甲];
    结 = 差 ? `客户「${多.名}」回款多，比客户「${少.名}」多 ${钱({ amount: Math.abs(差), currency: 本位币 }, 本位币)}。` : "两位回款一样多。";
  }
  const 行们 = 们.map((x) => x.行).join("\n");
  const customers = 们.map((x) => ({ id: x.id, name: x.名, followStatus: "" }));
  const 有看不到的范围 = await 露客户条件({ id: userId });
  if (有看不到的范围 && 两.some((x) => !x.归本人)) return { text: `${行们}\n\n${结}只按您看得到的项目算。`, customers };
  // 查到的项目之外、这两位名下还有不在公海的项目 = 按可见范围没给本人的
  const 查到的 = 两.flatMap((x) => x.查到.料.问到!.项目们.map((p) => p.id));
  const 口 = await 开AI口(userId);
  const 有没算的 = await (await 看全部(() => 分段查(两.map((x) => x.id), (段) => 读项目("财务").project.findMany({ where: 口.项目({ customerId: { in: 段 }, deletedAt: null, ...项目不在公海 }), select: { id: true } })))).some((p) => !查到的.includes(p.id));
  const 尾 = `${有看不到的范围 ? `按您看得到的项目算${结 ? `，${结}` : "。"}` : 结}${有没算的 ? "还有同事的项目没算在内。" : ""}`;
  return { text: [行们, 尾].filter(Boolean).join("\n\n"), customers };
}

export async function 回款直答(o: { 问: string; user: { id: string; name: string }; b: BusinessConfig }): Promise<{ text: string; customers: 提到的客户[] } | null> {
  const who = { userId: o.user.id, userName: o.user.name, b: o.b, 问: o.问 };
  const q = o.问.trim().replace(套话, "");
  const 比 = 要写东西(q) ? null : (问比.exec(q) ?? 比一下.exec(q));
  // 认不出两位就照单问走：名字本身以「比」开头的客户问回款，不能在这里挡掉
  const 两 = 比 && (await 认两位(比[1], who));
  if (两) return 比两位(两, o.user.id, o.b.currency);
  const 问法 = 认回款问法(o.问);
  if (!问法) return null;
  if (问法.我) return { text: await 我的(who, 问法.明细), customers: [] };
  if (await 是人或部门(问法.名)) return null;
  const 中 = await 对名字(问法.名, who, 问法.疑, 问法.类);
  if (中 === "分不清" || (中 && 中.料.问到!.没列)) return null;
  // 对不上名字多半是话里还带着别的字（「那边」「尾款」「这个月」），程序不说「没找到」，交给模型
  if (!中) return null;
  return 成文(中, 问法.明细, o.user.id, o.b.currency);
}
