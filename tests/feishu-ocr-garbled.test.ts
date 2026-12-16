import { describe, it, expect } from "vitest";
import { 像乱码, 去乱码, 图没读出话 } from "@/lib/enterprise/ocr-garbled";
import { 解析聊天记录, 拼文, 识别图片们 } from "@/lib/enterprise/wechat-zip";

const 乱码们 = ["| ~ ' . ` , ; ^ _", "��� 丨 �", "||||||||||", "l ì ' ` . , — ~ _ ^ |", "。。。。。。。。", "、 ，  。 ； 丨 ︱ 〃 ˙"];
const 真话们 = ["1,111.11", "11,111.00", "111,111.11 元", "图上是一张手写的场地尺寸：长 8 米，宽 6 米，层高 3.2 米", "OK", "报价 9.8 万含安装", "Delivery by autumn, USD 12,000 FOB", "沧澜示例集团 周三下午三点"];

describe("图片识字乱码不进要点（T-0488 第 5 条）", () => {
  it("乱码判为乱码，真文字不误杀", () => {
    for (const t of 乱码们) expect(像乱码(t), t).toBe(true);
    for (const t of 真话们) expect(像乱码(t), t).toBe(false);
    expect(像乱码("")).toBe(true);
    expect(像乱码(null)).toBe(true);
  });
  it("去乱码：乱码得 null，真文字原样（去首尾空白）", () => {
    expect(去乱码(" | ~ ' . ` , ; ^ _ ")).toBeNull();
    expect(去乱码(" 长 8 米 ")).toBe("长 8 米");
  });
  it("识别图片们：识图给乱码 = null；拼文写「图片没读出文字」，乱码不出现在给 AI 的文字里", async () => {
    const 条 = 解析聊天记录("·客户甲\n2000年3月5日 09:05\n看下这张图\n\n·becky\n2000年3月5日 09:06\n[图片] a.png\n\n·becky\n2000年3月5日 09:07\n[图片] b.png\n", new Set(["a.png", "b.png"]));
    const 附 = new Map([["a.png", new Uint8Array([1])], ["b.png", new Uint8Array([2])]]);
    const 图字 = await 识别图片们(条, 附, async (b) => (b[0] === 1 ? "| ~ ' . ` , ; ^ _" : "场地长 8 米，宽 6 米"));
    expect(图字.get("a.png")).toBeNull();
    expect(图字.get("b.png")).toBe("场地长 8 米，宽 6 米");
    const 文 = 拼文(条, 图字);
    expect(文).toContain(`[图片] ${图没读出话}`);
    expect(文).toContain("[图片文字] 场地长 8 米，宽 6 米");
    expect(文).not.toContain("^ _");
  });
});
