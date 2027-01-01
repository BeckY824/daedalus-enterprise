/**
 * T-0662：放权按项目分档（企业版）。空 = 常规自动。
 * 常规自动：记沟通、填字段自动写，推进阶段只问一句、不代推。每步都问：不自动写，出建议卡让人点。
 */
import { prisma } from "@/lib/prisma";
import { 放权档们, 默认放权档, 读放权档, type 放权档 } from "@/lib/biz-core/ai-level-read";
import { recordAudit } from "@/lib/audit";
import { 视图中跳过 } from "@/lib/biz-core/view-as";
import { 权限组织 } from "@/lib/biz-core/org";
import { 自动推得到 } from "./db"; import { 能管项目 } from "@/lib/biz-core/project-can";
import { 节点推进生效 } from "@/lib/biz-core/required";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";

export { 放权档们, 默认放权档, 读放权档, type 放权档 };
const 推进问句 = "要填的都齐了，要不要往下推？";

/**
 * 常规自动写完后：必填真齐了、能往下走才问。只读；出错当没齐，不影响已写成的回执。
 * 下一格要换阶段的不会自动推，也问，指到「完成节点」
 */
export async function 推进问(me: { id: string }, projectId: string): Promise<string | undefined> {
  try {
    const 规则 = await 生效组织规则();
    if (!节点推进生效(规则)) return undefined;
    return await prisma.$transaction(async (tx) => {
      const p = await tx.project.findUnique({ where: { id: projectId } });
      const 下 = p && (await 自动推得到(tx, 规则, me, p, undefined, true));
      if (!下) return undefined;
      return 下.phase === p.phase ? 推进问句 : `要填的都齐了，要进「${下.phase}」请到项目里点「完成节点」`;
    });
  } catch (e) {
    console.warn("[放权] 没判出能不能推（已忽略）：", (e as Error | null)?.name ?? "未知错误");
    return undefined;
  }
}

/** 改档：谁能改同 改项目画像（能管项目）；切换视图时不能改 */
export async function 改放权档(
  me: { id: string; name: string; role: string }, projectId: string, 档: unknown,
): Promise<{ ok: true; 变了: boolean; 客户id: string } | { ok: false; error: string }> {
  const 原档 = await 读放权档(String(projectId ?? ""));
  if (!原档) return { ok: false, error: "这个版本没有放权设置" };
  if (await 视图中跳过()) return { ok: false, error: "切换视图时只能看，不能改" };
  if (!放权档们.includes(档 as 放权档)) return { ok: false, error: `只能选${放权档们.join("、")}` };
  const org = await 权限组织();
  // 按可见范围读：看不到的项目和不存在一样
  const p = await prisma.project.findFirst({ where: { id: String(projectId ?? "") }, select: { id: true, name: true, ownerId: true, pooledAt: true, customerId: true } });
  if (!p) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (!能管项目(me, p, org)) return { ok: false, error: p.pooledAt ? "这个项目在公海里，先领取再改" : "只有项目负责人能改" };
  if (原档 === 档) return { ok: true, 变了: false, 客户id: p.customerId };
  // 带上读到的负责人和公海状态：刚被转走、放公海的不写
  const { count } = await prisma.project.updateMany({ where: { id: p.id, ownerId: p.ownerId, pooledAt: p.pooledAt }, data: { aiLevel: 档 as 放权档 } });
  if (!count) return { ok: false, error: "这个项目刚变过，刷新看看" };
  await recordAudit({ user: me, action: "update", entity: "Project", entityId: p.id, summary: `放权 → ${档}（项目「${p.name}」）` });
  return { ok: true, 变了: true, 客户id: p.customerId };
}
