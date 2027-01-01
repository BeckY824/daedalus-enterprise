/** 通过时可附一句（T-1853 乙二乙）：客户合并、恢复申请、共享确认、分错线 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 登录 = vi.hoisted(() => ({ 人: null as null | { id: string; name: string; role: string } }));
vi.mock("@/lib/auth", async (orig) => ({ ...(await orig<object>()), requireUser: async () => ({ email: "", title: "", ...登录.人! }) }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 发起合并申请, 合并申请通知种类 } from "@/lib/enterprise/merge-request";
import { 处理客户合并申请 } from "@/app/(app)/customers/merge-actions";
import { 恢复有效客户 } from "@/app/(app)/pool/actions";
import { 申请动作, 恢复回执种类 } from "@/lib/enterprise/restore-request";
import { 共享确认同意Action } from "@/app/(app)/projects/share-confirm-actions";
import { 共享确认通知种类 } from "@/lib/enterprise/share-confirm-core";
import { 看待确认 } from "@/lib/enterprise/soft-delete-core";
import { 清能力缓存, 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 能力表 } from "@/lib/capability";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key, 不设配额key } from "@/lib/enterprise/lead-assign";
import { 提交分错线 } from "@/lib/enterprise/line-fix";
import { 同意分错线Action } from "@/app/(app)/line-fixes/actions";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 乙: 人, 丙: 人, 丁: 人;
let 序 = 0;
async function 造人(email: string, name: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role: email === "boss" ? "ADMIN" : "SALES", password: "x" } });
  return { id: u.id, name: u.name, role: u.role };
}
async function 客户(ownerId: string) {
  序++;
  return (await raw.customer.create({ data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390001${String(序).padStart(4, "0")}` } } } })).id;
}
const 收到 = async (u: 人, kind: string) => (await raw.entNotice.findMany({ where: { userId: u.id, kind }, orderBy: { createdAt: "asc" } })).map((n) => n.body);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  丁 = await 造人("ding", "丁");
  await raw.entMember.createMany({
    data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }, { userId: 丁.id, bizRole: "sales" }],
  });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("客户合并申请：同意时附一句", () => {
  async function 发一张() {
    const a = await 客户(乙.id);
    const b = await 客户(丙.id);
    await raw.project.create({ data: { name: "项目甲", customerId: b, ownerId: 丁.id, creatorId: 丁.id } });
    const r = await 发起合并申请(prisma, a, b, 乙);
    if (!r.ok) throw new Error(r.error);
    return r.requestId;
  }
  const 同意 = (u: 人, id: string, 附言?: string) => { 登录.人 = u; return 处理客户合并申请(id, "同意", undefined, undefined, 附言); };
  const 日志 = async (u: 人) => (await raw.auditLog.findMany({ where: { action: "merge-approve", userId: u.id } })).map((x) => JSON.parse(x.detail!));

  it("合并：附了一句进操作记录和给发起人的通知，手机号打码；中途同意和最后一位都带", async () => {
    const id = await 发一张();
    expect(await 同意(丙, id, "  同一家，打 13900009999 问过  ")).toMatchObject({ ok: true });
    expect((await 日志(丙))[0].附言).toBe("同一家，打 13900009999 问过");
    const 一 = (await 收到(乙, 合并申请通知种类)).at(-1)!;
    expect(一).toMatch(/^还差 1 位同意 附言：同一家/);
    expect(一).not.toContain("13900009999");
    expect(await 同意(丁, id, "可以并")).toMatchObject({ ok: true, 状态: "已合并" });
    expect((await 日志(丁))[0].附言).toBe("可以并");
    expect((await 收到(乙, 合并申请通知种类)).at(-1)).toMatch(/整单撤回 附言：可以并$/);
    // 「我发起的」同意人那一行也带，同样打码
    const 批们 = await raw.entMergeApprover.findMany({ where: { requestId: id } });
    expect(批们.find((x) => x.userId === 丁.id)?.note).toBe("可以并");
    expect(批们.find((x) => x.userId === 丙.id)?.note).toMatch(/^同一家/);
    expect(批们.find((x) => x.userId === 丙.id)?.note).not.toContain("13900009999");
  });

  it("合并：没写照旧一字不差；超过 100 字拒、状态不变", async () => {
    const id = await 发一张();
    expect(await 同意(丙, id, "字".repeat(101))).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.entMergeApprover.findMany({ where: { requestId: id } })).every((x) => x.status === "待同意")).toBe(true);
    expect(await 日志(丙)).toEqual([]);
    expect(await 同意(丙, id)).toMatchObject({ ok: true });
    expect((await 日志(丙))[0]).toEqual({ requestId: id });
    expect((await 收到(乙, 合并申请通知种类)).at(-1)).toBe("还差 1 位同意");
  });
});

describe("恢复申请：通过（恢复）时附一句", () => {
  async function 有申请() {
    const a = await 客户(乙.id);
    await raw.customer.update({ where: { id: a }, data: { poolInvalidAt: new Date(1_700_020_000_000) } });
    await raw.auditLog.create({ data: { userId: 乙.id, userName: 乙.name, action: 申请动作, entity: "Customer", entityId: a, summary: "申请恢复" } });
    登录.人 = 老板;
    return a;
  }
  const 日志 = async () => JSON.parse((await raw.auditLog.findFirstOrThrow({ where: { action: "pool-restore" } })).detail!);

  it("恢复：附了一句进操作记录和「已恢复」通知，手机号打码", async () => {
    const a = await 有申请();
    expect(await 恢复有效客户([a], "查过了，13900009999 是本人")).toMatchObject({ ok: true, updated: 1 });
    expect((await 日志()).附言).toBe("查过了，13900009999 是本人");
    const [正文] = await 收到(乙, 恢复回执种类);
    expect(正文).toMatch(/按查重结果继续。 附言：查过了/);
    expect(正文).not.toContain("13900009999");
  });

  it("恢复：超过 100 字拒、状态不变；没写照旧一字不差", async () => {
    const a = await 有申请();
    expect(await 恢复有效客户([a], "字".repeat(101))).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.customer.findUniqueOrThrow({ where: { id: a } })).poolInvalidAt).not.toBeNull();
    expect(await 恢复有效客户([a])).toMatchObject({ ok: true, updated: 1 });
    expect(await 日志()).toEqual({ ids: [a] });
    expect(await 收到(乙, 恢复回执种类)).toEqual(["客户已回到公海，可再查一次这个号码，按查重结果继续。"]);
  });
});

describe("共享确认：同意时附一句", () => {
  // 满 24 小时会作废，钟停在建的那一刻
  beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: 1_700_020_000_000 }); });
  afterEach(() => { vi.useRealTimers(); });
  async function 有待确认() {
    const cid = await 客户(乙.id);
    const p = await raw.project.create({ data: { name: "项目乙", customerId: cid, ownerId: 丙.id, creatorId: 丙.id, deletedAt: new Date(1_700_020_000_000) } });
    await raw.entShareConfirm.create({ data: { projectId: p.id, customerId: cid, creatorId: 丙.id, createdAt: new Date(1_700_020_000_000) } });
    登录.人 = 乙;
    return p.id;
  }
  const 状态 = async (id: string) => (await 看待确认(() => prisma.entShareConfirm.findUniqueOrThrow({ where: { projectId: id } }))).state;
  const 日志 = async () => JSON.parse((await raw.auditLog.findFirstOrThrow({ where: { action: "share-confirm-approve" } })).detail!);

  it("共享确认：附了一句进操作记录和给建项目人的通知，手机号打码", async () => {
    const id = await 有待确认();
    expect(await 共享确认同意Action(id, "  打 13900009999 问过  ")).toMatchObject({ ok: true });
    expect((await 日志()).附言).toBe("打 13900009999 问过");
    const [正文] = await 收到(丙, 共享确认通知种类);
    expect(正文).toMatch(/附言：打 /);
    expect(正文).not.toContain("13900009999");
  });

  it("共享确认：超过 100 字拒、状态不变；没写照旧不带附言", async () => {
    const id = await 有待确认();
    expect(await 共享确认同意Action(id, "字".repeat(101))).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 状态(id)).toBe("待确认");
    expect(await 共享确认同意Action(id)).toMatchObject({ ok: true });
    expect(await 日志()).toEqual({ 项目: "项目乙" });
    expect((await 收到(丙, 共享确认通知种类))[0] ?? "").not.toContain("附言");
  });
});

describe("分错业务线：同意时附一句", () => {
  let 市场: 人, 内: 人;
  async function 有申请() {
    市场 = await 造人("mkt", "市场");
    内 = await 造人("nei", "内甲");
    const 外 = await 造人("wai", "外甲");
    await raw.entMember.createMany({ data: [{ userId: 市场.id, bizRole: "marketing_mgr" }, { userId: 内.id, bizRole: "sales", line: "内贸" }, { userId: 外.id, bizRole: "sales", line: "外贸" }] });
    await setSetting(规则.按组织看客户.key, true);
    await setSetting(规则.线索分配.key, true);
    await setSetting(不设配额key, true);
    await setSetting(自动分配不参与key, Object.fromEntries([老板, 乙, 丙, 丁, 市场].map((u) => [u.id, "禁止"])));
    await 写能力开关(能力表.分错业务线, true);
    await 载入能力开关();
    invalidateSettingsCache(); 忘掉企业版范围();
    const c = await raw.customer.create({ data: { name: "编造公司", phone: "", salesOwnerId: 内.id, bizLine: "内贸" } });
    await raw.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 内.id, creatorId: 市场.id, bizLine: "内贸", phase: "线索", node: "线索验证" } });
    登录.人 = 内;
    expect(await 以谁的身份(内.id, () => 提交分错线(内, c.id, "客户在国外工厂收货，应该归外贸来跟进", new Date(1_700_020_000_000)))).toMatchObject({ ok: true });
    登录.人 = 市场;
    return (await raw.entLineFix.findFirstOrThrow({ where: { customerId: c.id } })).id;
  }
  const 同意 = (id: string, 附言?: string) => 以谁的身份(市场.id, () => 同意分错线Action(id, 附言));
  const 日志 = async () => JSON.parse((await raw.auditLog.findFirstOrThrow({ where: { action: "line-fix-approve" } })).detail!);
  afterEach(() => 清能力缓存());

  it("分错线：附了一句进操作记录和给提交人的通知，手机号打码", async () => {
    const id = await 有申请();
    expect(await 同意(id, "打 13900009999 问过")).toMatchObject({ ok: true });
    expect((await 日志()).附言).toBe("打 13900009999 问过");
    const 正文 = (await 收到(内, "分错业务线")).at(-1)!;
    expect(正文).toMatch(/客户已分给外贸的同事.* 附言：打 /);
    expect(正文).not.toContain("13900009999");
  });

  it("分错线：超过 100 字拒、状态不变；没写照旧不带附言", async () => {
    const id = await 有申请();
    const 状态 = async () => (await raw.entLineFix.findUniqueOrThrow({ where: { id } })).status;
    const 原 = await 状态();
    expect(await 同意(id, "字".repeat(101))).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 状态()).toBe(原);
    expect(await 同意(id)).toMatchObject({ ok: true });
    expect(await 日志()).not.toHaveProperty("附言");
    expect((await 收到(内, "分错业务线")).at(-1)).not.toContain("附言");
  });
});
