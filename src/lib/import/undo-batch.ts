/**
 * 撤销普通导入的一批：从 import-actions.ts 搬出来（T-1603）。谁能撤、占位、放回占位在那边的 撤销批次，这里只管判和删。
 * 新建的客户判两遍：先一段 500 行粗判，删之前在写事务里用同一个判法重查一遍，中途有人补过东西的也留下
 */
import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@/generated/prisma";
import type { requireUser } from "@/lib/auth";
import { recordAudit } from "@/lib/audit";
import { 查完再写 } from "@/lib/check-then-write";
import { 来访口 } from "@/packs/channel-visit-steps";
import { 分段查, 分段写 } from "@/lib/sql-chunk";
import { 写外贸档案 } from "@/lib/customer-extra-db";
import { 外贸导入字段 } from "@/lib/import/fields";
import { 导入后补过 } from "@/lib/import/undo-attached";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 客户显名 } from "@/lib/enterprise/customer-title";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 不能彻底删话 } from "@/lib/enterprise/confirmed-payment-guard";

/** ImportRow.kind：撞号记的那条备注，before 里存 followUpId，撤销时删掉 */
export const 同号备注行 = "same-number";
/** ImportRow.before 里记「补之前的 updatedAt」用的键。带 @ 的不是字段，撤销时不写回去（2026-10-04 J-052） */
export const 写前键 = "@写前";
/** 补空时外贸档案那几格在 before 里的键前缀（撤销认它） */
export const 档案前缀 = "extra.";
/** 「只补空字段」能碰的那几格。**故意不含推荐链和状态**，理由见 import-actions.ts 文件头第 3 条。备注另有一条「添在后面」，见 执行导入 */
export const 补空字段名单 = ["school", "grade", "major", "expectedSignAt", "remark"] as const;
/** 企业版导入时一起建的主要联系人 id 记在 create 行的 before 里（11-19）。老批次、桌面端没有 */
export const 导入联系人键 = "导入联系人";
/** 建好那一刻联系人的 updatedAt：撤销时比它，之后有人改过这位联系人就不当「导入建的、没动过」 */
export const 导入联系人写后键 = "导入联系人写后";
function 导入建的联系人(before: string | null): { id: string; 写后: string } | null {
  try {
    const o = JSON.parse(before ?? "{}") as Record<string, unknown>;
    const [id, 写后] = [o[导入联系人键], o[导入联系人写后键]];
    return typeof id === "string" && typeof 写后 === "string" ? { id, 写后 } : null;
  } catch {
    return null;
  }
}

export type 撤批结果 =
  | { ok: true; 删掉: number; 还原: number; 没动: { name: string; 原因: string }[] }
  | { ok: false; error: string };

export function 读批次(batchId: string) {
  return prisma.importBatch.findUnique({ where: { id: batchId }, include: { rows: true } });
}
type 整批 = NonNullable<Awaited<ReturnType<typeof 读批次>>>;
type 一行 = 整批["rows"][number];
type 库 = Prisma.TransactionClient;
const 全局库 = prisma as unknown as 库;

const 选 = {
  id: true,
  name: true,
  // 客户名称选填（11-19）：没名的撤销说明里按简称 / 客户编号叫
  shortName: true,
  customerNo: true,
  pool: { select: { customerId: true } },
  updatedAt: true,
  // 不写 _count：Prisma 会把跟进等整张表分组数一遍（T-0994）。各取一行按编号走索引，只为认有没有；联系人看下面取的两行
  followUps: { select: { id: true }, take: 1 },
  contracts: { select: { id: true }, take: 1 },
  tasks: { select: { id: true }, take: 1 },
  plans: { select: { id: true }, take: 1 },
  // 导入自己不建项目，有就是之后建的：删客户会连带删项目（T-1596）。记过进程的照旧算有人跟过（T-0727）
  projects: { select: { id: true, processNotes: { select: { id: true }, take: 1 } } },
  // 企业版导入时一起建的主要联系人（11-19）：撤销时核对名下联系人是不是恰好就是它、没改过
  contacts: { select: { id: true, updatedAt: true }, take: 2 },
  /*
    被别人当推荐人、或是别人的业绩归属对象：删掉他，下游那几位的推荐人和归属会被外键悄悄置空。
    手工删客户（deleteCustomers）早就拦了这种，撤销导入原来漏了（2026-10-01 排查 A7）
  */
  referrals: { select: { id: true, name: true, shortName: true, customerNo: true, pool: { select: { customerId: true } } }, take: 3 },
  attributedCustomers: { select: { id: true, name: true, shortName: true, customerNo: true, pool: { select: { customerId: true } } }, take: 3 },
} as const;
const 读客户们 = async (db: 库, ids: string[]) =>
  new Map((await 分段查(ids, (段) => db.customer.findMany({ where: { id: { in: 段 } }, select: 选 }))).map((c) => [c.id, c]));
type 一位 = Awaited<ReturnType<typeof 读客户们>> extends Map<string, infer C> ? C : never;
type 叫法 = (x: Pick<一位, "id" | "name" | "shortName" | "customerNo" | "pool">) => string;

/**
 * 有 writtenAt 就精确比：写完那一刻的 updatedAt 和现在的不一样，就是之后有人改过。
 * 老批次没有，照旧按批次时刻 + 2 秒（毫秒级的相等不能当「改过」：建完马上写 ImportRow，只差几毫秒）
 */
const 被改过 = (row: 一行, c: 一位, 批刻: Date) => (row.writtenAt ? c.updatedAt.getTime() !== row.writtenAt.getTime() : c.updatedAt.getTime() - 批刻.getTime() > 2000);

/**
 * 导入时一起建的主要联系人（企业版「联系人」列）不算挂件：撤销连客户一起删。
 * 名下恰好只有导入建的那一位、而且没人改过才放行（审查 11-19：只看个数会放过「删了导入那位、另加了一位」）
 */
function 联系人动过(row: 一行, c: 一位): string | null {
  if (!c.contacts.length) return null;
  const 带的 = 导入建的联系人(row.before);
  if (c.contacts.length > 1 || c.contacts[0].id !== 带的?.id) return "导入之后又加了联系人";
  return c.contacts[0].updatedAt.toISOString() === 带的.写后 ? null : "导入之后改过联系人";
}

/** 这几位新建的客户哪些不能删：编号 → 原因，没在里面 = 能删。粗判和写事务里的复判都走这里 */
async function 不能删的(db: 库, 行们: 一行[], 客户们: Map<string, 一位>, 批刻: Date, 叫这位: 叫法): Promise<Map<string, string>> {
  const 出 = new Map<string, string>();
  const ids = 行们.map((r) => r.customerId);
  const 补过 = await 导入后补过(ids, db);
  // 名下项目有已确认的回款这类（删客户连带删项目）：先整段问一次，有才逐位问是哪位
  const 有挡 = ids.length ? !!(await 不能彻底删话(db as never, "客户", ids)) : false;
  const 挡话 = async (id: string) => (有挡 ? 不能彻底删话(db as never, "客户", [id]) : null);
  for (const row of 行们) {
    const c = 客户们.get(row.customerId);
    if (!c) continue;
    const 下游 = [...new Set([...c.referrals, ...c.attributedCustomers].map((x) => 叫这位(x)))];
    const 有挂件 = [c.followUps, c.contracts, c.tasks, c.plans, c.projects.filter((p) => p.processNotes.length)].some((x) => x.length);
    const 原因 = 下游.length ? `他是${下游.join("、")}的推荐人或业绩归属，删了他们的归属会断`
      : 有挂件 ? "名下已经有跟进记录或商机了"
      : 联系人动过(row, c)
      // 排在「改过档案」前面：建项目可能顺带改了客户，原因要说到项目上
      ?? (c.projects.length ? (await 挡话(c.id)) ?? "导入之后名下新建了项目" : null)
      ?? 补过.get(c.id)
      ?? (被改过(row, c, 批刻) ? "导入之后又改过他的档案" : null)
      ?? (await 挡话(c.id));
    if (原因) 出.set(c.id, 原因);
  }
  return 出;
}

export async function 撤这一批(batch: 整批, me: Awaited<ReturnType<typeof requireUser>>, 客户叫法: string): Promise<撤批结果> {
  const batchId = batch.id;
  let 删掉 = 0;
  let 还原 = 0;
  const 没动: { name: string; 原因: string }[] = [];
  const 还原过: string[] = [];

  /*
    一批 500 行地查、能删的一批一起删（2026-10-06 大库实测：2 万位客户的库里一行一行查、一行一行删，
    撤销 1 万行导入要 1～2 分钟，人以为卡死了）
  */
  try {
    for (let 起 = 0; 起 < batch.rows.length; 起 += 500) {
      const 这批 = batch.rows.slice(起, 起 + 500);
      const 打 = await 名字打码器();
      const 叫这位: 叫法 = (x) => 打.名(公海名打码(客户显名(x), !!x.pool), x.id);
      const 客户们 = await 读客户们(全局库, 这批.map((r) => r.customerId));
      const 留 = await 不能删的(全局库, 这批.filter((r) => r.kind === "create" && 客户们.has(r.customerId)), 客户们, batch.at, 叫这位);
      const 要删: 一行[] = [];
      for (const row of 这批) {
        const c = 客户们.get(row.customerId) ?? null;
        // 已经被删了：撤销的目的达到了，不算「没动」
        if (!c) continue;

        if (row.kind === 同号备注行) {
          const { followUpId } = JSON.parse(row.before ?? "{}") as { followUpId?: string };
          if (followUpId) await prisma.followUp.deleteMany({ where: { id: followUpId } });
          continue;
        }

        if (row.kind === "create") {
          const 原因 = 留.get(c.id);
          if (原因) 没动.push({ name: 叫这位(c), 原因 });
          else 要删.push(row);
          continue;
        }

        // update：把当时补进去的那几格还原成原来的样子（按定义全是空）
        if (被改过(row, c, batch.at)) {
          没动.push({ name: 叫这位(c), 原因: "导入之后又改过他的档案" });
          continue;
        }
        let before: Record<string, unknown> = {};
        try {
          before = JSON.parse(row.before ?? "{}") as Record<string, unknown>;
        } catch {
          没动.push({ name: 叫这位(c), 原因: "这条的原值读不出来了" });
          continue;
        }
        const data: Record<string, unknown> = {};
        const 档案还原: Record<string, null> = {};
        for (const [k, v] of Object.entries(before)) {
          // 外贸档案补过的格子（2026-10-05）：补之前按定义是空的，还原成空
          if (k.startsWith(档案前缀) && (外贸导入字段 as readonly string[]).includes(k.slice(档案前缀.length))) {
            档案还原[k.slice(档案前缀.length)] = null;
            continue;
          }
          // 只写回补空能碰的那几格：before 里还记着 写前键 这类不是字段的东西
          if (!(补空字段名单 as readonly string[]).includes(k) && k !== "expectedSignOn") continue;
          data[k] = k === "expectedSignAt" && v ? new Date(v as string) : (v ?? null);
        }
        if ("expectedSignAt" in data && !("expectedSignOn" in data)) data.expectedSignOn = null;
        if (Object.keys(档案还原).length) await 写外贸档案(prisma, c.id, 档案还原, false);
        if (Object.keys(data).length > 0) {
          const 撤后 = await prisma.customer.update({ where: { id: c.id }, data, select: { updatedAt: true } });
          /*
            倒着撤（先 A 建、再 B 补，撤 B 再撤 A）：撤 B 这一写改了 updatedAt，A 那条的 writtenAt 就对不上了，
            撤 A 时甲被当成「导入后改过」留下（2026-10-04 J-052）。
            B 补之前的那一刻若正是另一批（还没撤的）写完的那一刻，说明 A 和 B 之间没人动过他——撤完 B 他回到了 A 写完的样子，
            把那条的指纹挪到现在。A、B 之间有人手改过的，写前对不上任何一批，什么都不挪，照旧算改过
          */
          const 写前 = typeof before[写前键] === "string" ? new Date(before[写前键] as string) : null;
          if (写前 && !isNaN(写前.getTime())) {
            await prisma.importRow.updateMany({
              where: { customerId: c.id, writtenAt: 写前, batchId: { not: batchId }, batch: { is: { revertedAt: null } } },
              data: { writtenAt: 撤后.updatedAt },
            });
          }
        }
        还原++;
        还原过.push(row.id);
      }
      if (!要删.length) continue;
      // 粗判到这里之间可能有人补了东西：在写事务里重查，还干净的才删。事务会重来，计数等它成功了再加
      const 这段 = await 查完再写(async (tx) => {
        const 现在 = await 读客户们(tx, 要删.map((r) => r.customerId));
        const 还在 = 要删.filter((r) => 现在.has(r.customerId));
        const 又留 = await 不能删的(tx, 还在, 现在, batch.at, 叫这位);
        const 删 = 还在.map((r) => r.customerId).filter((id) => !又留.has(id));
        await 分段写(删, (段) => 来访口.删来访(tx, 段));
        const { count } = await 分段写(删, (段) => tx.customer.deleteMany({ where: { id: { in: 段 } } }));
        return { count, 没动: [...又留].map(([id, 原因]) => ({ name: 叫这位(现在.get(id)!), 原因 })) };
      }, { timeout: 30_000 });
      删掉 += 这段.count;
      没动.push(...这段.没动);
    }
  } catch (e) {
    // 前几段已经提交了：留下记录、说清撤了多少，再点一次接着撤。一条没动的照旧抛
    if (!删掉 && !还原) throw e;
    console.error("[撤销导入] 撤到一半停了", e);
    const 已 = `已删 ${删掉} 位${客户叫法}、还原 ${还原} 条`;
    await recordAudit({
      user: me, action: "import-revert", entity: "Customer", entityId: batchId,
      summary: `撤销「${batch.fileName}」那一批导入，撤到一半停了：${已}`, detail: { batchId, 删掉, 还原, 没动, 停了: true },
    });
    // 已还原的行去掉：还原改了客户的 updatedAt，留着的话接着撤时会被说成「导入之后又改过」
    await 分段写(还原过, (段) => prisma.importRow.deleteMany({ where: { id: { in: 段 } } }));
    revalidatePath("/customers");
    revalidatePath("/dashboard");
    return { ok: false, error: `撤到一半停了：${已}，再点一次「撤销」接着撤` };
  }

  await recordAudit({
    user: me,
    action: "import-revert",
    entity: "Customer",
    entityId: batchId,
    summary: `撤销「${batch.fileName}」那一批导入：删掉 ${删掉} 位${客户叫法}，还原 ${还原} 条${没动.length ? `，${没动.length} 条因为导入后被动过而保留` : ""}`,
    detail: { batchId, 删掉, 还原, 没动 },
  });
  revalidatePath("/customers");
  revalidatePath("/dashboard");
  return { ok: true, 删掉, 还原, 没动 };
}
