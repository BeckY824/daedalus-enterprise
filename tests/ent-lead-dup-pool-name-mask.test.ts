/**
 * T-1123 补：线索转客户撞号、导入试跑的联系人撞号、飞书「已经记过了」里拼的客户名——
 * 公海客户的名字整串是号码要打码（公海名打码）；不在公海的、普通名字一字不变。号码全是编造的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "tester-id", name: "测试员", email: "t", role: "ADMIN", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: false }) };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 读本地索引 } from "@/lib/enterprise-import/report";
import { 按编号认 } from "@/packs/feishu/lib/feishu-write-mark";
import { convertLead } from "@/app/(app)/leads/actions";

const 整号名 = "139 0000 0202";
const 码 = "139****0202";
const 号 = "13800005555";
let 别人: string;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  忘掉企业版范围();
  await raw.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "ADMIN", password: "x" } });
  别人 = (await raw.user.create({ data: { email: "o@t", name: "别人", role: "SALES", password: "x" } })).id;
  await raw.entMember.createMany({ data: [{ userId: "tester-id", bizRole: "director" }, { userId: 别人, bizRole: "sales" }] });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 建 = async (name: string, 公海: boolean) => {
  const c = await raw.customer.create({ data: { name, phone: "", salesOwnerId: 别人 } });
  if (公海) await raw.customerPool.create({ data: { customerId: c.id } });
  await raw.contact.create({ data: { name: "联系人一", customerId: c.id, phone: 号, isPrimary: true } });
  return c;
};
const 转 = async () => {
  const l = await raw.lead.create({ data: { name: "测试线索公司", phone: 号, ownerId: "tester-id", source: "其他" } });
  const r = await convertLead(l.id, undefined, undefined);
  if (r.ok || !r.撞号) throw new Error("应当撞号");
  return { error: r.error, 客户名: r.撞号.客户名 };
};

describe("线索转客户撞号", () => {
  it("公海里的整串号码名：提示句和 撞号.客户名 都打码", async () => {
    await 建(整号名, true);
    const r = await 转();
    expect(r.客户名).toBe(码);
    expect(r.error).toContain(`「${码}」（在公海里）`);
    expect(r.error).not.toContain(整号名);
  });

  it("不在公海的号码名、公海里的普通名字：一字不变", async () => {
    const c = await 建(整号名, false);
    let r = await 转();
    expect(r.客户名).toBe(整号名);
    expect(r.error).toContain(`「${整号名}」（负责人：别人）`);
    await raw.customer.update({ where: { id: c.id }, data: { name: "测试客户甲" } });
    await raw.customerPool.create({ data: { customerId: c.id } });
    r = await 转();
    expect(r.客户名).toBe("测试客户甲");
    expect(r.error).toContain("「测试客户甲」");
  });
});

describe("导入试跑：已记着这个号的联系人所属客户名", () => {
  it.each([[true, 码], [false, 整号名]])("公海 %s", async (公海, 名) => {
    await 建(整号名, 公海);
    const 索引 = await 读本地索引("excel");
    expect(索引.联系人号?.get(`phone|${号}`)?.map((x) => x.customerName)).toEqual([名]);
  });
});

describe("飞书同一条消息再来：记在哪位客户名下", () => {
  it.each([[true, 码], [false, 整号名]])("公海 %s", async (公海, 名) => {
    const c = await 建(整号名, 公海);
    const f = await raw.followUp.create({ data: { customerId: c.id, ownerId: "tester-id", type: "电话", title: "测试沟通", content: "测试沟通" } });
    const i = await raw.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "m1", senderExternalId: "u1", followUpId: f.id, status: "processing" } });
    const 认 = await 按编号认({ id: "tester-id" }, i.id);
    expect(认).toMatchObject({ 种: "认到", 看不到: false, 客户名: 名 });
  });
});
