/**
 * 联系人「移出」时拍一份整的，挂回时照着还原（T-1358）。
 *
 * 移出是真删 Contact 行，指着他的几处跟着没了。逐个列（prisma/schema.prisma 里指向 Contact 的）：
 *   - ContactCustomer（级联删）：关联的客户            → 快照带
 *   - ProjectContact（级联删）：项目角色、立场         → 快照带
 *   - Project.contactId / brokerContactId（置空）      → 快照带项目 id
 *   - ContactMethod（摘联系人号删掉或置空）            → 快照带整行
 *   - FollowUp.contactId（置空）                       → 原来就记在 followUpIds，不重复带
 *   - Attachment / EntBlocker / EntShareConfirm / EntCustomerMerge 等只存编号、不连外键：行不动，按原编号建回就接上
 *     （附件另在 清孤儿 里把未归属的人算作还在）
 * 性别、生日、爱好、地址在 Contact 行上，也带。
 */
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import type { Prisma } from "@/generated/prisma";
import { readSecretStrict } from "@/lib/secret";
import { 看全部 } from "@/lib/team-scope";
import { 看已删 } from "@/lib/enterprise/soft-delete";

type Tx = Prisma.TransactionClient;
const 类们 = ["phone", "email", "wechat"] as const;
type 类 = (typeof 类们)[number];

type 号 = { kind: string; value: string; numberKey: string; formatStatus: string; region: string | null; createdAt: string };
export type 联系人快照 = {
  fields: { gender: string | null; birthday: string | null; hobby: string | null; address: string | null };
  /** 移出时的老三格：和现在的比，认出人在「未归属」期间改过哪一格 */
  orig: Record<类, string | null>;
  methods: 号[];
  links: { customerId: string; note: string | null; createdAt: string }[];
  projects: { projectId: string; customerId: string; roles: string | null; stance: string | null; createdAt: string }[];
  mainOf: { projectId: string; customerId: string }[];
  brokerOf: { projectId: string; customerId: string }[];
  /** 多出来的号记进备注的那几行：挂回时认这几行，还原号码、备注里去掉 */
  lines: { line: string; value: string; kind?: string }[];
  /** 移出那一刻就和别处重着、或留给了客户本身的号（kind|numberKey）：挂回时不再拦 */
  免查: string[];
  /** 移出那一刻就和回收站里的人同号的（kind|numberKey）：只免回收站那一查，之后被在册的人用了照拦 */
  免查回收?: string[];
};

export const 号标 = (x: { kind: string; numberKey: string }) => `${x.kind}|${x.numberKey}`;

export function 读快照(s: string | null | undefined): 联系人快照 | null {
  if (!s) return null;
  try { return JSON.parse(s) as 联系人快照; } catch { return null; }
}

/** 删之前拍。看不到的项目、回收站里的项目也要记（人不因操作者看不到就丢角色） */
export async function 拍快照(tx: Tx, id: string, 另: Pick<联系人快照, "lines" | "免查" | "免查回收">): Promise<联系人快照> {
  return 看全部(() => 看已删(async () => {
    const c = await tx.contact.findUniqueOrThrow({ where: { id } });
    const 时 = (d: Date) => d.toISOString();
    const 项目列 = { select: { id: true, customerId: true } } as const;
    const 挂着 = (ps: { id: string; customerId: string }[]) => ps.map((p) => ({ projectId: p.id, customerId: p.customerId }));
    return {
      fields: { gender: c.gender, birthday: c.birthday, hobby: c.hobby, address: c.address },
      orig: { phone: c.phone, email: c.email, wechat: c.wechat },
      methods: (await tx.contactMethod.findMany({ where: { contactId: id }, orderBy: { createdAt: "asc" } }))
        .map((m) => ({ kind: m.kind, value: m.value, numberKey: m.numberKey, formatStatus: m.formatStatus, region: m.region, createdAt: 时(m.createdAt) })),
      links: (await tx.contactCustomer.findMany({ where: { contactId: id } })).map((l) => ({ customerId: l.customerId, note: l.note, createdAt: 时(l.createdAt) })),
      projects: (await tx.projectContact.findMany({ where: { contactId: id }, include: { project: 项目列 } }))
        .map((p) => ({ projectId: p.projectId, customerId: p.project.customerId, roles: p.roles, stance: p.stance, createdAt: 时(p.createdAt) })),
      mainOf: 挂着(await tx.project.findMany({ where: { contactId: id }, ...项目列 })),
      brokerOf: 挂着(await tx.project.findMany({ where: { brokerContactId: id }, ...项目列 })),
      ...另,
    };
  }));
}

/**
 * 老三格本身对应的那几行（每格一行，种类对得上的优先）。手机和 WhatsApp 记同一个号时只有手机那行算，
 * WhatsApp 那行照「多出来的号」记进备注，人能单独删掉
 */
export function 主行们<T extends { kind: string; value: string }>(行们: readonly T[], 三: Record<类, string | null>): Partial<Record<类, T>> {
  const 出: Partial<Record<类, T>> = {};
  for (const k of 类们) {
    const v = (三[k] ?? "").trim();
    if (!v) continue;
    const 同值 = 行们.filter((m) => m.value.trim() === v && !Object.values(出).includes(m));
    const 行 = 同值.find((m) => m.kind === k) ?? 同值[0];
    if (行) 出[k] = 行;
  }
  return 出;
}

/**
 * 挂回时的号码几行和备注。人在「未归属」期间改过的格子按现在的：
 *   老三格改了 → 原来那一行换成新号（清空就不要）；备注里某个多出来的号那一行删了 / 改了 → 那个号不还原
 */
export function 还原号码(s: 联系人快照, 现: Record<类, string | null> & { remark: string | null }, 键: (kind: string, v: string) => string) {
  const 文 = (v: string | null | undefined) => (v ?? "").trim();
  const 主 = 主行们(s.methods, s.orig);
  const 备 = (现.remark ?? "").split("\n");
  const 行们: 号[] = [];
  for (const m of s.methods) {
    if (Object.values(主).includes(m)) { 行们.push(m); continue; }
    const 记 = s.lines.find((l) => l.value === m.value && (l.kind ?? m.kind) === m.kind);
    const i = 记 ? 备.map(文).lastIndexOf(文(记.line)) : -1;
    if (i >= 0) 备.splice(i, 1);
    if (i >= 0 || !记) 行们.push(m);
  }
  for (const k of 类们) {
    const 旧 = 文(s.orig[k]), 新 = 文(现[k]);
    if (旧 === 新 || !s.methods.length) continue;
    const i = 主[k] ? 行们.indexOf(主[k]) : -1;
    const 原行 = i >= 0 ? 行们.splice(i, 1)[0] : null;
    const kind = 原行?.kind ?? k;
    if (新 && !行们.some((m) => m.kind === kind && 文(m.value) === 新)) {
      行们.push({ kind, value: 新, numberKey: 键(kind, 新), formatStatus: "ok", region: null, createdAt: 原行?.createdAt ?? new Date().toISOString() });
    }
  }
  return { 行们, remark: 备.join("\n") || null };
}

/** 移出期间这家客户并进了别家（撤回过的不算）：现在是哪一位 */
async function 并到哪(tx: Tx, id: string) {
  const 走过 = new Set<string>();
  while (!走过.has(id)) {
    走过.add(id);
    const 单 = await tx.entCustomerMerge.findFirst({ where: { kind: "客户", fromId: id, status: "已合并" }, select: { intoId: true } });
    if (!单) break;
    id = 单.intoId;
  }
  return id;
}

/**
 * 人建回来以后接上号码、关联客户、项目。挂到别的客户：原客户的关联和项目不带过去。
 * 返回：挂回原客户时，因为项目换了客户、角色没带回的项目有几个
 */
export async function 接回关联(tx: Tx, id: string, s: 联系人快照, 行们: readonly 号[], 客户: string, 原客户: string | null) {
  const 回原处 = 客户 === 原客户;
  const 带 = (customerId: string) => 回原处 || customerId !== 原客户;
  const 没带回 = new Set<string>();
  await 看全部(() => 看已删(async () => {
    for (const m of 行们) {
      // 和客户主号相同的那行移出时留给了客户（contactId 置空），挂回原处认回来，不另建一行
      const 留下的 = 回原处 ? await tx.contactMethod.findFirst({ where: { customerId: 客户, contactId: null, kind: m.kind, numberKey: m.numberKey }, select: { id: true } }) : null;
      if (留下的) await tx.contactMethod.update({ where: { id: 留下的.id }, data: { contactId: id } });
      else await tx.contactMethod.create({ data: { ...m, createdAt: new Date(m.createdAt), customerId: 客户, contactId: id } });
    }
    // 快照里的客户编号换成现在的（并掉的换成并入的那位）；两条关联并成一条时留原本就在那位上的
    const 换 = <T extends { customerId: string }>(xs: readonly T[]) => Promise.all(xs.map(async (x) => ({ ...x, 旧: x.customerId, customerId: await 并到哪(tx, x.customerId) })));
    const links = (await 换(s.links)).sort((a, b) => Number(a.旧 !== a.customerId) - Number(b.旧 !== b.customerId))
      .filter((l, i, all) => all.findIndex((x) => x.customerId === l.customerId) === i);
    for (const l of links) {
      if (!带(l.customerId) || !(await tx.customer.findUnique({ where: { id: l.customerId }, select: { id: true } }))) continue;
      await tx.contactCustomer.create({ data: { contactId: id, customerId: l.customerId, note: l.note, createdAt: new Date(l.createdAt) } });
    }
    /** 项目删了、或换到别的客户下了：跳过 */
    const 项目还在 = async (p: { projectId: string; customerId: string }) => {
      if (!带(p.customerId)) return false;
      const 现 = await tx.project.findFirst({ where: { id: p.projectId }, select: { customerId: true } });
      if (现 && 回原处 && p.customerId === 原客户 && 现.customerId !== p.customerId) 没带回.add(p.projectId);
      return 现?.customerId === p.customerId;
    };
    for (const p of await 换(s.projects)) {
      if (await 项目还在(p)) await tx.projectContact.create({ data: { projectId: p.projectId, contactId: id, roles: p.roles, stance: p.stance, createdAt: new Date(p.createdAt) } });
    }
    // 项目主联系人、居间费承接人：这会儿还空着才接，有人另挑了不抢
    for (const p of await 换(s.mainOf)) if (await 项目还在(p)) await tx.project.updateMany({ where: { id: p.projectId, contactId: null }, data: { contactId: id } });
    for (const p of await 换(s.brokerOf)) if (await 项目还在(p)) await tx.project.updateMany({ where: { id: p.projectId, brokerContactId: null }, data: { brokerContactId: id } });
  }));
  return 没带回.size;
}

/*
  删掉未归属的人以后点「撤销」，快照要跟着回来。里面有号码：交给浏览器的只能是密文（打码、字段权限不因它多露），
  改过一个字也解不开
*/
const 钥 = () => createHash("sha256").update(`unassigned-snapshot:${readSecretStrict()}`).digest();

export function 封快照(s: string | null): string | null {
  if (!s) return null;
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", 钥(), iv);
  const 密 = Buffer.concat([c.update(s, "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), 密]).toString("base64");
}

export function 拆快照(s: unknown): string | null {
  if (typeof s !== "string" || !s) return null;
  try {
    const b = Buffer.from(s, "base64");
    const d = createDecipheriv("aes-256-gcm", 钥(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}
