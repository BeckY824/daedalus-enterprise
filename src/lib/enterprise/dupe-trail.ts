/**
 * 客户详情「查重留痕」只读卡（二阶段 4.4，方案见 CRM/wt/p2-44-计划.md）：读撞号台账 EntDupeHit，列这位客户被别人撞上的记录。
 * - 开关：能力 key dedup-trace-card，用 新功能开着()（没设 = 关）。关着页面不调这里的取数。
 * - 谁能看（口径没有，按现行预警通知范围推，待总控定）：系统管理员、客户当前负责人、负责人的直属上级。
 * - 只读：不写库、不新增表。**不取 keyValue**（号码 / 名字原文不进卡），只露键类型。
 */
import { prisma } from "@/lib/prisma";
import { 新功能开着 } from "@/lib/capability";
import { 分段查 } from "@/lib/sql-chunk";
import { 是系统管理员, type 谁 } from "@/lib/biz-core/permissions";
import { 客户在市场手里 } from "./market-transfer";
import { 直属上级of } from "@/lib/project-core/org-core";
import type { 组织 } from "@/lib/project-core/org-core";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 没人接前缀, 写进现有项目带渠道前缀 } from "./dupe-ledger";

export const 留痕卡条数 = 20;

/** 新功能开着 里已含 企业版 + 授权层（能力()），不另判 企业版() */
/** 能力 key：与 能力表.查重留痕卡 同值；已列进 现状放行新增，现状模式下缺键 = 关、显式 true 才开 */
export const 查重留痕卡KEY = "dedup-trace-card";
export const 查重留痕卡开着 = (): boolean => 新功能开着(查重留痕卡KEY);

/** 谁能看这位客户的留痕卡：系统管理员；客户当前负责人；负责人的直属上级。没负责人（公海占位）只有系统管理员；客户在市场手里（负责人只有市场角色，同 客户在市场手里 口径）不显示，负责人与直属上级都看不到 */
export function 能看留痕卡(me: 谁, org: 组织 | null, 客户: { salesOwnerId: string | null }): boolean {
  if (!org) return false;
  if (是系统管理员(me, org)) return true;
  const 负责 = 客户.salesOwnerId;
  if (!负责 || 客户在市场手里(org, { salesOwnerId: 负责, pool: null })) return false;
  if (负责 === me.id) return true;
  return 直属上级of(org, 负责) === me.id;
}

/** 台账「结果」转成给人看的一句：没人接带原因、写进现有项目带渠道，原样露（本来就是中文短句） */
export function 结果话(结果: string): string {
  if (结果.startsWith(没人接前缀) || 结果.startsWith(写进现有项目带渠道前缀)) return 结果;
  return 结果 || "拦截";
}

/** 「写进现有项目：渠道 X」里的渠道名按看的人打码（T-1312）：台账只存名字，按名字认渠道编号，自己负责的给全名（同 T-1200 选渠道清单） */
async function 渠道话打过码(话们: string[]): Promise<string[]> {
  const 名of = (话: string) => (话.startsWith(写进现有项目带渠道前缀) ? 话.slice(写进现有项目带渠道前缀.length) : null);
  const 渠道名 = [...new Set(话们.flatMap((话) => 名of(话) ?? []))];
  if (!渠道名.length) return 话们;
  const 打 = await 名字打码器();
  if (!打.要打) return 话们;
  const 编号 = new Map((await 分段查(渠道名, (段) => prisma.channel.findMany({ where: { name: { in: 段 } }, select: { id: true, name: true } }))).map((c) => [c.name, c.id]));
  return 话们.map((话) => {
    const 名 = 名of(话);
    return 名 === null ? 话 : `${写进现有项目带渠道前缀}${打.名(名, 编号.get(名))}`;
  });
}

export type 留痕行 = {
  id: string; 时间: Date; 谁: string; 键类型: string; 入口: string; 结果: string;
  重复咨询: string | null; 同组: boolean; 预警档: number;
};
export type 留痕卡数据 = { 总数: number; 近: 留痕行[] };

export async function 读留痕卡(customerId: string): Promise<留痕卡数据> {
  const [总数, 行们] = await Promise.all([
    prisma.entDupeHit.count({ where: { customerId } }),
    prisma.entDupeHit.findMany({
      where: { customerId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 留痕卡条数,
      select: { id: true, createdAt: true, userId: true, keyType: true, entry: true, result: true, repeatChoice: true, sameGroup: true, warnTier: true },
    }),
  ]);
  const ids = [...new Set(行们.map((r) => r.userId))];
  const 人 = await 分段查(ids, (段) => prisma.user.findMany({ where: { id: { in: 段 } }, select: { id: true, name: true } }));
  const 名 = new Map(人.map((u) => [u.id, u.name]));
  const 结果们 = await 渠道话打过码(行们.map((r) => 结果话(r.result)));
  return {
    总数,
    近: 行们.map((r, i) => ({
      id: r.id, 时间: r.createdAt, 谁: 名.get(r.userId) ?? "已删除的账号", 键类型: r.keyType, 入口: r.entry || "其他入口",
      结果: 结果们[i], 重复咨询: r.repeatChoice, 同组: r.sameGroup, 预警档: r.warnTier,
    })),
  };
}
