/**
 * T-1153 审查返修：条线总管理的领取卡、市场角色按联系人姓名搜、AI 认客户候选、事务里再查不另开连接。时钟固定注入，虚构数据。
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1153t-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: () => true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: () => undefined }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});


import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { DEFAULT_BUSINESS } from "@/lib/business-config";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 搜客户 } from "@/app/(app)/customers/[id]/pick";
import { 按昵称定客户 } from "@/packs/feishu/lib/feishu-who";
import { 查号码 } from "@/app/(app)/customers/number-actions";
import { AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 认客户 } from "@/lib/agent/direct-write";
import { 查重领取, 查重领取框数据 } from "@/app/(app)/customers/pool-actions";
import { 事务里再查, 联系人事务里撞了 } from "@/lib/enterprise/contact-dedupe-tx";

const 老板 = "t1153t_boss", 内销 = "t1153t_in", 总管 = "t1153t_mgr", 系管 = "t1153t_adm", 外销 = "t1153t_out", 市场 = "t1153t_mkt", 条线总 = "t1153t_dir";
const 基 = Date.now();
const 现在 = new Date(基);
const b = { ...DEFAULT_BUSINESS, projectMode: true };
const 设开关 = async (on: boolean | null) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  if (on === null) await raw.setting.deleteMany({ where: { key: "enterprise.pool_by_line.on" } });
  else await setSetting("enterprise.pool_by_line.on", on);
  invalidateSettingsCache();
};
const 身 = <T,>(id: string, f: () => Promise<T>) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 系管 ? "ADMIN" : "SALES" }; 忘掉企业版范围(); return 以谁的身份(id, f); };
const ctx = (id: string): ToolContext => ({ userId: id, userName: id, b, recordOffset: 0, proposals: [], 问题: "帮我看看" });
const 工具 = (id: string, 名: string, args: Record<string, unknown>) => 身(id, async () => JSON.stringify((await TOOL_MAP.get(名)!.run(args, ctx(id))).data));
const 入口: Record<string, (id: string, q: string) => Promise<string>> = {
  全局搜索: (id, q) => 身(id, async () => { const r = await 全局搜索(q); return JSON.stringify([r.客户, r.项目, r.联系人]); }),
  记沟通挑客户: (id, q) => 身(id, async () => JSON.stringify(await 搜客户(q))),
  search_customers: (id, q) => 工具(id, "search_customers", { query: q, scope: "pool" }),
  find_person: (id, q) => 工具(id, "find_person", { name: q }),
};
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(现在);
  process.env.CRM_ENTERPRISE = "1"; process.env.AGENT_INTENTS = "0";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ProjectNodeLog", "ProjectMember", "Project", "Contact", "FollowUp", "Contract", "CustomerPool", "AuditLog", "EntMember"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const [id, role] of [[老板, "ADMIN"], [内销, "SALES"], [总管, "SALES"], [系管, "ADMIN"], [外销, "SALES"], [市场, "SALES"], [条线总, "SALES"]]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role } });
  await raw.entMember.createMany({ data: [{ userId: 内销, line: "内贸" }, { userId: 总管, line: "内贸", bizRole: "sales_mgr" }, { userId: 系管, bizRole: "admin" }, { userId: 外销, line: "外贸" }, { userId: 市场, line: "内贸", bizRole: "marketing_mgr" }, { userId: 条线总, line: "内贸", bizRole: "director" }] });
  const c = await raw.customer.create({ data: { name: "测甲别线", phone: "", school: "虚构别线学校", bizLine: "外贸", salesOwnerId: 老板 } });
  await raw.customerPool.create({ data: { customerId: c.id } });
  await raw.contact.create({ data: { customerId: c.id, name: "虚构联络甲", phone: "19900001111", wechat: "wx_fake_alpha", email: "alpha.fake@example.invalid" } });
  const 组合: [string, string][] = [["t1153t_mxs", "marketing_mgr,sales"], ["t1153t_mxm", "marketing_mgr,sales_mgr"], ["t1153t_ops", "channel_ops,sales"], ["t1153t_top", "director"]];
  for (const [id, r] of 组合) {
    await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: id, line: r === "director" ? null : "内贸", bizRole: r } });
  }
  await 设开关(true);
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  await setSetting("business", b);
  await setSetting((await import("@/lib/enterprise/rules")).规则.线索分配.key, true);
  invalidateSettingsCache();
});
afterAll(async () => { vi.useRealTimers(); await 设开关(null); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });


const 号 = "19900001111";

describe("条线总管理设了业务线，撞别线公海客户", () => {
  it("不出「按规则分配」卡，打开框、提交都按没撞上拒；市场角色照旧", async () => {
    expect((await 身(条线总, () => 查号码("手机号", 号))) as { 市场可领?: boolean }).not.toMatchObject({ 市场可领: true });
    expect(JSON.stringify(await 身(条线总, () => AI建档查重详([{ 类型: "手机号", 值: 号, 键: 号 }], { id: 条线总, name: 条线总 })))).not.toContain('"公海":{');
    const 框 = await 身(条线总, () => 查重领取框数据("手机号", 号));
    expect(框).toMatchObject({ ok: false });
    expect(JSON.stringify(框)).not.toContain("虚构联络甲");
    const 交 = await 身(条线总, () => 查重领取("手机号", 号, { type: "OTHER", content: "虚构沟通内容", occurredAt: 现在.toISOString() }, null, { 渠道: "虚构渠道" }));
    expect(交).toMatchObject({ ok: false, error: 框.ok ? "" : 框.error });
    expect((await raw.customerPool.count())).toBeGreaterThan(0);
    expect((await 身(市场, () => 查号码("手机号", 号))) as object).toMatchObject({ 市场可领: true });
    expect(await 身(市场, () => 查重领取框数据("手机号", 号))).toMatchObject({ ok: true });
  });
});

const 兼销售 = ["t1153t_mxs", "t1153t_mxm", "t1153t_ops"];

describe("市场角色按条件找、按学校找：别线公海客户和别人一样不列", () => {
  it.each([市场, ...兼销售])("%s：状态、负责人、建档日、学校", async (id) => {
    await raw.customer.updateMany({ where: { name: "测甲别线" }, data: { followStatus: "虚构状态" } });
    for (const 条件 of [{ followStatus: "虚构状态" }, { ownerName: 老板 }, { createdFrom: "2020-01-01" }, { query: "虚构联络甲", followStatus: "虚构状态" }]) {
      const 出 = JSON.parse(await 工具(id, "search_customers", { scope: "pool", ...条件 })) as { rows?: unknown[] };
      expect(JSON.stringify(出.rows ?? []), JSON.stringify(条件)).not.toContain("测甲别线");
    }
    for (const [口, 找] of Object.entries(入口)) expect(await 找(id, "虚构别线学校"), 口).not.toContain("测甲别线");
  });
  it.each(兼销售)("%s：按联系人姓名照样给客户名", async (id) => {
    for (const 口 of ["全局搜索", "search_customers", "find_person"]) {
      const 出 = await 入口[口](id, "虚构联络甲");
      expect(出, 口).toContain("测甲别线");
      expect(出, 口).not.toContain("虚构别线学校");
      expect(出, 口).not.toContain(号);
    }
  });
});

describe("查重撞别线公海客户的两种卡", () => {
  it.each(兼销售)("%s（兼销售）：不出领取该线索", async (id) => {
    const r = (await 身(id, () => 查号码("手机号", 号))) as { 销售可领?: unknown; 市场可领?: boolean };
    expect(r.销售可领).toBeFalsy();
    expect(r.市场可领).toBeFalsy();
  });
  it("没设线的总管理照旧出自动分配卡", async () => {
    expect((await 身("t1153t_top", () => 查号码("手机号", 号))) as object).toMatchObject({ 市场可领: true });
  });
});

describe("按联系人姓名搜别线公海客户", () => {
  // 记沟通挑客户本来就只认客户名（和 main 一样），不在这里
  it.each(Object.keys(入口).filter((k) => k !== "记沟通挑客户"))("%s：市场角色给客户名，本线外的销售不给", async (口) => {
    expect(await 入口[口](市场, "虚构联络甲")).toContain("测甲别线");
    expect(await 入口[口](内销, "虚构联络甲")).not.toContain("测甲别线");
  });
  it("飞书按昵称认客户：市场角色认得到，销售认不到", async () => {
    const 认 = (id: string) => 身(id, async () => JSON.stringify(await 按昵称定客户({ 条: [{ 谁: "虚构联络甲", 时间: "", 类: "文字", 文: "x" }, { 谁: id, 时间: "", 类: "文字", 文: "y" }], 我: { id, name: id }, 发送人号: "ou_t1153t" })));
    const 别 = await raw.customer.findFirstOrThrow({ where: { name: "测甲别线" } });
    expect(await 认(市场)).toContain(别.id);
    expect(await 认(内销)).not.toContain(别.id);
  });
});

describe("AI 认客户：自己客户和别线公海客户的联系人同名", () => {
  it("候选不带别线客户；市场角色照旧是多候选", async () => {
    const 别 = await raw.customer.findFirstOrThrow({ where: { name: "测甲别线" } });
    const 跑 = async (id: string, 名: string) => {
      const 己 = await raw.customer.create({ data: { name: 名, phone: "", bizLine: "内贸", salesOwnerId: id } });
      await raw.contact.create({ data: { customerId: 己.id, name: "虚构联络甲" } });
      const r = await 身(id, () => 认客户({ 原话: "刚和虚构联络甲通了电话", 卡们: [{ kind: "add_followup", id: "k1", customerId: 己.id } as never], 我: id, 号: (p) => p, 入口: "首页AI框" }));
      await raw.contact.deleteMany({ where: { customerId: 己.id } });
      await raw.customer.delete({ where: { id: 己.id } });
      return { r, 己: 己.id };
    };
    const 销 = await 跑(内销, "测丁自有");
    expect(销.r).toMatchObject({ 状态: "唯一", 客户id: 销.己 });
    const 市 = await 跑(市场, "测戊自有");
    expect(市.r).toMatchObject({ 状态: "多候选" });
    expect((市.r as { 候选: string[] }).候选).toContain(别.id);
  });
});

describe("事务里再查：单连接不卡", () => {
  it.each([内销, 市场])("%s 撞到别线公海客户的号", async (id) => {
    const 己 = await raw.customer.create({ data: { name: "测丙" + id, phone: "", bizLine: "内贸", salesOwnerId: id } });
    const 起 = performance.now();
    await expect(身(id, () => raw.$transaction(async (tx) => {
      const c = await tx.contact.create({ data: { customerId: 己.id, name: "虚构新人" } });
      await 事务里再查(tx, [{ kind: "phone", value: 号, numberKey: 号 }], null, c.id, 己.id);
    }))).rejects.toBeInstanceOf(联系人事务里撞了);
    expect(performance.now() - 起).toBeLessThan(3000);
  }, 30000);
});
