/**
 * 财务给一笔外币到账记银行手续费（T-1638）：银行扣掉、合同价里已含、由客户承担的那部分。
 * 到账金额不改；手续费只补「还差」（算法在 finance-board/bank-fee.ts）。确认过的回款才能记，撤销确认时一起清掉（proof-db 条件撤销）。
 */
import { 包库 } from "@/lib/pack-db";
import { 查完再写 } from "@/lib/check-then-write";
import { 凭证写 } from "@/lib/team-scope";
import { 币种名 } from "@/lib/currency";
import { 头, 冲完, 记日志, 项目选, 项目权限, type 凭证操作人 } from "@/packs/finance/lib/proof-db";
import { 能确认回款 } from "@/packs/finance/lib/proof-perm";
import { 回款已确认, 不能确认回款话, 公海里不能写话, 回款不在话, 项目不在话 } from "@/lib/project-core/proof-rules";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 手续费合, 能有手续费 } from "@/packs/finance/lib/board/bank-fee";
import { 分, 元, 原到账编号 } from "@/packs/finance/lib/board/money";
import { 老单吗, 读钱 } from "@/packs/finance/lib/board/stage-db";

const prisma = 包库("财务");

type 错 = { ok: false; error: string };
const 拒 = (error: string): 错 => ({ ok: false, error });

export const 手续费话 = {
  关着: "财务板块没打开，记不了手续费",
  没确认: "先确认这笔回款，再记手续费",
  人民币: "只有外币到账才记银行手续费",
  平台单: "平台单按平台结算批次对账，不在这里记手续费",
  退光了: "这笔已经全部退掉了，不用记手续费",
  没应收: "还没填合同金额，算不出差多少，先填合同金额再记",
  没这种币: (币: string) => `合同里没有${币种名(币)}的款，记不了手续费`,
  收齐了: "这个币种已经收齐了，不用记手续费",
  数不对: "手续费要填大于 0 的数，最多两位小数",
  最多: (n: number, 币: string) => `超过还差的数了，这笔最多能填 ${n.toLocaleString("zh-CN")} ${币}`,
  有人改过: "刚有人改过这笔的手续费，刷新看看再填",
} as const;

/** 金额 null = 清掉。看到的 = 打开时这笔记着的手续费，和库里对不上就拒（两人同时改） */
export async function 记手续费(me: 凭证操作人, paymentId: string, 金额: number | null, 看到的: number | null, 现在: Date = new Date()): Promise<{ ok: true; projectId: string } | 错> {
  if (!财务板块开着()) return 拒(手续费话.关着);
  const h = await 头("EntProjectPayment");
  if ("ok" in h) return h;
  if (金额 !== null && (typeof 金额 !== "number" || !Number.isFinite(金额) || 分(金额) <= 0 || Math.abs(金额 * 100 - Math.round(金额 * 100)) > 1e-6)) return 拒(手续费话.数不对);
  const 费 = 金额 === null ? null : 分(金额);
  const id = String(paymentId ?? "");
  // 老单与否要在事务外读（单连接）
  const 哪单 = await prisma.entProjectPayment.findUnique({ where: { id }, select: { projectId: true } });
  if (!哪单) return 拒(回款不在话);
  const 老 = await 老单吗(哪单.projectId);
  const 果 = await 冲完(me, 凭证写(() => 查完再写(async (tx) => {
    const r = await tx.entProjectPayment.findUnique({ where: { id }, include: { project: { select: 项目选 } } });
    if (!r) return 拒(回款不在话);
    const p = r.project;
    if (p.deletedAt) return 拒(项目不在话);
    if (p.pooledAt) return 拒(公海里不能写话);
    if (!能确认回款(me, h.org, 项目权限(p))) return 拒(不能确认回款话);
    if (!回款已确认(r)) return 拒(手续费话.没确认);
    if ((r.bankFee ?? null) !== (看到的 ?? null)) return 拒(手续费话.有人改过);
    if (费 !== null) {
      if (!能有手续费(r.currency)) return 拒(手续费话.人民币);
      if ((await tx.entProjectFinance.findUnique({ where: { projectId: p.id }, select: { platformOrder: true } }))?.platformOrder) return 拒(手续费话.平台单);
      const 最多 = await 最多能记(tx, p.id, 老, r);
      if (typeof 最多 === "string") return 拒(最多);
      if (费 > 最多) return 拒(手续费话.最多(元(最多), r.currency));
    }
    const 值 = 费 === null ? null : 元(费);
    const 改了 = await tx.entProjectPayment.updateMany({ where: { id: r.id, confirmedAt: { not: null }, bankFee: r.bankFee }, data: { bankFee: 值 } });
    if (改了.count !== 1) return 拒(手续费话.有人改过);
    if (值 !== r.bankFee) await 记日志(tx, me, "payment-bank-fee", p, 值 === null ? "清掉了一笔回款的银行手续费" : "记了一笔回款的银行手续费", { 回款: r.id, currency: r.currency, 改前: r.bankFee, 改后: 值 }, 现在);
    return { ok: true as const, paymentId: r.id, projectId: p.id, 变了: 值 !== r.bankFee, 确认人: r.confirmedById, 确认时刻: r.confirmedAt?.toISOString() ?? null };
  })));
  return 果.ok ? { ok: true, projectId: 果.projectId } : 果;
}

/** 这笔最多还能记多少（分）：同币种应收 − 净到账 − 别的笔已记的手续费；老单分两份的只看这笔所在那份。记不了回原因 */
async function 最多能记(tx: Parameters<typeof 读钱>[0], projectId: string, 老: boolean, r: { id: string; currency: string }): Promise<number | string> {
  const 钱 = await 读钱(tx, projectId, 老);
  if (!钱.应收) return 手续费话.没应收;
  const 本们 = 钱.到账们.filter((x) => 原到账编号(x.id) === r.id);
  const 退 = (pid: string) => 钱.退款们.reduce((n, x) => (x.已确认 && x.paymentId === pid ? n + x.金额分 : n), 0);
  if (!本们.some((x) => x.金额分 > 退(x.id))) return 手续费话.退光了;
  // 整笔转抵到原来那份的，手续费跟着转（同 拆转抵）
  const 本 = 本们.find((x) => x.金额分 > 0) ?? 本们[0];
  const 归 = 钱.分份 && 钱.后 ? (本.归 === "新加的" ? "新加的" : "原来的") : null;
  const 行们 = (归 === "新加的" ? 钱.后!.行们 : 归 === "原来的" ? 钱.后!.历史 : 钱.应收.行们).filter((x) => x.币种 === r.currency);
  const 应收 = 行们.reduce((n, x) => n + x.分, 0);
  if (应收 <= 0) return 手续费话.没这种币(r.currency);
  const 款 = 钱.到账们.filter((x) => x.已确认 && x.币种 === r.currency && (!归 || (x.归 === "新加的" ? "新加的" : "原来的") === 归));
  const 净 = 款.reduce((n, x) => n + x.金额分 - 退(x.id), 0);
  const 别的费 = 手续费合(款.filter((x) => 原到账编号(x.id) !== r.id), 钱.退款们, r.currency);
  const 剩 = 应收 - 净 - 别的费;
  return 剩 > 0 ? 剩 : 手续费话.收齐了;
}
