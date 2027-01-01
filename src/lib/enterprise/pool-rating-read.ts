/**
 * 公海认领评级给界面的读取（T-1176）：只给在客户公海、且这个人能看到全名的客户。
 * 别业务线、回避掉的、名字要打码的，级、分、理由都不下发，也不进按评级排序和计数。开关关着不查。
 */
import { prisma } from "../prisma";
import { 分段查 } from "../sql-chunk";
import { 名字打码器 } from "@/lib/biz-core/name-mask";
import { 别线公海客户们 } from "@/lib/biz-core/pool-line-view";
import { 读组织, 是系统管理员of } from "@/lib/biz-core/org";
import { 上级链 } from "./tri-state-detail";
import { 找条线总管理 } from "@/lib/biz-core/tri-state-people";
import { 公海评级开着, 看不到评级的公海客户 } from "@/lib/biz-core/pool-rating-db";
import type { 级, 依据项 } from "@/lib/biz-core/pool-rating";
import { 别线切分of, 回避掉的公海客户 } from "./unified-pool-db";
import { 底, type 客户行筛 } from "./unified-pool-sql";

type 身 = { id: string; role?: string };
export type 公海评级 = { 级: 级; 分: number; 理由: string; 依据: 依据项[]; 先核对: boolean; 算于: Date };

/** customerId → 评级。没有的（不该看、不在公海、还没算）不在里面 */
export async function 读公海评级(me: 身, ids: readonly string[]): Promise<Map<string, 公海评级>> {
  if (!ids.length || !(await 公海评级开着())) return new Map();
  // 走带范围限定的客户端：回避、看不到的客户在这一步就没了
  const 在 = (await 分段查([...new Set(ids)], (段) => prisma.customer.findMany({ where: { id: { in: 段 }, pool: { isNot: null } }, select: { id: true } }))).map((c) => c.id);
  const 别 = await 别线公海客户们(me, 在, new Set(在));
  const 码 = await 名字打码器(me.id);
  const 可 = 在.filter((id) => !别.has(id) && !(码.要打 && 码.打(id)));
  const 行 = await 分段查(可, (段) => prisma.customerPoolRating.findMany({ where: { customerId: { in: 段 } } }));
  return new Map(行.map((r) => [r.customerId, { 级: r.grade as 级, 分: r.score, 理由: r.reason, 依据: JSON.parse(r.basis) as 依据项[], 先核对: r.needCheck, 算于: r.at }]));
}

/**
 * 领取记录上带的「领取时评级」：换负责人记录 id → 「A，82 分」/「未评」。记下时没有分、开关开之前领的，都写「未评」，不拿现在的分补。
 * 不给员工看：只给领取人的上级链、本线条线总管理、系统管理员。客户又回到公海时，看不到全名、别业务线的照样不下发
 */
export async function 读领取评级(
  me: 身, 客户: { id: string; bizLine: string | null },
  记录: readonly { id: string; kind: string; userId: string; toOwnerId: string | null; at: Date }[],
): Promise<Map<string, string>> {
  const 领 = 记录.filter((r) => r.kind === "claim" || r.kind === "pool-assign");
  if (!领.length || !(await 公海评级开着())) return new Map();
  const org = await 读组织();
  const 能看 = 领.filter((r) => 是系统管理员of(org, me.id) || (!!r.toOwnerId && (上级链(org, r.toOwnerId).has(me.id) || 找条线总管理(org, 客户.bizLine, r.toOwnerId).includes(me.id))));
  if (!能看.length) return new Map();
  if (await prisma.customerPool.findUnique({ where: { customerId: 客户.id }, select: { customerId: true } })) {
    const 码 = await 名字打码器(me.id);
    if ((码.要打 && 码.打(客户.id)) || (await 别线公海客户们(me, [客户.id], new Set([客户.id]))).has(客户.id)) return new Map();
  }
  // 两张表同一个事务里先后写：同接手人、操作人、方式里时间最近的那条（1 分钟内）
  const 存 = await prisma.customerPoolRatingClaim.findMany({ where: { customerId: 客户.id } });
  return new Map(能看.map((r) => {
    const 差 = (x: { at: Date }) => Math.abs(x.at.getTime() - r.at.getTime());
    const x = 存.filter((c) => c.toUserId === r.toOwnerId && c.byUserId === r.userId && c.kind === r.kind && 差(c) < 60_000).sort((a, b) => 差(a) - 差(b))[0];
    return [r.id, x?.grade ? `${x.grade}，${x.score} 分` : "未评"];
  }));
}

export type 按评级页 = { ids: string[]; 总数: number; 各级数: Record<级 | "未评", number> };

/**
 * 按评级排序、分页（在库里做）：A 在前（升 = 反过来），同级按分、再按入池时间；没算出来的排最后。
 * 筛 给公海页别的筛选（来源、号码不全、跟进、关键词词等）；别线和回避这里自己带，调用方给了也盖掉。开关关着回 null
 */
export async function 读公海按评级(me: 身, 选: { 级?: 级; 升?: boolean; 跳过: number; 取几: number; 筛?: Partial<客户行筛> }): Promise<按评级页 | null> {
  if (!(await 公海评级开着())) return null;
  const 排掉 = new Set(await 回避掉的公海客户());
  const 打码 = await 看不到评级的公海客户(me.id);
  if (打码 === "全部") return { ids: [], 总数: 0, 各级数: { A: 0, B: 0, C: 0, 未评: 0 } };
  for (const id of 打码) 排掉.add(id);
  const 切 = await 别线切分of(me);
  const d = 底({ 商机: [], 订单: [], ...选.筛, 排掉: [...排掉], 别线: 切 ? { ...切, 模式: "本线" } : undefined });
  const 从 = `FROM (SELECT c.id AS id, p."at" AS pat ${d.sql}) x LEFT JOIN "CustomerPoolRating" r ON r."customerId" = x.id`;
  const 向 = 选.升 ? "DESC" : "ASC";
  const 分向 = 选.升 ? "ASC" : "DESC";
  // 计数和当页合成一条：底（公海隐藏条件）在大库上占大头，只算一遍
  const 行 = await prisma.$queryRawUnsafe<{ 页: number | bigint; k: string | null; n: number | bigint }[]>(
    `WITH y AS MATERIALIZED (SELECT x.id AS id, x.pat AS pat, r."grade" AS grade, r."score" AS score ${从})
     SELECT 0 AS "页", grade AS k, COUNT(*) AS n FROM y GROUP BY grade
     UNION ALL SELECT 1, id, n FROM (SELECT id, ROW_NUMBER() OVER (ORDER BY (grade IS NULL), grade ${向}, score ${分向}, pat DESC, id ASC) AS n FROM y${选.级 ? " WHERE grade = ?" : ""} ORDER BY n LIMIT ? OFFSET ?)`,
    ...d.值, ...(选.级 ? [选.级] : []), 选.取几, 选.跳过);
  const 各级数: 按评级页["各级数"] = { A: 0, B: 0, C: 0, 未评: 0 };
  for (const x of 行) if (!Number(x.页)) 各级数[(x.k ?? "未评") as 级 | "未评"] = Number(x.n);
  const 页 = 行.filter((x) => Number(x.页)).sort((a, b) => Number(a.n) - Number(b.n)).map((x) => x.k!);
  return { ids: 页, 总数: 选.级 ? 各级数[选.级] : 各级数.A + 各级数.B + 各级数.C + 各级数.未评, 各级数 };
}
