import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, vi, beforeEach, afterAll, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { zipSync, strToU8 } from "fflate";
import { prisma } from "@/lib/prisma";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/headers", () => ({ cookies: async () => { throw new Error("请求已结束"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({}) }));
const 后 = vi.hoisted(() => ({ 值: {} as Record<string, unknown> }));

import { 处理入站消息, 读草稿, 飞书写前确认键 } from "@/packs/feishu/lib/feishu-direct";
import { 挑客户写入 } from "@/packs/feishu/lib/feishu-inbox";
import { 清回执记录 } from "@/packs/feishu/lib/feishu-receipt";
import { 读卡片态 } from "@/packs/feishu/lib/feishu-card-flow";
import { 直写功能键 } from "@/lib/agent/direct-write";
import type { 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import type { Proposal } from "@/lib/agent/proposals";
import type { ApplyResult } from "@/app/(app)/dashboard/apply";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t1540-"));
const 拆触发 = () => prisma.$executeRawUnsafe("DROP TRIGGER IF EXISTS t1540");
afterAll(async () => {
  await 拆触发();
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9, 9]);
const 包 = zipSync({
  "聊天记录.txt": strToU8(["·路人", "2000年3月5日 09:05", "两家的事一起说", "", "·becky", "2000年3月5日 09:06", "[图片] a.png"].join("\n")),
  "res/a.png": PNG,
});
const 包事件 = JSON.stringify({ event: { message: { message_id: "om_zip", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
const 接: 飞书接口 = { 取消息: async () => [], 取资源: async () => 包 };
const 号我 = "ou_me";
let 我 = "";
let seq = 0;
const 回执们: string[] = [];
const 建客户 = (name: string) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 我 } });
const 行of = (id: string) => prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id } });
const 沟 = (c: { id: string; name: string }, content: string) => ({ id: `f-${c.id}`, kind: "add_followup", customerId: c.id, customerName: c.name, type: "WECHAT", title: "", content, occurredAt: "", reason: "r" }) as unknown as Proposal;
const 内容 = (c: Proposal) => String((c as { content?: string }).content);
const 话 = "这条里还提到另一位客户，那部分没有记";

beforeEach(async () => {
  清回执记录();
  await 拆触发();
  await resetDb();
  开关.clear();
  开关.set("feishu-inbound", true);
  开关.set(直写功能键, true);
  回执们.length = 0;
  我 = (await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: 号我 } })).id;
});
afterEach(() => vi.unstubAllEnvs());

/** 写库失败：除了出错后落的那份草稿，别的落草稿都被库拒掉 */
const 装草稿触发 = () =>
  prisma.$executeRawUnsafe(`CREATE TRIGGER t1540 BEFORE UPDATE ON "InboundCommunicationIngest" WHEN NEW.status = 'draft' AND NEW.draftJson NOT LIKE '%处理出错%' BEGIN SELECT RAISE(ABORT, 'boom'); END`);
const 装跟进触发 = () => prisma.$executeRawUnsafe(`CREATE TRIGGER t1540 BEFORE INSERT ON "FollowUp" BEGIN SELECT RAISE(ABORT, 'boom'); END`);

async function 进来(卡们: Proposal[], 定?: { id: string; name: string }) {
  const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `t${++seq}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
  await 处理入站消息(行.id, {
    接口: 接, 识图: async () => null, 总结: async () => null, 出卡: async () => ({ 卡们 }),
    ...(定 ? { 定客户: async () => ({ 种: "唯一" as const, 客户id: 定.id, 客户名: 定.name, 闸料: { 命中名: [定.name], 我方昵称们: [] } }) } : {}),
    写卡: async (_我: unknown, c: Proposal): Promise<ApplyResult> => {
      await prisma.followUp.create({ data: { customerId: (c as { customerId: string }).customerId, ownerId: 我, type: "WECHAT", title: "", content: "x" } });
      throw new Error("不该走到");
    },
    回执发: async (_o: string, m: { 正文: string }) => void 回执们.push(m.正文),
    卡: { 暂存根: 根, 不发卡: true },
  } as never);
  await 拆触发();
  return 行.id;
}
async function 挑(id: string, 客户id: string, 坏 = false) {
  const 写们: Proposal[] = [];
  const r = await 挑客户写入({ id: 我, name: "becky", role: "SALES" } as never, id, 客户id, async (c) => {
    if (坏) throw new Error("写库失败");
    写们.push(c);
    return { ok: true, message: "已记", 撤销: { kind: "add_followup", customerId: 客户id, id: "fu_1" } } as ApplyResult;
  });
  return { r: r as { ok: boolean; message?: string }, 写们 };
}
const 三位 = async () => [await 建客户("编造公司甲"), await 建客户("编造公司乙"), await 建客户("编造公司丙")] as const;

describe("T-1540 出错落草稿后重挑", () => {
  it("两位、落待挑时写库报错：只记挑的那位，附件还在", async () => {
    const [甲, 乙] = await 三位();
    await 装草稿触发();
    const id = await 进来([沟(甲, "甲谈报价"), 沟(乙, "乙要样品")]);
    expect(读草稿((await 行of(id)).draftJson)!.原因).toContain("处理出错");
    expect(读卡片态((await 行of(id)).draftJson)!.附).toHaveLength(1);
    const { r, 写们 } = await 挑(id, 乙.id);
    expect(写们.map(内容)).toEqual(["乙要样品"]);
    expect(r.message).toContain(话);
  });
  it("两位、系统定了甲、写跟进时库报错：重挑甲只记甲；先又出错一次记号还在", async () => {
    const [甲, 乙] = await 三位();
    await 装跟进触发();
    const id = await 进来([沟(甲, "甲谈报价"), 沟(乙, "乙要样品")], 甲);
    expect(读草稿((await 行of(id)).draftJson)!.原因).toContain("处理出错");
    expect(读卡片态((await 行of(id)).draftJson)!.附).toHaveLength(1);
    await expect(挑(id, 甲.id, true)).rejects.toThrow("写库失败");
    const { r, 写们 } = await 挑(id, 甲.id);
    expect(写们.map(内容)).toEqual(["甲谈报价"]);
    expect(r.message).toContain(话);
  });
  it("两位、系统定了第三位、写跟进时库报错：重挑第三位只记要点，不记整段", async () => {
    const [甲, 乙, 丙] = await 三位();
    await 装跟进触发();
    const id = await 进来([沟(甲, "甲谈报价"), 沟(乙, "乙要样品")], 丙);
    expect(读草稿((await 行of(id)).draftJson)!.原因).toContain("处理出错");
    const { 写们 } = await 挑(id, 丙.id);
    expect(写们).toHaveLength(1);
    expect(内容(写们[0])).not.toContain("两家的事一起说");
  });
  it("挑第三位：照没出错时（整段），不说另一位", async () => {
    const [甲, 乙, 丙] = await 三位();
    await 装草稿触发();
    const id = await 进来([沟(甲, "甲谈报价"), 沟(乙, "乙要样品")]);
    const { r, 写们 } = await 挑(id, 丙.id);
    expect(内容(写们[0])).toContain("两家的事一起说");
    expect(r.message).not.toContain(话);
  });
  it("只有一位：照旧记整段", async () => {
    const [甲] = await 三位();
    await 装草稿触发();
    const id = await 进来([沟(甲, "甲谈报价")]);
    const { r, 写们 } = await 挑(id, 甲.id);
    expect(内容(写们[0])).toContain("两家的事一起说");
    expect(r.message).not.toContain(话);
  });
  it("已被别的一次接走：不覆盖别人的草稿", async () => {
    const [甲, 乙] = await 三位();
    开关.set(飞书写前确认键, false);
    const 别人的 = JSON.stringify({ 文: "别人写的", 卡: null, 候选: [], 原因: "别人" });
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1540 BEFORE INSERT ON "FollowUp" BEGIN SELECT RAISE(ABORT, 'boom'); END`);
    const 行 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: `t${++seq}`, senderExternalId: 号我, rawContent: 包事件, status: "pending" } });
    await 处理入站消息(行.id, {
      接口: 接, 识图: async () => null, 总结: async () => null, 出卡: async () => ({ 卡们: [沟(甲, "甲谈报价"), 沟(乙, "乙要样品")] }),
      定客户: async () => ({ 种: "唯一" as const, 客户id: 甲.id, 客户名: 甲.name, 闸料: { 命中名: [甲.name], 我方昵称们: [] } }),
      写卡: async () => {
        await prisma.inboundCommunicationIngest.update({ where: { id: 行.id }, data: { draftJson: 别人的 } });
        throw new Error("写库失败");
      },
      回执发: async () => {}, 卡: { 暂存根: 根, 不发卡: true },
    } as never);
    expect((await 行of(行.id)).draftJson).toBe(别人的);
  });
});
