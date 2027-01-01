/** 同号发票：查现在已录的、判能不能用这个号码、要不要财务核对（从 proof-db.ts 拆出）。服务端专用，只给 proof-db.ts 用 */
import { createHash } from "node:crypto"; import { 事务里读 } from "@/lib/pack-read";
import type { PrismaClient } from "@/generated/prisma";
import { 分段查 } from "@/lib/sql-chunk";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 公海名打码 } from "@/lib/pool-phone-mask";
import { 钱同 } from "@/packs/finance/lib/invoice-change";
import { 已录说明, 本项目同号话, 同号没声明话, 同号没声明回收站话, 回收站先恢复话, 同号声明不能改话, 同号订单满话, 同号币种不同话, 同号超整张话, 同号要核对话, type 已录项 } from "@/lib/project-core/proof-rules";

export type 号行 = { id: string; projectId: string; amount: number | null; currency: string; orderCount: number | null; invoiceTotal: number | null; noHead: number | null; 说: 已录项 };
/**
 * 这个号码现在有效（没作废）的发票，可排除一行（改自己时）。连回收站里的订单一起查（唯一索引不看回收站，查重也不能看不见），
 * 每行带「录在哪个订单、谁录的」（订单名按公海名打码处理）。只有财务名单和系统管理员走到这里，写订单名不算越权。
 */
export const 查号 = (tx: { entProjectInvoice: PrismaClient["entProjectInvoice"]; user: PrismaClient["user"] }, 号: string, 排除: string | null): Promise<号行[]> =>
  看已删(() => 看全部(async () => {
    const 行们 = await tx.entProjectInvoice.findMany({
      where: { invoiceNo: 号, voidedAt: null, ...(排除 ? { id: { not: 排除 } } : {}) }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      select: { id: true, projectId: true, amount: true, currency: true, orderCount: true, invoiceTotal: true, noHead: true, createdById: true, project: { select: { name: true, deletedAt: true, pooledAt: true, customer: { select: { pool: { select: { customerId: true } } } } } } },
    });
    const 人 = new Map<string, string>();
    const ids = [...new Set(行们.map((r) => r.createdById).filter((x): x is string => !!x))];
    if (ids.length) for (const u of await 分段查(ids, (s) => 事务里读("财务", "人员", tx).user.findMany({ where: { id: { in: s } }, select: { id: true, name: true } }))) 人.set(u.id, u.name);
    return 行们.map((r): 号行 => {
      const 公海 = !!r.project.pooledAt || !!r.project.customer?.pool;
      return {
        id: r.id, projectId: r.projectId, amount: r.amount, currency: r.currency, orderCount: r.orderCount, invoiceTotal: r.invoiceTotal, noHead: r.noHead,
        说: { 订单名: 公海名打码(r.project.name, 公海), 登记人: r.createdById ? 人.get(r.createdById) ?? "已不在的成员" : "未知", 在回收站: r.project.deletedAt != null, 在公海: 公海 },
      };
    });
  }));
export const 组首 = (们: 号行[]): 号行 => 们.find((o) => o.noHead === 1) ?? 们[0];
export const 金额和 = (们: 号行[]) => 们.reduce((t, o) => t + (o.amount ?? 0), 0);

/** 同号核对的指纹：号码 + 现在已录（有效）发票的 id 排序。清单一变（换了订单、多了少了一张）指纹就变，比只数个数严 */
export const 同号指纹 = (号: string, 他们: readonly { id: string }[]): string =>
  createHash("sha256").update(JSON.stringify([号, 他们.map((o) => o.id).sort()])).digest("hex").slice(0, 24);

export type 号三列 = { noHead: number | null; orderCount: number | null; invoiceTotal: number | null };
/** 同一个订单（项目）只列一次，登记人合并 */
export function 按订单清单(们: 号行[]): 已录项[] {
  const m = new Map<string, 已录项>();
  for (const o of 们) {
    const 前 = m.get(o.projectId);
    if (!前) m.set(o.projectId, { ...o.说 });
    else if (!前.登记人.split("、").includes(o.说.登记人)) 前.登记人 += `、${o.说.登记人}`;
  }
  return [...m.values()];
}
/** 提交的声明（填了的那几格）和首张的声明不一致 = true；没填的格当「跟首张走」，不算不一致 */
export const 声明不一致 = (好: { orderCount: number | null; invoiceTotal: number | null }, 首: { orderCount: number | null; invoiceTotal: number | null }) =>
  (好.orderCount != null && 好.orderCount !== 首.orderCount) || (好.invoiceTotal != null && !钱同(好.invoiceTotal, 首.invoiceTotal));
/**
 * 一张发票要用这个号码：看已有的有效发票（作废的不算，回收站里的订单算）怎么说。
 *   没有 = 它是首张（带它自己的「含几个订单」声明）；同项目已有 = 拦；别的订单已有 = 首张必须声明过含几个订单（E-1300①、E-1304 同意的例外），
 *   且声明不能和首张不一样、订单数没用完、币种一致、各订单金额合计不超过整张票金额；后加的行抄首张的声明。
 *   以上都过了、但别的订单已经在用：先回「需核对 + 已录订单清单」，界面核对后带清单随附的「核对指纹」再提交（服务端按现在的已录发票重算，对不上就重新核对）才存；没标记服务端不存。
 *   拦住的话都带「录在哪个订单、谁录的」。
 */
export function 判号(他们: 号行[], projectId: string, 好: { invoiceNo: string; currency: string; amount: number | null; orderCount: number | null; invoiceTotal: number | null }, 核对标记: unknown): { error: string; 需核对?: 已录项[]; 核对指纹?: string } | 号三列 {
  if (!他们.length) return { noHead: 1, orderCount: 好.orderCount, invoiceTotal: 好.invoiceTotal };
  const 本项目的 = 他们.filter((o) => o.projectId === projectId);
  if (本项目的.length) return { error: 本项目同号话 + 已录说明(按订单清单(本项目的)) };
  const 说 = 已录说明(按订单清单(他们));
  if (是红字(好)) return { error: 红字同号话 + 说 };
  const 首 = 组首(他们);
  if ((首.orderCount ?? 0) < 2) return { error: (首.说.在回收站 ? 同号没声明回收站话 : 同号没声明话) + 说 };
  if (声明不一致(好, 首)) return { error: 同号声明不能改话 + 说 + (他们.some((o) => o.说.在回收站) ? `。回收站里的订单，${回收站先恢复话}` : "") };
  const 单数 = new Set(他们.map((o) => o.projectId)).size;
  if (单数 + 1 > 首.orderCount!) return { error: 同号订单满话 + 说 };
  if (首.currency !== 好.currency) return { error: 同号币种不同话 + 说 };
  if (好.amount != null && 首.invoiceTotal != null && 金额和(他们) + 好.amount > 首.invoiceTotal + 0.005) return { error: 同号超整张话 + 说 };
  const 指纹 = 同号指纹(好.invoiceNo, 他们);
  if (核对标记 !== 指纹) return { error: 同号要核对话 + 说, 需核对: 按订单清单(他们), 核对指纹: 指纹 };
  return { noHead: null, orderCount: 首.orderCount, invoiceTotal: 首.invoiceTotal };
}

/** 红字票不和别的订单合用一个号码（合用就等于填了「含几个订单」） */
export const 是红字 = (好: { amount: number | null }) => (好.amount ?? 0) < 0;
export const 红字同号话 = "红字发票要用它自己的号码，这个号码别的订单录过了";

/** 库层唯一索引挡下的（两人同时录同号，后到的被库挡住）：认出来说「先到的为准」 */
export const 撞同号 = (e: unknown) => (e as { code?: string } | null)?.code === "P2002" || /UNIQUE constraint failed/i.test(e instanceof Error ? e.message : "");
