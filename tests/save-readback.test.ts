/**
 * T-1751「保存后回读」：帮手自己的用例，加两个真动作（改客户资料、改项目资料）。固定注入时钟，不写日期。
 */
import { 北京日 } from "./helpers/beijing-date";
import { 库里这行 } from "@/lib/project-core/edit-seen";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { 保存后回读, 逐项比, 值一样, type 回读行 } from "./helpers/save-readback";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "改", email: "a@x", role: "SALES", title: "", avatar: null } as { id: string; name: string; email: string; role: string; title: string; avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ getCurrentUser: async () => mocks.user, requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 可选项 } from "@/lib/biz-core/dict";
import { saveCustomer } from "@/actions/customer-actions";
import { 编辑项目 } from "@/actions/project-edit-actions";

const 钟 = 1_700_020_000_000;
vi.useFakeTimers({ toFake: ["Date"], now: 钟 });
afterAll(async () => { vi.useRealTimers(); await prisma.$disconnect(); });

describe("帮手自己", () => {
  const 交 = { name: "QA甲", remark: "备注", amount: 12.5, at: new Date(钟).toISOString(), note: "" };
  const 库 = { name: "QA甲", remark: "备注", amount: { toNumber: () => 12.5 }, at: new Date(钟), note: null };

  it("全对过，回比了哪些", async () => {
    expect(await 保存后回读(交, async () => 库)).toEqual(["name", "remark", "amount", "at", "note"]);
  });
  it("丢一个字段要红，报字段名", async () => {
    await expect(保存后回读(交, async () => ({ ...库, remark: null }))).rejects.toThrow("对不上 1 项（remark）");
    const { note: _, ...少一列 } = 库;
    await expect(保存后回读(交, async () => 少一列)).rejects.toThrow("（note）");
  });
  it("放过没写理由要红；放过没交的字段要红；写了理由才不比", async () => {
    const 丢了 = async () => ({ ...库, remark: null });
    await expect(保存后回读(交, 丢了, { remark: " " })).rejects.toThrow("没写理由");
    await expect(保存后回读(交, async () => 库, { 别的: "理由" })).rejects.toThrow("提交里没有");
    expect(await 保存后回读(交, 丢了, { remark: "示例理由" })).not.toContain("remark");
  });
  it("读不到记录、一个字段都没比要红", async () => {
    await expect(保存后回读(交, async () => null)).rejects.toThrow("读不到");
    await expect(保存后回读({}, async () => 库)).rejects.toThrow("一个字段都没比");
  });
  it("比法：空值、日期、小数", () => {
    expect([值一样("", null), 值一样(0, null), 值一样(" ", ""), 值一样("1", 1)]).toEqual([true, false, false, false]);
    const 日 = 北京日(new Date(钟));
    expect([值一样(日, new Date(钟)), 值一样(new Date(钟).toISOString(), new Date(钟 + 1))]).toEqual([true, false]);
    expect([值一样(0.1 + 0.2, 0.3), 值一样(1.01, 1.02)]).toEqual([true, false]);
  });
});

describe("真动作", () => {
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    忘掉企业版范围();
    const id = (await prisma.user.create({ data: { email: "t1751@x.com", name: "改", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole: "director", line: "内贸" } });
    mocks.user = { ...mocks.user, id };
  });
  const 以我 = <T,>(fn: () => Promise<T>) => 以谁的身份(mocks.user.id, fn);

  it("改客户资料：每个能填的字段交一遍，回读一致", async () => {
    const 介绍人 = await prisma.customer.create({ data: { name: "QA介绍人公司", phone: "", salesOwnerId: mocks.user.id, bizLine: "内贸" } });
    const 原介绍人 = await prisma.customer.create({ data: { name: "QA原介绍人公司", phone: "", salesOwnerId: mocks.user.id, bizLine: "内贸" } });
    const 原 = await prisma.customer.create({ data: { name: "QA改前公司", phone: "", salesOwnerId: mocks.user.id, bizLine: null, touchpoint: "客户介绍", referrerCustomerId: 原介绍人.id } });
    const 字典首项 = async (k: Parameters<typeof 可选项>[0]) => { const v = (await 以我(() => 可选项(k)))[0]; expect(v, `字典 ${k} 没有可选项`).toBeTruthy(); return v!; };
    const 主 = {
      name: "QA改后贸易公司", phone: "13700000001", school: "QA学校", grade: "QA年级", major: "QA专业",
      followStatus: "跟进中", decisionStatus: "对比中", custStatus: await 字典首项("custStatus"),
      expectedSignAt: new Date(钟 + 30 * 864e5).toISOString(), remark: "改后备注",
      salesOwnerId: mocks.user.id, channelId: null, referrerCustomerId: 介绍人.id, channelOwnerId: mocks.user.id, touchpoint: "客户介绍",
    };
    const extra = { country: "德国", whatsapp: "+4915100000001", wechat: "qa_wechat1", email: "qa@example.com", source: "展会", level: "A", website: "https://example.com", alibabaId: "qa123456" };
    const 企业资料 = { shortName: "QA简称", assignWay: await 字典首项("assign"), customerType: await 字典首项("custType"), customerAttr: await 字典首项("custAttr"), bizLine: "内贸", addrCountry: "中国", addrProvince: "广东省", addrCity: "深圳市", addrDistrict: "南山区", addrDetail: "QA路1号" };

    const 读 = async (): Promise<回读行> => {
      const c = (await prisma.customer.findUnique({ where: { id: 原.id } })) as unknown as 回读行;
      const e = (await prisma.customerExtra.findUnique({ where: { customerId: 原.id } })) as unknown as 回读行 | null;
      return { ...c, ...(e ?? {}) };
    };
    const 提交: 回读行 = { ...主, ...extra, ...企业资料 };
    const 放过 = {
      phone: "企业版编辑时不写老的电话列（E-260）",
      salesOwnerId: "换负责人走转让，这里交原值",
      channelId: "主渠道建好不许换，这里交原值",
      touchpoint: "渠道触点记第一次的来源，建好不许改，这里交原值",
      custStatus: "项目模式开着时客户状态按项目自动算，交来的不认（10-30）",
    };
    const 改前 = await 读();
    const { 对不上, 比了 } = 逐项比(提交, 改前, 放过);
    const 没变 = 比了.filter((k) => !对不上.includes(k));
    console.log("客户：改前就一样的字段", 没变.join("、") || "无");

    const r = await 以我(() => saveCustomer({ id: 原.id, updatedAt: 原.updatedAt.toISOString(), ...主, extra, 企业资料 } as never));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const 过 = await 保存后回读(提交, 读, 放过);
    console.log(`客户：比了 ${过.length} 个字段（${过.join("、")}），放过 ${Object.keys(放过).length} 个`);
    expect(没变).toEqual([]);
  });

  it("改项目资料：每个能填的字段交一遍，回读一致", async () => {
    const 客 = await prisma.customer.create({ data: { name: "QA项目客户公司", phone: "", salesOwnerId: mocks.user.id, bizLine: "内贸" } });
    const 联系人 = await prisma.contact.create({ data: { customerId: 客.id, name: "王经理", phone: "" } });
    const 渠 = await prisma.channel.create({ data: { name: "QA渠道", channelOwnerId: mocks.user.id } });
    const 原 = await prisma.project.create({ data: { name: "QA改前项目", customerId: 客.id, ownerId: mocks.user.id, creatorId: mocks.user.id } });
    const 字典首项 = async (k: Parameters<typeof 可选项>[0]) => { const v = (await 以我(() => 可选项(k)))[0]; expect(v, `字典 ${k} 没有可选项`).toBeTruthy(); return v!; };
    const 提交: 回读行 = {
      name: "QA改后项目", ownerId: mocks.user.id, amount: 12345.5, currency: "USD", remark: "改后备注", channelId: 渠.id, contactId: 联系人.id,
      expectedDealAt: new Date(钟 + 30 * 864e5).toISOString(), projTag: await 字典首项("projTag"), logisticsStatus: "运输中", level: "A",
      addrCountry: "中国", addrProvince: "广东省", addrCity: "深圳市", addrDistrict: "南山区", location: "QA路1号",
      dealDemand: "QA需求", contractAmount: 20000, contractCurrency: "USD", depositAmount: 3000, depositCurrency: "USD", brokerFee: 100, otherFee: 50,
      painPoints: "QA痛点", contractStatus: "已生效", stockStatus: "生产中", trackingNo: "QA-TRACK-1", 业务线: "内贸",
    };
    const 放过 = { ownerId: "换负责人走转让，这里交原值" };
    const 读 = async () => { const 行 = (await prisma.project.findUnique({ where: { id: 原.id } }))!; return { ...行, 业务线: 行.bizLine } as unknown as 回读行; };
    const { 对不上, 比了 } = 逐项比(提交, await 读(), 放过);
    const 没变 = 比了.filter((k) => !对不上.includes(k));
    console.log("项目：改前就一样的字段", 没变.join("、") || "无");

    // 页面只交改过的格，并带上打开时看到的值
    const 库 = 库里这行((await 读()) as object);
    const 看到的 = Object.fromEntries(Object.keys(提交).map((k) => [k, 库[k] ?? null]));
    const r = await 以我(() => 编辑项目(原.id, { ...提交, 看到的 } as never));
    expect(r, JSON.stringify(r)).toMatchObject({ ok: true });
    const 过 = await 保存后回读(提交, 读, 放过);
    console.log(`项目：比了 ${过.length} 个字段（${过.join("、")}），放过 ${Object.keys(放过).length} 个`);
    expect(没变).toEqual([]);
  });
});
