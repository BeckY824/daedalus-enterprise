/**
 * 冷项目列表（E-990 三，1213A-cold180）：哪些冷项目已经到了「三选一」这一档，给项目页卡之外一个总览。
 * 范围沿用现有可见口径，不新造：负责人看自己的、上级看下属（首页卡的人：最下级只有自己，上级自己 + 下属整条链）、
 * 条线总管理看本线（条线范围of）、不带线的总管理 / 系统管理员看全部；库查询走带限定的 prisma，看不到的项目本来就读不出。
 * 列：项目、客户、负责人、多少天没动静、能不能选（只有负责人本人能选，上级只读看状态）。
 * 开关关着：直接回空、不查库。负责人已停用的不出（走离职交接）。已选继续跟、还没到下一次的不列。现在可注入。
 */
import { prisma } from "@/lib/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 首页卡的人 } from "@/lib/project/home-cards-db";
import { 露客户条件 } from "@/lib/project/list";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读组织 } from "./org";
import { 条线范围of } from "./line-viewer";
import { 本人在职 } from "./tri-state-people";
import { 读冷项目 } from "./tri-state-detail";
import { 分批 } from "./tri-state-db";
import { 分段查 } from "@/lib/sql-chunk";
import { 通知里的客户名 } from "./notice-mask";
import { 冷项目三选一开关, 冷档, 冷日of, 三选一天, 顺延上限, 能再顺延 } from "./cold-choice";

export type 冷项目表行 = {
  id: string;
  项目: string;
  客户id: string;
  /** 客户不露给他的（只负责项目的人）写空串，页面画「—」 */
  客户: string;
  负责人id: string;
  负责人: string;
  天: number;
  已顺延: number;
  能继续跟: boolean;
  抄总管理: boolean;
  能选: boolean;
};

/** 最多往下看这么多个候选项目（按建档早的在前；候选再按天数筛）：单人名下 / 本线的冷项目远到不了这个数 */
const 候选上限 = 3000;

export async function 读冷项目列表(me: { id: string; role: string }, 现在: Date = new Date()): Promise<冷项目表行[]> {
  if (!新功能开着(冷项目三选一开关)) return [];
  const 规则 = await 生效组织规则();
  const 档 = 冷档(规则);
  const org = await 读组织();
  let 圈 = await 首页卡的人(me);
  if (!圈) { const 线 = 条线范围of(org, me.id); if (线) 圈 = 线.人们; }
  // 没动静天数不会比「建档到现在」更长：建档晚于（现在 − 第一次三选一天数）的一定没到点，库里先筛掉
  const 早于 = new Date(现在.getTime() - 档.三选一 * 86400000);
  const 基础 = {
    where: {
      phase: { in: ["线索", "商机"] as string[] }, result: null, pooledAt: null, deletedAt: null, ownerId: { not: "" }, createdAt: { lte: 早于 },
      customer: { deletedAt: null, pool: { is: null }, poolInvalidAt: null, entClock: { is: { state: "活跃" as const } } },
    },
    select: { id: true, name: true, ownerId: true, customerId: true, customer: { select: { name: true, shortName: true, customerNo: true } } },
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
    take: 候选上限,
  };
  const 项目们 = 圈 ? await 分段查([...圈], (段) => prisma.project.findMany({ ...基础, where: { ...基础.where, ownerId: { in: 段 } } })) : await prisma.project.findMany(基础);
  const 在职的 = 项目们.filter((p) => 本人在职(org, p.ownerId));
  if (!在职的.length) return [];
  const 天们: Record<string, number> = {};
  for (const 批 of 分批(在职的.map((p) => p.id), 300)) Object.assign(天们, await 读冷项目(批, 现在));
  const 够档 = 在职的.filter((p) => (天们[p.id] ?? -1) >= 档.三选一);
  if (!够档.length) return [];
  const 轮们 = new Map<string, { coldDay: string; deferCount: number }>();
  for (const r of await 分段查(够档.map((p) => p.id), (段) => prisma.entProjectCold.findMany({ where: { projectId: { in: 段 } }, select: { projectId: true, coldDay: true, deferCount: true } }))) 轮们.set(r.projectId, r);
  // 客户不露给我的（我只是项目负责人）：客户名写空，不借列表露出
  const 露 = await 露客户条件(me);
  const 露的 = new Set<string>();
  if (!露) for (const p of 够档) 露的.add(p.id);
  else for (const r of await 分段查(够档.map((p) => p.id), (段) => prisma.project.findMany({ where: { id: { in: 段 }, ...露 }, select: { id: true } }))) 露的.add(r.id);
  const 名们 = new Map((await 分段查([...new Set(够档.map((p) => p.ownerId))], (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
  const 行们: 冷项目表行[] = [];
  for (const p of 够档) {
    const 天 = 天们[p.id];
    const 轮 = 轮们.get(p.id);
    const n = 轮 && 轮.coldDay === 冷日of(天, 现在) ? 轮.deferCount : 0;
    if (n > 顺延上限 || 天 < 三选一天(档, n)) continue;
    行们.push({ id: p.id, 项目: p.name, 客户id: p.customerId, 客户: 露的.has(p.id) ? 通知里的客户名(p.customer) : "", 负责人id: p.ownerId, 负责人: 名们.get(p.ownerId) ?? "", 天, 已顺延: n, 能继续跟: 能再顺延(n), 抄总管理: !能再顺延(n), 能选: p.ownerId === me.id });
  }
  return 行们.sort((a, b) => b.天 - a.天 || (a.id < b.id ? -1 : 1));
}
