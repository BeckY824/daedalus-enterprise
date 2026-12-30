/** T-0389 复审后修：取微信包解到一半报「太大」返回前，清掉这条已落的暂存 */
import { describe, it, expect, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const 文 = ["·客户A", "2000年3月5日 09:05", "要40座", "", "·我方", "2000年3月5日 09:06", "[图片] a.jpg", "", "·我方", "2000年3月5日 09:07", "[图片] b.jpg"].join("\n");
vi.mock("@/lib/enterprise/wechat-zip", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/wechat-zip")>();
  return {
    ...真,
    开微信压缩包: () => ({
      ok: true,
      文,
      名们: new Set(["a.jpg", "b.jpg"]),
      取: (名: string) => { if (名.endsWith("b.jpg")) throw new Error("压缩包解开后太大，暂不支持"); return new Uint8Array([1]); },
    }),
  };
});
import { 事件取文字, type 飞书接口 } from "@/packs/feishu/lib/feishu-extract";

describe("取微信包 太大", () => {
  it("第二个附件报太大：返回不支持，暂存目录不留", async () => {
    const 根 = fs.mkdtempSync(path.join(os.tmpdir(), "zx-big-"));
    const 接: 飞书接口 = { 取消息: async () => [], 取资源: async () => new Uint8Array([1]) };
    const 事件 = JSON.stringify({ event: { message: { message_id: "m1", message_type: "file", content: JSON.stringify({ file_key: "k", file_name: "聊天.zip" }) } } });
    const r = await 事件取文字(事件, { 接口: 接, 识图: async () => "x", 谁: async () => "x", 暂存: { 入站id: "inbound-big1", 根 } });
    expect(r).toMatchObject({ ok: false, 不支持: true });
    expect(fs.existsSync(path.join(根, "inbound-big1"))).toBe(false);
    fs.rmSync(根, { recursive: true, force: true });
  });
});
