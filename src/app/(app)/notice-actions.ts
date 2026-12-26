"use server";
/**
 * 企业版站内通知（2026-11-01）：顶栏铃铛读、标已读；设置 → 组织里的「飞书推送」开关。
 *
 * 通知只看、只标自己的。飞书推送开关跟改后台设置一个口径：只有总管理（勾了「不管设置」的不行），
 * 管理员只读；账号角色不算，没设业务角色 = 不能改。
 */
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { setSetting } from "@/lib/settings";
import { 企业版 } from "@/lib/enterprise/switch";
import { 能力, 能力表 } from "@/lib/capability";
import { prisma } from "@/lib/prisma";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 我的通知, 未读通知数, 铃铛最新时间, 标通知已读, 全部通知已读, type 通知行 } from "@/lib/enterprise/notify";
import { 飞书推送开着, 飞书推送开关键, 推送凭据 } from "@/lib/enterprise/feishu-push";
import { 我能放弃的, 放弃链接项目, type 豁免次 } from "@/lib/enterprise/lead-giveup";
import { 改直达链接们 } from "@/lib/project/customer-detail-direct";
import { 申请通知种类, 还在等的申请通知, 驳回恢复申请 as 驳回恢复申请内核, type 驳回结果 } from "@/lib/enterprise/restore-request";
import { 静音点评进展 } from "@/lib/enterprise/review-progress-notice";
import { 系统管理员们 } from "@/lib/enterprise/tri-state-people"; import { 名字打码器, 认不出也打, 链接编号 } from "@/lib/enterprise/name-mask";

/** 铃铛里一批最多判几条能放弃（通知最近 30 条，带放弃链接的只是其中一部分） */
const 铃铛放弃最多 = 30;

export async function 读我的通知(): Promise<{ 行们: 通知行[]; 未读: number }> {
  if (!企业版()) return { 行们: [], 未读: 0 };
  const me = await requireUser();
  const [行们, 未读] = await Promise.all([我的通知(me.id), 未读通知数(me.id)]);
  // 带「放弃（豁免）」的（分到我的线索、超时提醒，11-21）：此刻还能放弃的才给按钮（发的时候能、现在不能了的不给）。
  // 一条都没带就不查；带了的一批判（lead-giveup.ts 我能放弃的，只查本人）
  const 能 = 行们.some((r) => 放弃链接项目(r.link))
    ? new Map((await 我能放弃的(me, new Date(), 铃铛放弃最多)).map((x) => [x.projectId, x.次] as const))
    : new Map<string, 豁免次 | undefined>();
  // 去项目页的链接换成项目页会跳去的最终地址（跳转优化 PR-A：点了不经过重定向那段空白；?giveup=1 照样带着，同项目页那条跳转）。
  // 放弃项目 按原链接认，先认再换
  const 到 = await 改直达链接们(me, 行们.map((r) => r.link));
  // 「申请恢复」那条：我是接收人、客户此刻还是无效、这条说的那次申请还在等的才给「驳回」（E-599 二）；已恢复 / 已驳回 / 我不是接收人都不摆，同一客户办结过的旧申请也不跟着新申请摆
  const 申请客户 = (r: 通知行) => (r.kind === 申请通知种类 ? /^\/customers\/([^/?#]+)$/.exec(r.link ?? "")?.[1] : undefined);
  const 驳回们 = new Set<string>();
  const 申请们 = [...new Set(行们.map(申请客户).filter((x): x is string => !!x))];
  if (申请们.length && 系统管理员们(await 读组织()).includes(me.id)) {
    const 无效 = await prisma.customer.findMany({ where: { id: { in: 申请们 }, poolInvalidAt: { not: null }, pool: { isNot: null } }, select: { id: true } });
    for (const c of 无效) for (const id of await 还在等的申请通知(c.id, 行们.filter((r) => 申请客户(r) === c.id).map((r) => r.id))) 驳回们.add(id);
  }
  const 打 = await 名字打码器(me.id); // 通知里的名字打码（T-1099）
  return 打.深({
    行们: 行们.map((r, i) => {
      const id = 放弃链接项目(r.link);
      const 客 = 申请客户(r);
      return { ...r, title: 认不出也打(打, r.title, 链接编号(r.link)), body: 认不出也打(打, r.body, 链接编号(r.link)), link: 到[i], ...(id && 能.has(id) ? { 放弃项目: id, 豁免次: 能.get(id) } : {}), ...(客 && 驳回们.has(r.id) ? { 驳回客户: 客 } : {}) };
    }),
    未读,
  }, null, 打.全藏);
}

export async function 读未读通知数(): Promise<number> {
  if (!企业版()) return 0;
  const me = await requireUser();
  return 未读通知数(me.id);
}

/** 铃铛每分钟问一次：未读数 + 最新一条通知的时间（毫秒；没有通知 = 0）。数据失效判「来了新通知」看最新时间，不看未读数（读了几条同时来了新的，数不变也算） */
export async function 读通知动静(): Promise<{ 未读: number; 最新: number }> {
  if (!企业版()) return { 未读: 0, 最新: 0 };
  const me = await requireUser();
  const [未读, 最新] = await Promise.all([未读通知数(me.id), 铃铛最新时间(me.id)]);
  return { 未读, 最新 };
}

export async function 标已读(id: string): Promise<number> {
  if (!企业版()) return 0;
  const me = await requireUser();
  await 标通知已读(me.id, id);
  return 未读通知数(me.id);
}

export async function 全部标已读(): Promise<number> {
  if (!企业版()) return 0;
  const me = await requireUser();
  await 全部通知已读(me.id);
  return 0;
}

/** 「不再提醒这个项目」（F-072，点评后项目有进展的提醒上）：记一行静音；他再次点评这个项目就自动恢复 */
export async function 不再提醒点评进展(projectId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!能力(能力表.教练话题)) return { ok: false, error: "只有企业版能用" };
  const me = await requireUser();
  if (typeof projectId !== "string" || !projectId.trim() || projectId.length > 100) return { ok: false, error: "项目不对" };
  await 静音点评进展(prisma, me.id, projectId.trim());
  return { ok: true };
}

/** 驳回「申请恢复无效客户」（E-599 二）：铃铛、客户详情页共用；只有收到申请的在岗系统管理员，理由必填。
 *  铃铛带上点的是哪条通知：列表停着没刷新、那次申请已办结的，不能驳回到同一客户后来的新申请上 */
export async function 驳回恢复申请(客户id: string, 理由: string, 通知id?: string): Promise<驳回结果> {
  const me = await requireUser();
  if (企业版() && 通知id !== undefined && 系统管理员们(await 读组织()).includes(me.id)
    && !(await 还在等的申请通知(String(客户id ?? ""), [String(通知id)])).size) return { ok: false, error: "这条申请已经处理过了，请重新打开铃铛看最新的" };
  const r = await 驳回恢复申请内核(me, String(客户id ?? ""), String(理由 ?? ""));
  if (r.ok) revalidatePath(`/customers/${客户id}`);
  return r;
}

/* ───────────────────────── 飞书推送开关 ───────────────────────── */

export type 飞书推送概况 = { 开: boolean; 能改: boolean; 配了应用: boolean; 配了地址: boolean };

/** 和改后台设置一个口径（lib/enterprise/permissions.ts）：只有总管理，勾了「不管设置」的不行；管理员只读 */
async function 能改推送(meId: string): Promise<boolean> {
  const u = await prisma.user.findUnique({ where: { id: meId }, select: { id: true, role: true, active: true } });
  return !!u?.active && 能改后台设置(u, await 权限组织());
}

export async function 读飞书推送(): Promise<飞书推送概况 | null> {
  if (!企业版()) return null;
  const me = await requireUser();
  const [开, 能改, 凭据] = await Promise.all([飞书推送开着(), 能改推送(me.id), 推送凭据()]);
  return { 开, 能改, 配了应用: 凭据 !== null, 配了地址: !!process.env.ENT_PUBLIC_URL?.trim() };
}

export async function 设飞书推送(开: boolean): Promise<{ ok: true; 概况: 飞书推送概况 } | { ok: false; error: string }> {
  if (!企业版()) return { ok: false, error: "只有企业版能用" };
  const me = await requireUser();
  if (!(await 能改推送(me.id))) return { ok: false, error: "只有总管理员能改飞书推送" };
  if (开 === (await 飞书推送开着())) return { ok: true, 概况: (await 读飞书推送())! };
  await setSetting(飞书推送开关键, 开 === true);
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 飞书推送开关键, summary: `${开 ? "打开" : "关掉"}飞书推送` });
  revalidatePath("/settings");
  return { ok: true, 概况: (await 读飞书推送())! };
}
