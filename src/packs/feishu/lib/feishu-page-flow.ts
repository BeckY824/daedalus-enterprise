/**
 * 飞书消息页（/feishu-inbox）上的「挑客户写入」「忽略」与飞书那张卡、暂存附件的联动（T-0389 第三段乙）。
 *
 * 只做「页上操作之后的收尾」，不动入站状态的抢占：
 *   - 挑客户写入：先走 feishu-inbox 的 挑客户写入（draft → processing 条件更新，写成才 confirmed）；写成后把暂存附件挂到这条跟进
 *     （feishu-card-flow 的 挂附件并转已写入，权限走发送人本人那条链），卡片同步改成「已写入」；
 *   - 忽略：先走 处理入站（条件更新）；成了就清暂存、把卡改成「已忽略」。
 *   页上和卡上同时点只有一边抢到入站行状态，另一边拿到「已被处理」，所以只生效一次。
 * 收尾出任何错都只记日志：跟进已经写成 / 消息已经忽略，页面照常返回成功。不看真实今天。
 */
import { 读客户, 读沟通原文 } from "@/lib/pack-read";
import { 选定后 } from "@/packs/feishu/lib/feishu-two-customers";
import type { SessionUser } from "@/lib/auth";
import { 认补拟, 后台补拟 } from "@/packs/feishu/lib/feishu-late-plan";
import { 清别家补拟 } from "@/packs/feishu/lib/feishu-late-plan-state";
import { 包库 } from "@/lib/pack-db";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/lib/agent/apply-result";
import { 回执客户名 } from "@/packs/feishu/lib/feishu-receipt-names";
import { recordAudit } from "@/lib/audit";
import { 处理入站, 挑客户写入, 取本人判, 是本人的, type 入站动作, type 入站动作结果, type 挑客户结果 } from "@/packs/feishu/lib/feishu-inbox";
import { 读未变跟进, 撤这条 } from "@/packs/feishu/lib/feishu-undo-core";
import { 去项目, 记到哪个项目, 已变动话, type 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";
import { 先补取旧原件, 画卡, 存态, 存态持锁, 抢忙详, 更新卡, 挂附件或记失败, 读卡片态, 展开勾, 去忙, 待办还在话, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 卡片刚记的能撤, 飞书撤销过时话 } from "@/lib/enterprise/follow-perm";
import { 清暂存, 暂存根 } from "@/packs/feishu/lib/feishu-attach";
import { 未计入判, 没读出未计入话, 现状算有效, 挂着原文的判, 重算未计入话 } from "@/packs/feishu/lib/feishu-short-raw";
import { AI看意思提示, 短沟通话, 超时短沟通话, type 无效沟通原因 } from "@/lib/biz-core/tri-state-quota";
import { 记原有 } from "@/packs/feishu/lib/feishu-late-resched";

const prisma = 包库("飞书");

export type 页依赖 = {
  写卡?: (卡: Proposal) => Promise<ApplyResult>; 卡?: 发卡依赖;
  出卡?: 回调依赖["出卡"]; 现在?: () => number;
};

/** 页上挑客户写入：写成后挂暂存附件、卡片改成已写入。返回值同 挑客户写入 */
export async function 页上挑客户写入(me: SessionUser, id: string, customerId: string, 依赖: 页依赖 = {}, 项目id?: string): Promise<挑客户结果> {
  const r = await 挑客户写入(me, id, customerId, 依赖.写卡, 项目id, (i) => 先补取旧原件(i, 依赖.卡 ?? {}));
  if (!r.ok) return r;
  // 认到但看不到那条跟进（写成后客户转给了别人）：不出已写入卡，只回「已经记过了」
  if (r.认到?.看不到) return r;
  try {
    await 挑后收尾(me, id, 依赖);
  } catch (e) {
    console.warn(`[feishu-page-flow] 挑客户后挂附件 / 改卡没做完 id=${id} ${e instanceof Error ? e.message : ""}`);
  }
  // 挂完聊天原文再判（按原文，不按纪要）：不算有效的带回去，页上弹窗（E-1358「一定要直接弹窗提醒」）
  const 因 = await 写后未计入(id).catch(() => null);
  // 写入那一刻只看正文（单发录音正文是占位句 = 「没有文字」），附件挂完才真正算有效：现在算有效就去掉那句错的提示（T-0522）
  if (!因 && (await 页上现状算有效(id))) return { ...r, message: 去短沟通话(r.message) };
  // 挂着聊天原文就不再说「AI 正在看意思」（T-1384）：AI 看的是纪要，有效与否按原文，不论判成哪种原因；没排 AI 的旧话不动
  const 原判 = r.message.includes(AI看意思提示.三态.replace(/^已保存。/u, "")) ? await 页上原文判(id) : null;
  let 话 = r.message;
  if (原判) {
    话 = 去短沟通话(话);
    // 不算有效又没弹窗的（只有链接、占位词写够 10 个字），去掉后要另说一句
    const 补 = 因 ? null : 原判.因 === "只有链接" ? 原文只有链接话 : 原判.因 ? 原文没内容话 : null;
    if (补) 话 = 话 ? `${话}；${补}` : `已保存。${补}`;
  }
  return 因 ? { ...r, message: 话, 未计入: 因.未计入, ...(因.原文不足 !== undefined ? { 原文不足: 因.原文不足 } : {}), ...(因.没读出 ? { 原因话: 没读出未计入话 } : {}) } : { ...r, message: 话 };
}

const 原文只有链接话 = "聊天原文只有链接，不计入有效沟通";
const 原文没内容话 = "聊天原文没写出具体内容，不计入有效沟通";

async function 页上原文判(入站id: string) {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { followUpId: true } });
  return 行?.followUpId ? 挂着原文的判(行.followUpId).catch(() => null) : null;
}

async function 页上现状算有效(入站id: string): Promise<boolean> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { followUpId: true } });
  return 行?.followUpId ? (await 现状算有效(行.followUpId).catch(() => null)) === true : false;
}

/** 提示条里「不计入有效沟通」那几句（短沟通话 去掉「已保存。」）去掉；其余提示不动 */
function 去短沟通话(message: string): string {
  let 出 = message;
  // AI 看意思那两句（T-1384）：超时那句包含三态那句，先去长的
  for (const v of [AI看意思提示.超时, AI看意思提示.三态, ...Object.values(短沟通话)]) {
    const 句 = v.replace(/^已保存。/u, "");
    出 = 出.split(`；${句}`).join("").split(句).join("");
  }
  // 超时未跟进那句（超时短沟通话）中间自带「；」，要整句去
  for (const k of Object.keys(短沟通话) as 无效沟通原因[]) {
    const 句 = 超时短沟通话(k).replace(/^已保存。/u, "");
    出 = 出.split(`；${句}`).join("").split(句).join("");
  }
  return 出.replace(/^；+|；+$/gu, "");
}

async function 写后未计入(入站id: string) {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { followUpId: true } });
  return 行?.followUpId ? 未计入判(行.followUpId) : null;
}

async function 挑后收尾(me: SessionUser, id: string, 依赖: 页依赖): Promise<void> {
  const 卡依赖 = 依赖.卡 ?? {};
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { status: true, customerId: true, followUpId: true, draftJson: true } });
  if (!行 || 行.status !== "confirmed" || !行.followUpId) return;
  const 原 = 读卡片态(行.draftJson, 行.customerId);
  if (!原 || 原.终 || 原.模式 === "已写入") return;
  const 态 = 清别家补拟(原, 行.customerId);
  const 客户 = 行.customerId ? await 读客户("飞书").customer.findUnique({ where: { id: 行.customerId }, select: { id: true, name: true } }) : null;
  const 跟进 = await 读沟通原文("飞书").followUp.findUnique({ where: { id: 行.followUpId }, select: { content: true } });
  const 内容 = 跟进?.content ?? "";
  // 卡上显示的客户名走回执同一套打码（公海里整串是号码的名字不露）
  const 显名 = 客户 ? await 回执客户名(客户.id).catch(() => "该客户") : 态.客户名;
  // 旧项目（出卡时存的清单 / 记到哪）作废：按这条沟通实际记到的项目重取名字，不沿用卡上写的
  const 记到 = await 记到哪个项目(行.followUpId).catch(() => null);
  const 分 = 客户 ? await 选定后(id, 客户.id, 态.待办卡) : null;
  const 起: typeof 态 = {
    ...去项目(态),
    ...(记到 ? { 记到项目: 记到 } : {}),
    客户名: 显名,
    要点: 态.模式 === "选人" || 分?.另一位 ? 内容.slice(0, 200) || 态.要点 : 态.要点,
    ...(分?.另一位 ? { 另一位: true } : {}),
    写入内容: 内容,
    待办卡: 客户 && 分 ? await 记原有(分.待办卡.map((c) => ({ ...c, customerId: 客户.id, customerName: 显名 }) as Proposal), { 客户id: 客户.id, 我id: me.id }) : 态.待办卡,
  };
  // 选人：没有勾选这一步，附件全挂；写前确认：只挂卡上当前勾着的
  const 要挂 = 态.模式 === "写前确认" ? 展开勾(态, new Set(态.勾)) : null;
  // 挂完附件后按库里现状补「不算有效沟通」那一句（飞书没有弹窗；网页端另有弹窗）
  const 挂后 = 去忙(await 挂附件或记失败(id, me, 起, 行.followUpId, 要挂, 卡依赖));
  const 新 = await 重算未计入话(挂后, 行.followUpId).catch(() => 挂后);
  await 存态(id, 新);
  // 换了客户或第一遍没拟出：按页上挑的这位补拟
  const 看 = await 认补拟(id, "pick", 新, me, { ...卡依赖, 出卡: 依赖.出卡 }, 依赖.现在 ?? Date.now);
  await 更新卡(看.态, 画卡(看.态), 卡依赖);
  if (看.再拟) await 后台补拟(id, me, 看.再拟);
}

/** 页上忽略 / 标为已看：忽略成功后清暂存、卡片改成「已忽略」。已看不动卡片和暂存 */
export async function 页上处理入站(me: SessionUser, id: string, 动作: 入站动作, 依赖: { 卡?: 发卡依赖 } = {}): Promise<入站动作结果> {
  const r = await 处理入站(me, id, 动作);
  if (!r.ok || 动作 !== "忽略") return r;
  try {
    清暂存(id, 依赖.卡?.暂存根 ?? 暂存根());
    const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true } });
    const 态 = 读卡片态(行?.draftJson ?? null);
    if (态 && !态.终) {
      const 新 = { ...态, 终: "忽略" as const };
      await 存态(id, 新);
      await 更新卡(新, 画卡(新), 依赖.卡 ?? {});
    }
  } catch (e) {
    console.warn(`[feishu-page-flow] 忽略后清暂存 / 改卡没做完 id=${id} ${e instanceof Error ? e.message : ""}`);
  }
  return r;
}

export type 页撤结果 = { ok: true; message: string } | { ok: false; error: string; /** 这条已经不能撤了（过了时限 / 被改过 / 已撤）：页面把撤销钮收起来，不用再点 */ 不可再撤?: true };
export type 页撤依赖 = { 现在?: () => number; 卡?: 发卡依赖; 撤销?: 回调依赖["撤销"] };
const 撤忙话 = "这条正在处理（可能刚在飞书卡上点过），请几秒后刷新再看";

/**
 * 页上「撤销」：和飞书卡「撤销这条跟进」同一套判定与同一个撤销函数（卡片刚记的能撤：本人记的、10 分钟内；正文被改过不撤；撤销走 feishu-undo-core；
 * 入站行 confirmed → discarded；卡片态落「撤销」、卡片改灰）。先抢卡片态的「忙」锁（和卡上点同一把），两边同时点只有一边抢到，另一边拿到「已处理 / 正在处理」。
 * 撤了以后这一行状态是已忽略（和卡上撤销一样，不再回到待挑），所以页上这一行消失、不能重新挑客户写；要重记请重新转发。时钟由依赖注入。
 */
export async function 页上撤销(me: SessionUser, id: string, 依赖: 页撤依赖 = {}): Promise<页撤结果> {
  if (!飞书直写开着()) return { ok: false, error: "此功能未开放" };
  if ((me as { 视图由?: unknown }).视图由) return { ok: false, error: "视图模式下不能处理飞书消息" };
  if (typeof id !== "string" || !id) return { ok: false, error: "这条消息不存在或你无权处理" };
  const 原 = await prisma.inboundCommunicationIngest.findFirst({ where: { id, channel: "feishu" }, select: { senderExternalId: true, draftJson: true } });
  if (!原 || !是本人的(原, await 取本人判(me.id), me.id)) return { ok: false, error: "这条消息不存在或你无权处理" };
  const 现在 = (依赖.现在 ?? Date.now)();
  const 抢结果 = await 抢忙详(id, 现在);
  if (!抢结果.ok) {
    if (抢结果.原因 === "没有这张卡") return { ok: false, error: "这条消息没有可撤销的记录", 不可再撤: true };
    if (抢结果.原因 === "已处理过") return { ok: false, error: "这条记录已经处理过（已撤销或已变动），请刷新", 不可再撤: true };
    return { ok: false, error: 撤忙话 };
  }
  const { 态, 行 } = 抢结果.抢;
  const 忙主 = 态.忙主;
  const 放 = () => 存态持锁(id, 去忙(态), 忙主).catch(() => false);
  try {
    if (行.status === "processing") {
      await 放();
      return { ok: false, error: "页面上正在处理这条消息，请几秒后再点" };
    }
    const f = await 读未变跟进(态, 行);
    if (!f) {
      // 记录变了（被改过 / 已撤）：什么都不动，卡片改成「已变动」（同飞书卡）
      const 终 = { ...去忙(态), 终: "已变动" as const };
      if (await 存态持锁(id, 终, 忙主).catch(() => false)) await 更新卡(终, 画卡(终), 依赖.卡 ?? {}).catch(() => false);
      return { ok: false, error: 已变动话, 不可再撤: true };
    }
    if (!卡片刚记的能撤(me, f, new Date(现在))) {
      await 放();
      return { ok: false, error: 飞书撤销过时话, 不可再撤: true };
    }
    const 撤 = await 撤这条(id, 态, 行, me, 依赖.撤销);
    if ("败" in 撤) {
      await 放();
      return { ok: false, error: 撤.败 };
    }
    const 新 = { ...去忙(撤.态) };
    await 存态持锁(id, 新, 忙主).catch(() => false);
    await 更新卡(新, 画卡(新), 依赖.卡 ?? {}).catch((e: unknown) => console.warn(`[feishu-page-flow] 撤销后改卡没做完 id=${id} ${e instanceof Error ? e.message : ""}`));
    await recordAudit({ user: me, action: "update", entity: "InboundCommunicationIngest", entityId: id, summary: "飞书消息页点「撤销这条跟进」：已处理", detail: { 来源: "飞书消息页", act: "undo" } }).catch(() => null);
    return { ok: true, message: ["已撤销这条跟进", 撤.态.撤后话, 待办还在话(撤.态)].filter(Boolean).join("。") };
  } catch (e) {
    await 放();
    console.warn(`[feishu-page-flow] 页上撤销出错 id=${id} ${e instanceof Error ? e.message : ""}`);
    return { ok: false, error: "没能撤销，请稍后再点一次" };
  }
}
