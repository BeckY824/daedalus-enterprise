/** 首页卡数哪一圈人（原在 lib/enterprise/home-cards-db.ts，下沉供企业版直接引） */
import { prisma } from "@/lib/prisma";
import { 看板的人 } from "@/lib/biz-core/board-member";
import { 在推 } from "@/lib/project-core/home-cards";

/** 卡和项目页按哪一圈负责人筛：undefined = 不另筛（老板 / 总管理员、或不是企业版） */
export async function 首页卡的人(user: { id: string; role: string }): Promise<readonly string[] | undefined> {
  return (await 看板的人(user)).谁;
}

/**
 * 暂未跟进按负责人一路一路数（home-cards.ts 现负责人没记过沟通）：圈里的人就是这一圈；
 * 不另筛（总管理 / 管理员，圈 = undefined）时取在推项目的全部负责人（走带限定的 prisma，看得到的才算）
 */
export async function 暂未跟进负责人们(圈的人: readonly string[] | undefined): Promise<string[]> {
  if (圈的人) return [...圈的人];
  return (await prisma.project.findMany({ where: 在推, distinct: ["ownerId"], select: { ownerId: true } })).map((p) => p.ownerId);
}
