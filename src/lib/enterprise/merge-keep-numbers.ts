/**
 * 合并客户：两家客户资料里的查重号码（WhatsApp / 微信 / 邮箱 / 国际站买家 ID）都有、又不一样时两个都留（T-1469）。
 * 被并那家的值补成一行联系号码挂在一位联系人名下（按它查重认得出留下那家），档案上的原值清空；
 * 两家都没有联系人的维持原样。类型、规整键、格式状态都用写号的现成函数算。
 */
import { 分段查 } from "@/lib/sql-chunk";
import type { PrismaClient, Prisma } from "@/generated/prisma";
import { 内置号码种类, 验一行号码, 联系人号查重键, 号键变体 } from "@/lib/biz-core/customer-v2";
import { 补的那行, 默认号种类 } from "./default-number";

type 库 = PrismaClient | Prisma.TransactionClient;
export const 档案号格 = ["whatsapp", "wechat", "email", "alibabaId"] as const;
type 格 = (typeof 档案号格)[number];
type 一家 = { id: string; extra?: Partial<Record<格, string | null>> | null };

/** 号挂给谁：被并那家没删的联系人（主联系人优先、再按建得早），没有就留下那家的；都没有 = null */
export async function 号记给谁(db: 库, A: string, B: string): Promise<{ id: string; name: string; 方: "留下" | "并掉" } | null> {
  for (const [customerId, 方] of [[B, "并掉"], [A, "留下"]] as const) {
    const c = await db.contact.findFirst({ where: { customerId, deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }, { id: "asc" }], select: { id: true, name: true } });
    if (c) return { ...c, 方 };
  }
  return null;
}

type 行 = ReturnType<typeof 补的那行>;
/** 这一格的值补成号码行长什么样。WhatsApp 照现行号码规则并进手机号那类；验不过的照原样记、状态照实写 */
export function 算行(k: 格, 原: string): 行 {
  if (k === "whatsapp") return 补的那行(原);
  const 内置 = 内置号码种类[k === "wechat" ? 2 : k === "email" ? 3 : 5];
  const r = 验一行号码({ 名: k, kind: 内置.kind, 验: 内置.验 }, 原, { 放过占位: true });
  if (r.ok) return { kind: 内置.kind, value: r.值, numberKey: r.键, formatStatus: "ok", region: null };
  return { kind: 内置.kind, value: 原, numberKey: 联系人号查重键(内置.kind, 原), formatStatus: "格式错误", region: null };
}

const 电话类 = ["phone", "landline", "whatsapp"];
/** 两家名下（合并前后都算得对）有没有同一个号：没删的联系人（和没挂联系人的）号码行，加联系人老三格 */
export async function 已经有(db: 库, ids: string[], x: 行): Promise<boolean> {
  if (!x.numberKey) return false;
  const 电话 = 电话类.includes(x.kind);
  const 类们 = 电话 ? 电话类 : [x.kind];
  const 变体 = 号键变体(x.numberKey);
  const 行们 = await 分段查(ids, (客段) => 分段查(类们, (类段) => 分段查(变体, (键段) => db.contactMethod.findMany({ where: { customerId: { in: 客段 }, kind: { in: 类段 }, numberKey: { in: 键段 }, OR: [{ contactId: null }, { contact: { deletedAt: null } }] }, take: 1, select: { id: true } }))));
  if (行们.length) return true;
  const 老格 = 电话 ? "phone" : x.kind === "email" ? "email" : x.kind === "wechat" ? "wechat" : null;
  if (!老格) return false;
  const 人们 = await 分段查(ids, (段) => db.contact.findMany({ where: { customerId: { in: 段 }, deletedAt: null, [老格]: { not: null } }, select: { phone: true, email: true, wechat: true } }));
  return 人们.some((c) => 变体.includes(联系人号查重键(电话 ? "phone" : x.kind, c[老格])));
}

/** 两家都有值、又不一样的格里，哪几格要另记一行（规整后是同一个号的：行 = null，只清被并那家）。算 = 这个号写成行的样子，不管要不要建 */
export async function 要另记的号(db: 库, A: 一家, B: 一家): Promise<{ 格: 格; 原值: string; 行: 行 | null; 算: 行 }[]> {
  const 出: { 格: 格; 原值: string; 行: 行 | null; 算: 行 }[] = [];
  const 记过 = new Set<string>();
  for (const k of 档案号格) {
    const a = A.extra?.[k];
    const b = B.extra?.[k];
    if (!a?.trim() || !b?.trim() || a === b) continue;
    const x = 算行(k, b);
    const 键 = `${电话类.includes(x.kind) ? "phone" : x.kind}:${x.numberKey || x.value}`;
    const 甲 = 算行(k, a);
    const 同 = (!!x.numberKey && 号键变体(x.numberKey).includes(甲.numberKey)) || 记过.has(键) || (await 已经有(db, [A.id, B.id], x));
    记过.add(键);
    出.push({ 格: k, 原值: b, 行: 同 ? null : x, 算: x });
  }
  return 出;
}

/** 联系人老三格里的一个值补成号码行长什么样 */
export const 格成行 = (格: "phone" | "email" | "wechat", 值: string): 行 => (格 === "phone" ? 补的那行(值) : 算行(格, 值));

/** 合并单明细里记的：原值 = 被并那家档案上清掉的值；contactId = 号挂在谁名下；新 = 真新建了行（不是本来就有同一个号） */
export type 号留 = { 格: 格; 原值: string; kind: string; value: string; contactId: string; 新?: boolean };

/**
 * 这位名下一行号码都没有的：先把电话 / 邮箱 / 微信格补成行。联系人表单只认号码行，只补新号的话，原样保存一次老号就没了。
 * value 照格里原样记（表单交回来一字不差才原样留着）；比 早于 早 1 毫秒，保存时同类里老号仍排第一、还在三格里
 */
export async function 老格补成行(tx: Prisma.TransactionClient, customerId: string, contactId: string, 早于: Date): Promise<void> {
  if (await tx.contactMethod.count({ where: { contactId } })) return;
  const 人 = await tx.contact.findUnique({ where: { id: contactId }, select: { phone: true, email: true, wechat: true } });
  for (const 格 of ["phone", "email", "wechat"] as const) {
    const value = 人?.[格];
    if (!value?.trim()) continue;
    await tx.contactMethod.create({ data: { ...格成行(格, value), value, customerId, contactId, createdAt: new Date(早于.getTime() - 1) } });
  }
}

export function 同号(kind: string, a: string, b: string | null): boolean {
  const 键 = 联系人号查重键(kind, a);
  return a === b || (!!键 && 号键变体(键).includes(联系人号查重键(kind, b)));
}

/** 事务里、联系人都挪完（合成一位也合完）之后调：补行、清被并那家的格，返回要记进明细的 */
export async function 两个号都留(tx: Prisma.TransactionClient, A: 一家, B: 一家, contactId: string, 现在: Date): Promise<号留[]> {
  const 出: 号留[] = [];
  for (const x of await 要另记的号(tx, A, B)) {
    if (x.行) {
      await 老格补成行(tx, A.id, contactId, 现在);
      // 不卡每人号码上限（总控定）：卡了这个号按哪家都查不到
      await tx.contactMethod.create({ data: { ...x.行, customerId: A.id, contactId, createdAt: 现在 } });
    }
    出.push({ 格: x.格, 原值: x.原值, kind: x.算.kind, value: x.算.value, contactId, ...(x.行 ? { 新: true } : {}) });
  }
  if (出.length) await tx.customerExtra.update({ where: { customerId: B.id }, data: Object.fromEntries(出.map((x) => [x.格, null])) });
  return 出;
}
