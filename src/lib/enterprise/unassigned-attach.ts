/**
 * 未归属联系人：移出前盘号、挂回时照原样建回并查重（从客户详情的 actions.ts 原样搬出，T-1358 这一车超行数上限）。
 * 只给服务端用，不是对外动作；判权仍在调用它的动作里。
 */
import { 分段写 } from "@/lib/sql-chunk";
import type { 规整 } from "@/app/(app)/customers/[id]/contact-input";
import type { Prisma } from "@/generated/prisma";
import { prisma, defaultClient } from "@/lib/prisma";
import { 读的我 } from "@/lib/team-scope";
import { 号键 } from "@/lib/phone";
import { 有规矩 } from "@/lib/house-rules";
import { 种类叫法, 号码种类表 } from "@/lib/enterprise/customer-v2-db";
import { 联系人查重, 联系人撞号话, 联系人回收站撞, 联系人回收站撞话 } from "@/lib/enterprise/contact-dedupe";
import { 记主客户挂靠 } from "@/lib/enterprise/contact-main-link";
import { 读快照, 还原号码, 主行们, 接回关联, 号标 } from "@/lib/enterprise/unassigned-snapshot";

/**
 * 「主要联系人」全客户只能有一个。
 * 原本只是照着表单写 isPrimary，谁都能把自己那条勾成主要，
 * 两个人各自勾一条就会同时存在两个主要联系人；详情页按 isPrimary 倒序取第一条，
 * 显示哪一个取决于创建顺序，看上去像是对方的修改没生效。
 */
export async function 只留这一个关键(tx: Prisma.TransactionClient, customerId: string, id: string) {
  await tx.contact.updateMany({
    where: { customerId, id: { not: id }, isPrimary: true },
    data: { isPrimary: false },
  });
}

/**
 * 把一位未归属的人挂到某位客户下面：Contact 里按原 id 建回来，UnassignedContact 那行删掉。
 * 挂回的正是原来那位时，原来指着他的跟进记录也接回去（只接这会儿还空着的——
 * 移出之后有人在那条跟进上另挑了联系人，就不抢回来）。挂到别人下面时不接：那几条是原来那位的跟进。
 */
export async function 挂上(
  tx: Prisma.TransactionClient,
  u: { id: string; fromCustomerId: string | null; followUpIds: string | null; snapshot?: string | null; createdAt: Date; createdById?: string | null } & ReturnType<typeof 规整>,
  customerId: string,
  isPrimary: boolean,
) {
  const 快 = 读快照(u.snapshot); // 没有快照的老行：照原来只建这几格
  const 号 = 快 ? 还原号码(快, u, 挂回号键) : null;
  await tx.contact.create({
    data: {
      id: u.id, name: u.name, position: u.position, phone: u.phone, email: u.email, wechat: u.wechat, remark: 号 ? 号.remark : u.remark,
      ...快?.fields,
      isPrimary, customerId, createdAt: u.createdAt,
      // 贡献人（P-挂靠-03）：移出时记下的原贡献人带回来，永久保留
      ...(u.createdById ? { createdById: u.createdById } : {}),
    },
  });
  const 没带回 = !快 ? 0 : await 接回关联(tx, u.id, 快, 号!.行们, customerId, u.fromCustomerId);
  await 记主客户挂靠(tx, u.id, customerId); // 主客户挂靠行（T-0445）
  if (isPrimary) await 只留这一个关键(tx, customerId, u.id);
  const 跟进 = u.fromCustomerId === customerId ? (JSON.parse(u.followUpIds ?? "[]") as string[]) : [];
  if (跟进.length) {
    await 分段写(跟进, (段) => tx.followUp.updateMany({ where: { id: { in: 段 }, customerId, contactId: null }, data: { contactId: u.id } }));
  }
  await tx.unassignedContact.delete({ where: { id: u.id } });
  return 没带回;
}

export const 挂回号键 = (kind: string, v: string) => (kind === "email" || kind === "wechat" ? v.trim().toLowerCase() : 号键(v));

/**
 * 移出期间号码被别人用了：和新建联系人同一套撞号规则，说清撞哪个号；人和快照原样留在未归属。
 * 只查快照带回来的号（移出那刻就重着的不拦）；没有快照的老行照原来不查
 */
export async function 挂回查重(u: Parameters<typeof 挂上>[1], customerId: string) {
  const 快 = 有规矩("线索分配") ? 读快照(u.snapshot) : null;
  const 新的 = 快 ? 还原号码(快, u, 挂回号键).行们.filter((x) => !快.免查.includes(号标(x))) : [];
  const 读我 = 新的.length ? await 读的我(defaultClient) : null;
  if (!新的.length) return { 新的, 读我, 挡: null };
  const 表 = await 号码种类表();
  const 撞了 = await 联系人查重(defaultClient, 新的, 读我, u.id, customerId);
  const 回收站 = 撞了.length ? null : await 联系人回收站撞(prisma, 新的.filter((x) => !快!.免查回收?.includes(号标(x))));
  if (!撞了.length && !回收站) return { 新的, 读我, 挡: null };
  const 撞号 = 撞了[0]?.value ?? 回收站!.值;
  // 同一个号可能手机格和备注里的 WhatsApp 行都记着：点名是哪一行
  const 备行 = (u.remark ?? "").split("\n").map((x) => x.trim());
  const 同号行 = 快!.lines.filter((l) => l.value === 撞号 && 备行.includes(l.line.trim()));
  const 在备注 = 同号行.length ? `备注里的${同号行.map((l) => `「${l.line}」`).join("、")}也记着这个号，不用它请删掉这一行。` : "";
  const error = 撞了.length ? `${联系人撞号话(撞了, (k) => 种类叫法(表, k), customerId)}${在备注}` : `${撞号}：${联系人回收站撞话}${在备注}`;
  return { 新的, 读我, 挡: { ok: false as const, error, ...(撞了.length ? { 撞了 } : {}) } };
}

/** 移出一位联系人前盘一遍他的号：备注里要记哪几行、哪几个号挂回时不查 */
export async function 移出前盘号(id: string, c: { customerId: string; phone: string | null; email: string | null; wechat: string | null; remark: string | null }) {
  // 子表里主表三格以外的号（WhatsApp、座机…）：移出后不再挂在客户上（审核 11-18 P1-4），记进未归属那行的备注，挂回来时人看得到
  const 子表号 = await prisma.contactMethod.findMany({ where: { contactId: id }, orderBy: { createdAt: "asc" }, select: { kind: true, value: true } });
  const 主行 = Object.values(主行们(子表号, c));
  const 别的号 = 子表号.filter((m) => !主行.includes(m));
  const 种类表 = 别的号.length ? await 号码种类表() : [];
  const 移出备注 = [c.remark, ...别的号.map((m) => `${种类叫法(种类表, m.kind)}：${m.value}`)].filter(Boolean).join("\n") || null;
  // 移出那一刻就和别人重着的号、和客户主号相同留给客户的号：挂回时不算「被别人用了」
  const 全号 = await prisma.contactMethod.findMany({ where: { contactId: id }, select: { kind: true, value: true, numberKey: true } });
  const 免查: string[] = [];
  const 免查回收: string[] = [];
  for (const m of 全号) {
    if ((await 联系人查重(defaultClient, [m], null, id, c.customerId)).length) 免查.push(号标(m));
    if (await 联系人回收站撞(prisma, [m])) 免查回收.push(号标(m));
  }
  const lines = 别的号.map((m) => ({ line: `${种类叫法(种类表, m.kind)}：${m.value}`, value: m.value, kind: m.kind }));
  return { 移出备注, 全号, 免查, 免查回收, lines };
}
