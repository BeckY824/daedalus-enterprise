/**
 * 包读底座资料的读取口（解耦验收第 6 条）：客户、联系人号码、金额、沟通原文、人员、项目、附件七类各一个；事务里用 事务里读。
 * 拒两种：这个包没装；装机声明（packs/needs.ts）里没写它要看这一类。
 * 可见范围不在这里另判：返回的就是 lib/prisma 那个对象（只收窄成这一类的表、只给读法），
 * 按请求自动加的限定、调用处先判权限再 看全部 都和原来一样。「看的人」只交给给看档这类现成判定。
 * 调用处写成 读客户("看板").customer.findMany(…) 这样一整句，别把返回值存起来：统计脚本靠这个认。
 */
import type { PrismaClient } from "@/generated/prisma";
import { defaultClient, prisma } from "@/lib/prisma";
import { 沟通生效时刻SQL } from "@/lib/enterprise/tri-state-quota";
import { 包没装 } from "@/lib/packs-off";
import { 沟通给看档 } from "@/lib/enterprise/pool-line-scope";
import type { 谁 as 看的人 } from "@/lib/enterprise/permissions";
import type { 只读库, 读法 } from "@/lib/pack-db";
import type { 包名 } from "@/lib/pack-slots";
import { 包要看, type 资料类 } from "@/packs/needs";

type 只读表<M extends keyof PrismaClient> = { readonly [K in M]: Pick<PrismaClient[K], Extract<读法, keyof PrismaClient[K]>> };

function 准看(包: 包名, 类: 资料类): void {
  if (包没装(包)) throw new Error(`${包}包没装，不能读${类}`);
  if (!包要看[包].includes(类)) throw new Error(`${包}包没声明要看${类}`);
}

export function 读客户(包: 包名): 只读表<"customer" | "customerExtra" | "customerOwnerLog" | "entPoolInvalidLog" | "projectCustomer" | "followPlan"> {
  准看(包, "客户");
  return prisma;
}

export function 读联系人号码(包: 包名): 只读表<"contact" | "contactMethod" | "contactCustomer" | "projectContact" | "unassignedContact"> {
  准看(包, "联系人号码");
  return prisma;
}

export function 读金额(包: 包名): 只读表<
  "contract" | "contractMoney" | "contractWin" | "opportunityMoney" | "quote" | "quoteLine" | "entProjectContract" | "entProjectPayment" |
  "entProjectInvoice" | "entProjectFinance" | "entProjectFx" | "entFxRate" | "entPriceLog" | "entRefund" | "entPaymentStage" | "entPaymentAlloc" | "entCommission"
> {
  准看(包, "金额");
  return prisma;
}

/** 人员、项目、附件三类：默认带按请求的可见范围；原来读不带范围那个客户端的，调用处明写 "不限范围" */
type 范围 = "不限范围";
const 取 = (范?: 范围) => (范 === "不限范围" ? defaultClient : prisma);

export function 读人员(包: 包名, 范?: 范围): 只读表<"user" | "entTenure" | "entMember" | "entDept"> {
  准看(包, "人员");
  return 取(范);
}

export function 读项目(包: 包名, 范?: 范围): 只读表<"project" | "projectMember" | "projectNodeLog" | "entBlocker" | "entLeadVerify" | "entBlockerReason" | "entBlockerReasonLink"> {
  准看(包, "项目");
  return 取(范);
}

export function 读附件(包: 包名, 范?: 范围): 只读表<"attachment"> {
  准看(包, "附件");
  return 取(范);
}

/** 事务里能读的五类，表的名单是上面几个口的一部分 */
type 事务类表 = {
  客户: "customer" | "customerExtra";
  人员: "user" | "entTenure" | "entMember" | "entDept";
  项目: "project" | "projectMember" | "projectNodeLog" | "entBlocker" | "entLeadVerify";
  附件: "attachment";
  金额: "entProjectContract";
};

/**
 * 在传进来的库上读（事务的 tx，或函数参数里的普通库）：先判准不准看，再原样还回那个库，只收窄成这一类的表和读法。
 * 不另开事务、不换库，事务里刚写的照样读得到。写成 事务里读("财务", "项目", tx).project.findUnique(…) 一整句。
 */
export function 事务里读<类 extends keyof 事务类表, 库 extends Partial<只读库<事务类表[类]>>>(
  包: 包名, 类: 类, db: 库,
): { readonly [M in keyof 库 & 事务类表[类]]: Pick<库[M], 读法 & keyof 库[M]> } {
  准看(包, 类);
  return db;
}

export function 读沟通原文(包: 包名, 看的人?: 看的人) {
  准看(包, "沟通原文");
  const 表: 只读表<"followUp" | "followUpSource" | "followUpProject" | "inboundCommunicationIngest" | "entProjectNote" | "entFollowUpMeta"> = prisma;
  return {
    followUp: 表.followUp,
    followUpSource: 表.followUpSource,
    followUpProject: 表.followUpProject,
    inboundCommunicationIngest: 表.inboundCommunicationIngest,
    entProjectNote: 表.entProjectNote,
    entFollowUpMeta: 表.entFollowUpMeta,
    /**
     * 这些项目各自最近一条沟通的生效时刻（不晚于 now；没删、不是任务 / 提醒）。
     * 不带按请求的限定：项目编号要先按可见范围取好再传进来。
     */
    项目最近沟通: (项目们: string[], now: Date) => defaultClient.$queryRawUnsafe<{ pid: string; t: unknown }[]>(
      `SELECT pid, t FROM (SELECT fp."projectId" AS pid, ${沟通生效时刻SQL("f")} AS t,
         ROW_NUMBER() OVER (PARTITION BY fp."projectId" ORDER BY ${沟通生效时刻SQL("f")} DESC, f.id DESC) AS rn
       FROM "FollowUpProject" fp JOIN "FollowUp" f ON f.id = fp."followUpId"
       WHERE fp."projectId" IN (${项目们.map(() => "?").join(", ")}) AND f."deletedAt" IS NULL AND f."type" NOT IN ('TASK', 'REMIND') AND ${沟通生效时刻SQL("f")} <= ?) WHERE rn = 1`,
      ...项目们, now.getTime(),
    ),
    /** 这些沟通给看的人看到哪一档（判定表同 enterprise/pool-line-scope.ts） */
    给看档: (们: Parameters<typeof 沟通给看档>[1], now: Date) => 沟通给看档(看的人, 们, now),
  };
}
