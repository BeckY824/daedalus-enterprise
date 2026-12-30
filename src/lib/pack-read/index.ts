/**
 * 包读底座资料的读取口（解耦验收第 6 条）：客户、联系人号码、金额、沟通原文四类各一个。
 * 拒两种：这个包没装；装机声明（packs/needs.ts）里没写它要看这一类。
 * 可见范围不在这里另判：返回的就是 lib/prisma 那个对象（只收窄成这一类的表、只给读法），
 * 按请求自动加的限定、调用处先判权限再 看全部 都和原来一样。「看的人」只交给给看档这类现成判定。
 * 调用处写成 读客户("看板").customer.findMany(…) 这样一整句，别把返回值存起来：统计脚本靠这个认。
 */
import type { PrismaClient } from "@/generated/prisma";
import { prisma } from "@/lib/prisma";
import { 包没装 } from "@/lib/packs-off";
import { 沟通给看档 } from "@/lib/enterprise/pool-line-scope";
import type { 谁 as 看的人 } from "@/lib/enterprise/permissions";
import type { 读法 } from "@/lib/pack-db";
import type { 包名 } from "@/lib/pack-slots";
import { 包要看, type 资料类 } from "@/packs/needs";

type 只读表<M extends keyof PrismaClient> = { readonly [K in M]: Pick<PrismaClient[K], Extract<读法, keyof PrismaClient[K]>> };

function 准看(包: 包名, 类: 资料类): void {
  if (包没装(包)) throw new Error(`${包}包没装，不能读${类}`);
  if (!包要看[包].includes(类)) throw new Error(`${包}包没声明要看${类}`);
}

export function 读客户(包: 包名): 只读表<"customer" | "customerExtra"> {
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

export function 读沟通原文(包: 包名, 看的人?: 看的人) {
  准看(包, "沟通原文");
  const 表: 只读表<"followUp" | "followUpSource" | "followUpProject" | "inboundCommunicationIngest" | "entProjectNote"> = prisma;
  return {
    followUp: 表.followUp,
    followUpSource: 表.followUpSource,
    followUpProject: 表.followUpProject,
    inboundCommunicationIngest: 表.inboundCommunicationIngest,
    entProjectNote: 表.entProjectNote,
    /** 这些沟通给看的人看到哪一档（判定表同 enterprise/pool-line-scope.ts） */
    给看档: (们: Parameters<typeof 沟通给看档>[1], now: Date) => 沟通给看档(看的人, 们, now),
  };
}
