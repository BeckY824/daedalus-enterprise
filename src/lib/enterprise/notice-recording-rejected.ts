/** 录音加精提名被驳回的通知（T-1195），从 notice-sources.ts 搬出 */
import { prisma } from "@/lib/prisma";
import { notify } from "./notify";
import { 看全部, 照限定 } from "@/lib/team-scope";
import { 稳, 带池, 叫客 } from "./notice-sources";
import { 附言尾 } from "@/lib/biz-core/reject-reason";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";

/**
 * 录音加精提名被驳回（recording-star.ts 驳回提名 写成后调，T-1195）：只给提名人；自己驳回自己的、提名人已停用的不发。
 * 提名人按他自己的范围还看得到这个客户（且没进公海）才带客户名、项目名和链接；看不到或没判成只说没通过：理由是手填的，可能写着客户名，不带
 */
export async function 录音提名驳回通知(驳回人: string, s: { id: string; nominatorId: string; followUpId: string }, 理由: string): Promise<void> {
  await 稳("录音提名驳回通知", async () => {
    if (s.nominatorId === 驳回人) return;
    const u = await prisma.user.findUnique({ where: { id: s.nominatorId }, select: { active: true } });
    if (!u?.active) return;
    const 谁 = await prisma.user.findUnique({ where: { id: 驳回人 }, select: { name: true } });
    let 哪条: { 叫: string; link: string } | null = null;
    try {
      哪条 = await 提名人看得到的出处(s.nominatorId, s.followUpId);
    } catch (e) {
      console.warn("[通知] 录音提名驳回：提名人可见没判成，不带客户名：", e instanceof Error ? e.message : e);
    }
    await notify([s.nominatorId], {
      kind: "录音",
      title: `你提名的${哪条?.叫 ?? ""}录音没通过`,
      body: !理由 ? "没写理由" : 哪条 ? `理由：${理由}` : `你现在看不到这位客户，理由请直接问${谁?.name ?? "确认人"}`,
      link: 哪条?.link,
      key: `rec-star-rejected:${s.id}`,
    });
  });
}

/**
 * 确认时附了一句（T-1853）才调：只给提名人；自己确认自己的、提名人已停用的不发。
 * 和驳回同一条规矩：看不到客户的不带客户名，手填的附言也不带。键带话术编号：话术删了重提、再确认要能再发
 */
export async function 录音提名通过附言通知(确认人: string, s: { nominatorId: string; followUpId: string }, scriptId: string, 附言: string): Promise<void> {
  await 稳("录音提名通过附言通知", async () => {
    if (s.nominatorId === 确认人) return;
    const u = await prisma.user.findUnique({ where: { id: s.nominatorId }, select: { active: true } });
    if (!u?.active) return;
    const 谁 = await prisma.user.findUnique({ where: { id: 确认人 }, select: { name: true } });
    let 哪条: { 叫: string; link: string } | null = null;
    try {
      哪条 = await 提名人看得到的出处(s.nominatorId, s.followUpId);
    } catch (e) {
      console.warn("[通知] 录音提名通过：提名人可见没判成，不带客户名：", e instanceof Error ? e.message : e);
    }
    await notify([s.nominatorId], {
      kind: "录音",
      title: `你提名的${哪条?.叫 ?? ""}录音已进话术库`,
      body: 哪条 ? 附言尾(附言).trim() : `你现在看不到这位客户，附言请直接问${谁?.name ?? "确认人"}`,
      link: 哪条?.link,
      key: `rec-star-confirmed:${scriptId}`,
    });
  });
}

async function 提名人看得到的出处(userId: string, followUpId: string): Promise<{ 叫: string; link: string } | null> {
  const f = await 看全部(() => prisma.followUp.findFirst({ where: { id: followUpId, deletedAt: null }, select: { customerId: true } }));
  if (!f?.customerId) return null;
  const 挂 = await 看全部(() => prisma.followUpProject.findFirst({ where: { followUpId }, select: { projectId: true } }));
  const { 以谁的身份 } = await import("@/lib/biz-core/visibility");
  const [c, p] = await 照限定(() => 以谁的身份(userId, () => Promise.all([
    prisma.customer.findFirst({ where: { id: f.customerId!, deletedAt: null }, select: 带池 }),
    挂 ? prisma.project.findFirst({ where: { id: 挂.projectId, deletedAt: null, ...项目不在公海 }, select: { id: true, name: true } }) : null,
  ])));
  if (!c || c.pool) return null;
  return { 叫: `客户「${叫客(c)}」${p ? `项目「${p.name}」` : ""}的`, link: p ? `/projects/${p.id}` : `/customers/${f.customerId}` };
}
