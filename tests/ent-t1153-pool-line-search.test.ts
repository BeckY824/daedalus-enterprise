/**
 * T-1153：公海按业务线开着时，别线公海客户不能靠筛选 / 搜索 / 回顾 / 合同 / 删除卡反推（P-公海-21、E-881：员工只看得到名称）。
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1153-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书直写开着: () => true }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 搜客户 } from "@/app/(app)/customers/[id]/pick";
import { 搜客户 as 飞书搜 } from "@/packs/feishu/lib/feishu-inbox";
import { 别线公海客户条件, 非别线公海客户条件 } from "@/lib/enterprise/pool-line-view";

const 老板 = "t1153_boss", 内销 = "t1153_in";
const 问话 = "删掉 测甲-别线公海，重复录入了";
const ctx = (id: string, 页面?: string): ToolContext => ({ userId: id, userName: id, b: { customer: "客户", brief: "", statusLabels: {}, 术语: {}, projectMode: true } as never, recordOffset: 0, proposals: [], 问题: 问话, ...(页面 ? { 页面 } : {}) } as ToolContext);
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 跑 = (工具: string, args: Record<string, unknown>, c = ctx(内销)) => { 登(内销); return 以谁的身份(内销, () => TOOL_MAP.get(工具)!.run(args, c)); };
const 搜 = (q: string) => { 登(内销); return 以谁的身份(内销, () => 全局搜索(q)); };
const 挑 = (q: string) => { 登(内销); return 以谁的身份(内销, () => 搜客户(q)); };
const 全文 = (r: unknown) => JSON.stringify(r);
let 别线: string, 本线: string;

const 基 = new Date("2000-05-20T04:00:00Z");
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntBlockerReasonLink", "EntBlockerClaim", "EntBlockerLog", "EntBlocker", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.user.create({ data: { id: 内销, email: `${内销}@x.com`, name: 内销, password: "x", role: "SALES" } });
  await raw.user.create({ data: { id: 老板, email: `${老板}@x.com`, name: 老板, password: "x", role: "ADMIN" } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 老板, bizRole: "director" }] });
  const 建 = async (name: string, bizLine: string) => {
    const c = await raw.customer.create({ data: { createdAt: 基, name, phone: "", bizLine, school: "独特学校QQQ", followStatus: "已试听", salesOwnerId: 老板 } });
    await raw.customerPool.create({ data: { customerId: c.id } });
    await raw.followUp.create({ data: { createdAt: 基, customerId: c.id, ownerId: 内销, type: "call", title: "我记的", content: "我记的正文", occurredAt: new Date() } });
    await raw.auditLog.create({ data: { at: 基, userId: 内销, userName: 内销, action: "create", entity: "Customer", entityId: c.id, summary: "建档" } });
    await raw.contract.create({ data: { customerId: c.id, amount: 4321, signedAt: new Date() } as never });
    return c.id;
  };
  别线 = await 建("测甲-别线公海", "外贸");
  本线 = await 建("测乙-本线公海", "内贸");
  忘掉企业版范围();
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; await 设开关(true); 忘掉企业版范围(); });
afterAll(async () => { vi.useRealTimers(); await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

describe("T-1153 别线公海客户不能反推", () => {
  it.each([
    { scope: "pool", followStatus: "已试听" },
    { scope: "pool", ownerName: 老板 },
    { scope: "pool", createdFrom: "1990-01-01" },
    { scope: "pool", query: "独特学校QQQ" },
  ])("search_customers %o：不含别线，本线照旧", async (参) => {
    const r = await 跑("search_customers", 参);
    expect(全文(r)).toContain("测乙-本线公海");
    expect(全文(r)).not.toContain("测甲-别线公海");
    expect(全文(r)).not.toContain(别线);
  });
  it("search_customers 按名字 / 不带词：别线只回 id、name、归属，排在本线后面", async () => {
    for (const 参 of [{ scope: "pool", query: "测" }, { scope: "pool" }]) {
      const 行 = ((await 跑("search_customers", 参)).data as { customers: Record<string, unknown>[] }).customers;
      expect(行.map((x) => x.id)).toEqual([本线, 别线]);
      expect(Object.keys(行[1]).sort()).toEqual(["id", "name", "归属"].sort());
    }
  });
  it("my_recap：别线公海客户不给跟进状态、电话；本线照给", async () => {
    const d = (await 跑("my_recap", { period: "recent" })).data as { 跟过的人: Record<string, unknown>[]; 新建的客户: Record<string, unknown>[] };
    for (const 组 of [d.跟过的人, d.新建的客户]) {
      const 别 = 组.find((x) => x.姓名 === "测甲-别线公海")!, 本 = 组.find((x) => x.姓名 === "测乙-本线公海")!;
      expect(别).toBeTruthy();
      expect(别).not.toHaveProperty("跟进状态");
      expect(别).not.toHaveProperty("主联系人电话");
      expect(本).toHaveProperty("跟进状态");
    }
  });
  it("全局搜索：学校词不列别线；名字照样搜得到、没附注", async () => {
    const 词 = await 搜("独特学校QQQ");
    expect(词.客户.map((x) => x.id)).toEqual([本线]);
    const 名 = await 搜("测甲-别线");
    expect(名.客户).toEqual([expect.objectContaining({ id: 别线, 附注: null })]);
  });
  it("find_person：学校词不列别线；名字照样只给名", async () => {
    const r = await 跑("find_person", { name: "独特学校QQQ" });
    expect(全文(r)).toContain("测乙-本线公海");
    expect(全文(r)).not.toContain("测甲-别线公海");
    expect(全文(await 跑("find_person", { name: "测甲-别线公海" }))).toContain(别线);
  });
  it("选客户弹窗：学校词、空词都不列别线；名字搜得到、没附注", async () => {
    expect((await 挑("独特学校QQQ")).map((x) => x.id)).toEqual([本线]);
    expect((await 挑("")).map((x) => x.id)).toEqual([本线]);
    expect(await 挑("测甲-别线")).toEqual([{ id: 别线, name: "测甲-别线公海", 附注: null }]);
  });
  it("list_contracts：不列别线公海客户的合同", async () => {
    const r = await 跑("list_contracts", {});
    expect(全文(r)).toContain("测乙-本线公海");
    expect(全文(r)).not.toContain("测甲-别线公海");
    expect(全文(await 跑("list_contracts", { customerName: "测甲" }))).not.toContain("测甲-别线公海");
  });
  it("propose_customer_delete：别线公海客户不出卡、不带录音数", async () => {
    for (const 参 of [{ customer: "测甲-别线公海" }, { id: 别线 }]) {
      const c = ctx(内销);
      const r = await 跑("propose_customer_delete", { ...参, reason: "重复录入了" }, c);
      expect(全文(r)).toContain("别业务线公海客户只给名");
      expect(c.proposals.length).toBe(0);
    }
  });
  it("关开关：学校词照旧列出两位", async () => {
    await 设开关(false);
    expect((await 搜("独特学校QQQ")).客户.map((x) => x.id).sort()).toEqual([本线, 别线].sort());
    expect((await 挑("独特学校QQQ")).map((x) => x.id).sort()).toEqual([本线, 别线].sort());
    expect(全文(await 跑("search_customers", { scope: "pool", followStatus: "已试听" }))).toContain("测甲-别线公海");
    expect(全文(await 跑("list_contracts", {}))).toContain("测甲-别线公海");
  });
});

/** 返修三条：别线多时不报错、本线不被挤掉、飞书挑客户走同一出口 */
describe("T-1153 返修", () => {
  const 灌 = (前缀: string, 数: number) => raw.$transaction([
    raw.$executeRawUnsafe(`INSERT INTO "Customer" (id,name,phone,bizLine,salesOwnerId,createdAt,updatedAt) WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<${数}) SELECT '${前缀}'||i, '${前缀}'||printf('%05d',i),'', '外贸','${老板}',1700000000000,1700000000000 FROM n`),
    raw.$executeRawUnsafe(`INSERT INTO "CustomerPool" (customerId,at) SELECT id,1700000000000 FROM "Customer" WHERE id LIKE '${前缀}%'`),
  ]);
  const 飞 = (q: string) => { 登(内销); return 以谁的身份(内销, () => 飞书搜(q, { id: 内销 })); };
  beforeAll(async () => {
    await 灌("群星甲", 8);
    await raw.customer.create({ data: { id: "mine1", name: "群星-我负责的", phone: "", bizLine: "内贸", salesOwnerId: 内销, lastFollowAt: new Date() } });
    // 超过一句 SQL 带得下的参数个数（约一千）
    await 灌("海量", 1500);
    await raw.customer.update({ where: { id: 别线 }, data: { remark: "备注独特词ZZZ" } });
    忘掉企业版范围();
  });

  it("别线公海客户上千位：全局搜索、弹窗、只问公海客户都不报错", async () => {
    expect((await 搜("海量")).客户.length).toBeGreaterThan(0);
    expect((await 挑("海量")).length).toBeGreaterThan(0);
    for (const 参 of [{ scope: "pool" }, { scope: "pool", query: "海量" }]) expect(全文(await 跑("search_customers", 参))).toContain("海量00001");
  });

  it("别线同名多：本人负责的客户在全局搜索、弹窗、飞书挑客户里都不被挤掉，别线仍给名", async () => {
    for (const 名们 of [(await 搜("群星")).客户, await 挑("群星"), await 飞("群星")].map((r) => r.map((x) => x.name))) {
      expect(名们).toContain("群星-我负责的");
      expect(名们).toContain("群星甲00001");
    }
  });

  it("飞书挑客户：备注、学校词不带出别线公海客户；名称照给且只有名字；开关关着照旧", async () => {
    for (const q of ["备注独特词ZZZ", "独特学校QQQ"]) expect((await 飞(q)).map((x) => x.id)).not.toContain(别线);
    expect(await 飞("测甲")).toEqual([{ id: 别线, name: "测甲-别线公海" }]);
    await 设开关(false); 忘掉企业版范围();
    expect((await 飞("备注独特词ZZZ")).map((x) => x.id)).toContain(别线);
  });

  it("删除卡：别线同名占满前几位时本人的候选还在", async () => {
    for (let i = 0; i < 8; i++) { const c = await raw.customer.create({ data: { name: "重名客", phone: "", bizLine: "外贸", salesOwnerId: 老板 } }); await raw.customerPool.create({ data: { customerId: c.id } }); }
    const 我的 = await raw.customer.create({ data: { name: "重名客", phone: "", bizLine: "内贸", salesOwnerId: 内销 } });
    const c = ctx(内销); c.问题 = "删掉 重名客，重复录入了";
    await 跑("propose_customer_delete", { customer: "重名客", reason: "重复录入了" }, c);
    expect(全文(c.proposals)).toContain(我的.id);
  });

  it.each(["内贸", "外贸"])("%s 的人：公海客户不是「非别线」就是「别线」，两份条件不重不漏", async (线) => {
    await raw.entMember.update({ where: { userId: 内销 }, data: { line: 线 } });
    const 外 = "t1153_wai";
    await raw.user.upsert({ where: { id: 外 }, update: {}, create: { id: 外, email: `${外}@x.com`, name: 外, password: "x", role: "SALES" } });
    await raw.entMember.upsert({ where: { userId: 外 }, update: {}, create: { userId: 外, line: "外贸" } });
    let i = 0;
    for (const bizLine of [null, "内贸", "外贸", "暂不分配", "存坏了"]) for (const salesOwnerId of [老板, 外, 内销]) for (const 放过 of [null, 老板, 外]) {
      const c = await raw.customer.upsert({ where: { id: `zh${i}` }, update: {}, create: { id: `zh${i}`, name: `组合${i}`, phone: "", bizLine, salesOwnerId } });
      i++;
      await raw.customerPool.upsert({ where: { customerId: c.id }, update: {}, create: { customerId: c.id } });
      if (放过 && !(await raw.customerOwnerLog.count({ where: { customerId: c.id } }))) await raw.customerOwnerLog.create({ data: { customerId: c.id, userId: 老板, kind: "pool-release", fromOwnerId: 放过 } });
    }
    忘掉企业版范围();
    const [非别, 别] = [await 非别线公海客户条件(内销), await 别线公海客户条件(内销)];
    const 取 = async (w: object) => (await raw.customer.findMany({ where: { AND: [{ id: { startsWith: "zh" } }, w] }, select: { id: true } })).map((c) => c.id);
    const [a, b, 全] = [await 取(非别!), await 取(别!), await 取({})];
    expect(b.length).toBeGreaterThan(0);
    expect(a.filter((id) => b.includes(id))).toEqual([]);
    expect([...a, ...b].sort()).toEqual(全.sort());
    await raw.entMember.update({ where: { userId: 内销 }, data: { line: "内贸" } });
  });
});
