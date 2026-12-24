/**
 * T-1064：客户页单格、编辑框改微信 / WhatsApp / 邮箱（外贸档案格）成别家已占用的号要挡（号码全公司唯一）；
 * 没动过的老号、只改格式不挡；撞公海客户按公海那句话说
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "tester-id", name: "测试员", email: "t", role: "SALES", title: "" },
  漏过预查: false, // 编辑框事务外那一遍当没撞（等于查完之后别人才占上），让事务里那一遍去撞
  留痕时: null as null | (() => Promise<unknown>), // 主表写完、写档案之前插进来的别人的改动
}));
vi.mock("@/lib/enterprise/customer-phone-db", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/customer-phone-db")>();
  return { ...m, 档案号撞着: (...a: Parameters<typeof m.档案号撞着>) => (mocks.漏过预查 ? ((mocks.漏过预查 = false), Promise.resolve(null)) : m.档案号撞着(...a)) };
});
vi.mock("@/lib/audit", async (原) => {
  const m = await 原<typeof import("@/lib/audit")>();
  return { ...m, recordAudit: async (...a: Parameters<typeof m.recordAudit>) => { const 插 = mocks.留痕时; mocks.留痕时 = null; await 插?.(); return m.recordAudit(...a); } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer, patchCustomer } from "@/app/(app)/customers/actions";

let 别人: string;
let 自己: string;
let 对方: string;
const 原档 = { wechat: "test_mine01", email: "mine@example.com", whatsapp: "+8613800001111" };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  mocks.漏过预查 = false;
  mocks.留痕时 = null;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  忘掉企业版范围();
  await raw.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "SALES", password: "x" } });
  别人 = (await raw.user.create({ data: { email: "o@t", name: "别人", role: "SALES", password: "x" } })).id;
  await raw.entMember.createMany({ data: [{ userId: "tester-id", bizRole: "sales" }, { userId: 别人, bizRole: "sales" }] });
  自己 = (await raw.customer.create({ data: { name: "测试客户甲", phone: "", salesOwnerId: "tester-id", extra: { create: 原档 } } })).id;
  对方 = (await raw.customer.create({ data: { name: "测试客户乙", phone: "", salesOwnerId: 别人, extra: { create: { wechat: "test_other01", email: "other@example.com", whatsapp: "+8613800002222" } } } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

const 档 = () => raw.customerExtra.findUniqueOrThrow({ where: { customerId: 自己 }, select: { wechat: true, email: true, whatsapp: true } });
const 编辑 = async (extra: Record<string, string>, remark: string | null = null) => saveCustomer({
  id: 自己, updatedAt: (await raw.customer.findUniqueOrThrow({ where: { id: 自己 } })).updatedAt.toISOString(), name: "测试客户甲", phone: "", school: null, grade: null, major: null,
  followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark,
  salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null, extra,
} as Parameters<typeof saveCustomer>[0]);

/** 成了回空串，没成回那句话（红了看得见是哪句） */
const 结 = async (p: Promise<{ ok: boolean; error?: string }>) => { const r = await p; return r.ok ? "" : r.error; };

const 别家号 = [["wechat", "微信", "TEST_OTHER01"], ["email", "邮箱", "Other@example.com"], ["whatsapp", "WhatsApp", "+86 138 0000 2222"]] as const;

describe.each([
  ["单格", (k: string, v: string) => patchCustomer(自己, k as "wechat", v)],
  ["编辑框", (k: string, v: string) => 编辑({ ...原档, [k]: v })],
])("%s改成别家占着的号", (_, 改) => {
  it.each(别家号)("%s 挡下、库里不动", async (k, 叫法, v) => {
    const r = await 改(k, v);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining(`${叫法} `) });
    expect(await 档()).toEqual(原档);
  });
  it("别家联系人身上的号也算；没人占的照改", async () => {
    await raw.contact.create({ data: { name: "联系人乙", customerId: 对方, wechat: "test_contact01" } });
    expect(await 改("wechat", "test_contact01")).toMatchObject({ ok: false });
    expect(await 结(改("wechat", "test_free01"))).toBe("");
    expect((await 档()).wechat).toBe("test_free01");
  });
  it("撞公海客户：说公海那句，不露客户名和负责人", async () => {
    await raw.customerPool.create({ data: { customerId: 对方 } });
    const r = await 改("wechat", "test_other01");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    expect(JSON.stringify(r)).not.toMatch(/测试客户乙|别人/);
  });
});

describe("老号不挡", () => {
  beforeEach(async () => {
    await raw.customerExtra.update({ where: { customerId: 对方 }, data: 原档 });
  });
  it("没动过的重号不挡；只改格式不挡", async () => {
    expect(await 结(编辑({ ...原档 }))).toBe("");
    expect(await 结(编辑({ wechat: "TEST_MINE01", email: "Mine@example.com", whatsapp: "138 0000 1111" }))).toBe("");
    expect(await 结(patchCustomer(自己, "wechat", "test_mine01"))).toBe("");
    expect(await 结(patchCustomer(自己, "whatsapp", "+86 138-0000-1111"))).toBe("");
  });
});

describe("两人同时改成同一个没人占的号：只成一个", () => {
  let 另一位: string;
  beforeEach(async () => {
    另一位 = (await raw.customer.create({ data: { name: "测试客户丙", phone: "", salesOwnerId: "tester-id" } })).id;
  });
  const 新号 = [["wechat", "微信", "test_new01"], ["email", "邮箱", "new01@example.com"], ["whatsapp", "WhatsApp", "+8613800003333"]] as const;
  const 单 = (id: string, k: string, v: string) => patchCustomer(id, k as "wechat", v);
  const 有这号的 = (k: string, v: string) => raw.customerExtra.count({ where: { [k]: v } });
  const 只成一个 = async (叫法: string, 两个: Promise<{ ok: boolean; error?: string }>[]) => {
    const rs = await Promise.all(两个);
    expect(rs.filter((r) => r.ok)).toHaveLength(1);
    expect(rs.find((r) => !r.ok)?.error).toContain(`${叫法} `);
  };
  it.each(新号)("单格对单格：%s", async (k, 叫法, v) => {
    await 只成一个(叫法, [单(自己, k, v), 单(另一位, k, v)]);
    expect(await 有这号的(k, v)).toBe(1);
  });
  it.each(新号)("单格对编辑框：%s；编辑框没成时别的改动也不落库", async (k, 叫法, v) => {
    const 框 = 编辑({ ...原档, [k]: v }, "编辑框改过");
    await 只成一个(叫法, [框, 单(另一位, k, v)]);
    expect(await 有这号的(k, v)).toBe(1);
    const 框成了 = (await 框).ok;
    const { remark } = await raw.customer.findUniqueOrThrow({ where: { id: 自己 }, select: { remark: true } });
    expect(remark === "编辑框改过").toBe(框成了);
  });
  it("两人同时新建带同一个没人占的微信：只建成一位", async () => {
    const 建 = (name: string, phone: string) => saveCustomer({ name, phone, school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null, extra: { wechat: "test_new02" }, 企业资料: { bizLine: "外贸" } } as Parameters<typeof saveCustomer>[0]);
    await 只成一个("微信", [建("测试客户戊", "13800004445"), 建("测试客户己", "13800004446")]);
    expect(await 有这号的("wechat", "test_new02")).toBe(1);
  });
  it("新建客户带的微信被占：整笔不建", async () => {
    const 建 = () => saveCustomer({ name: "测试客户丁", phone: "13800004444", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null, extra: { wechat: "test_other01" }, 企业资料: { bizLine: "外贸" } } as Parameters<typeof saveCustomer>[0]);
    expect(await 建()).toMatchObject({ ok: false, error: expect.stringContaining("微信 ") });
    expect(await raw.customer.count({ where: { name: "测试客户丁" } })).toBe(0);
  });
});

describe("只读通道关着（CRM_READ_POOL=0）、撞到的那位负责人已离职：事务里读离职负责人走 tx，不卡死", () => {
  const 限时回 = async (p: Promise<unknown>) => {
    const 先到 = await Promise.race([p, new Promise((ok) => setTimeout(() => ok("超时"), 3000))]);
    // 卡住的那笔要等它自己超时放掉连接，别拖累后面的用例
    if (先到 === "超时") await p.catch(() => null);
    return 先到;
  };
  beforeEach(async () => {
    await raw.user.update({ where: { id: 别人 }, data: { active: false } });
    vi.stubEnv("CRM_READ_POOL", "0");
  });
  const 离职话 = { ok: false, error: expect.stringContaining("负责人已离职") };
  it("编辑框", async () => {
    mocks.漏过预查 = true;
    expect(await 限时回(编辑({ ...原档, wechat: "test_other01" }))).toMatchObject(离职话);
  }, 60_000);
  it("新建", async () => {
    const 建 = saveCustomer({ name: "测试客户丁", phone: "13800004444", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null, extra: { wechat: "test_other01" }, 企业资料: { bizLine: "外贸" } } as Parameters<typeof saveCustomer>[0]);
    expect(await 限时回(建)).toMatchObject(离职话);
  }, 60_000);
});

describe("编辑框没动号、保存途中别人改了这位的号又被第三家占了旧号：照实说哪格没存", () => {
  const 别人插一脚 = () => {
    mocks.留痕时 = async () => {
      await raw.customerExtra.update({ where: { customerId: 自己 }, data: { wechat: "test_moved01" } });
      await raw.customerExtra.update({ where: { customerId: 对方 }, data: { wechat: 原档.wechat } });
    };
  };
  const 没存话 = { ok: false, error: expect.stringMatching(/其他改动已保存.*微信.*没存/) };
  const 主表备注 = async () => (await raw.customer.findUniqueOrThrow({ where: { id: 自己 } })).remark;
  it("版本号对得上那一支", async () => {
    别人插一脚();
    expect(await 编辑({ ...原档 }, "改过备注")).toMatchObject(没存话);
    expect(await 主表备注()).toBe("改过备注");
  });
  it("版本号旧了、自动合并那一支", async () => {
    const 开框时 = await raw.customer.findUniqueOrThrow({ where: { id: 自己 } });
    await raw.customer.update({ where: { id: 自己 }, data: { school: "同事改的", updatedAt: new Date(开框时.updatedAt.getTime() + 1000) } });
    const 原值 = { name: "测试客户甲", phone: "", school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null, salesOwnerId: "tester-id", channelId: null, referrerCustomerId: null };
    别人插一脚();
    const r = await saveCustomer({ ...原值, id: 自己, updatedAt: 开框时.updatedAt.toISOString(), base: 原值, remark: "改过备注", extra: { ...原档 } } as Parameters<typeof saveCustomer>[0]);
    expect(r).toMatchObject(没存话);
    expect(await 主表备注()).toBe("改过备注");
  });
});
