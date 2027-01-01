import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 视图拒绝响应 } from "@/lib/biz-core/view-as";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能管项目 } from "@/lib/biz-core/project-can";
import { 该问AI, 拒绝提示话, 拒绝超时毫秒 } from "@/lib/enterprise/refusal-ai";
import { 真拒绝判官 } from "@/lib/enterprise/refusal-ai-llm";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * T-1334：存好沟通后问一次「客户是不是不做了」：{ followUpId } → { 话: string | null }。只读不写，只认库里那条的正文。
 * 不走 Server Action：Next 在浏览器里把 Server Action 排队，等模型那几秒会挡住后面的待办保存和刷新（同 /api/profile-suggest）。
 * 切换视图、看不到、标不了结局、AI 没配 / 超时 / 报错一律回 { 话: null }；只有没登录回 401。
 */
/** 只认刚记的 */
const 刚记毫秒 = 10 * 60_000;
/** 同一条只问一次（进程内记，不存库） */
const 问过 = new Set<string>();

export async function POST(req: Request) {
  const me = await getCurrentUser();
  if (!me) return Response.json({ error: "请先登录" }, { status: 401 });
  const 回 = (话: string | null) => Response.json({ 话 }, { headers: { "Cache-Control": "no-store" } });
  try {
    if (!有规矩("麦麦") || (await 视图拒绝响应()) || (await getBusiness()).projectMode !== true) return 回(null);
    const followUpId = ((await req.json().catch(() => null)) as { followUpId?: unknown } | null)?.followUpId;
    if (typeof followUpId !== "string" || !followUpId) return 回(null);
    const f = await prisma.followUp.findUnique({ where: { id: followUpId }, select: { ownerId: true, content: true, createdAt: true, deletedAt: true } });
    if (!f || f.deletedAt || f.ownerId !== me.id || Date.now() - f.createdAt.getTime() > 刚记毫秒 || !该问AI(f.content)) return 回(null);
    const 挂 = await prisma.followUpProject.findUnique({ where: { followUpId }, select: { projectId: true } });
    if (!挂) return 回(null);
    const p = await prisma.project.findUnique({ where: { id: 挂.projectId }, select: { id: true, ownerId: true, pooledAt: true, awaitAssignAt: true, phase: true, node: true, result: true, customerId: true, bizLine: true, source: true } });
    if (!p || p.pooledAt || p.result) return 回(null);
    const 话 = 拒绝提示话(p.phase);
    if (!话) return 回(null);
    const org = await 权限组织();
    if (!能管项目(me, p, org)) return 回(null); // 组员记的、标不了结局的
    const c = await prisma.customer.findUnique({ where: { id: p.customerId }, select: { pool: { select: { customerId: true } } } });
    if (c?.pool) return 回(null);
    if ((await prisma.entLeadVerify.findUnique({ where: { projectId: p.id }, select: { pending: true } }))?.pending) return 回(null);
    if (问过.has(followUpId)) return 回(null);
    if (问过.size >= 500) 问过.clear();
    问过.add(followUpId);
    let 钟: ReturnType<typeof setTimeout> | undefined;
    try {
      const 是 = await Promise.race([真拒绝判官(f.content!, 拒绝超时毫秒), new Promise<false>((好) => { 钟 = setTimeout(() => 好(false), 拒绝超时毫秒); })]);
      return 回(是 ? 话 : null);
    } finally {
      if (钟) clearTimeout(钟);
    }
  } catch (e) {
    console.warn("[拒绝提示] 没问成：", e instanceof Error ? e.name : typeof e);
    return 回(null);
  }
}
