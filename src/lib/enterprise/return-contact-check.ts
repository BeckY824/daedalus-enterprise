/**
 * 退回公海前查联系方式（11-05 用户：「只要有人要把手上的线索、商机或订单扔回去（比如退回公海），一定一定要先检查联系方式是否为空。
 * 如果不为空且正确的话，可以退；如果为空、不为空但错误，则都退不了。」「也包括客户联系人、项目」）。机制总表 M-公海-15。
 *
 * 查哪些（都是页面上看得到、自己改得了的号码）：
 *   1. 这位客户名下每位联系人（没删的）的每个号码：按号码类型过 验一行号码（和联系人表单同一套）；
 *   2. 项目挂的联系人（主联系人 Project.contactId + 项目联系人表，可能是挂靠过来的别家联系人）：退项目时查这个项目的；
 *      退客户时查跟着一起进项目公海的那些项目（没结束、不在公海）的。
 * 一个号码都没有 → 退不了；有一个不对 → 退不了（「全部正确」才放行，不是「至少一个对」）。
 * 客户本身没有电话（E-260，客户「客户没有电话这一说法」）：Customer.phone、客户本身挂在 ContactMethod 上 contactId 为空的号码都不查，
 * 号码一律按联系人判（数据脚本已把客户电话、客户本身的号挪到主联系人）。
 *
 * 谁都一样（所有角色）；只管手动退回：客户「放回公海」（单个、批量）、项目「放回项目公海」、线索验证「退回公海」。
 * 超时回收、离职交接、导入、撤销、跟着客户 / 项目一起进公海的、建项目向导「公海捞取」（分配放行）不走这里。
 */
import type { Prisma } from "@/generated/prisma";
import { 像账号名, 要手机号话 } from "@/lib/at-name";
import { 看全部 } from "@/lib/team-scope";
import type { Actor } from "@/lib/audit";
import { 分段查 } from "@/lib/sql-chunk";
import { 清微信 } from "@/lib/biz-core/contact-format";
import { 联系人查重 } from "./contact-dedupe";
import { 联系人号查重键 } from "@/lib/biz-core/customer-v2";
import { 联系方式文, 记联系号码改动 } from "./contact-change-log";
import { 验一行号码, 内置号码种类, 自定种类前缀, type 号码种类 } from "@/lib/biz-core/customer-v2";
import { 号码种类表, 种类叫法, 联系人号码们 } from "./customer-v2-db";

type 库 = Pick<Prisma.TransactionClient, "customer" | "project">;
type 种类表 = readonly 号码种类[];

export const 退回补号尾 = "，改好再退回公海";
/** 谁能删见 permissions-delete 能删除：负责人本人（销售、销管、渠运）和系统管理员 */
const 要不到尾 = "；确实要不到的，请客户负责人本人或系统管理员删除";
export const 联系方式空话 = `联系方式是空的，先给联系人补上号码再退回公海${要不到尾}`;
/** 填的是账号名、没有手机号（用户 12-23）：改不好的，说清先去要手机号 */
export const 没手机号尾 = `，没有手机号，先向客户要到手机号再退${要不到尾}`;

/** 这批联系人里另有能用的手机号：只说删掉这一行，不引人删客户 */
export const 删这行尾 = "，删掉这一行再退回公海";

/** 事务外先读号码类型字典（要读设置），再把表交给下面两个 */
export const 退回号码种类表 = 号码种类表;

type 联系人行 = { id: string; name: string; phone: string | null; email: string | null; wechat: string | null; contactMethods: { kind: string; value: string }[] };
const 联系人字段 = { id: true, name: true, phone: true, email: true, wechat: true, contactMethods: { select: { kind: true, value: true } } } as const;

const 带删 = { select: { ...联系人字段, deletedAt: true } } as const;
/** 项目挂的联系人：主联系人 + 项目联系人表（可能是挂靠过来的别家联系人） */
const 项目联系人 = { contact: 带删, contactLinks: { select: { contact: 带删 } } } as const;
type 带删行 = 联系人行 & { deletedAt: Date | null };
function 并进(们: Map<string, 联系人行>, p: { contact: 带删行 | null; contactLinks: { contact: 带删行 }[] }) {
  for (const c of [p.contact, ...p.contactLinks.map((x) => x.contact)]) if (c && !c.deletedAt && !们.has(c.id)) 们.set(c.id, c);
}

/** 这位联系人有没有验得过的手机号（占位号不算；老的 WhatsApp 号码并入手机，按手机号验） */
const 有手机号 = (c: 联系人行): boolean =>
  联系人号码们(c, c.contactMethods).some((x) => ["phone", "whatsapp"].includes(x.kind) && !!x.value.trim() && 验一行号码({ 名: "手机", kind: "phone", 验: "手机号" }, x.value).ok);

/** 一位联系人的号码：返回 [号码个数, 第一句错话] */
function 查联系人(表: 种类表, c: 联系人行, 另有号: boolean): [number, string | null] {
  const 号们 = 联系人号码们(c, c.contactMethods);
  for (const 号 of 号们) {
    const 种 = 表.find((x) => x.kind === 号.kind) ?? { 名: 种类叫法(表, 号.kind), kind: 号.kind };
    // 查的是库里已有的号，占位号这条（P-全局-06）管的是新填，这里照旧放过
    const r = 验一行号码(种, 号.value, { 放过占位: true });
    // 已经撤掉、不认识的类型里存着账号名的（用户 12-23）：同样不算有联系方式
    const 不认识 = !号.kind.startsWith(自定种类前缀) && !内置号码种类.some((x) => x.kind === 号.kind);
    if ((不认识 && 像账号名(号.value)) || (!r.ok && r.error.includes(要手机号话)))
      return [号们.length, `联系人「${c.name || "未注明"}」的${种.名}「${号.value}」是 WhatsApp 用户名${另有号 ? 删这行尾 : 没手机号尾}`];
    // 微信这句不带号码（T-1042）：退的人不一定看得到完整号
    if (!r.ok) return [号们.length, `联系人「${c.name || "未注明"}」的${种.kind === "wechat" ? r.error.replace(/「[\s\S]*」：/, "：") : r.error}${退回补号尾}`];
  }
  return [号们.length, null];
}

/** 一串联系人：没错没空返回 null */
function 判(联系人们: readonly 联系人行[], 表: 种类表): string | null {
  let 个数 = 0;
  const 另有号 = 联系人们.some(有手机号);
  for (const c of 联系人们) {
    const [n, 错] = 查联系人(表, c, 另有号);
    if (错) return 错;
    个数 += n;
  }
  return 个数 ? null : 联系方式空话;
}

/** 客户放回公海前：每位客户 → 退不了的那句话（能退的不在里面） */
export async function 客户退回前查联系方式(db: 库, customerIds: readonly string[], 表: 种类表): Promise<Map<string, string>> {
  const 错们 = new Map<string, string>();
  if (!customerIds.length) return 错们;
  const 客户们 = await db.customer.findMany({
    where: { id: { in: [...customerIds] } },
    select: {
      id: true,
      contacts: { where: { deletedAt: null }, select: 联系人字段 },
      // 跟着客户一起进项目公海的那些项目（没结束、不在公海）挂的联系人也算
      projects: { where: { pooledAt: null, result: null, deletedAt: null }, select: 项目联系人 },
    },
  });
  for (const c of 客户们) {
    const 们 = new Map<string, 联系人行>(c.contacts.map((x) => [x.id, x]));
    for (const p of c.projects) 并进(们, p);
    const 错 = 判([...们.values()], 表);
    if (错) 错们.set(c.id, 错);
  }
  return 错们;
}

/** 项目放回公海前：客户名下联系人 + 项目挂的联系人（去重）。能退返回 null */
export async function 项目退回前查联系方式(db: 库, projectId: string, 表: 种类表): Promise<string | null> {
  const p = await db.project.findUnique({
    where: { id: projectId },
    select: {
      ...项目联系人,
      customer: { select: { contacts: { where: { deletedAt: null }, select: 联系人字段 } } },
    },
  });
  if (!p) return null;
  const 们 = new Map<string, 联系人行>(p.customer.contacts.map((c) => [c.id, c]));
  并进(们, p);
  return 判([...们.values()], 表);
}

// ---------- 退回时把带空格的微信号写回干净值（T-1042） ----------

export const 微信撞号尾 = "的微信号去掉空格后，和别的联系人或客户重复，核对改好再退回公海";
/** 写回前后的联系方式，事务提交后记进客户的资料修改 */
export type 微信写回痕 = { customerId: string; 姓名: string; 前: Parameters<typeof 联系方式文>[0]; 后: Parameters<typeof 联系方式文>[0] };

type 查重库 = Parameters<typeof 联系人查重>[0] & Pick<Prisma.TransactionClient, "contact">;
const 要清 = (v: string | null) => !!v && 清微信(v).值 !== v;

/** 这几位客户名下（没删的）联系人里微信号带空格、去掉后合格的。项目上挂的别家联系人不算：那是别的客户的号 */
async function 要清的联系人(db: 查重库, customerIds: readonly string[]) {
  const 们 = await 分段查(customerIds, (段) => db.contact.findMany({ where: { customerId: { in: 段 }, deletedAt: null }, orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, name: true, customerId: true, phone: true, email: true, wechat: true, contactMethods: { select: { id: true, kind: true, value: true } } },
  }));
  return 们.filter((c) => 要清(c.wechat) || c.contactMethods.some((x) => x.kind === "wechat" && 要清(x.value)));
}

/**
 * 去掉空格后和别的号撞了的：客户 id → 那句话（不带号码、不说撞了谁）。撞了就退不了，照号码全公司唯一。
 * 这批里几位的净值也互相比（库里还没写回，查库比不出来）：照给的先后，前面放得了的占住那个号，后面撞上的拦，和一位一位退结果一样；
 * 同一位客户的两位联系人撞了，这位客户拦
 */
export async function 退回微信撞号(db: 查重库, customerIds: readonly string[]): Promise<Map<string, string>> {
  return 看全部(async () => {
    const 错们 = new Map<string, string>();
    const 们 = customerIds.length ? await 要清的联系人(db, customerIds) : [];
    /** 净值的键 → 这批里哪位客户的哪位联系人占着 */
    const 占 = new Map<string, { 客: string; 人: string }>();
    const 序 = new Map(customerIds.map((id, i) => [id, i]));
    for (const c of 们.sort((a, b) => 序.get(a.customerId)! - 序.get(b.customerId)!)) {
      if (错们.has(c.customerId)) continue;
      const 原们 = [c.wechat, ...c.contactMethods.filter((x) => x.kind === "wechat").map((x) => x.value)].filter(要清);
      const 行们 = [...new Set(原们.map((v) => 清微信(v).值))].map((value) => ({ kind: "wechat", value, numberKey: 联系人号查重键("wechat", value) }));
      if (行们.some((x) => 占.has(x.numberKey) && 占.get(x.numberKey)!.人 !== c.id) || (await 联系人查重(db, 行们, null, c.id, c.customerId)).length) {
        错们.set(c.customerId, `联系人「${c.name || "未注明"}」${微信撞号尾}`);
        for (const [键, x] of 占) if (x.客 === c.customerId) 占.delete(键); // 这位退不了，他前面的联系人占的号放开
        continue;
      }
      for (const x of 行们) 占.set(x.numberKey, { 客: c.customerId, 人: c.id });
    }
    return 错们;
  });
}

/** 真退的那一笔事务里写回（先用 退回微信撞号 核过）。同一位名下已经有干净那一行的，带空格的那行去掉，同联系人表单 */
export async function 退回写回微信(tx: Prisma.TransactionClient, customerIds: readonly string[]): Promise<微信写回痕[]> {
  return 看全部(async () => {
    const 痕们: 微信写回痕[] = [];
    for (const c of customerIds.length ? await 要清的联系人(tx, customerIds) : []) {
      const 留: typeof c.contactMethods = [];
      const 见 = new Set(c.contactMethods.filter((x) => x.kind === "wechat" && !要清(x.value)).map((x) => 联系人号查重键("wechat", x.value)));
      for (const x of c.contactMethods) {
        if (x.kind !== "wechat" || !要清(x.value)) { 留.push(x); continue; }
        const value = 清微信(x.value).值, numberKey = 联系人号查重键("wechat", value);
        if (见.has(numberKey)) { await tx.contactMethod.delete({ where: { id: x.id } }); continue; }
        见.add(numberKey);
        await tx.contactMethod.update({ where: { id: x.id }, data: { value, numberKey } });
        留.push({ ...x, value });
      }
      const wechat = c.wechat ? 清微信(c.wechat).值 : c.wechat;
      if (wechat !== c.wechat) await tx.contact.update({ where: { id: c.id }, data: { wechat } });
      痕们.push({ customerId: c.customerId, 姓名: c.name ?? "", 前: c, 后: { ...c, wechat, contactMethods: 留 } });
    }
    return 痕们;
  });
}

/** 事务提交后留痕：同联系人表单改号码那一行（客户的资料修改）。记不上不影响已经退回的 */
export async function 记退回写回(user: Actor, 痕们: readonly 微信写回痕[]) {
  try {
    for (const x of 痕们) await 记联系号码改动({ user, customerId: x.customerId, 姓名: x.姓名, 前: await 联系方式文(x.前), 后: await 联系方式文(x.后), 摘要注: "退回公海时系统去掉了空格、标签字" });
  } catch (e) {
    console.error("[退回公海] 微信号写回的留痕没记上", e);
  }
}
