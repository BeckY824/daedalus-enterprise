/** 提成固定以后改了分配（T-1572）或更正了合计（T-1573）：告诉金额变了的人和财务。只补通知，谁能改不变。改完、记完日志再调，从不抛 */
import { 读项目, 读人员 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 分段查 } from "@/lib/sql-chunk";
import { 金额 as 金额格式 } from "@/lib/currency";
import { 读组织 } from "@/lib/enterprise/org";
import { notify } from "@/lib/enterprise/notify";
import { 通知里的项目名 } from "@/lib/enterprise/notice-mask";
import { 是教练 } from "@/lib/enterprise/permissions";
import { 固定提成币种, type 每人一份 } from "@/packs/finance/lib/commission";
import { 改写合同列 } from "@/lib/project/contracts-db";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 打得开的 } from "@/lib/project/finance-board/visible";
import { 财务名单们 } from "@/packs/finance/lib/finance-required-db";
import { 订单展示金额含来源 } from "@/lib/project/order-amount";
import { 订单金额列 } from "@/lib/project-core/order-amount";
import { 到卡, 提成落点 } from "@/lib/project/proof-card";
import { 结算开着 } from "@/lib/project-core/settle-switch";

const prisma = 包库("财务");

const 数of = (们: readonly 每人一份[], id: string) => 们.find((x) => x.userId === id)?.金额 ?? 0;

type 改前后 = { 前: readonly 每人一份[]; 后: readonly 每人一份[] };
const 事由表 = {
  改分配: { key: "commission-split", 本人题: "改了提成分配", 本人尾: "这单提成已固定，合计不变。", 财务题: "提成已固定，又改了分配", 财务文: "合计不变，每人的份额变了，请到提成卡核对。" },
  // 更正原因不进通知：原因里可能写到别人
  更正合计: { key: "commission-fix", 本人题: "更正了提成", 本人尾: "", 财务题: "更正了已固定的提成，请核对", 财务文: "提成合计改了，请到提成卡核对。" },
} as const;
type 事由 = (typeof 事由表)[keyof typeof 事由表];

export const 提醒改了分配 = (操作人: string, projectId: string, 固定的: 改前后, 现在?: Date) => 告诉(事由表.改分配, 操作人, projectId, 固定的, 现在);
export const 提醒更正了合计 = (操作人: string, projectId: string, 固定的: 改前后, 现在?: Date) => 告诉(事由表.更正合计, 操作人, projectId, 固定的, 现在);

async function 告诉(事: 事由, 操作人: string, projectId: string, 固定的: 改前后, 现在: Date = new Date()): Promise<void> {
  try {
    await 看全部(async () => {
      const p = await 读项目("财务").project.findUnique({ where: { id: projectId }, select: { id: true, name: true, deletedAt: true, customer: { select: { id: true, name: true, shortName: true, customerNo: true } }, ...订单金额列 } });
      const c = await prisma.entCommission.findUnique({ where: { projectId }, select: { fixedMode: true, fixedCurrency: true, basePriceCurrency: true } });
      if (!p || p.deletedAt || !c) return;
      const 开 = 结算开着(), org = await 读组织();
      // 币种和提成卡同一个算法：多合同开着时成交币种取合同合计
      const 币 = 固定提成币种(c, p.currency, 订单展示金额含来源((await 改写合同列([p], prisma))[0], 开).币种, 开);
      const 名 = 通知里的项目名(p.name, p.customer), link = 到卡(projectId, 提成落点), key = `${事.key}:${projectId}:${现在.getTime()}`;
      const 变的 = [...new Set([...固定的.前, ...固定的.后].map((x) => x.userId))].filter((id) => id !== 操作人 && 数of(固定的.前, id) !== 数of(固定的.后, id));
      const 在职 = (await 分段查(变的, (段) => 读人员("财务").user.findMany({ where: { id: { in: 段 }, active: true }, select: { id: true, role: true } }))).filter((u) => !是教练(u, org));
      const 能开 = new Set((await 打得开的(org, 在职, projectId)).map((u) => u.id));
      for (const { id } of 在职) {
        // 打不开项目的（退了组、项目转走了）也告诉本人那一份，不带链接（同 X³ 的 打不开的本人提成，T-1291）
        await notify([id], { kind: "提成", title: `项目「${能开.has(id) ? 名 : p.name?.trim() || "未命名项目"}」${事.本人题}`, body: `你的提成从 ${金额格式(数of(固定的.前, id), 币)} 变成 ${金额格式(数of(固定的.后, id), 币)}。${事.本人尾}`, link: 能开.has(id) ? link : null, key });
      }
      const 已告诉 = new Set([操作人, ...在职.map((u) => u.id)]);
      const 财 = await 打得开的(org, (await 财务收件(org, (await 财务名单们(prisma, org)).map((u) => u.id), projectId, 现在)).map((id) => ({ id, role: "" })), projectId);
      await notify(财.map((u) => u.id).filter((id) => !已告诉.has(id)), { kind: "提成", title: `项目「${名}」${事.财务题}`, body: 事.财务文, link, key });
    });
  } catch (e) {
    console.warn("[提成] 提成改了的提醒没发出：", e instanceof Error ? e.message : e);
  }
}
