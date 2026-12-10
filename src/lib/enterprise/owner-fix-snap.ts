/**
 * E-1157 回滚快照（owner-fix-e1157.ts 用）：落库一整批在同一个事务里，写之前先把涉及客户（及其名下全部项目）在「会被写到的表」里的行拍下来，
 * 事务内写完再拍一次，两次一比 = 增 / 删 / 改；回滚按这份还原（删掉新增的行、补回被删的行、把改过的行改回旧值），
 * 只动这次写过的行，之后别人新加的行不碰。AuditLog 不在其中（操作留痕保留；回滚另写一行）。
 * 表的清单靠 tests/ent-e1157-owner-fix.test.ts 的逐表比对守着：凡是带 projectId / customerId 的表，apply → rollback 后必须与 apply 前一致。
 */
import { Prisma } from "@/generated/prisma";
import type { prisma as 全局库 } from "@/lib/prisma";
import { 分片, 分段查 } from "@/lib/sql-chunk";

type 库 = Prisma.TransactionClient | typeof 全局库;
export type 行 = Record<string, unknown>;
export type 表快照 = Record<string, 行[]>;
export type 改动 = { 增: Record<string, string[]>; 删: Record<string, string[]>; 改: Record<string, string[]> };

/** 会被落库写到（或被它调的收口函数写到）的表；Project / Customer 另有口径，见 拍表 */
export const 要拍的表 = [
  "Project", "Customer", "CustomerPool", "CustomerClaim", "CustomerOwnerLog", "ProjectNodeLog", "ProjectMember", "Task", "FollowPlan",
  "EntBlocker", "EntRequiredBlock", "EntLeadVerify", "EntLeadVerifyLog", "EntLeadAssign", "EntLeadGiveUp", "EntLeadMakeup",
  "EntCoachTopic", "EntCoachRecording", "EntCustomerStateLog", "EntCustomerClock", "EntCustomerStartShift",
  "EntFollowUpMeta", "EntFollowUpMark", "EntProjectCold", "EntReplyOverdue", "EntRepeatTodo", "EntTransferObjection",
] as const;

const 模型们 = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const 主键 = (模: string): string => {
  const f = 模型们.get(模)?.fields.find((x) => x.isId);
  if (!f) throw new Error(`${模} 没有单列主键`);
  return f.name;
};
const 委托 = (db: 库, 模: string) => (db as unknown as Record<string, { findMany: (a: unknown) => Promise<行[]>; deleteMany: (a: unknown) => Promise<unknown>; create: (a: unknown) => Promise<unknown>; update: (a: unknown) => Promise<unknown>; upsert: (a: unknown) => Promise<unknown> }>)[模.charAt(0).toLowerCase() + 模.slice(1)];
const 转平 = (rows: 行[]): 行[] => JSON.parse(JSON.stringify(rows, (_k, v) => (typeof v === "bigint" ? `${v}n` : v)));

/** 这个模型按哪几列圈范围（列名 + 对应 id 集合）：Project 按 customerId、Customer 按 id、其余按有的 projectId / customerId */
function 圈们(模: string, 项目ids: string[], 客户ids: string[]): { 列: string; ids: string[] }[] {
  if (模 === "Customer") return [{ 列: "id", ids: 客户ids }];
  if (模 === "Project") return [{ 列: "customerId", ids: 客户ids }];
  const 列 = new Set((模型们.get(模)?.fields ?? []).map((f) => f.name));
  const 出: { 列: string; ids: string[] }[] = [];
  if (列.has("projectId")) 出.push({ 列: "projectId", ids: 项目ids });
  if (列.has("customerId")) 出.push({ 列: "customerId", ids: 客户ids });
  return 出;
}

export async function 拍表(db: 库, 客户ids: string[], 表们: readonly string[] = 要拍的表): Promise<表快照> {
  // 客户名下的全部项目（含表外、已删的），子表按它们圈
  const 项目ids = (await 分段查(客户ids, (段) => (db as typeof 全局库).project.findMany({ where: { customerId: { in: 段 } }, select: { id: true } }))).map((p) => p.id);
  const 出: 表快照 = {};
  for (const 模 of 表们) {
    if (!模型们.has(模)) continue;
    const 键 = 主键(模);
    const 全 = new Map<string, 行>();
    for (const { 列, ids } of 圈们(模, 项目ids, 客户ids)) {
      for (const 段 of 分片(ids)) for (const r of await 委托(db, 模).findMany({ where: { [列]: { in: 段 } } })) 全.set(String(r[键]), r);
    }
    出[模] = 转平([...全.values()]).sort((a, b) => String(a[键]).localeCompare(String(b[键])));
  }
  return 出;
}

export function 算改动(前: 表快照, 后: 表快照): 改动 {
  const 出: 改动 = { 增: {}, 删: {}, 改: {} };
  for (const 模 of Object.keys(前)) {
    const 键 = 主键(模);
    const 旧 = new Map((前[模] ?? []).map((r) => [String(r[键]), JSON.stringify(r)]));
    const 新 = new Map((后[模] ?? []).map((r) => [String(r[键]), JSON.stringify(r)]));
    const 增 = [...新.keys()].filter((k) => !旧.has(k));
    const 删 = [...旧.keys()].filter((k) => !新.has(k));
    const 改 = [...旧.keys()].filter((k) => 新.has(k) && 新.get(k) !== 旧.get(k));
    if (增.length) 出.增[模] = 增;
    if (删.length) 出.删[模] = 删;
    if (改.length) 出.改[模] = 改;
  }
  return 出;
}

/** 回滚前冲突检测：这次写过的行（增 / 改 / 删），现在的样子必须等于写后（或已经等于写前 = 已还原过，幂等重跑不算冲突）；返回不一致的「表:id」 */
export function 回滚冲突(现: 表快照, 后: 表快照, 动: 改动, 前: 表快照): string[] {
  const 出: string[] = [];
  const 取 = (快: 表快照, 模: string, id: string) => { const 键 = 主键(模); const r = (快[模] ?? []).find((x) => String(x[键]) === id); return r ? JSON.stringify(r) : null; };
  for (const 类 of [动.增, 动.改, 动.删] as const) {
    for (const [模, ids] of Object.entries(类)) for (const id of ids) {
      const 此 = 取(现, 模, id);
      if (此 !== 取(后, 模, id) && 此 !== 取(前, 模, id)) 出.push(`${模}:${id}`);
    }
  }
  return [...new Set(出)];
}

/** 从 JSON 回到能写进 Prisma 的值（日期串照收；BigInt 还原；可空 Json 的 null 要用 DbNull） */
function 还原行(模: string, r: 行): 行 {
  const 出: 行 = {};
  const 字段 = new Map((模型们.get(模)?.fields ?? []).map((f) => [f.name, f]));
  for (const [k, v] of Object.entries(r)) {
    const f = 字段.get(k);
    if (f?.type === "BigInt" && typeof v === "string") 出[k] = BigInt(v.replace(/n$/, ""));
    else if (f?.type === "Json" && v === null) 出[k] = Prisma.DbNull;
    else 出[k] = v;
  }
  return 出;
}

/** 按改动还原（幂等：删掉的补回用 upsert，改过的改回旧值，新增的删掉）。前 = 写前快照 */
export async function 按改动还原(tx: 库, 前: 表快照, 动: 改动): Promise<number> {
  let n = 0;
  // 先删新增的行（它们可能引用旧行），再补被删的，最后改回改过的
  for (const [模, ids] of Object.entries(动.增)) {
    if (!ids.length) continue;
    for (const 段 of 分片(ids)) await 委托(tx, 模).deleteMany({ where: { [主键(模)]: { in: 段 } } });
    n += ids.length;
  }
  for (const [模, ids] of Object.entries(动.删)) {
    const 键 = 主键(模);
    for (const r of (前[模] ?? []).filter((x) => ids.includes(String(x[键])))) {
      const 数据 = 还原行(模, r);
      await 委托(tx, 模).upsert({ where: { [键]: r[键] }, create: 数据, update: 数据 });
      n++;
    }
  }
  for (const [模, ids] of Object.entries(动.改)) {
    const 键 = 主键(模);
    for (const r of (前[模] ?? []).filter((x) => ids.includes(String(x[键])))) {
      const { [键]: _主, ...其余 } = 还原行(模, r);
      await 委托(tx, 模).update({ where: { [键]: r[键] }, data: 其余 });
      n++;
    }
  }
  return n;
}
