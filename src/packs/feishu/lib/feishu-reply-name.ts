/**
 * T-0520 乙 B：在飞书里回一句客户名，就能把还没处理的那张选人卡认出来。
 *
 * 触发（缺一不可，宁可照旧当聊天）：本人（同一个发送号）有一张还没处理的选人卡（最近一张、卡出来 30 分钟内、时钟注入），
 * 接着发来一条短文字：单行、2–30 字（搜不到时超过 12 字照旧当聊天）、没有附件、是文字消息（不是转发 / 图片 / 文件 / 富文本）、没有标点（。，！？；：、引号等整句的写法）、不是「好的 / 谢谢」这类寒暄。
 * 结果：一位 → 那张卡改成「认出了客户，要写入吗」；2–5 位 → 候选换成这几位；一位都没有 → 回一句没找到，不新建客户。
 * 这条短文字本身不存成跟进、不另出卡：入站行落「已忽略」（discarded，现有状态，不加库表、不加状态值）。
 * 候选只来自本人看得到的客户（搜客户走带范围的 prisma）；写入仍要本人点卡片（写入走原来的 挑客户写入）。
 * 并发（正式系统 4 个服务进程）：全靠库里条件更新（状态仍是 draft 且草稿还是读到的那份才改），不靠进程内变量；
 * 同一张卡同时在网页被写入 / 飞书被点，只有一边成，另一边回「这张卡已处理过」。
 */
import { 读客户 } from "@/lib/pack-read";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 候选按钮文们 } from "@/lib/enterprise/customer-candidate-label";
import { 读卡片态, 画卡, 更新卡, 项们of, 搜索页链接, 忙超时毫秒, type 卡片态, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 挡提问 } from "@/packs/feishu/lib/feishu-ask-judge";
import { 判项目 } from "@/packs/feishu/lib/feishu-project-pick";
import { 选定后 } from "@/packs/feishu/lib/feishu-two-customers";
import { 回执客户名 } from "@/packs/feishu/lib/feishu-receipt-names";
import { 回执, type 回执发送 } from "@/packs/feishu/lib/feishu-receipt";
import type { 搜到客户 } from "@/packs/feishu/lib/feishu-inbox";
import { 认补拟, 后台补拟, type 补拟依赖 } from "@/packs/feishu/lib/feishu-late-plan";
import { 记原有 } from "@/packs/feishu/lib/feishu-late-resched";
import { 缺待办, 清别家补拟, 清别家补拟记, 并补拟 } from "@/packs/feishu/lib/feishu-late-plan-state";

const prisma = 包库("飞书");

export const 回复有效毫秒 = 30 * 60_000;
const 一天毫秒 = 24 * 60 * 60_000;
export const 名字最长 = 30;
const 没找到最长 = 12;
const 寒暄 = new Set(["好的", "好", "嗯", "嗯嗯", "哦", "收到", "谢谢", "多谢", "感谢", "ok", "okay", "好滴", "行", "可以", "对", "是的", "不是", "没有", "不用", "稍等", "知道了"]);
/** 整句 / 带话的写法：标点、引号、网址、@ 提及都不像名字 */
const 带话标点 = /[\n\r。，,！!？?；;：:、…“”"'‘’@<>]|https?:|www\./i;

/** 像不像「一个客户名 / 简称 / 联系人名 / 编号 / 手机号」：单行、2–30 字、没有整句标点、不是寒暄；不像返回 null */
export function 像客户名(文: string): string | null {
  const t = 文.trim();
  if (!t || [...t].length < 2 || [...t].length > 名字最长) return null;
  if (带话标点.test(t) || 寒暄.has(t.toLowerCase())) return null;
  return t;
}

/** 入站行是不是一条纯文字消息（message_type=text、没附件）；是就回它的文字 */
export function 读短文字(rawContent: string, attachmentRef: string | null): string | null {
  if (attachmentRef) return null;
  try {
    const msg = (JSON.parse(rawContent) as { event?: { message?: { message_type?: unknown; content?: unknown } } }).event?.message;
    if (!msg || msg.message_type !== "text" || typeof msg.content !== "string") return null;
    const 文 = (JSON.parse(msg.content) as { text?: unknown }).text;
    return typeof 文 === "string" ? 像客户名(文) : null;
  } catch {
    return null;
  }
}

export type 回复依赖 = { 出卡?: 补拟依赖["出卡"]; AI总限?: number; 回执发?: 回执发送; 卡?: 发卡依赖; 搜?: (词: string, 我: { id: string }) => Promise<搜到客户[]> };

/** 卡上回显人家回的那句：夹着号码的（手机号）不回显，卡会留在飞书里 */
const 回显 = (词: string): string => (/\d{7,}/.test(词) ? "你回复的内容" : `你回复的「${词.slice(0, 20)}」`);
const 打码 = (词: string): string => 词.replace(/\d{7,}/g, (m) => `${m.slice(0, 3)}****${m.slice(-4)}`);
const 没找到话 = (词: string): string => `没找到「${打码(词).slice(0, 30)}」。请写全名或到系统里搜；如果是要记的内容，请写成带标点的一句话再发`;
const 处理过话 = "这张卡已经处理过了，请看最新的卡片或到系统里操作";

/** 由回复认出、还没写入的确认卡：卡上的「记忆话」是「按…认出」（记住的昵称那类不算） */
const 回复认出的确认卡 = (态: 卡片态): boolean => 态.模式 === "写前确认" && /^按.*认出$/.test(态.记忆话 ?? "");
/** 这条入站消息带的引用（parent_id）和会话类型（chat_type）；读不出就都是 null */
export function 读事件边信息(rawContent: string): { 引用: string | null; 会话: string | null } {
  try {
    const m = (JSON.parse(rawContent) as { event?: { message?: { parent_id?: unknown; chat_type?: unknown } } }).event?.message;
    return { 引用: typeof m?.parent_id === "string" && m.parent_id ? m.parent_id : null, 会话: typeof m?.chat_type === "string" && m.chat_type ? m.chat_type : null };
  } catch {
    return { 引用: null, 会话: null };
  }
}
/**
 * 本人最近一张还没处理的选人卡（状态 draft、选人模式、没落终态、卡真的发出去了有消息号）；
 * 由回复认出、还没写入的确认卡也算（30 分钟内再回一句客户名能改人）。
 * 只认收到时间早于这条回复的卡；30 分钟从「收到」和「最近一次换出选人卡（选版）」较晚的算；带引用先按消息号对卡，对上了就认那张，对不上才取最近一张。
 */
async function 找待选人卡(发送人号: string, 本行id: string, 现在: number, 收到?: Date | null, 引用?: string | null) {
  const 们 = await prisma.inboundCommunicationIngest.findMany({
    where: { channel: "feishu", senderExternalId: 发送人号, status: "draft", id: { not: 本行id }, receivedAt: { ...(收到 ? { lt: 收到 } : {}), gte: new Date(现在 - 一天毫秒) } },
    orderBy: { receivedAt: "desc" },
    take: 20,
    select: { id: true, draftJson: true, receivedAt: true, customerId: true },
  });
  const 可 = 们.flatMap((r) => {
    const 态 = 读卡片态(r.draftJson);
    if (!态 || 态.终 || !态.消息号 || !(态.模式 === "选人" || 回复认出的确认卡(态))) return [];
    if (现在 - Math.max(r.receivedAt.getTime(), 态.选版 ?? 0) > 回复有效毫秒) return [];
    return [{ id: r.id, 底: r.draftJson as string, 态, 原客户id: r.customerId }];
  });
  return (引用 ? 可.find((x) => x.态.消息号 === 引用) : null) ?? 可[0] ?? null;
}

const 去记 = (态: 卡片态): 卡片态 => {
  const { 项目: _p, 记到项目: _q, 记忆话: _r, 另一位: _s, ...余 } = 态;
  void _p; void _q; void _r; void _s;
  return 余 as 卡片态;
};

/**
 * 试着把这条文字当客户名。吃掉了（含「没找到」回话）返回 true；不适用返回 false，调用方照旧处理。
 * 必须在发送人身份下调（搜客户 / 判项目 都按他的权限）。
 */
export async function 按回复认客户(入: { 行: { id: string; senderExternalId: string; rawContent: string; attachmentRef: string | null; receivedAt?: Date | null }; 我: SessionUser; 现在: number; 依赖?: 回复依赖 }): Promise<boolean> {
  const 词 = 读短文字(入.行.rawContent, 入.行.attachmentRef);
  if (!词) return false;
  const 边 = 读事件边信息(入.行.rawContent);
  if (边.会话 && 边.会话 !== "p2p") return false; // 不是单聊（群里等）：回客户名这条路不走
  const 卡 = await 找待选人卡(入.行.senderExternalId, 入.行.id, 入.现在, 入.行.receivedAt, 边.引用);
  if (!卡) return false;
  const 依 = 入.依赖 ?? {};
  const 回 = (话: string, 带链接 = false) => 回执(入.行.id, 入.行.senderExternalId, 话, { ...(带链接 ? { 待挑页链接: true } : {}), 发: 依.回执发 });
  // 纯数字只认完整 11 位手机号或客户编号整号（编号在搜到的结果里对）；别的数字（国外号码写法、零碎数字）不确定就当聊天
  const 纯数字 = /^\+?\d[\d\s-]*$/.test(词);
  const 找 = await (依.搜 ?? (async (q, me) => (await import("@/packs/feishu/lib/feishu-inbox")).搜客户(q, me)))(词, { id: 入.我.id }).catch(() => null);
  // 一位都没找到、又超过 12 字、也不是号码 / 编号：多半是句闲聊，照旧当聊天（宁可不吞）
  const 键0 = 词.replace(/\s+/g, "").toLowerCase();
  if (找 && 纯数字 && !/^1\d{10}$/.test(键0) && !找.some((c) => (c.编号 ?? "").toLowerCase() === 键0)) return false;
  if (找 && !找.length && [...词].length > 没找到最长 && !/^[\dA-Za-z.\-_ ]+$/.test(词)) return false;
  // 这条短文字本身不存成跟进：落已忽略（现有状态），不再出卡。「改卡」那条路径要等卡改成功后再标（改卡出错要留下这条短句）
  const 标已忽略 = () => prisma.inboundCommunicationIngest.updateMany({ where: { id: 入.行.id, status: "processing" }, data: { status: "discarded" } });
  if (!找) await 标已忽略();
  // 不带问号的问话（「某某最近怎样」）搜不到客户时和带问号一样回；放在搜索之后，搜得到的仍先认客户；选人卡不动
  if (找 && !找.length && (await 挡提问(入.行.id, 入.行.senderExternalId, 词, 依.回执发))) return true;
  if (找 && !找.length) await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入.行.id, status: "processing" }, data: { status: "seen" } }); // 没找到客户的短句标「已看」，飞书消息页能看到
  if (!找) { await 回("这次没能查客户，请稍后再回一次或到系统里搜", true); return true; }
  if (!找.length) { await 回(没找到话(词)); return true; }
  // 名字 / 编号完全一样的那几位优先（回「示例甲」不被「示例甲科技」顶成两位）
  const 键 = 词.replace(/\s+/g, "").toLowerCase();
  const 全同 = 找.filter((c) => c.name.replace(/\s+/g, "").toLowerCase() === 键 || (c.编号 ?? "").toLowerCase() === 键);
  const 们 = 全同.length ? 全同 : 找;
  // 两个字的词：要和客户名 / 简称 / 联系人名全同才算唯一，否则只出候选（不直接出确认卡）
  let 只出候选 = false;
  if (们.length === 1 && [...键].length === 2) {
    const 同 = await 读客户("飞书").customer.findFirst({ where: { id: 们[0].id, OR: [{ name: 词.trim() }, { shortName: 词.trim() }, { contacts: { some: { deletedAt: null, name: 词.trim() } } }] }, select: { id: true } }).catch(() => null);
    只出候选 = !同;
  }
  // 条件更新：状态仍是 draft 且草稿还是读到的那份才改；变了重读重来，最多 3 次，再不成 / 已被处理 = 回「已处理过」
  let 底: string | null = 卡.底;
  for (let k = 0; k < 3 && 底; k++) {
    const 态 = 读卡片态(底);
    if (!态 || !(态.模式 === "选人" || 回复认出的确认卡(态)) || 态.终) break;
    if (态.忙 && 入.现在 - 态.忙 < 忙超时毫秒) { await 标已忽略(); await 回("这张卡正在处理，请稍后再回一次"); return true; }
    const 旧 = JSON.parse(底) as Record<string, unknown>;
    const 候旧 = Array.isArray(旧.候选) ? (旧.候选 as unknown[]).filter((x): x is string => typeof x === "string") : [];
    const 候全旧 = Array.isArray(旧.候选全) ? (旧.候选全 as unknown[]).filter((x): x is string => typeof x === "string") : [];
    let 新态: 卡片态, 新草: Record<string, unknown>, 客户id: string | null = null, 名们: string[] = [];
    if (们.length === 1 && !只出候选) {
      客户id = 们[0].id;
      const 项目 = await 判项目(入.我, 客户id, 入.现在).catch(() => null);
      const 要点 = String((旧.卡 as { kind?: string; content?: string } | null | undefined)?.kind === "add_followup" ? ((旧.卡 as { content?: string }).content ?? "") : "");
      const 清 = 清别家补拟(去记(态), 客户id), 分 = await 选定后(卡.id, 客户id, 清.待办卡); // 图里说到两位客户：和点选一样只留这位的
      新态 = { ...清, 待办卡: 分.待办卡, ...(分.另一位 ? { 另一位: true } : {}), 模式: "写前确认", 选版: 入.现在, 客户名: await 回执客户名(客户id).catch(() => 们[0].name), 要点: 分.内容 || 要点 || 态.AI要点 || 态.要点, ...(项目 ? { 项目 } : {}), 记忆话: `按${回显(词)}认出` };
      新态.待办卡 = await 记原有(新态.待办卡, { 客户id, 我id: 入.我.id });
      新态.勾 = 项们of({ ...新态, 勾: undefined as never }).map((i) => i.键).concat(新态.去文字 ? [] : ["text"]);
      新草 = { ...旧, 补拟: 清别家补拟记(旧.补拟, 客户id), 候选: [客户id], 原因: "已认出客户，等你确认", 卡片态: 新态 };
    } else {
      const 列 = 们.slice(0, 5).map((c) => c.id);
      const 多 = 们.length - 5;
      const 话 = `按${回显(词)}找到 ${们.length >= 10 ? "多" : String(们.length)} 位，请选一位${多 > 0 ? `（${们.length >= 10 ? "还有 5 位以上" : `还有 ${多} 位`}没列出，请写全一点）` : ""}`;
      新态 = { ...清别家补拟(去记(态), null), 模式: "选人", 客户名: "", 选版: 入.现在, 要点: 话 };
      新草 = { ...旧, 补拟: undefined, 候选: 列, 候选全: [...new Set([...候全旧, ...候旧, ...列])], 原因: 话, 卡片态: 新态 };
      名们 = await 候选按钮文们(列, 入.我).catch(() => 们.slice(0, 5).map((c) => c.name));
    }
    const 换 = (await prisma.inboundCommunicationIngest.updateMany({ where: { id: 卡.id, status: "draft", draftJson: 底 }, data: { draftJson: JSON.stringify(新草), ...(客户id ? { customerId: 客户id } : {}) } })).count;
    if (换 === 1) {
      // 先改库、再改飞书上的卡；换回原样也带条件（库里还是我刚写的那份才换，别处中间改过的不盖），客户号一并还原；卡改不成（返回 false 或抛错）就把库里的卡换回去、这条短句标「已看」、不标已忽略，回「没处理成，请再回一次」
      let 改成 = false;
      try {
        // 回到同一位、这位已经拟过的：按那次结果画（没拟出就直接提示），不会再拟
        const 画态 = !客户id || !缺待办(新态) ? 新态 : 新草.补拟 ? 并补拟(新态, 新草.补拟, 客户id) : { ...新态, 补拟中: true };
        const 画 = 画卡(画态, 名们, 搜索页链接());
        改成 = await 更新卡(新态, 画, 依.卡);
      } catch (e) {
        console.warn(`[feishu-reply-name] 改卡出错 ${e instanceof Error ? e.message : ""}`);
      }
      if (改成) {
        await 标已忽略();
        // 回名定下客户 = 点选客户：缺待办就按这位补拟
        // 模型挂后台跑：这里在入站串行队列里，别人的消息不能排队等它
        if (客户id) {
          const { 再拟 } = await 认补拟(卡.id, "pick", 新态, 入.我, { ...依.卡, 出卡: 依.出卡, AI总限: 依.AI总限 }, 依.卡?.现在 ?? (() => 入.现在));
          if (再拟) await 后台补拟(卡.id, 入.我, 再拟);
        }
        return true;
      }
      await prisma.inboundCommunicationIngest.updateMany({ where: { id: 卡.id, status: "draft", draftJson: JSON.stringify(新草) }, data: { draftJson: 底 as string, customerId: 卡.原客户id } });
      // 短句标「已看」（不停在处理中）：飞书消息页能看到这一行，不当成还在处理的聊天
      await prisma.inboundCommunicationIngest.updateMany({ where: { id: 入.行.id, status: "processing" }, data: { status: "seen" } }).catch(() => undefined);
      await 回("没处理成，请再回一次", true);
      return true;
    }
    底 = (await prisma.inboundCommunicationIngest.findFirst({ where: { id: 卡.id, status: "draft" }, select: { draftJson: true } }))?.draftJson ?? null;
  }
  await 标已忽略();
  await 回(处理过话);
  return true;
}
