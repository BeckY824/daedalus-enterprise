/**
 * 1212A-70e：造数补业务线的共用小函数。
 * 新规则（E-1245-回 01 选 A）：转让、分配、交接、改负责人，接手人只能是和客户 / 项目同一条业务线的人，接手人没设线也拒。
 * 旧用例的造数没给组织成员设线，统一在造完人之后调一次：没设线的成员补成同一条线（默认内贸）。
 * 不动已经设了线的人（专测外贸 / 跨线的用例自己设了）；不动总管理（没设线的总管理 = 系统管理员，补了线就变成条线总管理，权限变了）。
 * 在用例里中途又建了人的，建完再调一次（幂等）。
 */
import { prisma } from "@/lib/prisma";

export async function 补内贸线(线: "内贸" | "外贸" = "内贸"): Promise<number> {
  const r = await prisma.entMember.updateMany({
    where: { line: null, NOT: { bizRole: { contains: "director" } } },
    data: { line: 线 },
  });
  return r.count;
}
