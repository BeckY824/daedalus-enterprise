/**
 * T-1153 追加：设了业务线的教练 / 条线总管理，首页卡下钻、卡点看板、复盘主题不带出别线公海项目。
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
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 数首页卡, 数没填签约两类 } from "@/lib/enterprise/home-cards-db";
import { 卡点看板 } from "@/lib/biz-core/blocker";
import { 复盘主题of } from "@/packs/coach/lib/coach-topic-db";

const 老板 = "t1153l_boss", 教练 = "t1153l_coach", 线总 = "t1153l_line";
const 登 = (id: string, role = "SALES") => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role }; };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 作为 = <T>(id: string, f: (me: { id: string; role: string }) => Promise<T>) => { 登(id); return 以谁的身份(id, () => f({ id, role: "SALES" })); };
let 别项目: string, 本项目: string;

const 基 = new Date("2000-05-20T04:00:00Z");
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(基);
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["EntCoachReply", "EntCoachTopic", "EntBlockerReasonLink", "EntBlockerClaim", "EntBlockerLog", "EntBlocker", "ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 教练, 线总]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [{ userId: 老板, bizRole: "director" }, { userId: 教练, bizRole: "coach", line: "内贸" }, { userId: 线总, bizRole: "director", line: "内贸" }] });
  const 建 = async (名: string, bizLine: string) => {
    const c = await raw.customer.create({ data: { createdAt: 基, name: `${名}客户`, phone: "", bizLine, salesOwnerId: 老板 } });
    await raw.customerPool.create({ data: { customerId: c.id } });
    const p = await raw.project.create({ data: { createdAt: 基, name: `${名}项目`, customerId: c.id, ownerId: 老板, creatorId: 老板, phase: "订单", node: "潜客培育", pooledAt: new Date() } });
    await raw.entBlocker.create({ data: { code: `T1153-${名}`, title: `${名}卡点`, projectId: p.id, customerId: c.id, phase: "订单", type: "重要卡点", impact: "项目暂停", obstacle: "其他", description: `${名}卡点正文`, dueDays: 3, dueAt: new Date(), creatorId: 老板 } });
    await raw.entCoachTopic.create({ data: { projectId: p.id, node: "潜客培育", title: `${名}主题标题`, body: "正文", authorId: 老板 } });
    return p.id;
  };
  别项目 = await 建("别线", "外贸");
  本项目 = await 建("本线", "内贸");
  忘掉企业版范围();
  await 作为(老板, (me) => 卡点看板(me)); // 第一次打开会备原因字典（写库），只读角色写不了，先用系统管理员开一次
});
beforeEach(async () => { process.env.CRM_ENTERPRISE = "1"; await 设开关(true); 忘掉企业版范围(); });
afterAll(async () => { vi.useRealTimers(); await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

const 名单 = (id: string, f: string) => 作为(id, async (me) => (await 读项目列表(me as never, { f }, 公海超时收回)).行.map((p) => p.id));

describe("T-1153 别线公海项目", () => {
  it("教练：首页卡下钻不带别线公海项目，卡上的数和名单一致", async () => {
    expect(await 名单(教练, "month-new")).toEqual([本项目]);
    expect(await 名单(教练, "no-sign-date")).toEqual([本项目]);
    const 数 = await 作为(教练, (me) => 数首页卡(me, new Date(), ["month-new", "no-sign-date"]));
    expect(数).toMatchObject({ "month-new": 1, "no-sign-date": 1 });
    expect((await 作为(教练, (me) => 数没填签约两类(me, {}))).没算).toBe(1);
  });
  it.each([["教练", 教练], ["条线总管理", 线总]])("%s：卡点看板卡片、统计、下拉都不带别线公海项目", async (_n, id) => {
    const r = await 作为(id, (me) => 卡点看板(me));
    const 全 = JSON.stringify(r);
    expect(全).toContain("本线卡点正文");
    expect(全).not.toContain("别线卡点");
    expect(全).not.toContain(别项目);
    expect(r.统计.未解决).toBe(1);
    expect(r.项目们.map((p) => p.id)).toEqual([本项目]);
  });
  it.each([["认领", { claims: { create: { userId: 线总 } } }], ["创建", { creatorId: 线总 }]])("条线总管理：本人%s的别线公海卡点，「看全部」照给（同沟通、待办的做法）", async (_n, data) => {
    const 原 = await raw.entBlocker.findFirstOrThrow({ where: { projectId: 别项目 } });
    await raw.entBlocker.update({ where: { id: 原.id }, data });
    const r = await 作为(线总, (me) => 卡点看板(me));
    expect(JSON.stringify(r)).toContain("别线卡点正文");
    await raw.entBlockerClaim.deleteMany({ where: { blockerId: 原.id } });
    await raw.entBlocker.update({ where: { id: 原.id }, data: { creatorId: 老板 } });
  });
  it("教练：复盘主题不列别线公海项目的主题", async () => {
    const r = await 作为(教练, (me) => 复盘主题of(me, undefined, { 范围: "all" }));
    expect(r.总数).toBe(1);
    expect(r.行.map((x) => x.标题)).toEqual(["本线主题标题"]);
  });
  it("关开关：三处照旧带两条", async () => {
    await 设开关(false);
    expect((await 名单(教练, "month-new")).sort()).toEqual([别项目, 本项目].sort());
    expect((await 作为(线总, (me) => 卡点看板(me))).统计.未解决).toBe(2);
    expect((await 作为(教练, (me) => 复盘主题of(me, undefined, { 范围: "all" }))).总数).toBe(2);
  });
});
