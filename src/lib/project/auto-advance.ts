/**
 * 企业版节点必填（D-37）：保存后项目自动往前推了，记操作日志、刷新页面。
 * 推进本身在 lib/project/db.ts 的 按必填推进；这里给项目页、客户页的写共用（不放 "use server" 文件里，免得被当成能直接调的动作）
 */
import { 有规矩 } from "@/lib/house-rules";
import { revalidatePath } from "next/cache";
import { prisma } from "../prisma";
import { recordAudit, type Actor } from "../audit";
import { getBusiness } from "../business";
import { 客户项目按必填推进, 按必填推进详, 带推进, 能改节点 } from "./db";
import { 查完再写 } from "../check-then-write";
import { 权限组织 } from "../enterprise/org";
import { 项目变了重算 } from "../enterprise/cust-status-auto-db";
import { 生效组织规则 } from "./org-rules-store";
import { 节点必填 } from "./required";
import type { 自动推进了 } from "./auto-advance-text";

export async function 记自动推进(me: Actor, 项目们: { id: string; name: string; 到: string[] }[]) {
  for (const p of 项目们) {
    if (!p.到.length) continue;
    await recordAudit({
      user: me, action: "update", entity: "Project", entityId: p.id,
      summary: `项目「${p.name}」必填齐了，自动推进到 ${p.到.join(" → ")}`,
      detail: { 推到: p.到 },
    });
  }
}

export async function 记这个项目的自动推进(me: Actor, projectId: string, 到?: string[]) {
  if (!到?.length) return;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { name: true } });
  await 记自动推进(me, [{ id: projectId, name: p?.name ?? "", 到 }]);
}

/**
 * 填上项目底价之后（T-0610）：这个节点配了「底价」、必填齐了、我能改节点，就和存别的必填一样往前推一格；回推到哪、清掉的原约（没推 = 空对象）。
 * 节点没配底价的不推（存底价和原来一样）。出错不影响已经存好的底价
 */
export async function 填底价后推进(me: Actor & { role: string }, projectId: string): Promise<ReturnType<typeof 带推进>> {
  try {
    const 规则 = await 生效组织规则();
    // 哪个节点都没配底价：一句项目都不查
    if (!Object.keys(规则.节点推进.必填).some((n) => 节点必填(规则, n).includes("底价"))) return {};
    const 读 = (db: Pick<typeof prisma, "project">) => db.project.findUnique({ where: { id: projectId }, select: { node: true, ownerId: true, pooledAt: true, customerId: true } });
    const p = await 读(prisma);
    if (!p || !节点必填(规则, p.node).includes("底价")) return {};
    const org = await 权限组织();
    // 事务里重读再判：排队时别的保存已经推过一格（节点变了）、换了负责人、进了公海的，这次不推
    const { 到, 推前 } = await 查完再写(async (tx) => {
      const 现 = await 读(tx as typeof prisma);
      return 现 && 现.node === p.node && 能改节点(me, 现, org) ? 按必填推进详(tx, 规则, me, projectId) : { 到: [], 推前: undefined };
    });
    if (!到.length) return {};
    await 项目变了重算([p.customerId]);
    await 记这个项目的自动推进(me, projectId, 到);
    return 带推进(到, 推前);
  } catch (e) {
    console.error("[节点必填] 填底价之后推项目失败", e);
    return {};
  }
}

/**
 * 客户这边存了东西（客户资料、联系人、客户上的跟进）之后调：客户名下齐了的、我能改节点的项目往前推、记日志、刷新项目页；返回推了的（没推 / 出错 = 空）。
 * 新建的 = 这一次刚建的项目（建档、客户页新建项目、线索转化）：指定给了别人也照推（客户项目按必填推进）。
 * 不是企业版、项目模式没开：直接回，不查库。出错不影响客户那边已经存好的
 */
export async function 客户存了推项目(me: Actor, customerId: string | null | undefined, opt: { 新建的?: string; 沟通?: string; /** AI 直写的沟通：企业版不代推，由后面那步问一句（T-0662） */ 直写?: boolean } = {}): Promise<自动推进了[]> {
  if (!customerId || (opt.直写 && 有规矩("项目"))) return [];
  try {
    if ((await getBusiness()).projectMode !== true) return [];
    const 推了 = await 客户项目按必填推进(me, customerId, opt);
    if (!推了.length) return [];
    await 记自动推进(me, 推了);
    revalidatePath("/projects");
    for (const p of 推了) revalidatePath(`/projects/${p.id}`);
    // 推了哪几个、推到哪：调用方拿去给人一句提示（记沟通推了节点不能悄悄推，lib/project/auto-advance-text.ts）
    return 推了;
  } catch (e) {
    console.error("[节点必填] 客户存了之后推项目失败", e);
    return [];
  }
}
