/**
 * 项目来源补的是「只有主渠道」的占位：先看这人改不改得了这个项目，再落成子渠道名留空的那条渠道（channel-main.ts 落到渠道，在事务外，由调用方给）。
 * 从 db.ts 改项目 里原样搬出来
 */
import { prisma } from "@/lib/prisma";
import { 权限组织 } from "@/lib/biz-core/org";
import { 只看换话 } from "@/lib/biz-core/permissions";
import { 能管项目 } from "@/lib/biz-core/project-can";

export const 项目来源不能改 = "项目来源记的是这一单从哪个渠道来，建好之后不能改";

type 落法 = (channelId: string | null | undefined, me: { id: string }) => Promise<{ ok: true; id: string | null } | { ok: false; error: string }>;

export async function 落主渠道(me: { id: string; role: string }, projectId: string, channelId: Parameters<落法>[0], 落到渠道: 落法): Promise<{ ok: true; id: string | null } | { ok: false; error: string }> {
  const 现 = await prisma.project.findUnique({ where: { id: String(projectId ?? "") } });
  if (!现) return { ok: false, error: "这个项目已经不在了，刷新看看" };
  if (!能管项目(me, 现, await 权限组织())) return { ok: false, error: 现.pooledAt ? "这个项目在公海里，先领取再改" : 只看换话(await 权限组织(), me.id, "只有项目负责人能改") };
  if (现.channelId) return { ok: false, error: 项目来源不能改 };
  return 落到渠道(channelId, me);
}
