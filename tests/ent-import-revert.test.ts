/**
 * 企业版导入 · 整批撤回 / 恢复。
 * 五类全撤再恢复（同 id、对照、结单、最近跟进）、导入后改过 / 挂了外面的记录留下、同号补空改回去、本批同号并入、
 * 之后的同步挡住前一批、同步批撤回改回旧值和旧对照、冲突已撤回、本地已删、分段续撤、两边同时撤、恢复时跳过又导进来的、撤完重导。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { invalidateSettingsCache } from "@/lib/settings";
import { 试跑 } from "@/lib/enterprise-import/report";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 撤回一批, 恢复一批 } from "@/lib/enterprise-import/revert";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体 } from "@/lib/enterprise-import/types";

function 表(名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 {
  return { 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] };
}

const 客户头 = ["记录ID", "客户名称", "手机号码", "客户负责人", "客户等级", "备注"];
const 客户表 = (行: string[][] = [
  ["C1", "杭州云帆科技有限公司", "13800000001", "张伟", "A", "老客户"],
  ["C2", "宁波海川贸易", "13800000002", "李娜", "B", ""],
]) => 表("客户.xlsx", "customer", 客户头, 行);
const 联系人表 = () => 表("联系人.xlsx", "contact", ["联系人ID", "客户ID", "姓名", "职位", "手机"], [["P1", "C1", "王经理", "采购", "13700000001"]]);
const 线索表 = () => 表("线索.xlsx", "lead", ["线索ID", "线索名称", "联系人", "电话", "负责人"], [["L1", "温州小厂", "陈总", "13600000001", "李娜"]]);
const 商机表 = () =>
  表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "商机金额", "成交日期"], [
    ["O1", "C1", "服务器采购", "需求确认", "12万", ""],
    ["O2", "C2", "外贸样品", "赢单", "3万", "2025-03-05"],
  ]);
const 跟进表 = () =>
  表("跟进记录.xlsx", "followup", ["跟进ID", "客户ID", "商机ID", "跟进方式", "跟进内容", "跟进时间"], [
    ["F1", "C1", "O1", "电话", "聊了报价", "2025-06-01 10:00"],
    ["F2", "C1", "", "拜访", "上门看样", "2025-07-01 15:00"],
    ["F3", "C2", "", "电话", "回访", "2025-05-01 09:00"],
  ]);

const 我 = { id: "tester-id", name: "测试员" };
let 张伟 = "";

async function 导(表们: 读出的表[]) {
  const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: 表们, 建议器: null });
  await 定这批业务线(批次Id, "内贸");
  const r = await 写一批(批次Id, 我);
  expect(r.完了).toBe(true);
  return 批次Id;
}
const 对照 = (entity: string, externalId: string) =>
  prisma.entExternalRef.findUnique({ where: { source_entity_externalId: { source: "excel", entity, externalId } } });
const 客户 = (name: string) => prisma.customer.findFirst({ where: { name }, include: { extra: true } });
const 数 = async () => ({
  客户: await prisma.customer.count(),
  联系人: await prisma.contact.count(),
  线索: await prisma.lead.count(),
  // 企业版商机就是项目；客户电话落主联系人，号另在子表和挂靠表里各有行
  项目: await prisma.project.count(),
  号码: await prisma.contactMethod.count(),
  挂靠: await prisma.contactCustomer.count(),
  跟进: await prisma.followUp.count(),
  对照: await prisma.entExternalRef.count(),
});

const 号们 = async (customerId: string) =>
  (await prisma.contactMethod.findMany({ where: { customerId }, orderBy: { value: "asc" } })).map((m) => m.value);
const 全空 = { 客户: 0, 联系人: 0, 线索: 0, 项目: 0, 号码: 0, 挂靠: 0, 跟进: 0, 对照: 0 };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  张伟 = (await prisma.user.create({ data: { email: "zw@x", name: "张伟", title: "销售", role: "SALES", password: "x" } })).id;
  const 李娜 = (await prisma.user.create({ data: { email: "ln@x", name: "李娜", title: "销售", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [张伟, 李娜].map((userId) => ({ userId, bizRole: "sales" })) });
});

afterAll(async () => {
  await prisma.$disconnect();
});

describe("撤回", () => {
  it("五类全撤：记录和对照都删掉，存进回收区；恢复照原 id 建回来；还能再撤", async () => {
    const id = await 导([客户表(), 联系人表(), 线索表(), 商机表(), 跟进表()]);
    const 之前 = {
      客户: (await prisma.customer.findMany({ orderBy: { id: "asc" } })).map((c) => c.id),
      跟进: (await prisma.followUp.findMany({ orderBy: { id: "asc" } })).map((f) => f.id),
      c1: (await 客户("杭州云帆科技有限公司"))!,
      数: await 数(),
      o2: await prisma.project.findFirstOrThrow({ where: { name: "外贸样品" }, omit: { updatedAt: true } }),
    };

    const r = await 撤回一批(id, 我);
    // 13 = 客户 3（两行 + 线索建的一位）、联系人 3（王经理、线索的陈总、C2 客户电话带出的一位；C1 的号挂在王经理身上）、线索 1、项目 3（两条商机 + 线索项目）、跟进 3
    expect(r).toMatchObject({ 状态: "reverted", 完了: true, 删掉: 13, 还原: 0, 留下数: 0 });
    expect(await 数()).toEqual(全空);
    expect(await prisma.entTrash.count({ where: { batchId: id } })).toBe(13);
    expect(await prisma.customerExtra.count()).toBe(0);
    expect(await prisma.entImportRow.count({ where: { batchId: id, undo: "撤了" } })).toBe(14); // 13 条记录 + 1 行记到王经理子表的号（另 2 行潜客培育项目不标）
    const 批 = await prisma.entImportBatch.findUniqueOrThrow({ where: { id } });
    expect(批.revertedAt).not.toBeNull();
    expect((await prisma.auditLog.findFirstOrThrow({ where: { entityId: id, action: "ent-revert" } })).summary).toContain("删掉 13 条");

    // 再调一次：什么都不做
    expect(await 撤回一批(id, 我)).toMatchObject({ 状态: "reverted", 完了: true, 删掉: 13 });

    const 恢 = await 恢复一批(id, 我);
    expect(恢).toMatchObject({ 状态: "done", 完了: true, 恢复: 13, 留下数: 0 });
    expect(await 数()).toEqual(之前.数);
    expect((await prisma.customer.findMany({ orderBy: { id: "asc" } })).map((c) => c.id)).toEqual(之前.客户);
    expect((await prisma.followUp.findMany({ orderBy: { id: "asc" } })).map((f) => f.id)).toEqual(之前.跟进);
    const c1 = (await 客户("杭州云帆科技有限公司"))!;
    expect(c1).toMatchObject({ salesOwnerId: 张伟, remark: "老客户", lastFollowAt: 之前.c1.lastFollowAt });
    expect(c1.extra?.level).toBe("A");
    // 企业版赢单进「订单」阶段、不记结局，closedAt 本来就空：核恢复后和撤回前逐格一样
    const o2 = await prisma.project.findFirstOrThrow({ where: { name: "外贸样品" }, omit: { updatedAt: true } });
    expect(o2).toEqual(之前.o2);
    expect(o2.phase).toBe("订单");
    expect(await prisma.followUpProject.count({ where: { followUp: { content: "聊了报价" }, project: { name: "服务器采购" } } })).toBe(1);
    expect((await 对照("customer", "C1"))?.targetId).toBe(c1.id);
    expect(await prisma.entImportRow.count({ where: { batchId: id, undo: null } })).toBe(16);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "ent-restore" } })).toBe(1);
    expect(await 恢复一批(id, 我)).toMatchObject({ 状态: "done", 完了: true, 恢复: 13 });

    // 恢复完是正常的一批，还能再撤
    expect(await 撤回一批(id, 我)).toMatchObject({ 状态: "reverted", 删掉: 13 });
    expect(await 数()).toEqual(全空);
  });

  it("没全称的客户导入后改过、撤不动：留下明细里报客户编号，不报 cuid（11-19 客户名称选填）", async () => {
    const id = await 导([客户表([["C3", "", "13800000003", "张伟", "A", ""]])]);
    const c = await prisma.customer.findFirstOrThrow({ where: { contacts: { some: { phone: "13800000003" } } } });
    expect(c.name).toBe("");
    await prisma.customer.update({ where: { id: c.id }, data: { remark: "我们补的备注" } });
    const r = await 撤回一批(id, 我);
    const 留 = r.留下.find((x) => x.外部ID === "C3");
    expect(留?.名称).toMatch(/^NO\.\d+$/);
    expect(留?.名称).not.toBe(c.id);
  });

  it("客户名里夹着号码、又在公海：留下明细里打码，不露原号", async () => {
    const id = await 导([客户表([["C4", "编的厂 13800000004", "13800000004", "张伟", "A", ""]])]);
    const c = await prisma.customer.findFirstOrThrow({ where: { contacts: { some: { phone: "13800000004" } } } });
    await prisma.customer.update({ where: { id: c.id }, data: { remark: "我们补的备注" } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    const 名 = (await 撤回一批(id, 我)).留下.find((x) => x.外部ID === "C4")?.名称;
    expect(名).toContain("编的厂");
    expect(名).not.toContain("13800000004");
  });

  it("公海客户的联系人名字里夹着号码：留下明细里也打码", async () => {
    const id = await 导([客户表([["C5", "编的厂五", "13800000005", "张伟", "A", ""]])]);
    const c = await prisma.customer.findFirstOrThrow({ where: { contacts: { some: { phone: "13800000005" } } }, include: { contacts: true } });
    await prisma.contact.update({ where: { id: c.contacts[0].id }, data: { name: "老板 13800000005" } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    const 名 = (await 撤回一批(id, 我)).留下.find((x) => x.实体 === "contact")?.名称;
    expect(名).toContain("老板");
    expect(名).not.toContain("13800000005");
  });

  it("撤回后又重导、再恢复第一批：没恢复的那几条名字取自快照，夹着的号码一律打码", async () => {
    const 行 = () => 客户表([["C6", "编的厂六 13800000006", "13800000006", "张伟", "A", ""]]);
    const 一 = await 导([行()]);
    const c = await prisma.customer.findFirstOrThrow({ where: { contacts: { some: { phone: "13800000006" } } } });
    await prisma.customerPool.create({ data: { customerId: c.id } });
    await 撤回一批(一, 我);
    await 导([行()]);
    const r = await 恢复一批(一, 我);
    const 名们 = r.留下.map((x) => x.名称);
    expect(名们.some((x) => x.includes("编的厂六"))).toBe(true);
    expect(名们.join("|")).not.toContain("13800000006");
  });

  it("导入后改过的、导入不碰的格子被填过的：留下不动，原因记下来；别的照撤", async () => {
    const id = await 导([客户表(), 线索表()]);
    await prisma.customer.updateMany({ where: { name: "宁波海川贸易" }, data: { remark: "我们补的备注" } });
    await prisma.lead.updateMany({ data: { customerId: null, convertedAt: new Date() } });

    const r = await 撤回一批(id, 我);
    // 6 = C1 和它号带出的联系人、C2 号带出的联系人（联系人单独一行，没改过就照撤）、线索建的客户、联系人、项目
    expect(r).toMatchObject({ 状态: "reverted", 删掉: 6, 留下数: 2 });
    expect(r.留下).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ 实体: "customer", 外部ID: "C2", 名称: "宁波海川贸易", 原因: "导入之后又改过" }),
        expect.objectContaining({ 实体: "lead", 外部ID: "L1", 原因: expect.stringContaining("转成客户") }),
      ]),
    );
    expect(await 客户("杭州云帆科技有限公司")).toBeNull();
    expect(await 客户("宁波海川贸易")).not.toBeNull();
    // 留下的对照也留着，之后同步还认得
    expect(await 对照("customer", "C2")).not.toBeNull();
    expect(await prisma.entImportRow.count({ where: { batchId: id, undo: "留下" } })).toBe(2);
  });

  it("客户电话带出来的联系人没姓名、撤不动：留下明细里说是哪位客户的联系人，不报内部编号", async () => {
    const id = await 导([客户表([["C1", "温州小厂", "13900000001", "李娜", "A", ""]])]);
    const 联 = await prisma.contact.findFirstOrThrow({ where: { customer: { name: "温州小厂" } } });
    await prisma.contact.update({ where: { id: 联.id }, data: { remark: "导入后补的" } });
    const r = await 撤回一批(id, 我);
    expect(r.留下.filter((x) => x.实体 === "contact").map((x) => x.名称)).toEqual(["温州小厂的联系人"]);
    expect(联.name).toBe("");
  });

  it("客户名下有外面手记的跟进 / 任务：客户留下，本批的跟进照删，最近跟进按剩下的重算", async () => {
    const id = await 导([客户表(), 跟进表()]);
    const c1 = (await 客户("杭州云帆科技有限公司"))!;
    const c2 = (await 客户("宁波海川贸易"))!;
    await prisma.followUp.create({ data: { customerId: c1.id, ownerId: 张伟, type: "OTHER", title: "微信沟通", content: "我们手记的", occurredAt: new Date(Date.parse("2025-01-01T00:00:00+08:00") + 8 * 3_600_000) } });
    await prisma.task.create({ data: { customerId: c2.id, title: "回电话", ownerId: 张伟, dueAt: new Date() } });

    const r = await 撤回一批(id, 我);
    // 5 = 本批三条跟进 + 两位客户电话带出的联系人
    expect(r).toMatchObject({ 删掉: 5, 留下数: 2 });
    expect(r.留下.map((x) => x.原因)).toEqual([expect.stringContaining("名下还有没撤掉的"), expect.stringContaining("名下还有没撤掉的")]);
    expect(await prisma.followUp.count()).toBe(1);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c1.id } })).lastFollowAt).toEqual(new Date(Date.parse("2025-01-01T00:00:00+08:00") + 8 * 3_600_000));
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c2.id } })).lastFollowAt).toBeNull();
  });

  it("我们这边早有同号客户：导入时整条跳过；撤回 / 恢复都不碰这个老客户（M-导入-29）", async () => {
    // 企业版认同号比联系人号码（客户没有电话）
    const 老 = await prisma.customer.create({ data: { name: "云帆（老档）", phone: "", salesOwnerId: 张伟, followStatus: "跟进中", contacts: { create: { name: "老联系人", phone: "13800000001", isPrimary: true } } } });
    const id = await 导([客户表()]);
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 老.id } })).remark).toBeNull();
    expect(await 对照("customer", "C1")).toBeNull();

    const r = await 撤回一批(id, 我);
    // 2 = C2 客户 + 它号带出的联系人
    expect(r).toMatchObject({ 删掉: 2, 还原: 0, 留下数: 0 });
    const c = await prisma.customer.findUniqueOrThrow({ where: { id: 老.id }, include: { extra: true } });
    expect(c).toMatchObject({ name: "云帆（老档）", remark: null, followStatus: "跟进中" });
    expect(c.extra?.level ?? null).toBeNull();
    expect(await prisma.customer.count()).toBe(1);
    expect((await prisma.contact.findMany({ where: { customerId: 老.id } })).map((x) => x.phone)).toEqual(["13800000001"]);

    expect(await 恢复一批(id, 我)).toMatchObject({ 状态: "done", 恢复: 2 });
    const 又 = await prisma.customer.findUniqueOrThrow({ where: { id: 老.id }, include: { extra: true } });
    expect(又.remark).toBeNull();
    expect(又.extra?.level ?? null).toBeNull();
    expect(await 对照("customer", "C1")).toBeNull();
    expect(await prisma.customer.count()).toBe(2);
  });

  it("同一批里同号并入的：两条对照都退掉，客户删掉", async () => {
    const id = await 导([
      客户表([
        ["C1", "杭州云帆科技有限公司", "13800000001", "张伟", "A", ""],
        ["C9", "杭州云帆科技", "13800000001", "张伟", "", ""],
      ]),
    ]);
    expect(await prisma.customer.count()).toBe(1);
    // 2 = 客户 + 号带出的联系人
    expect(await 撤回一批(id, 我)).toMatchObject({ 删掉: 2, 留下数: 0 });
    expect(await 数()).toEqual(全空);
  });

  it("我们这边已经删了的：不算留下，对照清掉", async () => {
    const id = await 导([客户表()]);
    await prisma.customer.deleteMany({ where: { name: "宁波海川贸易" } });
    // 2 = C1 客户 + 它号带出的联系人（删掉的那位连同联系人早没了）
    expect(await 撤回一批(id, 我)).toMatchObject({ 删掉: 2, 留下数: 0 });
    expect(await 数()).toEqual(全空);
  });

  it("同来源还有一批在写：先不撤", async () => {
    const id = await 导([客户表()]);
    const { 批次Id: 别的 } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [线索表()], 建议器: null });
    await prisma.entImportBatch.update({ where: { id: 别的 }, data: { status: "applying" } });
    await expect(撤回一批(id, 我)).rejects.toThrow("正在写入或撤回");
    await expect(撤回一批(别的, 我)).rejects.toThrow("还没导完");
    await expect(恢复一批(id, 我)).rejects.toThrow("没有撤回");
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).status).toBe("done");
  });
});

describe("和之后的同步", () => {
  const 改过的 = () =>
    客户表([
      ["C1", "杭州云帆科技有限公司", "13800000011", "张伟", "A", "原系统改的备注"],
      ["C2", "宁波海川贸易", "13800000002", "李娜", "B", ""],
    ]);

  it("之后的同步改过的：先撤前一批挡住；撤后一批改回旧值、旧对照，冲突变已撤回；再撤前一批就删得掉", async () => {
    const 一 = await 导([客户表()]);
    const c1 = (await 客户("杭州云帆科技有限公司"))!;
    await prisma.customer.update({ where: { id: c1.id }, data: { remark: "我们改的备注" } });
    const 二 = await 导([改过的()]);
    // 原系统改号：客户没有电话，新号进主联系人的号码子表
    expect(await 号们(c1.id)).toEqual(["13800000001", "13800000011"]);
    expect(await prisma.entConflict.findFirstOrThrow()).toMatchObject({ batchId: 二, status: "待定" });

    // 先撤第一批：C1 被第二批改过，留下；C2 第二批没碰，照删
    const 先 = await 撤回一批(一, 我);
    // C1 的主联系人是第一批号带出的，第二批又给他记了新号：也留下
    expect(先.留下).toHaveLength(2);
    expect(先.留下).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ 实体: "customer", 外部ID: "C1", 原因: expect.stringContaining("先撤回那一批") }),
        expect.objectContaining({ 实体: "contact", 原因: "导入之后又给他加过联系方式" }),
      ]),
    );
    // 恢复的是 C2 客户和它的联系人
    expect(await 恢复一批(一, 我)).toMatchObject({ 状态: "done", 恢复: 2 });
    expect(await 客户("宁波海川贸易")).not.toBeNull();

    const 后 = await 撤回一批(二, 我);
    // 备注本地改过（记冲突）、号记在联系人子表：客户这一行没有格子可还原
    expect(后).toMatchObject({ 状态: "reverted", 还原: 0, 删掉: 0, 留下数: 0 });
    const 现 = await prisma.customer.findUniqueOrThrow({ where: { id: c1.id } });
    expect(现).toMatchObject({ phone: "", remark: "我们改的备注" });
    expect(await 号们(c1.id)).toEqual(["13800000001"]);
    const ref = (await 对照("customer", "C1"))!;
    expect(ref.batchId).toBe(一);
    expect(JSON.parse(ref.written)).toMatchObject({ phone: "13800000001", remark: "老客户" });
    expect((await prisma.entConflict.findFirstOrThrow()).status).toBe("已撤回");

    // 再撤第一批：C1 我们改过备注，留下；C2 删掉
    const 再 = await 撤回一批(一, 我);
    // 删 3 = C2 客户、C2 联系人、C1 联系人（第二批的号已撤掉）
    expect(再).toMatchObject({ 删掉: 3, 留下数: 1 });
    expect(再.留下[0]).toMatchObject({ 外部ID: "C1", 原因: "导入之后又改过" });
  });

  it("恢复同步批：改的格子再改回去、对照回到同步后、冲突回到待定", async () => {
    await 导([客户表()]);
    const c1 = (await 客户("杭州云帆科技有限公司"))!;
    await prisma.customer.update({ where: { id: c1.id }, data: { remark: "我们改的备注" } });
    const 二 = await 导([改过的()]);
    const 同步后 = (await 对照("customer", "C1"))!;
    await 撤回一批(二, 我);
    expect(await 号们(c1.id)).toEqual(["13800000001"]);

    // 备注本地改过、记了冲突，客户这一行没被同步改过格子：恢复计 0；记到联系人子表的新号照样记回来
    expect(await 恢复一批(二, 我)).toMatchObject({ 状态: "done", 恢复: 0, 留下数: 0 });
    expect(await 号们(c1.id)).toEqual(["13800000001", "13800000011"]);
    const ref = (await 对照("customer", "C1"))!;
    expect(ref).toMatchObject({ batchId: 二, fingerprint: 同步后.fingerprint, written: 同步后.written });
    expect((await prisma.entConflict.findFirstOrThrow()).status).toBe("待定");
  });

  it("撤回之后又改过：恢复时跳过这一格的那条", async () => {
    await 导([客户表()]);
    const 二 = await 导([改过的()]);
    await 撤回一批(二, 我);
    // 同步在客户身上改的是备注（号进了联系人），就改这一格
    await prisma.customer.updateMany({ where: { name: "杭州云帆科技有限公司" }, data: { remark: "撤回后我们改的" } });
    const r = await 恢复一批(二, 我);
    expect(r).toMatchObject({ 状态: "done", 恢复: 0, 留下数: 1 });
    expect(r.留下[0].原因).toBe("撤回之后又改过");
    expect((await 客户("杭州云帆科技有限公司"))!.remark).toBe("撤回后我们改的");
  });
});

describe("撤回时合同两格没改回的那一行，之后能恢复（T-0668）", () => {
  const 带合同 = (名: string, 金额: string) =>
    表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "合同金额"], [["O1", "C1", 名, "需求确认", 金额]]);
  const 导合同 = async (名: string, 金额: string) => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 表: [客户表(), 带合同(名, 金额)], 建议器: null });
    await 定这批业务线(批次Id, "外贸");
    expect(await 写一批(批次Id, 我)).toMatchObject({ 完了: true, 失败: 0 });
    return 批次Id;
  };
  const 项目 = () => prisma.project.findFirstOrThrow({ select: { id: true, name: true, contractAmount: true } });
  const 走到撤回 = async () => {
    await 导合同("服务器采购", "10万");
    const 二 = await 导合同("服务器扩容", "20万");
    const p = await 项目();
    expect(p).toMatchObject({ name: "服务器扩容", contractAmount: 200000 });
    await prisma.entProjectContract.create({ data: { projectId: p.id, kind: "主合同", amount: 100, currency: "CNY" } });
    const 撤 = await 撤回一批(二, 我);
    expect(撤.留下).toEqual([expect.objectContaining({ 实体: "opportunity", 原因: expect.stringContaining("合同金额没改回") })]);
    expect(await 项目()).toMatchObject({ name: "服务器采购", contractAmount: 200000 });
    return { 二, id: p.id };
  };

  beforeEach(async () => {
    清能力缓存();
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await 写能力开关("finance-mgmt", true);
    await 写能力开关("multi-contract", true);
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    清能力缓存();
  });

  it("恢复：别的格照常改回导入后的样子，合同两格不比也不覆盖", async () => {
    const { 二, id } = await 走到撤回();
    await prisma.project.update({ where: { id }, data: { contractAmount: 100 } });
    const 恢 = await 恢复一批(二, 我);
    expect(恢.留下).toEqual([]);
    expect(await 项目()).toMatchObject({ name: "服务器扩容", contractAmount: 100 });
  });

  it("撤回之后别的格真被人改过：照样拦", async () => {
    const { 二, id } = await 走到撤回();
    await prisma.project.update({ where: { id }, data: { name: "人手改的名" } });
    const 恢 = await 恢复一批(二, 我);
    expect(恢.留下).toEqual([expect.objectContaining({ 实体: "opportunity", 原因: "撤回之后又改过" })]);
    expect(await 项目()).toMatchObject({ name: "人手改的名", contractAmount: 200000 });
  });
});

describe("分段和并发", () => {
  const 六十 = () => 客户表(Array.from({ length: 60 }, (_, i) => [`C${i}`, `公司${i}`, `1381200${String(i).padStart(4, "0")}`, "张伟", "", ""]));

  it("分段：时间到就停，再调接着撤；恢复也一样", async () => {
    const id = await 导([六十()]);
    const 一 = await 撤回一批(id, 我, { 段长毫秒: 0 });
    expect(一).toMatchObject({ 状态: "reverting", 完了: false, 删掉: 25 });
    let r = 一;
    let 趟 = 0;
    while (!r.完了 && 趟++ < 10) r = await 撤回一批(id, 我, { 段长毫秒: 0 });
    // 联系人 60（号带出）+ 客户 60，一类一类按每趟 25 走，各 3 趟
    expect(趟).toBe(5);
    expect(r).toMatchObject({ 状态: "reverted", 删掉: 120 });
    expect(await prisma.customer.count()).toBe(0);

    r = await 恢复一批(id, 我, { 段长毫秒: 0 });
    expect(r).toMatchObject({ 状态: "restoring", 完了: false, 恢复: 25 });
    while (!r.完了 && 趟++ < 20) r = await 恢复一批(id, 我, { 段长毫秒: 0 });
    expect(r).toMatchObject({ 状态: "done", 恢复: 120 });
    expect(await 数()).toMatchObject({ 客户: 60, 联系人: 60, 号码: 60, 挂靠: 60 });
  });

  it("两边同时撤同一批：只撤一份，操作日志一条", async () => {
    const id = await 导([六十()]);
    const [a, b] = await Promise.all([撤回一批(id, 我), 撤回一批(id, 我)]);
    let r = a.完了 ? a : b;
    if (!a.完了 && !b.完了) r = await 撤回一批(id, 我);
    expect(r).toMatchObject({ 状态: "reverted", 删掉: 120, 留下数: 0 });
    expect(await 数()).toEqual(全空);
    expect(await prisma.entTrash.count()).toBe(120);
    expect(await prisma.auditLog.count({ where: { entityId: id, action: "ent-revert" } })).toBe(1);
  });
});

describe("撤完再导", () => {
  it("撤完重导：照新的建；之后恢复旧那批，又导进来的跳过，不会多出一份", async () => {
    const 一 = await 导([客户表()]);
    await 撤回一批(一, 我);
    const 二 = await 导([客户表()]);
    expect(await prisma.customer.count()).toBe(2);
    expect((await 对照("customer", "C1"))?.batchId).toBe(二);

    const r = await 恢复一批(一, 我);
    // 4 = 两位客户 + 两位号带出的联系人
    expect(r).toMatchObject({ 状态: "done", 恢复: 0, 留下数: 4 });
    expect(r.留下.filter((x) => x.实体 === "customer").map((x) => x.原因)).toEqual([expect.stringContaining("又导进来了"), expect.stringContaining("又导进来了")]);
    expect(await 数()).toMatchObject({ 客户: 2, 联系人: 2, 号码: 2, 挂靠: 2 });
    expect((await 对照("customer", "C1"))?.batchId).toBe(二);
  });
});
