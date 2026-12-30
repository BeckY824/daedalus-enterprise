/** T-1361 包3：带卡号的 AI 建客户卡只落一次库；建成了、分配没成的再点只补分配 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" }, 分配坏: 0 }));
vi.mock("@/lib/attachment-upload", () => ({ 传附件: async () => ({ ok: false, error: "网络断了" }), 预备附件: () => {} }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/project/after-create-assign", async (原) => {
  const m = await 原<typeof import("@/lib/project/after-create-assign")>();
  return { ...m, 建好再分: (...a: Parameters<typeof m.建好再分>) => { if (mocks.分配坏-- > 0) throw new Error("分配这步断了"); return m.建好再分(...a); } };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 规则 } from "@/lib/enterprise/rules";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 记下名片原图 } from "@/lib/card-scan/originals";
import { 存名片原图 } from "@/components/proposal-attach-upload";

type 人 = { id: string; name: string };
let 老板: 人, 市场: 人, 乙: 人, 丙: 人;
async function 造人(email: string, name: string): Promise<人> {
  const u = await prisma.user.create({ data: { email, name, title: "", role: "SALES", password: "x" } });
  return { id: u.id, name: u.name };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; };
const 卡 = (补: Record<string, unknown> = {}) => ({
  id: "p1", kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试",
  name: "星河电子", contact: "周经理", phone: "13800000001", source: "展会", status: "待跟进", remark: "",
  业务线: "内贸", 节点: "潜客培育", 分配方式: 4, ...补,
});
const 数 = async () => [await prisma.customer.count(), await prisma.project.count()];
const 话 = (r: { ok: boolean; message?: string; error?: string }) => (r.ok ? r.message! : r.error!);

beforeEach(async () => {
  mocks.分配坏 = 0;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  老板 = await 造人("boss", "老板");
  市场 = await 造人("mkt", "市场");
  乙 = await 造人("yi", "乙");
  丙 = await 造人("bing", "丙");
  await prisma.entMember.createMany({
    data: [
      { userId: 老板.id, bizRole: "director" },
      { userId: 市场.id, bizRole: "marketing_mgr" },
      { userId: 乙.id, bizRole: "sales", line: "内贸" },
      { userId: 丙.id, bizRole: "sales", line: "外贸" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting(规则.线索分配.key, true);
  // 老板不参与自动分配：内贸只剩乙一个人
  await setSetting(自动分配不参与key, { [老板.id]: "禁止" });
  await prisma.channel.create({ data: { name: "展会", channelOwnerId: 老板.id } });
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("AI 建客户卡只落一次库", () => {
  it("连点两下、改了名字再点都只有一位；回到已建的那位；删了回「后来改动了」", async () => {
    当(乙);
    const 号 = { 卡号: "c1" };
    const [a, b] = await Promise.all([applyProposal(卡() as never, 号), applyProposal(卡() as never, 号)]);
    expect([a.ok, b.ok]).toEqual([true, true]);
    const 改 = await applyProposal(卡({ name: "星河电子科技" }) as never, 号);
    expect(话(改)).toContain("已经记过了");
    const p = await prisma.project.findFirstOrThrow();
    expect(改.ok && 改.项目).toBe(p.id);
    expect(await 数()).toEqual([1, 1]);
    await prisma.project.update({ where: { id: p.id }, data: { pooledAt: new Date() } });
    expect(话(await applyProposal(卡() as never, 号))).toBe("这条记过，后来改动了");
    await prisma.project.update({ where: { id: p.id }, data: { pooledAt: null } });
    await prisma.customer.update({ where: { id: p.customerId }, data: { deletedAt: new Date() } });
    expect(话(await applyProposal(卡() as never, 号))).toBe("这条记过，后来改动了");
    expect(await prisma.project.count()).toBe(1);
  });

  it("缺必填被拦不留记号，改好能再点", async () => {
    当(乙);
    const 号 = { 卡号: "c2" };
    expect((await applyProposal(卡({ 业务线: undefined, source: "" }) as never, 号)).ok).toBe(false);
    expect(await prisma.entAiCardOnce.count()).toBe(0);
    expect((await applyProposal(卡() as never, 号)).ok).toBe(true);
    expect(await 数()).toEqual([1, 1]);
  });

  it("记到已有客户上：连点只多一个项目", async () => {
    当(乙);
    const c = await prisma.customer.create({ data: { name: "星河电子", phone: "13900000009", salesOwnerId: 乙.id, contacts: { create: { name: "周经理", isPrimary: true } } } });
    const 选 = { 卡号: "c3", 记到客户: c.id };
    const 一 = await applyProposal(卡() as never, 选);
    expect(一.ok ? "" : 一.error).toBe("");
    expect(话(await applyProposal(卡() as never, 选))).toBe("已记下");
    expect(await 数()).toEqual([1, 1]);
  });

  it("建成了、分配没成：再点只补分配，不多建", async () => {
    当(市场);
    const 号 = { 卡号: "c4" };
    mocks.分配坏 = 2; // 第一下分配断了、紧接着认记号补的那次也断了
    expect(话(await applyProposal(卡({ 分配方式: 1 }) as never, 号))).toContain("分配没做成");
    expect((await prisma.project.findFirstOrThrow()).ownerId).toBe(市场.id);
    const 再 = await applyProposal(卡({ 分配方式: 1 }) as never, 号);
    expect(话(再)).toContain("已记下");
    expect((await prisma.project.findFirstOrThrow()).ownerId).toBe(乙.id);
    expect(再.ok && 再.项目).toBeUndefined(); // 分走了不给链接
    expect(话(await applyProposal(卡({ 分配方式: 1 }) as never, 号))).toBe("已记下");
    expect(await 数()).toEqual([1, 1]);
  });

  it("回包丢了再点：带回和第一次相同的附件去处，项目仍一个（T-1369）", async () => {
    当(乙);
    const 号 = { 卡号: "c6" };
    const 一 = await applyProposal(卡() as never, 号);
    const 再 = await applyProposal(卡() as never, 号);
    const 联 = await prisma.contact.findFirstOrThrow({ where: { isPrimary: true } });
    expect(一.ok && 一.附件去处).toEqual({ contactId: 联.id });
    expect(再.ok && 再.附件去处).toEqual({ contactId: 联.id });
    expect(await 数()).toEqual([1, 1]);
  });

  it("回包丢了再点、补传又失败：卡上提示名片照片没存上（T-1369）", async () => {
    当(乙);
    const 号 = { 卡号: "c7" };
    记下名片原图("p1", [new File(["x"], "a.jpg", { type: "image/jpeg" })]);
    await applyProposal(卡() as never, 号); // 这次的回包丢了，页面没拿到
    const 再 = await applyProposal(卡() as never, 号);
    const 错: string[] = [];
    if (再.ok && 再.附件去处) await 存名片原图("p1", 再.附件去处, (话) => 错.push(话), () => {});
    expect(错.join()).toContain("没存上");
  });

  it("正常一次成功：照常建一位客户一个项目，回话不带「已记过」（T-1369）", async () => {
    当(乙);
    const 一 = await applyProposal(卡() as never, { 卡号: "c8" });
    expect(话(一)).not.toContain("已记");
    expect(一.ok && 一.附件去处).toEqual({ contactId: (await prisma.contact.findFirstOrThrow()).id });
    expect(await 数()).toEqual([1, 1]);
  });

  it("隔天再点旧卡：不多建，照样带回附件去处（T-1369）", async () => {
    当(乙);
    const 号 = { 卡号: "c9" };
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      const 一 = await applyProposal(卡() as never, 号);
      vi.setSystemTime(Date.now() + 26 * 3600_000);
      const 再 = await applyProposal(卡() as never, 号);
      expect(话(再)).toBe("已记下");
      expect(再.ok && 再.附件去处).toEqual(一.ok && 一.附件去处);
      expect(再.ok && 再.附件去处).toBeDefined();
      expect(await 数()).toEqual([1, 1]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("非项目模式建线索：连点只有一条；不带卡号照旧", async () => {
    vi.unstubAllEnvs();
    忘掉企业版范围();
    await setSetting("business", { projectMode: false });
    invalidateSettingsCache();
    当(乙);
    const 号 = { 卡号: "c5" };
    expect((await applyProposal(卡() as never, 号)).ok).toBe(true);
    expect(话(await applyProposal(卡({ name: "别的名" }) as never, 号))).toContain("已经记过了");
    expect(await prisma.lead.count()).toBe(1);
    await prisma.lead.deleteMany();
    expect(话(await applyProposal(卡() as never, 号))).toBe("这条记过，后来改动了");
    expect((await applyProposal(卡({ name: "别的名" }) as never)).ok).toBe(true);
    expect(await prisma.lead.count()).toBe(1);
  });
});
