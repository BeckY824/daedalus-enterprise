/**
 * 离职交接会留下几个别线项目的数法（从 offboard-handover.ts 拆出）：单批客户、整包全部两个。
 */
import type { Prisma } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { getBusiness } from "@/lib/business";
import { 别线判, 留别线项目条件 } from "@/lib/carry-over-db";
import { 分片 } from "@/lib/sql-chunk";

const 项目模式 = async () => (await getBusiness()).projectMode === true;

/**
 * 1212A-70f：这批客户名下、和接手人不同线、会留在原负责人名下的项目个数（和确认时 离职带走一批客户 的留别线同一把尺：别线判 + 原负责人自己的、没结局的，1212A-70i 四处统一）。
 * 接手人没设线 = 0。发起前提示、发起回执、确认回执都用它 / 同一句 留别线话
 */
export async function 留别线数(客户ids: readonly string[], fromId: string, toId: string, db: Pick<Prisma.TransactionClient, "entMember" | "project"> = prisma, 不算: readonly string[] = []): Promise<number> {
  if (!客户ids.length || !(await 项目模式())) return 0;
  const 判 = await 别线判(db, toId);
  if (!判) return 0;
  let 数 = 0;
  for (const 段 of 分片([...new Set(客户ids)], 400)) 数 += await db.project.count({ where: { AND: [{ customerId: { in: 段 } }, 判, 留别线项目条件([fromId]), ...(不算.length ? [{ id: { notIn: [...不算] } }] : [])] } });
  return 数;
}

/**
 * 整包「全部交给」会留下几个别线项目（1212A-70i）：他名下（含挂在别人客户上的）、没结局的、不在公海的别线项目，和确认时 留下别线项目 同一个条件。
 * 接手人没设线 / 没开项目模式 = 0
 */
export async function 全部留别线数(fromId: string, toId: string, db: Pick<Prisma.TransactionClient, "entMember" | "project"> = prisma, 不算: readonly string[] = []): Promise<number> {
  if (!(await 项目模式())) return 0;
  const 判 = await 别线判(db, toId);
  if (!判) return 0;
  return db.project.count({ where: { AND: [判, 留别线项目条件([fromId]), ...(不算.length ? [{ id: { notIn: [...不算] } }] : [])] } });
}
