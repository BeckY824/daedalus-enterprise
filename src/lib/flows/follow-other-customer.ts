import { prisma } from "@/lib/prisma";
import { 不是这位客户项目话 } from "@/lib/project-core/follow-needs-project-text";
import { 查能一键建培育 } from "./quick-project-check";

/**
 * 从客户页记沟通、项目却是别家客户的（关联进来的，T-0838）：这位客户自己没有在推项目、能一键建培育时拦下，免得沟通记到别家名下——和客户页记沟通框列项目同一条线。
 * 自己有在推项目的照旧能记到关联项目上；没带客户页（项目详情、首页、X³）的不管；项目看不到的回 null，由 记项目沟通 说原来那句
 */
export async function 记到别家挡(projectId: string, 客户页: string | null | undefined): Promise<string | null> {
  if (typeof 客户页 !== "string" || !客户页 || typeof projectId !== "string") return null;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { customerId: true } });
  if (!p || p.customerId === 客户页) return null;
  return (await 查能一键建培育(客户页)).能 ? 不是这位客户项目话 : null;
}
