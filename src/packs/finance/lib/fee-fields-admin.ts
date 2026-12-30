/**
 * 设置：可开票算法 + 自定义费用字段的写操作（1217A-187，只有能改组织设置的人，同 能改后台设置；财务管理关着一律拒）。
 * 每次写都在同一事务里留一条操作日志（entity Setting，entityId feeAlgo / feeField:<id>），日志没写上整笔回滚。
 * 字段只停用、不删（历史值照旧能看，停用后能再启用）；可填角色必选，不选存不了；只认业务角色 key。
 */
import { 查完再写 } from "@/lib/check-then-write";
import { invalidateSettingsCache } from "@/lib/settings";
import { 权限组织 } from "@/lib/enterprise/org";
import { 视图写拦 } from "@/lib/enterprise/view-as";
import { 能改后台设置, type 谁 } from "@/lib/enterprise/permissions";
import { 业务角色, 角色名 } from "@/lib/sync/dept-policy";
import { 结算开着 } from "@/lib/project/settle-switch";
import { 算法设置键, 规整算法设置, 默认算法设置, 可填角色键们, 费用不可填角色, 财务名单键, type 算法设置 } from "@/packs/finance/lib/fee-algo";
import { 停用影响 } from "@/packs/finance/lib/fee-impact";
import { 费用项启用补固定 } from "@/packs/finance/lib/commission-formula-autofix";

export const 字段名上限 = 20;
export const 关着话 = "财务管理还没开，不能设置可开票算法";
export const 没权限话 = "只有能改组织设置的人才能改可开票算法和费用字段";
export const 角色必选话 = "请选择至少一个可填人员角色";
export const 只读角色话 = "管理员、销售教练是只读角色，不能填费用；请换成别的角色或「财务名单」";
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };
type 操作人 = 谁 & { name: string };

async function 先判(me: 操作人): Promise<string | null> {
  if (!结算开着()) return 关着话;
  await 视图写拦("Setting.feeAlgo");
  return 能改后台设置(me, await 权限组织()) ? null : 没权限话;
}
const 认角色 = (v: unknown): string[] | null => {
  if (!Array.isArray(v)) return null;
  const 们 = [...new Set(v)];
  return 们.every((x): x is string => typeof x === "string" && (业务角色 as readonly string[]).includes(x)) ? 们 : null;
};
/** 可填角色：业务角色去掉两个只读角色，再加「财务名单」 */
const 认可填 = (v: unknown): string[] | null => {
  const 们 = Array.isArray(v) ? [...new Set(v)] : null;
  return 们 && 们.every((x): x is string => typeof x === "string" && 可填角色键们.includes(x)) ? 们 : null;
};
const 角色字 = (r: readonly string[]) => r.map((k) => (k === 财务名单键 ? "财务名单" : 角色名[k as keyof typeof 角色名] ?? k)).join("、") || "—";

/** 「可开票金额按」合同金额 / 算法 + 勾的成本项（居间费、其他费用、自定义字段 id） */
export async function 存算法设置(me: 操作人, 入: unknown, 现在: Date = new Date()): Promise<结果<{ 变了: boolean }>> {
  const 拒 = await 先判(me);
  if (拒) return { ok: false, error: 拒 };
  const o = (入 && typeof 入 === "object" ? 入 : {}) as Record<string, unknown>;
  if (o.模式 !== "合同金额" && o.模式 !== "算法") return { ok: false, error: "请选择可开票金额按合同金额还是按算法" };
  if (!Array.isArray(o.勾的字段) || o.勾的字段.some((x) => typeof x !== "string")) return { ok: false, error: "勾的费用字段不对" };
  const 新 = 规整算法设置(o);
  return 查完再写(async (tx) => {
    const 在 = new Set((await tx.entCustomFeeField.findMany({ select: { id: true } })).map((f) => f.id));
    if (新.勾的字段.some((id) => !在.has(id))) return { ok: false as const, error: "勾的费用字段已经不在了，刷新看看" };
    const 行 = await tx.setting.findUnique({ where: { key: 算法设置键 } });
    let 旧: 算法设置 = 默认算法设置;
    try { if (行) 旧 = 规整算法设置(JSON.parse(行.value)); } catch { /* 坏了当默认 */ }
    if (JSON.stringify(旧) === JSON.stringify(新) && 行) return { ok: true as const, 变了: false };
    const raw = JSON.stringify(新);
    await tx.setting.upsert({ where: { key: 算法设置键 }, update: { value: raw }, create: { key: 算法设置键, value: raw } });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "update", entity: "Setting", entityId: 算法设置键, at: 现在, summary: `可开票金额按「${新.模式}」算${新.模式 === "算法" ? `（减：${[新.居间费 ? "居间费" : "", 新.其他费用 ? "其他费用" : "", 新.勾的字段.length ? `自定义费用字段 ${新.勾的字段.length} 个` : ""].filter(Boolean).join("、") || "无"}）` : ""}`, detail: JSON.stringify({ 改前: 旧, 改后: 新 }) } });
    invalidateSettingsCache();
    return { ok: true as const, 变了: true };
  });
}

type 字段入 = { name?: unknown; fillRoles?: unknown; viewRoles?: unknown };
function 认字段入(入: 字段入, 新建: boolean): { ok: true; name?: string; fill?: string[]; view?: string[] | null } | { ok: false; error: string } {
  const 出: { name?: string; fill?: string[]; view?: string[] | null } = {};
  if (新建 || 入.name !== undefined) {
    const n = typeof 入.name === "string" ? 入.name.trim() : "";
    if (!n) return { ok: false, error: "请填费用字段的名称" };
    if ([...n].length > 字段名上限) return { ok: false, error: `名称最多 ${字段名上限} 个字` };
    if (n === "居间费" || n === "其他费用") return { ok: false, error: "和系统字段重名了，换一个名称" };
    出.name = n;
  }
  if (新建 || 入.fillRoles !== undefined) {
    if (Array.isArray(入.fillRoles) && 入.fillRoles.some((k) => typeof k === "string" && 费用不可填角色.includes(k))) return { ok: false, error: 只读角色话 };
    const r = 认可填(入.fillRoles);
    if (!r || !r.length) return { ok: false, error: 角色必选话 };
    出.fill = r;
  }
  if (入.viewRoles !== undefined) {
    if (入.viewRoles === null) 出.view = null;
    else { const v = 认角色(入.viewRoles); if (!v || !v.length) return { ok: false, error: "谁能看要么跟项目金额可见范围一样，要么至少选一个角色" }; 出.view = v; }
  }
  return { ok: true, ...出 };
}

/** 新增自定义费用字段：排在最后；谁能看不传 = 同项目金额可见范围 */
export async function 加费用字段(me: 操作人, 入: 字段入, 现在: Date = new Date()): Promise<结果<{ id: string }>> {
  const 拒 = await 先判(me);
  if (拒) return { ok: false, error: 拒 };
  const 认 = 认字段入(入, true);
  if (!认.ok) return 认;
  return 查完再写(async (tx) => {
    const 全 = await tx.entCustomFeeField.findMany({ select: { name: true, sortOrder: true } });
    if (全.some((f) => f.name === 认.name)) return { ok: false as const, error: "已经有同名的费用字段了" };
    const f = await tx.entCustomFeeField.create({ data: { name: 认.name!, sortOrder: 全.reduce((m, x) => Math.max(m, x.sortOrder), 0) + 1, fillRoles: JSON.stringify(认.fill), viewRoles: 认.view ? JSON.stringify(认.view) : null } });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "create", entity: "Setting", entityId: `feeField:${f.id}`, at: 现在, summary: `新增费用字段「${f.name}」（可填：${角色字(认.fill!)}）`, detail: JSON.stringify({ name: f.name, fillRoles: 认.fill, viewRoles: 认.view ?? null }) } });
    return { ok: true as const, id: f.id };
  });
}

/** 改名 / 改可填角色 / 改谁能看（viewRoles 传 null = 回到同项目金额可见范围） */
export async function 改费用字段(me: 操作人, id: string, 入: 字段入, 现在: Date = new Date()): Promise<结果> {
  const 拒 = await 先判(me);
  if (拒) return { ok: false, error: 拒 };
  const 认 = 认字段入(入, false);
  if (!认.ok) return 认;
  return 查完再写(async (tx) => {
    const 旧 = await tx.entCustomFeeField.findUnique({ where: { id: String(id ?? "") } });
    if (!旧) return { ok: false as const, error: "这个费用字段已经不在了，刷新看看" };
    if (认.name && 认.name !== 旧.name && (await tx.entCustomFeeField.count({ where: { name: 认.name, id: { not: 旧.id } } }))) return { ok: false as const, error: "已经有同名的费用字段了" };
    const data = { ...(认.name ? { name: 认.name } : {}), ...(认.fill ? { fillRoles: JSON.stringify(认.fill) } : {}), ...(认.view !== undefined ? { viewRoles: 认.view ? JSON.stringify(认.view) : null } : {}) };
    await tx.entCustomFeeField.update({ where: { id: 旧.id }, data });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "update", entity: "Setting", entityId: `feeField:${旧.id}`, at: 现在, summary: `修改费用字段「${旧.name}」${认.name && 认.name !== 旧.name ? `（改名为「${认.name}」）` : ""}`, detail: JSON.stringify({ 改前: { name: 旧.name, fillRoles: 旧.fillRoles, viewRoles: 旧.viewRoles }, 改后: data }) } });
    return { ok: true as const };
  });
}

/** 停用 / 再启用：停用后不减、不能填、新的看不到入口；历史值和日志照旧在 */
export async function 停启费用字段(me: 操作人, id: string, 启用: boolean, 现在: Date = new Date()): Promise<结果<{ 影响项目数?: number }>> {
  const 拒 = await 先判(me);
  if (拒) return { ok: false, error: 拒 };
  return 查完再写(async (tx) => {
    const 旧 = await tx.entCustomFeeField.findUnique({ where: { id: String(id ?? "") } });
    if (!旧) return { ok: false as const, error: "这个费用字段已经不在了，刷新看看" };
    if (旧.enabled === 启用) return { ok: true as const };
    // 停用 / 再启用同一个口径：设置里勾着这个字段才有影响（停用 = 不再减；再启用 = 又减上），个数和设置页先问的那个数同一个函数（238 甲 4）
    const 影响 = (await 停用影响(旧.id, tx)).影响;
    await tx.entCustomFeeField.update({ where: { id: 旧.id }, data: { enabled: 启用 } });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "update", entity: "Setting", entityId: `feeField:${旧.id}`, at: 现在, summary: `${启用 ? "启用" : "停用"}费用字段「${旧.name}」${影响 ? `（会改变 ${影响} 个项目的可开票金额）` : ""}`, detail: JSON.stringify({ enabled: 启用, 影响项目数: 影响 }) } });
    if (启用) await 费用项启用补固定(tx, me, 旧.id, 现在);
    return { ok: true as const, 影响项目数: 影响 };
  });
}

/** 排序：传全部字段 id 按新顺序 */
export async function 排序费用字段(me: 操作人, 顺序: unknown, 现在: Date = new Date()): Promise<结果> {
  const 拒 = await 先判(me);
  if (拒) return { ok: false, error: 拒 };
  if (!Array.isArray(顺序) || 顺序.some((x) => typeof x !== "string")) return { ok: false, error: "排序不对" };
  return 查完再写(async (tx) => {
    const 全 = await tx.entCustomFeeField.findMany({ select: { id: true } });
    if (全.length !== 顺序.length || new Set(顺序).size !== 顺序.length || 全.some((f) => !顺序.includes(f.id))) return { ok: false as const, error: "费用字段刚被改过，刷新看看再排" };
    for (const [i, id] of (顺序 as string[]).entries()) await tx.entCustomFeeField.update({ where: { id }, data: { sortOrder: i + 1 } });
    await tx.auditLog.create({ data: { userId: me.id, userName: me.name, action: "update", entity: "Setting", entityId: "feeField:order", at: 现在, summary: "调整了费用字段的顺序", detail: JSON.stringify({ 顺序 }) } });
    return { ok: true as const };
  });
}
