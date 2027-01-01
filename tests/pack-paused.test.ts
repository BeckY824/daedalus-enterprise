/**
 * 停付费（T-1813 甲）：CRM_PACKS_PAUSED 里的包，自己的表读得到、写不进；别处的表照常写。
 * 写拦在启动时套上（lib/prisma.ts），所以环境变量要在引库之前设好；之后置空 = 又打开。
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.hoisted(() => void (process.env.CRM_PACKS_PAUSED = "财务"));

import { defaultClient, prisma } from "@/lib/prisma";
import { 包停了, 停着的, 读没装 } from "@/lib/packs-off";
import { 停用挡, 停用话, 停用表, 搬归属 } from "@/lib/packs-paused";
import { 进公海关主题 } from "@/lib/biz-core/pool-owner";
import { 离职转给接手人 } from "@/lib/enterprise/offboard-move";
import { 整理一轮, 转写一轮 } from "@/lib/enterprise/recording/rec-jobs";
import { 清理一轮 } from "@/lib/enterprise/recording/rec-housekeep";
import { 夜间任务在 } from "../src/packs/assembly";
import { register } from "../src/instrumentation";
import { resetDb } from "./reset";

const 话 = 停用话("财务");
const 停 = (v = "财务") => vi.stubEnv("CRM_PACKS_PAUSED", v);
const 时刻 = new Date(1_700_000_000_000); // 注入的固定时钟
let 客 = "", 项 = "", 款 = "", 票 = "", 人 = "";

const 数 = async () => [await prisma.entProjectPayment.count(), await prisma.entProjectInvoice.count(), await prisma.entRefund.count()];
const 记款 = () => ({ data: { projectId: 项, paidAt: 时刻, currency: "CNY", amount: 200 } });

beforeAll(async () => {
  停("");
  await resetDb();
  人 = (await prisma.user.create({ data: { email: "pause@example.test", name: "停用测试员", password: "x", role: "ADMIN" } })).id;
  客 = (await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 人 } })).id;
  项 = (await prisma.project.create({ data: { name: "编的项目", customerId: 客, ownerId: 人, creatorId: 人 } })).id;
  款 = (await prisma.entProjectPayment.create({ data: { projectId: 项, paidAt: 时刻, currency: "CNY", amount: 100 } })).id;
  票 = (await prisma.entProjectInvoice.create({ data: { projectId: 项, currency: "CNY" } })).id;
  await prisma.entRefund.create({ data: { projectId: 项, kind: "退款", paymentId: 款, amount: 10, currency: "CNY", byUserId: 人 } });
});
beforeEach(() => {
  vi.unstubAllEnvs();
  停();
});
afterAll(async () => {
  vi.unstubAllEnvs();
  process.env.CRM_PACKS_PAUSED = "";
  await resetDb();
  await prisma.$disconnect();
});

describe("没设", () => {
  it("没设 CRM_PACKS_PAUSED：什么都不拦", () => {
    vi.stubEnv("CRM_PACKS_PAUSED", undefined);
    expect(停着的().size).toBe(0);
    expect(停用挡("EntProjectPayment", "create")).toBeUndefined();
  });
});

describe.each(["", "1"])("财务停了（CRM_ENTERPRISE=%j）", (企业版) => {
  beforeEach(() => void vi.stubEnv("CRM_ENTERPRISE", 企业版));

  it("付款、发票、退款照常读得到", async () => {
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))?.amount).toBe(100);
    expect(await prisma.entProjectInvoice.findMany()).toHaveLength(1);
    expect(await prisma.entRefund.findFirst()).toBeTruthy();
    await expect(prisma.$transaction((tx) => tx.entRefund.count())).resolves.toBe(1);
  });

  it("新记一笔付款、作废发票：拒，报停用话，库里没变；直接拿 defaultClient 也一样", async () => {
    const 前 = await 数();
    for (const 库 of [prisma, defaultClient]) {
      await expect(库.entProjectPayment.create(记款())).rejects.toMatchObject({ message: 话, code: "CRM_READONLY" });
      await expect(库.entProjectInvoice.update({ where: { id: 票 }, data: { voidedAt: 时刻 } })).rejects.toThrow(话);
      await expect(库.entProjectPayment.deleteMany({})).rejects.toThrow(话);
    }
    expect(await 数()).toEqual(前);
    expect((await prisma.entProjectInvoice.findUnique({ where: { id: 票 } }))?.voidedAt).toBeNull();
  });

  it("事务里写：拒，同一事务里别的写也退回", async () => {
    const 前 = await 数();
    await expect(prisma.$transaction(async (tx) => {
      await tx.customer.update({ where: { id: 客 }, data: { name: "事务里改的名" } });
      await tx.entProjectPayment.create(记款());
    })).rejects.toThrow(话);
    await expect(prisma.$transaction([
      prisma.customer.update({ where: { id: 客 }, data: { name: "数组里改的名" } }),
      prisma.entProjectPayment.create(记款()),
    ])).rejects.toThrow(话);
    expect((await prisma.customer.findUnique({ where: { id: 客 } }))?.name).toBe("编的客户");
    expect(await 数()).toEqual(前);
  });
});

describe("底座的表不拦", () => {
  it("记沟通、改客户、推项目照常成", async () => {
    await prisma.followUp.create({ data: { customerId: 客, ownerId: 人, type: "电话", title: "编的记录", content: "编的记录", occurredAt: 时刻 } });
    await prisma.customer.update({ where: { id: 客 }, data: { name: "编的客户" } });
    await prisma.project.update({ where: { id: 项 }, data: { name: "编的项目改" } });
    expect((await prisma.project.findUnique({ where: { id: 项 } }))?.name).toBe("编的项目改");
  });
});

describe("又打开、没装、写错", () => {
  it("又打开：数据一条不少，接着能写", async () => {
    await expect(prisma.entProjectPayment.create(记款())).rejects.toThrow(话);
    停("");
    expect(await 数()).toEqual([1, 1, 1]);
    const 新 = await prisma.entProjectPayment.create(记款());
    expect(await prisma.entProjectPayment.count()).toBe(2);
    await prisma.entProjectPayment.delete({ where: { id: 新.id } });
  });

  it("既没装又停：按没装算", () => {
    vi.stubEnv("CRM_PACKS_OFF", "财务");
    停("财务,渠道");
    expect([...停着的()]).toEqual(["渠道"]);
    expect(包停了("财务")).toBe(false);
    expect(停用挡("EntProjectPayment", "create")).toBeUndefined();
    expect(停用挡("Channel", "create")).toBe(停用话("渠道"));
  });

  it("看板没有自己的表，停了不拦任何写", () => {
    expect(停用表("看板")).toEqual([]);
    停("看板");
    expect(停用挡("Project", "update")).toBeUndefined();
  });

  it("浏览器照 html 属性判", () => {
    vi.stubGlobal("document", { documentElement: { dataset: { packsPaused: "教练" } } });
    expect([...停着的()]).toEqual(["教练"]);
    vi.unstubAllGlobals();
  });

  it("包名写错：启动时报不认得，不当成停", async () => {
    停("财物");
    expect(停着的().size).toBe(0);
    expect(读没装("财物").不认得).toEqual(["财物"]);
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_TELEMETRY", "0");
    vi.stubEnv("CRM_REQ_LOG", "0");
    const 记 = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.doMock("../src/lib/antd-css-disk", () => ({ 装样式落盘: () => {} }));
    vi.doMock("../src/lib/capability-license", () => ({ 接上能力授权: async () => {} }));
    await register().catch(() => {});
    expect(记.mock.calls.map((c) => String(c[0]))).toContain("停用清单里有不认得的包：财物");
    记.mockRestore();
  });
});

describe("底座顺带搬归属：放行段只放 update / updateMany", () => {
  it("停教练、渠道：段里改归属照常成，段外、新建、删除仍拒", async () => {
    停("");
    const 渠 = (await prisma.channel.create({ data: { name: "编的渠道", channelOwnerId: 人 } })).id;
    停("教练,渠道");
    const 改 = () => prisma.channel.updateMany({ where: { id: 渠 }, data: { channelOwnerId: 人 } });
    await expect(改()).rejects.toThrow(停用话("渠道"));
    await expect(搬归属(改)).resolves.toEqual({ count: 1 });
    await expect(搬归属(() => prisma.$transaction((tx) => tx.channel.update({ where: { id: 渠 }, data: { channelOwnerId: 人 } })))).resolves.toBeTruthy();
    await expect(搬归属(() => prisma.channel.create({ data: { name: "又一个", channelOwnerId: 人 } }))).rejects.toThrow(停用话("渠道"));
    await expect(搬归属(() => prisma.channel.deleteMany({}))).rejects.toThrow(停用话("渠道"));
    await expect(改()).rejects.toThrow(停用话("渠道"));
    expect(停用挡("EntCoachTopic", "create")).toBe(停用话("教练"));
    停("");
    await prisma.channel.delete({ where: { id: 渠 } });
  });

  it("停教练：项目进公海（关主题、收录音）照常成", async () => {
    停("教练");
    await expect(prisma.$transaction((tx) => 进公海关主题(tx, [项], 人, 时刻))).resolves.toBeUndefined();
  });

  it("停渠道：离职移交照常成", async () => {
    停("");
    const 接 = (await prisma.user.create({ data: { email: "next@example.test", name: "接手测试员", password: "x" } })).id;
    const 渠 = (await prisma.channel.create({ data: { name: "编的移交渠道", channelOwnerId: 人 } })).id;
    const 主 = (await prisma.entChannelMain.create({ data: { name: "编的主渠道", ownerId: 人 } })).id;
    停("渠道");
    const 分 = { 客户: [], 待办: [], 计划: [], 线索: [], 渠道: [渠], 主渠道: [主], 项目: [], 清待分配: [], 停用同事: [] };
    await prisma.$transaction((tx) => 离职转给接手人(tx, 分 as never, 人, 接, 人, false));
    expect((await prisma.channel.findUnique({ where: { id: 渠 } }))?.channelOwnerId).toBe(接);
    expect((await prisma.entChannelMain.findUnique({ where: { id: 主 } }))?.ownerId).toBe(接);
  });
});

describe("停着的包不跑定时任务", () => {
  const 位置们 = ["回收站清理前", "到期提醒后", "一遍末尾"] as const;
  const 名 = () => 位置们.flatMap((w) => 夜间任务在(w, () => true).map((t) => t.名));

  it("停财务：财务那项跳过、别的照跑；又打开照常", () => {
    停("财务");
    expect(名()).toEqual(["飞书暂存清理", "飞书推送", "飞书补推"]);
    停("");
    expect(名()).toContain("财务提醒");
  });

  it("停教练：录音的转写、整理、清理都不动", async () => {
    停("教练");
    expect(await 转写一轮({ 现在: 时刻.getTime() })).toEqual({ 交: 0, 查: 0 });
    expect(await 整理一轮({ 现在: 时刻.getTime() })).toBe(0);
    expect((await 清理一轮({ 现在: 时刻.getTime() })).超量提醒).toBe(false);
  });
});
