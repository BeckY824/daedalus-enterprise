/**
 * 「申请恢复这个客户」（E-593 第六件）：销售输入号码撞上公海里「已标无效」的客户，自己恢复不了（只有系统管理员、回收站副手能恢复），
 * 当场点一下，给全部在岗系统管理员发一条站内通知（走 notify，飞书推送和别的通知一样），带客户号、客户名、申请人、申请时刻，点进去落到该客户。
 * - 不是审批流：不记申请表，写一行操作日志（action = restore-request）；不改恢复权限，仍只有系统管理员 / 回收站副手能恢复
 * - 界面只传号码（类型 + 值），不传客户 id：申请人看不到无效客户的其他信息；服务端重查、确认这个号码当前确实撞到一家已标无效的公海客户才发
 * - 同一人对同一客户 24 小时内只发一次，再点说「已申请过，等系统管理员处理」
 * - 系统管理员恢复后（pool/actions 恢复有效客户）给 30 天内申请过的人回一条「你申请恢复的客户 NO.xxx 已恢复」，一次申请只回一次
 */
import { prisma } from "@/lib/prisma";
import { recordAudit } from "@/lib/audit";
import { 客户编号显示 } from "@/lib/customer-no";
import { businessDayjs } from "@/lib/business-clock";
import { 企业版 } from "./switch";
import { 读组织, 权限组织 } from "./org";
import { 能恢复 } from "./permissions";
import { notify } from "./notify";
import { 客户显名 } from "./customer-title";
import { 全公司查号, 首条撞的, type 验好的号 } from "./contact-dedupe";
import { 系统管理员们 } from "./tri-state-people";
import { getBusiness } from "@/lib/business";

export const 申请动作 = "restore-request";
export const 申请通知种类 = "申请恢复";
export const 恢复回执种类 = "恢复回执";
const 去重毫秒 = 24 * 3600_000;
const 回执窗毫秒 = 30 * 24 * 3600_000;

export const 申请话 = {
  已发: "已通知系统管理员，恢复后会告诉你",
  已申请过: "已申请过，等系统管理员处理",
  不是无效: "这个客户已不是无效状态了，请重新查重",
  能自己恢复: "你有恢复权限，可以直接恢复",
  没人可通知: "现在没有在岗的系统管理员可以通知，请直接联系公司管理员",
} as const;

export type 申请结果 = { ok: true; 提示: string; 已申请过?: true; 已不在?: true } | { ok: false; error: string };

type 人 = { id: string; name: string };

/** 申请人 me 对这个号码撞上的无效客户发起恢复申请。号码已验过格式 */
export async function 申请恢复无效客户(me: 人, 号: 验好的号): Promise<申请结果> {
  if (!企业版()) return { ok: false, error: "企业版才有无效客户" };
  if ((await getBusiness()).projectMode !== true) return { ok: false, error: "企业版项目模式才有无效客户" };
  const 挑 = await 首条撞的(prisma, await 全公司查号(prisma, 号.类型, 号.值, 号.键));
  if (!挑?.pool || !挑.poolInvalidAt) return { ok: true, 已不在: true, 提示: 申请话.不是无效 };
  if (能恢复(me, await 权限组织())) return { ok: false, error: 申请话.能自己恢复 };
  const 客户 = await prisma.customer.findUnique({ where: { id: 挑.id }, select: { id: true, name: true, shortName: true, customerNo: true } });
  if (!客户) return { ok: true, 已不在: true, 提示: 申请话.不是无效 };
  const 过 = await prisma.auditLog.findFirst({ where: { action: 申请动作, entityId: 客户.id, userId: me.id, at: { gte: new Date(Date.now() - 去重毫秒) } }, select: { id: true } });
  if (过) return { ok: true, 已申请过: true, 提示: 申请话.已申请过 };
  const 收 = 系统管理员们(await 读组织());
  if (!收.length) return { ok: false, error: 申请话.没人可通知 };
  const 号显 = 客户编号显示(客户);
  const 现在 = new Date();
  const 新记ids: string[] = [];
  await notify(收, {
    kind: 申请通知种类,
    title: `${me.name} 申请恢复无效客户：${客户显名(客户)}`,
    body: `客户号 ${号显}，申请人 ${me.name}，申请时刻 ${businessDayjs(现在).format("M 月 D 日 HH:mm")}。恢复后客户回到公海，申请人可照常领取或分配。`,
    link: `/customers/${客户.id}`,
    // 同一人同一客户同一分钟只记一次：挡住双击、两个窗口同时点；24 小时的限制靠上面查操作日志
    key: `restore-request:${客户.id}:${me.id}:${Math.floor(现在.getTime() / 60_000)}`,
    新记ids,
  });
  // 一条都没记上 = 同一刻另一次点击已经发了
  if (!新记ids.length) return { ok: true, 已申请过: true, 提示: 申请话.已申请过 };
  await recordAudit({
    user: me, action: 申请动作, entity: "Customer", entityId: 客户.id,
    summary: `申请恢复无效客户 ${号显}`,
    detail: { 通知了: 收.length },
  });
  return { ok: true, 提示: 申请话.已发 };
}

/**
 * 系统管理员（或回收站副手）恢复了这几位无效客户：给 30 天内申请过恢复的人各回一条（申请一次回一次，按申请那行日志的 id 去重）。
 * 申请人已停用、或就是点恢复的人自己不发。从不抛：恢复已经做成，通知只是顺带的
 */
export async function 恢复了回给申请人(me: 人, 客户ids: readonly string[]): Promise<void> {
  if (!企业版() || !客户ids.length) return;
  try {
    const 申请们 = await prisma.auditLog.findMany({
      where: { action: 申请动作, entityId: { in: [...客户ids] }, at: { gte: new Date(Date.now() - 回执窗毫秒) } },
      select: { id: true, userId: true, entityId: true },
    });
    if (!申请们.length) return;
    const 在职 = new Set((await prisma.user.findMany({ where: { id: { in: [...new Set(申请们.map((a) => a.userId))] }, active: true }, select: { id: true } })).map((u) => u.id));
    const 客户们 = await prisma.customer.findMany({ where: { id: { in: [...new Set(申请们.map((a) => a.entityId ?? ""))] } }, select: { id: true, customerNo: true } });
    const 号 = new Map(客户们.map((c) => [c.id, 客户编号显示(c)]));
    for (const a of 申请们) {
      if (a.userId === me.id || !在职.has(a.userId) || !a.entityId) continue;
      await notify([a.userId], {
        kind: 恢复回执种类,
        title: `你申请恢复的客户 ${号.get(a.entityId) ?? ""} 已恢复`,
        body: "客户已回到公海，可再查一次这个号码，按查重结果继续。",
        link: null,
        key: `restore-request-done:${a.id}`,
      });
    }
  } catch (e) {
    console.warn("[通知] 恢复回执没发：", e instanceof Error ? e.message : e);
  }
}
