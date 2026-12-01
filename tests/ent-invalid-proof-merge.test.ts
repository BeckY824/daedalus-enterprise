/**
 * 客户终止凭证（EntInvalidProof）跟着合并走（E-637 审查必改 1）：
 *   客户合并：凭证的 customerId 从被并掉的客户改指留下的，留下的客户 列无效凭证 看得到、读取权限认得到；撤回合并改回。
 *   项目合并：凭证的 projectId 从被并掉的项目改指留下的，留下的项目 列无效凭证 看得到；撤回项目合并改回。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; role: string; title: string; avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";
import { 执行项目合并, 撤回项目合并 } from "@/lib/enterprise/project-merge";
import { 项目换客户, 撤销换客户 } from "@/lib/enterprise/project-move-customer";
import { 列无效凭证 } from "@/lib/enterprise/invalid-attach-gate";
import { 认凭证附件 } from "@/app/api/attachments/access";

type 人 = { id: string; name: string; role: string };
let 老板: 人, 乙: 人, 丙: 人;
let 序 = 0;

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(ownerId: string) {
  序++;
  return (await raw.customer.create({ data: { name: `测试客户${序}`, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } } } })).id;
}
async function 项目(ownerId: string, customerId: string) {
  return (await raw.project.create({ data: { name: `项目${++序}`, customerId, ownerId, creatorId: ownerId } })).id;
}
/** 已挂上的凭证（上传人 = 丙） */
async function 凭证(customerId: string, projectId: string | null) {
  const a = await raw.attachment.create({ data: { name: "终止.jpg", mime: "image/jpeg", size: 1, sha256: "c".repeat(64), tag: "终止凭证", userId: 丙.id } });
  const p = await raw.entInvalidProof.create({ data: { customerId, projectId, attachmentId: a.id, createdById: 丙.id, usedAt: new Date(), reason: "x" } });
  return { id: p.id, attachmentId: a.id };
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  丙 = await 造人("bing", "丙", "SALES");
  await raw.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id, bizRole: "sales" }, { userId: 丙.id, bizRole: "sales" }] });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("凭证跟着合并走", () => {
  it("客户合并：凭证改指留下的客户，列无效凭证、读取权限认得到；撤回合并改回", async () => {
    const a = await 客户(乙.id);
    const b = await 客户(乙.id);
    const p = await 凭证(b, null);
    const r = await 执行合并(prisma, a, b, 乙);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: p.id } })).customerId).toBe(a);
    expect((await 列无效凭证({ customerId: a })).map((x) => x.id)).toEqual([p.id]);
    登录.user = { ...乙, email: "yi", title: "", avatar: null };
    expect(await 认凭证附件(p.attachmentId, false)).toEqual({ 叫法: "客户终止凭证" });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: p.id } })).customerId).toBe(b);
    expect(await 列无效凭证({ customerId: a })).toEqual([]);
  });

  it("项目合并：凭证改指留下的项目，列无效凭证看得到；撤回项目合并改回", async () => {
    const c = await 客户(乙.id);
    const a = await 项目(乙.id, c);
    const b = await 项目(乙.id, c);
    const p = await 凭证(c, b);
    const r = await 执行项目合并(prisma, a, b, 乙, { 已核未开票: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: p.id } })).projectId).toBe(a);
    expect((await 列无效凭证({ projectId: a })).map((x) => x.id)).toEqual([p.id]);
    expect((await 撤回项目合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: p.id } })).projectId).toBe(b);
    expect(await 列无效凭证({ projectId: a })).toEqual([]);
  });

  it("撤回客户合并：项目被改过整组留 A，它上面的凭证不改回 B，A 详情仍看得到；没挂项目的照常回 B", async () => {
    const ch = await raw.channel.create({ data: { name: "测试渠道|甲", channelOwnerId: 丙.id } });
    const ch2 = await raw.channel.create({ data: { name: "测试渠道|乙", channelOwnerId: 丙.id } });
    const a = await 客户(乙.id);
    const b = (await raw.customer.create({ data: { name: `测试客户${++序}`, phone: "", salesOwnerId: 乙.id, channelId: ch.id, contacts: { create: { name: "联系人x", phone: "13900009999", isPrimary: true } } } })).id;
    const pj = await 项目(乙.id, b);
    const 随项目 = await 凭证(b, pj);
    const 客户级 = await 凭证(b, null);
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    if (!r.ok) throw new Error(r.error);
    await raw.project.update({ where: { id: pj }, data: { channelId: ch2.id } });
    const u = await 撤回合并(prisma, r.mergeId, 乙);
    if (!u.ok) throw new Error(u.error);
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: 随项目.id } })).customerId).toBe(a);
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: 客户级.id } })).customerId).toBe(b);
    expect((await 列无效凭证({ customerId: a })).map((x) => x.id)).toEqual([随项目.id]);
    expect(u.没还原).toEqual(expect.arrayContaining([expect.objectContaining({ id: 随项目.id, 原因: "随项目留在原处" })]));
  });

  it("项目换客户：项目上的凭证 customerId 跟着换，客户级的（没挂项目）不动；撤销换回", async () => {
    const x = await 客户(乙.id);
    const y = await 客户(乙.id);
    const pj = await 项目(乙.id, x);
    const 项目凭证 = await 凭证(x, pj);
    const 客户凭证 = await 凭证(x, null);
    const r = await 项目换客户(prisma, pj, y, 乙);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: 项目凭证.id } })).customerId).toBe(y);
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: 客户凭证.id } })).customerId).toBe(x);
    expect((await 列无效凭证({ customerId: y })).map((v) => v.id)).toEqual([项目凭证.id]);
    expect(await 撤销换客户(prisma, r.logId, 乙)).toEqual({ ok: true });
    expect((await raw.entInvalidProof.findUniqueOrThrow({ where: { id: 项目凭证.id } })).customerId).toBe(x);
  });
});
