/** T-1899：首页聊天记沟通，客户两个在推项目、原话没点名时模型填的项目不用 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { TOOL_MAP } from "@/lib/agent/tools";
import { getBusiness } from "@/lib/business";

let 销售: string, 客户: string, 甲: string;
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  销售 = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 销售, bizRole: "sales" } });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 销售 } })).id;
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  const 建 = (name: string) => prisma.project.create({ data: { name, customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "商机", node: "明确需求" } });
  甲 = (await 建("灌装线改造")).id;
  await 建("码垛机新购");
});

async function 出卡(问题: string, 补: Record<string, unknown> = {}) {
  const proposals: { projectId?: string }[] = [];
  const ctx = { userId: 销售, userName: "小王", b: await getBusiness(), 网页: true, 问题, recordOffset: 0, proposals, ...补 };
  await TOOL_MAP.get("propose_followup")!.run({ id: 客户, type: "电话沟通", content: "聊了报价", reason: "r", projectId: 甲 }, ctx as never);
  expect(proposals).toHaveLength(1);
  return proposals[0].projectId;
}

describe("两个在推项目", () => {
  it("原话没点名：模型填的不用，让人选", async () => {
    expect(await 出卡("记一下，刚和客户甲聊了报价")).toBeUndefined();
  });
  it("原话点了项目名：照用", async () => {
    expect(await 出卡("记一下，灌装线改造聊了报价")).toBe(甲);
  });
  it("没说全名都让人选：说简称、上一句说过、平常话撞上开头几个字、别家的同名叫法", async () => {
    const 前 = ["灌装线改造今天聊了报价"];
    for (const 句 of ["记一下", "好的，记一下", "给客户甲记一下", "码垛那个项目也聊了报价，记一下"]) expect(await 出卡(句, { 前问: 前 })).toBeUndefined();
    for (const 句 of ["灌装线那个项目记一下聊了报价", "客户乙的灌装线今天报了价，客户甲也聊了报价，都记一下"]) expect(await 出卡(句)).toBeUndefined();
  });
  it("一句里点了两个、点的是另一个：让人选", async () => {
    expect(await 出卡("灌装线改造和码垛机新购都聊了报价")).toBeUndefined();
    expect(await 出卡("码垛机新购记一下")).toBeUndefined();
  });
  it("带着页面问的不动", async () => {
    expect(await 出卡("记一下聊了报价", { 带页面: true })).toBe(甲);
  });
});
