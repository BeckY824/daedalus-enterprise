import { describe, it, expect } from "vitest";
import { zipSync, strToU8 } from "fflate";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 事件取文字, 不支持文件话, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";

const 事件 = (名: string) => JSON.stringify({ event: { message: { message_id: "m1", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: 名 }) } } });
const 文 = ["·客户A", "2000年3月5日 09:05", "要40座", "", "·我方", "2000年3月5日 09:06", "[图片] a.jpg"].join("\n");
const 包 = zipSync({ "聊天记录.txt": strToU8(文), "x/a.jpg": new Uint8Array([9]) });
const 接 = (数据: Uint8Array, 记: { 限?: number }): 飞书接口 => ({ 取消息: async () => [], 取资源: async (_m, _k, _t, 限) => { 记.限 = 限?.最大; return 数据; } });
const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "zx-"));
const 环 = (i: 飞书接口, 暂存: { 入站id: string; 根: string } | undefined = { 入站id: "inbound-x1", 根 }) => ({ 接口: i, 识图: async () => "现场图字", 谁: async () => "x", 暂存 });

describe("飞书 file 消息里的微信压缩包", () => {
  it("微信包：取资源上限 50 MB，出文字和结构", async () => {
    const 记: { 限?: number } = {};
    const r = await 事件取文字(事件("聊天.zip"), 环(接(包, 记)));
    expect(记.限).toBe(50 * 1024 * 1024);
    expect(r).toMatchObject({ ok: true });
    if (!r.ok) return;
    expect(r.text).toContain("客户A：要40座");
    expect(r.text).toContain("[图片文字] 现场图字");
    expect(r.微信?.附.map((x) => x.名)).toEqual(["a.jpg"]);
  });
  it("别的 zip 照旧暂不支持；坏包 / 越界给拒收原因", async () => {
    const 记: { 限?: number } = {};
    expect(await 事件取文字(事件("a.zip"), 环(接(zipSync({ "a.txt": strToU8("x") }), 记)))).toMatchObject({ ok: false, 原因: 不支持文件话, 不支持: true });
    expect(await 事件取文字(事件("a.zip"), 环(接(zipSync({ "聊天记录.txt": strToU8(文), "../e": strToU8("x") }), 记)))).toMatchObject({ ok: false, 不支持: true });
  });
  it("非 zip 文件仍 1 MB 上限", async () => {
    const 记: { 限?: number } = {};
    await 事件取文字(事件("a.txt"), 环(接(strToU8("hi"), 记)));
    expect(记.限).toBe(1024 * 1024);
  });

  it("附件逐个解开就落暂存、识图从暂存读：微信结果里不带字节", async () => {
    const r = await 事件取文字(事件("聊天.zip"), 环(接(包, {})));
    if (!r.ok) throw new Error("应取到");
    expect(r.微信?.附).toEqual([{ 序号: 0, 类: "图片", 名: "a.jpg", 识出: "现场图字", 大小: 1 }]);
    expect(JSON.stringify(r.微信)).not.toContain("Uint8Array");
    expect([...fs.readFileSync(path.join(根, "inbound-x1", "0"))]).toEqual([9]);
  });
  it("存盘失败记进 没存（不再只记日志）", async () => {
    const 坏根 = path.join(根, "是个文件");
    fs.writeFileSync(坏根, "x");
    const r = await 事件取文字(事件("聊天.zip"), 环(接(包, {}), { 入站id: "inbound-x2", 根: 坏根 }));
    if (!r.ok) throw new Error("应取到");
    expect(r.微信?.附).toEqual([]);
    expect(r.微信?.没存).toEqual([{ 名: "a.jpg", 原因: "存盘失败" }]);
  });
  it("消息超 5000 条拒收并说明", async () => {
    const 行: string[] = [];
    for (let i = 0; i < 5001; i++) 行.push("·客户A", "2000年3月5日 09:05", "嗯", "");
    const r = await 事件取文字(事件("聊天.zip"), 环(接(zipSync({ "聊天记录.txt": strToU8(行.join("\n")) }), {})));
    expect(r).toMatchObject({ ok: false, 不支持: true });
    if (!r.ok) expect(r.原因).toContain("5000");
  });
  it("txt 超 2 MB 的包走拒收原因", async () => {
    const r = await 事件取文字(事件("聊天.zip"), 环(接(zipSync({ "聊天记录.txt": strToU8("a".repeat(3 * 1024 * 1024)) }), {})));
    expect(r).toMatchObject({ ok: false, 不支持: true });
    if (!r.ok) expect(r.原因).toContain("聊天记录.txt");
  });
});
