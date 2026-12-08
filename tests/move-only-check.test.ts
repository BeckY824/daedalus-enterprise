import { describe, it, expect } from "vitest";
import { 比对, 外部改动 } from "../scripts/ci/move-only-check.mjs";

const 拆前 = `
import { x } from "./x";
/** 说明 */
export const 版本 = "1";
export const 表: readonly string[] = ["a", "b"];
export function 加(a: number, b: number) {
  return a + b;
}
export type 键 = "a" | "b";
`;

describe("move-only-check：只挪的样例", () => {
  it("声明挪到新文件、原文件转出：0 差异", () => {
    const 原 = `
export const 版本 = "1";
export { 表 } from "./p/表";
export { 加, type 键 } from "./p/fn";
`;
    const 表 = `
/** 新文件头注释不算声明 */
export const 表: readonly string[] = ["a", "b"];
`;
    const fn = `
import { x } from "./x";
export function 加(a: number, b: number) {
  return a + b;
}
export type 键 = "a" | "b";
`;
    // 拆前的 /** 说明 */ 在 版本 上；这里 版本 带注释保持一致
    const 原带注释 = `/** 说明 */\n` + 原.trim();
    expect(比对(拆前, [原带注释, 表, fn])).toEqual([]);
  });

  it("换行风格和首尾空白不算差异", () => {
    const 原 = `/** 说明 */\nexport const 版本 = "1";\nexport { 表 } from "./p";\nexport { 加, type 键 } from "./p";`;
    const 新 = `\n\nexport const 表: readonly string[] = ["a", "b"];\r\nexport function 加(a: number, b: number) {\r\n  return a + b;\r\n}\r\nexport type 键 = "a" | "b";\n\n`;
    expect(比对(拆前, [原, 新])).toEqual([]);
  });
});

describe("move-only-check：改了的样例要报出来", () => {
  const 原 = `/** 说明 */\nexport const 版本 = "1";\nexport { 表 } from "./p";\nexport { 加, type 键 } from "./p";`;
  const 新好 = `export const 表: readonly string[] = ["a", "b"];\nexport function 加(a: number, b: number) {\n  return a + b;\n}\nexport type 键 = "a" | "b";`;

  it("改了函数体", () => {
    const 新 = 新好.replace("a + b", "a - b");
    expect(比对(拆前, [原, 新])).toEqual(["声明内容变了：加"]);
  });

  it("改了初始值", () => {
    const 新 = 新好.replace('["a", "b"]', '["a", "c"]');
    expect(比对(拆前, [原, 新])).toEqual(["声明内容变了：表"]);
  });

  it("丢了声明、多了声明", () => {
    expect(比对(拆前, [原, 新好.replace(/export type[^\n]*/, "")])).toContain("丢失声明：键");
    expect(比对(拆前, [原, 新好 + "\nexport const 多 = 1;"])).toContain("多出声明：多");
  });

  it("原文件没转出：对外导出少了", () => {
    const r = 比对(拆前, [`/** 说明 */\nexport const 版本 = "1";`, 新好]);
    expect(r).toContain("被拆文件对外导出少了：表");
  });

  it("同名声明出现在两个文件", () => {
    expect(比对(拆前, [原 + `\nexport const 表: readonly string[] = ["a", "b"];`, 新好])).toContain("重复声明（拆后出现在多个文件）：表");
  });
});

describe("move-only-check：对外 import 零改动", () => {
  it("只改被拆文件和新文件：通过", () => {
    expect(外部改动(["a/o.ts", "a/n/x.ts", ""], ["a/o.ts", "a/n/x.ts"])).toEqual([]);
  });
  it("动了别的文件：报出来", () => {
    expect(外部改动(["a/o.ts", "b/other.ts"], ["a/o.ts"])).toEqual(["被拆文件和新文件之外有改动：b/other.ts"]);
  });
});
