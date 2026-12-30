import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 事件取文字, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import { 读暂存清单, 读暂存字节, 挂附件们, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";
import { 原件留下话 } from "@/lib/enterprise/feishu-raw-note";
import { 初始态, 画卡, 收到话, 挂附件并转已写入 } from "@/packs/feishu/lib/feishu-card-flow";

// 221：单发的图 / 文件 / 视频 / 语音、富文本夹图——原件走压缩包同一套暂存，识不出字也留
let 根: string;
beforeEach(() => { 根 = fs.mkdtempSync(path.join(os.tmpdir(), "single-")); });
afterEach(() => fs.rmSync(根, { recursive: true, force: true }));
const ID = "inbound12345";
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
const 事件 = (类型: string, 内容: object) => JSON.stringify({ event: { message: { message_id: "om_x1", message_type: 类型, content: JSON.stringify(内容) } } });
const 接口 = (资源: Record<string, Uint8Array | "过大" | null>): 飞书接口 => ({ 取消息: async () => [], 取资源: async (_m, key) => 资源[key] ?? null });
const 环 = (资源: Record<string, Uint8Array | "过大" | null>, 识: string | null) => ({ 接口: 接口(资源), 识图: async () => 识, 谁: async () => "我", 暂存: { 入站id: ID, 根 } });
const 依赖 = (): 挂依赖 & { 存过: string[] } => { const 存过: string[] = []; return { 存过, 认权: async () => null, 已有: async () => 0, 存: async (x) => { 存过.push(x.name); return { id: `a${存过.length}` }; } }; };

describe("单发图片留原件", () => {
  it("识出字：文字照旧、原图落暂存、能挂上", async () => {
    const r = await 事件取文字(事件("image", { image_key: "k1" }), 环({ k1: png }, "报价单 3 万"));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.text).toBe("报价单 3 万");
    expect(r.单发附).toHaveLength(1);
    expect(r.单发附![0]).toMatchObject({ 类: "图片", 名: "图片.png", 识出: "报价单 3 万" });
    expect(Array.from(读暂存字节(ID, 0, 根)!)).toEqual(Array.from(png));
    const d = 依赖();
    const 挂 = await 挂附件们("fu1", [0], ID, d, 根);
    expect(挂.存了).toHaveLength(1);
    expect(d.存过).toEqual(["图片.png"]);
  });
  it("识不出字：ok:false 但原图也留（附 + 原因）", async () => {
    const r = await 事件取文字(事件("image", { image_key: "k1" }), 环({ k1: png }, null));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.原因).toBe(原件留下话);
    expect(r.附).toHaveLength(1);
    expect(读暂存清单(ID, 根)).toHaveLength(1);
  });
  it("没配暂存（旧调用方）：文字照旧、不落盘", async () => {
    const r = await 事件取文字(事件("image", { image_key: "k1" }), { ...环({ k1: png }, "字"), 暂存: undefined });
    expect(r.ok && r.单发附).toBeFalsy();
    expect(fs.readdirSync(根)).toEqual([]);
  });
  it("重复处理同一入站：暂存只有一份", async () => {
    await 事件取文字(事件("image", { image_key: "k1" }), 环({ k1: png }, "字"));
    await 事件取文字(事件("image", { image_key: "k1" }), 环({ k1: png }, "字"));
    expect(读暂存清单(ID, 根)).toHaveLength(1);
  });
  it("合并转发里的子图不留（只留单发）", async () => {
    // 子图走 单条取字 且带额度：不进暂存
    const 全 = [{ id: "om_main", 类型: "merge_forward", 内容: "{}", 发送人: "a", 上级: null }, { id: "om_c", 类型: "image", 内容: JSON.stringify({ image_key: "k1" }), 发送人: "a", 上级: "om_main" }];
    const 接 = { ...接口({ k1: png }), 取消息: async () => 全 };
    const r = await 事件取文字(JSON.stringify({ event: { message: { message_id: "om_main", message_type: "merge_forward", content: "{}" } } }), { ...环({}, "字"), 接口: 接 });
    expect(r.ok).toBe(true);
    expect(fs.readdirSync(根)).toEqual([]);
  });
});

describe("单发的文件 / 视频 / 语音 / 富文本夹图", () => {
  it("pdf：标不支持，但原文件留着", async () => {
    const r = await 事件取文字(事件("file", { file_key: "f1", file_name: "合同.pdf" }), 环({ f1: new Uint8Array([37, 80, 68, 70]) }, null));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.不支持).toBe(true);
    expect(r.附?.[0]).toMatchObject({ 类: "文件", 名: "合同.pdf" });
  });
  it("txt：取字照旧，原件也留", async () => {
    const r = await 事件取文字(事件("file", { file_key: "f1", file_name: "a.txt" }), 环({ f1: new TextEncoder().encode("你好") }, null));
    expect(r.ok && r.text).toBe("你好");
    expect(r.ok && r.单发附?.[0].名).toBe("a.txt");
  });
  it("视频、语音：原件留着", async () => {
    const v = await 事件取文字(事件("media", { file_key: "m1", file_name: "a.mp4" }), 环({ m1: new Uint8Array([0, 0, 0, 24]) }, null));
    expect(!v.ok && v.附?.[0]).toMatchObject({ 类: "视频", 名: "a.mp4" });
    const a = await 事件取文字(事件("audio", { file_key: "m1" }), 环({ m1: new Uint8Array([1, 2]) }, null));
    expect(!a.ok && a.附?.length).toBe(1);
  });
  it("过大的文件：不留、说过大", async () => {
    const r = await 事件取文字(事件("file", { file_key: "f1", file_name: "a.pdf" }), 环({ f1: "过大" }, null));
    expect(!r.ok && r.原因).toContain("过大");
    expect(fs.readdirSync(根)).toEqual([]);
  });
  it("富文本夹两张图：文字照旧，两张原图都留；一张取不下来写进没存", async () => {
    const 内容 = { zh_cn: { title: "", content: [[{ tag: "text", text: "看这个" }], [{ tag: "img", image_key: "i1" }, { tag: "img", image_key: "i2" }]] } };
    const r = await 事件取文字(事件("post", 内容), 环({ i1: png, i2: null }, null));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.单发附).toHaveLength(1);
    expect(r.没存?.[0].原因).toContain("没能从飞书取下来");
  });
});

describe("卡片：文案数图、重复挂不挂两份", () => {
  it("只有图没有字：收到话不写「0 条聊天文字」", () => {
    const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "图里没认出文字", 附: [{ 序号: 0, 类: "图片", 名: "图片.png", 识出: null }], 文字条数: 0 });
    expect(收到话(态)).toBe("收到：1 个附件");
    expect(JSON.stringify(画卡(态, ["甲"]))).toContain("收到：1 个附件");
  });
  it("文字 1 条 + 图：两样都数进去", () => {
    const 态 = 初始态({ 模式: "选人", 客户名: "", 要点: "x", 附: [{ 序号: 0, 类: "图片", 名: "图片.png", 识出: null }] });
    expect(收到话(态)).toBe("收到：1 条聊天文字、1 个附件");
  });
  it("挂两次只存一份", async () => {
    const 来 = await 事件取文字(事件("image", { image_key: "k1" }), 环({ k1: png }, "字"));
    expect(来.ok).toBe(true);
    if (!来.ok) return;
    const 态 = 初始态({ 模式: "写前确认", 客户名: "甲", 要点: "x", 附: 来.单发附! });
    const d = 依赖();
    const 我 = { id: "u1", name: "我" } as never;
    const 一 = await 挂附件并转已写入(ID, 我, 态, "fu1", null, { 暂存根: 根, 挂依赖: async () => d });
    expect(一.附[0].附件id).toBe("a1");
    // 再来一次（连点 / 重复投递）：用已挂过的态
    const 二 = await 挂附件并转已写入(ID, 我, 一, "fu1", null, { 暂存根: 根, 挂依赖: async () => d });
    expect(d.存过).toHaveLength(1);
    expect(二.附[0].附件id).toBe("a1");
  });
});

describe("上线前的旧单发消息：按消息 id 补取原件", () => {
  const 原 = (类型: string, 内容: object) => 事件(类型, 内容);
  it("还能下载：补取落暂存", async () => {
    const { 补取单发原件 } = await import("@/packs/feishu/lib/feishu-extract");
    const r = await 补取单发原件(原("image", { image_key: "k1" }), 环({ k1: png }, null));
    expect(r?.附).toHaveLength(1);
    expect(r?.没存).toEqual([]);
    expect(读暂存清单(ID, 根)).toHaveLength(1);
  });
  it("飞书取不到：不假装有，写明「原图没有留下」", async () => {
    const { 补取单发原件, 旧原件没留话 } = await import("@/packs/feishu/lib/feishu-extract");
    const r = await 补取单发原件(原("image", { image_key: "k1" }), 环({}, null));
    expect(r?.附).toEqual([]);
    expect(r?.没存[0].原因).toBe(旧原件没留话);
    expect(旧原件没留话).toContain("原图没有留下");
    expect(读暂存清单(ID, 根)).toEqual([]);
  });
  it("纯文字消息：不用补（回 null）", async () => {
    const { 补取单发原件 } = await import("@/packs/feishu/lib/feishu-extract");
    expect(await 补取单发原件(原("text", { text: "hi" }), 环({}, null))).toBeNull();
  });
});
