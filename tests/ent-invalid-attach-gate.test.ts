/**
 * 无效原因「销售自述客户终止、无沟通佐证」的附件门槛（E-637，lib/enterprise/invalid-attach-gate.ts）：
 *   选了这个原因，客户最近一条沟通（没删、不算任务提醒）要带附件；没附件、没沟通都拦；别的原因不受影响。
 *   四个服务端入口共用：公海标无效、线索初判、改项目节点、终止项目进程。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 企业字典 } from "@/lib/enterprise/dict";
import { 需附件的无效原因, 无效要附件话, 核无效原因附件 } from "@/lib/enterprise/invalid-attach-gate";
import { 同号标题 } from "@/lib/enterprise/same-number-mark";
import { 放进公海 } from "@/app/(app)/customers/pool-actions";
import { 标无效客户 } from "@/app/(app)/pool/actions";
import { 改项目节点, 终止项目进程 } from "@/app/(app)/projects/actions";
import { 销售初判 } from "@/lib/project/lead-verify";

type 人 = { id: string; role: string; name: string };
let 老板: 人, 乙: 人;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, role, name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
async function 客户() {
  return (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id, contacts: { create: { name: "联系人", phone: "13900001234", isPrimary: true } } } })).id;
}
async function 沟通(customerId: string, 补: { type?: string; at?: Date; 附件?: boolean; deletedAt?: Date | null } = {}) {
  const f = await prisma.followUp.create({
    data: { type: 补.type ?? "PHONE", title: "沟通", content: "聊了", customerId, ownerId: 乙.id, occurredAt: 补.at ?? new Date(), deletedAt: 补.deletedAt ?? null },
  });
  if (补.附件) await prisma.attachment.create({ data: { followUpId: f.id, name: "截图.jpg", mime: "image/jpeg", size: 10, sha256: "a".repeat(64) } });
  return f.id;
}
const 日 = (n: number) => new Date(Date.now() - n * 86400000);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  当(老板);
  await prisma.entMember.create({ data: { userId: 老板.id, bizRole: "director" } });
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true, poolDays: 0 });
  await 企业字典("invalid");
  await prisma.entDictItem.create({ data: { kind: "invalid", name: 需附件的无效原因, sort: 99 } });
});
afterEach(() => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("核无效原因附件（共用一处）", () => {
  it("最近一条有附件过；最近一条没附件拒（前面老的有附件也不算）", async () => {
    const c = await 客户();
    await 沟通(c, { at: 日(5), 附件: true });
    await 沟通(c, { at: 日(1) });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBe(无效要附件话);
    await 沟通(c, { at: 日(0), 附件: true });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBeNull();
  });
  it("没有任何沟通拒；别的原因不受影响", async () => {
    const c = await 客户();
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBe(无效要附件话);
    expect(await 核无效原因附件("联系方式无效", [c])).toBeNull();
    expect(await 核无效原因附件(null, [c])).toBeNull();
  });
  it("任务、提醒不算最近一条；删掉的沟通不算", async () => {
    const c = await 客户();
    await 沟通(c, { at: 日(3), 附件: true });
    await 沟通(c, { at: 日(1), type: "TASK" });
    await 沟通(c, { at: 日(0), type: "REMIND" });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBeNull();
    await 沟通(c, { at: 日(0), deletedAt: new Date() });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBeNull();
  });
});

describe("最近一条的认法（同号留痕、未来时间）", () => {
  it("系统同号留痕在后不影响：看它前面那条真沟通", async () => {
    const c = await 客户();
    await 沟通(c, { at: 日(3), 附件: true });
    await prisma.followUp.create({ data: { type: "PHONE", title: `${同号标题}（来源不同）`, content: "系统记的", customerId: c, ownerId: 乙.id, occurredAt: 日(0) } });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBeNull();
    await 沟通(c, { at: 日(1) });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBe(无效要附件话);
  });
  it("未来时间的沟通不算最近一条", async () => {
    const c = await 客户();
    await 沟通(c, { at: 日(2), 附件: true });
    await 沟通(c, { at: new Date(Date.now() + 5 * 86400000) });
    expect(await 核无效原因附件(需附件的无效原因, [c])).toBeNull();
  });
});

describe("公海标无效", () => {
  it("没附件拒、一行不写；补了带附件的沟通过；别的原因照旧", async () => {
    const c = await 客户();
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true });
    当(老板);
    await 沟通(c);
    expect(await 标无效客户([c], 需附件的无效原因)).toEqual({ ok: false, error: 无效要附件话 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).poolInvalidAt).toBeNull();
    await 沟通(c, { 附件: true });
    expect(await 标无效客户([c], 需附件的无效原因)).toEqual({ ok: true, updated: 1, unchanged: 0 });
  });
  it("销售、市场管理标不了：先说没权限，不说缺附件", async () => {
    const c = await 客户();
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true });
    const 市管 = await 造人("mm", "市管", "SALES");
    await prisma.entMember.create({ data: { userId: 市管.id, bizRole: "marketing_mgr" } });
    for (const u of [乙, 市管]) {
      当(u);
      const r = await 标无效客户([c], 需附件的无效原因);
      expect(r.ok).toBe(false);
      expect((r as { error?: string }).error).not.toBe(无效要附件话);
    }
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).poolInvalidAt).toBeNull();
  });
  it("没有沟通拒；别的原因不受影响", async () => {
    const c = await 客户();
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true });
    当(老板);
    expect(await 标无效客户([c], 需附件的无效原因)).toEqual({ ok: false, error: 无效要附件话 });
    expect(await 标无效客户([c], "联系方式无效")).toEqual({ ok: true, updated: 1, unchanged: 0 });
  });
});

describe("项目页入口：改项目节点、终止项目进程、线索初判", () => {
  const 项目 = async (c: string) =>
    (await prisma.project.create({ data: { name: "一号项目", customerId: c, ownerId: 乙.id, creatorId: 乙.id, node: "线索验证" } })).id; // 销售自建：终止 = 判无效，初判即终判当场结束（F-079 / E-1290，Even 12-14）

  it("改项目节点、终止项目进程：没附件拒；别的原因不被这道门拦", async () => {
    const c = await 客户();
    const id = await 项目(c);
    await 沟通(c);
    for (const r of [
      await 改项目节点(id, { phase: "线索", node: "线索验证", result: "线索流失" } as never, { 无效原因: 需附件的无效原因 }),
      await 终止项目进程(id, { 无效原因: 需附件的无效原因 }),
    ]) expect(r).toMatchObject({ ok: false, error: 无效要附件话 });
    const 别 = await 终止项目进程(id, { 无效原因: "联系方式无效" });
    expect((别 as { error?: string }).error).not.toBe(无效要附件话);
  });
  it("改项目节点：有附件真写入（结局落线索流失）", async () => {
    const c = await 客户();
    const id = await 项目(c);
    await 沟通(c, { 附件: true });
    当(乙);
    const b = await 改项目节点(id, { phase: "线索", node: "线索验证", result: "线索流失" } as never, { 无效原因: 需附件的无效原因, 备注: "客户说不做了" });
    expect(b).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
  });
  it("终止项目进程：有附件真写入", async () => {
    const c = await 客户();
    const id = await 项目(c);
    await 沟通(c, { 附件: true });
    当(乙);
    const a = await 终止项目进程(id, { 无效原因: 需附件的无效原因, 备注: "客户说不做了" });
    expect(a).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeTruthy();
  });
  it("终止项目进程：别的原因不带附件也写入", async () => {
    const c = await 客户();
    const id = await 项目(c);
    当(乙);
    expect(await 终止项目进程(id, { 无效原因: "联系方式无效" })).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeTruthy();
  });
  it("没权限的人（销售管理、非负责人销售）：先说没权限，不说缺附件", async () => {
    const c = await 客户();
    const id = await 项目(c);
    await 沟通(c);
    const 销管 = await 造人("sm", "销管", "SALES");
    await prisma.entMember.create({ data: { userId: 销管.id, bizRole: "sales_mgr" } });
    const 丙 = await 造人("bing", "丙", "SALES");
    await prisma.entMember.create({ data: { userId: 丙.id, bizRole: "sales" } });
    for (const u of [销管, 丙]) {
      当(u);
      for (const r of [
        await 改项目节点(id, { phase: "线索", node: "线索验证", result: "线索流失" } as never, { 无效原因: 需附件的无效原因 }),
        await 终止项目进程(id, { 无效原因: 需附件的无效原因 }),
      ]) {
        expect(r.ok).toBe(false);
        expect((r as { error?: string }).error).not.toBe(无效要附件话);
      }
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeNull();
  });
  it("线索初判：没附件拒、没沟通拒、有附件过；别的原因不受影响", async () => {
    const c = await 客户();
    const id = await 项目(c);
    const 判 = (原因: string) => 销售初判(乙, id, "无效", { invalidReason: 原因 });
    expect(await 判(需附件的无效原因)).toEqual({ ok: false, error: 无效要附件话 });
    await 沟通(c);
    expect(await 判(需附件的无效原因)).toEqual({ ok: false, error: 无效要附件话 });
    expect((await 判("联系方式无效")).ok).toBe(true);
    expect((await prisma.entLeadVerify.findUniqueOrThrow({ where: { projectId: id } })).invalidReason).toBe("联系方式无效");
    const c2 = await 客户();
    const id2 = await 项目(c2);
    await 沟通(c2, { 附件: true });
    expect((await 销售初判(乙, id2, "无效", { invalidReason: 需附件的无效原因 })).ok).toBe(true);
    expect((await prisma.entLeadVerify.findUniqueOrThrow({ where: { projectId: id2 } })).invalidReason).toBe(需附件的无效原因);
  });
});
