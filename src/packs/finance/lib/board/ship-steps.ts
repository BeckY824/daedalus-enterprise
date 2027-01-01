/** 项目页顶上一行五点「这单到哪了」的读法（T-1078）。看不看得到在这里判，回 null 就不下发、不画 */
import { 查一条操作 } from "@/lib/pack-write/notice";
import type { SessionUser } from "@/lib/auth";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 北京日, 下一天, 是工作日, 刷新公司自定日 } from "@/lib/enterprise/cn-workday";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 项目发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 打得开项目 } from "@/lib/project/finance-board/visible";

const prisma = 包库("财务");

export type 发货进度数据 =
  | { 补录: true }
  | {
      补录?: false;
      /** 第几批，和发货卡同一个数（单号）；第 1 批不写 */
      批: number | null;
      /** 备好 · 要发货 · 财务放行 · 发运 · 签收 */
      亮: boolean[];
      /** 在等的那一点；签收了为 null */
      当前: number | null;
      话: string;
      没同意: boolean;
      /** 看不了金额的人这里是 null */
      原因: string | null;
    };

/** 起算日之后的工作日数，规则同待办的 整工作日，不封顶 */
function 等了几天(起: Date, 现在: Date): number {
  const 今 = 北京日(现在);
  let n = 0;
  for (let d = 北京日(起); d < 今;) { d = 下一天(d); if (是工作日(d)) n++; }
  return n;
}
const 晚的 = (...xs: (Date | null)[]) => xs.reduce((a, b) => (b && (!a || b > a) ? b : a), null);

/** 这个项目最近一次「退回重新备货」（shipment-db 记的日志）。日志普通员工只读得到自己的，放开查、只拿时刻；看不看得到项目在 读发货进度 先判 */
const 退回时间 = async (projectId: string): Promise<Date | null> =>
  (await 看全部(() => 查一条操作("财务", prisma, {
    where: { entity: "Project", entityId: projectId, action: "shipment", summary: { contains: "退回重新备货" } }, orderBy: { at: "desc" }, select: { at: true },
  })))?.at ?? null;

/** 每个状态停在第几点、在等谁 */
const 在等: Record<string, [number, string]> = {
  待备货: [0, "等生产"], 已备好: [1, "等负责人"], 待放行: [2, "等财务"], 不同意: [2, "财务没同意"],
  已放行: [3, "等发运"], 已安排: [3, "等发运"], 已发货: [4, "等签收"],
};

export async function 读发货进度(me: SessionUser, projectId: string, 现在: Date = new Date()): Promise<发货进度数据 | null> {
  if (!财务板块开着()) return null;
  const org = await 读组织();
  if (!(await 打得开项目(me, org, projectId))) return null;
  const 标记 = await 看全部(() => prisma.entProjectFinance.findUnique({ where: { projectId }, select: { preShipped: true, preShippedAt: true } }));
  const 全部单 = await 项目发货单们(me, org, projectId);
  // 补录过历史发货的：只看标记以后建的、没取消的单（分界同 shipment-gate），有就一直画五点
  const 分界 = 标记?.preShippedAt;
  const 单们 = 标记?.preShipped ? 全部单.filter((x) => x.status !== "已取消" && (!分界 || x.createdAt >= 分界)) : 全部单;
  // 客户退回的批次不占进度条；只剩退回的才画它
  const 有效 = 单们.filter((x) => x.status !== "已取消");
  const 没退 = 有效.filter((x) => !x.returnedAt);
  const 当 = [...没退].reverse().find((x) => x.status !== "已签收") ?? 没退.at(-1) ?? 有效.at(-1) ?? 单们.at(-1);
  if (标记?.preShipped && !当) return { 补录: true };
  if (!当 || 当.status === "已取消") return null;

  // 点亮看 状态：撤回过的单旧时间还在
  const s = 当.status;
  const 放了 = ["已放行", "已安排", "已发货", "已签收"].includes(s);
  const 送了 = 放了 || s === "待放行" || s === "不同意";
  const 亮 = [
    !!当.readyAt || 送了 || s === "已备好",
    送了 || (s === "待备货" && !!当.requestedAt),
    放了,
    s === "已发货" || s === "已签收",
    s === "已签收",
  ];
  const [当前, 谁] = 在等[s] ?? [null, ""];
  const 没同意 = s === "不同意";
  let 话 = 谁;
  if (当.returnedAt) return { 批: 当.seq > 1 ? 当.seq : null, 亮, 当前: 4, 话: "客户已退回", 没同意: false, 原因: null };
  if (当前 !== null && !没同意) {
    const 起 =
      // 改过货退回重备的，从退回那一刻起算：库里没这个时间，取操作日志
      s === "待备货" ? 晚的(当.requestedAt ?? 当.createdAt, await 退回时间(projectId))
      : s === "已备好" ? 晚的(当.readyAt, 当.withdrawnAt)
      : s === "待放行" ? 晚的(当.readyAt, 当.requestedAt)
      : s === "已发货" ? 当.shippedAt
      : 当.verdictAt;
    await 刷新公司自定日();
    const n = 等了几天(起 ?? 当.createdAt, 现在);
    话 = `${谁} · ${n ? `${n} 天` : "刚到"}`;
  }
  return { 批: 当.seq > 1 ? 当.seq : null, 亮, 当前, 话, 没同意, 原因: 没同意 ? (当.verdictReason || null) : null };
}
