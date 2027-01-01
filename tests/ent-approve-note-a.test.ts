/**
 * T-1853 乙二甲：历史划转、项目合并、删除申请、移交审核、接手确认，通过时可附一句。不写 = 和原来一字不差。时钟由测试注入。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 罐 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 罐.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));

import { defaultClient as raw, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 字典of } from "@/lib/project-core/nodes";
import { 发起划转 } from "@/lib/enterprise/legacy-transfer";
import { 批准划转申请 } from "@/app/(app)/projects/legacy-actions";

import { 发起跨负责人并 } from "@/lib/enterprise/project-merge-request";
import { 处理跨并 } from "@/app/(app)/customers/merge-actions";
import { 提交删除申请 } from "@/lib/enterprise/delete-request";
import { 能力表 } from "@/lib/capability";
import { 写能力开关, 载入能力开关 } from "@/lib/capability-store";
import { 同意删除 } from "@/app/(app)/delete-requests/actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 确认交接 } from "@/app/(app)/customers/handover-actions";

type 人 = typeof 罐.user;
let 总管: 人, 上级: 人, 乙: 人, 丙: 人;
const 字典 = 字典of(true);
const T0 = new Date(1_700_020_000_000);
const 号 = "138" + "0000" + "1234"; // 编造号段
const 长话 = "长".repeat(101);

async function 造人(key: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
}
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 罐.user = { ...u }; return 以谁的身份(u.id, fn); };
const 最新通知 = (userId: string, kind: string) => raw.entNotice.findFirst({ where: { userId, kind }, orderBy: { createdAt: "desc" } });
const 记录 = async (action: string) => JSON.parse((await raw.auditLog.findFirstOrThrow({ where: { action } })).detail ?? "{}");

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "总管某", "ADMIN", "director");
  上级 = await 造人("mgr", "上级某", "MANAGER", "sales_mgr", 总管.id);
  乙 = await 造人("yi", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing", "销售丙", "SALES", "sales", 上级.id);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("历史划转", () => {
  const 造申请 = async () => {
    const c = await raw.customer.create({ data: { name: "留存客户", phone: "", salesOwnerId: 乙.id } });
    const p = await raw.project.create({ data: { name: "留存项目", customerId: c.id, ownerId: 乙.id, creatorId: 乙.id, legacyAt: T0 } });
    const r = await 以(乙, async () => 发起划转(乙, await 权限组织(), p.id, { phase: "订单", node: 字典.节点们.订单[0] }, "搬迁时已在这一步", 字典, T0));
    if (!r.ok) throw new Error(r.error);
    return (await raw.entLegacyTransfer.findFirstOrThrow({ where: { projectId: p.id } })).id;
  };
  const 批 = (id: string, 附言?: string, u = 上级) => 以(u, () => 批准划转申请(id, 附言));

  it("划转：附一句，进操作记录和通知末尾，号码打码", async () => {
    expect(await 批(await 造申请(), ` 核过了 ${号} `)).toEqual({ ok: true });
    expect(await 记录("legacy-transfer-approve")).toMatchObject({ 附言: `核过了 ${号}` });
    const body = (await 最新通知(乙.id, "划转审核"))!.body;
    expect(body).toContain("批准了，项目已划到新的进程。 附言：核过了 ");
    expect(body).not.toContain(号);
  });
  it("划转：不写照旧；超过 100 字拒、状态不变；没权限的人先报权限", async () => {
    const id = await 造申请();
    expect(await 批(id, 长话)).toEqual({ ok: false, error: "附的话最多 100 字" });
    const 越权 = await 批(id, 长话, 丙);
    expect(越权.ok).toBe(false);
    expect(越权).not.toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.entLegacyTransfer.findUniqueOrThrow({ where: { id } })).status).toBe("待审核");
    expect(await 批(id, "  ")).toEqual({ ok: true });
    expect(await 记录("legacy-transfer-approve")).not.toHaveProperty("附言");
    expect((await 最新通知(乙.id, "划转审核"))!.body).toBe("上级某 批准了，项目已划到新的进程。");
  });
});

describe("项目合并", () => {
  const 造申请 = async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(T0);
    const c = await raw.customer.create({ data: { name: "并单客户", phone: "", salesOwnerId: 乙.id } });
    const 项目 = (name: string, ownerId: string) => raw.project.create({ data: { name, customerId: c.id, ownerId, creatorId: ownerId, bizLine: "内贸" } });
    const 留 = await 项目("留下项目", 乙.id), 并 = await 项目("并走项目", 丙.id);
    const r = await 以(乙, () => 发起跨负责人并(prisma, 留.id, 并.id, 乙, { 现在: T0 }));
    if (!r.ok || r.方式 !== "申请") throw new Error("应该是申请");
    return r.requestId;
  };
  const 批 = (id: string, 附言?: string, u = 上级) => 以(u, () => 处理跨并(id, "确认", undefined, 附言));
  const 合并记录 = async () => JSON.parse((await raw.auditLog.findFirstOrThrow({ where: { action: "merge", detail: { contains: "跨负责人" } } })).detail ?? "{}");
  const 状态 = async (id: string) => (await raw.entProjectMergeRequest.findUniqueOrThrow({ where: { id } })).status;

  it("合并：附一句，进操作记录和给发起人的通知末尾，号码打码", async () => {
    expect(await 批(await 造申请(), `同意 ${号}`)).toMatchObject({ ok: true });
    expect(await 合并记录()).toMatchObject({ 附言: `同意 ${号}` });
    const body = (await 最新通知(乙.id, "跨负责人合并"))!.body;
    expect(body).toContain(" 附言：同意 ");
    expect(body).not.toContain(号);
  });
  it("合并：超过 100 字拒、状态不变；没权限的人先报权限；不写照旧", async () => {
    const id = await 造申请();
    expect(await 批(id, 长话)).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 批(id, 长话, 乙)).toEqual({ ok: false, error: "你不是这张申请的确认人" });
    expect(await 状态(id)).toBe("待确认");
    expect(await 批(id)).toMatchObject({ ok: true });
    expect(await 合并记录()).not.toHaveProperty("附言");
    expect((await 最新通知(乙.id, "跨负责人合并"))!.body).not.toContain("附言");
  });
});

describe("删除申请", () => {
  beforeEach(async () => {
    await 写能力开关(能力表.删除申请, true); await 载入能力开关(); 忘掉企业版范围();
  });
  const 造申请 = async (名: string) => {
    const c = await raw.customer.create({ data: { name: 名, phone: "", salesOwnerId: 乙.id } });
    const r = await 以(乙, async () => 提交删除申请(乙, await 权限组织(), "customer", [c.id], "录入时建重了这一条记录", T0));
    if (!r.ok || !r.成的.length) throw new Error(JSON.stringify(r));
    return (await raw.entDeleteRequest.findFirstOrThrow({ where: { targetId: c.id } })).id;
  };
  const 批 = (ids: string[], 附言?: string, u = 总管) => 以(u, () => 同意删除(ids, 附言));
  const 记录们 = async () => (await raw.auditLog.findMany({ where: { action: "delete", summary: { startsWith: "同意 " } } })).map((a) => JSON.parse(a.detail ?? "{}"));

  it("删除：附一句，批量每条都带上，通知末尾有，号码打码", async () => {
    const ids = [await 造申请("重复甲"), await 造申请("重复乙")];
    expect(await 批(ids, ` 核过了 ${号} `)).toMatchObject({ ok: true, 没成的: [] });
    const 录 = await 记录们();
    expect(录).toHaveLength(2);
    for (const d of 录) expect(d).toMatchObject({ 附言: `核过了 ${号}` });
    const body = (await 最新通知(乙.id, "删除申请"))!.body;
    expect(body).toContain("恢复。 附言：核过了 ");
    expect(body).not.toContain(号);
    // 「我提交的」里也看得到，同样打码；原话只在操作记录
    for (const d of await raw.entDeleteRequest.findMany({ where: { id: { in: ids } } })) {
      expect(d.note).toMatch(/^附言：核过了 /);
      expect(d.note).not.toContain(号);
    }
  });
  it("删除：超过 100 字拒、状态不变；没权限的人先报权限；不写照旧", async () => {
    const id = await 造申请("重复丙");
    expect(await 批([id], 长话)).toEqual({ ok: false, error: "附的话最多 100 字" });
    const 越权 = await 批([id], 长话, 丙);
    expect(越权.ok).toBe(false);
    expect(越权).not.toEqual({ ok: false, error: "附的话最多 100 字" });
    expect((await raw.entDeleteRequest.findUniqueOrThrow({ where: { id } })).status).toBe("待处理");
    expect(await 批([id], "  ")).toMatchObject({ ok: true, 没成的: [] });
    expect((await raw.entDeleteRequest.findUniqueOrThrow({ where: { id } })).note).toBeNull();
    expect((await 记录们())[0]).not.toHaveProperty("附言");
    expect((await 最新通知(乙.id, "删除申请"))!.body).toMatch(/系统管理员恢复。$/);
  });
});

const 造移交 = async (status: string, toUserId: string) => {
  const c = await raw.customer.create({ data: { name: "移交客户", phone: "", salesOwnerId: 乙.id } });
  return (await raw.entHandover.create({ data: {
    kind: "转让", status, fromUserId: 乙.id, toUserId, byUserId: 乙.id, reviewerId: 上级.id,
    customerIds: JSON.stringify([c.id]), projectIds: "[]", counts: JSON.stringify({ 客户: 1 }),
  } })).id;
};
const 状态 = async (id: string) => (await raw.entHandover.findUniqueOrThrow({ where: { id } })).status;

describe("移交审核", () => {
  const 过 = (id: string, 附言?: string, u = 上级, to = 丙.id) => 以(u, () => 审核通过交接(id, to, undefined, 附言));

  it("移交审核：附一句，进操作记录，给申请人发一条带附言的通知，号码打码", async () => {
    const id = await 造移交("待审核", 丙.id);
    expect(await 过(id, ` 交接清楚 ${号} `)).toMatchObject({ ok: true });
    expect(await 记录("assign")).toMatchObject({ 附言: `交接清楚 ${号}` });
    const body = (await 最新通知(乙.id, "交接"))!.body;
    expect(body).toContain("负责人。 附言：交接清楚 ");
    expect(body).not.toContain(号);
  });
  it("移交审核：超过 100 字拒、状态不变；没权限的人先报权限；不写不多发通知", async () => {
    const id = await 造移交("待审核", 丙.id);
    expect(await 过(id, 长话)).toEqual({ ok: false, error: "附的话最多 100 字" });
    const 越权 = await 过(id, 长话, 丙);
    expect(越权.ok).toBe(false);
    expect(越权).not.toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 状态(id)).toBe("待审核");
    expect(await 过(id)).toMatchObject({ ok: true });
    expect(await 记录("assign")).not.toHaveProperty("附言");
    expect(await 最新通知(乙.id, "交接")).toBeNull();
    // 后点的照旧提示，附言不落
    expect((await 过(id, "晚了")).ok).toBe(false);
    expect(await 记录("assign")).not.toHaveProperty("附言");
    expect(await 最新通知(乙.id, "交接")).toBeNull();
  });
  it("移交审核：审核人就是接手人，附言随确认通知给申请人", async () => {
    const id = await 造移交("待审核", 上级.id);
    expect(await 过(id, "我来接", 上级, 上级.id)).toMatchObject({ ok: true });
    expect(await 记录("assign")).toMatchObject({ 附言: "我来接" });
    expect((await 最新通知(乙.id, "交接"))!.body).toMatch(/ 附言：我来接$/);
  });
});

describe("接手确认", () => {
  const 认 = (id: string, 附言?: string, u = 丙) => 以(u, () => 确认交接(id, 附言));

  it("接手确认：附一句，进操作记录和给申请人的通知末尾，号码打码", async () => {
    const id = await 造移交("待确认", 丙.id);
    expect(await 认(id, ` 已收到 ${号} `)).toMatchObject({ ok: true });
    expect(await 记录("assign")).toMatchObject({ 附言: `已收到 ${号}` });
    const body = (await 最新通知(乙.id, "交接"))!.body;
    expect(body).toContain(" 附言：已收到 ");
    expect(body).not.toContain(号);
  });
  it("接手确认：超过 100 字拒、状态不变；不是接手人先报权限；不写照旧", async () => {
    const id = await 造移交("待确认", 丙.id);
    expect(await 认(id, 长话)).toEqual({ ok: false, error: "附的话最多 100 字" });
    expect(await 认(id, 长话, 上级)).toEqual({ ok: false, error: "只有接手人自己能确认" });
    expect(await 状态(id)).toBe("待确认");
    expect(await 认(id, "  ")).toMatchObject({ ok: true });
    expect(await 记录("assign")).not.toHaveProperty("附言");
    expect((await 最新通知(乙.id, "交接"))!.body).not.toContain("附言");
  });
});
