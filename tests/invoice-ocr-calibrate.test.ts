/** 发票识别样票校准脚本（scripts/invoice-ocr-calibrate.ts）：用自编票跑一遍，输出里只有「第几张、哪一格、对错」，没有票面内容和文件名。 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { 校准 } from "../scripts/invoice-ocr-calibrate";

const 号 = "25117000000012345678";
const 框 = (text: string, y: number) => ({ text, poly: [[10, y], [600, y], [600, y + 20], [10, y + 20]] });
const 票 = [
  框(`发票号码：${号}`, 10),
  框("开票日期：2000年03月08日", 50),
  框("名称：测试自编购方甲单位", 90),
  框("价税合计（大写）壹佰零陆圆整 （小写）¥106.00", 130),
];
const 图 = (n: number) => new Uint8Array([0xff, 0xd8, 0xff, n, 0, 0, 0, 0, 0, 0, 0, 0]);

function 备(正确: unknown) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "inv-cal-"));
  fs.writeFileSync(path.join(d, "甲单位专票.jpg"), 图(1));
  fs.writeFileSync(path.join(d, "乙单位照片.jpg"), 图(2));
  const f = path.join(d, "正确值.json");
  if (正确 !== undefined) fs.writeFileSync(f, typeof 正确 === "string" ? 正确 : JSON.stringify(正确));
  return { d, f };
}
/** 第一个字节标记 2 的那张什么都认不出 */
const 依赖 = { 认图: async (b: Uint8Array) => (b[3] === 1 ? 票 : []) };
const 不许出现 = [号, "106", "2000", "测试自编", "甲单位", "乙单位"];

describe("样票校准脚本", () => {
  it("逐格给 对 / 空 / 错 和合计，不带票面内容和文件名", async () => {
    // 文件按名字排序：乙 在前（认不出），甲 在后
    const { d, f } = 备({
      "甲单位专票.jpg": { 发票号码: 号, 开票日期: "2000-03-08", 金额: 100, 币种: "CNY", 税额: 6, 类型: "专票" },
      "乙单位照片.jpg": { 发票号码: 号, 金额: 106 },
    });
    const 出 = await 校准(d, f, 依赖);
    const 文 = 出.join("\n");
    expect(文).toContain("第 1 张 发票号码：空");
    expect(文).toContain("第 2 张 发票号码：对");
    expect(文).toContain("第 2 张 开票日期：对");
    expect(文).toContain("第 2 张 金额：错");
    expect(文).toContain("第 2 张 币种：对");
    expect(文).toContain("第 2 张 大写核对：一致");
    expect(文).toContain("合计：对 3，错 1，空 4");
    for (const s of 不许出现) expect(文).not.toContain(s);
  });
  it("没给正确值：只说 有值（未核）/ 空", async () => {
    const { d } = 备(undefined);
    const 文 = (await 校准(d, undefined, 依赖)).join("\n");
    expect(文).toContain("第 2 张 金额：有值（未核）");
    expect(文).toContain("第 1 张 金额：空");
    for (const s of 不许出现) expect(文).not.toContain(s);
  });
  it("正确值文件坏了：报错话里不带文件内容", async () => {
    const { d, f } = 备(`{ "甲单位专票.jpg": ${号} 甲单位`);
    const e = await 校准(d, f, 依赖).then(() => null, (x: Error) => x.message);
    expect(e).toBe("正确值文件读不了（要是 JSON：{ 文件名: { 格: 值 } }）");
  });
});
