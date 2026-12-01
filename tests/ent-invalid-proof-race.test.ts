/**
 * 线索初判无效挂凭证（E-637 审查必改 2）：核无效原因 只读核对，真正挂凭证在「抢这一步」成功之后、同一事务里：
 *   抢这一步失败（别人先判了）→ 凭证不被占用；抢到了但凭证这时被别处用掉 → 整个事务回滚、没有验证状态。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const 钩 = vi.hoisted(() => ({ 核完: null as null | (() => Promise<void>) }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/invalid-attach-gate", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/invalid-attach-gate")>();
  return { ...m, 核无效原因附件: async (...a: Parameters<typeof m.核无效原因附件>) => { const r = await m.核无效原因附件(...a); if (钩.核完) await 钩.核完(); return r; } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 企业字典 } from "@/lib/enterprise/dict";
import { 需附件的无效原因, 凭证无效话 } from "@/lib/enterprise/invalid-attach-gate";
import { 销售初判 } from "@/lib/project/lead-verify";

type 人 = { id: string; role: string; name: string };
let 老板: 人, 乙: 人;
async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, role, name };
}
beforeEach(async () => {
  钩.核完 = null;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板", "ADMIN");
  乙 = await 造人("yi", "乙", "SALES");
  await prisma.entMember.create({ data: { userId: 老板.id, bizRole: "director" } });
  await prisma.entMember.create({ data: { userId: 乙.id, bizRole: "sales" } });
  await setSetting("business", { projectMode: true, poolDays: 0 });
  await 企业字典("invalid");
  await prisma.entDictItem.create({ data: { kind: "invalid", name: 需附件的无效原因, sort: 99 } });
});
afterEach(() => {
  钩.核完 = null;
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

async function 备好() {
  const c = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙.id } })).id;
  const id = (await prisma.project.create({ data: { name: "一号项目", customerId: c, ownerId: 乙.id, creatorId: 老板.id, node: "线索验证" } })).id;
  const a = await prisma.attachment.create({ data: { name: "x.jpg", mime: "image/jpeg", size: 10, sha256: "b".repeat(64), tag: "终止凭证", userId: 乙.id } });
  const p = (await prisma.entInvalidProof.create({ data: { customerId: c, projectId: id, attachmentId: a.id, createdById: 乙.id } })).id;
  return { c, id, p };
}
const 判 = (id: string, p: string) => 销售初判(乙, id, "无效", { invalidReason: 需附件的无效原因, 凭证: p });

describe("初判无效挂凭证放在抢这一步之后", () => {
  it("正常：判成了，凭证挂上", async () => {
    const { id, p } = await 备好();
    expect((await 判(id, p)).ok).toBe(true);
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } })).usedAt).not.toBeNull();
  });
  it("抢这一步失败（别人先判了）：凭证不被占用", async () => {
    const { id, p } = await 备好();
    钩.核完 = async () => { await prisma.entLeadVerify.create({ data: { projectId: id, verdict: "有效线索", pending: null } }); };
    const r = await 判(id, p);
    expect(r.ok).toBe(false);
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } })).usedAt).toBeNull();
  });
  it("抢到了、凭证这时被别处用掉：整个事务回滚，没留验证状态", async () => {
    const { id, p } = await 备好();
    钩.核完 = async () => { await prisma.entInvalidProof.update({ where: { id: p }, data: { usedAt: new Date() } }); };
    const r = await 判(id, p);
    expect(r).toEqual({ ok: false, error: 凭证无效话 });
    expect(await prisma.entLeadVerify.count({ where: { projectId: id } })).toBe(0);
    expect(await prisma.entLeadVerifyLog.count({ where: { projectId: id } })).toBe(0);
  });
});
