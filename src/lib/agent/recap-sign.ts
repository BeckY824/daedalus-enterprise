/**
 * 个人回顾（my_recap）的签约统计：企业版、项目模式、签约日期功能开着时，直接复用报表 runQuery 按本人取签约单数与分币种金额，
 * 保证一个项目只数一次、签约日期 / 第一次进订单日、老订单、异常状态、结算优先、遮金额、统计起算日和报表按负责人查到本人时一致。
 * 条件不满足时返回 null，调用方照旧走合同表，输出逐字不变。
 */
import { 签约日期开着 } from "@/lib/project-core/sign-date-on";
import { 企业版只用项目 } from "@/lib/enterprise/project-only";
import { 开AI口 } from "@/lib/enterprise/pool-line-gate";
import { runQuery, type 签约组成 } from "@/lib/agent/report-run";
import { 仅创建人ids } from "@/lib/project/list";
import { 按币种合计, 合计文字, 规整币种 } from "@/lib/currency";
import { 分段查 } from "@/lib/sql-chunk";
import { prisma } from "@/lib/prisma";
import { 客户显名, 显名列 } from "@/lib/enterprise/customer-title";
import { 记客户 } from "@/lib/enterprise/name-mask";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 别线公海只给名 } from "@/lib/enterprise/pool-line-view";
import { dayjs } from "@/lib/utils";
import type { BusinessConfig } from "@/lib/business-config";

export type 回顾项目签约行 = {
  项目: string;
  客户: string;
  金额: number | null;
  /** 金额为空时说清原因，不让模型说成「没填、去补」 */
  金额说明?: string;
  币种: string | null;
  /** 多份合同里别的币种（金额是主币种那份） */
  其他币种金额?: { 币种: string; 数: number }[];
  签约日: string;
  签约日期: string;
};

export type 回顾项目签约结果 = {
  签约数: number;
  金额文字: string;
  暂按数: number;
  /** 单数算了、金额没算的单（结局是异常状态；自己名下的单不会因「只因创建人看得到」被遮） */
  不计金额数: number;
  /** 金额被遮（只因创建人看得到、公海里的、下级建别人负责的）没算进合计的单数，不含异常状态 */
  金额被遮数: number;
  /** 签约数里已转给同事、看不到明细的单数（T-1487） */
  看不到数: number;
  签约行: 回顾项目签约行[];
};

const 明细上限 = 30;

/** 金额没算的那一单要写的说明：只有结局真是异常状态才写这句，其余被排除的不加（不乱说原因） */
export function 金额没算说明(result: string | null | undefined): { 金额说明?: string } {
  return result === "异常状态" ? { 金额说明: "结局是异常状态，金额不计（不是没填，不用补）" } : {};
}

export async function 回顾按项目签约(
  userId: string,
  b: BusinessConfig,
  range: { from: Date; to: Date },
): Promise<回顾项目签约结果 | null> {
  if (!签约日期开着() || !(await 企业版只用项目())) return null;
  const from = dayjs(range.from).format("YYYY-MM-DD");
  const to = dayjs(range.to).format("YYYY-MM-DD");
  const 单数组成: 签约组成 = { 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 没填签约日期: 0, 笔们: [] };
  const 金额组成: 签约组成 = { 总笔数: 0, 不计金额笔数: 0, 没登记签订日期: 0, 没填签约日期: 0, 笔们: [] };
  const 遮 = await 仅创建人ids({ id: userId });
  const 口 = await 开AI口(userId);
  const [单数行, 金额行] = await Promise.all([
    runQuery({ metric: "contract_count", groupBy: null, from, to, ownerIds: [userId] }, b, undefined, undefined, 单数组成, undefined, 口.项目()),
    runQuery({ metric: "contract_amount", groupBy: null, from, to, ownerIds: [userId] }, b, undefined, 遮, 金额组成, undefined, 口.项目()),
  ]);
  const 签约数 = 单数行[0]?.value ?? 0;
  const 金额文字 = 合计文字(按币种合计(金额行, (r) => r.value, (r) => r.currency));
  const 暂按数 = 单数组成.没填签约日期 ?? 0;
  const 金额表 = new Map(金额组成.笔们.map((x) => [x.projectId, x]));
  const 列 = [...单数组成.笔们].sort((a, b2) => b2.进订单日.localeCompare(a.进订单日)).slice(0, 明细上限);
  const 客户们 = 列.length ? await 分段查([...new Set(列.map((x) => x.customerId))], (段) => prisma.customer.findMany({ where: { id: { in: 段 } }, select: { ...显名列, pool: { select: { customerId: true } } } })) : [];
  const 客户表 = new Map(客户们.map((c) => [c.id, c]));
  const 公海客户ids = 客户们.filter((c) => c.pool).map((c) => c.id);
  const 别线 = 公海客户ids.length ? await 别线公海只给名(userId, 公海客户ids) : new Set<string>();
  const 结局们 = 列.length ? await 分段查(列.map((x) => x.projectId), (段) => prisma.project.findMany({ where: 口.项目({ id: { in: 段 } }), select: { id: true, result: true } })) : [];
  const 结局表 = new Map(结局们.map((p) => [p.id, p.result]));
  const 签约行: 回顾项目签约行[] = 列.map((x) => {
    const 客 = 客户表.get(x.customerId);
    const 在公海 = !!客?.pool;
    const 钱 = 别线.has(x.customerId) ? undefined : 金额表.get(x.projectId);
    return 记客户({
      项目: 公海名打码(x.项目名, 在公海),
      客户: 客 ? 公海名打码(客户显名(客), 在公海) : "",
      金额: 钱 ? 钱.金额 : null,
      ...(金额表.has(x.projectId) ? {} : 金额没算说明(结局表.get(x.projectId))),
      ...(钱?.只进合计 ? { 金额说明: "已转给同事，单笔金额不给看，合计里算了（不是没填）" } : {}),
      币种: 钱 && 钱.币种 ? 规整币种(钱.币种) : null,
      ...(钱?.别币?.length ? { 其他币种金额: 钱.别币 } : {}),
      签约日: x.进订单日,
      签约日期: x.签约日期 ?? "还没填（暂按进订单那天算）",
    }, x.customerId);
  });
  return { 签约数, 金额文字, 暂按数, 不计金额数: 金额组成.不计金额笔数, 金额被遮数: 金额组成.金额被遮笔数 ?? 0, 看不到数: 单数组成.看不到的单数 ?? 0, 签约行 };
}
