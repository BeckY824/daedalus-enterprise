/**
 * 主管工作台取数（二阶段 6.3）：我带的人 → 每人在推项目数、命中了哪几条触发（带理由）、最新未解决卡点 / 下一步。
 * 项目走带限定的 prisma（本来看不到的项目不会读出来，虚线下属的项目照样只读看）；时钟由调用方给，不给才用现在。
 * 「在推」= 没有结局、不在公海、没进回收站。命中的判定全在 coach-desk-rules.ts，这里只负责把事实凑齐。
 * 「没沟通」按最近一条沟通记录（挂项目、没删、不是任务 / 提醒）的生效时刻算，不看内容长短（简化，和冷项目那套不同）。
 */
import { 包库, 包库不限范围带原始 } from "@/lib/pack-db";
import { 读组织 } from "@/lib/enterprise/org";
import { 分段查 } from "@/lib/sql-chunk";
import { 能发主题, type 主题项目 } from "@/packs/coach/lib/coach-topic";
import { 带已加入, 权限项目选, type 谁 } from "@/lib/enterprise/permissions";
import { 沟通生效时刻SQL } from "@/lib/enterprise/tri-state-quota";
import { 转时刻 } from "@/lib/enterprise/tri-state-db";
import { 公海名打码, 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 教练文字打码法 } from "@/lib/enterprise/name-mask";
import { 教练台开着, 读触发配置 } from "@/packs/coach/lib/coach-desk-config";
import { 能看教练台, 我带的人, type 带人来源 } from "@/packs/coach/lib/coach-desk";
import { 判项目, type 命中, type 触发配置, type 卡点事实, type 主题事实, type 项目事实 } from "@/packs/coach/lib/coach-desk-rules";

const prisma = 包库("教练");
const defaultClient = 包库不限范围带原始("教练");

export type 教练台项目 = {
  id: string; 名: string; 节点: string; 命中: 命中[]; 能发主题: boolean;
  下一步: { 文字: string | null; 时间: string } | null;
};
export type 教练台卡点 = { 项目id: string; 项目名: string; 标题: string; 类型: string; 影响: string; 时限: string };
export type 教练台行 = {
  id: string; 名: string; 来源: 带人来源;
  在推数: number; 命中项目数: number;
  项目们: 教练台项目[];
  卡点: 教练台卡点 | null;
  /** 最近的一条下一步（未过期的优先；都过期了取最近过期的） */
  下一步: { 项目名: string; 文字: string | null; 时间: string } | null;
};
export type 教练台数据 = { 行们: 教练台行[]; 配置: 触发配置; 取数时刻: string };

const 在推条件 = { result: null, pooledAt: null, deletedAt: null } as const;
const 最多项目 = 3000;
const 项目列 = { id: true, name: true, node: true, createdAt: true, nextStepAt: true, nextStepText: true, customerId: true, customer: { select: { pool: { select: { customerId: true } } } }, ...权限项目选 } as const;
const 卡点列 = { projectId: true, title: true, description: true, type: true, impact: true, dueAt: true, createdAt: true } as const;

/** 开关关着 / 没资格 = null（调用方回 404）；不是企业版也是 null */
export async function 读教练台(me: 谁 & { name?: string }, 现在: Date = new Date()): Promise<教练台数据 | null> {
  if (!(await 教练台开着())) return null;
  const org = await 读组织();
  if (!能看教练台(me, org)) return null;
  const 配置 = await 读触发配置();
  const 人们 = 我带的人(me, org);
  if (!人们.length) return { 行们: [], 配置, 取数时刻: 现在.toISOString() };

  const 查到 = (await 分段查(人们.map((x) => x.id), (段) => prisma.project.findMany({ where: { ownerId: { in: 段 }, ...在推条件 }, select: 项目列 }))).slice(0, 最多项目);
  // 下一步手写的号码、微信号：教练看别人客户的按人打（下面的行、项目、命中理由都从这份取）
  const 教练码 = await 教练文字打码法(查到.map((p) => p.nextStepText), me.id);
  const 项目库 = 查到
    // 客户在公海（项目可以还在负责人手里）：项目名、下一步打码；卡点、教练主题的标题在下面取到时就打，命中理由里带的也就是打过的
    .map((p) => ({ ...p, name: 公海名打码(p.name, !!p.customer.pool), nextStepText: 教练码(公海文字打码(p.nextStepText, !!p.customer.pool), p.customerId) }));
  const 客户在公海 = new Set(项目库.filter((p) => p.customer.pool).map((p) => p.id));
  const ids = 项目库.map((p) => p.id);
  const 名 = new Map((await 分段查(人们.map((x) => x.id), (段) => defaultClient.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));

  const 最近沟通 = new Map<string, Date>();
  const 节点起 = new Map<string, Date>();
  const 卡点们: (卡点事实 & { 影响: string; 建于: Date })[] = [];
  const 主题们: 主题事实[] = [];
  if (ids.length) {
    // 「不晚于现在」放进 SQL 条件、每个项目取生效时刻最晚的第一条（rn=1）：晚于现在的（填了未来日期的补录等）只排除，不管有多少条都不连累真正最近的那条
    const 行 = await 分段查(ids, (段) => defaultClient.$queryRawUnsafe<{ pid: string; t: unknown }[]>(
      `SELECT pid, t FROM (SELECT fp."projectId" AS pid, ${沟通生效时刻SQL("f")} AS t,
         ROW_NUMBER() OVER (PARTITION BY fp."projectId" ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC) AS rn
       FROM "FollowUpProject" fp JOIN "FollowUp" f ON f.id = fp."followUpId"
       WHERE fp."projectId" IN (${段.map(() => "?").join(", ")}) AND f."deletedAt" IS NULL AND f."type" NOT IN ('TASK', 'REMIND') AND ${沟通生效时刻SQL("f")} <= ?) WHERE rn = 1`,
      ...段, 现在.getTime(),
    ));
    for (const r of 行) {
      const t = 转时刻(r.t);
      if (!t || t.getTime() > 现在.getTime()) continue;
      const 旧 = 最近沟通.get(r.pid);
      if (!旧 || t.getTime() > 旧.getTime()) 最近沟通.set(r.pid, t);
    }
    // 进入当前节点的时刻 = 最近一次「改到当前节点」的日志；没有（建档就在这个节点）用建档时刻
    const 节点行 = (await 分段查(ids, (段) => defaultClient.projectNodeLog.findMany({ where: { projectId: { in: 段 }, kind: "node" }, select: { projectId: true, toNode: true, at: true } }))).sort((a, b) => b.at.getTime() - a.at.getTime());
    const 现节点 = new Map(项目库.map((p) => [p.id, p.node]));
    for (const l of 节点行) if (!节点起.has(l.projectId) && l.toNode === 现节点.get(l.projectId)) 节点起.set(l.projectId, l.at);
    for (const b of await 分段查(ids, (段) => defaultClient.entBlocker.findMany({ where: { projectId: { in: 段 }, status: { not: "已解决" } }, select: 卡点列 }))) 卡点们.push({ projectId: b.projectId, title: 公海文字打码(b.title, 客户在公海.has(b.projectId)) || 公海文字打码(b.description, 客户在公海.has(b.projectId)).slice(0, 20), type: b.type, 影响: b.impact, dueAt: b.dueAt, 建于: b.createdAt });
    for (const t of await 分段查(ids, (段) => defaultClient.entCoachTopic.findMany({ where: { projectId: { in: 段 }, status: "待回复", deletedAt: null }, select: { projectId: true, title: true, createdAt: true } }))) 主题们.push({ ...t, title: 公海文字打码(t.title, 客户在公海.has(t.projectId)) });
  }

  const org2 = org;
  const 出: 教练台行[] = 人们.map(({ id, 来源 }) => {
    const 我的 = 项目库.filter((p) => p.ownerId === id);
    const 项目们: 教练台项目[] = 我的.map((p) => {
      const 事实: 项目事实 = { id: p.id, name: p.name, node: p.node, 节点起: 节点起.get(p.id) ?? p.createdAt, 最近沟通: 最近沟通.get(p.id) ?? null, 建档: p.createdAt, nextStepAt: p.nextStepAt, nextStepText: p.nextStepText };
      const 判: 主题项目 = 带已加入(p);
      return {
        id: p.id, 名: p.name, 节点: p.node, 命中: 判项目(事实, 卡点们, 主题们, 配置, 现在), 能发主题: 能发主题(me, 判, org2),
        下一步: p.nextStepAt ? { 文字: p.nextStepText, 时间: p.nextStepAt.toISOString() } : null,
      };
    });
    const 名字 = new Map(我的.map((p) => [p.id, p.name]));
    const 卡 = 卡点们.filter((b) => 名字.has(b.projectId)).sort((a, b) => b.建于.getTime() - a.建于.getTime())[0];
    const 步们 = 我的.filter((p) => p.nextStepAt).sort((a, b) => {
      const 过a = a.nextStepAt!.getTime() < 现在.getTime(), 过b = b.nextStepAt!.getTime() < 现在.getTime();
      return 过a !== 过b ? (过a ? 1 : -1) : 过a ? b.nextStepAt!.getTime() - a.nextStepAt!.getTime() : a.nextStepAt!.getTime() - b.nextStepAt!.getTime();
    });
    return {
      id, 名: 名.get(id) ?? "已不在的成员", 来源, 在推数: 我的.length, 命中项目数: 项目们.filter((x) => x.命中.length).length,
      项目们: 项目们.sort((a, b) => b.命中.length - a.命中.length),
      卡点: 卡 ? { 项目id: 卡.projectId, 项目名: 名字.get(卡.projectId) ?? "", 标题: 卡.title, 类型: 卡.type, 影响: 卡.影响, 时限: 卡.dueAt.toISOString() } : null,
      下一步: 步们[0] ? { 项目名: 步们[0].name, 文字: 步们[0].nextStepText, 时间: 步们[0].nextStepAt!.toISOString() } : null,
    };
  });
  // 要教练的排前面；同档按在推数多的在前，再按名字
  出.sort((a, b) => b.命中项目数 - a.命中项目数 || b.在推数 - a.在推数 || a.名.localeCompare(b.名, "zh"));
  return { 行们: 出, 配置, 取数时刻: 现在.toISOString() };
}
