import { describe, it, expect } from "vitest";
import { 解析聊天记录, 拼文, 附件清单 } from "@/lib/enterprise/wechat-zip";

const 无附 = new Set<string>();
describe("单条转发的聊天记录（只有「·正文」）", () => {
  it("一行正文：昵称空、时间空，拼文不出「：」开头或 Invalid", () => {
    const 条 = 解析聊天记录("·明天下午三点看样品\n", 无附);
    expect(条).toHaveLength(1);
    expect(条[0]).toMatchObject({ 谁: "", 时间: "", 类: "文字", 文: "明天下午三点看样品" });
    const t = 拼文(条, new Map());
    expect(t).toBe("明天下午三点看样品");
    expect(t).not.toMatch(/^：|Invalid|——/);
  });
  it("正文多行也是一条；BOM、行首「· 」带空格、\\r\\n 都认", () => {
    const 条 = 解析聊天记录("﻿· 第一行\r\n第二行\r\n\r\n第四行\r\n", 无附);
    expect(条).toHaveLength(1);
    expect(条[0].文).toBe("第一行\n第二行\n\n第四行");
  });
  it("附件引用「[图片] 文件名」认成附件，没有昵称时间", () => {
    const 条 = 解析聊天记录("·[图片] 现场.jpg\n", new Set(["现场.jpg"]));
    expect(条[0]).toMatchObject({ 谁: "", 时间: "", 类: "图片", 文件: "现场.jpg" });
    expect(附件清单(条)).toEqual([{ 序号: 0, 类: "图片", 名: "现场.jpg" }]);
    expect(拼文(条, new Map())).toBe("[图片]");
  });
  it("给了收到时间就用收到时间", () => {
    const 条 = 解析聊天记录("·你好\n", 无附, "2000-01-02 03:04");
    expect(拼文(条, new Map())).toBe("—— 2000-01-02 ——\n03:04 你好");
  });
  it("正常多条文件行为不变，开头 BOM 也认", () => {
    const 文 = "﻿·张三\n2000年1月2日 03:04\n你好\n\n· 李四\n2000年1月2日 03:05\n收到\n";
    const 条 = 解析聊天记录(文, 无附);
    expect(条.map((x) => [x.谁, x.时间, x.文])).toEqual([
      ["张三", "2000-01-02 03:04", "你好"],
      ["李四", "2000-01-02 03:05", "收到"],
    ]);
  });
  it("没有「·」开头也没有消息头的文件仍读不出消息", () => {
    expect(解析聊天记录("随便一段文字\n", 无附)).toEqual([]);
  });
});
