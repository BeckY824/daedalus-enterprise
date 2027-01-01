import { prisma } from "@/lib/prisma";
import { 看全部 } from "@/lib/team-scope";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 附言尾 } from "@/lib/enterprise/reject-reason";
import { notify } from "./notify";
import { 稳, 分钟 } from "./notice-sources";

type 人 = { id: string; name: string };

/** 回邀请、批入组：写进日志和通知的那一句，拒绝取理由、同意取附言，打过码 */
export const 原因和附 = (同意: boolean, 理由: unknown, 附言: unknown) => ({
  原因: 同意 ? "" : 通知文字打码(String(理由 ?? "").trim()),
  附: 同意 ? 通知文字打码(String(附言 ?? "").trim()) : "",
});

export async function 组员说法(projectId: string, userId: string) {
  const [p, u] = await Promise.all([
    // 回邀请的人同意前看不到项目：这里只取名字写日志
    看全部(() => prisma.project.findUnique({ where: { id: projectId }, select: { name: true } })),
    prisma.user.findUnique({ where: { id: userId }, select: { name: true } }),
  ]);
  return `项目「${p?.name ?? ""}」的项目组：${u?.name ?? "已不在的成员"}`;
}

/** 入组申请的结果告诉申请的人 */
export async function 入组申请结果通知(projectId: string, 申请人: string, 项目名: string, 同意: boolean, 申请于: number, /** 驳回时是理由，通过时是附言（可空） */ 理由?: string): Promise<void> {
  await 稳("入组申请结果通知", async () => {
    await notify([申请人], {
      kind: "项目邀请",
      title: `你加入项目「${项目名}」的申请${同意 ? "通过了" : "没有通过"}`,
      body: 同意 ? `现在能在项目组里看到它。${附言尾(理由 ?? "")}` : `${理由 ? `理由：${理由}。` : ""}需要的话可以再申请，或请负责人直接邀请你。`,
      link: 同意 ? `/projects/${projectId}` : "/projects",
      key: `apply-r:${projectId}:${申请人}:${申请于}:${同意 ? 1 : 0}`,
    });
  });
}

/** 邀请被拒带理由、接受时附了一句（接受 = true）带附言告诉邀请人；系统发的邀请（没有邀请人）告诉项目负责人 */
export async function 邀请被拒通知(me: 人, memberId: string, 理由: string, 接受 = false): Promise<void> {
  await 稳("邀请被拒通知", async () => {
    const m = await 看全部(() => prisma.projectMember.findUnique({ where: { id: memberId }, select: { invitedById: true, projectId: true, project: { select: { name: true, ownerId: true } } } }));
    if (!m) return;
    const 收 = m.invitedById ?? m.project.ownerId;
    if (收 === me.id) return;
    await notify([收], {
      kind: "项目邀请",
      title: `${me.name} ${接受 ? "接受了" : "没接受"}加入项目「${m.project.name}」的邀请`,
      body: 接受 ? 附言尾(理由).trim() : `理由：${理由}`,
      link: `/projects/${m.projectId}`,
      key: `invite-${接受 ? "a" : "r"}:${m.projectId}:${me.id}:${分钟()}`,
    });
  });
}
