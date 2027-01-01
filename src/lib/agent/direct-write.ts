/**
 * 首页粘聊天记录 / 截图 → 认出唯一客户 → 直接写成该客户的一条跟进（Even E-1080 / E-1081，12-08）。
 *
 * 这里只**判定**「这一轮要不要让卡片自己点确认」，不写库：真正的写入仍然是卡片自己的 提交() →
 * applyProposal → saveFollowUp，权限、可见、查重、必挂项目、无意义沟通拦、留痕、撤销一行不少。
 * 判定不过 = 答案上不带「直写」，卡照旧等人点确认（与关着开关时一致）。
 *
 * 开关两个，没设就是关；直写键登记在能力表（T-0810），写入前确认跟着它走、不登记：
 *   - 功能开关 home-paste-direct-write：开了才可能直写。授权文件为「按授权」模式时，这个 key 要在启用功能里（或 "*"）才开。
 *   - 写入前确认 home-paste-confirm-first：开着 = 回到现有确认卡，不直写。默认关（Even：不要确认环节）。
 * 不看日期，只看开关。
 */
import { 别线公海只给名, 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";
import { 市场不分线 } from "@/lib/enterprise/pool-line-search";
import type { Prisma } from "@/generated/prisma";
import { prisma } from "../prisma";
import { 新功能开着 } from "../capability";
import { 读能力开关 } from "../capability-store";
import { 找人详, 像号码 } from "./find-name";
import { 显名列 } from "@/lib/biz-core/customer-title";
import type { Proposal } from "./proposals";

export const 直写功能键 = "home-paste-direct-write";
export const 写前确认键 = "home-paste-confirm-first";

/** 号码至少这么多位才算依据 */
const 号码最短 = 7;
const 名最短 = 2;
const 称呼尾 = ["经理", "老师", "老板", "总", "姐", "哥"];

/** 去分隔符、去 86 / 0086 前缀后的号码数字串 */
const 规整号 = (s: string) => s.replace(/\D/g, "").replace(/^(0086|86)(?=1\d{10}$)/, "");

/** 原话里每一段「像号码」的片段（各自规整，彼此不连）：时间、金额、别的数字不会被拼成一个号 */
function 原话号码们(原话: string): string[] {
  return (原话.match(/[+\d][\d \t　\-()（）]{5,}\d/g) ?? []).map(规整号).filter((p) => p.length >= 号码最短);
}

/** 联系人名太短，单独不足以认人：二字名，或去掉称呼（总 / 姐 / 哥 / 经理 / 老师 / 老板）后只剩 1 字 */
export function 是弱联系人名(名: string): boolean {
  const w = 名.replace(/[\s　]+/g, "");
  const n = [...w].length;
  if (n <= 2) return true;
  const 尾 = 称呼尾.find((t) => w.endsWith(t));
  return !!尾 && n - [...尾].length <= 1;
}

const 称呼尾们 = ["经理", "老师", "老板", "先生", "女士", "总", "姐", "哥", "工"];
/** 称呼型名字（姓 + 总 / 经理 / 老师 / 先生 / 女士 / 工 / 老板 等，尾巴前至多一个字）：只是称呼，不足以单独认人（飞书按昵称定客户用，首页判法不变） */
export function 是称呼型名(名: string): boolean {
  const w = 名.replace(/[\s　]+/g, "");
  const 尾 = 称呼尾们.find((t) => w.endsWith(t));
  return !!尾 && [...w].length - [...尾].length <= 1;
}

type 依据项 = { 词: string; 弱: boolean };

/** 汉字 / 假名 / 谚文：词与词之间不留空格，不按词边界判（中日文照旧） */
const 无词界 = "\\p{Script=Han}\\p{Script=Hiragana}\\p{Script=Katakana}\\p{Script=Hangul}";
/** 「词的一部分」的字符：任何文字的字母、数字、下划线（中日文除外），加 @；`.` 夹在两个词字符之间也算（邮箱、域名、文件名），句末句号不算 */
const 词字 = `(?:(?![${无词界}])[\\p{L}\\p{M}\\p{N}_])`;
const 是词字 = new RegExp(`^${词字}$`, "u");
const 转义 = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const 行内空白 = "[^\\S\\r\\n]+";

/** 规整键：全角转半角（NFKC）、去掉全部空白（含全角空格、NBSP、零宽）、转小写。名字、客户名两边都过这一把再比 */
export function 规整键(s: string): string {
  return (s ?? "").normalize("NFKC").replace(/[\s\u00a0\u3000\u200b-\u200d\ufeff]+/g, "").toLowerCase();
}
const 收空白 = (s: string) => (s ?? "").normalize("NFKC").replace(/[\s\u00a0\u3000\u200b-\u200d\ufeff]+/g, " ").trim();

/**
 * 名字在原话里的匹配式（空格宽松）：
 *   - 名字里相邻的词字符之间：名字写了空格 = 原话里至少一个空格（个数、全角半角、NBSP 随意，但不跨行）；名字没写 = 原话里也得连着。
 *     所以「Vishal Marlecha」认「vishal  marlecha」，不认「Vishal Marle cha」，也不认把别的词拼起来的「…al Ice」类假命中
 *   - 汉字等和别的字符之间的空格照旧忽略（含换行）
 *   - 名字两头是词字符（拉丁、西里尔等）时按词边界判：「Ali」不算「Alibaba」里的，也不算 alice@x.com / ali_report 里的
 * 调用方先把名字和原话都过 NFKC。区分大小写由 忽略大小写 决定。
 */
function 名字匹配式(名: string, 忽略大小写: boolean): RegExp {
  const 字 = [...收空白(名)];
  const 实 = 字.filter((c) => c !== " ");
  let 源 = "";
  let 前: string | null = null;
  let 隔 = false;
  for (const c of 字) {
    if (c === " ") {
      隔 = true;
      continue;
    }
    if (前 !== null) {
      const 都词 = 是词字.test(前) && 是词字.test(c);
      源 += 都词 ? (隔 ? 行内空白 : "") : "[\\s\u3000]*";
    }
    源 += 转义(c);
    前 = c;
    隔 = false;
  }
  const 头 = 实.length && 是词字.test(实[0]) ? `(?<!${词字}|@|${词字}\\.)` : "";
  const 尾 = 实.length && 是词字.test(实[实.length - 1]) ? `(?!${词字}|@|\\.${词字})` : "";
  return new RegExp(头 + 源 + 尾, 忽略大小写 ? "iu" : "u");
}

/** 单个拉丁词的名字（没有空白、全是拉丁字母 / 数字）：Will、May、Best 这类，常见英文词 */
const 是单拉丁词 = (名: string) => /^[\p{Script=Latin}\p{N}]+$/u.test(收空白(名));

function 取依据(原话: string, 客户: { name: string; shortName: string | null; customerNo: number | null }, 联系人们: { name: string; phone: string | null }[]): 依据项[] {
  const 出: 依据项[] = [];
  const 话 = 原话.normalize("NFKC");
  const 加 = (词: string, 弱: boolean) => {
    const 已 = 出.find((x) => x.词.toLowerCase() === 词.toLowerCase());
    if (!已) 出.push({ 词, 弱 });
    else if (已.弱 && !弱) 已.弱 = false;
  };
  const 试 = (词: string | null | undefined, 弱: boolean) => {
    // 词保留库里的原名（只把连续空白收成一个空格）：后面拿它回库里找人，去掉空格就找不到「Vishal Marlecha」这类了
    const 原 = (词 ?? "").replace(/[\s\u00a0\u3000]+/g, " ").trim();
    if ([...规整键(原)].length < 名最短) return;
    if (!名字匹配式(原, true).test(话)) return;
    // 单个拉丁词的名字（Will / May / Best…）：原话大小写和库里不一样，只算弱依据，不能单独认人；大小写一致仍是强依据
    加(原, 弱 || (是单拉丁词(原) && !名字匹配式(原, false).test(话)));
  };
  // 客户名 / 简称同样套弱名判定：两字个人客户名、「X总」类带称呼的简称不单独作强依据
  试(客户.name, 是弱联系人名(客户.name));
  试(客户.shortName, 客户.shortName ? 是弱联系人名(客户.shortName) : false);
  if (客户.customerNo != null) {
    const n = String(客户.customerNo).padStart(5, "0");
    // 后面不许再紧跟数字：NO.123456 不当 NO.12345
    if (new RegExp(`NO\\.${n}(?!\\d)`).test(话.replace(/\s+/g, "").toUpperCase())) 加(`NO.${n}`, false);
  }
  const 号们 = 原话号码们(话);
  for (const c of 联系人们) {
    试(c.name, 是弱联系人名(c.name));
    const p = 规整号(c.phone ?? "");
    if (p.length >= 号码最短 && 号们.includes(p)) 加(p, false);
  }
  return 出;
}

/**
 * 同名查全：按规整键比，找出「名字相等、或别人的名字更长且包含这个词」的别的客户（客户名 / 简称 / 联系人名）。
 * 别人的名字更短、被这个词包含的不算（原话写全名、卡也指向全名那位时，别处叫其中一截的不挡）；卡指向短名、别人是长名 = 多候选。
 * 先用库粗筛（不分大小写的 contains，限定层照旧生效），再在程序里按规整键比；不把整张表搬进内存：
 *   1. 整名（原写法、收空白后、去空白）各查一遍，不会被前缀挤掉；
 *   2. 前缀 + 名字里每个词，补空白 / 写法变体；
 *   3. 第 2 步撞到上限（常见姓名前两字同前缀的人多）：改成「名字里每个不同的字都要包含」继续收窄；
 *   4. 收窄后还是撞上限 = 看不全，按「多候选」保守处理（满 = true）。
 */
const 粗筛上限 = 500;
async function 同名客户们(词: string, 自己: string, 非别: Prisma.CustomerWhereInput | null): Promise<{ ids: string[]; 满: boolean }> {
  const k = 规整键(词);
  if (!k) return { ids: [], 满: false };
  const 字 = [...k];
  const 头数 = 字.slice(0, 3).every((c) => /[\p{Script=Latin}\p{N}]/u.test(c)) ? 3 : 2;
  const 收 = 收空白(词);
  const 整 = [...new Set([词, 收, 收.replace(/ /g, ""), k])].filter(Boolean);
  const 前缀 = [...new Set([字.slice(0, 头数).join(""), ...收.split(" ").filter((w) => [...w].length >= 2)])].slice(0, 5);
  const 各字 = [...new Set(字)].slice(0, 16);
  const 关系 = (名: string | null | undefined) => {
    const n = 规整键(名 ?? "");
    return n.length >= 2 && (n === k || n.includes(k));
  };
  type 条 = (f: "name" | "shortName") => object;
  const 或含 = (ws: string[]): 条 => (f) => ({ OR: ws.map((w) => ({ [f]: { contains: w } })) });
  const 且含 = (ws: string[]): 条 => (f) => ({ AND: ws.map((w) => ({ [f]: { contains: w } })) });
  const 命中 = new Set<string>();
  let 满 = false;
  const 一轮 = async (c: 条): Promise<boolean> => {
    const [按客户名, 按联系人] = await Promise.all([
      prisma.customer.findMany({ where: { id: { not: 自己 }, OR: [c("name"), c("shortName")] }, select: { id: true, name: true, shortName: true }, take: 粗筛上限 }),
      prisma.customer.findMany({
        // 别线公海客户的联系人姓名不进候选（非别 null = 不分线）
        where: { id: { not: 自己 }, contacts: { some: { deletedAt: null, ...c("name") } }, ...(非别 ? { AND: [非别] } : {}) },
        select: { id: true, contacts: { where: { deletedAt: null, ...c("name") }, select: { name: true } } },
        take: 粗筛上限,
      }),
    ]);
    for (const x of 按客户名) if (关系(x.name) || 关系(x.shortName)) 命中.add(x.id);
    for (const x of 按联系人) if (x.contacts.some((y) => 关系(y.name))) 命中.add(x.id);
    return 按客户名.length >= 粗筛上限 || 按联系人.length >= 粗筛上限;
  };
  if (await 一轮(或含(整))) 满 = true;
  if (await 一轮(或含(前缀))) {
    if (await 一轮(且含(各字))) 满 = true;
  }
  return { ids: [...命中], 满 };
}

/** 原话里出现了哪些「识别依据」：客户名 / 简称 / 编号 / 联系人名 / 联系人手机号，返回命中的词（用来再找一遍）。号码只认「原话里的某一段号码整段相等」 */
export function 原话里的依据(原话: string, 客户: { name: string; shortName: string | null; customerNo: number | null }, 联系人们: { name: string; phone: string | null }[]): string[] {
  return 取依据(原话, 客户, 联系人们).map((x) => x.词);
}

/**
 * 原话里的强依据名（飞书总闸数人用）：只取 认客户 用来认人的强依据词里的「名字」（客户名 / 简称 / 联系人名）；
 * 弱名（二字名、「王经理」类称呼）和号码、编号不算。只导出，不改 认客户 的判法。
 */
export function 原话里的强依据名(原话: string, 客户: { name: string; shortName: string | null; customerNo: number | null }, 联系人们: { name: string; phone: string | null }[]): string[] {
  return 取依据(原话, 客户, 联系人们)
    .filter((x) => !x.弱 && !/^NO\.\d+$/.test(x.词) && !像号码(x.词) && !/^\d+$/.test(x.词))
    .map((x) => x.词);
}

/** 入口标记：判定与入口无关，入口只决定「谁来执行写」（首页 = 卡片自动确认；飞书 = 服务端按发送人写，下一单接） */
export type 入口 = "首页AI框" | "飞书";

/**
 * 与入口无关的共用核心（总控 12-08 补充口径）：输入 = 文本 / 识别后的文字 + 发送人 + 入口 + 模型出的那张跟进卡，
 * 输出 = 认出唯一一位 / 多候选 / 没认出（结构化，入口自己决定怎么说、写给谁看）。不写库。
 */
export type 认客户结果 =
  | { 状态: "唯一"; 客户id: string; 卡id: string }
  | { 状态: "多候选"; 候选: string[] }
  /** 认出了唯一一位，但「写入前确认」开着：只告诉调用方认出了谁，**不许当成可以直写**（判直写 / 飞书直写都只认「唯一」） */
  | { 状态: "要确认"; 客户id: string; 卡id: string }
  | { 状态: "没认出"; 原因: "关" | "不是一张跟进卡" | "卡指向不同客户或有别种卡" | "客户看不到" | "原话里没依据" };

export async function 认客户(入: { 原话: string; 卡们: Proposal[]; 我: string; 号: (p: string | null) => string | null; 按客户?: (customerId: string | null | undefined) => <T extends string | null>(p: T) => T; 入口: 入口; 切换视图?: boolean; 名片?: boolean }): Promise<认客户结果> {
  if (!新功能开着(直写功能键)) return { 状态: "没认出", 原因: "关" };
  if (入.切换视图 || 入.名片) return { 状态: "没认出", 原因: "关" };
  // 恰好一张跟进卡；其余只许是同一位客户的待办卡（add_plan），别种卡（改档案、改状态、别的客户的卡…）一出现就不直写。两张以上跟进卡照旧不直写
  const 跟进们 = 入.卡们.filter((c) => c.kind === "add_followup");
  if (跟进们.length !== 1) return { 状态: "没认出", 原因: "不是一张跟进卡" };
  const 卡 = 跟进们[0];
  if (入.卡们.some((c) => c !== 卡 && (c.kind !== "add_plan" || c.customerId !== 卡.customerId))) return { 状态: "没认出", 原因: "卡指向不同客户或有别种卡" };
  const 客户 = await prisma.customer.findFirst({
    where: { id: 卡.customerId },
    select: { ...显名列, contacts: { where: { deletedAt: null }, select: { name: true, phone: true }, take: 50 } },
  });
  if (!客户) return { 状态: "没认出", 原因: "客户看不到" };
  // 别业务线的公海客户：联系人姓名当没搜到（E-881），只认客户名
  const 照搜 = await 市场不分线(入.我), 非别 = 照搜 ? null : await 非别线公海客户条件(入.我);
  const 别线 = !照搜 && (await 别线公海只给名(入.我, [卡.customerId!])).size > 0;
  const 依据 = 取依据(入.原话, 客户, 别线 ? [] : 客户.contacts);
  if (!依据.length) return { 状态: "没认出", 原因: "原话里没依据" };
  let 强唯一 = 0;
  for (const { 词, 弱 } of 依据) {
    // 弱依据（二字名、称呼）只作陪衬：不单独查，也不能单独认人；它本身就是这位客户的联系人，指向同一客户
    if (弱) continue;
    const r = await 找人详(词, 入.号, undefined, 入.我, 入.按客户);
    // 谁也算同名：客户表命中 + 联系人表命中里带的客户id（找人详 只给限定层看得见的）+ 按规整键查全的重名 / 包含 + 这一位自己
    // （词本来就取自这一位的名字，库里空白写法不同时 找人详 可能找不到它，不能因此当零命中）
    const 命中联系人客户 = (r.命中.find((h) => h.表 === "联系人")?.记录 ?? []).map((x) => (x.客户id ? String(x.客户id) : "")).filter(Boolean);
    const { ids: 同名, 满 } = 像号码(词) || /^NO\.\d+$/.test(词) ? { ids: [] as string[], 满: false } : await 同名客户们(词, 客户.id, 非别);
    const ids = [...new Set([...(r.命中.find((h) => h.表 === "客户")?.记录 ?? []).map((x) => String(x.id)), ...命中联系人客户, ...同名, 客户.id])];
    // 多候选时 AI 认的那一位排第一（卡只放前 5 位，不能被挤出去）
    if (ids.length !== 1 || 满) return { 状态: "多候选", 候选: [客户.id, ...ids.filter((i) => i !== 客户.id)] };
    强唯一++;
  }
  if (!强唯一) return { 状态: "没认出", 原因: "原话里没依据" };
  // 确认开关直接读开关值，不经授权层：按授权模式下它没进「启用功能」时，经授权层会读成关 = 绕过确认。认人照做，只是最后不给「唯一」
  if (读能力开关(写前确认键) === true) return { 状态: "要确认", 客户id: 客户.id, 卡id: 卡.id };
  return { 状态: "唯一", 客户id: 客户.id, 卡id: 卡.id };
}

/** 首页入口：只要判定「唯一」就让卡片自己点确认；其余照旧等人 */
export async function 判直写(入: Omit<Parameters<typeof 认客户>[0], "入口">): Promise<{ 直写: true; 卡id: string } | { 直写: false; 结果: 认客户结果 }> {
  const r = await 认客户({ ...入, 入口: "首页AI框" });
  return r.状态 === "唯一" ? { 直写: true, 卡id: r.卡id } : { 直写: false, 结果: r };
}

/** 原话像不像一段粘进来的聊天（和 Composer 的「三行以上、六十字以上」同一个形状）：只用来决定「认不出时要不要补一句没写入」 */
export function 像粘贴的聊天(原话: string): boolean {
  const 行 = 原话.split(/\r?\n/).filter((l) => l.trim()).length;
  return 行 >= 3 && [...原话].length >= 60;
}

export const 没认出话 = "没能认出这是哪一位客户，所以没有写入任何跟进。请在话里带上客户名、联系人名或手机号再发一次，或到客户页去记。";

export { 像号码 };
