/**
 * 客户档案上的「分配方式」（Customer.assignWay，T-0304 起用字典 assign 的五值：指定分配 / 自动分配 / 公海捞取 / 暂不分配 / 个人自持，同项目）系统自动写（11-17 起，T-0304 换五值）：
 * - 市场成员把客户交给销售（市场转一位：分配线索指定 / 自动、客户页和向导新建项目、市场转客户、公海项目带市场客户）→ 指定分配（原「非自持」），只补空；
 * - 客户出客户公海归销售（领取、总管理 / 销售管理分配公海、客户整包出公海）→ 公海捞取（原「公海领取」/「出公海归您」），覆盖原值
 *   （客户答复 Q1：退回过、现在的负责人不是第一次分到的人记公海捞取——这一格记的是现在这位负责人是怎么拿到的）；
 * - 销售自己建档、记在自己名下 → 个人自持（原「自持」），只补空。
 * 写的是字典 assign 里这一项现在的叫法（客户分配叫法），被停用了就不写。项目上的「分配方式」（Project.assignMode）不在这里动：
 * 客户 11-17 答复 Q3，项目按项目自己的实际来源填，不跟客户走。
 * 撤销（P-撤销-01 按原样回滚）：补的还成空、公海捞取还回原值，都只在这一格还是我们写进去的那个新值时才还
 * （部署后、迁移脚本前存着旧三值的客户不会被误还；这段时间 补空 看到旧值也算有值、不补）
 */
import type { Prisma } from "@/generated/prisma";
import { 分段写 } from "@/lib/sql-chunk";
import { 归一分配落库 } from "@/lib/biz-core/assign-five-db";
import { 客户分配叫法, 客户分配序号 } from "@/lib/biz-core/dict";
import { 有规矩 } from "@/lib/house-rules";
import { 读组织 } from "@/lib/biz-core/org";
import { 读市场成员们 } from "@/lib/biz-core/market-members-db";
import { 是销售角色 } from "@/lib/biz-core/assign-line";
import { 历史里的公海捞取叫法, 记分配方式历史, type 事由 } from "@/lib/biz-core/pool-way";

type 库 = Pick<Prisma.TransactionClient, "customer" | "entDictItem">;
/** 带上就在同一笔事务里把「原值 → 公海捞取」记一条历史（1215A-07，pool-way.ts）；没带（老调用）只改值 */
type 记历史 = { 操作人: string; 事由: 事由; db: Pick<Prisma.TransactionClient, "auditLog" | "user">; /** 出公海时公海那一行的 at，随历史记下，撤销重建公海行用（T-0875） */ 进公海?: Date };

/** 出公海前各归谁（撤销领取 / 分配按它还）；分 = 出公海时「客户分配」被盖成公海捞取之前的值，没盖过就没有这一项 */
export type 出公海原值 = { id: string; 值: string; 分?: string | null };

/**
 * 新建客户记不记「自持」：企业版、建在自己名下、是销售（销售 / 销售管理，且不算市场：市场管理、渠运、按部门认的市场成员都不算，
 * 同新建线索默认个人自持那一句，X-93）。事务外调（读组织）
 */
export async function 建档记自持(me: { id: string }, 负责人: string): Promise<boolean> {
  if (!有规矩("线索分配") || 负责人 !== me.id) return false;
  const org = await 读组织();
  return 是销售角色(org.成员.get(me.id)?.角色们 ?? [], (await 读市场成员们(org)).has(me.id));
}

/** 锁定类的标记（Customer.assignLock，同 assign-derive.ts 的取值）：公海捞取、个人自持；指定分配不锁 */
const 锁定标记 = (i: 客户分配序号): string | null => (i === 客户分配序号.公海捞取 ? "公海捞取" : i === 客户分配序号.个人自持 ? "个人自持" : null);

/** 客户分配为空才补（指定分配、个人自持）：补上了回 true。不是企业版 / 这一项停用了不写 */
export async function 补客户分配(db: 库, customerId: string, i: 客户分配序号): Promise<boolean> {
  if (!有规矩("线索分配")) return false;
  const 叫法 = await 客户分配叫法(i, db);
  if (!叫法) return false;
  const 空分配 = { OR: [{ assignWay: null }, { assignWay: "" }] };
  // 1213A-small4：个人自持是锁定类，系统写的时候同时写标记（判断认标记，字典改名后不漏锁）；已有标记（人工锁定）的不盖
  const 锁 = 锁定标记(i);
  if (锁) {
    const 带锁 = await db.customer.updateMany({ where: { id: customerId, AND: [空分配, { OR: [{ assignLock: null }, { assignLock: "" }] }] }, data: { assignWay: 叫法, assignLock: 锁 } });
    if (带锁.count > 0) return true;
  }
  const r = await db.customer.updateMany({ where: { id: customerId, ...空分配 }, data: { assignWay: 叫法 } });
  return r.count > 0;
}

/**
 * 客户出客户公海归销售：写「公海捞取」，原来有值也盖掉。回写之前的值（撤销按它还）；没写（不是企业版、停用了、本来就是它）回 undefined
 */
export async function 写公海捞取(db: 库, customerId: string, 记?: 记历史): Promise<{ 原: string | null } | undefined> {
  if (!有规矩("线索分配")) return undefined;
  const 叫法 = await 客户分配叫法(客户分配序号.公海捞取, db);
  if (!叫法) return undefined;
  const c = await db.customer.findUnique({ where: { id: customerId }, select: { assignWay: true, assignLock: true } });
  if (!c) return undefined;
  const 要写标记 = c.assignLock == null || String(c.assignLock).trim() === "";
  // 1213A-small9：现值已经是「公海捞取」（本来就是它，分配方式不动、不回原值）但没标记的，顺手补上标记；已有标记的不盖
  if (c.assignWay === 叫法) {
    if (要写标记) await db.customer.updateMany({ where: { id: customerId, assignWay: 叫法, OR: [{ assignLock: null }, { assignLock: "" }] }, data: { assignLock: 锁定标记(客户分配序号.公海捞取) } });
    return undefined;
  }
  // 1213A-small4：同一条语句写锁定标记（已有标记的不盖）
  await db.customer.update({ where: { id: customerId }, data: { assignWay: 叫法, ...(要写标记 ? { assignLock: 锁定标记(客户分配序号.公海捞取) } : {}) } });
  if (记) await 记分配方式历史(记.db, { id: 记.操作人 }, { entity: "Customer", id: customerId }, c.assignWay || null, 叫法, 记.事由, 记.进公海);
  return { 原: c.assignWay || null };
}

/** 撤销市场转给销售：这几位补上的「指定分配」还成空（这一格被人改过的不动） */
export async function 还补的客户分配(db: 库, customerIds: unknown, 只在: string[]): Promise<void> {
  if (!有规矩("线索分配") || !Array.isArray(customerIds)) return;
  const ids = customerIds.filter((x): x is string => typeof x === "string" && 只在.includes(x));
  if (!ids.length) return;
  const 叫法 = await 客户分配叫法(客户分配序号.指定分配, db);
  if (!叫法) return;
  await 分段写(ids, (段) => db.customer.updateMany({ where: { id: { in: 段 }, assignWay: 叫法 }, data: { assignWay: null } }));
}

/**
 * 撤销公海领取 / 分配：「公海捞取」还回领之前的值。原值是浏览器带回来的：只收空或字典「分配方式」里有的一项（过渡期的旧三值先转成五值再还）；
 * 没带（老页面）、带的不认得、这一格已被人改过都不动
 */
export async function 还公海捞取前的客户分配(db: 库, customerId: string, 原: unknown, 记?: 记历史): Promise<void> {
  if (!有规矩("线索分配") || 原 === undefined) return;
  if (原 !== null && typeof 原 !== "string") return;
  // 带回来的若是旧三值（部署前领取、迁移前撤销）：先转五值再还，免得把旧值写回库；五值连曾用名都认（T-0710），归不进的不还
  const 归 = await 归一分配落库(原, db);
  if (!归.ok) return;
  const 还成 = 归.值;
  // 领取后字典「公海捞取」改名 / 停用：按历史里存的当时的叫法认；没有历史（老数据）才看字典
  const 叫法 = (记 ? await 历史里的公海捞取叫法(记.db, "Customer", customerId) : null) ?? (await 客户分配叫法(客户分配序号.公海捞取, db));
  if (!叫法) return;
  const 还了 = await db.customer.updateMany({ where: { id: customerId, assignWay: 叫法 }, data: { assignWay: 还成 } });
  // 1213A-small4：领取时我们写的「公海捞取」标记跟着撤掉（只撤这一种标记，人工锁定的不动）
  if (还了.count > 0 && 记) await 记分配方式历史(记.db, { id: 记.操作人 }, { entity: "Customer", id: customerId }, 叫法, 还成, 记.事由);
  if (还了.count > 0) await db.customer.updateMany({ where: { id: customerId, assignLock: 锁定标记(客户分配序号.公海捞取)! }, data: { assignLock: null } });
}
