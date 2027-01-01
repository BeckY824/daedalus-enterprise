/** 设置页「提成比例 · 按人设置」的公式数据（T-0699 U3）。只在服务端用；只下发给能配的人（读按人提成数据 里判），不能配的人一个字都不给 */
import { 事务里读 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { getSetting } from "@/lib/settings";
import type { 组织 } from "@/lib/enterprise/org";
import { 同名带邮箱 } from "@/lib/utils";
import { 提成公式键, 提成范围of, type 提成范围 } from "@/packs/finance/lib/commission";
import { 能配每人提成比例, 读按人提成比例 } from "@/packs/finance/lib/commission-db";
import { 提成项目数 } from "@/packs/finance/lib/commission-tiers-db";
import { 结算口径开关 } from "@/lib/project-core/settle-pick-switch";
import { 看到的版本of, 规整存的公式 } from "@/packs/finance/lib/commission-formula";
import { 读公式费用项们 } from "@/packs/finance/lib/commission-formula-db";
import type { 公式设置 } from "@/packs/finance/lib/commission-formula-words";
import { 读费用字段们 } from "@/packs/finance/lib/fee-algo";
import { 能看字段 } from "@/packs/finance/lib/fee-values";
import { 分段查 } from "@/lib/sql-chunk";

const prisma = 包库("财务");

export async function 读公式设置(人们: readonly { id: string; role: string }[], org: 组织): Promise<公式设置> {
  const [存, 费用们, 字段们] = await Promise.all([getSetting(提成公式键) as Promise<unknown>, 读公式费用项们(prisma), 读费用字段们()]);
  const 全 = 存 && typeof 存 === "object" && !Array.isArray(存) ? (存 as Record<string, unknown>) : {};
  const 启用 = 字段们.filter((f) => f.enabled);
  return {
    按人: Object.fromEntries(人们.flatMap(({ id }) => {
      const 原 = Object.hasOwn(全, id) ? 全[id] : null, 公式 = 规整存的公式(原);
      return 公式 ? [[id, { 公式, 版本: 看到的版本of(原) ?? 0 }]] : [];
    })),
    费用们,
    // 停用的人登不进来，不提示「他看不到哪些费用项」
    看不到: Object.fromEntries(人们.filter((u) => org.成员.has(u.id)).flatMap((u) => {
      const 们 = 启用.filter((f) => !能看字段(u, org, f)).map((f) => f.id);
      return 们.length ? [[u.id, 们]] : [];
    })),
  };
}

/** 设置页「提成比例 · 按人设置」整张卡的数据。人们 = 在职的销售、销售管理，加上单设过但现在不是销售的人（不列出来就改不掉了）；停用的只列单设过的，排在最后（T-1483） */
export async function 读按人提成数据(me: { id: string; role: string }, org: 组织, users: readonly { id: string; name: string; email: string; role: string; active: boolean }[]) {
  const [比例, 项目数] = await Promise.all([读按人提成比例(), 提成项目数()]);
  const 在内 = users.filter((u) => org.成员.has(u.id)), 开关 = 结算口径开关();
  const 停 = users.filter((u) => !u.active && !org.成员.has(u.id) && Object.hasOwn(比例, u.id)), 名 = 同名带邮箱([...在内, ...停]);
  // 停用的人不在组织成员里：业务线直接读成员表
  const 停线 = new Map((await 分段查(停.map((u) => u.id), (段) => 事务里读("财务", "人员", prisma).entMember.findMany({ where: { userId: { in: 段 } }, select: { userId: true, line: true } }))).map((m) => [m.userId, m.line]));
  return {
    比例, 开关, 项目数,
    公式: 开关.每人选 && 能配每人提成比例(me, org) ? await 读公式设置([...在内, ...停], org) : undefined,
    人们: 在内
      .filter((u) => Object.hasOwn(比例, u.id) || org.成员.get(u.id)!.角色们.some((r) => r === "sales_mgr" || r === "sales"))
      .map((u): { id: string; name: string; 范围: 提成范围; 停用?: true } => ({ id: u.id, name: 名.get(u.id)!, 范围: 提成范围of(org.成员.get(u.id)!.line) }))
      .concat(停.map((u) => ({ id: u.id, name: 名.get(u.id)!, 范围: 提成范围of(停线.get(u.id)), 停用: true as const }))),
  };
}
