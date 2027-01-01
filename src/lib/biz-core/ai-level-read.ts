/** T-0662 放权档的读法：只查一格，记沟通挂项目、粘贴直写都用。空 = 常规自动 */
import { prisma } from "@/lib/prisma";
import { 有规矩 } from "@/lib/house-rules";

export const 放权档们 = ["每步都问", "常规自动"] as const;
export type 放权档 = (typeof 放权档们)[number];
export const 默认放权档: 放权档 = "常规自动";
export const 直写要先问话 = "这个项目设了「每步都问」，没有自动写，请点确认再记";

/** 不是企业版回空：调用方按原来的做 */
export async function 读放权档(projectId: string): Promise<放权档 | null> {
  if (!有规矩("项目")) return null;
  const p = await prisma.project.findUnique({ where: { id: projectId }, select: { aiLevel: true } });
  return p?.aiLevel === "每步都问" ? "每步都问" : 默认放权档;
}
