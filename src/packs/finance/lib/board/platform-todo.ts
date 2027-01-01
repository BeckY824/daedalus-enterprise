/** 平台单等财务办的两样（T-1441 / T-1442）：整单取消、本单退货。待办、通知现值都从这里读；通知只发站内 */
import { 查操作 } from "@/lib/pack-write/notice";
import { 读项目, 读人员 } from "@/lib/pack-read";
import type { 查库 } from "@/packs/finance/lib/board/cancel-pending";
import { 包库带原始 } from "@/lib/pack-db";
import { 看全部 } from "@/lib/team-scope";
import { 读组织 } from "@/lib/enterprise/org";
import { 能办, 指定人们 } from "@/lib/enterprise/finance-people";
import { notify } from "@/lib/enterprise/notify";
import { 通知文字打码 } from "@/lib/enterprise/notice-mask";
import { 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 默认异常类别id } from "@/lib/project/db";
import { 分段查 } from "@/lib/sql-chunk";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 财务收件 } from "@/packs/finance/lib/board/finance-send";
import { 平台待核取消SQL, 平台待确认退货SQL } from "@/packs/finance/lib/board/platform-rule.mjs";

const prisma = 包库带原始("财务");

// 用到时再读：和 ../db 有循环引用，模块加载时它可能还没就绪
const 取消类 = (): string[] => [默认异常类别id["纠纷取消"], 默认异常类别id["作废"]];
/** 订单已转成纠纷取消 / 作废：财务点「确认取消」的前提（platform-db 和待办共用这一处） */
export const 订单取消了 = (p: { result: string | null; exceptionCategoryId: string | null } | null | undefined): boolean =>
  p?.result === "异常状态" && 取消类().includes(p.exceptionCategoryId ?? "");

export const 平台单卡链 = (projectId: string) => `/projects/${projectId}#project-platform`;

/** 等财务确认取消的平台单（条件在 platform-rule.mjs）。给了 projectId 只看这一单 */
export async function 平台待核取消们(projectId?: string, tx?: 查库): Promise<string[]> {
  const 库 = tx ?? prisma;
  const 行们 = projectId === undefined
    ? await 库.$queryRawUnsafe<{ id: string }[]>(平台待核取消SQL)
    : await 库.$queryRawUnsafe<{ id: string }[]>(`${平台待核取消SQL} AND p."id" = ?`, projectId);
  return 行们.map((r) => r.id);
}

const 退货列 = { id: true, settleId: true, projectId: true, returnAmount: true, returnById: true, createdAt: true, settle: { select: { currency: true } } } as const;
const 待确认退货号们 = async () => (await prisma.$queryRawUnsafe<{ id: string }[]>(平台待确认退货SQL)).map((r) => r.id);

/** 等财务确认的退货：结算明细一行一条 */
export const 待确认退货们 = async () => 分段查(await 待确认退货号们(), (段) => prisma.entPlatformSettleItem.findMany({ where: { id: { in: 段 } }, select: 退货列 }));
/** 这一条还等不等确认；不等了回 null */
export const 读待确认退货 = async (id: string) =>
  (await 待确认退货号们()).includes(id) ? prisma.entPlatformSettleItem.findUnique({ where: { id }, select: 退货列 }) : null;

/** 这几单最近一次「填退货」是什么时候（明细行上不记时间，取操作记录） */
export async function 填退货时间(projectIds: string[]): Promise<Map<string, Date>> {
  const 行们 = await 分段查(projectIds, (段) => 查操作("财务", prisma, { where: { entity: "Project", action: "platform-return", entityId: { in: 段 } }, select: { entityId: true, at: true }, orderBy: { at: "asc" } }));
  return new Map(行们.map((x) => [x.entityId!, x.at]));
}

/** 取消核了、平台单标记撤了之后调：不用再确认了就标已读。从不抛 */
export async function 平台取消对一下(projectId: string): Promise<void> {
  if (!财务板块开着()) return;
  try {
    if ((await 看全部(() => 平台待核取消们(projectId))).length) return;
    await 标这些已读({ 前缀: [`plat-cancel:${projectId}:`] });
  } catch (e) {
    console.warn("[平台取消待办] 没对上：", e);
  }
}

/** 退货填了 / 改了 / 清了 / 确认了、批次作废之后调（事务外）：旧条标已读；刚填的数还等确认再发新条。从不抛 */
export async function 平台退货对一下(settleId: string, projectId: string, 发?: { byId: string; 现在: Date }): Promise<void> {
  if (!财务板块开着()) return;
  try {
    const it = await 看全部(() => prisma.entPlatformSettleItem.findUnique({
      where: { settleId_projectId: { settleId, projectId } }, select: { id: true, returnAmount: true, returnConfirmedAt: true, settle: { select: { status: true } } },
    }));
    if (!it) return;
    const 头 = `plat-return:${it.id}:`;
    const 等着 = it.returnAmount != null && !it.returnConfirmedAt && it.settle.status !== "已作废";
    if (!等着 || 发) await 标这些已读({ 前缀: [头] });
    if (!等着 || !发) return;
    const p = await 看全部(() => 读项目("财务").project.findUnique({ where: { id: projectId }, select: { name: true, deletedAt: true } }));
    if (!p || p.deletedAt) return;
    const org = await 读组织();
    // 财务自己填的不发（别的财务在待办里看得到）
    const 填的人 = await 读人员("财务").user.findUnique({ where: { id: 发.byId }, select: { id: true, role: true } });
    if (填的人 && 能办("财务", 填的人, org)) return;
    const 能办的 = 指定人们("财务", org).filter((id) => 能办("财务", { id, role: "" }, org));
    const 收 = await 财务收件(org, 能办的, projectId, 发.现在);
    await notify(收, { kind: "财务待办", title: 通知文字打码(`项目「${p.name}」填了退货，等财务确认`), link: 平台单卡链(projectId), key: `${头}${发.现在.getTime()}`, 不推飞书: true });
  } catch (e) {
    console.warn("[平台退货待办] 没做成：", e);
  }
}
