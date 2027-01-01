/**
 * 包改合同的写口（解耦，T-1808）：包不直接写 entProjectContract，能写哪几格在这里列清。
 * 拒两种：这个包没装；写了表外的格。条件、事务、可见范围都和直接调一样，这里不另开事务。
 */
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { 包没装 } from "@/lib/packs-off";

const 能写的格 = {
  财务: ["contractNo", "kind", "amount", "currency", "status", "voidedAt", "voidedById"], // 撤回核对表导入时按组还原的那几列
} as const satisfies Record<string, readonly (keyof Prisma.EntProjectContractUncheckedUpdateInput)[]>;
type 能写的包 = keyof typeof 能写的格;
type 格们<包 extends 能写的包> = Pick<Prisma.EntProjectContractUncheckedUpdateInput, (typeof 能写的格)[包][number]>;
type 合同库 = { entProjectContract: PrismaClient["entProjectContract"] };

/** 改一份合同，没有就抛错（和 update 一样）；只回 id */
export function 改合同<包 extends 能写的包>(包: 包, db: 合同库, id: string, data: 格们<包>) {
  if (包没装(包)) throw new Error(`${包}包没装，不能改合同`);
  const 多 = Object.keys(data).filter((k) => !(能写的格[包] as readonly string[]).includes(k));
  if (多.length) throw new Error(`${包}包不能改合同的 ${多.join("、")}`);
  return db.entProjectContract.update({ where: { id }, data, select: { id: true } });
}
