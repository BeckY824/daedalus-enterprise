/**
 * T-0761 系统代写的沟通挂项目（E-1514 第 9 条）：录入人自己负责着这位客户唯一的在推项目、客户另有负责人时，
 * 重复咨询走「没有可推的项目负责人」那一支——沟通挂到在推项目上，回给录入人的话、给负责人的通知都要照实说挂到了哪个，
 * 而且收到通知的负责人自己看得到这条沟通。数据是编的；时间都从注入的「现在」往前算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 走重复咨询分支 } from "@/lib/enterprise/repeat-inquiry-v1-run";
import { 跨客户跟进可见条件 } from "@/lib/enterprise/customer-follow-feed";

type 人 = { id: string; name: string };
const 造人 = async (key: string, name: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: "内贸" } });
  return { id: u.id, name };
};
let 负责人: 人, 录入人: 人, 客户: string;
const 建项目 = (name: string, ownerId: string, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name, customerId: 客户, ownerId, creatorId: ownerId, phase: "商机", node: "明确需求", bizLine: "内贸", ...补 } });
const 走 = async () => {
  忘掉企业版范围();
  const r = await 以谁的身份(录入人.id, () => 走重复咨询分支(录入人, 客户, "测试", new Date(), { 渠道: "编的渠道", 原文: "又来问报价" }));
  await 等通知推完();
  忘掉企业版范围();
  return r;
};
const 那条 = () => prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: { contains: "来源：重复咨询" } }, include: { projectNode: true } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  负责人 = await 造人("o", "小甲", "sales");
  录入人 = await 造人("m", "小丙", "sales");
  客户 = (await prisma.customer.create({ data: { name: "编的客户甲", phone: "", salesOwnerId: 负责人.id } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("重复咨询：客户名下只剩录入人自己的在推项目", () => {
  const 负责人看得到 = (id: string) => 以谁的身份(负责人.id, async () => prisma.followUp.count({ where: { AND: [{ id }, (await 跨客户跟进可见条件({ id: 负责人.id, role: "SALES" })) ?? {}] } }));

  it("负责人已进组：沟通挂到那个项目，回给录入人的话和负责人的通知都写明项目名，负责人看得到", async () => {
    const p = await 建项目("编的项目甲", 录入人.id);
    await prisma.projectMember.create({ data: { projectId: p.id, userId: 负责人.id, inviteStatus: "JOINED" } });
    const r = await 走();
    expect(r).toMatchObject({ 走了: "活跃支", 已推: true });
    const f = await 那条();
    expect(f.projectNode?.projectId).toBe(p.id);
    expect(r.提示).toContain("「编的项目甲」");
    const 通知 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 负责人.id, kind: "重复咨询" } });
    expect(通知.title).toContain("「编的项目甲」");
    expect(await 负责人看得到(f.id)).toBe(1);
  });

  it("负责人看不到那个项目：不挂（挂了收到通知的人自己打不开），记在客户上、负责人看得到，话里不露项目名", async () => {
    await 建项目("编的项目甲", 录入人.id);
    const r = await 走();
    const f = await 那条();
    expect(f.ownerId).toBe(负责人.id);
    expect(await 负责人看得到(f.id)).toBe(1);
    expect(f.projectNode).toBeNull();
    const 通知 = await prisma.entNotice.findFirstOrThrow({ where: { userId: 负责人.id, kind: "重复咨询" } });
    expect(`${r.提示}${通知.title}`).not.toContain("编的项目甲");
    expect(r.提示).toContain("负责人在这位客户名下没有在推的项目");
  });

  it("一个在推项目都没有：照旧记在客户上", async () => {
    await 建项目("编的项目甲", 录入人.id, { result: "丢单" });
    const r = await 走();
    expect((await 那条()).projectNode).toBeNull();
    expect(r.提示).toContain("记在客户沟通里");
  });
});
