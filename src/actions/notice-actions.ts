"use server";
/**
 * 企业版站内通知（2026-11-01）：顶栏铃铛读、标已读；设置 → 组织里的「飞书推送」开关。
 *
 * 通知只看、只标自己的。飞书推送开关跟改后台设置一个口径：只有总管理（勾了「不管设置」的不行），
 * 管理员只读；账号角色不算，没设业务角色 = 不能改。
 */
import { createHash } from "node:crypto";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { setSetting } from "@/lib/settings";
import { 有规矩 } from "@/lib/house-rules";
import { 能力, 能力表 } from "@/lib/capability";
import { prisma } from "@/lib/prisma"; import { 分段查 } from "@/lib/sql-chunk";
import { 权限组织, 读组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 我的通知, 未读通知数, 铃铛最新时间, 标通知已读, 补标已读, 按原样标已读, 全部通知已读, 通知种类数, type 通知行 } from "@/lib/enterprise/notify";
import { 服务端零散口 } from "@/packs/misc-server-steps";
import { 飞书推送开关键 } from "@/lib/settings-pack-words";
import { 我能放弃的, 放弃链接项目, type 豁免次 } from "@/lib/enterprise/lead-giveup";
import { 改直达链接们 } from "@/lib/project/customer-detail-direct";
import { 申请通知种类, 还在等的申请通知, 驳回恢复申请 as 驳回恢复申请内核, type 驳回结果 } from "@/lib/enterprise/restore-request";
import { 静音点评进展 } from "@/lib/enterprise/review-progress-notice";
import { 消息现况们, type 消息现况 } from "@/lib/enterprise/notice-live";
import { 消息类别们, 类别条件, 静音不算要办, type 消息看 } from "@/lib/enterprise/notice-category";
import { 通知显示 } from "@/lib/enterprise/notice-display";
import { 系统管理员们 } from "@/lib/enterprise/tri-state-people"; import { 名字打码器, 认不出也打, 链接编号 } from "@/lib/enterprise/name-mask";

/** 铃铛里一批最多判几条能放弃（通知最近 30 条，带放弃链接的只是其中一部分） */
const 铃铛放弃最多 = 30;

export async function 读我的通知(): Promise<{ 行们: 通知行[]; 未读: number }> {
  if (!有规矩("通知")) return { 行们: [], 未读: 0 };
  const me = await requireUser();
  const [行们, 原未读] = await Promise.all([我的通知(me.id), 未读通知数(me.id)]);
  const { 现况, 补标, 标了 } = await 判现况(me, 行们);
  const 装 = await 装通知(me, 行们);
  return { 行们: 装.map((r) => ({ ...r, ...(现况[r.id] ? { 现况: 现况[r.id] } : {}), ...(补标.has(r.id) ? { read: true } : {}) })), 未读: Math.max(0, 原未读 - 标了) };
}

/** 每条那件事现在办没办；已办还没读的补标已读（看别人时不写库）。要喂库里原样的行：打过码、换过链接的认不准。判不出来、写不进都不连累列表 */
async function 判现况(me: Awaited<ReturnType<typeof requireUser>>, 行们: 通知行[]): Promise<{ 现况: Record<string, 消息现况>; 补标: Set<string>; 标了: number; 没判成?: true }> {
  let 没判成: true | undefined;
  const 现况 = await 消息现况们(me, 行们).catch((e: unknown) => {
    没判成 = true;
    console.error("[notice] 消息现况没判成：", e instanceof Error ? e.message : e);
    return {} as Record<string, 消息现况>;
  });
  const 要补 = me.视图由 ? [] : 行们.filter((r) => !r.read && 现况[r.id]?.态 === "已办");
  // 标了几条按库里说的算：读和写之间合并行又顶新的不盖，那条仍算未读
  let 补标 = new Set(要补.map((r) => r.id));
  const 标了 = await 补标已读(me.id, 要补).catch((e: unknown) => {
    console.error("[notice] 已办没补标上：", e instanceof Error ? e.message : e);
    补标 = new Set();
    return 0;
  });
  return { 现况, 补标, 标了, 没判成 };
}

/** 读出来的通知装上现判的按钮字段、换直达链接、名字打码：铃铛和消息页共用，只能喂本人的行 */
async function 装通知(me: Awaited<ReturnType<typeof requireUser>>, 行们: 通知行[]): Promise<通知行[]> {
  // 带「放弃（豁免）」的（分到我的线索、超时提醒，11-21）：此刻还能放弃的才给按钮（发的时候能、现在不能了的不给）。
  // 一条都没带就不查；带了的一批判（lead-giveup.ts 我能放弃的，只查本人）
  const 能 = 行们.some((r) => 放弃链接项目(r.link))
    ? new Map((await 我能放弃的(me, new Date(), Math.max(铃铛放弃最多, 行们.length))).map((x) => [x.projectId, x.次] as const))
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
  return 打.深(行们.map((r, i) => {
    const id = 放弃链接项目(r.link);
    const 客 = 申请客户(r);
    return { ...r, title: 认不出也打(打, r.title, 链接编号(r.link)), body: 认不出也打(打, r.body, 链接编号(r.link)), link: 到[i], ...(id && 能.has(id) ? { 放弃项目: id, 豁免次: 能.get(id) } : {}), ...(客 && 驳回们.has(r.id) ? { 驳回客户: 客 } : {}) };
  }), null, 打.全藏);
}

const 每页 = 30;
/** 「要处理」只判最近这么多条（不对几千条旧消息逐条判） */
const 要办找几条 = 200;

export async function 读消息页(问: { 看?: string; 页数?: number; 之后?: string; /** 浏览器里记着的行：回「没了」里说哪些已经收回 */ 记着?: string[] } = {}): Promise<消息页数据> {
  const me = await requireUser();
  const 最近 = await 我的通知(me.id, 要办找几条, { 上限: 要办找几条 });
  const 近判 = await 判现况(me, 最近);
  const 装近 = (await 装通知(me, 最近)).map((r) => (近判.补标.has(r.id) ? { ...r, read: true } : r));
  const 近现况 = 静音不算要办(装近, 近判.现况);
  const 要办 = 装近.filter((r) => 近现况[r.id]?.态 === "要办");
  // 没指定看哪一类：有要处理的停在「要处理」，没有停在「全部」
  const 看: 消息看 = (["要处理", "未读", "全部", ...消息类别们] as const).find((x) => x === 问.看) ?? (要办.length ? "要处理" : "全部");
  // 页数：静默重拉时一次把已展开的几页拉回来；上限 20 页
  const 条 = 每页 * Math.min(Math.max(1, Math.floor(Number(问.页数) || 1)), 20);
  const 类别 = 消息类别们.find((c) => c === 看);
  const 原行 = 看 === "要处理" ? [] : await 我的通知(me.id, 条 + 1, {
    ...(类别 ? { 类别: 类别条件(类别) } : {}), 只未读: 看 === "未读",
    之后: typeof 问.之后 === "string" ? 问.之后 : undefined, 上限: 条 + 1,
  });
  const 页 = 原行.slice(0, 条);
  const 旧 = 页.filter((r) => !近现况[r.id]);
  const 旧判 = 旧.length ? await 判现况(me, 旧) : { 现况: {}, 补标: new Set<string>(), 没判成: undefined };
  const 装旧 = 旧.length ? (await 装通知(me, 旧)).map((r) => (旧判.补标.has(r.id) ? { ...r, read: true } : r)) : [];
  const 旧现况 = 静音不算要办(装旧, 旧判.现况);
  // 撤销转让这类会把通知收回（删行）：浏览器记着的行里已经没有的要说出来，不然会当成「办完了」插回原位，点进去是空的（T-1621）
  const 记着 = Array.isArray(问.记着) ? [...new Set(问.记着.filter((x) => typeof x === "string" && x.length <= 64))].slice(0, 1000) : [];
  const 还在 = new Set((await 分段查(记着, (段) => prisma.entNotice.findMany({ where: { userId: me.id, id: { in: 段 } }, select: { id: true } }))).map((x) => x.id));
  const 没了 = 记着.filter((x) => !还在.has(x));
  const 数 = await 通知种类数(me.id); // 补标之后再数，左栏的未读数才对得上
  const 按 = new Map([...装近, ...装旧].map((r) => [r.id, 通知显示(r)]));
  return {
    看,
    行们: 页.map((r) => 按.get(r.id)!),
    要办: 要办.map((r) => 按.get(r.id)!),
    现况: { ...近现况, ...旧现况 },
    还有: 原行.length > 条,
    数,
    ...(没了.length ? { 没了 } : {}),
    ...(近判.没判成 || 旧判.没判成 ? { 没判成: true as const } : {}),
  };
}

/** 消息页一次读的东西：当前这一类的一段列表、要处理的行、现况、各 kind 的总数和未读数 */
export type 消息页数据 = { 看: 消息看; 行们: 通知行[]; 要办: 通知行[]; 现况: Record<string, 消息现况>; 还有: boolean; 数: { kind: string; 总: number; 未读: number }[];
  /** 问的「记着」里已经收回（库里没有）的 */
  没了?: string[];
  /** 现判抛错了：客户端留着原样，不写已处理、不收钮 */
  没判成?: true };

export async function 读未读通知数(): Promise<number> {
  if (!有规矩("通知")) return 0;
  const me = await requireUser();
  return 未读通知数(me.id);
}

/** 铃铛每分钟问一次：未读数 + 最新一条通知的时间（毫秒；没有通知 = 0）。数据失效判「来了新通知」看最新时间，不看未读数（读了几条同时来了新的，数不变也算） */
export async function 读通知动静(): Promise<{ 未读: number; 最新: number }> {
  if (!有规矩("通知")) return { 未读: 0, 最新: 0 };
  const me = await requireUser();
  const [未读, 最新] = await Promise.all([未读通知数(me.id), 铃铛最新时间(me.id)]);
  return { 未读, 最新 };
}

/** 抽屉「知晓」一次最多画几条、往回看几天（T-1690 四） */
const 知晓条数 = 20, 知晓天数 = 14;

type 登录人 = Awaited<ReturnType<typeof requireUser>>;

/** 看过的是哪一版：createdAt 加库里原标题、正文（打码、换链接之前的） */
const 知晓版本 = (r: 通知行) => `${Date.parse(r.createdAt)}-${createHash("sha1").update(JSON.stringify([r.title, r.body])).digest("base64url").slice(0, 12)}`;

/** 本人还没读的近 14 天消息：原 = 库里原样的行，看 = 现况是「只看」的（装好的）。现况没判成抛错，免得把要办的当知晓标掉 */
async function 取只看(me: 登录人): Promise<{ 原: 通知行[]; 看: 通知行[] }> {
  const 起 = Date.now() - 知晓天数 * 86_400_000;
  const 原 = (await 我的通知(me.id, 要办找几条, { 只未读: true, 上限: 要办找几条 })).filter((r) => Date.parse(r.createdAt) >= 起);
  const 判 = await 判现况(me, 原);
  if (判.没判成) throw new Error("消息现况没判成");
  const 装 = await 装通知(me, 原.filter((r) => !判.补标.has(r.id)));
  const 现况 = 静音不算要办(装, 判.现况);
  return { 原, 看: 装.filter((r) => 现况[r.id]?.态 === "只看") };
}

/** 本人还没读、现况是「只看」的近 14 天消息；看别人时不取 */
export async function 读知晓(): Promise<{ 项: { id: string; 版: string; 标题: string; 时: string; 链接: string | null }[]; 还有: number }> {
  if (!有规矩("通知")) return { 项: [], 还有: 0 };
  const me = await requireUser();
  if (me.视图由) return { 项: [], 还有: 0 };
  const { 原, 看 } = await 取只看(me);
  const 版 = new Map(原.map((r) => [r.id, 知晓版本(r)]));
  return {
    项: 看.slice(0, 知晓条数).map(通知显示).map((r) => ({ id: r.id, 版: 版.get(r.id)!, 标题: r.title, 时: r.createdAt, 链接: r.link })),
    还有: Math.max(0, 看.length - 知晓条数),
  };
}

/** 给一串 = 只标这几条，最多一屏的量。带版本的（知晓组关抽屉时）：版本没变、现在仍判成只看的才标 */
export async function 标已读(id: string | string[] | { id: string; 版: string }[]): Promise<number> {
  if (!有规矩("通知")) return 0;
  const me = await requireUser();
  const 给的: unknown[] = Array.isArray(id) ? id.slice(0, 知晓条数) : [id];
  for (const x of 给的) if (typeof x === "string") await 标通知已读(me.id, x);
  const 带版 = new Map((给的 as ({ id?: unknown; 版?: unknown } | null)[]).flatMap((x) => (typeof x?.id === "string" && typeof x.版 === "string" ? [[x.id, x.版] as const] : [])));
  if (带版.size) {
    // 现况没判成就一条不标，下次打开还在
    const { 原, 看 } = await 取只看(me).catch(() => ({ 原: [] as 通知行[], 看: [] as 通知行[] }));
    const 仍只看 = new Set(看.map((r) => r.id));
    await 按原样标已读(me.id, 原.filter((r) => 仍只看.has(r.id) && 带版.get(r.id) === 知晓版本(r)));
  }
  return 未读通知数(me.id);
}

export async function 全部标已读(): Promise<number> {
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
  if (有规矩("通知") && 通知id !== undefined && 系统管理员们(await 读组织()).includes(me.id)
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
  if (!有规矩("通知")) return null;
  const me = await requireUser();
  const [开, 能改, 凭据] = await Promise.all([服务端零散口.飞书推送开着(), 能改推送(me.id), 服务端零散口.推送凭据()]);
  return { 开, 能改, 配了应用: 凭据 !== null, 配了地址: !!process.env.ENT_PUBLIC_URL?.trim() };
}

export async function 设飞书推送(开: boolean): Promise<{ ok: true; 概况: 飞书推送概况 } | { ok: false; error: string }> {
  if (!有规矩("通知")) return { ok: false, error: "只有企业版能用" };
  const me = await requireUser();
  if (!(await 能改推送(me.id))) return { ok: false, error: "只有总管理员能改飞书推送" };
  if (开 === (await 服务端零散口.飞书推送开着())) return { ok: true, 概况: (await 读飞书推送())! };
  await setSetting(飞书推送开关键, 开 === true);
  await recordAudit({ user: me, action: "update", entity: "Setting", entityId: 飞书推送开关键, summary: `${开 ? "打开" : "关掉"}飞书推送` });
  revalidatePath("/settings");
  return { ok: true, 概况: (await 读飞书推送())! };
}
