/**
 * 「分配方式」选项表锁死（T-0725，E-1513 第 6 条）：五项固定，不许新增、停用、删除，名字仍能改。
 * 服务端同样拦（绕过设置页直接调动作 / 库函数也拒，回清楚的中文错误）；别的字典照旧能加、能停用。
 * 启用（把已停用的一项改回启用）不算新增 / 停用，放行，免得存量里有停用项时卡死。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "ADMIN", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 企业字典, 加字典项, 改字典项, 字典定义 } from "@/lib/enterprise/dict";
import { 是锁死字典, 锁死加项话, 锁死停用话 } from "@/lib/enterprise/dict-lock";
import { 加企业选项, 改企业选项 } from "@/app/(app)/settings/ent-dict-actions";

let 老板: { id: string; role: string };

beforeEach(async () => {
  await resetDb();
  const u = await prisma.user.create({ data: { email: "boss", name: "boss", title: "", role: "ADMIN", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "director" } });
  老板 = { id: u.id, role: "ADMIN" };
  mocks.user = { ...mocks.user, id: u.id, role: "ADMIN", name: u.id };
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => vi.unstubAllEnvs());
afterAll(() => prisma.$disconnect());

const 数 = () => prisma.entDictItem.count({ where: { kind: "assign" } });

describe("分配方式字典锁死", () => {
  it("只有分配方式在锁死名单里（别的字典不受影响）", () => {
    expect(是锁死字典("assign")).toBe(true);
    for (const k of ["recycle", "invalid", "transfer", "custStatus", "custType", "contractStatus"]) expect(是锁死字典(k)).toBe(false);
  });

  it("不许新增：库函数、动作都拒，回中文错误，不建行、不留痕", async () => {
    await 企业字典("assign");
    const 前 = await 数();
    expect(前).toBe(字典定义.assign.默认.length);
    expect(await 加字典项(老板, "assign", "第六种")).toEqual({ ok: false, error: 锁死加项话("分配方式") });
    const r = await 加企业选项("assign", "第六种");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不能新增") });
    expect(await 数()).toBe(前);
    expect(await prisma.auditLog.count({ where: { entity: "EntDictItem" } })).toBe(0);
  });

  it("不许新增的两条路都堵上：同名（含已停用的同名）也不能走「重新启用」绕进来", async () => {
    const 行 = (await 企业字典("assign"))[0];
    await prisma.entDictItem.update({ where: { id: 行.id }, data: { active: false } });
    expect(await 加字典项(老板, "assign", 行.name)).toMatchObject({ ok: false });
    expect((await prisma.entDictItem.findUniqueOrThrow({ where: { id: 行.id } })).active).toBe(false);
  });

  it("不许停用：每一项都拒，行仍启用；动作同样拒、不留痕", async () => {
    const 行们 = await 企业字典("assign");
    for (const x of 行们) {
      expect(await 改字典项(老板, x.id, { active: false })).toEqual({ ok: false, error: 锁死停用话("分配方式") });
    }
    const r = await 改企业选项(行们[2].id, { active: false });
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("不能停用") });
    expect((await prisma.entDictItem.findMany({ where: { kind: "assign" } })).every((x) => x.active)).toBe(true);
    expect(await prisma.auditLog.count({ where: { entity: "EntDictItem" } })).toBe(0);
  });

  it("名字仍能改（含同一次带 active:false 的请求整个拒绝，名字也不改）", async () => {
    const 行 = (await 企业字典("assign"))[3];
    expect(await 改字典项(老板, 行.id, { name: "先放一放" })).toMatchObject({ ok: true, 原名: 行.name });
    expect((await prisma.entDictItem.findUniqueOrThrow({ where: { id: 行.id } })).name).toBe("先放一放");
    expect(await 改企业选项(行.id, { name: "暂缓分配" })).toEqual({ ok: true });
    expect(await 改字典项(老板, 行.id, { name: "又改了", active: false })).toMatchObject({ ok: false });
    expect((await prisma.entDictItem.findUniqueOrThrow({ where: { id: 行.id } })).name).toBe("暂缓分配");
  });

  it("启用放行：存量里已停用的一项能改回启用", async () => {
    const 行 = (await 企业字典("assign"))[1];
    await prisma.entDictItem.update({ where: { id: 行.id }, data: { active: false } });
    expect(await 改字典项(老板, 行.id, { active: true })).toMatchObject({ ok: true });
    expect((await prisma.entDictItem.findUniqueOrThrow({ where: { id: 行.id } })).active).toBe(true);
  });

  it("别的字典照旧：回收原因能加、能停用", async () => {
    const r = await 加字典项(老板, "recycle", "客户搬迁");
    expect(r.ok).toBe(true);
    expect(await 改字典项(老板, r.id!, { active: false })).toMatchObject({ ok: true });
  });

  it("权限先于锁死：没权限的人看到的仍是权限话", async () => {
    const 销 = await prisma.user.create({ data: { email: "s", name: "s", title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: 销.id, bizRole: "sales" } });
    const r = await 加字典项({ id: 销.id, role: "SALES" }, "assign", "第六种");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("分配方式") });
    expect((r as { error: string }).error).not.toBe(锁死加项话("分配方式"));
  });
});

describe("系统按名字认的选项不能改名（沟通方式、发起主体）", () => {
  const 项 = async (kind: "followMethod" | "followInitiator", name: string) => { await 企业字典(kind); return prisma.entDictItem.findUniqueOrThrow({ where: { kind_name: { kind, name } } }); };
  it.each([["followMethod", "微信沟通"], ["followMethod", "WhatsApp"], ["followMethod", "其他方式"], ["followMethod", "展会面聊"], ["followInitiator", "我方发起"]] as const)("%s「%s」：改名拒、原样存和停用照常", async (kind, 名) => {
    const x = await 项(kind, 名);
    expect(await 改字典项(老板, x.id, { name: "换个叫法" })).toEqual({ ok: false, error: `「${名}」系统要按这个名字归类和统计，不能改名；不用的话可以停用` });
    expect((await prisma.entDictItem.findUniqueOrThrow({ where: { id: x.id } })).name).toBe(名);
    expect(await 改字典项(老板, x.id, { name: 名 })).toMatchObject({ ok: true });
    expect(await 改字典项(老板, x.id, { active: false })).toMatchObject({ ok: true });
  });
  it("系统不认名字的照旧能改", async () => {
    expect(await 改字典项(老板, (await 项("followMethod", "Telegram")).id, { name: "TG" })).toMatchObject({ ok: true });
  });
});
