/** T-1605：归档导入冲突列表按公海打码；撤回时别清掉后来改过的渠道负责人 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "tester-id", name: "测试员", email: "t@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 列冲突, 定冲突 } from "@/lib/enterprise-import/resolve";
import type { 读出的表 } from "@/lib/enterprise-import/excel";

const 我 = { id: "tester-id", name: "测试员" };
let 张伟 = "", 李娜 = "", 渠道 = "";

type 行 = { id: string; 名: string; 备注?: string; 来源?: string };
const 表 = (们: 行[]): 读出的表 => ({
  名: "客户.xlsx",
  实体: "customer",
  表头: ["记录ID", "客户名称", "客户负责人", "备注", "客户来源"],
  行: 们.map((r) => [r.id, r.名, "张伟", r.备注 ?? "", r.来源 ?? ""]),
  行号: 们.map((_, i) => i + 2),
  提醒: [],
});
async function 导(们: 行[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [表(们)], 建议器: null });
  await 定这批业务线(批次Id, "外贸");
  expect((await 写一批(批次Id, 我)).完了).toBe(true);
  return 批次Id;
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: 我.id, bizRole: "director" } });
  张伟 = (await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } })).id;
  李娜 = (await prisma.user.create({ data: { email: "ln@x", name: "李娜", title: "销售", role: "SALES", password: "x" } })).id;
  渠道 = (await prisma.channel.create({ data: { name: "虚构渠道甲", platform: "虚构渠道甲", channelOwnerId: 张伟 } })).id;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

const 客 = (name: string) => prisma.customer.findFirstOrThrow({ where: { name } });
const 冲突 = (entity: string, targetId: string, fields: object, name: string, localDeleted = false) =>
  prisma.entConflict.create({ data: { source: "excel", entity, externalId: `X-${targetId}-${entity}`, targetId, localDeleted, fields: JSON.stringify(fields), incoming: JSON.stringify({ 实体: entity, 外部ID: "X", 指纹: "f", 值: { name } }) } });
const 删的时刻 = new Date(1_700_000_000_000);
const 三 = (a: string, b: string, c: string) => ({ 原系统: a, 我们: b, 上次: c });

describe("甲：冲突列表按公海打码", () => {
  const 字段 = {
    phone: 三("13900000001", "13900000002", "13900000003"),
    wechat: 三("wxid_13900000004", "zhang_san", "13900000005"),
    name: 三("13900000006", "虚构甲公司", "13900000007"),
    remark: 三("找 13900000008", "无", "无"),
    _说明: "说明里有 13900000009",
  };
  const 原号 = ["13900000001", "13900000002", "13900000003", "13900000004", "13900000005", "13900000006", "13900000007", "13900000008", "13900000009", "zhang_san"];

  it("公海客户和他名下联系人都打码；不在公海原样；本地已删只打整串是号的名字", async () => {
    const 公 = await prisma.customer.create({ data: { name: "虚构公海客户", phone: "", salesOwnerId: 张伟, followStatus: "待跟进" } });
    const 私 = await prisma.customer.create({ data: { name: "虚构私有客户", phone: "", salesOwnerId: 张伟, followStatus: "待跟进" } });
    await prisma.customerPool.create({ data: { customerId: 公.id } });
    const 联 = await prisma.contact.create({ data: { name: "虚构联系人", customerId: 公.id } });
    await 冲突("customer", 公.id, 字段, "13900000010");
    await 冲突("contact", 联.id, 字段, "13900000010");
    await 冲突("customer", 私.id, 字段, "13900000010");
    await 冲突("customer", "gone", {}, "13900000010", true);

    const { 条目 } = await 列冲突();
    const 取 = (e: string, ext: string) => 条目.find((x) => x.实体 === e && x.外部ID === ext)!;
    for (const x of [取("customer", `X-${公.id}-customer`), 取("contact", `X-${联.id}-contact`)]) {
      const 串 = JSON.stringify([x.名称, x.字段, x.说明]);
      for (const 号 of [...原号, "13900000010"]) expect(串).not.toContain(号);
      expect(x.字段.name.我们).toBe("虚构甲公司");
    }
    const 原样 = 取("customer", `X-${私.id}-customer`);
    expect(原样.名称).toBe("13900000010");
    expect(原样.字段.phone).toEqual(字段.phone);
    expect(原样.字段.wechat).toEqual(字段.wechat);
    expect(原样.说明).toBe(字段._说明);
    expect(取("customer", "X-gone-customer").名称).not.toContain("13900000010");
  });

  it("所属记录查不到：名称、三个值、说明都打码；没挂客户的线索原样", async () => {
    const 线 = await prisma.lead.create({ data: { name: "虚构线索" } });
    await 冲突("contact", "gone-contact", 字段, "13900000010", true);
    await 冲突("lead", 线.id, 字段, "13900000010");
    const { 条目 } = await 列冲突();
    const 删 = 条目.find((x) => x.实体 === "contact")!;
    for (const 号 of [...原号, "13900000010"]) expect(JSON.stringify([删.名称, 删.字段, 删.说明])).not.toContain(号);
    const 线索 = 条目.find((x) => x.实体 === "lead")!;
    expect(线索.名称).toBe("13900000010");
    expect(线索.字段.phone).toEqual(字段.phone);
    expect(线索.说明).toBe(字段._说明);
  });

  it("公海客户的沟通：标题里夹着的号打码，别的字原样", async () => {
    const 公 = await prisma.customer.create({ data: { name: "虚构公海客户", phone: "", salesOwnerId: 张伟, followStatus: "待跟进" } });
    await prisma.customerPool.create({ data: { customerId: 公.id } });
    const f = await prisma.followUp.create({ data: { customerId: 公.id, type: "PHONE", title: "x", content: "x", ownerId: 张伟 } });
    const 话 = "13900000012 微信 wxid_zhangsan 再聊";
    await 冲突("followup", f.id, { title: 三(话, 话, 话) }, 话);
    const [x] = (await 列冲突()).条目;
    const 串 = JSON.stringify([x.名称, x.字段]);
    for (const 号 of ["13900000012", "wxid_zhangsan"]) expect(串).not.toContain(号);
    expect(x.名称).toContain("微信");
    expect(x.字段.title.我们).toContain("再聊");
  });

  it("没定成的明细和操作日志：公海客户整串是号的名称打码", async () => {
    await 导([{ id: "C1", 名: "虚构乙公司", 备注: "老备注" }]);
    const c = await 客("虚构乙公司");
    await prisma.customer.update({ where: { id: c.id }, data: { remark: "我们改的" } });
    await 导([{ id: "C1", 名: "虚构乙公司", 备注: "原系统补一句" }]);
    const 公 = await prisma.customer.create({ data: { name: "虚构公海客户", phone: "", salesOwnerId: 张伟, followStatus: "待跟进" } });
    await prisma.customerPool.create({ data: { customerId: 公.id } });
    const 旧 = await 冲突("customer", 公.id, {}, "13900000013");
    await prisma.entConflict.update({ where: { id: 旧.id }, data: { status: "保留我们" } });
    const [x] = (await 列冲突()).条目.filter((y) => y.id !== 旧.id);
    const r = await 定冲突([x.id, 旧.id], "采用原系统", 我);
    expect(r.定了).toBe(1);
    expect(r.没定).toHaveLength(1);
    expect(JSON.stringify(r.没定)).not.toContain("13900000013");
    const 日志 = await prisma.auditLog.findFirstOrThrow({ where: { action: "ent-resolve" } });
    expect(日志.detail).not.toContain("13900000013");
    // 一笔都没定成时返回的也打码
    expect(JSON.stringify((await 定冲突([旧.id], "保留我们", 我)).没定)).not.toContain("13900000013");
  });

  it("公海客户记下冲突后进了回收站（公海那行也没了）：沟通标题里的号照样打码", async () => {
    const 公 = await prisma.customer.create({ data: { name: "虚构公海客户", phone: "", salesOwnerId: 张伟, followStatus: "待跟进", deletedAt: 删的时刻 } });
    const f = await prisma.followUp.create({ data: { customerId: 公.id, ownerId: 张伟, type: "PHONE", title: "回电 13900000014", content: "虚构" } });
    const x = await 冲突("followup", f.id, { title: 三("回电 13900000015", "回电 13900000014", "") }, "回电 13900000014");
    expect(JSON.stringify((await 列冲突()).条目)).not.toMatch(/1390000001[45]/);
    expect(JSON.stringify((await 定冲突([x.id], "采用原系统", 我)).没定)).not.toMatch(/1390000001[45]/);
  });

  it("打了码之后点「用原系统的」，库里写进完整原值", async () => {
    await 导([{ id: "C1", 名: "虚构乙公司", 备注: "老备注" }]);
    const c = await 客("虚构乙公司");
    await prisma.customer.update({ where: { id: c.id }, data: { remark: "我们改的" } });
    await 导([{ id: "C1", 名: "虚构乙公司", 备注: "原系统补 13900000011" }]);
    await prisma.customerPool.upsert({ where: { customerId: c.id }, create: { customerId: c.id }, update: {} });
    const [x] = (await 列冲突()).条目;
    expect(JSON.stringify(x.字段)).not.toContain("13900000011");
    expect((await 定冲突([x.id], "采用原系统", 我)).定了).toBe(1);
    expect((await 客("虚构乙公司")).remark).toContain("13900000011");
  });
});

describe("乙：撤回时渠道三格", () => {
  const 三格 = async () => {
    const c = await 客("虚构丙公司");
    return [c.channelId, c.attributionChannelId, c.channelOwnerId];
  };
  const 改负责人 = (who: string) => prisma.customer.updateMany({ where: { name: "虚构丙公司" }, data: { channelOwnerId: who } });
  const 补渠道 = async () => {
    await 导([{ id: "C1", 名: "虚构丙公司" }]);
    const 批 = await 导([{ id: "C1", 名: "虚构丙公司", 来源: "虚构渠道甲" }]);
    expect(await 三格()).toEqual([渠道, 渠道, 张伟]);
    return 批;
  };
  const 原因 = "导入之后改过渠道负责人";

  it("老客户补渠道、没人动：三格照旧清掉", async () => {
    const r = await 撤回一批(await 补渠道(), 我);
    expect(r.留下数).toBe(0);
    expect(await 三格()).toEqual([null, null, null]);
  });

  it("老客户补渠道、改了渠道负责人：三格留下并写明", async () => {
    const 批 = await 补渠道();
    await 改负责人(李娜);
    const r = await 撤回一批(批, 我);
    expect(r.留下.map((x) => x.原因)).toContain(原因);
    expect(await 三格()).toEqual([渠道, 渠道, 李娜]);
  });

  it("渠道自己换了负责人、客户跟着换：不算人改过", async () => {
    const 批 = await 补渠道();
    await prisma.channel.update({ where: { id: 渠道 }, data: { channelOwnerId: 李娜 } });
    await 改负责人(李娜);
    expect((await 撤回一批(批, 我)).留下数).toBe(0);
    expect(await 三格()).toEqual([null, null, null]);
  });

  it("渠道换了负责人、客户没跟：等于当时记的，不误报", async () => {
    const 批 = await 补渠道();
    await prisma.channel.update({ where: { id: 渠道 }, data: { channelOwnerId: 李娜 } });
    expect((await 撤回一批(批, 我)).留下数).toBe(0);
    expect(await 三格()).toEqual([null, null, null]);
  });

  it("老批次没记当时的负责人：和渠道现在的比，不误报", async () => {
    const 批 = await 补渠道();
    await prisma.entImportRow.updateMany({ where: { batchId: 批 }, data: { before: JSON.stringify({ channelId: null }) } });
    expect((await 撤回一批(批, 我)).留下数).toBe(0);
    expect(await 三格()).toEqual([null, null, null]);
  });

  const 变老批次 = (batchId: string) => prisma.entImportRow.updateMany({ where: { batchId }, data: { before: JSON.stringify({ channelId: null }) } });
  const 记换人 = (原负责人: string) =>
    prisma.auditLog.create({ data: { userId: 我.id, userName: 我.name, action: "update", entity: "Channel", entityId: 渠道, summary: "修改渠道", detail: JSON.stringify({ 原负责人 }) } });

  it("老批次、渠道换过负责人、客户没跟：按渠道操作日志认，照旧撤净", async () => {
    const 批 = await 补渠道();
    await 变老批次(批);
    await prisma.channel.update({ where: { id: 渠道 }, data: { channelOwnerId: 李娜 } });
    await 记换人(张伟);
    expect((await 撤回一批(批, 我)).留下数).toBe(0);
    expect(await 三格()).toEqual([null, null, null]);
  });

  it("老批次、负责人哪都对不上：留下，写分不清", async () => {
    const 批 = await 补渠道();
    await 变老批次(批);
    await 记换人(张伟);
    await 改负责人(李娜);
    const r = await 撤回一批(批, 我);
    expect(r.留下.map((x) => x.原因)).toContain("分不清渠道负责人是不是人改的");
    expect(await 三格()).toEqual([渠道, 渠道, 李娜]);
  });

  it("新建客户带渠道、只改渠道负责人：客户留下并写明", async () => {
    const 批 = await 导([{ id: "C1", 名: "虚构丙公司", 来源: "虚构渠道甲" }]);
    await 改负责人(李娜);
    const r = await 撤回一批(批, 我);
    expect(r.留下.map((x) => x.原因)).toContain(原因);
    expect(await 三格()).toEqual([渠道, 渠道, 李娜]);
  });
});
