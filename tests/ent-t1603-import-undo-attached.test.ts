/**
 * T-1603：撤销普通导入，新建的客户后来有人在别的表补过东西（抬头、关联、背调、名片……）的留下、写原因，别的照删；
 * 没人动过的撤净；查的次数按批算。公司名、人名、号码都是虚构的
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "我", email: "me@local", role: "ADMIN", title: "管理员", avatar: null },
  段数: 0,
  /** 粗判查完、还没删的那一刻插进来做的事，只做一次 */
  粗判后: null as null | (() => Promise<unknown>),
  /** 下一笔事务做完后当成撞上别的写入，让它回滚重来 */
  撞几次: 0,
}));
vi.mock("@/lib/import/undo-attached", async (原) => {
  const m = await 原<typeof import("@/lib/import/undo-attached")>();
  return { ...m, 导入后补过: async (...参: Parameters<typeof m.导入后补过>) => {
    const 出 = await m.导入后补过(...参);
    const 做 = mocks.粗判后;
    mocks.粗判后 = null;
    await 做?.();
    return 出;
  } };
});
vi.mock("@/lib/check-then-write", async (原) => {
  const m = await 原<typeof import("@/lib/check-then-write")>();
  return { ...m, 查完再写: (fn: (tx: never) => Promise<unknown>, 选项?: { timeout?: number }) => m.查完再写(async (tx) => {
    const r = await fn(tx as never);
    if (mocks.撞几次 > 0) { mocks.撞几次--; throw Object.assign(new Error("write conflict"), { code: "P2034" }); }
    return r;
  }, 选项) };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
/** 记一共查了几段（一段 = 一次查库） */
vi.mock("@/lib/sql-chunk", async (原) => {
  const m = await 原<typeof import("@/lib/sql-chunk")>();
  return { ...m, 分段查: (ids: never[], 查: (段: never[]) => Promise<never[]>, 选项?: object) => m.分段查(ids, (段) => { mocks.段数++; return 查(段); }, 选项) };
});
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京时刻 } from "./helpers/beijing-date";
import { 造本人 } from "./r2-data-helpers";
import { invalidateSettingsCache } from "@/lib/settings";
import { 执行导入, 撤销批次 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { DEFAULT_BUSINESS } from "@/lib/business-config";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  mocks.粗判后 = null;
  mocks.撞几次 = 0;
  mocks.user = { ...mocks.user, id: (await 造本人()).id };
  // 导入只有总管理能用
  await prisma.entMember.create({ data: { userId: mocks.user.id, bizRole: "director" } });
});
afterAll(async () => { vi.unstubAllEnvs(); await prisma.$disconnect(); });

/** 导两位，返回要被补东西的那位和他的联系人 */
async function 导两位(号 = "13900000011") {
  const 表头 = ["姓名", "手机号"];
  const r = await 执行导入({ 表头, 数据: [["虚构远帆科技", 号], ["虚构海川贸易", "13900000012"]], 映射: 猜列(表头, 字段表(DEFAULT_BUSINESS)), 重复行: "跳过" }, "表.csv");
  if (!r.ok) throw new Error(r.error);
  expect(await prisma.customer.count()).toBe(2);
  const 批 = await prisma.importBatch.findFirstOrThrow();
  const 客 = await prisma.customer.findFirstOrThrow({ where: { name: "虚构远帆科技" } });
  const 人 = await prisma.contact.findFirstOrThrow({ where: { customerId: 客.id } });
  return { 批次Id: 批.id, 客, 人 };
}
type 批 = Awaited<ReturnType<typeof 导两位>>;
const 我 = () => mocks.user.id;
const 别家 = () => prisma.customer.create({ data: { name: "虚构别家", phone: "", salesOwnerId: 我() } });
const 别家项目 = async () => prisma.project.create({ data: { name: "虚构别家项目", customerId: (await 别家()).id, ownerId: 我(), creatorId: 我() } });

/** 名、原因、怎么补、补的东西还剩几条 */
const 补法: [string, string, (x: 批) => Promise<unknown>, (x: 批) => Promise<number>][] = [
  ["开票抬头", "导入之后填过开票抬头", (x) => prisma.entCustomerBilling.create({ data: { customerId: x.客.id, kind: "公司", name: "虚构远帆科技" } }), () => prisma.entCustomerBilling.count()],
  ["客户关联（这位在前）", "导入之后和别的客户做了关联", async (x) => prisma.entCustomerLink.create({ data: { customerId: x.客.id, otherId: (await 别家()).id, userId: 我() } }), () => prisma.entCustomerLink.count()],
  ["客户关联（这位在后）", "导入之后和别的客户做了关联", async (x) => prisma.entCustomerLink.create({ data: { customerId: (await 别家()).id, otherId: x.客.id, userId: 我() } }), () => prisma.entCustomerLink.count()],
  ["背调", "导入之后做过背调", (x) => prisma.entCustomerResearch.create({ data: { customerId: x.客.id, state: "ok", report: "{}", createdById: 我(), createdByName: "我" } }), () => prisma.entCustomerResearch.count()],
  ["别家联系人挂过来", "导入之后有别的客户的联系人挂到了他名下", async (x) => {
    const p = await prisma.contact.create({ data: { name: "虚构李经理", phone: "13900000022", customerId: (await 别家()).id } });
    await prisma.contactCustomer.create({ data: { contactId: p.id, customerId: x.客.id } });
  }, (x) => prisma.contactCustomer.count({ where: { customerId: x.客.id, contact: { name: "虚构李经理" } } })],
  ["别的项目关联这位客户", "导入之后有别的项目关联了他", async (x) => prisma.projectCustomer.create({ data: { projectId: (await 别家项目()).id, customerId: x.客.id } }), () => prisma.projectCustomer.count()],
  ["别的项目关联他的联系人", "有人把他关联到了项目", async (x) => prisma.projectContact.create({ data: { projectId: (await 别家项目()).id, contactId: x.人.id } }), () => prisma.projectContact.count()],
  ["联系人名片", "导入之后给他传过名片或照片", (x) => prisma.attachment.create({ data: { name: "虚构.png", mime: "image/png", size: 1, sha256: "x", userId: 我(), contactId: x.人.id } }), () => prisma.attachment.count()],
  ["当了别的项目的中间人", "有项目把他设成了中间人", async (x) => prisma.project.update({ where: { id: (await 别家项目()).id }, data: { brokerContactId: x.人.id } }), (x) => prisma.project.count({ where: { brokerContactId: x.人.id } })],
  ["联系人后来加的第二个号", "导入之后又给他加过联系方式", (x) => prisma.contactMethod.create({ data: { customerId: x.客.id, contactId: x.人.id, kind: "phone", value: "13900000033", numberKey: "13900000033" } }), () => prisma.contactMethod.count({ where: { numberKey: "13900000033" } })],
  ["他的联系人挂到别家", "他还挂在别的客户上", async (x) => prisma.contactCustomer.create({ data: { contactId: x.人.id, customerId: (await 别家()).id } }), (x) => prisma.contactCustomer.count({ where: { contactId: x.人.id, customer: { name: "虚构别家" } } })],
  ["联系人主表被改过", "导入之后改过联系人", (x) => prisma.contact.update({ where: { id: x.人.id }, data: { name: "虚构改过的名" } }), () => prisma.contact.count({ where: { name: "虚构改过的名" } })],
  ["又加了一位联系人", "导入之后又加了联系人", (x) => prisma.contact.create({ data: { name: "虚构王经理", phone: "13900000055", customerId: x.客.id } }), () => prisma.contact.count({ where: { name: "虚构王经理" } })],
];

describe("有人补过东西的留下，别的照删", () => {
  it.each(补法)("%s", async (_名, 原因, 补, 剩几条) => {
    const x = await 导两位();
    await 补(x);
    const r = await 撤销批次(x.批次Id);
    expect(r).toMatchObject({ ok: true, 删掉: 1, 没动: [{ 原因 }] });
    expect(await prisma.customer.count({ where: { id: x.客.id } })).toBe(1);
    expect(await prisma.contact.count({ where: { id: x.人.id } })).toBe(1);
    expect(await prisma.customer.count({ where: { name: "虚构海川贸易" } })).toBe(0);
    expect(await 剩几条(x)).toBe(1);
  });
});

it.each(["13900000011", "13900000011 / 13900000044"])("没人动过的撤净（电话格：%s）；再撤一次照旧报已撤销", async (号) => {
  const x = await 导两位(号);
  expect(await 撤销批次(x.批次Id)).toMatchObject({ ok: true, 删掉: 2, 没动: [] });
  expect([await prisma.customer.count(), await prisma.contact.count(), await prisma.contactMethod.count()]).toEqual([0, 0, 0]);
  expect(await 撤销批次(x.批次Id)).toEqual({ ok: false, error: "这一批已经撤销过了" });
});

it("1 万位只按 500 一段查，不随行数一位一查", async () => {
  const { 导入后补过 } = await import("@/lib/import/undo-attached");
  mocks.段数 = 0;
  expect((await 导入后补过(Array.from({ length: 10000 }, (_, i) => `虚构${i}`))).size).toBe(0);
  // 7 张表各 20 段
  expect(mocks.段数).toBe(140);
});

describe("粗判之后、删之前有人补东西", () => {
  it.each(补法)("%s：在写事务里再判一遍，留下", async (_名, 原因, 补, 剩几条) => {
    const x = await 导两位();
    mocks.粗判后 = () => 补(x);
    expect(await 撤销批次(x.批次Id)).toMatchObject({ ok: true, 删掉: 1, 没动: [{ 原因 }] });
    expect(await prisma.customer.count({ where: { id: x.客.id } })).toBe(1);
    expect(await 剩几条(x)).toBe(1);
  });

  it("改了客户档案、当了别人的推荐人，也都留下", async () => {
    const x = await 导两位();
    const 另一位 = await prisma.customer.findFirstOrThrow({ where: { name: "虚构海川贸易" } });
    mocks.粗判后 = async () => {
      await prisma.customer.update({ where: { id: x.客.id }, data: { remark: "补一句" } });
      await prisma.customer.create({ data: { name: "虚构下游", phone: "", salesOwnerId: 我(), referrerCustomerId: 另一位.id } });
    };
    const r = await 撤销批次(x.批次Id);
    expect(r).toMatchObject({ ok: true, 删掉: 0 });
    if (r.ok) expect(r.没动.map((y) => y.原因).sort()).toEqual(["他是虚构下游的推荐人或业绩归属，删了他们的归属会断", "导入之后又改过他的档案"].sort());
    expect(await prisma.customer.count()).toBe(3);
  });
});

it("删的那笔事务撞上别的写入、重来一次：删掉和没动都不重复数", async () => {
  const x = await 导两位();
  mocks.粗判后 = () => prisma.entCustomerBilling.create({ data: { customerId: x.客.id, kind: "公司", name: "虚构远帆科技" } });
  mocks.撞几次 = 1;
  const r = await 撤销批次(x.批次Id);
  expect(mocks.撞几次).toBe(0);
  expect(r).toMatchObject({ ok: true, 删掉: 1 });
  if (r.ok) expect(r.没动).toHaveLength(1);
});

it("撤到第二段出错：说清已删几位、留下操作日志，再点一次撤完", async () => {
  const 时刻 = 北京时刻("2001-02-03 10:00");
  const 编号 = Array.from({ length: 501 }, (_, i) => `t1603b-${i}`);
  await prisma.customer.createMany({ data: 编号.map((id, i) => ({ id, name: `虚构第${i}家`, phone: "", salesOwnerId: 我(), updatedAt: 时刻 })) });
  const 批 = await prisma.importBatch.create({ data: { fileName: "表.csv", userId: 我(), userName: "我", created: 501 } });
  // 一条补空的行：第一次就还原了，接着撤时不能说成「导入之后又改过」
  const 老 = await prisma.customer.create({ data: { name: "虚构老客户", phone: "", salesOwnerId: 我(), grade: "补的", updatedAt: 时刻 } });
  await prisma.importRow.create({ data: { batchId: 批.id, customerId: 老.id, kind: "update", before: JSON.stringify({ grade: null }), writtenAt: 时刻 } });
  await prisma.importRow.createMany({ data: 编号.map((customerId) => ({ batchId: 批.id, customerId, kind: "create", writtenAt: 时刻 })) });
  // 第一段粗判、复判各一次，第三次是第二段的粗判：在那里出错
  mocks.粗判后 = async () => { mocks.粗判后 = async () => { mocks.粗判后 = async () => { throw new Error("库忙"); }; }; };
  const 头 = await 撤销批次(批.id);
  expect(头).toEqual({ ok: false, error: expect.stringMatching(/已删 499 位/) });
  const 日志 = () => prisma.auditLog.findMany({ where: { action: "import-revert", entityId: 批.id }, orderBy: { at: "asc" } });
  expect((await 日志()).map((x) => x.summary)).toEqual([expect.stringMatching(/撤到一半停了：已删 499 位.*还原 1 条/)]);
  expect(await 撤销批次(批.id)).toMatchObject({ ok: true, 删掉: 2, 没动: [] });
  expect(await prisma.customer.findMany({ select: { name: true, grade: true } })).toEqual([{ name: "虚构老客户", grade: null }]);
  expect(await 日志()).toHaveLength(2);
});

it("1000 位里 3 位被补过：留 3 位，删 997 位", async () => {
  const 时刻 = 北京时刻("2001-02-03 10:00");
  const 编号 = Array.from({ length: 1000 }, (_, i) => `t1603-${i}`);
  await prisma.customer.createMany({ data: 编号.map((id, i) => ({ id, name: `虚构第${i}家`, phone: "", salesOwnerId: 我(), updatedAt: 时刻 })) });
  const 批 = await prisma.importBatch.create({ data: { fileName: "表.csv", userId: 我(), userName: "我", created: 1000 } });
  await prisma.importRow.createMany({ data: 编号.map((customerId) => ({ batchId: 批.id, customerId, kind: "create", writtenAt: 时刻 })) });
  const 留 = [编号[0], 编号[499], 编号[777]];
  for (const customerId of 留) await prisma.entCustomerBilling.create({ data: { customerId, kind: "公司", name: "虚构抬头" } });
  const r = await 撤销批次(批.id);
  expect(r).toMatchObject({ ok: true, 删掉: 997 });
  if (r.ok) expect(r.没动).toHaveLength(3);
  expect((await prisma.customer.findMany({ select: { id: true } })).map((c) => c.id).sort()).toEqual([...留].sort());
});
