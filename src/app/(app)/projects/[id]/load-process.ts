/** 项目详情载入里拆出来的两块：项目进程那一段（T-0727）、沟通行的时限标签 */
import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { dayjs, fmtMonthDay } from "@/lib/utils";
import { 读项目进程, 读项目进程批, 数项目进程批, type 进程范围 } from "@/lib/project/process-note";
import type { 进程行 } from "@/lib/project-core/process-note-words";
import type { SessionUser } from "@/lib/auth";
import { 分段查 } from "@/lib/sql-chunk";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能看项目, 创建人只读看 } from "@/lib/biz-core/permissions";
import { 露客户 } from "@/lib/project-core/db";
import { 页面看得到的客户 } from "@/lib/project/visible-customers";
import { 别线公海客户们, 别线公海项目只给名 } from "@/lib/biz-core/pool-line-view";
import { 隔级才看得到, 读离职交接批 } from "@/lib/enterprise/market-view-db"; import { 市场进不了详情的 } from "@/lib/biz-core/market-detail-db";
import { 创建人算市场成员 } from "@/lib/biz-core/creator-market";
import { 能往项目记沟通 } from "@/lib/biz-core/follow-needs-project";
import { 公海文字打码 } from "@/lib/biz-core/phone-mask";
import { 露沟通判, 回避豁免, 回避下靠创建人豁免, 项目回避人们含老数据 } from "@/lib/biz-core/pool-owner";
import { 原负责人回避 } from "@/lib/project-core/pool-owner";

/**
 * 沟通行的时限标签只写事实（10-30 规则 E：不用「步步为营」那类口号，blocker-rules.ts 时限提醒of 的文字不再上界面）：
 * 写下一步哪天、过了几天；「逾期」只用在已经过了的，红色也只给它，当天橙色
 */
export function 时限标签(nextAt: Date) {
  const 过 = dayjs().startOf("day").diff(dayjs(nextAt).startOf("day"), "day");
  const 日 = fmtMonthDay(nextAt);
  if (过 > 0) return { 级别: "超时" as const, 文字: `下一步已逾期 ${过} 天（${日}）` };
  return 过 === 0 ? { 级别: "拿捏" as const, 文字: `下一步是今天（${日}）` } : { 级别: "稳" as const, 文字: `下一步 ${日}` };
}

type 进程参数 = Parameters<typeof 读项目进程>;

const 进程范围of = (看: { 露沟通: boolean; 隔级遮: boolean; 别线客户: boolean; 露: boolean; 创建只读: boolean; 企业: boolean; 公海: boolean }): 进程范围 =>
  看.露沟通 ? "全部" : (看.隔级遮 || 看.别线客户) && 露沟通判({ 露: 看.露, 创建只读: 看.创建只读, 企业: 看.企业, 在公海: 看.公海 }) ? "本人" : "无";
const 进程打码 = (p: { customer: { pool: unknown } }, 别线客户: boolean) => (content: string) => 公海文字打码(content, !!p.customer.pool || 别线客户);

/**
 * 一批项目的进程（X³ 用）：打不打得开、给看哪一档，和 load.ts 读项目详情 用同一套判断函数、同一个先后，只是资料先一次取齐，
 * 查询句数不随项目数涨。读项目详情 改了「能不能打开 / 露沟通」的判法，这里要一起改（tests/ent-ai-process-note-batch.test.ts 逐个对照）。
 * 打不开、没有可看进程的项目不在结果里；不给「可改到」
 */
export async function 批读进程(me: SessionUser, projectIds: readonly string[]): Promise<Map<string, 进程行[]>> {
  return 读项目进程批(me, await 批判进程(me, projectIds));
}

/** 同一套判断，只数条数、不读正文（X³ 没列出来的那些项目） */
export async function 批数进程(me: SessionUser, projectIds: readonly string[]): Promise<number> {
  return 数项目进程批(me, await 批判进程(me, projectIds));
}

async function 批判进程(me: SessionUser, projectIds: readonly string[]) {
  const 们 = await 分段查(projectIds, (段) => prisma.project.findMany({ where: { id: { in: 段 } }, include: { members: true, customer: { select: { pool: { select: { customerId: true } } } } } }));
  if (!们.length) return [];
  const org = await 权限组织();
  const 企业 = 有规矩("项目");
  // 市场视角进不了详情的（市场去向 给 转向 / 无 的那些；它另一支只挡 能看项目 本来就不过的）
  const 市场挡 = 企业 ? await 市场进不了详情的(me.id, 们.map((p) => p.id)) : new Set<string>();
  const 交接 = await 读离职交接批(org, me.id, 们);
  const 开得了 = 们.map((p) => ({ ...p, 已加入: p.members.filter((m) => m.inviteStatus === "JOINED").map((m) => m.userId) }))
    .filter((p) => !市场挡.has(p.id) && (!企业 || 能看项目(me, { ...p, 离职交接自: 交接.get(p.id) ?? [] }, org)));
  if (!开得了.length) return [];
  const 上一任们 = await 项目回避人们含老数据(prisma, 开得了.filter((p) => !!p.pooledAt));
  const 看得到客户 = await 页面看得到的客户(开得了.map((p) => p.customerId));
  const 判 = [];
  for (const p of 开得了) {
    const 上一任 = p.pooledAt ? 上一任们.get(p.id) ?? null : null;
    const 创建只读 = 企业 && 创建人只读看(me, p, org, await 回避下靠创建人豁免(me, p, 上一任));
    const 露 = !创建只读 && 露客户(me, p, 看得到客户);
    判.push({ p, 上一任, 创建只读, 露 });
  }
  const 别线 = await 别线公海客户们(me, 判.filter((x) => x.露 || x.创建只读).map((x) => x.p.customerId));
  // 原负责人回避、项目自己在别线公海只给名：两样都整个打不开
  const 回避中 = 原负责人回避() && 判.some((x) => !!x.p.pooledAt && x.上一任 === me.id) && !(await 回避豁免(me));
  const 只给名 = await 别线公海项目只给名(me.id, 判.filter((x) => !!x.p.pooledAt && !x.创建只读).map((x) => x.p.id));
  return 判.flatMap(({ p, 上一任, 创建只读, 露 }) => {
    const 公海 = !!p.pooledAt;
    if (公海 && 回避中 && me.id === 上一任 && !(p.creatorId === me.id && 创建人算市场成员(org, me.id))) return [];
    if (公海 && !创建只读 && 只给名.has(p.id)) return [];
    const 别线客户 = (露 || 创建只读) && 别线.has(p.customerId);
    const 隔级遮 = 企业 && 隔级才看得到(me, p, org);
    const 露沟通 = 露沟通判({ 露, 创建只读, 企业, 在公海: 公海, 隔级遮 }) && !别线客户;
    return [{ p, 范围: 进程范围of({ 露沟通, 隔级遮, 别线客户, 露, 创建只读, 企业, 公海 }), 打码: 进程打码(p, 别线客户), 能改: false }];
  });
}

/** 项目进程（T-0727）：可见范围和沟通同一口径——沟通全给的全给；隔级遮、别线客户只给本人记的；其余不给 */
export async function 读进程段(
  me: 进程参数[0],
  p: 进程参数[1] & Parameters<typeof 能往项目记沟通>[1] & { result: string | null; customer: { pool: unknown }; _count: { processNotes: number } },
  看: { 露沟通: boolean; 隔级遮: boolean; 别线客户: boolean; 露: boolean; 创建只读: boolean; 企业: boolean; 公海: boolean; org: Parameters<typeof 能往项目记沟通>[2]; 已加入: string[] },
) {
  if (!p._count.processNotes) return {}; // 一条没记过：不查
  const 进程们 = await 读项目进程(me, p, 进程范围of(看), 进程打码(p, 看.别线客户),
    能往项目记沟通(me, p, 看.org, 看.已加入.includes(me.id) ? "JOINED" : null) && !看.公海 && !p.result);
  return 进程们.length ? { 进程们 } : {};
}

/** 只负责项目、看不到客户的人：项目上设的主联系人只给名字，记沟通那格默认带上（T-0727，和确认卡、保存同一口径） */
export async function 记沟通联系人of(contactId: string, 名打码: (名: string) => string) {
  const c = await 看全部(() => prisma.contact.findFirst({ where: { id: contactId, deletedAt: null }, select: { id: true, name: true } }));
  return c ? { 记沟通联系人: { id: c.id, name: 名打码(c.name), position: null } } : {};
}

/** 项目设了主联系人、当前这位看不到他：编辑框只说「已设」，不下发名字和编号；删掉的不算设了 */
export async function 主联系人看不到of(contactId: string) {
  return (await 看全部(() => prisma.contact.count({ where: { id: contactId, deletedAt: null } }))) ? { 主联系人看不到: true as const } : {};
}

/** 能记沟通、但不能改项目的人（组员）记一条时选联系人用 */
export async function 可选联系人of(customerId: string) {
  return { 可选联系人: await prisma.contact.findMany({ where: { customerId }, select: { id: true, name: true, position: true }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }] }) };
}
