/**
 * 企业版导入 · 整批撤回：这一批新建的客户、联系人、项目、沟通、线索，导入之后有人在别的表上补过东西的不删（T-1600 乙）。
 * 这些表都跟着主记录一起删（Cascade）、断开（SetNull）或变成没主的（附件、录音没有外键），主表比不出来，撤回就静悄悄没了。
 *
 * 只认人写的：下面每张表导入目录都不写；系统自动记的（状态、时钟、评级、判定、星标）不拦，不然整批撤不掉。
 * 发货单、平台结算单由 项目挂件 的「有财务记录」盖住（自动建的空发货单不算），这里不重复查。
 * 每条只多查一次：几个 EXISTS 拼成一条语句，各走外键那一列的索引。
 * 新加挂在这几张主表上的表，要么在这里查，要么在 tests/ent-t1600-revert-attached.test.ts 的名单里写明为什么不查，漏登会红
 */
import { Prisma } from "@/generated/prisma";

type 库 = Pick<Prisma.TransactionClient, "$queryRaw">;
type 挂着东西的 = "customer" | "contact" | "project" | "followup" | "lead";

/** 普通导入的撤销（lib/import/undo-attached.ts）说同一套话 */
export const 补过话 = {
  抬头: "导入之后填过开票抬头",
  客户关联: "导入之后和别的客户做了关联",
  背调: "导入之后做过背调",
  别家联系人: "导入之后有别的客户的联系人挂到了他名下",
  别的项目: "导入之后有别的项目关联了他",
  名片: "导入之后给他传过名片或照片",
  中间人: "有项目把他设成了中间人",
} as const;

/** 原因 → 有没有这样一行；排在前面的先说 */
const 查法: Record<挂着东西的, (id: string) => [string, Prisma.Sql][]> = {
  customer: (id) => [
    [补过话.抬头, Prisma.sql`SELECT 1 FROM "EntCustomerBilling" WHERE "customerId" = ${id}`],
    [补过话.客户关联, Prisma.sql`SELECT 1 FROM "EntCustomerLink" WHERE "customerId" = ${id}`],
    [补过话.客户关联, Prisma.sql`SELECT 1 FROM "EntCustomerLink" WHERE "otherId" = ${id}`],
    [补过话.背调, Prisma.sql`SELECT 1 FROM "EntCustomerResearch" WHERE "customerId" = ${id}`],
    // 主客户就是他的联系人，前面「名下已经有……联系人」已经拦了；这里是别家的联系人
    [补过话.别家联系人, Prisma.sql`SELECT 1 FROM "ContactCustomer" l JOIN "Contact" c ON c."id" = l."contactId" WHERE l."customerId" = ${id} AND c."customerId" <> ${id}`],
    [补过话.别的项目, Prisma.sql`SELECT 1 FROM "ProjectCustomer" WHERE "customerId" = ${id}`],
  ],
  contact: (id) => [
    [补过话.名片, Prisma.sql`SELECT 1 FROM "Attachment" WHERE "contactId" = ${id}`],
    [补过话.中间人, Prisma.sql`SELECT 1 FROM "Project" WHERE "brokerContactId" = ${id}`],
  ],
  project: (id) => [
    ["导入之后传过附件", Prisma.sql`SELECT 1 FROM "Attachment" WHERE "projectId" = ${id}`],
    ["导入之后给项目关联过联系人", Prisma.sql`SELECT 1 FROM "ProjectContact" WHERE "projectId" = ${id}`],
    ["导入之后给项目关联过客户", Prisma.sql`SELECT 1 FROM "ProjectCustomer" WHERE "projectId" = ${id}`],
    ["导入之后填过项目费用", Prisma.sql`SELECT 1 FROM "EntProjectFeeValue" WHERE "projectId" = ${id} AND "amount" IS NOT NULL`],
    ["导入之后提过卡点", Prisma.sql`SELECT 1 FROM "EntBlocker" WHERE "projectId" = ${id}`],
    ["导入之后有教练点评", Prisma.sql`SELECT 1 FROM "EntCoachTopic" WHERE "projectId" = ${id} AND "deletedAt" IS NULL`],
    ["导入之后录过音", Prisma.sql`SELECT 1 FROM "EntCoachRecording" WHERE "projectId" = ${id} AND "deletedAt" IS NULL`],
    // 每一步判的时候都记判的人；改判后清回原样的空行不算
    ["导入之后判过这条线索", Prisma.sql`SELECT 1 FROM "EntLeadVerify" WHERE "projectId" = ${id} AND ("verifiedById" IS NOT NULL OR "reviewedById" IS NOT NULL OR "finalById" IS NOT NULL)`],
    // 底价只有人填；归档导入进订单的单不固定提成，固定了就是导入之后的事
    ["导入之后填过底价", Prisma.sql`SELECT 1 FROM "EntCommission" WHERE "projectId" = ${id} AND "basePrice" IS NOT NULL`],
    ["导入之后已经固定了提成", Prisma.sql`SELECT 1 FROM "EntCommission" WHERE "projectId" = ${id} AND "fixedAt" IS NOT NULL`],
    // 分配行只在人存分配时写（setById 必填），系统不建默认行
    ["导入之后改过提成分配", Prisma.sql`SELECT 1 FROM "EntCommissionSplit" WHERE "projectId" = ${id}`],
    // 自动取的 source = auto、没有确认人；人确认过的自动值也算人动过
    ["导入之后填过或确认过汇率", Prisma.sql`SELECT 1 FROM "EntProjectFx" WHERE "projectId" = ${id} AND ("source" = 'manual' OR "confirmedById" IS NOT NULL)`],
  ],
  followup: (id) => [
    ["导入之后传过附件", Prisma.sql`SELECT 1 FROM "Attachment" WHERE "followUpId" = ${id}`],
    ["导入之后录过音", Prisma.sql`SELECT 1 FROM "EntCoachRecording" WHERE "followUpId" = ${id} AND "deletedAt" IS NULL`],
  ],
  lead: (id) => [["导入之后传过附件", Prisma.sql`SELECT 1 FROM "Attachment" WHERE "leadId" = ${id}`]],
};

/** 有人在别的表上补过东西 → 原因；没有 → null */
export async function 别处补过(tx: 库, 类: 挂着东西的, id: string): Promise<string | null> {
  const 们 = 查法[类](id);
  const 列 = 们.map(([, 句], i) => Prisma.sql`EXISTS(${句}) AS ${Prisma.raw(`"c${i}"`)}`);
  const [行] = await tx.$queryRaw<Record<string, unknown>[]>(Prisma.sql`SELECT ${Prisma.join(列)}`);
  return 们.find((_, i) => Number(行[`c${i}`]) > 0)?.[0] ?? null;
}
