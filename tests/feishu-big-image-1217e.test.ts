import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 事件取文字, 过大话, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";
import { 读暂存清单 } from "@/packs/feishu/lib/feishu-attach";
import { 原件留下话, 显示原因 } from "@/lib/enterprise/feishu-raw-note";

// 1217e：单发图没认出字但原件已留下 → 统一一句；10–20 MB 不识图但原图留，超 20 MB 照旧
let 根: string;
beforeEach(() => { 根 = fs.mkdtempSync(path.join(os.tmpdir(), "bigimg-")); });
afterEach(() => fs.rmSync(根, { recursive: true, force: true }));
const MB = 1024 * 1024;
const ID = "inbound67890";
const 图 = (字节: number) => { const b = new Uint8Array(字节); b.set([0x89, 0x50, 0x4e, 0x47]); return b; };
const 事件 = JSON.stringify({ event: { message: { message_id: "om_b1", message_type: "image", content: JSON.stringify({ image_key: "k1" }) } } });
// 假接口按「最大」判过大，和真接口一样
const 接口 = (数据: Uint8Array): 飞书接口 => ({ 取消息: async () => [], 取资源: async (_m, _k, _t, 选) => (选?.最大 !== undefined && 数据.length > 选.最大 ? "过大" : 数据) });
const 环 = (数据: Uint8Array, 识: string | null, 记: { 次: number }) => ({ 接口: 接口(数据), 识图: async () => { 记.次++; return 识; }, 谁: async () => "我", 暂存: { 入站id: ID, 根 } });

describe("单发图没认出字、原件已留下", () => {
  it("原因是统一的新句", async () => {
    const r = await 事件取文字(事件, 环(图(100), null, { 次: 0 }));
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.原因).toBe(原件留下话);
    expect(r.附).toHaveLength(1);
  });
  it("旧行里存着的「图里没认出文字」：有原件时显示成新句，没有原件照旧", () => {
    expect(显示原因("图里没认出文字，请换一张清楚点的截图或直接发文字", true)).toBe(原件留下话);
    expect(显示原因("图里没认出文字，请换一张清楚点的截图或直接发文字", false)).toContain("图里没认出文字");
  });
  it("没取下来（原件没留）仍是旧提示", async () => {
    const 空: 飞书接口 = { 取消息: async () => [], 取资源: async () => null };
    const r = await 事件取文字(事件, { 接口: 空, 识图: async () => null, 谁: async () => "我", 暂存: { 入站id: ID, 根 } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.原因).not.toBe(原件留下话);
  });
});

describe("单发图 10–20 MB", () => {
  it("12 MB：不识图，原图留下，按新句走", async () => {
    const 记 = { 次: 0 };
    const r = await 事件取文字(事件, 环(图(12 * MB), "识出的字", 记));
    expect(记.次).toBe(0);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.原因).toBe(原件留下话);
    expect(r.附).toHaveLength(1);
    expect(r.不支持).toBeFalsy();
    expect(读暂存清单(ID, 根)).toHaveLength(1);
  });
  it("9 MB：照旧识图", async () => {
    const 记 = { 次: 0 };
    const r = await 事件取文字(事件, 环(图(9 * MB), "报价单", 记));
    expect(记.次).toBe(1);
    expect(r.ok && r.text).toBe("报价单");
  });
  it("21 MB：照旧提示过大、原图不留", async () => {
    const 记 = { 次: 0 };
    const r = await 事件取文字(事件, 环(图(21 * MB), "x", 记));
    expect(记.次).toBe(0);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.原因).toBe(过大话);
    expect(r.不支持).toBe(true);
    expect(读暂存清单(ID, 根)).toHaveLength(0);
  });
});

describe("取资源超时由调用处显式传", () => {
  it("单发图 60 秒；富文本内嵌图不传（真接口按 20 秒）", async () => {
    const 记: (number | undefined)[] = [];
    const 接: 飞书接口 = { 取消息: async () => [], 取资源: async (_m, _k, _t, 选) => { 记.push(选?.超时毫秒); return 图(100); } };
    const 环2 = { 接口: 接, 识图: async () => null, 谁: async () => "我", 暂存: { 入站id: ID, 根 } };
    await 事件取文字(事件, 环2);
    expect(记).toEqual([60_000]);
    记.length = 0;
    const 帖 = JSON.stringify({ event: { message: { message_id: "om_p1", message_type: "post", content: JSON.stringify({ title: "", content: [[{ tag: "text", text: "报价" }], [{ tag: "img", image_key: "k9" }]] }) } } });
    await 事件取文字(帖, 环2);
    expect(记).toEqual([undefined]);
  });
});
