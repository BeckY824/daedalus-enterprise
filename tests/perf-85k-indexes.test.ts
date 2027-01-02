/**
 * 迁移 137（8.5 万客户提速，11-14）的七个索引：建上了、查询计划真用上了、换写法的号码搜索结果和原来一模一样。
 * 计划这几条是先写的：没有这几个索引时 SQLite（没统计信息）会挑 deletedAt 索引再整表排序、号码搜索每行现算 20 层 replace。
 * 「Prisma 实际发出的语句」那组拿另开的、记 query 日志的客户端截下真句子再 EXPLAIN：(deletedAt, createdAt, id)、(deletedAt, occurredAt)
 * 会把「按负责人筛」「跟进按类型筛」带去顺着扫再挑（审查 11-14），两条带等值列打头的索引把它们拉回来，这里钉住。
 * 第三轮（11-14）没加索引，改的是写法：客户详情时间线、跟进数，计划在下面「第三轮」那组钉着。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 号键SQL, 号键索引名 } from "@/lib/biz-core/phone-dedupe";
import { 号键 } from "@/lib/phone";
import { 包含模式, 客户号码SQL, 客户关键词SQL, 设三字索引, 子表号码联系人SQL } from "@/lib/biz-core/search-keyword";
import { PrismaClient } from "@/generated/prisma";
import { 加上限定, 看全部 } from "@/lib/team-scope";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 客户筛选条件 } from "@/lib/enterprise/customer-list-query";
import { 等日志齐 } from "./query-log";
import { 最近一句取法 } from "@/lib/enterprise/customer-follow-feed";
import { 回收认跟进SQL, 回收认的最近跟进们 } from "@/lib/biz-core/reclaim-day";
import { 最近在跟SQL } from "@/lib/project-core/follow-needs-project";

const 迁移 = fs.readFileSync(new URL("../migrations/137-perf-85k-indexes.sql", import.meta.url), "utf8");
const 迁移138 = fs.readFileSync(new URL("../migrations/138-perf-85k-indexes-2.sql", import.meta.url), "utf8");

async function 计划(sql: string, ...值: unknown[]): Promise<string> {
  const rows = await prisma.$queryRawUnsafe<{ detail: string }[]>(`EXPLAIN QUERY PLAN ${sql}`, ...值);
  return rows.map((r) => r.detail).join("\n");
}

const 号们 = ["138 0013 8000", "138-0013-8001", "（139）0013８002", "+86 13900138003", "13700138004", "137—0013—8005", "", "abc 138"];

beforeAll(async () => {
  // 这里钉的是 GLOB 那条路（词短、带大小写时照旧走）；三字索引那条路见 search-trigram.test.ts
  设三字索引(false);
  delete process.env.CRM_ENTERPRISE;
  await resetDb();
  await prisma.user.create({ data: { id: "u-idx", email: "idx@x.com", name: "我", password: "x", role: "ADMIN" } });
  for (const [i, phone] of 号们.entries()) {
    const c = await prisma.customer.create({ data: { name: `客户${i}`, phone, salesOwnerId: "u-idx" } });
    const t = await prisma.contact.create({ data: { customerId: c.id, name: `联系人${i}` } });
    // 子表：挂在联系人上的手机 / WhatsApp 算，邮箱和客户本身的号（contactId 空）不算
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: t.id, kind: i % 2 ? "whatsapp" : "phone", value: 号们[(i + 3) % 号们.length] || "1", numberKey: "k" } });
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: null, kind: "phone", value: "15500138009", numberKey: "k" } });
    await prisma.contactMethod.create({ data: { customerId: c.id, contactId: t.id, kind: "email", value: "13800138000@x.com", numberKey: "k" } });
    await prisma.customerPool.create({ data: { customerId: c.id, at: new Date(Date.UTC(2026, 9, 1 + (i % 3))) } });
    await prisma.followUp.create({ data: { customerId: c.id, type: "PHONE", ownerId: "u-idx", title: "跟进", content: "跟进", occurredAt: new Date(Date.UTC(2026, 9, 1 + i)) } });
  }
});

afterAll(async () => {
  设三字索引(undefined);
  await resetDb();
});

describe("迁移 137 的索引", () => {
  it("七个都建上了；号码子表那个的式子和 号键SQL('\"value\"') 原样一致", async () => {
    const 有 = (await prisma.$queryRawUnsafe<{ name: string }[]>(`SELECT name FROM sqlite_master WHERE type = 'index'`)).map((r) => r.name);
    for (const n of ["CustomerPool_at_customerId_idx", "Customer_deletedAt_createdAt_id_idx", "Customer_salesOwnerId_deletedAt_createdAt_id_idx", "FollowUp_deletedAt_occurredAt_idx", "FollowUp_type_deletedAt_occurredAt_ownerId_idx", "FollowUp_customerId_deletedAt_type_ownerId_idx", "ContactMethod_kind_valueKey2_idx"]) expect(有).toContain(n);
    expect(迁移).toContain(`ON "ContactMethod"("kind", ${号键SQL('"value"')}, "customerId", "contactId");`);
    // 迁移 138（第二轮）
    expect(有).toContain("Customer_referrerCustomerId_deletedAt_createdAt_idx");
    expect(迁移138).toContain(`CREATE INDEX IF NOT EXISTS "Customer_referrerCustomerId_deletedAt_createdAt_idx" ON "Customer"("referrerCustomerId", "deletedAt", "createdAt");`);
  });

  it("查询计划：公海按入池时间翻页、客户按建档时间翻页、跟进按发生时间取前几条都顺着新索引走，不整表排序", async () => {
    const 公海 = await 计划(`SELECT c.id FROM "CustomerPool" p CROSS JOIN "Customer" c WHERE c.id = p."customerId" AND c."deletedAt" IS NULL ORDER BY p."at" DESC, p."customerId" ASC LIMIT 20 OFFSET 0`);
    expect(公海).toContain("CustomerPool_at_customerId_idx");
    expect(公海).not.toContain("TEMP B-TREE");
    const 客户 = await 计划(`SELECT id FROM "Customer" WHERE "deletedAt" IS NULL ORDER BY "createdAt" DESC, "id" DESC LIMIT 20 OFFSET 0`);
    expect(客户).toContain("Customer_deletedAt_createdAt_id_idx");
    expect(客户).not.toContain("TEMP B-TREE");
    const 跟进 = await 计划(`SELECT id FROM "FollowUp" WHERE "deletedAt" IS NULL ORDER BY "occurredAt" DESC LIMIT 300`);
    expect(跟进).toContain("FollowUp_deletedAt_occurredAt_idx");
    expect(跟进).not.toContain("TEMP B-TREE");
    const 公海跟进 = await 计划(`SELECT COUNT(*) FROM "CustomerPool" p CROSS JOIN "Customer" c CROSS JOIN "FollowUp" f WHERE c.id = p."customerId" AND f."customerId" = p."customerId" AND c."deletedAt" IS NULL AND f."deletedAt" IS NULL AND f."type" = ?`, "PHONE");
    expect(公海跟进).toMatch(/COVERING INDEX FollowUp_customerId_deletedAt_type_ownerId_idx/);
  });

  it("查询计划：号码搜索的客户电话读号键索引、联系人子表读新的表达式索引", async () => {
    const w = (await 客户号码SQL("138 0013"))!;
    const p = await 计划(`SELECT c.id FROM "Customer" c WHERE ${w.sql}`, ...w.values);
    expect(p).toContain(号键索引名);
    expect(p).toContain("ContactMethod_kind_valueKey2_idx");
  });

  it("号码关键词的联系人子表钉成 CROSS JOIN（子表在外层）：正式库有 sqlite_stat1 时规划器否则会把 Contact 放外层、走 contactId 索引（200–270ms → 20–74ms）；本库没统计信息复现不了，只钉写法，索引照样读", async () => {
    const w = (await 客户号码SQL("138 0013"))!;
    expect(w.sql).toContain('FROM "ContactMethod" m CROSS JOIN "Contact" mt');
    expect(w.sql).not.toContain("INDEXED BY");
  });

  it("全局搜索联系人组、AI 找人的子表号码查询走表达式索引，不写 INDEXED BY", async () => {
    const sql = 子表号码联系人SQL("池外");
    expect(sql).toContain('FROM "ContactMethod" m CROSS JOIN "Contact" mt');
    expect(sql).toContain("'landline'");
    expect(sql).not.toContain("INDEXED BY");
    const p = await 计划(sql, "*1380013*");
    expect(p).toContain("ContactMethod_kind_valueKey2_idx");
    const 整 = 子表号码联系人SQL("池内", 2);
    expect(await 计划(整, "13800138000", "8613800138000")).toContain("ContactMethod_kind_valueKey2_idx");
  });
});

describe("查询计划：Prisma 实际发出的语句", () => {
  type 句 = { query: string; params: string };
  const 截 = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `${process.env.DATABASE_URL}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  const 句们: 句[] = [];
  (截 as unknown as { $on: (e: "query", f: (q: 句) => void) => void }).$on("query", (q) => 句们.push({ query: q.query, params: q.params }));
  const 限 = 加上限定(截);
  const 业务员 = "u-idx-sales";

  beforeAll(async () => {
    await prisma.user.create({ data: { id: 业务员, email: "idx-sales@x.com", name: "业务员", password: "x", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: 业务员, bizRole: "sales" } });
    await prisma.setting.create({ data: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  });
  afterAll(async () => {
    delete process.env.CRM_ENTERPRISE;
    忘掉企业版范围();
    await 截.$disconnect();
  });

  /** 以某人身份跑一次，截下最后一句查 表 的 SELECT，EXPLAIN 它 */
  async function 真计划(谁: string, 表: "Customer" | "FollowUp", fn: () => Promise<unknown>): Promise<{ sql: string; 计划: string }> {
    process.env.CRM_ENTERPRISE = "1";
    忘掉企业版范围();
    // query 日志可能比结果晚到（见 tests/query-log.ts）：清之前先等前面的到齐、跑完再等齐了才找，不然取到的是空的或上一段的
    await 等日志齐(截, 句们);
    句们.length = 0;
    await 以谁的身份(谁, fn);
    await 等日志齐(截, 句们);
    const 主 = 句们.filter((q) => q.query.startsWith("SELECT") && q.query.includes(`FROM \`main\`.\`${表}\``)).at(-1);
    expect(主, `没截到查 ${表} 的句子`).toBeTruthy();
    return { sql: 主!.query, 计划: await 计划(主!.query, ...JSON.parse(主!.params)) };
  }
  const 客户页 = (sp: Record<string, string>) => async () => 限.customer.findMany({ where: await 客户筛选条件(sp), orderBy: [{ createdAt: "desc" }, { id: "desc" }], skip: 0, take: 20, select: { id: true } });
  const 跟进页 = (where: Record<string, string>) => () => 限.followUp.findMany({ where, orderBy: { occurredAt: "desc" }, take: 300, select: { id: true } });

  it("客户列表：没设角色的、业务员「我的客户」走负责人打头的、不整表排序；按负责人筛走负责人打头的索引", async () => {
    // u-idx 在「按组织看客户」开着时没设业务角色 = 只看公海；第二轮（11-14）起带「不在公海」只剩「负责人 IN 空名单」，走负责人打头的、直接空。
    // 看全部的人顺 (deletedAt, createdAt, id) 那条由下面「他推荐来的人」里的总管理钉着
    const 老板 = await 真计划("u-idx", "Customer", 客户页({}));
    expect(老板.计划).toContain("Customer_salesOwnerId_deletedAt_createdAt_id_idx");
    expect(老板.计划).not.toContain("TEMP B-TREE");
    // 业务员：第二轮（11-14）起查询带「不在公海」时限定层不再拼「OR 在公海」那支，只剩「负责人是我」——走负责人打头的，不整表排序
    const 我的 = await 真计划(业务员, "Customer", 客户页({}));
    expect(我的.sql).toMatch(/`salesOwnerId` IN \(\?\)/);
    expect(我的.sql).not.toMatch(/`salesOwnerId` IN \(\?\) OR/);
    expect(我的.计划).toContain("Customer_salesOwnerId_deletedAt_createdAt_id_idx");
    expect(我的.计划).not.toContain("TEMP B-TREE");
    // 按负责人筛（老板挑一个人 / 业务员自己筛自己）：salesOwnerId = ? 不带 OR，必须走负责人打头的，不能顺 (deletedAt, createdAt, id) 扫再挑人
    for (const [谁, 筛谁] of [["u-idx", 业务员], [业务员, 业务员]]) {
      const 按人 = await 真计划(谁, "Customer", 客户页({ salesOwnerId: 筛谁 }));
      expect(按人.sql).toContain("`salesOwnerId` = ?");
      expect(按人.计划).toContain("Customer_salesOwnerId_deletedAt_createdAt_id_idx");
      expect(按人.计划).not.toContain("Customer_deletedAt_createdAt_id_idx");
      expect(按人.计划).not.toContain("TEMP B-TREE");
    }
  });

  it("跟进记录页：不筛顺 (deletedAt, occurredAt)；按类型筛走类型打头的、不顺 (deletedAt, occurredAt) 扫；类型 + 成员照旧走 (ownerId, occurredAt)", async () => {
    for (const 谁 of ["u-idx", 业务员]) {
      const 不筛 = await 真计划(谁, "FollowUp", 跟进页({}));
      expect(不筛.计划).toContain("FollowUp_deletedAt_occurredAt_idx");
      expect(不筛.计划).not.toContain("TEMP B-TREE");
      const 按类型 = await 真计划(谁, "FollowUp", 跟进页({ type: "VISIT" }));
      expect(按类型.sql).toContain("`type` = ?");
      expect(按类型.计划).toContain("FollowUp_type_deletedAt_occurredAt_ownerId_idx");
      expect(按类型.计划).not.toContain("FollowUp_deletedAt_occurredAt_idx");
      expect(按类型.计划).not.toContain("TEMP B-TREE");
      const 类型成员 = await 真计划(谁, "FollowUp", 跟进页({ type: "PHONE", ownerId: "u-idx" }));
      expect(类型成员.计划).toContain("FollowUp_ownerId_occurredAt_idx");
    }
    // 看得到的跟进数不限定的那句（lib/biz-core/scope-sql.ts 走 Prisma count）：类型 + 成员同样不被类型那条抢走
    const 数 = await 真计划("u-idx", "FollowUp", () => 限.followUp.count({ where: { type: "PHONE", ownerId: "u-idx" } }));
    expect(数.计划).toContain("FollowUp_ownerId_occurredAt_idx");
  });

  /** 第二轮（11-14）：业务员名下几位不在公海的客户 + 一位看全部的总管理，两种身份都能看到这几位 */
  const 总管理 = "u-idx-boss";
  async function 备名下客户(): Promise<string[]> {
    if (!(await prisma.user.findUnique({ where: { id: 总管理 } }))) {
      await prisma.user.create({ data: { id: 总管理, email: "idx-boss@x.com", name: "总管理", password: "x", role: "SALES" } });
      await prisma.entMember.create({ data: { userId: 总管理, bizRole: "director" } });
    }
    const 有 = await prisma.customer.findMany({ where: { salesOwnerId: 业务员, pool: null }, select: { id: true }, orderBy: { id: "asc" } });
    if (有.length) return 有.map((c) => c.id);
    const ids: string[] = [];
    for (let i = 0; i < 4; i++) ids.push((await prisma.customer.create({ data: { name: `名下${i}`, phone: `1370000010${i}`, salesOwnerId: 业务员 } })).id);
    return ids;
  }

  it("记录页窄名单每位最近一条跟进（@pane/panes.tsx，第二轮 11-14）：先按 customerId 排走 (customerId, …) 索引，不顺 (deletedAt, occurredAt) 扫全部跟进；截出来的那条不变", async () => {
    const 客户们 = await 备名下客户();
    // 每位挂三条、时间打乱：最近那条必须是 occurredAt 最大的
    for (const [i, id] of 客户们.entries()) {
      for (const d of [3, 20 - i, 9]) await prisma.followUp.create({ data: { customerId: id, type: "VISIT", ownerId: 业务员, title: `第${d}天`, content: `第${d}天`, occurredAt: new Date(Date.UTC(2026, 9, d)) } });
    }
    const 取 = (orderBy: object) => async () => 限.customer.findMany({ where: { id: { in: 客户们 } }, select: { id: true, followUps: { orderBy: orderBy as never, take: 1, select: { content: true, type: true } } } });
    for (const 谁 of [总管理, 业务员]) {
      // 改前那种写法确实会被 (deletedAt, occurredAt) 抢走：这条红了说明 SQLite 选法变了，下面那条也要重看
      const 旧 = await 真计划(谁, "FollowUp", 取({ occurredAt: "desc" }));
      expect(旧.计划).toContain("FollowUp_deletedAt_occurredAt_idx");
      const 新 = await 真计划(谁, "FollowUp", 取([{ customerId: "asc" }, { occurredAt: "desc" }]));
      expect(新.sql).toMatch(/`customerId` IN \(/);
      expect(新.计划).not.toContain("FollowUp_deletedAt_occurredAt_idx");
      expect(新.计划).toMatch(/FollowUp_customerId_/);
    }
    // 截出来的那条：和只按时间排时一样，都是各位 occurredAt 最大的那条
    const 新行 = await 以谁的身份(业务员, 取([{ customerId: "asc" }, { occurredAt: "desc" }]));
    const 旧行 = await 以谁的身份(业务员, 取({ occurredAt: "desc" }));
    expect(新行.length).toBe(客户们.length);
    const 按id = (rs: typeof 新行) => Object.fromEntries(rs.map((r) => [r.id, r.followUps[0]?.content ?? null]));
    expect(按id(新行)).toEqual(按id(旧行));
    const 全 = await prisma.followUp.findMany({ where: { customerId: { in: 客户们 } }, select: { customerId: true, content: true, occurredAt: true } });
    for (const id of 客户们) expect(按id(新行)[id]).toBe(全.filter((f) => f.customerId === id).sort((a, b) => +b.occurredAt - +a.occurredAt)[0].content);
  });

  it("客户列表「最近跟进」那一句（员工反馈 2I，customer-follow-feed.ts 最近一句取法）：一页一句、走 (customerId, occurredAt)，不顺 (deletedAt, occurredAt) 扫全部跟进；挑出来的是各位最晚那条", async () => {
    const 客户们 = await 备名下客户();
    if (!(await prisma.followUp.count({ where: { customerId: { in: 客户们 } } }))) {
      for (const [i, id] of 客户们.entries()) {
        for (const d of [3, 20 - i, 9]) await prisma.followUp.create({ data: { customerId: id, type: "VISIT", ownerId: 业务员, title: `第${d}天`, content: `第${d}天`, occurredAt: new Date(Date.UTC(2026, 9, d)) } });
      }
    }
    // 跟着各位真正的最近跟进写 lastFollowAt（下界取这一页最早的那位）
    for (const id of 客户们) {
      const f = await prisma.followUp.findFirst({ where: { customerId: id }, orderBy: { occurredAt: "desc" }, select: { occurredAt: true } });
      await prisma.customer.update({ where: { id }, data: { lastFollowAt: f!.occurredAt } });
    }
    const 行们 = await prisma.customer.findMany({ where: { id: { in: 客户们 } }, select: { id: true, lastFollowAt: true } });
    const 取法 = 最近一句取法([...行们, { id: "从没跟进", lastFollowAt: null }])!;
    expect(取法.where.customerId.in).toEqual(行们.map((r) => r.id));
    // 真代码在 看全部 里跑（不加限定）；看全部的总管理发出去的句子同样不带限定，业务员那句带着限定也照走 (customerId, …)
    for (const 谁 of [总管理, 业务员]) {
      const 新 = await 真计划(谁, "FollowUp", () => 限.followUp.findMany(取法));
      expect(新.sql).toMatch(/`customerId` IN \(/);
      expect(新.计划).toMatch(/FollowUp_customerId_/);
      expect(新.计划).not.toContain("FollowUp_deletedAt_occurredAt_idx");
    }
    // 带上 occurredAt 上下界的写法会被 (deletedAt, occurredAt) 抢走、再整段排序（所以取法里不带，读回来再滤「不晚于现在」）：这条红了说明 SQLite 选法变了，可以重看
    const 带时间 = await 真计划(总管理, "FollowUp", () => 限.followUp.findMany({ ...取法, where: { ...取法.where, occurredAt: { gte: new Date(Date.UTC(2026, 9, 1)), lte: new Date() } } }));
    expect(带时间.计划).toContain("FollowUp_deletedAt_occurredAt_idx");
    const 读回 = await 看全部(() => 限.followUp.findMany(取法));
    const 首条 = new Map<string, string>();
    for (const f of 读回) if (!首条.has(f.customerId)) 首条.set(f.customerId, f.content);
    const 全 = await prisma.followUp.findMany({ where: { customerId: { in: 客户们 } }, select: { customerId: true, content: true, occurredAt: true } });
    for (const id of 客户们) expect(首条.get(id)).toBe(全.filter((f) => f.customerId === id).sort((a, b) => +b.occurredAt - +a.occurredAt)[0].content);
    expect(最近一句取法([{ id: "x", lastFollowAt: null }])).toBeNull();
  });

  it("记沟通候选的「最近在跟」（follow-needs-project.ts 最近在跟们）：从挂接表按项目进、沟通按主键取，deletedAt、type、occurredAt 加一元加号，没统计信息也不扫全部沟通", async () => {
    const sql = 最近在跟SQL(3);
    const p = await 计划(sql, "a", "b", "c", 0);
    expect(p).toMatch(/SEARCH f USING INDEX sqlite_autoindex_FollowUp_1 \(id=\?\)/);
    expect(p).toMatch(/SEARCH fp USING (COVERING )?INDEX \S+ \(projectId=\?\)/);
    expect(p).not.toMatch(/FollowUp_(deletedAt|type|occurredAt)/);
    expect(p).not.toContain("SCAN f");
    expect(sql).toContain('+f."deletedAt" IS NULL');
    expect(sql).toContain('+f."type" NOT IN');
    expect(sql).toContain('+f."occurredAt" <= ?');
  });

  it("超时回收认的客户最近跟进（lib/project/db.ts 回收认的最近跟进们，E-318 复审 M1）：一批一句裸 SQL 只按 customerId IN 走 (customerId, …)，deletedAt、occurredAt 加一元加号；原来那句 groupBy 被 (deletedAt, occurredAt) 抢走", async () => {
    const 客户们 = await 备名下客户();
    expect(客户们.length).toBeGreaterThanOrEqual(3);
    const sql = 回收认跟进SQL(客户们.length);
    expect(sql).toContain('+f."deletedAt" IS NULL');
    expect(sql).toContain('+f."occurredAt" <= ?');
    const 新 = await 计划(sql, ...客户们, Date.now());
    expect(新).toMatch(/FollowUp_customerId_/);
    expect(新).not.toContain("FollowUp_deletedAt_occurredAt_idx");
    expect(新).not.toContain("SCAN f");
    // 改前那种写法（groupBy 带 deletedAt: null、occurredAt lte）确实走 (deletedAt, occurredAt)：这条红了说明 SQLite 选法变了，可以重看
    const 旧 = await 真计划(总管理, "FollowUp", () => 限.followUp.groupBy({ by: ["customerId"], where: { customerId: { in: 客户们 }, afterSale: true, deletedAt: null, occurredAt: { lte: new Date() } }, _max: { occurredAt: true } }));
    expect(旧.计划).toContain("FollowUp_deletedAt_occurredAt_idx");
    // 真代码跑得通：这几位都没有售后回访，一位都不换（时间参数按毫秒比较对不对，由 ent-after-sale-visit「未来普通」那条守）
    const 客们 = await prisma.customer.findMany({ where: { id: { in: 客户们 } }, select: { id: true, lastFollowAt: true } });
    expect((await 回收认的最近跟进们(客们.map((c) => ({ customerId: c.id, lastFollowAt: c.lastFollowAt ?? new Date() })))).size).toBe(0);
  });

  it("客户详情「他推荐来的人」（迁移 138）：referrerCustomerId IN (?) ORDER BY createdAt 走 (referrerCustomerId, deletedAt, createdAt)，不顺 (deletedAt, createdAt, id) 扫；客户列表翻页、按负责人筛照旧", async () => {
    const [上家] = await 备名下客户();
    await prisma.customer.create({ data: { name: "下家", phone: "13900000099", salesOwnerId: 业务员, referrerCustomerId: 上家 } });
    for (const 谁 of [总管理, 业务员]) {
      const r = await 真计划(谁, "Customer", () => 限.customer.findUnique({ where: { id: 上家 }, include: { referrals: { select: { id: true, name: true, followStatus: true }, orderBy: { createdAt: "desc" } } } }));
      expect(r.sql).toMatch(/`referrerCustomerId` IN \(\?\)/);
      expect(r.计划).toContain("Customer_referrerCustomerId_deletedAt_createdAt_idx");
      // 列表第 1 页、按负责人筛：不被新索引带走（同上面那条）
      const 页 = await 真计划(谁, "Customer", 客户页({}));
      // 总管理顺 (deletedAt, createdAt, id)；业务员（第二轮去掉「OR 在公海」后）走负责人打头的
      expect(页.计划).toContain(谁 === 总管理 ? "Customer_deletedAt_createdAt_id_idx" : "Customer_salesOwnerId_deletedAt_createdAt_id_idx");
      expect(页.计划).not.toContain("TEMP B-TREE");
      expect(页.计划).not.toContain("Customer_referrerCustomerId_deletedAt_createdAt_idx");
      const 按人 = await 真计划(谁, "Customer", 客户页({ salesOwnerId: 业务员 }));
      expect(按人.计划).toContain("Customer_salesOwnerId_deletedAt_createdAt_id_idx");
    }
    // 渠道页「直接推荐」（channelId = ? AND referrerCustomerId IS NULL）：照旧顺 (deletedAt, createdAt, id)，不换到新索引上扫全部没推荐人的
    const 直推 = await 真计划(总管理, "Customer", 客户页({ directOf: "ch-x" }));
    expect(直推.sql).toContain("`referrerCustomerId` IS NULL");
    expect(直推.计划).toContain("Customer_deletedAt_createdAt_id_idx");
  });

  /*
    员工反馈 1I（11-16）：「超过 N 天没跟进」筛选不加索引——默认按建档时间翻页时照旧顺原来那两条索引走、边走边挑，不整表排序；
    国家（addrCountry）筛选同理。点「最近跟进」表头排序才整段排一次（TEMP B-TREE）：lastFollowAt 不建索引，
    原因见迁移 138 末尾（试过的索引会把「我的」那几句带歪）。打印出来的计划在 PERF_PLAN_DUMP 指的文件里
  */
  it("超过 N 天没跟进 / 国家筛选：默认翻页照旧走 (deletedAt, createdAt, id) / 负责人打头的，不整表排序；按最近跟进排才排一次", async () => {
    await 备名下客户();
    const 记: string[] = [];
    const 页序 = (sp: Record<string, string>, orderBy: object[]) => async () => 限.customer.findMany({ where: await 客户筛选条件(sp), orderBy, skip: 0, take: 20, select: { id: true } });
    try { for (const 谁 of [总管理, 业务员]) {
      for (const sp of [{ idleDays: "30" }, { country: "阿联酋" }] as Record<string, string>[]) {
        const r = await 真计划(谁, "Customer", 客户页(sp));
        记.push(`${谁} ${JSON.stringify(sp)}\n${r.sql}\n${r.计划}`);
        expect(r.计划, JSON.stringify(sp)).toContain(谁 === 总管理 ? "Customer_deletedAt_createdAt_id_idx" : "Customer_salesOwnerId_deletedAt_createdAt_id_idx");
        expect(r.计划, JSON.stringify(sp)).not.toContain("TEMP B-TREE");
      }
      const 排 = await 真计划(谁, "Customer", 页序({ idleDays: "30" }, [{ lastFollowAt: { sort: "asc", nulls: "first" } }, { createdAt: "asc" }, { id: "asc" }]));
      记.push(`${谁} follow-asc\n${排.sql}\n${排.计划}`);
      // 从没跟进过的最前：Prisma 写成 CASE WHEN lastFollowAt IS NULL 打头再按 lastFollowAt 正序
      expect(排.sql).toMatch(/ORDER BY CASE WHEN `main`\.`Customer`\.`lastFollowAt` IS NULL THEN 0 ELSE 1 END, `main`\.`Customer`\.`lastFollowAt` ASC/);
      expect(排.计划).toContain("TEMP B-TREE");
      // 业务员只排自己名下那些（负责人打头的索引取行，再排）
      if (谁 === 业务员) expect(排.计划).toContain("Customer_salesOwnerId");
    } } finally { if (process.env.PERF_PLAN_DUMP) fs.writeFileSync(process.env.PERF_PLAN_DUMP, 记.join("\n\n")); }
  });
});

describe("查询计划：第三轮（11-14）客户详情时间线、跟进数", () => {
  const 截 = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `${process.env.DATABASE_URL}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  const 句们: { query: string; params: string }[] = [];
  (截 as unknown as { $on: (e: "query", f: (q: { query: string; params: string }) => void) => void }).$on("query", (q) => 句们.push(q));
  const 限 = 加上限定(截);
  afterAll(async () => {
    delete process.env.CRM_ENTERPRISE;
    忘掉企业版范围();
    await 截.$disconnect();
  });
  async function 跟进计划(fn: () => Promise<unknown>): Promise<{ sql: string; 计划: string }> {
    process.env.CRM_ENTERPRISE = "1";
    忘掉企业版范围();
    await 等日志齐(截, 句们);
    句们.length = 0;
    await 看全部(fn);
    await 等日志齐(截, 句们);
    const 主 = 句们.filter((q) => q.query.startsWith("SELECT") && q.query.includes("FROM `main`.`FollowUp`")).at(-1)!;
    return { sql: 主.query, 计划: await 计划(主.query, ...JSON.parse(主.params)) };
  }
  const 序 = [{ occurredAt: "desc" as const }, { id: "desc" as const }];
  const 取 = (where: object) => () => 限.followUp.findMany({ where, orderBy: 序, take: 51, select: { id: true } });

  it("时间线（lib/enterprise/customer-follow-feed.ts）：拆成每句带 customerId = ?，走 (customerId, occurredAt)；原来三段 OR 那句被 (deletedAt, occurredAt) 抢走", async () => {
    // 原来那句：这条红了说明 SQLite 选法变了，拆句的理由要重看
    const 旧 = await 跟进计划(取({ OR: [{ customerId: "c1", projectNode: null }, { projectNode: { projectId: { in: ["p1", "p2"] } } }] }));
    expect(旧.计划).toContain("FollowUp_deletedAt_occurredAt_idx");
    for (const where of [
      { AND: [{ customerId: "c1" }, { projectNode: null }] },
      { AND: [{ customerId: "c1" }, { OR: [{ projectNode: null }, { projectNode: { projectId: { in: ["p1", "p2"] } } }] }] },
      { AND: [{ customerId: "c2" }, { projectNode: { projectId: { in: ["p1"] } } }, { OR: [{ occurredAt: { lt: new Date() } }, { occurredAt: new Date(), id: { lt: "x" } }] }] },
    ]) {
      const 新 = await 跟进计划(取(where));
      expect(新.sql).toContain("`customerId` = ?");
      expect(新.计划).toContain("FollowUp_customerId_occurredAt_idx");
      expect(新.计划).not.toContain("FollowUp_deletedAt_occurredAt_idx");
    }
  });

  it("跟进数（lib/biz-core/scope-sql.ts）：名下按 customerId 编号数、公海全部从公海表出发、回避的那几位走负责人 / 主键，都不碰 (deletedAt, occurredAt)", async () => {
    const 名下 = await 计划(`SELECT COUNT(*) AS n FROM "FollowUp" f WHERE f."customerId" IN (SELECT value FROM json_each(?)) AND +f."deletedAt" IS NULL AND +f."type" = ? AND +f."ownerId" = ?`, JSON.stringify(["a", "b"]), "PHONE", "u");
    expect(名下).toMatch(/FollowUp_customerId_/);
    expect(名下).not.toContain("FollowUp_deletedAt_occurredAt_idx");
    const 回避的 = await 计划(`SELECT COUNT(*) AS n FROM "FollowUp" f WHERE f."customerId" IN (SELECT c.id FROM "Customer" c WHERE c."deletedAt" IS NULL AND (c."salesOwnerId" = ? OR c.id IN (?)) AND c.id IN (SELECT "customerId" FROM "CustomerPool")) AND +f."deletedAt" IS NULL AND +f."type" = ?`, "u", "c", "PHONE");
    expect(回避的).toMatch(/FollowUp_customerId_/);
    expect(回避的).toContain("Customer_salesOwnerId_deletedAt_createdAt_id_idx");
    expect(回避的).not.toContain("FollowUp_deletedAt_occurredAt_idx");
  });
});

describe("号码搜索换写法：结果和原来一模一样", () => {
  /** 原来客户电话那一段的写法：外层每行现算号键 */
  const 原客户电话 = (p: string) => prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE ${号键SQL('c."phone"')} GLOB ?`, p);
  const 词们 = ["138", "0013", "13800138000", "8002", "139 0013", "+86 139", "86139", "（137）", "abc", "00138"];

  it("客户电话（rowid 子查询读索引）= 原来逐行现算 = 照 号键 在内存里比", async () => {
    const 全 = await prisma.customer.findMany({ select: { id: true, phone: true } });
    for (const k of 词们) {
      const w = (await 客户号码SQL(k))!;
      if (!w.values.length) continue;
      const 新 = (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE c.rowid IN (SELECT x.rowid FROM "Customer" x WHERE ${号键SQL('x."phone"')} GLOB ?)`, w.values[0])).map((r) => r.id).sort();
      const 旧 = (await 原客户电话(w.values[0])).map((r) => r.id).sort();
      expect({ k, 新 }).toEqual({ k, 新: 旧 });
      const 片 = w.values[0].replace(/^\*|\*$/g, "");
      if (!/[[\]]/.test(片)) expect({ k, 新 }).toEqual({ k, 新: 全.filter((c) => 号键(c.phone ?? "").includes(片)).map((c) => c.id).sort() });
    }
  });

  it("整句号码搜索 / 关键词搜索：新写法的客户 id 集合和把客户电话那段换回原来写法的一样", async () => {
    for (const k of 词们) {
      for (const 取 of [() => 客户号码SQL(k), () => 客户关键词SQL(k)]) {
        const w = await 取();
        if (!w) continue;
        const 新 = (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE ${w.sql}`, ...w.values)).map((r) => r.id).sort();
        const 原sql = w.sql.replace(`c.rowid IN (SELECT x.rowid FROM "Customer" x WHERE ${号键SQL('x."phone"')} GLOB ?)`, `${号键SQL('c."phone"')} GLOB ?`);
        const 旧 = (await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE ${原sql}`, ...w.values)).map((r) => r.id).sort();
        expect({ k, 新 }).toEqual({ k, 新: 旧 });
      }
    }
  });

  it("联系人子表那一段：走表达式索引的结果 = 照 号键 在内存里比（只算挂在没删联系人上的手机 / WhatsApp）", async () => {
    const 行 = await prisma.contactMethod.findMany({ where: { kind: { in: ["phone", "whatsapp"] }, contactId: { not: null }, contact: { deletedAt: null } }, select: { customerId: true, value: true } });
    for (const k of ["138", "0013", "8001", "139"]) {
      const p = 包含模式(k);
      const 库 = (await prisma.$queryRawUnsafe<{ customerId: string }[]>(`SELECT DISTINCT m."customerId" FROM "ContactMethod" m JOIN "Contact" mt ON mt.id = m."contactId" WHERE mt."deletedAt" IS NULL AND m.kind IN ('phone', 'whatsapp') AND ${号键SQL("m.value")} GLOB ?`, p)).map((r) => r.customerId).sort();
      const 内存 = [...new Set(行.filter((r) => 号键(r.value).includes(k)).map((r) => r.customerId))].sort();
      expect({ k, 库 }).toEqual({ k, 库: 内存 });
      expect(库.length).toBeGreaterThan(0);
    }
  });
});
