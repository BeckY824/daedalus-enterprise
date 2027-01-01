/**
 * 5.1 飞书机器人首通 · 「待确认」列表的读与两个动作（只收、只看，不写跟进 / 客户记录；写入另排一单）。
 *
 * 谁能看哪条（E-1083 收窄）：系统管理员看全部；其他人只看自己发的（没配乙：发送人飞书号绑的是自己；配了乙：行上 draftJson 记的成员id 是自己，
 * 不外呼飞书；没记成员id 的行——没绑定 / 暂时查不到——只有管理员看得到）。
 *   认不出 / 多候选的草稿只给发送人本人看（含系统管理员，管理员能看到但不能替发送人挑客户）。
 * 动作：忽略（discarded）、标为已看（seen）只改入站表状态；「挑客户写入」只有发送人本人能点，只能挑本人看得见的客户，
 *   写入走 applyProposal（权限、可见、查重、留痕与首页确认同一条链），写成才标已写入并记跟进 id。
 * 整体挂能力 feishu-inbound（飞书直写开着），关着一律当不存在。
 */
import { 读客户, 读项目, 读人员 } from "@/lib/pack-read";
import { 公海附件名 } from "@/lib/enterprise/pool-attach-name";
import { 总结首行, 按总结文组, 没总结话 } from "@/packs/feishu/lib/feishu-summary";
import { 飞书记不了话, 查项目在推, 不在推话, 暂时没取到话 } from "@/packs/feishu/lib/feishu-project-pick";
import { 我的发送号们, 读行成员id, 读行甲号, 甲号预筛 } from "@/packs/feishu/lib/feishu-identity";
import { 读机器人配置 } from "@/packs/feishu/lib/feishu-bot";
import { 客户编号显示 } from "@/lib/customer-no";
import { 在公海的客户们, 公海名打码, 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 沟通现客户们 } from "@/lib/enterprise/pool-mask-restore"; import { 记客户 } from "@/lib/enterprise/name-mask";
import { 按线找客户, 别线保底 } from "@/lib/enterprise/pool-line-search";
import { 别线公海客户们 } from "@/lib/enterprise/pool-line-view";
import { 客户关键词条件 } from "@/lib/search-keyword";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员of } from "@/lib/project-core/org-core";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 按选定分, 另一位话 } from "@/packs/feishu/lib/feishu-two-customers";
import { 兜底卡 } from "@/packs/feishu/lib/feishu-receipt-names";
import { 兜底方式, 读自己打的字 } from "@/packs/feishu/lib/feishu-typed-text";
import { 原因查不到, 原因查不到权限 } from "@/packs/feishu/lib/feishu-receipt-text";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 写入记号, 按编号认, 认到话, 占位, 令条件, 读令, 带令, 新令, 处理中闲置毫秒 } from "@/packs/feishu/lib/feishu-write-mark";
import { 没读出占位句, 显示原因 } from "@/lib/enterprise/feishu-raw-note";
import { 可记沟通项目们, 沟通要选项目话 } from "@/lib/project/follow-needs-project";
import { 看不到客户话 } from "@/lib/project-core/follow-needs-project-text";
import { 撤销剩余们 } from "@/packs/feishu/lib/feishu-undo-window";

const prisma = 包库("飞书");

/** 列表里出现的状态（已忽略的不再出现） */
export const 待确认列表状态们 = ["pending", "draft", "seen", "confirmed"] as const;
/** 系统管理员额外看到的两种状态（只显示，不自动回收） */
export const 管理员加看状态们 = ["processing", "failed"] as const;
export const 列表上限 = 200;

export type 入站动作 = "忽略" | "已看";
const 动作目标状态: Record<入站动作, string> = { 忽略: "discarded", 已看: "seen" };
/** 每个动作允许从哪些状态改（已忽略的不能再改；已看不能再标已看） */
const 动作可从: Record<入站动作, readonly string[]> = {
  忽略: ["pending", "draft", "seen"],
  已看: ["pending", "draft"],
};

export type 入站行 = {
  id: string;
  发送人: string;
  时间: string;
  摘要: string;
  客户: { id: string; name: string } | null;
  项目: { id: string; name: string } | null;
  状态: string;
  /** 草稿：没写的原因 / 候选客户 / 能不能挑（发送人本人且有解出的文字 + 状态是 draft） */
  原因: string;
  候选: { id: string; name: string; 编号?: string }[];
  能挑: boolean;
  /** 当时没总结出来（正文 = 「没总结出来」），本人能点「再总结一次」（253-2） */
  能再总结: boolean;
  /** 已写入的那条跟进所在的客户（confirmed） */
  跟进id: string | null;
  /** 微信压缩包里带来的附件个数和文件名（待挑行显示；写入后是已挂上的） */
  附件数: number;
  附名们: string[];
  /** 231A：分得清是哪条——对方昵称（分得出才有）、总结第一行、几条文字；只有 [文件] 时摘要换成文件名；上次选的客户 id（下拉加「上次选的」） */
  昵称: string;
  总结首行: string;
  文字条数: number;
  上次选的: string;
  /** 已写入、本人写的、飞书卡「撤销这条跟进」同一判定下现在还能撤：离撤销截止还剩多少毫秒（服务器算；null = 不出撤销钮）。页面按它自己倒计时，不比对两边时钟 */
  剩毫秒: number | null;
};

const 摘要上限 = 80;
/** 摘要只是 [文件] 时换成文件名（231A），其余照旧 */
const 摘要或文件名 = (摘要: string, 附名们: string[]): string => (摘要 === "[文件]" && 附名们.length ? 附名们.slice(0, 2).join("、") : 摘要 || "—");

type 打码 = (s: string) => string;
const 原样: 打码 = (s) => s;
/** 从事件原文取内容摘要：文本取正文，其余类型写类型名；解析不了就取原文头部。码 = 公海里的沟通先打码再截（先截会把号码切断漏打） */
export function 入站摘要(rawContent: string, 码: 打码 = 原样): string {
  try {
    const ev = JSON.parse(rawContent) as { event?: { message?: { message_type?: string; content?: string } } };
    const msg = ev?.event?.message;
    if (msg) {
      const 类型 = msg.message_type ?? "";
      if (类型 === "text") {
        const c = JSON.parse(msg.content ?? "{}") as { text?: unknown };
        if (typeof c.text === "string" && c.text.trim()) return 截(码(并空白(c.text)));
      }
      const 名: Record<string, string> = { image: "[图片]", audio: "[语音]", file: "[文件]", media: "[视频]", post: "[富文本]", merge_forward: "[合并转发]" };
      return 名[类型] ?? (类型 ? `[${类型}]` : "[消息]");
    }
  } catch {
    // 不是事件 JSON：当纯文本
  }
  return 截(码(并空白(rawContent)));
}
/** 号码中间夹换行、制表符的，先并成空格才认得出：并空白 → 打码 → 截 */
const 并空白 = (s: string) => s.replace(/\s+/g, " ").trim();
const 截 = (t: string) => {
  return t.length > 摘要上限 ? `${t.slice(0, 摘要上限)}…` : t;
};

type 当前人 = { id: string; 视图由?: unknown };

async function 是管理员(me: 当前人): Promise<boolean> {
  const org = await 读组织().catch(() => null);
  return Boolean(org && 是系统管理员of(org, me.id));
}

const 附们of = (draftJson: string | null): string[] => (读卡片态(draftJson)?.附 ?? []).map((a) => a.名);

/** 列表里分得清的几项（231A）：只读本人这一行自己的草稿，不外呼；昵称 = 聊天里除发送人以外的第一个昵称 */
function 对方信息(r: { draftJson: string | null; rawContent: string }, 发送人: string, 草: ReturnType<typeof 读草稿> | undefined, 码: 打码) {
  const 态 = 读卡片态(r.draftJson);
  // 去重、和发送人比对用去空格的原文；出来的先对带空格的原昵称打码，再去空格、截 20 字（去了空格英文名紧挨号码就认不出）
  const 去空格 = (s: string) => s.replace(/\s+/g, ""), 原名 = new Map((态?.条 ?? []).map((x) => [去空格(x.谁), x.谁]));
  const 谁们 = [...原名].filter(([n]) => n && n !== 去空格(发送人)).map(([, 原]) => 去空格(码(原)));
  return { 昵称: 谁们.length === 1 ? 谁们[0].slice(0, 20) : 谁们.slice(0, 2).join("、").slice(0, 20), 总结首行: 总结首行(码(草?.总结 ?? "")), 文字条数: 态?.文字条数 ?? 0, 上次选的: 草?.上次选的 ?? "" };
}

type 入站原行 = { id: string; senderExternalId: string | null; receivedAt: Date; rawContent: string; status: string; customerId: string | null; projectId: string | null; followUpId: string | null; draftJson: string | null };

type 本人判 = { 乙: boolean; 号们: Set<string>; 我的甲号: string | null };
/** 本人判：配了乙 = 行上成员id；没配乙 = 库里 feishuOpenId（同以前）。不外呼飞书 */
export async function 取本人判(meId: string): Promise<本人判> {
  const 号们 = await 我的发送号们(meId);
  if (读机器人配置().状态 !== "没配") return { 乙: true, 号们: new Set(), 我的甲号: 号们[0] ?? null };
  return { 乙: false, 号们: new Set(号们), 我的甲号: null };
}
export const 是本人的 = (r: { senderExternalId: string | null; draftJson: string | null }, 判: 本人判, meId: string): boolean =>
  判.乙 ? 判.我的甲号 !== null && 读行成员id(r.draftJson) === meId && 读行甲号(r.draftJson) === 判.我的甲号 : 判.号们.has(r.senderExternalId ?? "");

/** 对一批候选行套同一套可见判断（列表和动作复核共用）：管理员全部；其他人 = 只看自己的（见 是本人的） */
async function 筛可见(me: 当前人, 管理员: boolean, 候选: 入站原行[], 上限: number, 现在: number = Date.now()): Promise<入站行[]> {
  const 判 = await 取本人判(me.id);
  // 范围内的客户 / 项目（带范围的 prisma：和客户列表、项目列表同一套可见规则）
  const 客户ids = [...new Set(候选.map((r) => r.customerId).filter((x): x is string => Boolean(x)))];
  const 项目ids = [...new Set(候选.map((r) => r.projectId).filter((x): x is string => Boolean(x)))];
  const 客户们 = await 分段查(客户ids, (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 项目们 = await 分段查(项目ids, (段) => 读项目("飞书").project.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerId: true } }));
  const 草稿们 = new Map(候选.map((r) => [r.id, 读草稿(r.draftJson)] as const));
  // 候选客户名：走带范围的 prisma，本人看不见的候选不露
  const 候选ids = [...new Set([...草稿们.values()].flatMap((d) => d?.候选 ?? []))];
  const 候选客户 = await 分段查(候选ids, (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true, customerNo: true } }));
  // 公海客户号码型名字整串打码；别线公海客户只给客户名，不给编号（同 global-search）
  const 候选公海 = await 在公海的客户们(候选客户.map((c) => c.id));
  const 候选别线 = await 别线公海客户们({ id: me.id }, 候选客户.map((c) => c.id), 候选公海);
  const 候选表 = new Map(候选客户.map((c) => [c.id, 记客户({ id: c.id, name: 公海名打码(c.name, 候选公海.has(c.id)), ...(候选别线.has(c.id) ? {} : { 编号: 客户编号显示(c) }) }, c.id)]));
  const 过 = 候选.filter((r) => 管理员 || 是本人的(r, 判, me.id)).slice(0, 上限);
  // 发送人姓名：没配乙按飞书号反查；配了乙按行上记的成员id查库（含已停用的，管理员列表仍显示姓名），都不外呼飞书
  const 姓名表 = new Map<string | null, string>();
  if (!判.乙) {
    const 号们 = [...new Set(过.map((r) => r.senderExternalId).filter((x): x is string => Boolean(x)))];
    const 成员们 = await 分段查(号们, (段) => 读人员("飞书").user.findMany({ where: { feishuOpenId: { in: 段 } }, select: { feishuOpenId: true, name: true } }));
    for (const u of 成员们) 姓名表.set(u.feishuOpenId, u.name);
  }
  const 成员名表 = new Map<string, string>();
  if (判.乙) {
    const ids = [...new Set(过.map((r) => 读行成员id(r.draftJson)).filter((x): x is string => Boolean(x)))];
    const 成员们 = await 分段查(ids, (段) => 读人员("飞书").user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
    for (const u of 成员们) 成员名表.set(u.id, u.name);
  }
  const 发送人of = (r: 入站原行): string => {
    if (!r.senderExternalId) return "—";
    if (!判.乙) return 姓名表.get(r.senderExternalId) || "外部 / 未绑定";
    const 成员 = 读行成员id(r.draftJson);
    if (成员 && 成员名表.get(成员)) return 成员名表.get(成员)!;
    const 因 = 读草稿(r.draftJson)?.原因;
    return 因 === 原因查不到 || 因 === 原因查不到权限 ? "暂时未能确认身份" : "外部 / 未绑定";
  };
  // 能撤销的（和飞书卡同一判定，见 feishu-undo-window.ts）：只看本人已写入的行
  // 视图模式下撤销动作服务端一律拒（见 撤销飞书入站），所以不给剩毫秒、页面不出钮（T-0522）
  const 剩余们 = me.视图由 ? new Map<string, number>() : await 撤销剩余们(me, 过.filter((r) => 是本人的(r, 判, me.id)), 现在);
  // 客户在公海的那几条：摘要、昵称、总结首行、附件名里写的号码打公海码，同客户页沟通记录；没关联客户的、客户不在公海的原样
  // 写成了沟通的按那条沟通现在的客户判（客户合并、项目换客户后，入站行仍指旧客户）；一次批量查
  const 现客户 = await 沟通现客户们(过.map((r) => r.followUpId));
  const 判客 = (r: 入站原行) => 现客户.get(r.followUpId ?? "") ?? r.customerId ?? "";
  const 公海们 = await 在公海的客户们([...过.map(判客), ...客户们.map((c) => c.id), ...项目们.map((p) => p.customerId)]);
  const 码of = (r: 入站原行): 打码 => (公海们.has(判客(r)) ? (s) => 公海文字打码(s, true) : 原样);
  const 名码of = (r: 入站原行) => (n: string) => 公海附件名(n, 公海们.has(判客(r)));
  // 记客户：行的 id 是消息编号，名字打码要按各自那位客户认（T-1099）
  const 客户表 = new Map(客户们.map((c) => [c.id, 记客户({ id: c.id, name: 公海名打码(c.name, 公海们.has(c.id)) }, c.id)]));
  const 项目表 = new Map(项目们.map((p) => [p.id, 记客户({ id: p.id, name: 公海名打码(p.name, 公海们.has(p.customerId)) }, p.customerId)]));
  return 过.map((r) => ({
    id: r.id,
    发送人: 发送人of(r),
    时间: r.receivedAt.toISOString(),
    摘要: 摘要或文件名(入站摘要(r.rawContent, 码of(r)), 附们of(r.draftJson).map(名码of(r))),
    客户: r.customerId ? 客户表.get(r.customerId) ?? null : null,
    项目: r.projectId ? 项目表.get(r.projectId) ?? null : null,
    状态: r.status,
    原因: r.status === "confirmed" ? "" : 显示原因(草稿们.get(r.id)?.原因 ?? "", 附们of(r.draftJson).length > 0), // 已写入的不再挂「上一次没写成」这类待写时的说明
    候选: (草稿们.get(r.id)?.候选 ?? []).map((i) => 候选表.get(i)).filter((x): x is { id: string; name: string; 编号?: string } => Boolean(x)),
    能挑: r.status === "draft" && r.senderExternalId !== null && 是本人的(r, 判, me.id) && (Boolean(草稿们.get(r.id)?.文) || 附们of(r.draftJson).length > 0),
    能再总结: (r.status === "confirmed" || r.status === "draft") && r.senderExternalId !== null && 是本人的(r, 判, me.id) && 草稿们.get(r.id)?.总结 === 没总结话,
    跟进id: r.followUpId,
    附件数: 附们of(r.draftJson).length,
    附名们: 附们of(r.draftJson).slice(0, 10).map(名码of(r)),
    剩毫秒: 剩余们.get(r.id) ?? null,
    ...对方信息(r, 发送人of(r), 草稿们.get(r.id), 码of(r)),
  }));
}

/** 交给浏览器前、打完码后调：客户 / 项目 / 候选拷成普通对象，丢掉 记客户 挂的不可枚举编号（T-1339） */
export const 行拷平 = (r: 入站行): 入站行 => ({ ...r, 客户: r.客户 && { ...r.客户 }, 项目: r.项目 && { ...r.项目 }, 候选: r.候选.map((x) => ({ ...x })) });

/** 能看的条目（含看得见的客户 / 项目名）。开关关着返回空，不查库 */
export async function 待确认列表(me: 当前人, 现在: number = Date.now()): Promise<入站行[]> {
  if (!飞书直写开着()) return [];
  const 管理员 = await 是管理员(me);
  let 发送人条件: { AND: { OR: ({ senderExternalId: string } | { draftJson: { contains: string } })[] }[] } | Record<string, never> = {};
  if (!管理员) {
    if (读机器人配置().状态 !== "没配") {
      // 配了乙：按「我当前的甲号」在行上预筛（contains 只当预筛，筛可见里再精确比成员id 与甲号）；没绑定直接空；不外呼飞书
      const 号们 = await 我的发送号们(me.id);
      if (!号们.length) return [];
      发送人条件 = { AND: [{ OR: [{ draftJson: { contains: 甲号预筛(号们[0]) } }] }] };
    } else {
      const 号们 = await 我的发送号们(me.id);
      if (!号们.length) return [];
      发送人条件 = { AND: [{ OR: 号们.map((号) => ({ senderExternalId: 号 })) }] };
    }
  }
  const 状态们: readonly string[] = 管理员 ? [...待确认列表状态们, ...管理员加看状态们] : 待确认列表状态们;
  const 候选 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", ...发送人条件, OR: 状态们.map((status) => ({ status })) },
    orderBy: { receivedAt: "desc" },
    take: 列表上限,
  });
  return 筛可见(me, 管理员, 候选, 列表上限, 现在);
}

/** 按 id 取这一行（列表同一套可见判断和打码）：页上写入成功后带回，客户 / 项目当场显示。看不到 = null */
export async function 取单条(me: 当前人, id: string, 现在: number = Date.now()): Promise<入站行 | null> {
  if (!飞书直写开着() || typeof id !== "string" || !id) return null;
  const 管理员 = await 是管理员(me);
  const 状态们: readonly string[] = 管理员 ? [...待确认列表状态们, ...管理员加看状态们] : 待确认列表状态们;
  const 行 = await prisma.inboundCommunicationIngest.findFirst({ where: { id, channel: "feishu", OR: 状态们.map((status) => ({ status })) } });
  return 行 ? ((await 筛可见(me, 管理员, [行], 1, 现在))[0] ?? null) : null;
}

/** 当前人能不能看这一条（动作前复核）：按 id 取单条（不借列表的窗口），再套列表同一套可见判断；已忽略 / 已确认 / 失败的不算 */
async function 能看这条(me: 当前人, id: string): Promise<boolean> {
  const 行 = await prisma.inboundCommunicationIngest.findFirst({
    where: { id, channel: "feishu", OR: 待确认列表状态们.map((status) => ({ status })) },
  });
  if (!行) return false;
  return (await 筛可见(me, await 是管理员(me), [行], 1)).length === 1;
}

export type 入站动作结果 = { ok: true } | { ok: false; error: string };

/** 忽略 / 标为已看：只改入站表的状态，不写跟进、不动客户。看不到的条目一律当不存在 */
export async function 处理入站(me: 当前人, id: string, 动作: 入站动作): Promise<入站动作结果> {
  if (!飞书直写开着()) return { ok: false, error: "此功能未开放" };
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  if (typeof id !== "string" || !id) return { ok: false, error: "这条消息不存在或你无权处理" };
  if (typeof 动作 !== "string" || !Object.hasOwn(动作目标状态, 动作)) return { ok: false, error: "不支持的操作" };
  if (!(await 能看这条(me, id))) return { ok: false, error: "这条消息不存在或你无权处理" };
  const r = await prisma.inboundCommunicationIngest.updateMany({
    where: { id, channel: "feishu", OR: 动作可从[动作].map((status) => ({ status })) },
    data: { status: 动作目标状态[动作] },
  });
  if (r.count === 0) return { ok: false, error: "这条消息已被处理，请刷新" };
  return { ok: true };
}

export type 搜到客户 = { id: string; name: string; 编号?: string; 归属?: "我的" | "同事" | "公海" };

/**
 * 挑客户时的搜索：复用客户关键词条件（名称、简称、手机号、编号、联系人都能搜；电话藏着的人不按号码搜），
 * 走带范围的 prisma（本人看得见的客户，流失的也在）。本人负责的排前、同事的居中、公海的排后，最多 10 位。
 * 「公海按业务线」开着：别线公海客户只认名字 / 编号 / 整号，另加在最后（本线占满 10 位时再留 别线保底 位，T-1153）。
 */
export async function 搜客户(q: string, me?: { id: string }): Promise<搜到客户[]> {
  const 词 = typeof q === "string" ? q.trim().slice(0, 40) : "";
  if (!飞书直写开着() || [...词].length < 1) return [];
  const 条件 = await 客户关键词条件(词, false, me?.id), 线 = me ? await 按线找客户(me.id, 词, me.id, { 联系人名: true }) : null;
  const 选 = { ...显名列, customerNo: true, salesOwnerId: true, pool: { select: { customerId: true } } } as const;
  const 排 = [{ lastFollowAt: "desc" as const }, { createdAt: "desc" as const }, { id: "desc" as const }];
  const 出: 搜到客户[] = [];
  const 取 = async (哪: "我的" | "同事" | "公海") => {
    if (出.length >= 10) return;
    if (哪 !== "公海" && !me) {
      // 不知道是谁：不分我的 / 同事，归在一起
      if (哪 === "我的") return;
    }
    const 归属条件 =
      哪 === "公海"
        ? { pool: { isNot: null } }
        : me
          ? { pool: { is: null }, salesOwnerId: 哪 === "我的" ? me.id : { not: me.id } }
          : { pool: { is: null } };
    const 们 = await 读客户("飞书").customer.findMany({ where: { AND: [条件, 归属条件, ...(线 ? [线.非别] : [])] }, orderBy: 排, take: 10 - 出.length, select: 选 });
    for (const c of 们) {
      出.push({ id: c.id, name: 客户显名(c), 编号: 客户编号显示(c), ...(me ? { 归属: 哪 } : {}) });
    }
  };
  const 收尾 = async (): Promise<搜到客户[]> => {
    // 公海客户：号码型名字整串打码；别线公海客户只给客户名、不给编号和标（同 global-search）
    const 海 = await 在公海的客户们(出.map((x) => x.id));
    const 别 = me ? await 别线公海客户们({ id: me.id }, 出.map((x) => x.id), 海) : new Set<string>();
    return 出.map((x) => {
      const 名 = 公海名打码(x.name, 海.has(x.id));
      if (别.has(x.id)) return { id: x.id, name: 名 };
      return { ...x, name: 名 };
    });
  };
  await 取("我的");
  await 取("同事");
  await 取("公海");
  if (线) {
    const 别 = await 分段查(await 线.别线({}, Math.max(10 - 出.length, 别线保底)), (段) => 读客户("飞书").customer.findMany({ where: { id: { in: 段 } }, orderBy: [{ name: "asc" }, { id: "asc" }], select: 选 }));
    for (const c of 别) 出.push({ id: c.id, name: 客户显名(c) });
  }
  return 收尾();
}

/** 失败时带「项目们」= 这位客户有几个在推项目要人选（页面 / 卡片据此出选项目；沿用 可记沟通项目们 的顺序） */
export type 挑客户结果 = { ok: true; message: string; 认到?: { 看不到: boolean }; /** 已写入但不算有效沟通的原因（挂完聊天原文后判；页上弹「这不是一次有效的跟进记录」，E-1358） */ 未计入?: string; /** 因聊天原文太短不算有效：门槛字数（弹窗写「聊天原文不足 N 个字」） */ 原文不足?: number; /** 弹窗自己的原因话（没读出文字的原件，1217e）：有就照它说 */ 原因话?: string } | { ok: false; error: string; 项目们?: { id: string; name: string; 阶段?: string }[]; /** 选的项目提交时已不在推：这一次不写，项目们 = 现在在推的（可能是空），页上把下拉换成它 */ 项目已变?: true; /** 项目已变且现在一个在推的都没有时：定沟通挂哪个项目 给的原话（页上照它说，不一律说先建项目） */ 空话?: string };

/**
 * 发送人本人在待挑页挑一位客户，把这条消息写成那位客户的跟进（挑完才写）。
 * 只有发送人本人能点（管理员不行）；客户必须是本人看得见的（带范围的 prisma 查不到就拒）；写入走 applyProposal，
 * 先把状态 draft → processing 占位（连点不写两遍），写不成放回 draft 并带回原因。
 */
export async function 挑客户写入(me: 当前人, id: string, customerId: string, 写卡?: (卡: import("@/lib/agent/proposals").Proposal) => Promise<import("@/app/(app)/dashboard/apply").ApplyResult>, 项目id?: string, 补取旧原件?: (id: string) => Promise<void>): Promise<挑客户结果> {
  if (!飞书直写开着()) return { ok: false, error: "此功能未开放" };
  if (me.视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  if (typeof id !== "string" || !id || typeof customerId !== "string" || !customerId) return { ok: false, error: "这条消息不存在或你无权处理" };
  const 行 = await prisma.inboundCommunicationIngest.findFirst({ where: { id, channel: "feishu", status: { in: ["draft", "processing"] } } });
  const 判 = await 取本人判(me.id);
  if (!行 || !是本人的(行, 判, me.id)) return { ok: false, error: "这条消息不存在或你无权处理" };
  if (行.status === "processing") {
    // 上一次写到一半（跟进已写成、收尾出错，或认的那次查库也没通），或另一次正在写：按编号认。认到就补留痕、标已写入；
    // 没编号 = 没写成：占位满 2 分钟才放回待写（按占位时刻算，不看 updatedAt——点卡会刷它），放回时换新令号，旧的那次从此提交不了
    const 认 = await 按编号认(me, id);
    if (认.种 === "认到") return { ok: true, message: 认到话(认, customerId, 项目id), 认到: { 看不到: 认.看不到 } };
    if (认.种 === "查不了") return { ok: false, error: 核对话 };
    const 有令 = 读令(行.draftJson);
    if (!有令 && Date.now() - 行.updatedAt.getTime() < 处理中闲置毫秒) {
      await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing", followUpId: null, draftJson: 行.draftJson }, data: { draftJson: 带令(行.draftJson, 新令(Date.now())) } });
      return { ok: false, error: "这条消息正在处理，请几秒后再点一次核对" };
    }
    const 占时 = 有令?.时 ?? 行.updatedAt.getTime();
    if (Date.now() - 占时 >= 处理中闲置毫秒) {
      const 放 = await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing", followUpId: null, draftJson: 行.draftJson }, data: { status: "draft", draftJson: 带令(行.draftJson, 新令(Date.now())) } });
      if (放.count === 1) return { ok: false, error: "这条消息刚才没有写成，请再点一次写入" };
      return await 现状回话(me, id, customerId, 项目id);
    }
    return { ok: false, error: "这条消息正在处理，请几秒后再点一次核对" };
  }
  // 上线前收到的单发图 / 文件：先按消息 id 补取原件（记进草稿），再判「有没有附件」
  const 后行 = 补取旧原件 ? await 补取旧原件(id).then(() => prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } }), () => null) : null;
  const 草稿json = 后行?.draftJson ?? 行.draftJson;
  let 草稿读 = 读草稿(草稿json);
  // 没读出文字的草稿（没读出消息、图没认出字）：有已存下的附件就写「聊天没有读出来，原文件见附件」，附件照常挂；一样附件都没有就不写
  const 有附件 = (读卡片态(草稿json)?.附.length ?? 0) > 0;
  if (!草稿读?.文 && !有附件) return { ok: false, error: 没读出无附件话 };
  let 草稿 = { 文: 草稿读?.文 || 没读出写入话, 卡: 草稿读?.文 ? 草稿读.卡 : null };
  const 客户 = await 读客户("飞书").customer.findUnique({ where: { id: customerId }, select: { id: true, name: true } });
  if (!客户) return { ok: false, error: 看不到客户话 };
  const 占 = await 占位(id);
  if (!占) return { ok: false, error: "这条消息已被处理，请刷新" };
  try {
    // 占位后重读草稿再组正文：读草稿到占位之间别处（再总结等）写进去的总结不丢
    const 占后 = (await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } }))?.draftJson;
    if (占后) { 草稿读 = 读草稿(占后) ?? 草稿读; 草稿 = { 文: 草稿读?.文 || 没读出写入话, 卡: 草稿读?.文 ? 草稿读.卡 : null }; }
    const 分 = 按选定分(占后 ?? 草稿json, 客户); // T-1462：图里两位客户，只记选定这位那张
    if (分.跟进) 草稿 = { 文: 草稿.文, 卡: 分.跟进 };
    const 卡 = 草稿.卡 && 草稿.卡.kind === "add_followup" ? ({ ...草稿.卡, customerId: 客户.id, customerName: 客户.name, projectId: 项目id || undefined, 现值: undefined, contactId: undefined, contactName: undefined } as typeof 草稿.卡) : 兜底卡(草稿读?.文 ? 按总结文组(草稿读.总结, 草稿.文) : 草稿.文, 客户.id, 客户.name, 项目id || undefined, 行.receivedAt, 兜底方式(读自己打的字(行.rawContent, 行.attachmentRef)));
    const 写 = await 写入记号.run({ 入站id: id, 用户id: me.id, 令: 占.令 }, async () => (await (写卡 ?? (async (c) => (await import("@/app/(app)/dashboard/apply")).applyProposal(c)))(卡)));
    if (写.ok && 写.撤销?.kind === "add_followup") {
      // 标已写入：只认这一次的令号（编号在写跟进的事务里已按令号记上；换过令号 / 已被别的一次接走 = 改到 0 行，什么都不动，读现状回话）
      const 标 = await prisma.inboundCommunicationIngest.updateMany({ where: { id, status: "processing", draftJson: { contains: 占.令 }, OR: [{ followUpId: null }, { followUpId: 写.撤销.id }] }, data: { status: "confirmed", customerId: 客户.id, projectId: null, followUpId: 写.撤销.id } });
      if (标.count === 0) return await 现状回话(me, id, customerId, 项目id);
      return { ok: true, message: 分.另一位 ? `${写.message}。${另一位话}` : 写.message };
    }
    // 返回失败（不是抛错）也先按编号认：跟进若已在事务里写成，不退回可写
    const 认 = await 按编号认(me, id);
    if (认.种 === "认到") return { ok: true, message: 认到话(认, 客户.id, 项目id), 认到: { 看不到: 认.看不到 } };
    if (认.种 === "查不了") return { ok: false, error: 核对话 };
    // 退回待写：只认这一次的令号（没编号、令号一致才退；改到 0 行 = 已被别的一次接走，读现状回话），也不清编号
    const 退 = await prisma.inboundCommunicationIngest.updateMany({ where: 令条件(id, 占.令), data: { status: "draft" } });
    if (退.count === 0) return await 现状回话(me, id, customerId, 项目id);
    if (!写.ok && 写.error === 沟通要选项目话) {
      // 几个在推项目、没选：不只报错，把能选的项目带回去（页面出下拉、卡片出按钮）
      const 们 = await 可记沟通项目们({ id: me.id }, 客户.id).catch(() => null);
      if (们?.可记.length) return { ok: false, error: 写.error, 项目们: 们.可记 };
    }
    if (!写.ok && 项目id) {
      // 选的项目提交时还在不在推：按项目状态判（含交付结清、进公海、不属于这位客户），不比文案；查不到就说暂时没取到、不换下拉
      const 在 = await 查项目在推(项目id, 客户.id);
      if (在 === "没取到") return { ok: false, error: 暂时没取到话 };
      if (在 !== "在推") {
        const 们 = await 可记沟通项目们({ id: me.id }, 客户.id).catch(() => null);
        if (!们) return { ok: false, error: 暂时没取到话 };
        const 空 = 们.可记.length ? undefined : await 飞书记不了话({ id: me.id }, 客户.id).then((话) => 话 || undefined, () => undefined);
        return { ok: false, error: 不在推话(在), 项目们: 们.可记, 项目已变: true, ...(空 ? { 空话: 空 } : {}) };
      }
    }
    return { ok: false, error: 写.ok ? "写入没有成功" : 写.error };
  } catch (e) {
    // 跟进可能已经写成、只是收尾出错：按写成时记在入站行上的编号认，认到就补留痕、标已写入（再点不写第二条，撤销照常）；认的那次查库也失败就留在处理中，等再点一次核对
    const 认 = await 按编号认(me, id);
    if (认.种 === "认到") return { ok: true, message: 认到话(认, 客户.id, 项目id), 认到: { 看不到: 认.看不到 } };
    if (认.种 === "查不了") return { ok: false, error: 核对话 };
    const 退 = await prisma.inboundCommunicationIngest.updateMany({ where: 令条件(id, 占.令), data: { status: "draft" } }).catch(() => null);
    // 改到 0 行 = 令号已换 / 已被别的一次接走：读现状回话，不把内部错误原样抛给页上
    if (退 && 退.count === 0) return 现状回话(me, id, 客户.id, 项目id);
    throw e;
  }
}

export const 没读出写入话 = 没读出占位句;
export const 没读出无附件话 = "这条消息没有读出内容，也没有存下附件，请重新转发";
const 核对话 = "这条消息可能已经写成，但这次没能核对，请再点一次核对";
/** 条件没改到行（令号换了 / 已被别的一次接走）：什么都不动，读现状回话——有编号 = 已写成；没编号 = 这一次没写成、别处在处理 */
async function 现状回话(me: 当前人, id: string, customerId: string, 项目id?: string): Promise<挑客户结果> {
  const 认 = await 按编号认(me, id);
  if (认.种 === "认到") return { ok: true, message: 认到话(认, customerId, 项目id), 认到: { 看不到: 认.看不到 } };
  if (认.种 === "查不了") return { ok: false, error: 核对话 };
  return { ok: false, error: "这条消息已被另一次点击处理，请刷新后再看" };
}
