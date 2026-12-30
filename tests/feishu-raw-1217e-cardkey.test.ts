/**
 * 1217e 第 2 件：10 分钟内给同一位客户写第二份飞书原件，不被当成重复拦下。
 * 卡键 平时只认「谁 + 卡的内容」；从飞书消息写入时再带上消息编号（写入记号 里的 入站id）。
 * 走真实 applyProposal（真库）；占位表在进程内存里，resetDb 清不掉它，所以每条用例换新客户。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import type { Proposal } from "@/lib/agent/proposals";
import { 挂附件们, 开暂存 } from "@/packs/feishu/lib/feishu-attach";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({
  requireUser: async () => ({ id: "tester-id", name: "测试员", email: "t", role: "ADMIN", title: "" }),
}));

import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 写入记号 } from "@/packs/feishu/lib/feishu-write-mark";
import { 卡键of } from "@/packs/feishu/lib/feishu-card-key";

let 客户 = "";
let 序 = 0;
const 刚确认过 = "这张卡刚刚已经确认过了，没有再做一次";

beforeEach(async () => {
  await resetDb();
  await prisma.user.create({ data: { id: "tester-id", email: "t@t", name: "测试员", role: "ADMIN", password: "x" } });
  序++;
  客户 = (await prisma.customer.create({ data: { name: `王小明${序}`, phone: `1390000${String(1000 + 序)}`, salesOwnerId: "tester-id", followStatus: "跟进中" } })).id;
});

async function 出卡(): Promise<Proposal> {
  const { TOOL_MAP } = await import("@/lib/agent/tools");
  const { getBusiness } = await import("@/lib/business");
  const ctx = { userId: "tester-id", userName: "测试员", b: await getBusiness(), recordOffset: 0, proposals: [] as Proposal[], 号: <T,>(p: T) => p };
  await TOOL_MAP.get("propose_followup")!.run({ id: 客户, content: "没读出文字，原件见附件", reason: "r" }, ctx as never);
  return ctx.proposals[0];
}
/** 一条处理中、已发令号的飞书入站行（记入站编号 要认它） */
async function 入站行(令: string): Promise<string> {
  return (await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `ck${++序}`, senderExternalId: "ou_x", rawContent: "{}", status: "processing", draftJson: JSON.stringify({ 文: "", 写令: { 令, 时: 1 } }) } })).id;
}
const 从飞书写 = (入站id: string, 令: string, 卡: Proposal) => 写入记号.run({ 入站id, 用户id: "tester-id", 令 }, () => applyProposal(卡));

describe("卡键", () => {
  it("不是从飞书来的：键和原来一个字不差", () => {
    const 卡 = { kind: "add_followup", customerId: "c1", 现值: { a: 1 } } as unknown as Proposal;
    expect(卡键of("u1", 卡)).toBe(`u1:${JSON.stringify({ ...卡, 现值: undefined })}`);
  });
  it("从飞书来的：带消息编号；换一个人的记号不带", async () => {
    const 卡 = { kind: "add_followup", customerId: "c1" } as unknown as Proposal;
    expect(await 写入记号.run({ 入站id: "in1", 用户id: "u1", 令: "l" }, async () => 卡键of("u1", 卡))).toContain("飞书in1:");
    expect(await 写入记号.run({ 入站id: "in1", 用户id: "u2", 令: "l" }, async () => 卡键of("u1", 卡))).toBe(卡键of("u1", 卡));
  });
});

describe("10 分钟内给同一位客户写两份原件", () => {
  it("两条不同的消息、同一位客户、占位正文一样：都写成，各有各的跟进和附件", async () => {
    const 卡 = await 出卡();
    const 甲 = await 入站行("令甲");
    const 乙 = await 入站行("令乙");
    const 一 = await 从飞书写(甲, "令甲", 卡);
    const 二 = await 从飞书写(乙, "令乙", 卡);
    expect(一.ok, 一.ok ? "" : 一.error).toBe(true);
    expect(二.ok, 二.ok ? "" : 二.error).toBe(true);
    const 跟进们 = await prisma.followUp.findMany({ where: { customerId: 客户 } });
    expect(跟进们).toHaveLength(2);
    // 各挂各的附件
    const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "ck1217e-"));
    const 依赖 = { 认权: async () => null, 已有: async () => 0, 存: async (x: { followUpId: string; name: string }) => ({ id: (await prisma.attachment.create({ data: { followUpId: x.followUpId, name: x.name, mime: "application/octet-stream", size: 1, sha256: "x" } })).id }) };
    for (const [入站, 跟进, 名] of [[甲, 跟进们[0].id, "甲.pdf"], [乙, 跟进们[1].id, "乙.pdf"]] as const) {
      const 写 = 开暂存(入站, 根);
      写.加({ 类: "文件", 名, 字节: new Uint8Array([1]), 单发: true });
      写.收();
      await 挂附件们(跟进, [0], 入站, 依赖, 根);
    }
    expect((await prisma.attachment.findMany({ where: { followUpId: 跟进们[0].id } })).map((a) => a.name)).toEqual(["甲.pdf"]);
    expect((await prisma.attachment.findMany({ where: { followUpId: 跟进们[1].id } })).map((a) => a.name)).toEqual(["乙.pdf"]);
    fs.rmSync(根, { recursive: true, force: true });
  });
  it("同一条消息连点两次：只写一条", async () => {
    const 卡 = await 出卡();
    const 甲 = await 入站行("令甲");
    const 一 = await 从飞书写(甲, "令甲", 卡);
    const 二 = await 从飞书写(甲, "令甲", 卡);
    expect(一.ok).toBe(true);
    expect(二.ok).toBe(false);
    expect(!二.ok && 二.error).toBe(刚确认过);
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(1);
  });
  it("网页上的卡连点两次：照旧拦", async () => {
    const 卡 = await 出卡();
    const 一 = await applyProposal(卡);
    const 二 = await applyProposal(卡);
    expect(一.ok).toBe(true);
    expect(!二.ok && 二.error).toBe(刚确认过);
    expect(await prisma.followUp.count({ where: { customerId: 客户 } })).toBe(1);
  });
});
