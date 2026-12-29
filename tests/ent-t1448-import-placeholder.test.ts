/** T-1448 实操不过项：导入名单的手机号一格只有占位假号（十一个 1）时，不写进去、不拿来认老客户；一格两号里占位的那个丢掉 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 执行导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 摊开 } from "@/lib/import/plan";
import { getBusiness } from "@/lib/business";
import { 清空暂存 } from "@/lib/import/staging";

const 占位 = "11111111111", 真号 = "13900000001";
let 甲: string;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  清空暂存();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 人 = async (email: string, bizRole: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "MEMBER", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  甲 = await 人("jia", "sales_domestic");
  mocks.user = { ...mocks.user, id: await 人("boss", "director"), role: "ADMIN" };
});
afterEach(() => { vi.unstubAllEnvs(); });

const 头 = ["客户名称", "手机号"];
const 方案 = async (数据: string[][]): Promise<导入方案> => ({ 表头: 头, 数据, 映射: 猜列(头, 字段表(await getBusiness())), 重复行: "跳过" });
const 导 = async (数据: string[][]) => {
  const r = await 执行导入(await 方案(数据), "a.xlsx");
  if (!r.ok) throw new Error(r.error);
};
const 行 = async (格: string) => {
  const p = await 方案([["编造公司乙", 格]]);
  return 摊开({ 表头: p.表头, 数据: p.数据, 映射: p.映射, 字段表: 字段表(await getBusiness()) })[0];
};
const 老客 = (phone: string) => prisma.customer.create({ data: { name: "编造公司甲", phone, salesOwnerId: 甲 } });
const 新客 = () => prisma.customer.findFirst({ where: { name: "编造公司乙" }, include: { contacts: true } });

describe("导入名单里的占位假号", () => {
  it.each([占位, "13800000000", "12345678901", "+86 11111111111"])("老客户也是占位号 %s：不说撞了老客户，说号码是占位的、请改成真号", async (格) => {
    await 老客(格);
    const r = await 行(格);
    expect(r.值.phone).toBeUndefined();
    expect(r.进不了).toBe("电话是占位号码，请改成真实号码");
    await 导([["编造公司乙", 格]]);
    expect(await 新客()).toBeNull();
  });
  it("电话是占位号、WhatsApp 是真号：照常按 WhatsApp 认、建得进", async () => {
    await 老客(占位);
    const 头 = ["客户名称", "手机号", "WhatsApp"];
    const p = { 表头: 头, 数据: [["编造公司乙", 占位, 真号]], 映射: 猜列(头, 字段表(await getBusiness())), 重复行: "跳过" } as 导入方案;
    const r = await 执行导入(p, "a.xlsx");
    if (!r.ok) throw new Error(r.error);
    const 新 = await 新客();
    expect(新).not.toBeNull();
    expect(JSON.stringify(新)).toContain(真号);
    expect([新!.phone, ...新!.contacts.map((c) => c.phone)]).not.toContain(占位);
  });
  it.each(["/", "，", "、", "；"])("座机带分机和占位号用「%s」隔开：座机照写，前后哪个次序都一样", async (隔) => {
    for (const 格 of [`0755-86123456-8001${隔}${占位}`, `${占位}${隔}0755-86123456-8001`, `１１１１１１１１１１１${隔}0755-86123456-8001`]) {
      const r = await 行(格);
      expect(r.值.phone?.replace(/\D/g, ""), 格).toBe("0755861234568001");
      expect(r.进不了, 格).toBeFalsy();
    }
  });
  it("预览说清没写进去", async () => {
    const r = await 行(占位);
    expect(r.值.phone).toBeUndefined();
    expect(r.问题).toMatchObject([{ 原值: 占位, 严重: "留空" }]);
    expect(r.问题[0].说法).toContain("占位号码");
  });
  it.each([`${占位}/${真号}`, `${真号}/${占位}`])("一格两号 %s：只留真号，真号照旧认老客户", async (格) => {
    expect((await 行(格)).值.phone).toBe(真号);
    await 老客(真号);
    await 导([["编造公司乙", 格]]);
    expect(await 新客()).toBeNull();
  });
  it("用空格隔开的占位号和真号：取真号", async () => {
    for (const 格 of [`${占位} ${真号}`, `${真号} ${占位}`]) expect((await 行(格)).值.phone).toBe(真号);
  });
  it("占位号和带字母的微信号写一格：电话不写占位号，微信照收；另有真号用真号", async () => {
    const r = await 行(`${占位}/sqin175`);
    expect(r.值.phone).toBeUndefined();
    expect(r.值.wechat).toBe("sqin175");
    expect(JSON.stringify(r.问题.map((q) => q.说法))).not.toContain(`按 ${占位} 导入`);
    expect((await 行(`${占位}/${真号}/sqin175`)).值.phone).toBe(真号);
  });
  it("WhatsApp 那列是占位号：不写、不顶替电话；电话也是占位的照样说占位", async () => {
    const 表 = [...字段表(await getBusiness()).filter((f) => f.名 !== "whatsapp"), { 名: "whatsapp", label: "WhatsApp", kind: "text", 别名: [] }] as never;
    const 摊 = (格: string[]) => 摊开({ 表头: ["客户名称", "手机号", "WhatsApp"], 数据: [["编造公司乙", ...格]], 映射: ["name", "phone", "whatsapp"], 字段表: 表 })[0];
    for (const 格 of [["", 占位], [占位, 占位]]) {
      const r = 摊(格);
      expect(r.值.phone).toBeUndefined();
      expect(r.值.whatsapp).toBeUndefined();
      expect(r.进不了).toBe("电话是占位号码，请改成真实号码");
    }
    for (const 格 of [`${占位}/${真号}/13900000002`, `${占位}/${真号}/sqin175`, `${占位}/sqin175`, `${占位}（周末回）`, `${占位} +1 202 555 0143`]) {
      const r = 摊(["13900000003", 格]);
      expect(r.值.phone).toBe("13900000003");
      expect(r.值.whatsapp).toBeUndefined();
      expect(r.值.remark).toContain(格);
    }
    expect(JSON.stringify(摊(["13900000003", 占位]))).not.toContain(`WhatsApp：${占位}`);
    expect(摊([真号, 占位]).值.phone).toBe(真号);
  });
  it.each([`${占位} +1 202 555 0143`, "1234567890 +65 9123 4567"])("占位号空格接国外号 %s：不拼成一个号，两列都留空、原文进备注", async (格) => {
    const r = await 行(格);
    expect(r.值.phone).toBeUndefined();
    expect([...(r.另号 ?? []), ...(r.同格号 ?? [])]).toEqual([]);
    expect(r.值.remark).toContain(格);
    expect(r.值.remark).not.toContain("另一个电话");
    expect(r.进不了).toBe("号码里混着占位号码，请只留真实号码");
    const 表 = [...字段表(await getBusiness()).filter((f) => f.名 !== "whatsapp"), { 名: "whatsapp", label: "WhatsApp", kind: "text", 别名: [] }] as never;
    const w = 摊开({ 表头: ["客户名称", "手机号", "WhatsApp"], 数据: [["编造公司乙", 真号, 格]], 映射: ["name", "phone", "whatsapp"], 字段表: 表 })[0];
    expect(w.值).toMatchObject({ phone: 真号 });
    expect(w.值.whatsapp).toBeUndefined();
    expect(w.值.remark).toContain(格);
  });
  it.each([["0755-86123456-8001", "0755"], ["0755-86123456转8001", "0755"], ["(0755)86123456-8001", "0755"], ["+86-755-86123456-8001", "755"], ["+86 755 86123456-8001", "755"], ["0755－86123456－8001", "0755"], ["0755-86123456 转8001 前台", "0755"], ["0755 86123456-8001/sqin175", "0755"], ["+971 50 123 4567", "971"], ["0086 139 0000 0001", "139"], ["+1 202 555 0143", "202"]])("真号照旧收 %s", async (格, 头段) => {
    expect((await 行(格)).值.phone).toContain(头段);
  });
  it("占位号空格真号再斜杠微信号：不写拼出来的号，微信照收", async () => {
    for (const 格 of ["1234567890 +65 9123 4567/sqin175", `${占位} +1 202 555 0143/sqin175`]) {
      const r = await 行(格);
      expect(r.值.phone).toBeUndefined();
      expect(r.值.wechat).toContain("sqin175");
    }
  });
  it("真撞号照旧跳过", async () => {
    await 老客(真号);
    await 导([["编造公司乙", 真号]]);
    expect(await 新客()).toBeNull();
  });
});
