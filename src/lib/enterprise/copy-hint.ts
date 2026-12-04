/**
 * 记沟通框「同客户上一条」读法（E-843）：客户页 读同客户上一条、项目页 读客户上一条、首页 读项目客户上一条、查重领取复制上一条 共用的闸。
 * 只回布尔「和同客户上一条一字不差」、不回上一条原文（原文受沟通可见收窄约束，不能发前端）。口径见 meaningless-dup.ts 内容是复制上一条。
 *
 * 放行条件 = 和保存同一道写权限（saveFollowUp / 记项目沟通 的挂项目那几道）：只读创建人、没设业务角色、只看某人、市场视角沟通被遮的人，
 * 记不了这位客户的沟通，就不能借这个读法判「上一条是不是这句」（一句句试探 = 探出被遮沟通的内容）。
 * 不放行回 {ok:false}：前端 useSameCustomerCopy 只在 ok===true 时才记结果，和「不是复制」一样不出那句，状态条不冲突
 */
import { prisma, defaultClient } from "@/lib/prisma";
import { 企业版 } from "@/lib/enterprise/switch";
import { 内容是复制上一条 } from "@/lib/enterprise/meaningless-dup";
import { 只读客户 } from "@/lib/team-scope";
import { 权限组织 } from "@/lib/enterprise/org";
import { 没设业务角色, 只读角色, 只看的人, 能领公海 } from "@/lib/enterprise/permissions";
import { 定沟通挂哪个项目, 核沟通项目 } from "@/lib/project/follow-needs-project";
import { 沟通要选项目话 } from "@/lib/project/follow-needs-project-text";

export type 上一条结果 = { ok: true; 复制: boolean } | { ok: false; error: string };

export const 复制读法每分钟上限 = 30;
export const 限频话 = "操作太频繁，请稍后再试";
const 窗口毫秒 = 60_000;
const 计数 = new Map<string, { 起: number; 次: number }>();

/** 每人每分钟最多 30 次（进程内计数；四个读法共用）。超了回那句话，没超回 null 并记一次 */
export function 复制读法限频(我: string, 此刻 = Date.now()): string | null {
  const x = 计数.get(我);
  if (!x || 此刻 - x.起 >= 窗口毫秒) {
    if (计数.size > 5000) for (const [k, v] of 计数) if (此刻 - v.起 >= 窗口毫秒) 计数.delete(k);
    计数.set(我, { 起: 此刻, 次: 1 });
    return null;
  }
  if (x.次 >= 复制读法每分钟上限) return 限频话;
  x.次 += 1;
  return null;
}
/** 测试用：清掉计数 */
export function 清复制读法限频() { 计数.clear(); }

type 用户 = Parameters<typeof 定沟通挂哪个项目>[0];

export async function 读客户复制上一条(我: 用户 & { id: string }, customerId: unknown, 内容: unknown, 项目id?: string): Promise<上一条结果> {
  if (typeof customerId !== "string" || !customerId) return { ok: false, error: "要记哪位客户？" };
  if (typeof 内容 !== "string") return { ok: false, error: "没有要比的内容" };
  const 限 = 复制读法限频(我.id);
  if (限) return { ok: false, error: 限 };
  if (!企业版()) return { ok: true, 复制: false };
  const c = await prisma.customer.findUnique({ where: { id: customerId }, select: { id: true, salesOwnerId: true, channelOwnerId: true, pool: { select: { customerId: true } } } });
  if (!c) return { ok: false, error: "这位客户已经不在了，刷新看看" };
  const 挡 = await 记不了沟通(我, c, 项目id);
  if (挡) return { ok: false, error: 挡 };
  return { ok: true, 复制: await 内容是复制上一条(prisma, { customerId, ownerId: 我.id, 内容: 内容.slice(0, 20000) }) };
}

const 没权限话 = "你没有权限给这个客户记沟通，请找负责人";

/** 这位客户（或这个项目）我能不能新记一条沟通：和保存同一套判断。不能 = 回那一句，能 = null */
async function 记不了沟通(我: 用户 & { id: string }, c: { id: string; salesOwnerId: string | null; channelOwnerId: string | null; pool: unknown }, 项目id?: string): Promise<string | null> {
  const org = await 权限组织();
  if (没设业务角色(org, 我.id) || 只读角色(我, org) || 只看的人(org, 我.id)) return 没权限话;
  if (项目id) {
    // 项目页 / 首页卡：这个项目我能往里记（在推的记沟通，交付结清的记售后回访），同 核沟通项目
    const 正常 = await 核沟通项目(我, c.id, 项目id, false);
    if (正常 === null || (await 核沟通项目(我, c.id, 项目id, true)) === null) return null;
    return 没权限话;
  }
  if (c.pool) return 能领公海(我, org) ? null : 没权限话;
  const 只读档 = await 只读客户(defaultClient, c);
  const 定 = await 定沟通挂哪个项目(我, c.id, null);
  if (定.ok || 定.error === 沟通要选项目话 || 定.售后?.length) return null;
  // 客户对我只读（项目组员那一档）：没有我能记的项目就记不了；自己的 / 同事的客户没项目可以先建项目再记
  if (只读档 === "全") return 没权限话;
  return 定.没项目 ? null : 没权限话;
}
