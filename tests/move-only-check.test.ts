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
    const 原 = `import { x } from "./x";\n/** 说明 */\nexport const 版本 = "1";\nexport { 表 } from "./p";\nexport { 加, type 键 } from "./p";`;
    const 新 = `\n\nexport const 表: readonly string[] = ["a", "b"];\r\nexport function 加(a: number, b: number) {\r\n  return a + b;\r\n}\r\nexport type 键 = "a" | "b";\n\n`;
    expect(比对(拆前, [原, 新])).toEqual([]);
  });
});

describe("move-only-check：改了的样例要报出来", () => {
  const 原 = `import { x } from "./x";\n/** 说明 */\nexport const 版本 = "1";\nexport { 表 } from "./p";\nexport { 加, type 键 } from "./p";`;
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

describe("move-only-check：import / 指令 / 注释 / 解析（opus 七条里的 1、2、3、7）", () => {
  const O = "/r/a/o.ts";
  const N = "/r/a/n/x.ts";
  const 名 = [O, N];

  // 1 import
  it("副作用 import 丢了：报", () => {
    const r = 比对(`import "./poly";\nexport const a=1;`, [`export const a=1;`], [O]);
    expect(r).toContain("副作用 import 丢失：/r/a/poly");
  });
  it("副作用 import 挪到新文件：不误报（相对路径按各自目录解析成同一个绝对路径）", () => {
    const r = 比对(`import "./poly";\nexport const a=1;`, [`export { a } from "./n/x";`, `import "../poly";\nexport const a=1;`], 名);
    expect(r).toEqual([]);
  });
  it("import 源换了（./a 换成 ./b）：报", () => {
    const r = 比对(`import {x} from "./a";\nexport const a=x;`, [`import {x} from "./b";\nexport const a=x;`], [O]);
    expect(r).toContain("import 丢失：/r/a/a");
  });
  it("普通 import 随声明挪到新文件、写法换成 ../：不误报", () => {
    const r = 比对(`import {x} from "./a";\nexport const b=x;`, [`export { b } from "./n/x";`, `import {x} from "../a";\nexport const b=x;`], 名);
    expect(r).toEqual([]);
  });
  it("新文件 import 被拆文件：报循环依赖风险", () => {
    const r = 比对(`export const h=1;\nexport const a=h;`, [`export { a } from "./n/x";\nexport const h=1;`, `import {h} from "../o";\nexport const a=h;`], 名);
    expect(r).toContain(`新文件 import 了被拆文件（循环依赖风险）：${N}`);
  });

  // 2 指令
  it("新文件放了 export async function 却没有 use server：报", () => {
    const 前 = `"use server";\nexport async function a(){}\nexport async function b(){}`;
    const r = 比对(前, [`"use server";\nexport { b } from "./n/x";\nexport async function a(){}`, `export async function b(){}`], 名);
    expect(r).toContain(`缺指令 "use server"：${N}`);
  });
  it("新文件带了同样指令：0 差异，指令不进声明表", () => {
    const 前 = `"use server";\nexport async function a(){}\nexport async function b(){}`;
    const r = 比对(前, [`"use server";\nexport { b } from "./n/x";\nexport async function a(){}`, `"use server";\nexport async function b(){}`], 名);
    expect(r).toEqual([]);
  });
  it("新文件只放同步声明、没指令：不误报", () => {
    const 前 = `"use client";\nexport const k=1;\nexport async function a(){}`;
    const r = 比对(前, [`"use client";\nexport { k } from "./n/x";\nexport async function a(){}`, `export const k=1;`], 名);
    expect(r).toEqual([]);
  });

  // 3 注释
  it("JSDoc 改了：报声明内容变了", () => {
    const r = 比对(`/** 甲 */\nexport function f(){return 1}`, [`/** 乙 */\nexport function f(){return 1}`]);
    expect(r).toEqual(["声明内容变了：f"]);
  });
  it("JSDoc 被删：报", () => {
    expect(比对(`/** 甲 */\nexport const a=1;`, [`export const a=1;`])).toEqual(["声明内容变了：a"]);
  });
  it("中间声明的前导行注释改了：报", () => {
    const r = 比对(`export const a=1;\n// 甲\nexport const b=2;`, [`export const a=1;\n// 乙\nexport const b=2;`]);
    expect(r).toEqual(["声明内容变了：b"]);
  });
  it("文件头注释（与第一条语句隔空行）不进哈希：随便改不误报", () => {
    expect(比对(`export const a=1;`, [`// 生成的文件 v1\n\nexport const a=1;`])).toEqual([]);
    expect(比对(`// 头 A\n\n/** 说明 */\nexport const a=1;`, [`// 头 B\n\n/** 说明 */\nexport const a=1;`])).toEqual([]);
  });

  // 7 解析
  it(".tsx 按 TSX 解析：JSX 属性改了能报，不误报", () => {
    const 前 = `export const C=()=> <div a="1">x</div>;`;
    expect(比对(前, [`export const C=()=> <div a="2">x</div>;`], ["/r/c.tsx"])).toEqual(["声明内容变了：C"]);
    expect(比对(前, [前], ["/r/c.tsx"])).toEqual([]);
  });
  it("语法错：抛错（脚本退出码 2）", () => {
    expect(() => 比对(`export const a=1;`, [`export const a = ;;{`])).toThrow(/解析失败/);
  });
  it(".tsx 内容按 .ts 名字传会解析失败（证明文件名真传进去了）", () => {
    expect(() => 比对(`export const C=()=> <div>x</div>;`, [`export const C=()=> <div>x</div>;`], ["/r/c.ts"])).toThrow(/解析失败/);
  });
});
