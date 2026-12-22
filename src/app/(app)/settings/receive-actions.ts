"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 不能当负责人 } from "@/lib/owners";
import { 正在切换视图, 视图只读错误 } from "@/lib/enterprise/view-as";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 付费项被拦话 } from "@/lib/enterprise/receive-tier";
import { 存停表设置, 加请假, 删请假, 设日例外, 能改停表, type 停表改 } from "@/lib/enterprise/stop-clock-settings";
import { 预览批量接收, 批量写接收, 批量项问题, 批量项名, type 批量项, type 批量预览, type 跳过的人 } from "@/lib/enterprise/receive-batch";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能改后台设置 } from "@/lib/enterprise/permissions";
import { 库忙错误 } from "@/lib/check-then-write";
import { 读月历, type 月历 } from "@/lib/enterprise/receive-calendar";

/**
 * 接收设置·付费档（T-0423，E-1414 / E-1416 选 A）：接收日历、单日点亮 / 点灭、请假起止、夜间 / 周末 / 节假日三个时段开关。
 * 上半只改自己的（E-1141 第 3 条）；系统管理员替人改只有文件末尾的批量开关一个口（T-0427，E-1240 回 四）；付费开关 receive-calendar 没开 = 拒，话见 receive-tier.ts；切换视图（只读）拦。
 * 「接收新线索」那一个开关仍走 actions.ts 的 改我的接收设置（标准版也有）。每次改留一条操作记录。
 */
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };

async function 门(): Promise<{ me: Awaited<ReturnType<typeof requireUser>> } | { error: string }> {
  const me = await requireUser();
  if (await 正在切换视图()) return { error: new 视图只读错误().message };
  if (!能改停表(me.id, me.id)) return { error: "只能改自己的接收设置" };
  if (await 不能当负责人(me.id)) return { error: "你的身份不接收新的线索，没有这一项设置" };
  return { me };
}
const 审 = (me: Awaited<ReturnType<typeof requireUser>>, 话: string, detail: object) =>
  recordAudit({ user: me, action: "update", entity: "User", entityId: me.id, summary: `改了自己的接收设置：${话}`, detail });

export async function 改我的接收时段(input: Pick<停表改, "夜间" | "周末" | "节假日" | "请假">): Promise<结果<{ 设置: Required<停表改> }>> {
  const g = await 门();
  if ("error" in g) return { ok: false, error: g.error };
  const 改: 停表改 = {};
  for (const k of ["夜间", "周末", "节假日", "请假"] as const) if (typeof input?.[k] === "boolean") 改[k] = input[k];
  if (!Object.keys(改).length) return { ok: false, error: "没有要改的" };
  const 拦 = 付费项被拦话(改);
  if (拦) return { ok: false, error: 拦 };
  const 出 = await 存停表设置(g.me.id, 改, 接收现在());
  await 审(g.me, Object.entries(改).map(([k, v]) => `${k}接收${v ? "开" : "关"}`).join("、"), { to: 改 });
  revalidatePath("/", "layout");
  return { ok: true, 设置: 出 };
}

export async function 加我的请假(起: string, 止: string): Promise<结果> {
  const g = await 门();
  if ("error" in g) return { ok: false, error: g.error };
  const 拦 = 付费项被拦话("日历");
  if (拦) return { ok: false, error: 拦 };
  const 错 = await 加请假(g.me.id, 起, 止, 接收现在());
  if (错) return { ok: false, error: 错 };
  await 审(g.me, `加了请假 ${起} 至 ${止}`, { 起, 止 });
  revalidatePath("/", "layout");
  return { ok: true };
}

export async function 删我的请假(id: string): Promise<结果> {
  const g = await 门();
  if ("error" in g) return { ok: false, error: g.error };
  const 拦 = 付费项被拦话("日历");
  if (拦) return { ok: false, error: 拦 };
  if (!(await 删请假(g.me.id, String(id ?? ""), 接收现在()))) return { ok: false, error: "没有这段请假" };
  await 审(g.me, "删了一段请假", { id });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** receive：true 点亮 / false 点灭 / null 清掉这一天的设置；只许周末和节假日（工作日请用请假） */
export async function 设我的日例外(日: string, receive: boolean | null): Promise<结果> {
  const g = await 门();
  if ("error" in g) return { ok: false, error: g.error };
  const 拦 = 付费项被拦话("日历");
  if (拦) return { ok: false, error: 拦 };
  if (receive !== null && typeof receive !== "boolean") return { ok: false, error: "参数不对" };
  const 错 = await 设日例外(g.me.id, String(日 ?? ""), receive, 接收现在());
  if (错) return { ok: false, error: 错 };
  await 审(g.me, `${日} ${receive === null ? "恢复默认" : receive ? "点亮" : "点灭"}`, { 日, receive });
  revalidatePath("/", "layout");
  return { ok: true };
}

/** 读一个月（只读，自己的）。付费关着 = 拒（界面本来就不画日历） */
export async function 读我的接收月历(月: string): Promise<结果<{ 历: 月历 }>> {
  const g = await 门();
  if ("error" in g) return { ok: false, error: g.error };
  const 拦 = 付费项被拦话("日历");
  if (拦) return { ok: false, error: 拦 };
  const 历 = await 读月历(g.me.id, String(月 ?? ""), 接收现在());
  return 历 ? { ok: true, 历 } : { ok: false, error: "月份格式不对" };
}

/** 批量开关的门（T-0427）：系统管理员（同成员与部门的其它批量）、没在切换视图、参数对、这一项此刻有用 */
async function 批量门(ids: unknown, 项: unknown, 开: unknown): Promise<{ me: Awaited<ReturnType<typeof requireUser>>; ids: string[]; 项: 批量项; 开: boolean } | { error: string }> {
  const me = await requireUser();
  if (await 正在切换视图()) return { error: new 视图只读错误().message };
  const org = await 权限组织();
  if (!org || !能改后台设置(me, org)) return { error: "只有系统管理员能批量改接收设置" };
  if ((项 !== "接收" && 项 !== "周末假日接收") || typeof 开 !== "boolean") return { error: "参数不对" };
  const 们 = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string" && !!x) : [];
  if (!们.length) return { error: "先勾选要改的人" };
  if (们.length > 500) return { error: "一次最多改 500 人" };
  const 拦 = await 批量项问题(项);
  return 拦 ? { error: 拦 } : { me, ids: 们, 项, 开 };
}
/** 只读：改几个、跳过谁和原因、关完哪条线没人接 */
export async function 预览批量改接收(ids: string[], 项: 批量项, 开: boolean): Promise<结果<批量预览>> {
  const g = await 批量门(ids, 项, 开);
  if ("error" in g) return { ok: false, error: g.error };
  return { ok: true, ...(await 预览批量接收(g.me.id, g.ids, g.项, g.开)) };
}
/** 逐个重新核身份、一个事务写完；每人一条操作记录（同一批带同一个批次号）。不通知本人：本人自己拨、单个改都没有通知 */
export async function 批量改接收(ids: string[], 项: 批量项, 开: boolean): Promise<结果<{ 改了: number; 跳过: 跳过的人[] }>> {
  const g = await 批量门(ids, 项, 开);
  if ("error" in g) return { ok: false, error: g.error };
  let 出: Awaited<ReturnType<typeof 批量写接收>>;
  try { 出 = await 批量写接收(g.me.id, g.ids, g.项, g.开, 接收现在()); } catch (e) {
    if (e instanceof 库忙错误) return { ok: false, error: e.message };
    throw e;
  }
  const 批次 = crypto.randomUUID();
  const 说 = (v: boolean | null) => (v === null ? "周末和节假日不一样" : v ? "开" : "关");
  for (const p of 出.改了) {
    await recordAudit({
      user: g.me, action: "update", entity: "User", entityId: p.id,
      summary: `批量改接收设置：${p.name} 的「${批量项名[g.项]}」${说(p.原)} → ${说(g.开)}（这一批共 ${出.改了.length} 人）`,
      detail: { 批量: true, 批次, 项: g.项, from: p.原, to: g.开 },
    });
  }
  if (出.改了.length) revalidatePath("/", "layout");
  return { ok: true, 改了: 出.改了.length, 跳过: 出.跳过 };
}
