/** 到账截图认金额的接口（T-1182）：开关、权限、切换视图、太大、太忙、不写库。识别用替身，数据都是编的 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null }, 视图: false, 认: null as null | (() => Promise<unknown>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/biz-core/view-as", async (原) => ({ ...(await 原<object>()), 正在切换视图: async () => mocks.视图 }));
vi.mock("@/lib/card-scan/server/pool", async (原) => ({
  ...(await 原<object>()),
  取识别池: () => ({ 认: async () => mocks.认 ? mocks.认() : ["转账成功", "金额 USD 500.00"].map((text, i) => ({ text, poly: [[10, i * 30], [300, i * 30], [300, i * 30 + 14], [10, i * 30 + 14]] })) }),
}));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 规则 } from "@/lib/biz-core/rules";
import { 识图最大字节 } from "@/lib/local-ocr/handle";
import { GET, POST } from "@/app/api/receipt-ocr/route";
import { 设粘贴开关 } from "@/app/(app)/settings/paste-switch-actions";
import { 认收款 } from "@/packs/finance/lib/local-ocr/receipt";
import { 权限组织 } from "@/lib/biz-core/org";
import { 凭证卡数据of } from "@/packs/finance/lib/proof-card-db";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 销售: 人, 别人: 人, 甲 = "";
const 造人 = async (key: string, role: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, email: u.email, role, title: "", avatar: null };
};
const 开 = async (项: Partial<Record<"board" | "shot" | "proof", boolean>> = {}) => {
  const { board = true, shot = true, proof = true } = 项;
  await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", board); await 写能力开关("receipt-ocr", shot); await 写能力开关("finance-proof", proof); await 写能力开关("invoice-by-amount", true);
  invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
};
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_900_000_000_000);
  mocks.视图 = false; mocks.认 = null;
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  await 造人("dir", "ADMIN", "director"); 销售 = await 造人("s1", "SALES", "sales"); 别人 = await 造人("s2", "SALES", "sales");
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  const 客户id = (await prisma.customer.create({ data: { name: "编造客户甲", phone: "13800000001", salesOwnerId: 销售.id } })).id;
  甲 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: 客户id, ownerId: 销售.id, creatorId: 销售.id, phase: "商机", node: "签订合同" } })).id;
  忘掉企业版范围();
  await 开();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

const 图 = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const 认 = async (u: 人, 字节: Uint8Array = 图) => {
  mocks.user = { ...u };
  const res = await 以谁的身份(u.id, () => POST(new Request(`http://x/api/receipt-ocr?projectId=${甲}`, { method: "POST", body: 字节 as BodyInit })));
  return { 码: res.status, j: res.status === 404 ? null : await res.json() };
};
const 探 = async (u: 人) => { mocks.user = { ...u }; return (await 以谁的身份(u.id, () => GET(new Request(`http://x/api/receipt-ocr?projectId=${甲}`)))).status; };
const 库 = async () => [await prisma.entProjectPayment.count(), await prisma.attachment.count(), await prisma.auditLog.count()];

describe("/api/receipt-ocr", () => {
  it("开关默认关；只有总管理和系统管理员能开；c2 那种没授权文件的现状模式下开了就生效", async () => {
    await prisma.setting.deleteMany({ where: { key: { contains: "receipt-ocr" } } });
    invalidateSettingsCache(); 清能力缓存(); await 载入能力开关();
    expect(await 探(销售)).toBe(404);
    const 主管 = await 造人("s3", "ADMIN", "sales_mgr"), 总 = await prisma.user.findUniqueOrThrow({ where: { email: "dir@x" } });
    for (const u of [销售, 主管]) {
      mocks.user = { ...u };
      expect(await 设粘贴开关("receipt_ocr", true)).toMatchObject({ ok: false });
    }
    expect(await 探(销售)).toBe(404);
    mocks.user = { id: 总.id, name: 总.name, email: 总.email, role: 总.role, title: "", avatar: null };
    expect(await 设粘贴开关("receipt_ocr", true)).toEqual({ ok: true });
    expect(await 探(销售)).toBe(200);
    mocks.user = { id: 总.id, name: 总.name, email: 总.email, role: 总.role, title: "", avatar: null };
    expect(await 设粘贴开关("receipt_ocr", false)).toEqual({ ok: true });
    expect(await 探(销售)).toBe(404);
  });
  it("新加元是新加坡元，写在金额前后都不认成加元", () => {
    for (const 行 of ["金额 新加元 500.00", "金额 500.00 新加元"]) {
      expect(认收款(["转账成功", 行]).金额们[0], 行).toMatchObject({ 值: 500, 币: "SGD" });
    }
    expect(认收款(["转账成功", "金额 加元 500.00"]).金额们[0].币).toBe("CAD");
  });
  it("认出给建议；不写库、不记日志", async () => {
    const 前 = await 库();
    const r = await 认(销售);
    expect(r.码).toBe(200);
    expect(r.j.认到.金额们).toEqual([{ 值: 500, 币: "USD", 原文: "金额 USD 500.00" }]);
    expect(await 库()).toEqual(前);
    expect(await 探(销售)).toBe(200);
  });
  it("停付费停了财务：识别接口当没有，续上照认（T-1813）", async () => {
    expect((await 认(销售)).码).toBe(200);
    vi.stubEnv("CRM_PACKS_PAUSED", "财务");
    expect((await 认(销售)).码).toBe(404);
    expect(await 探(销售)).toBe(404);
    vi.stubEnv("CRM_PACKS_PAUSED", "");
    expect((await 认(销售)).码).toBe(200);
  });
  it("开关、板块、凭证任一关着：404", async () => {
    for (const 项 of [{ shot: false }, { board: false }, { proof: false }]) {
      await 开(项);
      expect((await 认(销售)).码, JSON.stringify(项)).toBe(404);
      expect(await 探(销售), JSON.stringify(项)).toBe(404);
    }
  });
  it("开关随页面数据带下来：都开才带；任一关着、切换视图不带", async () => {
    const 带 = async () => 以谁的身份(销售.id, async () => {
      const p = await prisma.project.findUniqueOrThrow({ where: { id: 甲 } });
      return (await 凭证卡数据of(销售, await 权限组织(), { ...p, 已加入: [] } as never, true))?.回款.到账截图;
    });
    expect(await 带()).toBe(true);
    mocks.视图 = true;
    expect(await 带()).toBeUndefined();
    mocks.视图 = false;
    for (const 项 of [{ shot: false }, { board: false }, { proof: false }]) {
      await 开(项);
      expect(await 带(), JSON.stringify(项)).toBeUndefined();
    }
  });
  it("不是这单的人 403；切换视图 403", async () => {
    expect((await 认(别人)).码).toBe(403);
    expect(await 探(别人)).toBe(403);
    mocks.视图 = true;
    expect((await 认(销售)).码).toBe(403);
    expect(await 探(销售)).toBe(403);
  });
  it("太大 413；同时认的太多 429", async () => {
    const 大 = new Uint8Array(识图最大字节 + 1); 大.set(图);
    expect((await 认(销售, 大)).码).toBe(413);
    let 放!: () => void; let 进 = 0;
    const 门 = new Promise<void>((r) => { 放 = r; });
    mocks.认 = async () => { 进++; await 门; return []; };
    const 前两个 = [认(销售), 认(销售)];
    await vi.waitFor(() => expect(进).toBe(2));
    expect((await 认(销售)).码).toBe(429);
    放();
    expect((await Promise.all(前两个)).map((x) => x.码)).toEqual([200, 200]);
  });
});
