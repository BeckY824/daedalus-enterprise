"use server";

/**
 * 企业版提成的写（2026-10-26，迁移 051）：项目底价、组长分配、提成比例 A / B（三套 + 按人单设 10-28）、总管理员更正已固定提成（10-27）。
 * 项目模式没开、不是企业版：每个动作直接拦，一行不写、不记操作记录。
 * 读写和谁能改在 packs/finance/lib/commission-db.ts、算法在 packs/finance/lib/commission.ts，这里只管登录、开关、操作记录和刷新
 */
import { 读人员 } from "@/lib/pack-read";
import { revalidatePath } from "next/cache";
import { 包库 } from "@/lib/pack-db";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不在了 } from "@/lib/not-there";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { 看全部 } from "@/lib/team-scope";
import { 存项目底价 as 存底价, 存提成分配 as 存分配, 改提成比例 as 改比例, 改按人提成比例 as 改按人, 更正实际提成 as 更正 } from "@/packs/finance/lib/commission-db";
import { 提醒改了分配, 提醒更正了合计 } from "@/packs/finance/lib/commission-split-tell";
import { 结算开着 } from "@/lib/project-core/settle-switch";
import { 底价名 } from "@/lib/project-core/settle-names";
import { 填底价后推进 } from "@/lib/project/auto-advance";
import { 核对算式 } from "@/lib/money-formula";
import { 档一样, 分档话, type 分配, type 三套提成提交, type 按人提成提交, type 单设比例 } from "@/packs/finance/lib/commission";
import { 包停了, 包没装, 停用话 } from "@/lib/packs-off";
import { 项目模式没开提示 } from "@/lib/business-tab-name";

const prisma = 包库("财务");

const 没开 = { ok: false as const, error: 项目模式没开提示 };
const 不是企业版 = { ok: false as const, error: "提成是企业版的功能" };

async function 开着(): Promise<boolean> {
  return (await getBusiness()).projectMode === true;
}

function 刷新项目(projectId: string, customerId?: string) {
  revalidatePath("/projects");
  revalidatePath(`/projects/${projectId}`);
  if (customerId) revalidatePath(`/customers/${customerId}`);
}

const 钱 = (n: number | null | undefined) => (n == null ? "空" : String(n));

/** 项目负责人填、改、清项目底价（只有负责人，用户 10-26 定）；「财务管理」开着的订单阶段由财务补（叫结算底价）。返回 固定了 = 这次写入当场固定了提成（界面按它说话，不乱说「提成已固定」）。按币种 = 填的人看到的币种（补填框、提成卡都传），和要记的不一样就拒 */
export async function 存项目底价(projectId: string, 底价: number | null, 看到的?: { 结算币种: string | null; 底价: number | null; 底价币种: string | null } | null, 算式?: string | null, 按币种?: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    // 1218A T-0507：数是按算式算的，服务端再算一遍；对不上拒。原式只进操作日志的明细（摘要里已有底价数，不再多露）
    const 核 = 核对算式(算式, 底价, "底价", 1e12);
    if ("话" in 核) return { ok: false as const, error: 核.话 };
    const r = await 存底价(me, projectId, 底价, new Date(), 看到的 ?? null, 按币种); // 没传 = 对不上：开着且订单阶段按拒（不传 undefined，undefined 在 db 层是「不查」，只给脚本用）
    if (r.ok && r.变了) {
      await recordAudit({
        user: me, action: "update", entity: "EntCommission", entityId: projectId,
        summary: `项目「${r.name ?? ""}」的${底价名(结算开着(), !!r.订单底价)}：${钱(r.前)} → ${钱(r.后)}${r.固定了 ? "（已在订单阶段，实际提成按现在的比例固定）" : ""}`,
        detail: { 项目底价: { 前: r.前 ?? null, 后: r.后 ?? null }, 固定了: !!r.固定了, ...(核.原式 ? { 算式: 核.原式 } : {}) },
      });
      刷新项目(projectId, r.customerId);
    }
    if (!r.ok) return r;
    // 节点必填配了「底价」：填上就齐了的照别的必填一样推一格（T-0610）
    const 推 = r.变了 && r.后 != null ? await 填底价后推进(me, projectId) : {};
    return { ok: true as const, 变了: r.变了, 固定了: !!r.固定了, ...推 };
  } catch (e) { return 不在了(e); }
}

/** 总管理员更正已固定的实际提成：新金额 + 原因，操作记录留前后值 */
export async function 更正实际提成(projectId: string, 金额: number | null, 原因: string) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    const r = await 更正(me, projectId, 金额, 原因);
    if (r.ok && r.变了) {
      await recordAudit({
        user: me, action: "update", entity: "EntCommission", entityId: projectId,
        summary: `项目「${r.name ?? ""}」更正实际提成：${钱(r.前)} → ${钱(r.后)}，原因：${r.原因 ?? ""}`,
        detail: { 实际提成: { 前: r.前 ?? null, 后: r.后 ?? null }, 原因: r.原因 ?? "" },
      });
      刷新项目(projectId, r.customerId);
      if (r.固定的) await 提醒更正了合计(me.id, projectId, r.固定的);
    }
    return r.ok ? { ok: true as const, 变了: r.变了 } : r;
  } catch (e) { return 不在了(e); }
}

/** 组长 / 管理员改提成分配（组员 id → 百分数；合计 ≤ 100%，剩下的归组长） */
export async function 存提成分配(projectId: string, 分: 分配) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    const r = await 存分配(me, projectId, 分);
    if (r.ok && r.变了) {
      const 后 = r.后 ?? {};
      const ids = [...new Set([...Object.keys(后), ...Object.keys(r.前 ?? {})])];
      const 名 = new Map((await 看全部(() => 读人员("财务").user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
      const 给出去 = Object.values(后).reduce((a, v) => a + Math.round(v * 100), 0) / 100;
      const 说 = [...Object.entries(后).map(([uid, v]) => `${名.get(uid) ?? "已不在的成员"} ${v}%`), `项目负责人 ${Math.round((100 - 给出去) * 100) / 100}%`].join("，");
      await recordAudit({
        user: me, action: "update", entity: "EntCommission", entityId: projectId,
        summary: `项目「${r.name ?? ""}」的提成分配：${说}`,
        detail: { 前: r.前 ?? {}, 后 },
      });
      if (r.固定的) await 提醒改了分配(me.id, projectId, r.固定的);
      刷新项目(projectId, r.customerId);
    }
    return r.ok ? { ok: true as const, 变了: r.变了 } : r;
  } catch (e) { return 不在了(e); }
}

/** 老板 / 总管理员改提成比例 A（底价）、B（溢价），百分数；内贸 / 外贸 / 不限只交改过的格，没交的不动（T-0749） */
export async function 改提成比例(input: 三套提成提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    const r = await 改比例(me, input);
    if (r.ok && r.变了) {
      await recordAudit({
        user: me, action: "update", entity: "Setting", entityId: "entCommissionRates",
        summary: `提成比例：${r.改了.map((k) => `${k} ${([["底价比例", "底价"], ["溢价比例", "溢价"]] as const).filter(([格]) => r.前[k][格] !== r.后[k][格]).map(([格, 叫]) => `${叫} ${r.前[k][格]}% → ${r.后[k][格]}%`).join("，")}`).join("；")}`,
        detail: { 前: r.前, 后: r.后 },
      });
      revalidatePath("/settings");
      revalidatePath("/projects", "layout");
    }
    return r.ok ? { ok: true as const, 变了: r.变了 } : r;
  } catch (e) { return 不在了(e); }
}

/** 按人比例的操作记录只写真变的那几项（T-0745） */
const 单设项 = [["底价比例", "底价", "跟业务线"], ["溢价比例", "溢价", "跟业务线"], ["口径", "结算口径", "底价"], ["结算金额比例", "结算金额比例", "待配"]] as const;
type 前后 = { 前: 单设比例 | null; 后: 单设比例 | null };
/** 改前或改后有一边是溢价分档（T-0698）：溢价那一项前后都写整张表 */
const 带分档 = (x: 前后) => [x.前, x.后].some((y) => y?.溢价分档 || y?.溢价分档坏);
const 溢价变了 = (x: 前后) => x.前?.溢价比例 !== x.后?.溢价比例 || !!x.前?.溢价分档坏 !== !!x.后?.溢价分档坏 || !档一样(x.前?.溢价分档, x.后?.溢价分档);
const 溢价话 = (x: 单设比例 | null) => (x?.溢价分档坏 ? "分档认不出" : x?.溢价分档 ? 分档话(x.溢价分档) : x?.溢价比例 == null ? "跟业务线" : `${x.溢价比例}%`);
const 变了的项 = (x: 前后) => 单设项.filter(([k]) => (k === "溢价比例" ? 溢价变了(x) : x.前?.[k] !== x.后?.[k]));
const 单设话 = (x: 单设比例 | null, [k, , 空话]: (typeof 单设项)[number]) => (k === "溢价比例" ? 溢价话(x) : x?.[k] == null ? 空话 : k === "口径" ? x[k] : `${x[k]}%`);
const 只取 = (x: 单设比例 | null, 项: ReturnType<typeof 变了的项>, 分档: boolean) => ({
  ...Object.fromEntries(项.map(([k]) => [k, x?.[k] ?? null])),
  ...(分档 && 项.some(([k]) => k === "溢价比例") ? { 溢价分档: x?.溢价分档坏 ? "认不出" : x?.溢价分档 ?? null } : {}),
});

/** 老板 / 总管理员按人单设 A / B（10-28）：交改了的那几个人、改了的那几项，没交的项不动，null = 跟业务线；每改一个人在操作记录里写变了的项的前后 */
export async function 改按人提成比例(input: 按人提成提交) {
  if (包没装("财务")) return { ok: false as const, error: "这个版本没有开通财务" };
  if (包停了("财务")) return { ok: false as const, error: 停用话("财务") };
  try {
    const me = await requireUser();
    if (!(await 开着())) return 没开;
    if (!有规矩("财务")) return 不是企业版;
    const r = await 改按人(me, input ?? {});
    if (r.ok && r.变了) {
      const 名 = new Map((await 看全部(() => 读人员("财务").user.findMany({ where: { id: { in: r.改了.map((x) => x.userId) } }, select: { id: true, name: true } }))).map((u) => [u.id, u.name]));
      await recordAudit({
        user: me, action: "update", entity: "Setting", entityId: "entCommissionRatesByUser",
        summary: `按人提成比例：${r.改了.map((x) => `${名.get(x.userId) ?? "已不在的成员"} ${变了的项(x).map((项) => `${项[1]} ${单设话(x.前, 项)} → ${单设话(x.后, 项)}`).join("，")}`).join("；")}${r.补固定.length ? `；顺带给 ${new Set(r.补固定.map((x) => x.userId)).size} 位补固定了名下待配比例的项目，共补固定 ${r.补固定.length} 个` : ""}`,
        detail: { 改了: r.改了.map((x) => ({ userId: x.userId, 前: 只取(x.前, 变了的项(x), 带分档(x)), 后: 只取(x.后, 变了的项(x), 带分档(x)) })), ...(r.补固定.length ? { 补固定: r.补固定 } : {}) },
      });
      revalidatePath("/settings");
      revalidatePath("/projects", "layout");
    }
    return r.ok ? { ok: true as const, 变了: r.变了 } : r;
  } catch (e) { return 不在了(e); }
}
