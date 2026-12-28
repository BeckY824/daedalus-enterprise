/** T-1437：撤回客户合并，项目回合并前的负责人；误删项目恢复，归删除前的负责人（停用了才归客户现负责人） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 恢复 } from "@/lib/enterprise/soft-delete";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 甲: 人, 乙: 人, 丙: 人;
let 序 = 0;
const 理由 = "撤回合并，回到合并前的负责人";

async function 造人(email: string, name: string, role = "SALES"): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string) {
  序++;
  return (await raw.customer.create({
    data: { name: `样本客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } },
  })).id;
}
async function 项目(ownerId: string, customerId: string, 补: Record<string, unknown> = {}) {
  return (await raw.project.create({ data: { name: `样本项目${++序}`, customerId, ownerId, creatorId: ownerId, ...补 } })).id;
}
const 读 = (id: string) => 看已删(() => raw.project.findUniqueOrThrow({ where: { id } }));
const 转痕 = (projectId: string) => raw.projectNodeLog.findMany({ where: { projectId, kind: "transfer" } });
const 停用 = (u: 人) => raw.user.update({ where: { id: u.id }, data: { active: false } });
const 改项目 = (id: string, data: Record<string, unknown>) => raw.project.update({ where: { id }, data });
const 改客户 = (id: string, salesOwnerId: string) => raw.customer.update({ where: { id }, data: { salesOwnerId } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  甲 = await 造人("jia", "甲");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await raw.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, ...[甲, 乙, 丙].map((u) => ({ userId: u.id, bizRole: "sales", line: "内贸" }))] });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

/** 样本客户 B（归 bOwner，项目归 pOwner）并进 A（归甲） */
async function 合并(bOwner = 乙, pOwner = bOwner, 项目补: Record<string, unknown> = {}) {
  const a = await 客户(甲.id);
  const b = await 客户(bOwner.id);
  const p = await 项目(pOwner.id, b, 项目补);
  const r = await 执行合并(prisma, a, b, 老板);
  if (!r.ok) throw new Error(r.error);
  return { a, b, p, mergeId: r.mergeId };
}
async function 撤回(mergeId: string, me = 老板) {
  const r = await 撤回合并(prisma, mergeId, me);
  if (!r.ok) throw new Error(r.error);
  return r.没还原;
}

describe("撤回合并：项目回合并前的负责人", () => {
  it("没转过人：和原来一样，不记转让", async () => {
    const { b, p, mergeId } = await 合并();
    expect(await 撤回(mergeId)).toEqual([]);
    expect(await 读(p)).toMatchObject({ customerId: b, ownerId: 乙.id });
    expect(await 转痕(p)).toEqual([]);
  });

  it("A 连项目转给别人后系统管理员撤回：回合并前的负责人、记一条转让；A 原有的和合并后新建的不动", async () => {
    const { a, b, p, mergeId } = await 合并();
    const 原有 = await 项目(丙.id, a);
    const 新建 = await 项目(丙.id, a);
    await 改客户(a, 丙.id);
    await 改项目(p, { ownerId: 丙.id });
    expect(await 撤回(mergeId)).toEqual([]);
    expect(await 读(p)).toMatchObject({ customerId: b, ownerId: 乙.id });
    expect((await raw.customer.findUniqueOrThrow({ where: { id: b } })).salesOwnerId).toBe(乙.id);
    expect(await 转痕(p)).toMatchObject([{ fromOwnerId: 丙.id, toOwnerId: 乙.id, userId: 老板.id, reason: 理由 }]);
    for (const id of [原有, 新建]) {
      expect(await 读(id)).toMatchObject({ customerId: a, ownerId: 丙.id });
      expect(await 转痕(id)).toEqual([]);
    }
  });

  it.each([["待分配", { awaitAssignAt: new Date(0) }], ["在公海", { pooledAt: new Date(0) }]])("合并时%s、之后分给或领给了别人：撤回不从他手里拿走", async (_名, 补) => {
    const { b, p, mergeId } = await 合并(乙, 乙, 补);
    await 改项目(p, { ownerId: 丙.id, awaitAssignAt: null, pooledAt: null });
    await 撤回(mergeId);
    expect(await 读(p)).toMatchObject({ customerId: b, ownerId: 丙.id });
    expect(await 转痕(p)).toEqual([]);
  });

  it("项目负责人和 B 负责人不是同一个人：回项目原来的负责人", async () => {
    const { p, mergeId } = await 合并(乙, 丙);
    await 改项目(p, { ownerId: 甲.id });
    await 撤回(mergeId);
    expect((await 读(p)).ownerId).toBe(丙.id);
  });

  it("A 已转给别人、合并的人自己来撤：照旧拦下", async () => {
    const a = await 客户(甲.id);
    const b = await 客户(甲.id);
    const p = await 项目(甲.id, b);
    const r = await 执行合并(prisma, a, b, 甲);
    if (!r.ok) throw new Error(r.error);
    await 改客户(a, 丙.id);
    await 改项目(p, { ownerId: 丙.id });
    expect(await 撤回合并(prisma, r.mergeId, 甲)).toMatchObject({ ok: false, error: expect.stringContaining("系统管理员") });
    expect((await 读(p)).ownerId).toBe(丙.id);
  });

  it("项目换到了别的客户、或已彻底删除：留在原处，负责人不动", async () => {
    const { a, b, p, mergeId } = await 合并();
    const q = await 项目(乙.id, a);
    const c = await 客户(丙.id);
    await 改项目(p, { customerId: c, ownerId: 丙.id });
    expect(await 撤回(mergeId)).toMatchObject([{ 类: "项目", id: p }]);
    expect(await 读(p)).toMatchObject({ customerId: c, ownerId: 丙.id });
    expect(await 读(q)).toMatchObject({ customerId: a });

    const 二 = await 合并();
    await raw.project.delete({ where: { id: 二.p } });
    expect(await 撤回(二.mergeId)).toMatchObject([{ 类: "项目", id: 二.p, 原因: "已彻底删除" }]);
    expect(b).not.toBe(二.b);
  });

  it.each([
    ["公海", "公海", async (p: string) => { await 改项目(p, { ownerId: "", pooledAt: new Date(0) }); return ""; }],
    ["验证中", "验证中", async (p: string) => {
      await 改项目(p, { ownerId: 丙.id, phase: "线索", node: "潜客培育" });
      await raw.entLeadVerify.create({ data: { projectId: p, pending: "已提交" } });
      return 丙.id;
    }],
    ["原负责人已停用", "已停用", async (p: string) => { await 改项目(p, { ownerId: 丙.id }); await 停用(乙); return 丙.id; }],
  ])("%s：客户照常挪回，负责人不还，没还原里写明", async (_名, 字, 造) => {
    const { b, p, mergeId } = await 合并();
    const 现 = await 造(p);
    const 留 = await 撤回(mergeId);
    expect(留).toMatchObject([{ 类: "项目", id: p, 原因: expect.stringContaining(字) }]);
    expect(await 读(p)).toMatchObject({ customerId: b, ownerId: 现 });
    expect(await 转痕(p)).toEqual([]);
  });

  it("老合并单没记原负责人：和原来一样，不报错", async () => {
    const { b, p, mergeId } = await 合并();
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: mergeId } });
    const 明 = JSON.parse(单.detail) as { 项目: { 原负责人?: string }[] };
    expect(明.项目[0].原负责人).toBe(乙.id);
    for (const x of 明.项目) delete x.原负责人;
    await raw.entCustomerMerge.update({ where: { id: mergeId }, data: { detail: JSON.stringify(明) } });
    await 改项目(p, { ownerId: 丙.id });
    expect(await 撤回(mergeId)).toEqual([]);
    expect(await 读(p)).toMatchObject({ customerId: b, ownerId: 丙.id });
  });

  it("再点一次撤回：只还一次", async () => {
    const { p, mergeId } = await 合并();
    await 改项目(p, { ownerId: 丙.id });
    await 撤回(mergeId);
    expect(await 撤回合并(prisma, mergeId, 老板)).toEqual({ ok: false, error: "这张合并单已经撤回过了" });
    expect(await 转痕(p)).toHaveLength(1);
  });
});

describe("回收站恢复项目：归删除前的负责人", () => {
  /** 客户归 cOwner、项目归乙，删掉项目后客户换给 现 */
  async function 删过(cOwner = 甲, 现: 人 = cOwner) {
    const c = await 客户(cOwner.id);
    const p = await 项目(乙.id, c, { bizLine: "内贸" });
    await 改项目(p, { deletedAt: new Date(0) });
    await 改客户(c, 现.id);
    return { c, p };
  }
  const 办 = (p: string) => 恢复({ id: 老板.id, role: "ADMIN" }, "Project", p);

  it.each([["客户归甲、项目是乙的", false], ["项目删掉后客户转给了别人", true]])("%s：仍归乙，不记转让", async (_名, 转) => {
    const { p } = await 删过(甲, 转 ? 丙 : 甲);
    expect(await 办(p)).toMatchObject({ ok: true });
    expect((await 读(p)).ownerId).toBe(乙.id);
    expect(await 转痕(p)).toEqual([]);
  });

  it("乙在职但和客户现负责人不同线：仍归乙，不出跨线提示", async () => {
    await raw.entMember.update({ where: { userId: 丙.id }, data: { line: "外贸" } });
    const { p } = await 删过(甲, 丙);
    const r = await 办(p);
    expect(r).toMatchObject({ ok: true });
    expect(r).not.toHaveProperty("留原负责人");
    expect((await 读(p)).ownerId).toBe(乙.id);
  });

  it("乙已停用、同线：归客户现负责人，记转让", async () => {
    const { p } = await 删过();
    await 停用(乙);
    expect(await 办(p)).toMatchObject({ ok: true });
    expect((await 读(p)).ownerId).toBe(甲.id);
    expect(await 转痕(p)).toMatchObject([{ fromOwnerId: 乙.id, toOwnerId: 甲.id }]);
  });

  it("乙已停用、不同线：不跟客户走，带原因", async () => {
    await raw.entMember.update({ where: { userId: 甲.id }, data: { line: "外贸" } });
    const { p } = await 删过();
    await 停用(乙);
    expect(await 办(p)).toMatchObject({ ok: true, 留原负责人: expect.stringContaining("已停用") });
    expect((await 读(p)).ownerId).toBe(乙.id);
  });

  it("乙在职、线索验证中：不换人所以能恢复", async () => {
    const { p } = await 删过();
    await 改项目(p, { phase: "线索", node: "潜客培育" });
    await raw.entLeadVerify.create({ data: { projectId: p, pending: "已提交" } });
    expect(await 办(p)).toMatchObject({ ok: true });
    expect((await 读(p)).ownerId).toBe(乙.id);
  });

  it("客户在公海：照旧拦下", async () => {
    const { c, p } = await 删过();
    await raw.customerPool.create({ data: { customerId: c, reason: "手动" } });
    expect(await 办(p)).toMatchObject({ ok: false, error: expect.stringContaining("客户公海") });
  });
});
