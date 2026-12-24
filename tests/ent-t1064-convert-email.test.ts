/**
 * T-1064：有电话的线索转客户，邮箱已被别的客户（含联系人、公海）占着时照样转，新客户的邮箱留空并提示；
 * 线索上的原邮箱保留。没电话、只靠邮箱的线索照旧按查重走。
 * 企业版项目模式是锁定开着的，单条转客户这条老路要关着才走得到（同 contact-attachments.test.ts）
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "tester-id", name: "测试员", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: false }) };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { BUSINESS_PRESETS } from "@/lib/business-config";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { convertLead, mergeLeadInto } from "@/app/(app)/leads/actions";

const 提示话 = "邮箱已被别的客户使用，没有带过去";
let 对方: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  忘掉企业版范围();
  await raw.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "SALES", password: "x" } });
  const 别人 = (await raw.user.create({ data: { email: "o@t", name: "别人", role: "SALES", password: "x" } })).id;
  await raw.entMember.createMany({ data: [{ userId: "tester-id", bizRole: "sales" }, { userId: 别人, bizRole: "sales" }] });
  对方 = (await raw.customer.create({ data: { name: "测试客户乙", phone: "", salesOwnerId: 别人, extra: { create: { email: "other@example.com" } } } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 线索 = (name: string, phone: string, email: string, contact: string | null = null) =>
  raw.lead.create({ data: { name, phone, email, contact, ownerId: "tester-id", source: "其他" } });

const 转后 = async (leadId: string) => {
  const r = await convertLead(leadId, undefined, undefined);
  if (!r.ok) throw new Error(r.error);
  const c = await raw.customer.findUniqueOrThrow({ where: { id: r.customerId }, include: { contacts: true, extra: true } });
  return { r, c, 邮箱们: [c.extra?.email, ...c.contacts.map((x) => x.email)].filter(Boolean) };
};

describe("有电话的线索，邮箱被别家占着：照转、邮箱留空、提示", () => {
  it.each([
    ["别家客户档案", async () => "Other@example.com"],
    ["别家联系人", async () => {
      await raw.contact.create({ data: { name: "联系人乙", customerId: 对方, email: "person@example.com" } });
      return "person@example.com";
    }],
    ["公海客户", async () => {
      await raw.customerPool.create({ data: { customerId: 对方 } });
      return "other@example.com";
    }],
  ])("%s", async (_, 备) => {
    const 邮箱 = await 备();
    const l = await 线索("测试线索公司", "13800005555", 邮箱);
    const { r, c, 邮箱们 } = await 转后(l.id);
    expect(r.提示).toBe(提示话);
    expect(邮箱们).toEqual([]);
    expect(c.contacts[0].phone).toBe("13800005555");
    expect(c.remark ?? "").not.toContain(邮箱);
    expect((await raw.lead.findUniqueOrThrow({ where: { id: l.id } })).email).toBe(邮箱);
  });

  it("没人占的邮箱照带，不提示", async () => {
    const l = await 线索("测试线索公司", "13800005555", "free@example.com", "联系人甲");
    const { r, 邮箱们 } = await 转后(l.id);
    expect(r.提示).toBeUndefined();
    expect(邮箱们).toEqual(["free@example.com"]);
  });

  it("两人同时转同一个邮箱：只有一家带上", async () => {
    const a = await 线索("测试线索公司甲", "13800005551", "same@example.com");
    const b = await 线索("测试线索公司丙", "13800005552", "same@example.com");
    const rs = await Promise.all([转后(a.id), 转后(b.id)]);
    expect(rs.filter((x) => x.r.提示 === 提示话)).toHaveLength(1);
    expect(await raw.contact.count({ where: { email: "same@example.com" } })).toBe(1);
  });

  it("并进已有客户：不覆盖客户原邮箱", async () => {
    const 我的 = await raw.customer.create({
      data: { name: "测试客户甲", phone: "", salesOwnerId: "tester-id", contacts: { create: { name: "联系人丁", phone: "13800007777", email: "keep@example.com" } } },
    });
    const l = await 线索("测试线索公司", "13800007777", "other@example.com");
    expect(await mergeLeadInto(l.id, 我的.id)).toMatchObject({ ok: true });
    expect((await raw.contact.findMany({ where: { customerId: 我的.id } })).map((x) => x.email)).toEqual(["keep@example.com"]);
  });

  it("只读通道关着（CRM_READ_POOL=0）、占邮箱那家负责人已离职：照转不卡死", async () => {
    await raw.user.update({ where: { email: "o@t" }, data: { active: false } });
    const l = await 线索("测试线索公司", "13800005555", "other@example.com");
    vi.stubEnv("CRM_READ_POOL", "0");
    const 转 = 转后(l.id);
    const 先到 = await Promise.race([转, new Promise((ok) => setTimeout(() => ok("超时"), 3000))]);
    if (先到 === "超时") await 转.catch(() => null); // 等卡住那笔放掉连接
    expect(先到).toMatchObject({ r: { 提示: 提示话 }, 邮箱们: [] });
  }, 60_000);

  it("外贸版没电话、只靠邮箱的线索照旧按查重挡下", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    忘掉企业版范围();
    await setSetting("business", BUSINESS_PRESETS["外贸出口"]);
    const l = await 线索("测试线索公司", "", "other@example.com");
    const r = await convertLead(l.id);
    expect(r).toMatchObject({ ok: false, 撞号: expect.anything() });
    expect(await raw.customer.count()).toBe(1);
  });
});
