/**
 * 点选客户后补拟待办（T-1255）：第一遍没认准客户时计划卡拟不出来。跟进先写、卡先回，再用点中的客户让模型拟一次，只取计划卡；
 * 待办仍要人点「记下这条待办」才存。每位客户只拟一次；拟失败不影响已写的跟进。原文只从草稿里读，不另存、不进日志。
 */
import { 包库 } from "@/lib/pack-db";
import { 代某人跑, type SessionUser } from "@/lib/auth";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import type { Proposal } from "@/lib/agent/proposals";
import { 时刻转北京墙钟 } from "@/lib/project-core/time-fields";
import { 默认出卡, 读草稿 } from "@/packs/feishu/lib/feishu-direct";
import { 补拟料 } from "@/packs/feishu/lib/feishu-two-customers";
import { 回执客户名 } from "@/packs/feishu/lib/feishu-receipt-names";
import { 画卡, 更新卡, 读卡片态, 搜索页链接, AI总限毫秒, type 卡片态, type 发卡依赖 } from "@/packs/feishu/lib/feishu-card-flow";
import { 缺待办, 记拟给, type 补拟记 } from "@/packs/feishu/lib/feishu-late-plan-state";
import { 记原有 } from "@/packs/feishu/lib/feishu-late-resched";
import type { 回调依赖 } from "@/packs/feishu/lib/feishu-card-action";

const prisma = 包库("飞书");

export type 补拟依赖 = 发卡依赖 & Pick<回调依赖, "出卡" | "AI总限">;

/** 限时：超时当作没跑成（返回 null），不让一次长跑把忙锁拖过期 */
export async function 限时<T>(p: Promise<T>, 毫秒: number): Promise<T | null> {
  let 钟: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([p, new Promise<null>((resolve) => { 钟 = setTimeout(() => resolve(null), 毫秒); })]);
  } finally {
    if (钟) clearTimeout(钟);
  }
}

const 读行 = (id: string) => prisma.inboundCommunicationIngest.findUnique({ where: { id }, select: { draftJson: true, customerId: true, receivedAt: true } });

/** 条件更新草稿顶层的「补拟」：改 返回 null = 不用写 */
async function 改补拟(id: string, 改: (旧: 补拟记 | undefined) => 补拟记 | null): Promise<boolean> {
  for (let k = 0; k < 4; k++) {
    const 底 = (await 读行(id))?.draftJson;
    if (!底) return false;
    const j = JSON.parse(底) as { 补拟?: 补拟记 };
    const 新 = 改(j.补拟);
    if (!新) return false;
    const r = await prisma.inboundCommunicationIngest.updateMany({ where: { id, draftJson: 底 }, data: { draftJson: JSON.stringify({ ...j, 补拟: 新 }) } });
    if (r.count === 1) return true;
  }
  return false;
}

async function 拟(入站id: string, 客户id: string, 我: SessionUser, 依赖: 补拟依赖, 钟: () => number): Promise<void> {
  let 卡们: Proposal[] = [];
  try {
    // 总限从真正开始拟算起：记上之后还要回卡、排后台
    await 改补拟(入站id, (旧) => (旧?.客户 === 客户id && !旧.完 ? { ...旧, 起: 钟() } : null));
    const 行 = await 读行(入站id);
    const 只 = await 补拟料(行?.draftJson, 客户id); // T-1462：图里两位客户，只给这位那张的内容
    const 文 = 只 ?? 读草稿(行?.draftJson ?? null)?.文;
    if (行 && 文) {
      // 文字转发没有日期分隔行：补上收到那天，相对日期按那天算
      const 是聊天包 = 只 === undefined && !!读卡片态(行.draftJson)?.条;
      const 带日 = 是聊天包 ? 文 : `—— ${时刻转北京墙钟(行.receivedAt)!.slice(0, 10)} ——\n${文}`;
      const 客户 = { id: 客户id, 名: await 回执客户名(客户id, true).catch(() => "该客户") };
      const 出 = await 限时((依赖.出卡 ?? 默认出卡)({ 文: 带日, 我, 客户, 围: true, ...(是聊天包 ? {} : { 转发: true }) }), 依赖.AI总限 ?? AI总限毫秒);
      if (出 && !出.写不了) 卡们 = 出.卡们.filter((c) => c.kind === "add_plan" && c.customerId === 客户id).map((c) => 记拟给(c, 客户id));
      卡们 = await 记原有(卡们, { 客户id, 我id: 我.id });
    }
  } catch {
    console.warn(`[feishu-late-plan] 补拟待办没跑成 id=${入站id}`);
  }
  if (!(await 改补拟(入站id, (旧) => (旧?.客户 === 客户id ? { ...旧, 卡: 卡们, 完: true } : null)))) return;
  const 后 = await 读行(入站id);
  const 态 = 读卡片态(后?.draftJson ?? null, 后?.customerId);
  if (态 && !态.终 && 态.模式 !== "选人") await 更新卡(态, 画卡(态, [], 搜索页链接()), 依赖);
}

/**
 * 点击处理完、存态之后、画卡之前调：返回库里现在的卡片态（别的点击期间补好的待办也在里面）；
 * 这一下是选客户且要补拟，就先记上「补拟中」，返回的 再拟 等卡回完再跑。
 * 钟：注入的时钟。超过总限还没拟完的（进程重启过）当拟完。
 */
export async function 认补拟(入站id: string, act: string, 态: 卡片态, 我: SessionUser, 依赖: 补拟依赖, 钟: () => number): Promise<{ 态: 卡片态; 再拟?: () => Promise<void> }> {
  const 现在 = 钟();
  await 改补拟(入站id, (旧) => (旧 && !旧.完 && 现在 - (旧.起 ?? 0) > (依赖.AI总限 ?? AI总限毫秒) ? { ...旧, 完: true } : null));
  let 行 = await 读行(入站id);
  const 客户id = 行?.customerId;
  const 要 = act === "pick" && !!客户id && !态.终 && 态.模式 !== "选人" && 缺待办(态) &&
    (await 改补拟(入站id, (旧) => (旧?.客户 === 客户id ? null : { 客户: 客户id, 卡: [], 起: 现在 })));
  if (要) 行 = await 读行(入站id);
  return { 态: 读卡片态(行?.draftJson ?? null, 行?.customerId) ?? 态, ...(要 ? { 再拟: () => 拟(入站id, 客户id, 我, 依赖, 钟) } : {}) };
}

/** 再拟 挂到后台：不占入站串行队列、不让页面等模型；测试用 等通知推完 等它 */
export async function 后台补拟(入站id: string, 我: SessionUser, 再拟: () => Promise<void>): Promise<void> {
  const { 挂后台推 } = await import("@/lib/enterprise/notify");
  挂后台推(代某人跑(我, () => 以谁的身份(我.id, 再拟)).catch(() => console.warn(`[feishu-late-plan] 补拟待办没跑完 id=${入站id}`)));
}
