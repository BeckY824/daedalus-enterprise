/**
 * 客户终止凭证（E-637 新口径，lib/enterprise/invalid-attach-gate.ts + api/invalid-proof）：
 *   「销售自述客户终止、无沟通佐证」最近沟通没附件时，本次标无效上传一份凭证（图片 / PDF）也放行；凭证挂在这条无效记录上、不进沟通表。
 *   四个入口各一条 + 伪造、别人的、重复用、批量逐位、公海不领取可传、上传接口、读取权限。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
  /** 核无效原因附件跑完之后插一手（模拟读名单之后的并发变化），参数是同一个事务 */
  核后: null as null | ((tx: unknown) => Promise<void>),
}));
vi.mock("@/lib/enterprise/invalid-attach-gate", async (原) => {
  const m = await 原<typeof import("@/lib/enterprise/invalid-attach-gate")>();
  return { ...m, 核无效原因附件: async (...a: Parameters<typeof m.核无效原因附件>) => { const r = await m.核无效原因附件(...a); await mocks.核后?.(a[2]); return r; } };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 企业字典 } from "@/lib/enterprise/dict";
import { 需附件的无效原因, 无效要附件话, 凭证无效话, 核无效原因附件, 列无效凭证 } from "@/lib/enterprise/invalid-attach-gate";
import { POST as 传凭证 } from "@/app/api/invalid-proof/route";
import { GET as 取附件, DELETE as 删附件 } from "@/app/api/attachments/[id]/route";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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

beforeEach(async () => {
  vi.stubEnv("CRM_DATA_DIR", fs.mkdtempSync(path.join(os.tmpdir(), "inv-proof-")));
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
  mocks.核后 = null;
});


/** 直接造一份凭证（等于上传接口的结果）；本人 = 乙 */
async function 造凭证(customerId: string, by: string, projectId: string | null = null) {
  const a = await prisma.attachment.create({ data: { name: "聊天截图.jpg", mime: "image/jpeg", size: 10, sha256: "b".repeat(64), tag: "终止凭证", userId: by } });
  return (await prisma.entInvalidProof.create({ data: { customerId, projectId, attachmentId: a.id, createdById: by } })).id;
}
const 项目 = async (c: string) =>
  (await prisma.project.create({ data: { name: "一号项目", customerId: c, ownerId: 乙.id, creatorId: 乙.id, node: "线索验证" } })).id; // 销售自建：终止 = 判无效，初判即终判当场结束（F-079）
const 流失 = { phase: "线索", node: "线索验证", result: "线索流失" } as never;

describe("核无效原因附件：二选一", () => {
  it("没附件沟通但有本人刚传的凭证：过，凭证挂上（usedAt、原因），不进 FollowUp", async () => {
    const c = await 客户();
    await 沟通(c);
    const 前 = await prisma.followUp.count();
    const p = await 造凭证(c, 乙.id);
    expect(await 核无效原因附件(需附件的无效原因, [c], undefined, { 凭证: { [c]: p }, 用户: 乙.id })).toBeNull();
    const 行 = await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } });
    expect(行.usedAt).not.toBeNull();
    expect(行.reason).toBe(需附件的无效原因);
    expect(await prisma.followUp.count()).toBe(前);
    expect((await 列无效凭证({ customerId: c })).map((x) => x.id)).toEqual([p]);
  });
  it("两样都没有：拒，话是「补沟通或上传凭证」", async () => {
    const c = await 客户();
    const r = await 核无效原因附件(需附件的无效原因, [c], undefined, { 凭证: null, 用户: 乙.id });
    expect(r).toBe(无效要附件话);
    expect(无效要附件话).toBe("请先补一条带附件的沟通，或上传客户终止凭证");
  });
  it("伪造的编号、别人传的、别的客户的、用过的：全拒；别的原因不看凭证", async () => {
    const c = await 客户();
    const c2 = await 客户();
    const 选 = (id: string, 用户 = 乙.id, 客户id = c) => 核无效原因附件(需附件的无效原因, [客户id], undefined, { 凭证: { [客户id]: id }, 用户 });
    expect(await 选("不存在的编号")).toBe(凭证无效话);
    expect(await 选(await 造凭证(c, 老板.id))).toBe(凭证无效话); // 别人传的
    expect(await 选(await 造凭证(c2, 乙.id))).toBe(凭证无效话); // 别的客户的
    const 好 = await 造凭证(c, 乙.id);
    expect(await 选(好)).toBeNull();
    expect(await 选(好)).toBe(凭证无效话); // 用过了
    expect(await 核无效原因附件("联系方式无效", [c], undefined, { 凭证: { [c]: "x" }, 用户: 乙.id })).toBeNull();
  });
  it("批量：每位各要一份；同一份挂不了两位；一位不过整批拒、已挂的凭证跟着事务回滚", async () => {
    const a = await 客户();
    const b = await 客户();
    const pa = await 造凭证(a, 乙.id);
    const r1 = await prisma.$transaction((tx) => 核无效原因附件(需附件的无效原因, [a, b], tx, { 凭证: { [a]: pa }, 用户: 乙.id }));
    expect(r1).toBe(无效要附件话);
    const r2 = await 核无效原因附件(需附件的无效原因, [a, b], undefined, { 凭证: { [a]: pa, [b]: pa }, 用户: 乙.id });
    expect(r2).toBe(凭证无效话);
  });
});

describe("公海标无效：凭证", () => {
  it("公海里不用领取：传凭证即可标；凭证挂上；同一份再标另一位拒", async () => {
    const c = await 客户();
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true });
    await 沟通(c);
    const p = await 造凭证(c, 老板.id);
    当(老板);
    expect(await 标无效客户([c], 需附件的无效原因)).toEqual({ ok: false, error: 无效要附件话 });
    expect(await 标无效客户([c], 需附件的无效原因, { [c]: "伪造" })).toEqual({ ok: false, error: 凭证无效话 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).poolInvalidAt).toBeNull();
    expect(await 标无效客户([c], 需附件的无效原因, { [c]: p })).toEqual({ ok: true, updated: 1, unchanged: 0 });
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } })).usedAt).not.toBeNull();
  });
  it("别人的凭证拒（乙传的，老板用）", async () => {
    const c = await 客户();
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true });
    const p = await 造凭证(c, 乙.id);
    当(老板);
    expect(await 标无效客户([c], 需附件的无效原因, { [c]: p })).toEqual({ ok: false, error: 凭证无效话 });
  });
});

describe("公海标无效：只标核过名单里的", () => {
  it("读名单之后才进公海的客户不被标（防绕过门槛）；名单里的照标", async () => {
    const 在池 = await 客户();
    const 晚进 = await 客户();
    当(乙);
    expect(await 放进公海([在池], "线索质量不达标")).toMatchObject({ ok: true });
    await 沟通(在池, { 附件: true });
    当(老板);
    mocks.核后 = async (tx) => {
      await (tx as typeof prisma).customer.update({ where: { id: 晚进 }, data: { pool: { create: { reason: "线索质量不达标", userId: 乙.id } } } });
    };
    const r = await 标无效客户([在池, 晚进], 需附件的无效原因);
    expect(r).toEqual({ ok: true, updated: 1, unchanged: 1 });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 在池 } })).poolInvalidAt).not.toBeNull();
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: 晚进 } })).poolInvalidAt).toBeNull();
  });
});

describe("项目页入口：凭证", () => {
  it("审计 detail 带凭证附件：改节点、终止项目进程各一条；别人的凭证编号不混进审计", async () => {
    const c = await 客户();
    const a = await 项目(c);
    const b = await 项目(c);
    当(乙);
    const p1 = await 造凭证(c, 乙.id, a);
    expect(await 改项目节点(a, 流失, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: p1 })).toMatchObject({ ok: true });
    const p2 = await 造凭证(c, 乙.id, b);
    expect(await 终止项目进程(b, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: p2 })).toMatchObject({ ok: true });
    const 附件号 = async (id: string) => (await prisma.entInvalidProof.findUniqueOrThrow({ where: { id }, select: { attachmentId: true } })).attachmentId;
    const 审 = async (实体id: string) => (await prisma.auditLog.findMany({ where: { entityId: 实体id } })).map((x) => String(x.detail ?? ""));
    expect((await 审(a)).some((d) => d.includes("凭证附件"))).toBe(true);
    const 号1 = await 附件号(p1);
    const 号2 = await 附件号(p2);
    expect((await 审(a)).some((d) => d.includes(号1))).toBe(true);
    expect((await 审(b)).some((d) => d.includes("终止进程") && d.includes(号2))).toBe(true);
    // 别人（老板）的凭证编号：不是本人上传，不进审计
    const { 凭证附件编号 } = await import("@/lib/enterprise/invalid-attach-gate");
    expect(await 凭证附件编号([p1], { 用户: 老板.id, 项目: a })).toEqual([]);
    expect(await 凭证附件编号([p1], { 用户: 乙.id, 项目: b })).toEqual([]);
    expect(await 凭证附件编号([p1], { 用户: 乙.id, 项目: a })).toEqual([号1]);
  });
  it("重复提交同一结局：不占第二份凭证", async () => {
    const c = await 客户();
    const id = await 项目(c);
    当(乙);
    const p1 = await 造凭证(c, 乙.id, id);
    expect(await 改项目节点(id, 流失, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: p1 })).toMatchObject({ ok: true });
    const p2 = await 造凭证(c, 乙.id, id);
    await 改项目节点(id, 流失, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: p2 });
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p2 } })).usedAt).toBeNull();
  });
  it("改项目节点：凭证放行、结局写入、凭证带项目编号", async () => {
    const c = await 客户();
    const id = await 项目(c);
    await 沟通(c);
    当(乙);
    expect(await 改项目节点(id, 流失, { 无效原因: 需附件的无效原因, 备注: "客户说不做了" })).toMatchObject({ ok: false, error: 无效要附件话 });
    const p = await 造凭证(c, 乙.id, id);
    expect(await 改项目节点(id, 流失, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: p })).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBe("线索流失");
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } })).projectId).toBe(id);
    expect((await 列无效凭证({ projectId: id })).length).toBe(1);
  });
  it("终止项目进程：伪造拒、真凭证过", async () => {
    const c = await 客户();
    const id = await 项目(c);
    当(乙);
    expect(await 终止项目进程(id, { 无效原因: 需附件的无效原因, 凭证: "伪造" })).toMatchObject({ ok: false, error: 凭证无效话 });
    const p = await 造凭证(c, 乙.id, id);
    expect(await 终止项目进程(id, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: p })).toMatchObject({ ok: true });
    expect((await prisma.project.findUniqueOrThrow({ where: { id } })).result).toBeTruthy();
  });
  it("没权限的人拿别人的凭证：先说没权限，凭证不被占用", async () => {
    const c = await 客户();
    const id = await 项目(c);
    const 丙 = await 造人("bing", "丙", "SALES");
    await prisma.entMember.create({ data: { userId: 丙.id, bizRole: "sales" } });
    const p = await 造凭证(c, 丙.id, id);
    当(丙);
    const r = await 终止项目进程(id, { 无效原因: 需附件的无效原因, 凭证: p });
    expect(r.ok).toBe(false);
    expect((r as { error?: string }).error).not.toBe(凭证无效话);
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } })).usedAt).toBeNull();
  });
  it("线索初判：凭证放行；伪造拒；同一份不能再用", async () => {
    const c = await 客户();
    const id = await 项目(c);
    await 沟通(c);
    const 判 = (凭证?: string) => 销售初判(乙, id, "无效", { invalidReason: 需附件的无效原因, ...(凭证 ? { 凭证 } : {}) });
    expect(await 判()).toEqual({ ok: false, error: 无效要附件话 });
    expect(await 判("伪造")).toEqual({ ok: false, error: 凭证无效话 });
    const p = await 造凭证(c, 乙.id, id);
    expect((await 判(p)).ok).toBe(true);
    expect((await prisma.entLeadVerify.findUniqueOrThrow({ where: { projectId: id } })).invalidReason).toBe(需附件的无效原因);
    expect((await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: p } })).projectId).toBe(id);
  });
});

describe("上传接口 /api/invalid-proof 与读取", () => {
  const 传 = (查: string, 类型 = "image/png", 体: Uint8Array = new Uint8Array([1, 2, 3])) =>
    传凭证(new Request(`http://x/api/invalid-proof?${查}&name=${encodeURIComponent("截图.png")}`, { method: "POST", headers: { "content-type": 类型, "content-length": String(体.length) }, body: 体 as never }));

  it("公海：总管理不领取就能传；操作日志记「上传客户终止凭证」；文件按附件存储", async () => {
    const c = await 客户();
    当(乙);
    expect(await 放进公海([c], "线索质量不达标")).toMatchObject({ ok: true });
    当(老板);
    const res = await 传(`customerId=${c}`);
    expect(res.status).toBe(200);
    const { 凭证 } = await res.json();
    const 行 = await prisma.entInvalidProof.findUniqueOrThrow({ where: { id: 凭证.id } });
    expect(行).toMatchObject({ customerId: c, projectId: null, createdById: 老板.id, usedAt: null });
    expect(await prisma.followUp.count({ where: { customerId: c, title: { contains: "凭证" } } })).toBe(0);
    expect(await prisma.auditLog.count({ where: { summary: { startsWith: "上传客户终止凭证" } } })).toBe(1);
    // 传完直接标无效
    expect(await 标无效客户([c], 需附件的无效原因, { [c]: 凭证.id })).toEqual({ ok: true, updated: 1, unchanged: 0 });
    // 上传人读得到；挂上以后不能删
    const 读 = await 取附件(new Request("http://x/a"), { params: Promise.resolve({ id: 凭证.attachmentId }) });
    expect(读.status).toBe(200);
  });
  it("T-0767：文件还在传，项目换到了另一位客户：凭证记在项目这一刻的客户名下", async () => {
    const [c, d] = [await 客户(), await 客户()];
    const id = await 项目(c);
    当(乙);
    const 体 = new ReadableStream({
      async pull(流) {
        await prisma.project.update({ where: { id }, data: { customerId: d } });
        流.enqueue(new Uint8Array([1, 2, 3]));
        流.close();
      },
    }, { highWaterMark: 0 });
    const r = await 传凭证(new Request(`http://x/api/invalid-proof?projectId=${id}&name=${encodeURIComponent("截图.png")}`, { method: "POST", headers: { "content-type": "image/png", "content-length": "3" }, body: 体, duplex: "half" } as never));
    expect(r.status).toBe(200);
    expect(await prisma.entInvalidProof.findFirstOrThrow({ where: { projectId: id } })).toMatchObject({ customerId: d });
  });
  it("销售管理（不能管这个项目）、销售（公海）传不了；不是图片 / PDF 拒；PDF 收", async () => {
    const c = await 客户();
    const id = await 项目(c);
    当(乙);
    expect((await 传(`customerId=${c}`)).status).toBe(403); // 销售不能标公海无效
    当(老板);
    expect((await 传(`projectId=${id}`, "text/html")).status).toBe(415);
    expect((await 传(`projectId=${id}`, "application/pdf")).status).toBe(200);
    const 丙 = await 造人("bing", "丙", "SALES");
    await prisma.entMember.create({ data: { userId: 丙.id, bizRole: "sales" } });
    当(丙);
    expect((await 传(`projectId=${id}`)).status).toBeGreaterThanOrEqual(403);
  });
  it("读：上传人能看；删：只有上传人、没挂上之前；挂上以后不能删", async () => {
    const c = await 客户();
    const id = await 项目(c);
    当(乙);
    const { 凭证 } = await (await 传(`projectId=${id}`)).json();
    const ctx = { params: Promise.resolve({ id: 凭证.attachmentId }) };
    expect((await 取附件(new Request("http://x/a"), ctx)).status).toBe(200);
    const 丙 = await 造人("bing", "丙", "SALES");
    await prisma.entMember.create({ data: { userId: 丙.id, bizRole: "sales" } });
    当(丙);
    expect((await 删附件(new Request("http://x/a", { method: "DELETE" }), ctx)).status).toBe(403);
    当(乙);
    expect(await 终止项目进程(id, { 无效原因: 需附件的无效原因, 备注: "客户说不做了", 凭证: 凭证.id })).toMatchObject({ ok: true });
    expect((await 删附件(new Request("http://x/a", { method: "DELETE" }), ctx)).status).toBe(403);
    expect(await prisma.attachment.count({ where: { id: 凭证.attachmentId } })).toBe(1);
  });
  it("传了没用：本人能删，凭证行跟着删", async () => {
    const c = await 客户();
    const id = await 项目(c);
    当(乙);
    const { 凭证 } = await (await 传(`projectId=${id}`)).json();
    const r = await 删附件(new Request("http://x/a", { method: "DELETE" }), { params: Promise.resolve({ id: 凭证.attachmentId }) });
    expect(r.status).toBe(200);
    expect(await prisma.entInvalidProof.count()).toBe(0);
  });
});
