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
import type { SessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";
import { 回执客户名 } from "./feishu-receipt-names";
import { 处理入站, 挑客户写入, type 入站动作, type 入站动作结果, type 挑客户结果 } from "./feishu-inbox";
import { 去项目, 记到哪个项目 } from "./feishu-card-action";
import { 先补取旧原件, 画卡, 存态, 更新卡, 挂附件或记失败, 读卡片态, 展开勾, 去忙, type 发卡依赖 } from "./feishu-card-flow";
import { 清暂存, 暂存根 } from "./feishu-attach";
import { 短沟通提示 } from "./tri-state-detail";
import { 二期无效原因 } from "./tri-state-quota";

export type 页依赖 = { 写卡?: (卡: Proposal) => Promise<ApplyResult>; 卡?: 发卡依赖 };

/** 页上挑客户写入：写成后挂暂存附件、卡片改成已写入。返回值同 挑客户写入 */
export async function 页上挑客户写入(me: SessionUser, id: string, customerId: string, 依赖: 页依赖 = {}, 项目id?: string): Promise<挑客户结果> {
  const r = await 挑客户写入(me, id, customerId, 依赖.写卡, 项目id, (i) => 先补取旧原件(i, 依赖.卡 ?? {}));
  if (!r.ok) return r;
  // 认到但看不到那条跟进（写成后客户转给了别人）：不出已写入卡，只回「已经记过了」
  if (r.认到?.看不到) return r;
  try {
    await 挑后收尾(me, id, 依赖.卡 ?? {});
  } catch (e) {
    console.warn(`[feishu-page-flow] 挑客户后挂附件 / 改卡没做完 id=${id} ${e instanceof Error ? e.message : ""}`);
  }
  // 挂完聊天原文再判（按原文，不按纪要）：不算有效的带回去，页上弹窗（E-1358「一定要直接弹窗提醒」）
  const 因 = await 写后未计入(id).catch(() => null);
  return 因 ? { ...r, 未计入: 因 } : r;
}

async function 写后未计入(入站id: string): Promise<string | null> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id: 入站id }, select: { followUpId: true } });
  if (!行?.followUpId) return null;
  const 因 = await 短沟通提示(行.followUpId);
  return 因 && 二期无效原因.includes(因) ? 因 : null;
}

async function 挑后收尾(me: SessionUser, id: string, 卡依赖: 发卡依赖): Promise<void> {
  const 行 = await prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { status: true, customerId: true, followUpId: true, draftJson: true } });
  if (!行 || 行.status !== "confirmed" || !行.followUpId) return;
  const 态 = 读卡片态(行.draftJson);
  if (!态 || 态.终 || 态.模式 === "已写入") return;
  const 客户 = 行.customerId ? await prisma.customer.findUnique({ where: { id: 行.customerId }, select: { id: true, name: true } }) : null;
  const 跟进 = await prisma.followUp.findUnique({ where: { id: 行.followUpId }, select: { content: true } });
  const 内容 = 跟进?.content ?? "";
  // 卡上显示的客户名走回执同一套打码（公海里整串是号码的名字不露）
  const 显名 = 客户 ? await 回执客户名(客户.id).catch(() => "该客户") : 态.客户名;
  // 旧项目（出卡时存的清单 / 记到哪）作废：按这条沟通实际记到的项目重取名字，不沿用卡上写的
  const 记到 = await 记到哪个项目(行.followUpId).catch(() => null);
  const 起: typeof 态 = {
    ...去项目(态),
    ...(记到 ? { 记到项目: 记到 } : {}),
    客户名: 显名,
    要点: 态.模式 === "选人" ? 内容.slice(0, 200) || 态.要点 : 态.要点,
    写入内容: 内容,
    待办卡: 客户 ? 态.待办卡.map((c) => ({ ...c, customerId: 客户.id, customerName: 显名 }) as Proposal) : 态.待办卡,
  };
  // 选人：没有勾选这一步，附件全挂；写前确认：只挂卡上当前勾着的
  const 要挂 = 态.模式 === "写前确认" ? 展开勾(态, new Set(态.勾)) : null;
  const 新 = 去忙(await 挂附件或记失败(id, me, 起, 行.followUpId, 要挂, 卡依赖));
  await 存态(id, 新);
  await 更新卡(新, 画卡(新), 卡依赖);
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
