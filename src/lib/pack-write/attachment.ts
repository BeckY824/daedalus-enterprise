/**
 * 包改附件的写口（解耦，T-1808）：包不直接写 attachment，能改哪几格在这里列清。
 * 拒两种：这个包没装；改了表外的格。条件、事务、可见范围都和直接调一样，这里不另开事务。
 */
import type { Prisma, PrismaClient } from "@/generated/prisma";
import { 包没装 } from "@/lib/packs-off";

const 能改的格 = {
  财务: [
    "contractId", // 合同变更生效后，把签好件挂到新建的那份补充协议上
    "returnedAt", "returnedById", "returnReason", // 退回回款凭证
  ],
} as const satisfies Record<string, readonly (keyof Prisma.AttachmentUncheckedUpdateManyInput)[]>;
type 能改的包 = keyof typeof 能改的格;
type 附件库 = { attachment: PrismaClient["attachment"] };

/** 符合条件的改掉，回改了几个 */
export function 改附件们<包 extends 能改的包>(包: 包, db: 附件库, where: Prisma.AttachmentWhereInput, data: Pick<Prisma.AttachmentUncheckedUpdateManyInput, (typeof 能改的格)[包][number]>) {
  if (包没装(包)) throw new Error(`${包}包没装，不能改附件`);
  const 多 = Object.keys(data).filter((k) => !(能改的格[包] as readonly string[]).includes(k));
  if (多.length) throw new Error(`${包}包不能改附件的 ${多.join("、")}`);
  return db.attachment.updateMany({ where, data });
}

/** 按 id 删一行附件，回删了几行（已经没了回 0，不抛错）；文件本体由调用方另删 */
export function 删附件行(包: 能改的包, db: 附件库, id: string) {
  if (包没装(包)) throw new Error(`${包}包没装，不能删附件`);
  return db.attachment.deleteMany({ where: { id } });
}
