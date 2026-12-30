/**
 * 金额第二刀「凭证和回款组」（1215A-28）：
 *   ⑧ 凭证退回：必写原因、通知上传人、留痕不删、已确认不能退回、并发先到为准
 *   ⑨ 财务名单能记回款、删未确认回款；已确认谁都不能删；开关关着照旧
 *   ⑩ 没凭证也能确认：要选「现金」或「凭证后补」；后补的确认后仍可传凭证（删照锁），列表标欠凭证
 *   ⑪ 有已确认回款的项目 / 客户拦彻底删（手动、自动、删客户连带）；还原不受影响；没有已确认回款 = 照旧
 * 测试数据都是编的；时间一律用注入的固定毫秒数，不依赖今天的日期。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "./helpers/beijing-date";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 可标已开票键 } from "@/lib/enterprise/org";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 记回款, 删回款 } from "@/packs/finance/lib/payment-db";
import { 确认回款, 撤销回款确认, 退回凭证, 传凭证附件, 删凭证附件, 列回款确认, 列凭证附件 } from "@/packs/finance/lib/proof-db";
import { 没凭证要选话, 退回要原因话, 已确认不能退回话, 退回的不能删话, 已确认锁住话, 凭证已退回话, 不能退回凭证话 } from "@/lib/project/proof-rules";
import { 彻底删除, 清过期, 恢复, 回收站列表 } from "@/lib/enterprise/soft-delete";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 清孤儿, 附件文件 } from "@/lib/attachments";
import { 有已确认回款话 } from "@/lib/enterprise/confirmed-payment-guard";

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 管: 人, 销售: 人, 别的销售: 人, 财务: 人;
let 项目甲 = "", 客户甲 = "";
const T0 = 1_900_000_000_000;
const 某日 = 北京日(new Date(T0));

const 造人 = async (key: string, name: string, role: string, bizRole: string | null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  if (bizRole) await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; return 以谁的身份(u.id, fn); };
const 文件 = (名 = "回单.png") => ({ name: 名, mime: "image/png", 字节: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) });
const 造款 = async (项目 = 项目甲, 补: Record<string, unknown> = {}) => (await prisma.entProjectPayment.create({ data: { projectId: 项目, paidAt: new Date(T0), currency: "CNY", amount: 100, ...补 } })).id;
const 传 = async (款: string, u: 人 = 销售) => { const r = await 以(u, () => 传凭证附件({ ...u }, { paymentId: 款 }, 文件())); if (!r.ok) throw new Error(r.error); return r.附件.id; };
const 确认 = (款: string, 选?: string, u: 人 = 财务) => 以(u, () => 确认回款({ ...u }, 款, new Date(T0), 选));

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("dir", "测试管", "ADMIN", "director");
  销售 = await 造人("s1", "测试销售甲", "SALES", "sales");
  别的销售 = await 造人("s2", "测试销售乙", "SALES", "sales");
  财务 = await 造人("fin", "测试财务甲", "SALES", "admin");
  开票列表财务.add(财务.id);
  await setSetting("business", { projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(可标已开票键, [财务.id]);
  await 写能力开关("finance-mgmt", true);
  await 写能力开关("finance-proof", true);
  await 写能力开关("invoice-by-amount", true);
  const c = await prisma.customer.create({ data: { name: "编造客户甲", phone: "13900000011", salesOwnerId: 销售.id } });
  客户甲 = c.id;
  项目甲 = (await prisma.project.create({ data: { name: "编造订单甲", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 100000, currency: "CNY" } })).id;
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { 开票列表财务.delete(财务.id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("⑩ 没凭证也能确认，但要选现金或凭证后补", () => {
  it("没凭证没选 = 拒；选现金 / 后补 = 过且留在回款上；乱填拒；有凭证不用选（选了也不记）", async () => {
    const 款 = await 造款();
    expect(await 确认(款)).toEqual({ ok: false, error: 没凭证要选话 });
    expect(await 确认(款, "乱写")).toEqual({ ok: false, error: 没凭证要选话 });
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))!.confirmedAt).toBeNull();
    expect(await 确认(款, "cash")).toMatchObject({ ok: true, 变了: true });
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))!.noProofKind).toBe("cash");
    const 款2 = await 造款(); const 款3 = await 造款();
    expect(await 确认(款2, "later")).toMatchObject({ ok: true });
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款2 } }))!.noProofKind).toBe("later");
    await 传(款3);
    expect(await 确认(款3)).toMatchObject({ ok: true });
    expect((await 确认(款3, "cash")).ok).toBe(true); // 已确认再点 = 当作成功
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 款3 } }))!.noProofKind).toBeNull();
  });
  it("后补的确认后仍可传凭证、金额照锁、删凭证照锁；现金的确认后不能传；撤销确认后选择清空", async () => {
    const 后补 = await 造款(); const 现金 = await 造款();
    await 确认(后补, "later"); await 确认(现金, "cash");
    const 列 = await 以(财务, () => 列回款确认(财务, 项目甲));
    if (!列.ok) throw new Error("x");
    expect(列.各笔.find((x) => x.paymentId === 后补)).toMatchObject({ 已确认: true, 没凭证: "later", 欠凭证: true });
    expect(列.各笔.find((x) => x.paymentId === 现金)).toMatchObject({ 没凭证: "cash", 欠凭证: false });
    expect((await 以(销售, () => 传凭证附件({ ...销售 }, { paymentId: 现金 }, 文件()))).ok).toBe(false);
    const a = await 传(后补);
    expect(await 以(财务, () => 删回款({ ...财务 }, 后补))).toMatchObject({ ok: false, error: 已确认锁住话 });
    expect(await 以(销售, () => 删凭证附件({ ...销售 }, a))).toMatchObject({ ok: false, error: 已确认锁住话 });
    const 后 = await 以(财务, () => 列回款确认(财务, 项目甲));
    if (!后.ok) throw new Error("x");
    expect(后.各笔.find((x) => x.paymentId === 后补)).toMatchObject({ 欠凭证: false, 有效凭证数: 1 });
    expect((await 以(管, () => 撤销回款确认({ ...管 }, 后补, "录错了", new Date(T0)))).ok).toBe(true);
    expect((await prisma.entProjectPayment.findUnique({ where: { id: 后补 } }))!.noProofKind).toBeNull();
  });
});

describe("⑧ 凭证退回", () => {
  it("必写原因；财务退回成功、留痕不删、通知上传人；上传人能重传；已退回的再退回拒、删拒", async () => {
    const 款 = await 造款(); const a = await 传(款);
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, "  "))).toEqual({ ok: false, error: 退回要原因话 });
    expect((await 以(销售, () => 退回凭证({ ...销售 }, a, "凭证看不清")))).toEqual({ ok: false, error: 不能退回凭证话 });
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, "凭证看不清", new Date(T0)))).toMatchObject({ ok: true, paymentId: 款 });
    const 行 = await prisma.attachment.findUnique({ where: { id: a } });
    expect(行).toMatchObject({ returnedById: 财务.id, returnReason: "凭证看不清" });
    expect(行!.returnedAt!.getTime()).toBe(T0);
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 销售.id } });
    expect(通知.filter((n) => n.kind === "凭证退回")).toHaveLength(1);
    expect(通知.find((n) => n.kind === "凭证退回")!.link).toMatch(/\?card=project-payments-fold#project-payments-fold$/); // 点进去落到回款卡（T-1586）
    expect(await 以(财务, () => 退回凭证({ ...财务 }, a, "凭证看不清"))).toEqual({ ok: false, error: 凭证已退回话 });
    expect(await 以(销售, () => 删凭证附件({ ...销售 }, a))).toEqual({ ok: false, error: 退回的不能删话 });
    await 传(款); // 重传
    expect((await prisma.attachment.count({ where: { paymentId: 款 } }))).toBe(2);
    expect((await prisma.auditLog.count({ where: { action: "proof-return" } }))).toBe(1);
    const 看 = await 以(财务, () => 列凭证附件(财务, { paymentId: 款 }));
    expect(看).toMatchObject({ ok: true, 能退回: true });
  });
  it("退回的不算有效凭证：确认又要选；已确认的回款不能退回", async () => {
    const 款 = await 造款(); const a = await 传(款);
    await 以(财务, () => 退回凭证({ ...财务 }, a, "金额对不上"));
    expect(await 确认(款)).toEqual({ ok: false, error: 没凭证要选话 });
    const b = await 传(款);
    expect(await 确认(款)).toMatchObject({ ok: true });
    expect(await 以(财务, () => 退回凭证({ ...财务 }, b, "凭证看不清"))).toEqual({ ok: false, error: 已确认不能退回话 });
  });
  it("并发：一人确认（没带选项）一人退回，库里先到的算：只有一个成功；不会出现「确认了又退回」", async () => {
    const 款 = await 造款(); const a = await 传(款);
    const [甲, 乙] = await Promise.all([确认(款), 以(管, () => 退回凭证({ ...管 }, a, "文件有误", new Date(T0)))]);
    const 确认了 = (await prisma.entProjectPayment.findUnique({ where: { id: 款 } }))!.confirmedAt != null;
    const 退了 = (await prisma.attachment.findUnique({ where: { id: a } }))!.returnedAt != null;
    expect(确认了).toBe(甲.ok);
    expect(退了).toBe(乙.ok);
    expect(确认了 !== 退了).toBe(true);
  });
});

describe("⑨ 财务名单能记回款、删未确认的回款", () => {
  it("财务 / 系统管理员能记、能删未确认；已确认的谁都不能删；别的销售拒；凭证没开 = 财务拒（照旧）", async () => {
    const r = await 以(财务, () => 记回款({ ...财务 }, 项目甲, { paidAt: 某日, currency: "CNY", amount: 88 }));
    expect(r).toMatchObject({ ok: true });
    if (!r.ok || !r.id) throw new Error("x");
    expect((await prisma.entProjectPayment.findUnique({ where: { id: r.id } }))!.userId).toBe(财务.id);
    expect(await 以(别的销售, () => 记回款({ ...别的销售 }, 项目甲, { paidAt: 某日, currency: "CNY", amount: 1 }))).toMatchObject({ ok: false });
    expect(await 以(财务, () => 删回款({ ...财务 }, r.id!))).toMatchObject({ ok: true });
    const 款 = await 造款();
    await 确认(款, "cash");
    for (const u of [财务, 管, 销售]) expect(await 以(u, () => 删回款({ ...u }, 款)), u.name).toMatchObject({ ok: false, error: 已确认锁住话 });
    expect(await prisma.entProjectPayment.count({ where: { id: 款 } })).toBe(1);
    await 写能力开关("finance-proof", false); 清能力缓存(); invalidateSettingsCache();
    expect(await 以(财务, () => 记回款({ ...财务 }, 项目甲, { paidAt: 某日, currency: "CNY", amount: 5 }))).toMatchObject({ ok: false });
    const 未 = await 造款();
    expect(await 以(财务, () => 删回款({ ...财务 }, 未))).toMatchObject({ ok: false });
    expect(await 以(销售, () => 删回款({ ...销售 }, 未))).toMatchObject({ ok: true });
  });
  it("并发：一人确认一人删，只会一个赢（确认了就删不掉；删掉了就确认不了）", async () => {
    const 款 = await 造款(); await 传(款);
    const [确, 删] = await Promise.all([确认(款), 以(财务, () => 删回款({ ...财务 }, 款))]);
    const 还在 = await prisma.entProjectPayment.findUnique({ where: { id: 款 } });
    if (确.ok && 还在) { expect(删.ok).toBe(false); expect(还在.confirmedAt).not.toBeNull(); }
    else { expect(还在).toBeNull(); expect(删.ok).toBe(true); expect(确.ok).toBe(false); }
  });
});

describe("⑪ 有已确认回款拦彻底删", () => {
  const 现在 = new Date(T0);
  const 数project = (a: { where: { id: string } }) => 看已删(() => prisma.project.count(a));
  const 数customer = (a: { where: { id: string } }) => 看已删(() => prisma.customer.count(a));
  const 进回收站 = async (项目: string) => { await prisma.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(T0 - 40 * 86400_000) } }); };
  it("手动：项目有已确认回款拦、话对；没有已确认的能删；还原不受影响", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    await 进回收站(项目甲);
    expect(await 以(管, () => 彻底删除({ ...管 }, "Project", 项目甲))).toEqual({ ok: false, error: 有已确认回款话 });
    expect(await 数project({ where: { id: 项目甲 } })).toBe(1);
    await prisma.entProjectPayment.update({ where: { id: 款 }, data: { confirmedAt: null, confirmedById: null } }); // 撤销确认后（回收站里的项目不能走撤销入口，直接清列）
    expect(await 以(管, () => 彻底删除({ ...管 }, "Project", 项目甲))).toMatchObject({ ok: true });
  });
  it("手动：删客户连带删项目也拦", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    await prisma.project.update({ where: { id: 项目甲 }, data: { deletedAt: new Date(T0 - 1000) } });
    await prisma.customer.update({ where: { id: 客户甲 }, data: { deletedAt: new Date(T0 - 1000) } });
    expect(await 以(管, () => 彻底删除({ ...管 }, "Customer", 客户甲))).toEqual({ ok: false, error: 有已确认回款话 });
    expect(await 数customer({ where: { id: 客户甲 } })).toBe(1);
  });
  it("自动：到期清理不清有已确认回款的项目和客户；没有的照清（开关关着没有这种行 = 照旧）", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const c2 = await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000022", salesOwnerId: 销售.id } });
    const p2 = await prisma.project.create({ data: { name: "编造订单乙", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY" } });
    const 旧 = new Date(T0 - 40 * 86400_000);
    await prisma.project.updateMany({ where: { id: { in: [项目甲, p2.id] } }, data: { deletedAt: 旧 } });
    await prisma.customer.updateMany({ where: { id: { in: [客户甲, c2.id] } }, data: { deletedAt: 旧 } });
    await 清过期(现在);
    expect(await 数project({ where: { id: 项目甲 } })).toBe(1);
    expect(await 数customer({ where: { id: 客户甲 } })).toBe(1);
    expect(await 数project({ where: { id: p2.id } })).toBe(0);
    expect(await 数customer({ where: { id: c2.id } })).toBe(0);
  });
  it("客户还在、只有项目进回收站：挂它的沟通也留，没挂项目的到期沟通照清；回收站里写「有已确认回款」、没有的不带", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const 旧 = new Date(T0 - 40 * 86400_000);
    const 近 = new Date(T0 - 2 * 86400_000);
    const 造沟通 = async (标题: string) => (await prisma.followUp.create({ data: { customerId: 客户甲, ownerId: 销售.id, type: "CALL", title: 标题, content: "x", status: "已完成", occurredAt: new Date(T0 - 50 * 86400_000) } })).id;
    const 挂项目的 = await 造沟通("编造沟通甲");
    await prisma.followUpProject.create({ data: { followUpId: 挂项目的, projectId: 项目甲, node: "生产备货" } });
    const 没挂的 = await 造沟通("编造沟通丁");
    const p2 = (await prisma.project.create({ data: { name: "编造订单戊", customerId: 客户甲, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY" } })).id;
    await prisma.project.update({ where: { id: 项目甲 }, data: { deletedAt: 近 } });
    await prisma.project.update({ where: { id: p2 }, data: { deletedAt: 近 } });
    const 列 = await 以(管, () => 回收站列表({ ...管 }, 现在));
    expect(列.find((x) => x.id === 项目甲)?.有已确认回款).toBe(true);
    expect(列.find((x) => x.id === p2)).toBeTruthy();
    expect(列.find((x) => x.id === p2)?.有已确认回款).toBeUndefined();
    await 看已删(() => prisma.project.updateMany({ where: { id: 项目甲 }, data: { deletedAt: 旧 } }));
    await prisma.followUp.updateMany({ where: { id: { in: [挂项目的, 没挂的] } }, data: { deletedAt: 旧 } });
    await 清过期(现在);
    const 在 = (t: "project" | "followUp", id: string) => 看已删(() => (prisma[t] as unknown as { count: (a: object) => Promise<number> }).count({ where: { id } }));
    expect(await 在("project", 项目甲)).toBe(1);
    expect(await 在("followUp", 挂项目的)).toBe(1);
    expect(await 在("followUp", 没挂的)).toBe(0);
  });
  it("自动：留下的客户连同联系人、沟通、同批进回收站的别的项目一起留，附件文件不清；还原后齐全；没有已确认回款的那位照旧清干净", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const 旧 = new Date(T0 - 40 * 86400_000);
    // 留下的客户：名下一位联系人、一条沟通（挂在项目上）、同批进回收站的另一个项目（没有已确认回款）、项目上一个附件
    const 联系人 = (await prisma.contact.create({ data: { customerId: 客户甲, name: "编造联系人甲", phone: "13900000031", isPrimary: true } })).id;
    const 沟通 = (await prisma.followUp.create({ data: { customerId: 客户甲, ownerId: 销售.id, type: "CALL", title: "编造沟通", content: "编造内容", status: "已完成", occurredAt: new Date(T0 - 50 * 86400_000) } })).id;
    await prisma.followUpProject.create({ data: { followUpId: 沟通, projectId: 项目甲, node: "生产备货" } });
    const 别项目 = (await prisma.project.create({ data: { name: "编造订单丙", customerId: 客户甲, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY" } })).id;
    const 夹 = fs.mkdtempSync(path.join(os.tmpdir(), "amt2-trash-"));
    const 附件 = await prisma.attachment.create({ data: { projectId: 项目甲, name: "编造合同.pdf", mime: "application/pdf", size: 3, sha256: "x" } });
    fs.writeFileSync(附件文件(附件.id, 夹), "abc");
    // 没有已确认回款的另一位：整户照旧清干净
    const c2 = await prisma.customer.create({ data: { name: "编造客户乙", phone: "13900000022", salesOwnerId: 销售.id } });
    const 联系人2 = (await prisma.contact.create({ data: { customerId: c2.id, name: "编造联系人乙", phone: "13900000032", isPrimary: true } })).id;
    const 沟通2 = (await prisma.followUp.create({ data: { customerId: c2.id, ownerId: 销售.id, type: "CALL", title: "编造沟通乙", content: "x", status: "已完成", occurredAt: new Date(T0 - 50 * 86400_000) } })).id;
    const p2 = (await prisma.project.create({ data: { name: "编造订单乙", customerId: c2.id, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY" } })).id;
    try {
      await prisma.project.updateMany({ where: { id: { in: [项目甲, 别项目, p2] } }, data: { deletedAt: 旧 } });
      await prisma.contact.updateMany({ where: { id: { in: [联系人, 联系人2] } }, data: { deletedAt: 旧 } });
      await prisma.followUp.updateMany({ where: { id: { in: [沟通, 沟通2] } }, data: { deletedAt: 旧 } });
      await prisma.customer.updateMany({ where: { id: { in: [客户甲, c2.id] } }, data: { deletedAt: 旧 } });
      await 清过期(现在);
      const 在 = async (t: "project" | "customer" | "contact" | "followUp", id: string) => 看已删(() => (prisma[t] as unknown as { count: (a: object) => Promise<number> }).count({ where: { id } }));
      for (const [t, id] of [["customer", 客户甲], ["project", 项目甲], ["project", 别项目], ["contact", 联系人], ["followUp", 沟通]] as const) expect(await 在(t, id), `${t} 该留`).toBe(1);
      for (const [t, id] of [["customer", c2.id], ["project", p2], ["contact", 联系人2], ["followUp", 沟通2]] as const) expect(await 在(t, id), `${t} 该清`).toBe(0);
      // 附件：隔天以后再跑孤儿清理，文件和行都还在（宿主项目还在回收站里）
      await 清孤儿(defaultClient, 夹, T0, true);
      await 清孤儿(defaultClient, 夹, T0 + 3 * 86400_000, true);
      expect(fs.existsSync(附件文件(附件.id, 夹))).toBe(true);
      expect(await prisma.attachment.count({ where: { id: 附件.id } })).toBe(1);
      // 还原客户：名下齐全
      expect(await 以(管, () => 恢复({ ...管 }, "Customer", 客户甲))).toMatchObject({ ok: true });
      expect(await prisma.customer.count({ where: { id: 客户甲 } })).toBe(1);
      expect(await prisma.contact.count({ where: { id: 联系人 } })).toBe(1);
      expect(await prisma.followUp.count({ where: { id: 沟通 } })).toBe(1);
      expect(await prisma.project.count({ where: { id: { in: [项目甲, 别项目] } } })).toBe(2);
    } finally { fs.rmSync(夹, { recursive: true, force: true }); }
  });
});

describe("⑪b 审后改：回收站列表与清过期同一个判法", () => {
  const 现在 = new Date(T0);
  const 天前 = (n: number) => new Date(T0 - n * 86400_000);
  const 造沟通 = async (customerId: string, 标题: string, 项目?: string) => {
    const id = (await prisma.followUp.create({ data: { customerId, ownerId: 销售.id, type: "CALL", title: 标题, content: "x", status: "已完成", occurredAt: 天前(60) } })).id;
    if (项目) await prisma.followUpProject.create({ data: { followUpId: id, projectId: 项目, node: "生产备货" } });
    return id;
  };
  const 在 = (t: "project" | "customer" | "contact" | "followUp", id: string) => 看已删(() => (prisma[t] as unknown as { count: (a: object) => Promise<number> }).count({ where: { id } }));
  describe("T-1615 发过货或开过票的项目同样留住", () => {
    const 造发货 = (status: string) => prisma.entShipment.create({ data: { projectId: 项目甲, status } });
    const 造票 = (voided = false) => prisma.entProjectInvoice.create({ data: { projectId: 项目甲, amount: 1, currency: "CNY", voidedAt: voided ? 天前(50) : null } });
    const 整户进回收站 = async () => {
      await prisma.project.update({ where: { id: 项目甲 }, data: { deletedAt: 天前(40) } });
      await prisma.customer.update({ where: { id: 客户甲 }, data: { deletedAt: 天前(40) } });
    };

    it.each([["已发货", () => 造发货("已发货")], ["已签收", () => 造发货("已签收")], ["开过票", () => 造票()]] as const)("%s、没到账：30 天后还在、带旗、能恢复，联系人和沟通一起留；手动彻底删除拦", async (_名, 造) => {
      await 造();
      const 联系人 = (await prisma.contact.create({ data: { customerId: 客户甲, name: "编造联系人丙", phone: "13900000043", isPrimary: true } })).id;
      const 沟通 = await 造沟通(客户甲, "编造沟通戊", 项目甲);
      await prisma.contact.update({ where: { id: 联系人 }, data: { deletedAt: 天前(40) } });
      await prisma.followUp.update({ where: { id: 沟通 }, data: { deletedAt: 天前(40) } });
      await 整户进回收站();
      await 清过期(new Date(T0));
      for (const [t, id] of [["contact", 联系人], ["followUp", 沟通], ["project", 项目甲], ["customer", 客户甲]] as const) expect(await 在(t, id), t).toBe(1);
      const 列 = await 以(管, () => 回收站列表({ ...管 }, new Date(T0)));
      expect(列.find((x) => x.id === 客户甲)?.有已确认回款).toBe(true);
      expect(await 以(管, () => 彻底删除({ ...管 }, "Project", 项目甲))).toEqual({ ok: false, error: 有已确认回款话 });
      expect(await 以(管, () => 彻底删除({ ...管 }, "Customer", 客户甲))).toEqual({ ok: false, error: 有已确认回款话 });
      expect(await 以(管, () => 恢复({ ...管 }, "Customer", 客户甲))).toMatchObject({ ok: true });
    });

    it.each([["只有待发货", () => 造发货("已安排")], ["开过票又作废", () => 造票(true)]] as const)("%s：照旧清", async (_名, 造) => {
      await 造();
      await 整户进回收站();
      await 清过期(new Date(T0));
      expect(await 在("project", 项目甲)).toBe(0);
      expect(await 在("customer", 客户甲)).toBe(0);
    });
  });

  it("审后2：留住的客户（含连带的联系人、沟通、项目）过了 30 天仍在列表里、带旗、能恢复", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const 旧 = 天前(40);
    const 联系人 = (await prisma.contact.create({ data: { customerId: 客户甲, name: "编造联系人甲", phone: "13900000041", isPrimary: true } })).id;
    const 沟通 = await 造沟通(客户甲, "编造沟通甲", 项目甲);
    await prisma.project.update({ where: { id: 项目甲 }, data: { deletedAt: 旧 } });
    await prisma.contact.update({ where: { id: 联系人 }, data: { deletedAt: 旧 } });
    await prisma.followUp.update({ where: { id: 沟通 }, data: { deletedAt: 旧 } });
    await prisma.customer.update({ where: { id: 客户甲 }, data: { deletedAt: 旧 } });
    const 列 = await 以(管, () => 回收站列表({ ...管 }, 现在));
    const 客 = 列.find((x) => x.id === 客户甲);
    expect(客?.有已确认回款).toBe(true);
    expect(客?.连带).toEqual({ 联系人: 1, 项目: 1, 沟通记录: 1 });
    expect(await 以(管, () => 恢复({ ...管 }, "Customer", 客户甲))).toMatchObject({ ok: true });
  });
  it("审后2：客户还在、项目留在回收站超过 30 天，项目和挂它的沟通仍在列表里；没有已确认回款的老条目不在", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const 旧 = 天前(40);
    const 沟通 = await 造沟通(客户甲, "编造沟通乙", 项目甲);
    const 没挂 = await 造沟通(客户甲, "编造沟通丙");
    await prisma.project.update({ where: { id: 项目甲 }, data: { deletedAt: 旧 } });
    await prisma.followUp.updateMany({ where: { id: { in: [沟通, 没挂] } }, data: { deletedAt: 旧 } });
    const 列 = await 以(管, () => 回收站列表({ ...管 }, 现在));
    expect(列.find((x) => x.id === 项目甲)?.有已确认回款).toBe(true);
    expect(列.find((x) => x.id === 沟通)?.有已确认回款).toBe(true); // 审后4：挂在留住项目上的沟通旗也带上
    expect(列.find((x) => x.id === 没挂)).toBeUndefined();
  });
  it("审后3：客户有已确认回款、已在回收站但没到 30 天，名下先单独删的联系人 / 沟通 / 项目到期不被真删；列表和清过期同一判法（列表带旗的都不被清）", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const 联系人 = (await prisma.contact.create({ data: { customerId: 客户甲, name: "编造联系人乙", phone: "13900000042", isPrimary: true } })).id;
    const 沟通 = await 造沟通(客户甲, "编造沟通丁");
    const p2 = (await prisma.project.create({ data: { name: "编造订单己", customerId: 客户甲, ownerId: 销售.id, creatorId: 销售.id, phase: "订单", node: "生产备货", amount: 1, currency: "CNY" } })).id;
    await prisma.contact.update({ where: { id: 联系人 }, data: { deletedAt: 天前(40) } });
    await prisma.followUp.update({ where: { id: 沟通 }, data: { deletedAt: 天前(40) } });
    await prisma.project.update({ where: { id: p2 }, data: { deletedAt: 天前(40) } });
    await prisma.customer.update({ where: { id: 客户甲 }, data: { deletedAt: 天前(10) } });
    const 前 = await 以(管, () => 回收站列表({ ...管 }, 现在));
    for (const id of [联系人, 沟通, p2]) expect(前.find((x) => x.id === id)?.有已确认回款, id).toBe(true);
    await 清过期(现在);
    for (const [t, id] of [["contact", 联系人], ["followUp", 沟通], ["project", p2], ["customer", 客户甲]] as const) expect(await 在(t, id), t).toBe(1);
  });
  it("审后5：沟通先单独删、它挂的（有已确认回款的）项目后进回收站还没到 30 天，沟通到期不被真删；没挂项目的照清", async () => {
    const 款 = await 造款(); await 确认(款, "cash");
    const 挂着 = await 造沟通(客户甲, "编造沟通戊", 项目甲);
    const 没挂 = await 造沟通(客户甲, "编造沟通己");
    await prisma.followUp.updateMany({ where: { id: { in: [挂着, 没挂] } }, data: { deletedAt: 天前(31) } });
    await prisma.project.update({ where: { id: 项目甲 }, data: { deletedAt: 天前(10) } });
    const 列 = await 以(管, () => 回收站列表({ ...管 }, 现在));
    expect(列.find((x) => x.id === 挂着)?.有已确认回款).toBe(true);
    await 清过期(现在);
    expect(await 在("followUp", 挂着)).toBe(1);
    expect(await 在("followUp", 没挂)).toBe(0);
  });
});
