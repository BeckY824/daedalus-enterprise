import { describe, it, expect } from "vitest";
import { 挂聊天原文, 原文附件名, type 挂依赖 } from "@/packs/feishu/lib/feishu-attach";

const 造 = (拒: string | null = null, 抛 = false) => {
  const 存们: { name: string; tag: string | null; 字节: Uint8Array }[] = [];
  const 依赖: 挂依赖 = { 认权: async () => 拒, 已有: async () => 0, 存: async (x) => { if (抛) throw new Error("盘满"); 存们.push(x); return { id: "a1" }; } };
  return { 依赖, 存们 };
};
const 基 = { followUpId: "f1", 原文: "客户：多少钱\n我：9.8 万", 正文: "谈了什么：报价", 已挂名们: [] as string[], 已有同名: false };
// P-沟通-21
describe("聊天原文.txt 附件", () => {
  it("有总结：存成「聊天原文.txt」UTF-8", async () => {
    const { 依赖, 存们 } = 造();
    expect(await 挂聊天原文(基, 依赖)).toEqual({ 结果: "挂了" });
    expect(存们[0].name).toBe(原文附件名);
    expect(new TextDecoder().decode(存们[0].字节)).toBe(基.原文);
  });
  it("正文本身就是原文 / 已有同名 / 压缩包已带聊天 txt：不重复存", async () => {
    for (const 改 of [{ 正文: 基.原文 }, { 已有同名: true }, { 已挂名们: ["微信聊天.txt"] }, { 已挂名们: ["聊天记录.txt"] }]) {
      const { 依赖, 存们 } = 造();
      expect(await 挂聊天原文({ ...基, ...改 }, 依赖)).toEqual({ 结果: "不用挂" });
      expect(存们).toHaveLength(0);
    }
  });
  it("别的无关 .txt 在场：聊天原文.txt 仍要挂", async () => {
    for (const 名 of ["报价单.txt", "需求清单.TXT", "notes.txt"]) {
      const { 依赖, 存们 } = 造();
      expect(await 挂聊天原文({ ...基, 已挂名们: [名, "图1.jpg"] }, 依赖)).toEqual({ 结果: "挂了" });
      expect(存们.map((x) => x.name)).toEqual([原文附件名]);
    }
  });
  it("挂失败：返回原因（卡片 / 回执里说），不抛", async () => {
    expect((await 挂聊天原文(基, 造(null, true).依赖)).结果).toBe("没挂");
    expect(await 挂聊天原文(基, 造("没有权限").依赖)).toEqual({ 结果: "没挂", 原因: "没有权限" });
  });
});
