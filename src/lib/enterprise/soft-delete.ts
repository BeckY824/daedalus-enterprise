/**
 * 企业版软删与回收站 · 动作（P9，2026-10-29）。读的时候怎么滤掉见 soft-delete-core.ts。
 *
 *   - 删客户：客户和名下的联系人、项目、沟通记录记同一个 deletedAt（客户连带），一起进回收站
 *   - 恢复客户：同一时刻删的那些一起回来；早些时候单独删的那几条照旧留在回收站
 *   - 单独删的联系人 / 项目 / 沟通记录：所属客户也在回收站里的，先恢复客户
 *   - 谁能看、能恢复：系统管理员、回收站副手（V3.5.1，permissions.ts 能恢复）；看的范围照各自平时看得到的
 *   - 谁能删：系统管理员；销售、销管、渠运删自己负责的（V3.5.1，permissions.ts 能删除）
 *   - 彻底删除：只有系统管理员（permissions.ts 能真删）
 *   - 到期清理：删了满 30 天的真删掉，夜扫的钟上每天一次（lib/flows/nightly.ts）
 *   - 真删沟通记录：上面的卡点先脱开、照旧留着（11-01 卡点 B13）；老库脱不开的那几条留在回收站不删
 *
 * 不是企业版：这些都不开（删除照旧是真删）。
 */
import type { Prisma } from "@/generated/prisma"; import { 标没主的沟通录音 } from "./follow-rec-clean";
import { prisma, defaultClient } from "../prisma";
import { dayjs } from "../utils";
import { 看全部, 恢复写 } from "../team-scope";
import { 分段写, 分段查, 分片 } from "../sql-chunk";
import { 项目们撤培育计划 } from "@/lib/project-core/nurture-plan";
import { 系统 } from "../project-core/timeout";
import { 有规矩 } from "@/lib/house-rules";
import { 权限组织 } from "@/lib/biz-core/org";
import { 能删除, 能删一些, 能真删, 能恢复 } from "@/lib/biz-core/permissions";
import { 不能彻底删话, 算留住, 被留住, 留住候选 } from "@/lib/biz-core/confirmed-payment-guard";
import { 看已删, 看待确认, 回收站保留天数, 客户连带, type 软删表名 } from "@/lib/biz-core/soft-delete-core";
import { 客户状态自动, 跟着项目重算 } from "@/lib/biz-core/cust-status-auto-db";
import { 项目变了 } from "@/lib/biz-core/assign-write";
import { 卡点脱离沟通 } from "@/lib/biz-core/blocker-owner";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 还原收着的录音 } from "./recording/rec-restore"; import { 放弃没发出的录音 } from "@/lib/biz-core/pool-owner";
import { 回收站里查号, 回收站里带号的联系人, type 验好的号 } from "./contact-dedupe";
import { 摘联系人号 } from "./contact-number-detach";
import { 扫描没扫成告警, 扫描扫成了 } from "@/lib/enterprise/upstream-alert";
import { 记夜扫没跑 } from "@/lib/telemetry/job-error";
import { 换负责人 } from "@/lib/project-core/owner-write";
import { 对象的线, 接手人对线 } from "@/lib/biz-core/owner-same-line-core";
import { 项目口 } from "@/packs/project-steps";
import { 验证中不能改派 } from "@/lib/project-core/lead-verify-guard";
import { 企业版只用项目 } from "@/lib/biz-core/project-only";
import { 客户显名, 客户引, 全称或显名, 显名列 } from "@/lib/biz-core/customer-title";
import { 公海名打码 } from "@/lib/biz-core/phone-mask";
import { 不是同号留痕 } from "@/lib/project-core/same-number-mark";
import { 捞回客户号落主联系人 } from "./restore-number-to-contact";
import { 清历史隐藏标记 } from "@/lib/biz-core/history-hide";

export { 看已删, 回收站保留天数, 软删表, type 软删表名 } from "@/lib/biz-core/soft-delete-core";

type 谁 = { id: string; role: string };
type Tx = Prisma.TransactionClient;
type 结果<T = object> = ({ ok: true } & T) | { ok: false; error: string };

/** 删除走软删吗：企业版就是 */
export function 软删开着(): boolean {
  return 有规矩("回收站");
}

/** 看回收站、恢复：系统管理员、回收站副手（V3.5.1） */
export async function 能管回收站(me: 谁): Promise<boolean> {
  if (!有规矩("回收站")) return false;
  return 能恢复(me, await 权限组织());
}

/** 彻底删除：只有系统管理员（V3.5.1） */
export async function 能彻底删除(me: 谁): Promise<boolean> {
  return 有规矩("回收站") && 能真删(me, await 权限组织());
}

/** 企业版删除（客户、联系人、项目、线索进回收站或真删）被拦时那一句 */
export const 只有总管理能删话 = "只有负责人本人或系统管理员能删除";
/**
 * 删除前过一下（V3.5.1）：系统管理员都能删；销售、销管、渠运只删自己负责的；回 null = 放行。
 * 负责人们 = 要删的每一行的负责人（客户 salesOwnerId，其余 ownerId）；不传 = 只问摆不摆删除按钮（能删一些）。
 * 不是企业版不拦（照旧按各自的范围）
 */
export async function 删除挡(me: 谁, 负责人们?: readonly (string | null | undefined)[]): Promise<string | null> {
  if (!有规矩("回收站")) return null;
  const org = await 权限组织();
  if (!负责人们) return 能删一些(me, org) ? null : 只有总管理能删话;
  return 负责人们.every((x) => 能删除(me, org, x)) ? null : 只有总管理能删话;
}

/** 没有回收站、删了就真没了的（线索、商机）：企业版只给系统管理员（V3.5.1 真删只给系统管理员） */
export async function 真删挡(me: 谁): Promise<string | null> {
  if (!有规矩("回收站")) return null;
  return 能真删(me, await 权限组织()) ? null : "这类记录没有回收站，只有系统管理员能删除";
}

export const 回收站叫法: Record<软删表名, string> = { Customer: "客户", Project: "项目", Contact: "联系人", FollowUp: "沟通记录" };

const 截止 = (现在: Date) => new Date(现在.getTime() - 回收站保留天数 * 86_400_000);

/** 表名 → 这张表的 delegate（同一个事务里） */
function 表(tx: Tx, t: 软删表名) {
  const m = { Customer: tx.customer, Project: tx.project, Contact: tx.contact, FollowUp: tx.followUp }[t];
  return m as unknown as {
    updateMany(a: { where: object; data: object }): Promise<{ count: number }>;
    deleteMany(a: { where: object }): Promise<{ count: number }>;
    findUnique(a: { where: { id: string }; select: object }): Promise<Record<string, unknown> | null>;
  };
}

/**
 * 删客户（软删）：客户 + 客户连带的几张表记同一个时刻。只有还没删的才记（早些时候单独删的保留原来的时刻）。
 * 权限、虚线只读、推荐链这些由调用方（customers/actions deleteCustomers）先查过；连带的子行不再过一遍业务员范围
 */
export async function 软删客户(tx: Tx, ids: string[], 时刻 = new Date(), 操作人: { id: string } = 系统): Promise<number> {
  if (!ids.length) return 0;
  const n = (await tx.customer.updateMany({ where: { id: { in: ids } }, data: { deletedAt: 时刻 } })).count;
  if (!n) return 0;
  const 删了的 = (await 看已删(() => tx.customer.findMany({ where: { id: { in: ids }, deletedAt: 时刻 }, select: { id: true } }))).map((c) => c.id);
  await 看全部(async () => {
    for (const t of 客户连带) await 表(tx, t).updateMany({ where: { customerId: { in: 删了的 } }, data: { deletedAt: 时刻 } });
  });
  // 名下项目跟着进回收站：判 MQL 不合格自动建、没完成的培育计划一起撤（E-396；早先单独删掉的项目当时已撤；恢复不重建）
  const 进的项目 = await 看全部(() => 看已删(() => tx.project.findMany({ where: { customerId: { in: 删了的 }, deletedAt: 时刻 }, select: { id: true } })));  // 看全部：同事负责的项目也连带进了回收站，查时不按操作人范围滤
  // 客户已进回收站，挂在它名下的计划默认读不到，要带上已删的一起看
  await 看已删(() => 项目们撤培育计划(tx, 操作人, 进的项目.map((p) => p.id))); await 放弃没发出的录音(tx, 进的项目.map((p) => p.id), 时刻); // 没发出的录音一起收起（T-0889），同一个时刻：恢复时按它放回
  return n;
}

/** 单独删一条联系人 / 项目 / 沟通记录（软删）。调用方先查过权限 */
export async function 软删一条(tx: Tx, t: Exclude<软删表名, "Customer">, id: string, 时刻 = new Date()): Promise<boolean> {
  return (await 表(tx, t).updateMany({ where: { id }, data: { deletedAt: 时刻 } })).count > 0;
}

/** 最近跟进时间按没删的沟通记录重算（删 / 恢复沟通记录、恢复客户后）；同号再次录入的系统留痕不算（same-number-mark.ts） */
async function 重算最近跟进(tx: Tx, customerId: string) {
  const latest = await tx.followUp.findFirst({ where: { customerId, occurredAt: { lte: new Date() }, ...不是同号留痕 }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
  await tx.customer.updateMany({ where: { id: customerId }, data: { lastFollowAt: latest?.occurredAt ?? null } });
  await 清历史隐藏标记(tx, customerId);
}

/**
 * 从回收站恢复一条。客户：同一时刻连带删的一起回来。别的：所属客户还在回收站里就不让（先恢复客户）。
 * 关键联系人：回来的那位原来是关键、客户这会儿已经另有关键的，回来的那位不再标关键（一位客户只留一个关键）
 */
export async function 恢复(me: 谁, t: 软删表名, id: string): Promise<结果<恢复了>> {
  if (!(await 能管回收站(me))) return { ok: false, error: "只有系统管理员或回收站副手能恢复" };
  // 只读管理员当回收站副手也能恢复（P-删-02）：上面 能管回收站 判过才进 恢复写；彻底删不包（只给系统管理员）。查重捞回（恢复一条的另一个调用方）不包
  return 恢复写(() => 恢复一条(t, id, me.id));
}

/** 恢复一条，不查谁能恢复：回收站页（恢复，先查权限）、查重捞回（查重撞上才给）共用 */
async function 恢复一条(t: 软删表名, id: string, 操作人 = ""): Promise<结果<恢复了>> {
  const r = await 只恢复(t, id, 操作人);
  if (!r.ok) return r;
  return 恢复后续(t, id, r, 操作人);
}

/** 恢复那笔提交之后才办的后续（负责人去向、潜客培育、三态重算）；这些都不会让恢复失败。查重捞回整批提交后逐条调 */
async function 恢复后续(t: 软删表名, id: string, { 删于, ...r }: { ok: true; 连带: number; customerId: string | null; 留原负责人?: string; 进了待分配?: true; 换了负责人?: true; 删于?: Date; 回来的项目?: string[] }, 操作人 = ""): Promise<结果<恢复了>> {
  let 停用负责人: 恢复了["停用负责人"];
  const 企业恢复客户 = t === "Customer" && 有规矩("回收站");
  if (企业恢复客户) {
    // P-删-06：原负责人已停用 → 清空负责人进客户公海（例外留在他名下）。恢复那笔提交了再办，pool-link 引着 project/db、project/db 引着本文件，按需取
    const { 恢复后停用负责人去向 } = await import("./restore-inactive-owner");
    停用负责人 = await 恢复后停用负责人去向(id, 操作人);
    if (停用负责人?.进了公海) 忘掉企业版范围();
    // M-公海-14：回到客户名单（不在客户公海）、名下一个项目都没有（回收站里的也算有）的，补一个潜客培育项目。
    // 查重捞回也走这里。负责人去向办完再补：进了公海的不补；项目负责人认客户现在的负责人
    if (await 企业版只用项目()) {
      const { 零项目客户补潜客培育 } = await import("@/lib/biz-core/nurture");
      await prisma.$transaction((tx) => 零项目客户补潜客培育(tx, [id], 操作人));
    }
  }
  // 客户三态：恢复了沟通（单条、或随客户连带回来）或项目（建档、换节点又算动静），等负责人去向办完再马上重算这位的钟。
  // tri-state-db 引着 pool-link → project/db → 本文件，按需取；三态关着不查库，出错不影响恢复
  if (r.customerId && t !== "Contact") await (await import("./tri-state-db")).存沟通后重算三态(r.customerId);
  // T-0889：回来的项目上收着的录音放回去（放在负责人去向之后：进了公海的不放）。只放回删的那一下收起的
  const 录音 = 删于 ? await 还原收着的录音({ 项目们: async () => (t === "Project" ? [{ id }] : t === "Customer" ? await defaultClient.project.findMany({ where: { customerId: id }, select: { id: true } }) : []).map((p) => ({ id: p.id, 收于: 删于 })) }) : {};
  return 企业恢复客户 ? { ...r, ...录音, 停用负责人 } : { ...r, ...录音 };
}

/** 停用负责人：恢复的是客户、原负责人已停用时才有（P-删-06），进了公海没有、原负责人是谁，调用方发通知用 */
export type 恢复了 = { /** 随客户一起回来的项目（T-1663） */ 回来的项目?: string[]; 连带: number; customerId: string | null; /** 恢复项目时改归了客户现负责人（T-1548，通知里不能写「仍由你负责」） */ 换了负责人?: true; /** 恢复项目时没跟客户现负责人走的原因（跨线，1212A-70f），没有 = 缺省 */ 留原负责人?: string; /** 恢复项目时进了待分配（原负责人已停用 + 别线 + 线索阶段，1212A-70i）：调用方提醒能分配的人 */ 进了待分配?: true; 停用负责人?: { 原: string; 进了公海: boolean; 没进原因?: string[] } | null; /** 项目上收着的录音没放回来的原因（T-0889） */ 录音话?: string };

async function 只恢复(t: 软删表名, id: string, 操作人 = "", 外事务?: Tx): Promise<结果<{ 连带: number; customerId: string | null; 留原负责人?: string; 进了待分配?: true; 换了负责人?: true; /** 原来的删除时刻（T-0889） */ 删于: Date; 回来的项目?: string[] }>> {
  // 客户状态跟着项目算：项目回来了（单条或随客户连带）要重算，开关事务外读
  const 状态开 = (t === "Customer" || t === "Project") && (await 客户状态自动());
  // P-删-09：企业版单条恢复项目，删除前的负责人已停用才归客户现负责人（T-1437；project/db 引着本文件，转让痕按需取，免得互相引用）
  const 项目跟客户 = t === "Project" && 有规矩("回收站");
  const { 记转让 } = 项目跟客户 ? await import("@/lib/biz-core/owner-trace-write") : { 记转让: null };
  // 1212A-70f：组织事务外读好（事务里读会占着唯一连接），恢复项目时判「跟客户现负责人」会不会让项目落到别线负责人名下
  const 线组织 = 项目跟客户 ? await 权限组织() : null;
  const 办 = (tx: Tx) => 看已删(async () => {
    const 行 = await 表(tx, t).findUnique({ where: { id }, select: t === "Customer" ? { id: true, deletedAt: true } : { id: true, deletedAt: true, customerId: true } });
    const 时刻 = 行?.deletedAt as Date | null | undefined;
    if (!行 || !时刻) return { ok: false as const, error: "这一条已经不在回收站里了，刷新看看" };
    // 已并入 / 已合成的只能走撤回合并（回收站页、查重捞回都挡）
    const 并 = (await 并入了哪(tx, t, [id])).get(id);
    if (并) return { ok: false as const, error: 并入了话(t, 并) };
    const customerId = t === "Customer" ? id : String(行.customerId);
    if (t !== "Customer") {
      const c = await tx.customer.findUnique({ where: { id: customerId }, select: { ...显名列, deletedAt: true } });
      if (!c) return { ok: false as const, error: "所属客户已经不在了，恢复不了" };
      if (c.deletedAt) return { ok: false as const, error: `所属客户${客户引(c)}也在回收站里，先恢复客户` };
    }
    // P-删-09：客户在客户公海就拦（不然客户在公海、项目有人）；项目归删除前的负责人，TA 已停用的归客户现负责人
    let 改归: { p: { id: string; phase: string; node: string; result: string | null }; 从: string; 到: string } | null = null;
    let 跨线留原: { 待分配: boolean; 话: string } | null = null;
    if (项目跟客户) {
      const c = await tx.customer.findUnique({ where: { id: customerId }, select: { ...显名列, salesOwnerId: true, pool: { select: { customerId: true } } } });
      if (c?.pool) return { ok: false as const, error: `所属客户${客户引(c)}在客户公海里，先把客户领出来或分给销售，再恢复项目` };
      const p = await tx.project.findUnique({ where: { id }, select: { id: true, phase: true, node: true, result: true, ownerId: true, pooledAt: true, bizLine: true } });
      const 到 = c?.salesOwnerId ?? "";
      // T-1437：删除前的负责人在职就还归 TA，不换人、不记转让；下面只处理 TA 已停用的
      const 原在职 = p ? (await tx.user.findUnique({ where: { id: p.ownerId }, select: { active: true } }))?.active === true : false;
      if (p && !p.pooledAt && 到 && p.ownerId !== 到 && !原在职) {
        // 1212A-70f：项目和客户现负责人不同线（负责人只能是同一条线的人）：照旧恢复、不跟客户走；
        // 没人接得住，进待分配（线索阶段），原因写进操作日志；别的阶段留在原名下，等系统管理员改负责人
        const 项目线 = 线组织 ? 对象的线({ bizLine: p.bizLine, ownerId: p.ownerId }, 线组织) : null;
        if (线组织 && 项目线 && 接手人对线(线组织, 到, 项目线) !== 项目线) {
          跨线留原 = p.phase === "线索" && !p.result
            ? { 待分配: true, 话: `项目是${项目线}线，客户现负责人不是${项目线}线，原负责人又已停用：恢复后项目进了待分配，请分给${项目线}线的同事` }
            : { 待分配: false, 话: `项目是${项目线}线，客户现负责人不是${项目线}线，原负责人又已停用：项目负责人没有跟客户走、仍写着原负责人，请系统管理员改给${项目线}线的同事` };
        } else {
          // 要换负责人的（跟客户现负责人）在验证中就不恢复（X-77）：先撤回验证再恢复
          if (await 验证中不能改派(tx, id)) return { ok: false as const, error: "这条线索在验证中，恢复要换成客户现负责人、验证中不能改负责人：先撤回验证再恢复" };
          改归 = { p, 从: p.ownerId, 到 };
        }
      }
    }
    // 按删除时刻匹配 0 行（读到后被别人先恢复 / 时刻对不上）：什么都不动，不再往下连带、捞回客户号（11-24 E-260 补点）
    if ((await 表(tx, t).updateMany({ where: { id, deletedAt: 时刻 }, data: { deletedAt: null } })).count === 0) return { ok: false as const, error: "这一条已经不在回收站里了，刷新看看" };
    if (改归 && 记转让) {
      await tx.project.update({ where: { id }, data: 换负责人(改归.到) });
      await 项目口.分到人补底价提醒(tx, [id]); // E-797
      await 记转让(tx, 改归.p, 操作人 || 改归.到, 改归.从 || null, 改归.到, "transfer", "从回收站恢复，跟客户现负责人");
    }
    let 进了待分配 = false;
    if (跨线留原?.待分配) 进了待分配 = (await tx.project.updateMany({ where: { id, phase: "线索", result: null, pooledAt: null }, data: { awaitAssignAt: new Date() } })).count > 0;
    let 连带 = 0;
    const 回来的项目 = t === "Customer" ? (await 看全部(() => 看已删(() => tx.project.findMany({ where: { customerId: id, deletedAt: 时刻 }, select: { id: true } })))).map((p) => p.id) : undefined; // 告诉项目负责人用（T-1663）
    if (t === "Customer") {
      for (const x of 客户连带) 连带 += (await 看全部(() => 表(tx, x).updateMany({ where: { customerId: id, deletedAt: 时刻 }, data: { deletedAt: null } }))).count;
    }
    if (t === "Customer" || t === "Contact") await 只留一个关键(tx, customerId, t === "Contact" ? id : null);
    // E-260：回收站里的客户没经过数据脚本，客户电话、客户本身的号码行这会儿落到主联系人，客户电话清空（同一笔事务，审查 4b）
    if (t === "Customer" && 有规矩("回收站")) await 捞回客户号落主联系人(tx, customerId);
    if (t === "Customer" || t === "FollowUp") await 重算最近跟进(tx, customerId);
    await 跟着项目重算(tx, 状态开, [customerId]);
    if (t === "Customer" || t === "Project") await 项目变了(tx, [customerId]); // 1213A-B4：恢复时按库里当时状态重算客户分配方式
    return { ok: true as const, 删于: 时刻, 连带, customerId, ...(回来的项目?.length ? { 回来的项目 } : {}), ...(改归 ? { 换了负责人: true as const } : {}), ...(跨线留原 ? { 留原负责人: 跨线留原.话 } : {}), ...(进了待分配 ? { 进了待分配: true as const } : {}) };
  });
  // 外事务（查重捞回整批一个事务）：不在这里忘范围，整批提交后由调用方办
  if (外事务) return 办(外事务);
  return prisma.$transaction(办).then((r) => { if (r.ok && (t === "Customer" || t === "Project")) 忘掉企业版范围(); return r; }); // 项目回来了，组员看得到的客户名单跟着变
}

/**
 * 查重撞上回收站里的号码，就地捞回（客户 11-05：「可以捞回且只有查重触发时可以捞回」）。
 * 不另查权限：谁查重撞上谁能捞（企业版里录入的人都会查重）；号码由服务端重新查一遍，不信前端给的 id。
 *   1. 撞上的是删了的客户 → 客户连同同一时刻删的联系人、项目、跟进一起回来（恢复一条 Customer），负责人、公海照原样；
 *      原负责人已停用的清空负责人进客户公海（P-删-06，同回收站页）
 *   2. 客户还在、带这个号的联系人删了 → 那位联系人回来
 * 回收站页（系统管理员、回收站副手）照旧，这里只是查重时的入口
 */
export type 捞回的 = { t: "Customer" | "Contact"; id: string; 名: string; 连带: number; 回来的项目?: string[]; 停用负责人?: { 原: string; 进了公海: boolean; 没进原因?: string[] } | null };
export async function 查重捞回(号: 验好的号, 操作人 = ""): Promise<结果<{ 回来的: 捞回的[] }>> {
  return 看全部(async () => {
    const 没了 = { ok: false as const, error: "回收站里已经没有这个号码了，刷新看看" };
    // 整批一个事务：撞上几位就一起回来，任一位恢复不了整批回滚（不留半批），报第几位、为什么
    class 整批失败 extends Error {}
    let 失败原因 = "";
    const 要办: { t: "Customer" | "Contact"; id: string; 名: string; 连带: number; 回来的项目?: string[]; 删于: Date }[] = [];
    await 客户状态自动();  // 事务外先把开关缓存载好：事务里再读会在读通道关时等写连接到超时
    try {
      await prisma.$transaction(async (tx) => {
        const ids = await 回收站里查号(tx, 号.类型, 号.值, 号.键);
        if (!ids.length) { 失败原因 = 没了.error; throw new 整批失败(); }
        // 上界（P2029 核对）：ids = 回收站里查号 撞上这个号码的已删客户，同号 ≤ 个位数（同 merge-actions 按号那条），不会过 999
        const 删了的 = await 看已删(() => tx.customer.findMany({ where: { id: { in: ids }, deletedAt: { not: null } }, select: { ...显名列, pool: { select: { customerId: true } } }, orderBy: { id: "asc" } }));
        const 恢复这位 = async (t: "Customer" | "Contact", id: string, 名: string) => {
          const r = await 只恢复(t, id, 操作人, tx);
          if (!r.ok) { 失败原因 = `第 ${要办.length + 1} 位（${名 || (t === "Customer" ? "客户" : "联系人")}）：${r.error}，整批没恢复`; throw new 整批失败(); }
          要办.push({ t, id, 名, 连带: r.连带, 回来的项目: r.回来的项目, 删于: r.删于 });
        };
        for (const c of 删了的) await 恢复这位("Customer", c.id, 公海名打码(客户显名(c), !!c.pool));
        // 客户回来了，带号的联系人可能是更早单独删的：再查一遍（同一事务里看得到刚恢复的），剩下的都是「客户在、联系人删了」
        const 还剩 = await 回收站里查号(tx, 号.类型, 号.值, 号.键);
        const 联系人们 = await 回收站里带号的联系人(tx, 号, 还剩);
        const 名们 = new Map((await 看已删(() => tx.contact.findMany({ where: { id: { in: 联系人们 } }, select: { id: true, name: true } }))).map((c) => [c.id, c.name]));
        for (const cid of 联系人们) await 恢复这位("Contact", cid, 名们.get(cid) ?? "");
        if (!要办.length) { 失败原因 = 没了.error; throw new 整批失败(); }
      }, { timeout: 30_000, maxWait: 10_000 });
    } catch (e) {
      if (e instanceof 整批失败) return { ok: false as const, error: 失败原因 };
      throw e;
    }
    忘掉企业版范围();
    // 整批提交了，再逐条办后续（负责人去向、潜客培育、三态）：出错不影响已恢复，只记警告、照样算回来
    const 回来的: 捞回的[] = [];
    for (const { 删于, ...x } of 要办) {
      try {
        const r = await 恢复后续(x.t, x.id, { ok: true as const, 删于, 连带: x.连带, customerId: x.t === "Customer" ? x.id : null }, 操作人);
        回来的.push(x.t === "Customer" && r.ok ? { ...x, 停用负责人: r.停用负责人 } : x);
      } catch (e) {
        console.warn("查重捞回：恢复后续出错（已恢复，不回滚）", x.t, x.id, e);
        回来的.push(x);
      }
    }
    return { ok: true as const, 回来的 };
  });
}

/** 恢复之后一位客户有两位关键联系人：留原来在的那位，回来的取消关键 */
async function 只留一个关键(tx: Tx, customerId: string, 回来的: string | null) {
  const 关键 = await tx.contact.findMany({ where: { customerId, isPrimary: true, deletedAt: null }, orderBy: { createdAt: "asc" }, select: { id: true } });
  if (关键.length < 2) return;
  const 留 = 关键.find((c) => c.id !== 回来的) ?? 关键[0];
  await tx.contact.updateMany({ where: { customerId, isPrimary: true, deletedAt: null, id: { not: 留.id } }, data: { isPrimary: false } });
}

/** 真删一批客户之前：从线索转来的线索退回「跟进中」（同 customers/actions 搬走并删 的老规矩） */
async function 线索退回(tx: Tx, customerIds: string[]) {
  if (!customerIds.length) return;
  await tx.lead.updateMany({ where: { customerId: { in: customerIds } }, data: { customerId: null, status: "跟进中", convertedAt: null } });
}

/**
 * 真删之后没外键跟着走的行（审核 11-18 新建入口 P2-8）：沟通的「有效沟通 / 客户回复」标记、撞号查询记录（命中的客户没了）。
 * 分配记录（EntLeadAssign）不动：11-18 客户定删除不退名额，它照算本月已分
 */
async function 清孤儿行(tx: Tx) {
  await tx.$executeRawUnsafe('DELETE FROM "EntFollowUpMark" WHERE "followUpId" NOT IN (SELECT id FROM "FollowUp")');
  await 标没主的沟通录音(tx); await tx.$executeRawUnsafe('DELETE FROM "EntDupeHit" WHERE "customerId" NOT IN (SELECT id FROM "Customer")');
}

/**
 * 合并客户 / 合成联系人（customer-merge.ts，E-277）：被并掉的客户、合成掉的联系人在回收站里标「已并入 → 留下那位」，
 * 不能单独恢复、不能单独彻底删除，只能走撤回合并（单独恢复会回来一位空壳，彻底删了就撤不回了）。
 * 只查合并单（不引 customer-merge.ts：它引着三态 → 项目 → 本文件）
 */
export type 并入了 = { mergeId: string; 去: { id: string; 名: string } };
export async function 并入了哪(db: Pick<Tx, "entCustomerMerge" | "customer" | "contact">, t: 软删表名, ids: string[]): Promise<Map<string, 并入了>> {
  const out = new Map<string, 并入了>();
  if ((t !== "Customer" && t !== "Contact") || !ids.length || !有规矩("回收站")) return out;
  const 单们 = await db.entCustomerMerge.findMany({ where: { kind: t === "Customer" ? "客户" : "联系人", fromId: { in: ids }, status: "已合并" }, orderBy: { at: "desc" }, select: { id: true, fromId: true, intoId: true } });
  if (!单们.length) return out;
  const 到 = [...new Set(单们.map((x) => x.intoId))];
  const 名们 = new Map<string, string>(
    t === "Customer"
      ? (await 看全部(() => 看已删(() => db.customer.findMany({ where: { id: { in: 到 } }, select: { ...显名列, pool: { select: { customerId: true } } } })))).map((c) => [c.id, 公海名打码(客户显名(c), !!c.pool)])
      : (await 看全部(() => 看已删(() => db.contact.findMany({ where: { id: { in: 到 } }, select: { id: true, name: true } })))).map((c) => [c.id, c.name]),
  );
  for (const x of 单们) if (!out.has(x.fromId)) out.set(x.fromId, { mergeId: x.id, 去: { id: x.intoId, 名: 名们.get(x.intoId) ?? "" } });
  return out;
}
export const 并入了话 = (t: 软删表名, x: 并入了) =>
  t === "Customer"
    ? `这位客户已并入「${x.去.名}」，不能单独恢复或彻底删除；要拆开请到「${x.去.名}」上撤回合并`
    : `这位联系人已合成进「${x.去.名}」，不能单独恢复或彻底删除；要拆开请撤回合成`;

/** 彻底删除回收站里的一条：只有系统管理员。客户连同名下的一起真删（外键级联） */
export async function 彻底删除(me: 谁, t: 软删表名, id: string): Promise<结果<{ name: string }>> {
  if (!(await 能彻底删除(me))) return { ok: false, error: "只有系统管理员能彻底删除" };
  return prisma.$transaction((tx) => 看已删(async () => {
    const 行 = await 表(tx, t).findUnique({ where: { id }, select: { id: true, deletedAt: true } });
    if (!行?.deletedAt) return { ok: false as const, error: "这一条不在回收站里了，刷新看看" };
    const 并 = (await 并入了哪(tx, t, [id])).get(id);
    if (并) return { ok: false as const, error: 并入了话(t, 并) };
    // 有已确认回款的项目 / 客户（删客户连带删项目）拦彻底删（E-1309 2、E-1310）；还原、进回收站不受影响
    const 挡 = t === "Project" || t === "Customer" ? await 不能彻底删话(tx, t === "Project" ? "项目" : "客户", [id]) : null;
    if (挡) return { ok: false as const, error: 挡 };
    const name = await 叫什么(tx, t, id);
    if (t === "Customer") await 看全部(() => 线索退回(tx, [id]));
    // 联系人真删之前先摘他的号：外键置空会把号留在客户上，之后一直撞号（审核 11-18 P1-4）。客户整个删的，号跟着客户级联删
    if (t === "Contact") await 看全部(() => 摘联系人号(tx, [id]));
    if (t === "FollowUp" && (await 卡点脱离沟通(tx, [id])).size) {
      return { ok: false as const, error: "这条沟通上发过卡点，卡点要留着，这条先留在回收站" };
    }
    await 看全部(() => 表(tx, t).deleteMany({ where: { id } }));
    await 清孤儿行(tx);
    return { ok: true as const, name };
  }));
}

async function 叫什么(tx: Tx, t: 软删表名, id: string): Promise<string> {
  if (t === "FollowUp") {
    const f = await tx.followUp.findUnique({ where: { id }, select: { title: true, content: true } });
    return (f?.title || f?.content || "").slice(0, 40);
  }
  // 客户全称选填（11-19）：留痕里客户按 全称或显名 叫（有全称照旧写全称，空着兜简称 → 编号），不回空串
  if (t === "Customer") {
    const c = await tx.customer.findUnique({ where: { id }, select: 显名列 });
    return c ? 全称或显名(c) : "";
  }
  const r = await 表(tx, t).findUnique({ where: { id }, select: { name: true } });
  return String(r?.name ?? "");
}

/** 到期清理：删了满 30 天的真删掉。先子后父，客户那一层先退线索。返回各表清了几条 */
export async function 清过期(现在: Date = new Date()): Promise<Record<软删表名, number>> {
  const 线 = 截止(现在);
  const 数 = { FollowUp: 0, Contact: 0, Project: 0, Customer: 0 } as Record<软删表名, number>;
  if (!有规矩("回收站")) return 数;
  await 看全部(() => 看已删(() => prisma.$transaction(async (tx) => {
    // 先算要留的，再删（审后 3）：有已确认回款的客户 / 项目整户留在回收站——它们的联系人、沟通、同批进回收站的别的项目、附件一起留，
    // 否则客户和项目留着、名下东西被清空，还原后是一张空壳。没有已确认回款的照旧清
    // 分段（每分钟扫描路径同类缺陷）：一次到期的行可上千，整串 in 过 SQLite 参数上限（999）→ 这一遍永远清不掉；每段 200 个
    const 切 = <T,>(xs: T[]): T[][] => { const 出: T[][] = []; for (let i = 0; i < xs.length; i += 200) 出.push(xs.slice(i, i + 200)); return 出; };
    const 到期项目行 = await tx.project.findMany({ where: { deletedAt: { lt: 线 } }, select: { id: true, customerId: true, customer: { select: { deletedAt: true } } } });
    const 到期客户 = (await tx.customer.findMany({ where: { deletedAt: { lt: 线 } }, select: { id: true } })).map((c) => c.id);
    const 到期联系人行 = await tx.contact.findMany({ where: { deletedAt: { lt: 线 } }, select: { id: true, customerId: true, customer: { select: { deletedAt: true } } } });
    const 到期沟通行 = await tx.followUp.findMany({ where: { deletedAt: { lt: 线 } }, select: { id: true, customerId: true, customer: { select: { deletedAt: true } }, projectNode: { select: { projectId: true } } } });
    // 判法在 算留住 / 被留住（列表的旗用同一份）：客户已在回收站（哪怕没到期）且有已确认回款，名下先单独删到期的项目 / 联系人 / 沟通也留
    const 进了回收站的客户 = new Set<string>(到期客户);
    for (const x of [...到期项目行, ...到期联系人行, ...到期沟通行]) if (x.customer?.deletedAt) 进了回收站的客户.add(x.customerId);
    // 候选和列表同一份（留住候选）：沟通到期时，它挂的、有已确认回款的项目可能后进回收站、还没到期，也要算进来
    const 候选 = await 留住候选(tx);
    const { 留客户, 留项目 } = await 算留住(tx, { 客户: [...new Set([...进了回收站的客户, ...候选.客户])], 项目: [...到期项目行, ...候选.项目] });
    const 客户在回收站 = (id: string) => 进了回收站的客户.has(id);
    const 该留 = (customerId: string, 项目id?: string | null) => 被留住({ 留客户, 留项目 }, { 客户: { id: customerId, 也删了: 客户在回收站(customerId) }, 项目id });
    // 沟通上的卡点先脱开（卡点照旧在）；老库脱不开的沟通这次跳过。留下的客户 / 项目的沟通不进来
    const 到期沟通 = 到期沟通行.filter((f) => !该留(f.customerId, f.projectNode?.projectId)).map((f) => f.id);
    const 留 = new Set<string>();
    for (const 段 of 切(到期沟通)) for (const id of await 卡点脱离沟通(tx, 段)) 留.add(id);
    for (const 段 of 切(到期沟通.filter((id) => !留.has(id)))) 数.FollowUp += (await tx.followUp.deleteMany({ where: { id: { in: 段 }, deletedAt: { lt: 线 } } })).count;
    // 到期的联系人先摘号（审核 11-18 P1-4，同 彻底删除）；留下的客户的联系人不动
    const 到期联系人 = 到期联系人行.filter((c) => !该留(c.customerId)).map((c) => c.id);
    for (const 段 of 切(到期联系人)) {
      await 摘联系人号(tx, 段);
      数.Contact += (await 表(tx, "Contact").deleteMany({ where: { id: { in: 段 }, deletedAt: { lt: 线 } } })).count;
    }
    // 到期自动清也拦：有已确认回款的项目留在回收站（E-1309 2「手动和自动都不删」）
    for (const 段 of 分片(到期项目行.map((x) => x.id).filter((id) => !留项目.has(id)), 200)) 数.Project += (await tx.project.deleteMany({ where: { id: { in: 段 }, deletedAt: { lt: 线 } } })).count;
    // 共享确认：已拒绝 / 已作废的项目和它的首条沟通是借软删藏着的（回收站里看不到、上面的清理也扫不到），处理满 30 天一并真删（EntShareConfirm 随项目级联）
    const 没成立 = await 看待确认(() => tx.entShareConfirm.findMany({ where: { state: { in: ["已拒绝", "已作废"] }, decidedAt: { lt: 线 } }, select: { projectId: true, followUpId: true } }));
    const 没成立沟通 = 没成立.flatMap((r) => (r.followUpId ? [r.followUpId] : []));
    // 只删还藏着的：回滚到旧程序时有人在回收站把它恢复成活的，就不许再删
    // 藏着的首条沟通上不会有卡点（项目没成立），不用先脱开
    数.FollowUp += (await 看待确认(() => 分段写(没成立沟通, (段) => tx.followUp.deleteMany({ where: { id: { in: 段 }, deletedAt: { not: null } } })))).count;
    数.Project += (await 看待确认(() => 分段写(没成立.map((r) => r.projectId), (段) => tx.project.deleteMany({ where: { id: { in: 段 }, deletedAt: { not: null } } })))).count;
    const 客户 = 到期客户.filter((id) => !留客户.has(id));
    for (const 段 of 切(客户)) {
      await 线索退回(tx, 段);
      数.Customer += (await tx.customer.deleteMany({ where: { id: { in: 段 } } })).count;
    }
    if (数.FollowUp || 数.Project || 数.Customer) await 清孤儿行(tx);
    // 交互式事务默认 5 秒超时：到期的行成千上万时一遍清不完会整个回滚、之后天天败 → 放宽到 60 秒
  }, { timeout: 60_000, maxWait: 15_000 })));
  return 数;
}

const g = globalThis as unknown as { __entTrashPurgedDay?: string; __entTrashFailedAt?: number };
/** 清理失败后至少隔这么久再试：清理是一个长事务，每分钟重试会一直占着写连接 */
export const 清理失败重试间隔毫秒 = 30 * 60_000;
/** 夜扫的钟每分钟调一次：同一天只清一遍（服务器重启后再清一遍也无妨，清过的就没了） */
export async function 每天清一次(现在: Date = new Date()): Promise<Record<软删表名, number> | null> {
  if (!有规矩("回收站")) return null;
  const 天 = dayjs(现在).format("YYYY-MM-DD");
  if (g.__entTrashPurgedDay === 天) return null;
  if (g.__entTrashFailedAt !== undefined && 现在.getTime() - g.__entTrashFailedAt < 清理失败重试间隔毫秒) {
    记夜扫没跑("回收站清理"); // 节流跳过不算成功：别把连败清零
    return null;
  }
  let r: Record<软删表名, number>;
  try {
    r = await 清过期(现在);
  } catch (e) {
    // 没清成：今天的标记不落，记下失败时刻，隔 30 分钟再试（不每分钟占写连接）；同一原因按拉长的间隔告警（日志由夜扫的钟照旧写）
    g.__entTrashFailedAt = 现在.getTime();
    await 扫描没扫成告警("回收站", e);
    throw e;
  }
  扫描扫成了("回收站");
  g.__entTrashFailedAt = undefined;
  g.__entTrashPurgedDay = 天;
  return r;
}

export type 回收站条目 = {
  表: 软删表名;
  id: string;
  名称: string;
  /** 所属客户（客户自己这一条是 null） */
  客户: { id: string; name: string; 也删了: boolean } | null;
  deletedAt: string;
  /** 还剩几天自动清掉（不足一天算 1） */
  剩几天: number;
  /** 客户这一条：同一时刻一起进回收站的 */
  连带?: { 联系人: number; 项目: number; 沟通记录: number };
  /** 合并客户 / 合成联系人并掉的：「已并入 → 留下那位」，不能单独恢复、彻底删除 */
  已并入?: { id: string; 名: string };
  /** 项目 / 客户（及其名下的联系人、沟通）有已确认回款：到期不会自动清，界面不写「还剩 N 天」（E-1309 2） */
  有已确认回款?: boolean;
  /** 没有已确认回款、因为进了平台结算批次而留住（T-1056） */
  进了批次?: boolean;
  /** 上面两样都没有、因为录过低价成交（含客户同意截图）而留住（T-1056） */
  有低价记录?: boolean;
};

/**
 * 回收站列表：近 30 天删的，新删的在前。看的范围照各自平时看得到的（业务员限定照旧套着）。
 * 随客户一起删的子行不单列，算在客户那一条的「连带」里；单独删的才列出来
 */
export async function 回收站列表(me: 谁, 现在: Date = new Date()): Promise<回收站条目[]> {
  if (!(await 能管回收站(me))) return [];
  const 线 = 截止(现在);
  const 客户选 = { select: { ...显名列, deletedAt: true, pool: { select: { customerId: true } } } } as const;
  return 看已删(async () => {
    // 有已确认回款而被留住的（到期不自动清）过了 30 天也要在列表里：先一句 SQL 取候选、算留住 判定（和 清过期 同一份），再把它们并进各表的取数条件
    const 候选 = await 留住候选(prisma);
    const 留 = await 算留住(prisma, 候选);
    const 留客户ids = [...留.留客户];
    const 留项目ids = [...留.留项目];
    const 老 = { deletedAt: { lt: 线 } }; // 超过 30 天、因被留住才补进来的（每表每 500 个 id 一句 SQL，没有被留住的就一句都不发）
    const 项目选 = { id: true, name: true, deletedAt: true, customer: 客户选 } as const;
    const 并 = <T extends { id: string }>(a: T[], ...余: T[][]): T[] => { const m = new Map<string, T>(); for (const x of [a, ...余].flat()) m.set(x.id, x); return [...m.values()].sort((x, y) => ((y as unknown as { deletedAt: Date }).deletedAt?.getTime() ?? 0) - ((x as unknown as { deletedAt: Date }).deletedAt?.getTime() ?? 0)); };
    const 窗 = { deletedAt: { gte: 线 } };
    const [客户窗, 项目窗, 联系人窗, 记录窗] = await Promise.all([
      prisma.customer.findMany({ where: 窗, select: { ...显名列, deletedAt: true, pool: { select: { customerId: true } } }, orderBy: { deletedAt: "desc" }, take: 500 }),
      prisma.project.findMany({ where: 窗, select: 项目选, orderBy: { deletedAt: "desc" }, take: 500 }),
      prisma.contact.findMany({ where: 窗, select: { id: true, name: true, deletedAt: true, customer: 客户选 }, orderBy: { deletedAt: "desc" }, take: 500 }),
      prisma.followUp.findMany({ where: 窗, select: { id: true, title: true, content: true, deletedAt: true, customer: 客户选, projectNode: { select: { projectId: true } } }, orderBy: { deletedAt: "desc" }, take: 500 }),
    ]);
    const 记录选 = { id: true, title: true, content: true, deletedAt: true, customer: 客户选, projectNode: { select: { projectId: true } } } as const;
    const [客户老, 项目老甲, 项目老乙, 联系人老, 记录老甲, 记录老乙] = await Promise.all([
      分段查(留客户ids, (段) => prisma.customer.findMany({ where: { ...老, id: { in: 段 } }, select: { ...显名列, deletedAt: true, pool: { select: { customerId: true } } }, take: 500 })),
      分段查(留项目ids, (段) => prisma.project.findMany({ where: { ...老, id: { in: 段 } }, select: 项目选, take: 500 })),
      分段查(留客户ids, (段) => prisma.project.findMany({ where: { ...老, customerId: { in: 段 } }, select: 项目选, take: 500 })),
      分段查(留客户ids, (段) => prisma.contact.findMany({ where: { ...老, customerId: { in: 段 } }, select: { id: true, name: true, deletedAt: true, customer: 客户选 }, take: 500 })),
      分段查(留客户ids, (段) => prisma.followUp.findMany({ where: { ...老, customerId: { in: 段 } }, select: 记录选, take: 500 })),
      分段查(留项目ids, (段) => prisma.followUp.findMany({ where: { ...老, projectNode: { projectId: { in: 段 } } }, select: 记录选, take: 500 })),
    ]);
    const 客户们 = 并(客户窗, 客户老);
    const 项目们 = 并(项目窗, 项目老甲, 项目老乙);
    const 联系人们 = 并(联系人窗, 联系人老);
    const 记录们 = 并(记录窗, 记录老甲, 记录老乙);
    const 剩 = (d: Date) => Math.max(1, Math.ceil((d.getTime() + 回收站保留天数 * 86_400_000 - 现在.getTime()) / 86_400_000));
    const 连带键 = (customerId: string, d: Date) => `${customerId}|${d.getTime()}`;
    const 连带数 = new Map<string, { 联系人: number; 项目: number; 沟通记录: number }>();
    const out: 回收站条目[] = [];
    const 子 = (t: Exclude<软删表名, "Customer">, 键: "联系人" | "项目" | "沟通记录", 行: { id: string; deletedAt: Date | null; customer: { id: string; name: string; shortName: string | null; customerNo: number | null; deletedAt: Date | null; pool: { customerId: string } | null } }, 名称: string) => {
      const d = 行.deletedAt!;
      const c = 行.customer;
      // 随客户一起删的：同一个时刻
      if (c.deletedAt && c.deletedAt.getTime() === d.getTime()) {
        const k = 连带键(c.id, d);
        const 计 = 连带数.get(k) ?? { 联系人: 0, 项目: 0, 沟通记录: 0 };
        计[键]++;
        连带数.set(k, 计);
        return;
      }
      out.push({ 表: t, id: 行.id, 名称, 客户: { id: c.id, name: 公海名打码(客户显名(c), !!c.pool), 也删了: !!c.deletedAt }, deletedAt: d.toISOString(), 剩几天: 剩(d) });
    };
    for (const p of 项目们) 子("Project", "项目", p, 公海名打码(p.name, !!p.customer.pool));
    for (const c of 联系人们) 子("Contact", "联系人", c, c.name);
    for (const f of 记录们) 子("FollowUp", "沟通记录", f, (f.title || f.content).slice(0, 40));
    for (const c of 客户们) {
      out.push({ 表: "Customer", id: c.id, 名称: 公海名打码(客户显名(c), !!c.pool), 客户: null, deletedAt: c.deletedAt!.toISOString(), 剩几天: 剩(c.deletedAt!), 连带: 连带数.get(连带键(c.id, c.deletedAt!)) ?? { 联系人: 0, 项目: 0, 沟通记录: 0 } });
    }
    const [并客户, 并联系人] = await Promise.all([
      并入了哪(prisma, "Customer", out.filter((x) => x.表 === "Customer").map((x) => x.id)),
      并入了哪(prisma, "Contact", out.filter((x) => x.表 === "Contact").map((x) => x.id)),
    ]);
    for (const x of out) {
      const 并 = (x.表 === "Customer" ? 并客户 : x.表 === "Contact" ? 并联系人 : null)?.get(x.id);
      if (并) x.已并入 = 并.去;
    }
    // 有已确认回款的：到期不自动清，界面改写「不会自动清」。没有已确认回款（开关关着时永远没有）就不带这个字段 = 和以前一样。判法同 清过期（被留住）
    const 沟通项目 = new Map(记录们.map((f) => [f.id, f.projectNode?.projectId ?? null] as const));
    for (const x of out) {
      const 项目id = x.表 === "Project" ? x.id : x.表 === "FollowUp" ? 沟通项目.get(x.id) : null;
      const 行 = { 客户: x.表 === "Customer" ? { id: x.id, 也删了: true } : x.客户, 项目id };
      if (被留住(留, 行)) x[被留住(留.回款, 行) ? "有已确认回款" : 被留住(留.批次, 行) ? "进了批次" : "有低价记录"] = true;
    }
    return out.sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
  });
}

/** 撤销刚删的那一条（界面上「撤销」）：企业版软删的行还在，清掉 deletedAt 就回来了。不在回收站里返回 false，调用方照老办法建回来 */
export async function 撤销软删(t: Exclude<软删表名, "Customer">, id: string): Promise<boolean> {
  if (!有规矩("回收站")) return false;
  return 看已删(async () => (await 表(prisma as unknown as Tx, t).updateMany({ where: { id, deletedAt: { not: null } }, data: { deletedAt: null } })).count > 0);
}
