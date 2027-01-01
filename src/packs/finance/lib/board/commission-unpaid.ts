/**
 * 提成卡那一行「还有 ¥X 没到账」（T-1398，E-1671）：发提成的人发放前看得见。只读，不拦发放、不碰提成怎么算。
 * 应收、已收都是财务板块现成的算法（读钱、拆老单、算一份），已收按扣掉退款的净额；老单只算启用后那份。
 */
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 老单吗, 读变更 } from "@/packs/finance/lib/board/stage-receivable";
import { 读钱 } from "@/packs/finance/lib/board/stage-db";
import { 总览收吗 } from "@/packs/finance/lib/board/board-sum";
import { 元, 拆老单, 拆转抵, 算一份 } from "@/packs/finance/lib/board/money";

const prisma = 包库("财务");

/** 段 null = 不带数字：看不到金额，或收的钱和合同不是一种币、分币种减不出来 */
export type 未到账 = { 段: { 币种: string; 金额: number }[] | null };

/** null = 不出这行：板块没开、没填合同金额、平台单、收齐了 */
export async function 读未到账(projectId: string, 金额遮: boolean): Promise<未到账 | null> {
  // 这行只是提示：读出错就不出，不带倒项目页
  try {
    return await 算未到账(projectId, 金额遮);
  } catch (e) {
    console.error("[提成卡没到账] 没读出来", e);
    return null;
  }
}

async function 算未到账(projectId: string, 金额遮: boolean): Promise<未到账 | null> {
  if (!财务板块开着()) return null;
  if (!(await 总览收吗(projectId))) return null;
  // 丢单、异常状态：财务核过「留下多少」之前不出（核过后应收就是留下的数）
  // cancelStatus 可能是空的，放进 NOT 里会漏掉，读出来比
  const 丢 = await 读项目("财务").project.findFirst({ where: { id: projectId, result: { in: ["丢单", "异常状态"] } }, select: { entFinance: { select: { cancelStatus: true } } } });
  if (丢 && 丢.entFinance?.cancelStatus !== "已核") return null;
  const 老 = await 老单吗(projectId);
  const x = await 读钱(包库("财务"), projectId, 老);
  if (!x.应收) return null;
  const { 行们, 来源 } = x.应收, 赢单汇率 = x.赢单汇率;
  const 钱 = { 到账们: x.到账们, 退款们: x.退款们 };
  let 份们 = [{ 应收: 行们, ...钱 }];
  if (老) {
    const { 变更们 } = await 读变更(包库("财务"), projectId);
    const 份 = 拆老单({ 应收: 行们, 来源, 原来没填: 变更们.length > 0 && !变更们.some((r) => r.分 < 0), 变更们, // 分份时 读钱 已经拆过转抵，再拆会多扣一遍
      ...(x.分份 ? 钱 : 拆转抵(钱.到账们, 钱.退款们)), 已取消: 来源 === "取消", 赢单汇率 });
    // 只算启用后那份：历史单系统里没登记过到账，算进去会误报成没到账
    份们 = [份.启用后];
  }
  // 和 欠着() 同一个判法：折得成人民币就看人民币那份，缺汇率分币种看
  const 欠 = 份们.map((f) => 算一份({ ...f, 赢单汇率 })).filter((r) => (r.人民币 ? r.人民币.余额 > 0 : r.按币.some((b) => b.余额 > 0)));
  if (!欠.length) return null;
  if (金额遮 || 欠.some((r) => r.要点收齐)) return { 段: null };
  const 和 = new Map<string, number>();
  for (const b of 欠.flatMap((r) => r.按币)) if (b.余额 > 0) 和.set(b.币种, (和.get(b.币种) ?? 0) + b.余额);
  return { 段: [...和].map(([币种, 分]) => ({ 币种, 金额: 元(分) })) };
}
