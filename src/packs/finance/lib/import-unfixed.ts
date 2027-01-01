/**
 * 「导入改过、结算已确认、提成还没固定」的单（T-0826）：批量导入页和核对表导入结果都只问这里，每次现查、不分批次。
 * 导入不替人固定。看不到这单提成的人不列、数里也不算；不写金额和费用名。
 * 不列：经导入进订单的单（不计提成）、线下已发过提成和提成待判定的单——叫人撤销重确认也固定不了。
 * 同一套名单和原因，改完提成公式也用（T-1517，某人没固定）：只看这个人当负责人的单。
 */
import { 查批们, 查导入行们 } from "@/lib/pack-write/import-batch";
import { 读项目 } from "@/lib/pack-read";
import { 包库 } from "@/lib/pack-db";
import { 分段查 } from "@/lib/sql-chunk";
import type { Prisma } from "@/generated/prisma";
import { 项目不在公海 } from "@/lib/project-core/pool-cond";
import { 读组织 } from "@/lib/enterprise/org";
import { 是系统管理员 } from "@/lib/enterprise/permissions";
import { 钱表收到项目 } from "@/packs/finance/lib/agent/commission-unfixed";
import { 导入单不计的 } from "@/packs/finance/lib/commission-import-skip";
import { 结算状态值 } from "@/lib/project/order-amount";
import { 看全部 } from "@/lib/team-scope";
import { 算固定 } from "@/packs/finance/lib/commission-db";
import { 确认汇率门 } from "@/packs/finance/lib/order-fx-db";
import { 预告只看得到 } from "@/packs/finance/lib/settle-confirm-preview";
import { 没固定的原因 } from "@/packs/finance/lib/settle-unfixed";
import { 没固定原因, 订单底价谁填话 } from "@/lib/project-core/settle-words";
import { 结算开着 } from "@/lib/project-core/settle-switch";

const prisma = 包库("财务");

export type 没固定名单 = { 共: number; /** 最多先列 名单先列 条 */ 们: { 编号: string; 项目: string; 原因: string }[] };
export const 名单先列 = 20;
/** 一个人名下的一次列全（T-1517）：那一句只在存公式那一下出，没有第二次机会补上后面的；再多才截 */
const 一人最多列 = 200;
const 开头话 = "导入改过这一单，提成还没固定。";
/** 撤销结算确认只有系统管理员能点：这句按看的人写（能进这里的只有系统管理员和财务名单里的人，入口判） */
const 重确认话 = (管理员: boolean) => "请核对金额和费用，" + (管理员 ? "再到项目页撤销确认，由财务重新确认" : "没问题请系统管理员撤销确认，再由你重新确认");
/** 现成原因里没写谁能补的，这里接上 */
const 谁能补 = (因: string) =>
  因 === 没固定原因.没底价 ? `${因}（${订单底价谁填话}）`
    : 因 === 没固定原因.待配比例 ? `${因}（请总管理或财务在设置里配）`
      : 因 === 没固定原因.币种对不上 ? `${因}（负责人本人填的由本人改）` : 因;

/** 名单摆在导入批次页，那里没有录汇率的地方，不能用项目页那句「在这里手动录」 */
export const 缺汇率话 = "缺结算币种的赢单日汇率，请到项目页录汇率和原因，别的数都齐时录上会自动固定提成";
/** 照现在的数重确认就能固定（和确认结算同一个算固定）才叫人撤销确认；否则写卡在哪。只看得到 = 按看的人遮，同确认结算 */
async function 那句(开头: string, projectId: string, 管理员: boolean, 只看得到: ReadonlySet<string> | undefined): Promise<string> {
  return 看全部(async () => {
    const p = await 读项目("财务").project.findUniqueOrThrow({ where: { id: projectId }, select: { id: true, result: true, ownerId: true, currency: true, settleCurrency: true, commissionOfflineSettledAt: true, commissionOfflinePendingAt: true } });
    const 汇率错 = await 确认汇率门(prisma, p.id, p.settleCurrency);
    if (汇率错) return 开头 + 缺汇率话;
    const r = await 算固定(包库("财务"), p.id, undefined, undefined, undefined, true);
    if ("数据" in r) return 开头 + 重确认话(管理员);
    return 开头 + 谁能补((await 没固定的原因(包库("财务"), p, false, false, 只看得到)) ?? r.因);
  });
}

/** 没撤回的导入改过的单。整批撤回的行标「撤了」，自然不算 */
async function 导入改过的(): Promise<string[]> {
  const 行们 = await 查导入行们("财务", prisma, {
    where: { AND: [{ OR: [{ undo: null }, { undo: { not: "撤了" } }] }, { OR: [{ entity: "opportunity" }, { batch: { kind: "recon" } }] }] },
    select: { targetId: true, externalId: true, batchId: true, batch: { select: { kind: true } } },
  });
  const 单 = new Set<string>(), 核对行 = new Map<string, number[]>();
  for (const r of 行们) {
    if (r.batch.kind !== "recon") 单.add(r.targetId);
    else (核对行.get(r.batchId) ?? 核对行.set(r.batchId, []).get(r.batchId)!).push(Number(r.externalId));
  }
  // 核对表的行记的是钱表行编号，单号在那一批的步骤单里
  for (const b of await 分段查([...核对行.keys()], (段) => 查批们("财务", prisma, { where: { id: { in: 段 } }, select: { id: true, plan: true } }))) {
    const 步们 = b.plan ? (JSON.parse(b.plan) as { 单?: string }[]) : [];
    for (const i of 核对行.get(b.id)!) { const id = 步们[i]?.单; if (id) 单.add(id); }
  }
  return [...单];
}

/** 已确认结算、提成还没固定、撤销重确认或补数能固定上的那些单 */
const 没固定条件: Prisma.ProjectWhereInput = {
  phase: "订单", settleStatus: 结算状态值.已确认, deletedAt: null, commissionOfflineSettledAt: null, commissionOfflinePendingAt: null,
  AND: [{ OR: [{ result: null }, { result: { notIn: ["异常状态", "丢单"] } }] }, { OR: [{ entCommission: { is: null } }, { entCommission: { is: { fixedAt: null } } }] }],
};
const 选列 = { id: true, name: true, updatedAt: true } as const;

/** 按看的人收：看不到提成的不列不数、导入单不计提的不列；最近改的在前，最多写 最多 条原因。null = 没有要列的 */
async function 摆名单(me: Parameters<typeof 是系统管理员>[0], 单: { id: string; name: string; updatedAt: Date }[], 开头: string, 最多 = 名单先列): Promise<没固定名单 | null> {
  if (!单.length) return null;
  const 能看 = new Set((await 钱表收到项目(me.id, true)).看得到提成);
  const 看得到的 = 单.filter((p) => 能看.has(p.id));
  const 不计 = await 导入单不计的(包库("财务"), 看得到的.map((p) => p.id));
  const 列 = 看得到的.filter((p) => !不计.has(p.id));
  if (!列.length) return null;
  列.sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime() || a.id.localeCompare(b.id));
  const 管理员 = 是系统管理员(me, await 读组织()), 只看得到 = await 预告只看得到(me);
  const 们: 没固定名单["们"] = [];
  for (const p of 列.slice(0, 最多)) 们.push({ 编号: p.id, 项目: p.name, 原因: await 那句(开头, p.id, 管理员, 只看得到) });
  return { 共: 列.length, 们 };
}

/** null = 没有要列的（财务管理关着也不列；「每人选结算口径」开没开都列） */
export async function 导入后没固定(me: Parameters<typeof 是系统管理员>[0]): Promise<没固定名单 | null> {
  if (!结算开着()) return null;
  const 单 = await 分段查(await 导入改过的(), (段) => 读项目("财务").project.findMany({ where: { id: { in: 段 }, ...没固定条件 }, select: 选列 }));
  return 摆名单(me, 单, 开头话);
}

/** 这个人当负责人（提成公式只管他名下）还没固定的单；一单一行，多人分成不重复数。谁能调由入口判 */
export async function 某人没固定(me: Parameters<typeof 是系统管理员>[0], userId: string): Promise<没固定名单 | null> {
  if (!结算开着()) return null;
  const 单 = await 读项目("财务").project.findMany({ where: { ownerId: userId, ...没固定条件, AND: [没固定条件.AND, 项目不在公海].flat() as Prisma.ProjectWhereInput[] }, select: 选列 });
  return 摆名单(me, 单, "", 一人最多列);
}
