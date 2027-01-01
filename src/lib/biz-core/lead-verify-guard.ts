/**
 * 线索验证（P12）在等的时候拦住别的入口：改节点、放回公海、判 MQL 都先问一句。单独一个文件，db.ts 引它不绕回 lead-verify.ts。
 * 等复核（市场复核 / 总管理终判）时负责人、老板都不能自己推、点结局、放公海，免得绕过复核；
 * 复核有结果、等销售终验 / 认领时也拦，要在详情页「线索验证」里点（那边带 验证放行 调进来）。不是企业版 null
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 项目合并验证步 } from "@/lib/biz-core/project-merge-guard";
import { 看全部 } from "@/lib/team-scope";
import { 分片 } from "@/lib/sql-chunk";
import { 步叫法 } from "@/lib/project-core/lead-verify-words";
import { 同名们 } from "@/lib/project-core/stage-dict";
import { 有效线索节点 } from "@/lib/biz-core/stage-gates";
import { 等复核的 } from "@/lib/project-core/lead-verify-guard";

export async function 等复核拦(db: Pick<Prisma.TransactionClient, "entLeadVerify">, projectId: string): Promise<string | null> {
  const v = await db.entLeadVerify.findUnique({ where: { projectId }, select: { pending: true } });
  if (!v?.pending) return null;
  if ((等复核的 as readonly string[]).includes(v.pending)) return `这条线索在等${步叫法[v.pending] ?? v.pending}，复核完再动`;
  return `这条线索复核有结果了，先在详情页「线索验证」里处理（${步叫法[v.pending] ?? v.pending}）`;
}

/**
 * 客户换负责人（转让、交接确认）时名下项目跟着走（P-转-07）：名下有验证中的线索就整批拦（X-77「验证中不能改派，要改先撤回验证」），
 * 不然复核人、终验销售跟着负责人一起换了。看全部：同事负责的项目也跟着走，不受操作人范围限制。在公海里的项目不跟着走，不算。不是企业版 null
 */
export async function 客户有验证中线索(db: Pick<Prisma.TransactionClient, "entLeadVerify">, customerIds: string[]): Promise<string | null> {
  if (!customerIds.length) return null;
  // 带「不为空」的 IN 过 999 位 Prisma 拆不了批：每段 500 位各查一条，找到就停
  let v: { pending: string | null; project: { name: string } } | null = null;
  for (const 段 of 分片(customerIds)) {
    v = await 看全部(() => db.entLeadVerify.findFirst({
      where: { pending: { not: null }, project: { customerId: { in: 段 }, pooledAt: null, deletedAt: null } },
      select: { pending: true, project: { select: { name: true } } },
    }));
    if (v) break;
  }
  if (!v) return null;
  return `名下项目「${v.project.name}」的线索在验证中（等${步叫法[v.pending!] ?? v.pending}），不能换负责人；验证走完或先撤回验证再转`;
}

/**
 * 复核判死（市场复核 / 总管理终判判了无效线索）是终局（11-03 测试 A4-1）：结局改不回进行中，谁都不行，免得一人推翻别的角色的裁决。
 * 销售初判即终判（创建人是销售，自己判的）不算复核，照旧能自己改回。
 * 项目合并写的「无效」（step 项目合并）也不算复核：30 天内被并项目拦（project-merge-guard）挡着，过了 30 天不能撤回，
 * 这时候要重启被并的项目照常放行，不说「终局」。不是企业版 null
 */
export async function 复核判死拦(db: Pick<Prisma.TransactionClient, "entLeadVerify" | "entLeadVerifyLog">, projectId: string): Promise<string | null> {
  const v = await db.entLeadVerify.findUnique({ where: { projectId }, select: { finalResult: true } });
  if (v?.finalResult !== "无效线索") return null;
  const 末 = await db.entLeadVerifyLog.findFirst({ where: { projectId, verdict: "无效" }, orderBy: { at: "desc" }, select: { step: true } });
  if (!末 || 末.step === "销售初判" || 末.step === 项目合并验证步) return null;
  return `这条线索${步叫法[末.step] ?? 末.step}判了无效线索，是终局，改不回进行中`;
}

/** 还在等人判的线索验证：线索阶段、没结束、没进公海。页面「待复核的线索」和 AI 查「待谁处理」共用（T-0897） */
export const 在等判的 = () => ({ pending: { not: null }, project: { phase: "线索", OR: [有效线索节点, ...同名们("潜客培育")].map((node) => ({ node })), result: null, pooledAt: null } });
/**
 * X³ 查「线索验证」表要再加的条件：看得到的项目（null = 不限）里真有验证记录的那些；只在等 = 只要在等判的。null = 不用加。
 * 不限范围的直接给条件，不取名单。有范围的先在内存里取交集（T-0965），名单再分段写成「或」：
 * 一段 in 超过 999 个又带「不为空 / 不等于」，Prisma 拆不了批会报 P2029；每段都短就不用拆，总数、分组、排序、取前几条仍由一句 SQL 算（T-0974）。
 */
export async function 圈里有验证的(ids: string[] | null | undefined, 只在等: boolean): Promise<Prisma.EntLeadVerifyWhereInput | null> {
  if (!ids) return 只在等 ? 在等判的() : null;
  const 有 = await 看全部(() => prisma.entLeadVerify.findMany({ where: 只在等 ? 在等判的() : {}, select: { projectId: true } }));
  const 圈 = new Set(ids), OR: Prisma.EntLeadVerifyWhereInput[] = [];
  for (const 段 of 分片(有.map((v) => v.projectId).filter((id) => 圈.has(id)))) OR.push({ projectId: { in: 段 } });
  return OR.length ? { OR } : { projectId: { in: [] } }; // 一个都没有：空的「或」套进 AND 会被 Prisma 丢掉、变成不限，要给空名单
}
