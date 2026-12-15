/**
 * 首页粘聊天记录 / 截图 → 认出唯一客户 → 直接写成该客户的一条跟进（Even E-1080 / E-1081，12-08）。
 *
 * 这里只**判定**「这一轮要不要让卡片自己点确认」，不写库：真正的写入仍然是卡片自己的 提交() →
 * applyProposal → saveFollowUp，权限、可见、查重、必挂项目、无意义沟通拦、留痕、撤销一行不少。
 * 判定不过 = 答案上不带「直写」，卡照旧等人点确认（与关着开关时一致）。
 *
 * 开关两个，都是**未登记**的字符串 key（白名单底座 PR 另行；登记前先用未登记 key，部署即暗上，没设就是关）：
 *   - 功能开关 home-paste-direct-write：开了才可能直写。授权文件为「按授权」模式时，这个 key 要在启用功能里（或 "*"）才开。
 *   - 写入前确认 home-paste-confirm-first：开着 = 回到现有确认卡，不直写。默认关（Even：不要确认环节）。
 * 不看日期，只看开关。
 */
import { prisma } from "../prisma";
import { 新功能开着 } from "../capability";
import { 读能力开关 } from "../capability-store";
import { 找人详, 像号码 } from "./find-name";
import { 显名列 } from "../enterprise/customer-title";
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

type 依据项 = { 词: string; 弱: boolean };

const 字母数字 = /[\p{Script=Latin}\p{N}]/u;
const 转义 = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 名字在原话里的匹配式（大小写不敏感，空格宽松）：
 *   - 名字里相邻的拉丁字母 / 数字之间：名字写了空格 = 原话里至少一个空格（个数、全角半角随意，但不跨行）；名字没写 = 原话里也得连着。
 *     所以「Vishal Marlecha」认「vishal  marlecha」，不认「Vishal Marle cha」，也不认把别的词拼起来的「…al Ice」类假命中
 *   - 汉字等和别的字符之间的空格照旧忽略（含换行）
 *   - 名字两头是拉丁字母 / 数字时按词边界判：「Ali」不算「Alibaba」里的
 */
function 名字匹配式(名: string): RegExp {
  const 字 = [...名.replace(/[\s　]+/g, " ").trim()];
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
      const 都拉丁 = 字母数字.test(前) && 字母数字.test(c);
      源 += 都拉丁 ? (隔 ? "[ \\t\u3000]+" : "") : "[\\s\u3000]*";
    }
    源 += 转义(c);
    前 = c;
    隔 = false;
  }
  const 头 = 实.length && 字母数字.test(实[0]) ? "(?<![\\p{Script=Latin}\\p{N}])" : "";
  const 尾 = 实.length && 字母数字.test(实[实.length - 1]) ? "(?![\\p{Script=Latin}\\p{N}])" : "";
  return new RegExp(头 + 源 + 尾, "iu");
}

function 取依据(原话: string, 客户: { name: string; shortName: string | null; customerNo: number | null }, 联系人们: { name: string; phone: string | null }[]): 依据项[] {
  const 出: 依据项[] = [];
  const 加 = (词: string, 弱: boolean) => {
    if (!出.some((x) => x.词.toLowerCase() === 词.toLowerCase())) 出.push({ 词, 弱 });
  };
  const 试 = (词: string | null | undefined, 弱: boolean) => {
    // 词保留库里的原名（只把连续空白收成一个空格）：后面拿它回库里找人，去掉空格就找不到「Vishal Marlecha」这类了
    const 原 = (词 ?? "").replace(/[\s　]+/g, " ").trim();
    if ([...原.replace(/ /g, "")].length >= 名最短 && 名字匹配式(原).test(原话)) 加(原, 弱);
  };
  // 客户名 / 简称同样套弱名判定：两字个人客户名、「X总」类带称呼的简称不单独作强依据
  试(客户.name, 是弱联系人名(客户.name));
  试(客户.shortName, 客户.shortName ? 是弱联系人名(客户.shortName) : false);
  if (客户.customerNo != null) {
    const n = String(客户.customerNo).padStart(5, "0");
    // 后面不许再紧跟数字：NO.123456 不当 NO.12345
    if (new RegExp(`NO\\.${n}(?!\\d)`).test(原话.replace(/\s+/g, "").toUpperCase())) 加(`NO.${n}`, false);
  }
  const 号们 = 原话号码们(原话);
  for (const c of 联系人们) {
    试(c.name, 是弱联系人名(c.name));
    const p = 规整号(c.phone ?? "");
    if (p.length >= 号码最短 && 号们.includes(p)) 加(p, false);
  }
  return 出;
}

/** 原话里出现了哪些「识别依据」：客户名 / 简称 / 编号 / 联系人名 / 联系人手机号，返回命中的词（用来再找一遍）。号码只认「原话里的某一段号码整段相等」 */
export function 原话里的依据(原话: string, 客户: { name: string; shortName: string | null; customerNo: number | null }, 联系人们: { name: string; phone: string | null }[]): string[] {
  return 取依据(原话, 客户, 联系人们).map((x) => x.词);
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

export async function 认客户(入: { 原话: string; 卡们: Proposal[]; 我: string; 号: (p: string | null) => string | null; 入口: 入口; 切换视图?: boolean; 名片?: boolean }): Promise<认客户结果> {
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
  const 依据 = 取依据(入.原话, 客户, 客户.contacts);
  if (!依据.length) return { 状态: "没认出", 原因: "原话里没依据" };
  let 强唯一 = 0;
  for (const { 词, 弱 } of 依据) {
    // 弱依据（二字名、称呼）只作陪衬：不单独查，也不能单独认人；它本身就是这位客户的联系人，指向同一客户
    if (弱) continue;
    const r = await 找人详(词, 入.号, undefined, 入.我);
    // 联系人名不在「客户」那张表里命中：另按「名下有这位联系人」补一路（同样走限定层，看不到的客户不在里面）
    const 按联系人 = 像号码(词) ? [] : await prisma.customer.findMany({ where: { contacts: { some: { name: 词, deletedAt: null } } }, select: { id: true }, take: 5 });
    const ids = [...new Set([...(r.命中.find((h) => h.表 === "客户")?.记录 ?? []).map((x) => String(x.id)), ...按联系人.map((x) => x.id)])];
    if (!ids.length) continue; // 零命中的依据词不计
    if (ids.length !== 1 || ids[0] !== 客户.id) return { 状态: "多候选", 候选: ids.filter((i) => i !== 客户.id).concat(客户.id) };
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
