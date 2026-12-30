/**
 * 1217e 第 3 件：没读出文字、原件已留下时，页上、卡片、回执说同一个意思；原件没留下的照旧提示重新发；旧行显示时也对、不改库里的数据。
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";

const 开关 = new Map<string, boolean>();
vi.mock("@/lib/capability", async (原) => ({ ...(await 原<object>()), 新功能开着: (k: string) => 开关.get(k) === true }));
vi.mock("@/lib/capability-store", async (原) => ({ ...(await 原<object>()), 读能力开关: (k: string) => 开关.get(k) }));
vi.mock("@/packs/feishu/lib/feishu-events", async (原) => ({ ...(await 原<object>()), 飞书入站能力开着: () => true, 飞书直写开着: () => 开关.get("feishu-inbound") === true }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { 事件取文字, 不支持文件话, 没认出图话, 过大话, 没取下来话, 编码不支持话, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import { 原件留下话, 显示原因 } from "@/lib/enterprise/feishu-raw-note";
import { 回执原件留下话 } from "@/packs/feishu/lib/feishu-receipt-text";
import { 待确认列表 } from "@/packs/feishu/lib/feishu-inbox";
import { 初始态, 存态, 画卡 } from "@/packs/feishu/lib/feishu-card-flow";
import type { SessionUser } from "@/lib/auth";

const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "crm-kept1217e-"));
afterAll(async () => {
  fs.rmSync(根, { recursive: true, force: true });
  await prisma.$disconnect();
});
const ID = "inbound12345";
const 事件 = (类型: string, 内容: object) => JSON.stringify({ event: { message: { message_id: "om_x1", message_type: 类型, content: JSON.stringify(内容) } } });
const 接口 = (资源: Record<string, Uint8Array | "过大" | null>): 飞书接口 => ({ 取消息: async () => [], 取资源: async (_m, key) => 资源[key] ?? null });
const 环 = (资源: Record<string, Uint8Array | "过大" | null>, 有暂存 = true) => ({ 接口: 接口(资源), 识图: async () => null, 谁: async () => "我", ...(有暂存 ? { 暂存: { 入站id: ID, 根 } } : {}) });
const 字节 = new Uint8Array([1, 2, 3, 4]);
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1]);

beforeEach(() => { fs.rmSync(根, { recursive: true, force: true }); fs.mkdirSync(根, { recursive: true }); });

describe("新收到的：原件留下了就说「原件已留下」", () => {
  for (const [说明, 类型, 内容, 资源] of [
    ["pdf", "file", { file_key: "k", file_name: "合同.pdf" }, { k: 字节 }],
    ["视频", "media", { file_key: "k", file_name: "a.mp4" }, { k: 字节 }],
    ["语音", "audio", { file_key: "k" }, { k: 字节 }],
  ] as const) {
    it(`${说明}：原因 = 原件留下话，附件在`, async () => {
      const r = await 事件取文字(事件(类型, 内容), 环(资源));
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.原因).toBe(原件留下话);
      expect(r.附).toHaveLength(1);
      expect(r.原因).not.toContain("复制成文字");
    });
  }
  it("单发图没认出字：原件留下了，也说「原件已留下」（1217e 合列统一）", async () => {
    const r = await 事件取文字(事件("image", { image_key: "k" }), 环({ k: png }));
    expect(!r.ok && r.原因).toBe(原件留下话);
    expect(!r.ok && r.附).toHaveLength(1);
  });
  it("原件没留下的：太大、取不下来、没配暂存都照旧提示重新发", async () => {
    const 大 = await 事件取文字(事件("file", { file_key: "k", file_name: "a.pdf" }), 环({ k: "过大" }));
    expect(!大.ok && 大.原因).toBe(过大话);
    const 没取 = await 事件取文字(事件("file", { file_key: "k", file_name: "a.pdf" }), 环({}));
    expect(!没取.ok && 没取.原因).toBe(没取下来话);
    const 没配 = await 事件取文字(事件("file", { file_key: "k", file_name: "a.pdf" }), 环({ k: 字节 }, false));
    expect(!没配.ok && 没配.原因).toBe(不支持文件话);
    expect(!没配.ok && 没配.附).toBeUndefined();
  });
  it("回执同一个意思", () => {
    expect(回执原件留下话).toContain("没读出文字，原件已留下");
    expect(回执原件留下话).toContain("挑客户写入");
  });
});

describe("旧行显示时换成同一句（不改库）", () => {
  it("显示原因：有原件才换；原件没留下 / 别的原因不动", () => {
    for (const 老 of [不支持文件话, 编码不支持话]) {
      expect(显示原因(老, true)).toBe(原件留下话);
      expect(显示原因(老, false)).toBe(老);
    }
    expect(显示原因(过大话, true)).toBe(过大话);
    expect(显示原因(没认出图话, true)).toBe(原件留下话); // 单发图没认出字那句：有原件也统一成新句
    expect(显示原因(没认出图话, false)).toBe(没认出图话);
    expect(显示原因("请挑一位", true)).toBe("请挑一位");
  });
  it("卡上：旧态（要点里是老提示、有附件）画出来是新句、没有「复制成文字」", () => {
    const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: 不支持文件话, 附: [{ 序号: 0, 类: "文件", 名: "合同.pdf", 识出: null }], 文字条数: 0 });
    const 卡 = JSON.stringify(画卡(态, []));
    expect(卡).toContain(原件留下话);
    expect(卡).not.toContain("复制成文字");
    const 无附 = JSON.stringify(画卡(初始态({ 模式: "选人", 客户名: "", 要点: 不支持文件话, 附: [], 文字条数: 0 }), []));
    expect(无附).toContain("复制成文字");
  });
  it("页上列表：旧行有附件显示新句；库里的草稿一字没动；没附件的旧行照旧", async () => {
    await resetDb();
    开关.set("feishu-inbound", true);
    const u = await prisma.user.create({ data: { email: "me", name: "becky", title: "销售", role: "SALES", password: "x", feishuOpenId: "ou_me" } });
    const 我 = { id: u.id, name: u.name, email: u.email, role: "SALES", title: "", avatar: null } as SessionUser;
    const 草稿 = JSON.stringify({ 文: "", 卡: null, 候选: [], 原因: 不支持文件话 });
    const 有 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "k1", senderExternalId: "ou_me", rawContent: "{}", status: "draft", draftJson: 草稿 } });
    await 存态(有.id, 初始态({ 模式: "选人", 客户名: "", 要点: 不支持文件话, 附: [{ 序号: 0, 类: "文件", 名: "合同.pdf", 识出: null }], 文字条数: 0 }));
    const 前 = (await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 有.id } })).draftJson;
    const 无 = await prisma.inboundCommunicationIngest.create({ data: { channel: "feishu", externalMessageId: "k2", senderExternalId: "ou_me", rawContent: "{}", status: "draft", draftJson: 草稿 } });
    const 列 = await 待确认列表(我);
    expect(列.find((x) => x.id === 有.id)!.原因).toBe(原件留下话);
    expect(列.find((x) => x.id === 无.id)!.原因).toBe(不支持文件话);
    expect((await prisma.inboundCommunicationIngest.findUniqueOrThrow({ where: { id: 有.id } })).draftJson).toBe(前);
    expect(JSON.parse(前 ?? "{}").原因).toBe(不支持文件话);
  });
});
afterEach(() => {});
