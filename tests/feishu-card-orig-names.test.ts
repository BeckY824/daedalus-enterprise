/** 261-3：「聊天记录.txt」存盘失败时，「聊天原文.txt」仍要挂上（已挂名们只传真正挂成的） */
import { describe, it, expect, beforeEach, afterEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 暂存附件们, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";
import { 初始态, 挂附件并转已写入 } from "@/packs/feishu/lib/feishu-card-flow";

afterAll(() => prisma.$disconnect());
let 根: string;
beforeEach(async () => { await resetDb(); 根 = fs.mkdtempSync(path.join(os.tmpdir(), "orig-")); });
afterEach(() => fs.rmSync(根, { recursive: true, force: true }));

describe("聊天原文.txt 不被没挂成的「聊天记录.txt」吞掉", () => {
  it("聊天记录.txt 存盘失败 → 聊天原文.txt 仍挂上；聊天记录.txt 挂成了 → 不重复挂", async () => {
    for (const 失败 of [true, false]) {
      await resetDb();
      const u = await prisma.user.create({ data: { email: "me", name: "me", title: "销售", role: "SALES", password: "x" } });
      const c = await prisma.customer.create({ data: { name: "QA-客户", phone: "", salesOwnerId: u.id } });
      const f = await prisma.followUp.create({ data: { customerId: c.id, ownerId: u.id, type: "OTHER", title: "微信", content: "谈了什么：报价" } });
      const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `on-${失败}`, senderExternalId: "ou_me", rawContent: "{}", status: "confirmed", followUpId: f.id, draftJson: JSON.stringify({ 文: "客户：多少钱\n我：九万八" }) } });
      const 清 = 暂存附件们(行.id, [{ 类: "文件", 名: "聊天记录.txt", 字节: new TextEncoder().encode("x") }], 根);
      const 存过: string[] = [];
      const d: 挂依赖 = { 认权: async () => null, 已有: async () => 0, 存: async (x) => { if (失败 && x.name === "聊天记录.txt") throw new Error("盘满"); 存过.push(x.name); return { id: `a${存过.length}` }; } };
      const 态 = 初始态({ 模式: "写前确认", 客户名: "甲", 要点: "x", 附: 清.项们.map((p) => ({ 序号: p.序号, 类: p.类, 名: p.名, 识出: null })) });
      await 挂附件并转已写入(行.id, { id: u.id, name: "me" } as never, 态, f.id, null, { 暂存根: 根, 挂依赖: async () => d });
      expect(存过.includes("聊天原文.txt")).toBe(失败);
    }
  });
});
