import { describe, it, expect } from "vitest";
import { 比对, 比对带提示, 外部改动, 豁免不合规, 豁免未生效, 新文件基线已存在 } from "../scripts/ci/move-only-check.mjs";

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
import { x } from "../x";
export function 加(a: number, b: number) {
  return a + b;
}
export type 键 = "a" | "b";
`;
    // 拆前的 /** 说明 */ 在 版本 上；这里 版本 带注释保持一致
    const 原带注释 = `/** 说明 */\n` + 原.trim();
    expect(比对(拆前, [原带注释, 表, fn], ["/virt/orig.ts", "/virt/p/表.ts", "/virt/p/fn.ts"])).toEqual([]);
  });

  it("换行风格和首尾空白不算差异", () => {
    const 原 = `import { x } from "./x";\n/** 说明 */\nexport const 版本 = "1";\nexport { 表 } from "./p";\nexport { 加, type 键 } from "./p";`;
    const 新 = `\n\nexport const 表: readonly string[] = ["a", "b"];\r\nexport function 加(a: number, b: number) {\r\n  return a + b;\r\n}\r\nexport type 键 = "a" | "b";\n\n`;
    expect(比对(拆前, [原, 新], ["/virt/orig.ts", "/virt/p.ts"])).toEqual([]);
  });
});

describe("move-only-check：改了的样例要报出来", () => {
  const 原 = `import { x } from "./x";\n/** 说明 */\nexport const 版本 = "1";\nexport { 表 } from "./p";\nexport { 加, type 键 } from "./p";`;
  const 名P = ["/virt/orig.ts", "/virt/p.ts"];
  const 新好 = `export const 表: readonly string[] = ["a", "b"];\nexport function 加(a: number, b: number) {\n  return a + b;\n}\nexport type 键 = "a" | "b";`;

  it("改了函数体", () => {
    const 新 = 新好.replace("a + b", "a - b");
    expect(比对(拆前, [原, 新], 名P)).toEqual(["声明内容变了：值:加"]);
  });

  it("改了初始值", () => {
    const 新 = 新好.replace('["a", "b"]', '["a", "c"]');
    expect(比对(拆前, [原, 新], 名P)).toEqual(["声明内容变了：值:表"]);
  });

  it("丢了声明、多了声明", () => {
    expect(比对(拆前, [原, 新好.replace(/export type[^\n]*/, "")], 名P)).toContain("丢失声明：类型:键");
    expect(比对(拆前, [原, 新好 + "\nexport const 多 = 1;"], 名P)).toContain("多出声明：值:多");
  });

  it("原文件没转出：对外导出少了", () => {
    const r = 比对(拆前, [`/** 说明 */\nexport const 版本 = "1";`, 新好], 名P);
    expect(r).toContain("被拆文件对外导出少了：表");
  });

  it("同名声明出现在两个文件", () => {
    expect(比对(拆前, [原 + `\nexport const 表: readonly string[] = ["a", "b"];`, 新好], 名P)).toContain("重复声明（拆后出现在多个文件）：值:表");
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
    expect(r).toEqual(["声明内容变了：值:f"]);
  });
  it("JSDoc 被删：报", () => {
    expect(比对(`/** 甲 */\nexport const a=1;`, [`export const a=1;`])).toEqual(["声明内容变了：值:a"]);
  });
  it("中间声明的前导行注释改了：报", () => {
    const r = 比对(`export const a=1;\n// 甲\nexport const b=2;`, [`export const a=1;\n// 乙\nexport const b=2;`]);
    expect(r).toEqual(["声明内容变了：值:b"]);
  });
  it("文件头注释（与第一条语句隔空行）不进哈希：随便改不误报", () => {
    expect(比对(`export const a=1;`, [`// 生成的文件 v1\n\nexport const a=1;`])).toEqual([]);
    expect(比对(`// 头 A\n\n/** 说明 */\nexport const a=1;`, [`// 头 B\n\n/** 说明 */\nexport const a=1;`])).toEqual([]);
  });

  // 7 解析
  it(".tsx 按 TSX 解析：JSX 属性改了能报，不误报", () => {
    const 前 = `export const C=()=> <div a="1">x</div>;`;
    expect(比对(前, [`export const C=()=> <div a="2">x</div>;`], ["/r/c.tsx"])).toEqual(["声明内容变了：值:C"]);
    expect(比对(前, [前], ["/r/c.tsx"])).toEqual([]);
  });
  it("语法错：抛错（脚本退出码 2）", () => {
    expect(() => 比对(`export const a=1;`, [`export const a = ;;{`])).toThrow(/解析失败/);
  });
  it(".tsx 内容按 .ts 名字传会解析失败（证明文件名真传进去了）", () => {
    expect(() => 比对(`export const C=()=> <div>x</div>;`, [`export const C=()=> <div>x</div>;`], ["/r/c.ts"])).toThrow(/解析失败/);
  });
});

describe("move-only-check：opus 第二轮 4、5、a、b", () => {
  const O = "/r/a/o.ts";
  const N = "/r/a/n/x.ts";
  const 名 = [O, N];

  // 4 同名声明
  it("函数重载：改了其中一条签名报，原样挪走不误报", () => {
    const 前 = `export function f(a: string): string;\nexport function f(a: number): number;\nexport function f(a: any) { return a; }`;
    expect(比对(前, [`export { f } from "./n/x";`, 前], 名)).toEqual([]);
    expect(比对(前, [`export { f } from "./n/x";`, 前.replace("a: number): number", "a: boolean): number")], 名)).toEqual(["声明内容变了：值:f"]);
  });
  it("重载少了一条：报（不能只留最后一个）", () => {
    const 前 = `export function f(a: string): string;\nexport function f(a: any) { return a; }`;
    expect(比对(前, [`export function f(a: any) { return a; }`])).toEqual(["声明内容变了：值:f"]);
  });
  it("zod 写法同名 const + type：各自一键，改 type 能报，原样挪走不误报", () => {
    const 前 = `export const S = z.object({});\nexport type S = z.infer<typeof S>;`;
    expect(比对(前, [`export { S } from "./n/x";`, 前], 名)).toEqual([]);
    expect(比对(前, [前.replace("z.infer<typeof S>", "string")])).toEqual(["声明内容变了：类型:S"]);
    expect(比对(前, [`export const S = z.object({});`])).toEqual(["丢失声明：类型:S"]);
  });
  it("interface 合并：两段都参与哈希，少一段报", () => {
    const 前 = `export interface I { a: 1 }\nexport interface I { b: 2 }`;
    expect(比对(前, [前])).toEqual([]);
    expect(比对(前, [`export interface I { a: 1 }`])).toEqual(["声明内容变了：类型:I"]);
    expect(比对(前, [`export interface I { b: 2 }\nexport interface I { a: 1 }`])).toEqual(["声明内容变了：类型:I"]);
  });
  it("namespace 合并：改后一段报", () => {
    const 前 = `export namespace N { export const a = 1; }\nexport namespace N { export const b = 2; }`;
    expect(比对(前, [前])).toEqual([]);
    expect(比对(前, [前.replace("b = 2", "b = 3")])).toEqual(["声明内容变了：命名空间:N"]);
  });
  it("同名的值和命名空间不互相盖掉", () => {
    const 前 = `export function g() {}\nexport namespace g { export const x = 1; }`;
    expect(比对(前, [前.replace("x = 1", "x = 2")])).toEqual(["声明内容变了：命名空间:g"]);
  });

  // 5 export 状态
  it("export 关键字不进哈希：只是导出状态变化，不报内容变了", () => {
    const r = 比对带提示(`const a = 1;\nexport const b = a;`, [`export const a = 1;\nexport const b = a;`]);
    expect(r.差异).toEqual([]);
    expect(r.提示).toEqual(["非导出变成导出：值:a"]);
  });
  it("导出 → 非导出：报差异", () => {
    expect(比对(`export const a = 1;`, [`const a = 1;`])).toEqual(["导出变成非导出：值:a", "被拆文件对外导出少了：a"]);
  });
  it("拆到新文件后导出 → 非导出：报差异", () => {
    expect(比对(`export function f() {}`, [`export { f } from "./n/x";`, `function f() {}`], 名)).toContain("导出变成非导出：值:f");
  });
  it("函数 / class / type 的 export 也不进哈希", () => {
    const r = 比对带提示(`function f() {}\nclass C {}\ntype T = 1;\ninterface I {}`, [`export function f() {}\nexport class C {}\nexport type T = 1;\nexport interface I {}`]);
    expect(r.差异).toEqual([]);
    expect(r.提示).toHaveLength(4);
  });
  it("export { a } 本地转出算导出", () => {
    expect(比对(`export const a = 1;`, [`const a = 1;\nexport { a };`])).toEqual([]);
  });

  // a 转出路径
  it("export { a } from 指向的新文件没声明 a：报", () => {
    const r = 比对(`export const a = 1;\nexport const b = 2;`, [`export { a, b } from "./n/x";`, `export const a = 1;\nexport const b = 2;`.replace("export const b = 2;", "")], 名);
    expect(r).toContain(`转出路径不对：${O} 从 /r/a/n/x 转出 b，但该文件没有这个声明`);
  });
  it("export { a } from 写成指向别的新文件：报", () => {
    const M = "/r/a/n/y.ts";
    const r = 比对(`export const a = 1;\nexport const b = 2;`, [`export { a } from "./n/y";\nexport { b } from "./n/x";`, `export const a = 1;`, `export const b = 2;`], [O, N, M]);
    expect(r.some((x: string) => x.startsWith("转出路径不对"))).toBe(true);
  });
  it("export { a } from 路径正确：0 差异", () => {
    expect(比对(`export const a = 1;`, [`export { a } from "./n/x";`, `export const a = 1;`], 名)).toEqual([]);
  });

  // b export = / export default
  it("export default 换成 export =：报", () => {
    const r = 比对(`const v = 1;\nexport default v;`, [`const v = 1;\nexport = v;`]);
    expect(r.length).toBeGreaterThan(0);
  });
  it("export default function 改成命名导出：报", () => {
    const r = 比对(`export default function f() {}`, [`export function f() {}`]);
    expect(r.length).toBeGreaterThan(0);
  });
  it("export default 原样：0 差异", () => {
    expect(比对(`export default function f() {}`, [`export default function f() {}`])).toEqual([]);
  });
});

describe("move-only-check：opus 第二轮 6、c（外部改动 / --allow）", () => {
  it("allow 里的工具文件不算外部改动", () => {
    expect(外部改动(["a/o.ts", "scripts/ci/move-only-check.mjs", "scripts/gen.py"], ["a/o.ts", "scripts/ci/move-only-check.mjs"])).toEqual(["被拆文件和新文件之外有改动：scripts/gen.py"]);
    expect(外部改动(["scripts/gen.py"], ["scripts/gen.py"])).toEqual([]);
  });
});

describe("move-only-check：opus 第三轮 1、2、3、a、b、d", () => {
  const O = "/r/a/o.ts";
  const N = "/r/a/n/x.ts";
  const 名 = [O, N];

  // 1 拆后新增外部模块
  it("export { a } from 指向拆前没有的外部模块：报", () => {
    const r = 比对(`export const a = 1;`, [`export { a } from "./wrong";`, `export const a = 1;`], 名);
    expect(r).toContain("拆后新增外部依赖：/r/a/wrong");
  });
  it("新文件 import 的模块拆前是 ./a、拆后换成 ./b：报新增外部依赖", () => {
    const r = 比对(`import { x } from "./a";\nexport const b = x;`, [`export { b } from "./n/x";`, `import { x } from "../b";\nexport const b = x;`], 名);
    expect(r).toContain("拆后新增外部依赖：/r/a/b");
  });
  it("拆后只引用内部文件和拆前就有的模块：不误报", () => {
    const r = 比对(`import { x } from "./a";\nexport const b = x;`, [`export { b } from "./n/x";`, `import { x } from "../a";\nexport const b = x;`], 名);
    expect(r).toEqual([]);
  });

  // 2 新增指令
  it("新文件凭空加 use server：报", () => {
    const r = 比对(`export async function a(){}\nfunction h(){}`, [`export async function a(){}`, `"use server";\nexport function h(){}`], 名);
    expect(r).toContain(`新增指令 "use server"（拆前没有）：${N}`);
  });
  it("指令集合是拆前的子集：不误报", () => {
    const 前 = `"use client";\n"use strict";\nexport const k = 1;`;
    expect(比对(前, [`"use client";\nexport { k } from "./n/x";`, `"use client";\nexport const k = 1;`], 名)).toEqual([]);
  });

  // 3 --allow 限制
  it("--allow 只收 scripts/、tests/ 开头", () => {
    expect(豁免不合规(["scripts/a.py", "tests/b.test.ts", "scripts/ci/x.mjs"])).toEqual([]);
    const 坏 = ["src/app/x.ts", "scriptsx/a.py", "../scripts/a.py", "/abs/scripts/a.py"];
    expect(豁免不合规(坏)).toEqual(坏);
  });

  // a 指令后的文件头注释
  it("指令后的文件头注释（与首条语句隔空行）不进哈希", () => {
    expect(比对(`"use server";\n// 头\n\nexport async function a(){}`, [`"use server";\n// 另一份头\n\nexport async function a(){}`])).toEqual([]);
  });
  it("指令后紧贴声明的注释仍进哈希：改了报", () => {
    expect(比对(`"use server";\n// 甲\nexport async function a(){}`, [`"use server";\n// 乙\nexport async function a(){}`])).toEqual(["声明内容变了：值:a"]);
  });

  // b 箭头 / 函数表达式异步导出
  it("export const a = async () => … 挪到新文件没带 use server：报", () => {
    const 前 = `"use server";\nexport const a = async () => 1;\nexport const b = async () => 2;`;
    const r = 比对(前, [`"use server";\nexport { b } from "./n/x";\nexport const a = async () => 1;`, `export const b = async () => 2;`], 名);
    expect(r).toContain(`缺指令 "use server"：${N}`);
  });
  it("export const a = async function () {} 同样算", () => {
    const 前 = `"use server";\nexport const a = async function () {};`;
    expect(比对(前, [`export { a } from "./n/x";`, `export const a = async function () {};`], 名)).toContain(`缺指令 "use server"：${N}`);
  });
  it("同步箭头函数没指令：不误报；带了指令的异步箭头：0 差异", () => {
    expect(比对(`"use server";\nexport const a = () => 1;`, [`export { a } from "./n/x";`, `export const a = () => 1;`], 名)).toEqual([]);
    const 前 = `"use server";\nexport const a = async () => 1;`;
    expect(比对(前, [`export { a } from "./n/x";`, `"use server";\nexport const a = async () => 1;`], 名)).toEqual([]);
  });

  // d import 绑定名
  it("import 绑定名换了（{a} → {b}，模块不变）：报", () => {
    const r = 比对(`import { a } from "./m";\nexport const v = a;`, [`import { b } from "./m";\nexport const v = b;`]);
    expect(r).toContain("import 绑定丢失：/virt/m#a>a");
  });
  it("import { a as b } 改成 { a }：报；原样不误报", () => {
    expect(比对(`import { a as b } from "./m";\nexport const v = b;`, [`import { a } from "./m";\nexport const v = a;`])).toContain("import 绑定丢失：/virt/m#a>b");
    expect(比对(`import d, * as ns from "./m";\nexport const v = [d, ns];`, [`import d, * as ns from "./m";\nexport const v = [d, ns];`])).toEqual([]);
  });
  it("绑定随声明挪到新文件：不误报", () => {
    const r = 比对(`import { a } from "./m";\nexport const v = a;`, [`export { v } from "./n/x";`, `import { a } from "../m";\nexport const v = a;`], 名);
    expect(r).toEqual([]);
  });
});

describe("move-only-check：opus 第四轮 1、2、3 + 建议", () => {
  const O = "/r/a/o.ts";
  const N = "/r/a/n/x.ts";
  const N2 = "/r/a/n/y.ts";
  const 名 = [O, N];

  // 1 新增 import 绑定
  it("新文件 import { fmtV2 as fmt } from 拆前就有的模块：报新增绑定", () => {
    const 前 = `import { fmt } from "./util";\nexport const v = fmt(1);`;
    const r = 比对(前, [`export { v } from "./n/x";`, `import { fmtV2 as fmt } from "../util";\nexport const v = fmt(1);`], 名);
    expect(r).toContain(`拆后新增 import 绑定（拆前没有）：/r/a/util#fmtV2>fmt，在 ${N}`);
  });
  it("新文件 import * as fmt（拆前是命名绑定）：报新增绑定", () => {
    const 前 = `import { fmt } from "./util";\nexport const v = fmt(1);`;
    const r = 比对(前, [`export { v } from "./n/x";`, `import * as fmt from "../util";\nexport const v = fmt.fmt(1);`], 名);
    expect(r.some((d) => d.startsWith("拆后新增 import 绑定"))).toBe(true);
  });
  it("内部 import { b as a } from 新文件：报改名", () => {
    const 前 = `const b = 1;\nexport const a = 2;\nexport const c = b + a;`;
    const r = 比对(前, [`import { b as a } from "./n/y";\nexport const a2 = 1;\nexport { c } from "./n/x";`, `export const c = 1;`, `export const b = 1;`], [O, N, N2]);
    expect(r.some((d) => d.startsWith("内部 import 改了名字"))).toBe(true);
  });
  it("内部 import 的名字不是挪过来的声明：报", () => {
    const 前 = `export const a = 1;`;
    const r = 比对(前, [`import { zzz } from "./n/x";\nexport { a } from "./n/x";`, `export const a = 1;\nexport const zzz = 2;`], 名);
    expect(r.some((d) => d.startsWith("内部 import 的 zzz 不是挪过来的声明"))).toBe(true);
  });
  it("正常拆分：原文件 import 新文件里挪走的声明、同名：不误报", () => {
    const 前 = `const b = 1;\nexport const c = b + 1;`;
    expect(比对(前, [`import { b } from "./n/x";\nexport const c = b + 1;`, `export const b = 1;`], 名)).toEqual([]);
  });

  // 2 外部转出三元组
  it("export { foo } from ./a 改成 ./b：报", () => {
    const r = 比对(`export { foo } from "./a";`, [`export { foo } from "./a2";`, ``], 名);
    expect(r.some((d) => d.startsWith("外部转出"))).toBe(true);
  });
  it("export { bar as foo } from ./a（原来是 foo）：报", () => {
    const r = 比对(`export { foo } from "./a";`, [`export { bar as foo } from "./a";`, ``], 名);
    expect(r).toContain("外部转出多了或变了（源名|模块|对外名）：bar|/r/a/a|foo");
    expect(r).toContain("外部转出少了或变了（源名|模块|对外名）：foo|/r/a/a|foo");
  });
  it("外部转出挪到新文件、原文件顺内部链转出：第五轮起报「新文件里有外部模块转出」（外部转出只许留在被拆文件）", () => {
    const r = 比对(`export { foo } from "./a";`, [`export { foo } from "./n/x";`, `export { foo } from "../a";`], 名);
    expect(r).toEqual([`新文件里有外部模块转出：${N} 从 /r/a/a 转出 foo`]);
  });
  it("外部转出挪到新文件、原文件顺内部链改了对外名：报", () => {
    const r = 比对(`export { foo } from "./a";`, [`export { foo as bar } from "./n/x";`, `export { foo } from "../a";`], 名);
    expect(r.some((d) => d.startsWith("外部转出"))).toBe(true);
  });
  it("export * from 经内部链转出：只报新文件外部转出；丢了：报", () => {
    expect(比对(`export * from "./a";`, [`export * from "./n/x";`, `export * from "../a";`], 名)).toEqual([`新文件里有外部模块转出：${N} 从 /r/a/a 转出 *`]);
    expect(比对(`export * from "./a";`, [`export * from "./n/x";`, ``], 名).some((d) => d.startsWith("外部转出少了"))).toBe(true);
  });

  // 3 export * as ns
  it("export * as ns from ./a：改名字报；改引号不误报", () => {
    expect(比对(`export * as ns from "./a";`, [`export * as other from "./a";`, ``], 名).length).toBeGreaterThan(0);
    expect(比对(`export * as ns from "./a";`, [`export * as ns from './a';`, ``], 名)).toEqual([]);
  });
  it("export * as ns from ./a 改成 ./b：报", () => {
    expect(比对(`export * as ns from "./a";`, [`export * as ns from "./b";`, ``], 名).length).toBeGreaterThan(0);
  });
  it("内部 export * as x from 新文件：把值导出变成命名空间对象，报", () => {
    const r = 比对(`export const x = 1; export function y(){}`, [`export * as x from "./n/x"; export { y } from "./n/x";`, `export const x = 1; export function y(){}`], 名);
    expect(r.length).toBeGreaterThan(0);
  });
  it("export * from 改引号不误报", () => {
    expect(比对(`export * from "./a";`, [`export * from './a';`, ``], 名)).toEqual([]);
  });

  // 建议
  it("--allow：基线已有的 scripts/ 文件不豁免，scripts/ci/、tests/、基线没有的豁免", () => {
    const 有 = (p: string) => p === "scripts/write-prod.py" || p === "scripts/ci/x.mjs";
    expect(豁免未生效(["scripts/write-prod.py", "scripts/ci/x.mjs", "scripts/new.py", "tests/a.ts"], 有)).toEqual(["scripts/write-prod.py"]);
  });
  it("--new 基线已存在：报；不存在：不报", () => {
    expect(新文件基线已存在(["a/x.ts", "a/y.ts"], (f: string) => f === "a/x.ts")).toEqual(["--new 的文件基线里已存在（不算新文件）：a/x.ts"]);
    expect(新文件基线已存在(["a/y.ts"], () => false)).toEqual([]);
  });
  it("不同目录且含 __dirname / require(\"./：打提示不算差异；同目录或没有：不提示", () => {
    const 前 = `export const p = __dirname;`;
    const a = 比对带提示(前, [`export { p } from "./n/x";`, `export const p = __dirname;`], 名);
    expect(a.差异).toEqual([]);
    expect(a.提示.some((t) => t.includes("相对路径"))).toBe(true);
    expect(比对带提示(前, [`export { p } from "./n/x";`, `export const p = __dirname;`].map((t, i) => (i ? t.replace("__dirname", "1") : t)), 名).提示).toEqual([]);
    expect(比对带提示(前, [`export { p } from "./x";`, `export const p = __dirname;`], [O, "/r/a/x.ts"]).提示).toEqual([]);
  });
  it("export default async () => 算异步导出：新文件缺指令报，带指令不误报", () => {
    const 前 = `"use server";\nexport default async () => 1;`;
    expect(比对(前, [`"use server";\nexport { default } from "./n/x";`, `export default async () => 1;`], 名)).toContain(`缺指令 "use server"：${N}`);
    expect(比对(前, [`"use server";\nexport { default } from "./n/x";`, `"use server";\nexport default async () => 1;`], 名)).toEqual([]);
  });
  it("--allow 无参 / --new 无参：退出码 2 + 用法，不崩", async () => {
    const { spawnSync } = await import("node:child_process");
    for (const args of [["--orig", "a.ts", "--new", "b.ts", "--allow"], ["--orig", "a.ts", "--new"], ["--allow", "--orig", "a.ts", "--new", "b.ts"]]) {
      const r = spawnSync("node", ["scripts/ci/move-only-check.mjs", ...args], { encoding: "utf8" });
      expect(r.status).toBe(2);
      expect(r.stderr).toContain("用法");
    }
  });
});

describe("move-only-check：opus 第五轮 1、2", () => {
  const O = "/r/a/o.ts";
  const N = "/r/a/n/x.ts";
  const 名 = [O, N];

  it("第五轮1：被拆文件 export { a2 as a } from 新文件（拆前没有这对改名）：报", () => {
    const 前 = `export function a(){return 1}\nfunction a2(){return 2}`;
    const r = 比对(前, [`export { a2 as a } from "./n/x";`, `export function a(){return 1}\nexport function a2(){return 2}`], 名);
    expect(r.some((d) => d.includes("转出改名") && d.includes("a2"))).toBe(true);
  });
  it("第五轮1：被拆文件本地 function a2; export { a2 as a }（拆前没有）：报", () => {
    const 前 = `export function a(){return 1}\nfunction a2(){return 2}`;
    const r = 比对(前, [`function a2(){return 2}\nexport { a2 as a };\nexport { a } from "./n/x";`, `export function a(){return 1}`], 名);
    expect(r.some((d) => d.includes("转出改名") && d.includes("a2"))).toBe(true);
  });
  it("第五轮1：拆前就有 export { a2 as a }，拆后声明挪走经内部转出：不误报", () => {
    const 前 = `function a2(){return 2}\nexport { a2 as a };`;
    expect(比对(前, [`export { a2 as a } from "./n/x";`, `export function a2(){return 2}`], 名)).toEqual([]);
  });

  it("第五轮2：新文件 export { X } from 外部模块，另一新文件 import 它：报", () => {
    const 前 = `import { x } from "lib";\nconst X = 1;\nexport function f(){ return X + x }`;
    const r = 比对(前, [`import { x } from "lib";\nimport { X } from "./n/x";\nexport function f(){ return X + x }`, `export { X } from "lib";`], 名);
    expect(r.some((d) => d.includes("不是挪过来的声明") || d.includes("不是目标自己声明"))).toBe(true);
    expect(r.some((d) => d.includes("新文件里有外部模块转出"))).toBe(true);
  });
  it("第五轮2：内部 import 的名字目标只是转出、不是自己声明：报", () => {
    const 前 = `import { x } from "lib";\nconst X = 1;\nexport function f(){ return X + x }`;
    const r = 比对(前, [`import { X } from "./n/x";\nexport { X } from "lib";\nexport function f(){ return X }`, `const X = 1;\nexport {};`], 名);
    expect(r.length).toBeGreaterThan(0);
    const r2 = 比对(`const X = 1;\nexport function f(){ return X }`, [`import { X } from "./n/x";\nexport function f(){ return X }`, `export { X } from "lib";`], 名);
    expect(r2.some((d) => d.includes("不是挪过来的声明"))).toBe(true);
  });
  it("第五轮2：拆后出现拆前没有的 import = require：报；拆前就有同样一条：不报", () => {
    const 前 = `export const v = 1;`;
    expect(比对(前, [`export { v } from "./n/x";`, `import fs = require("fs");\nexport const v = 1;`], 名).length).toBeGreaterThan(0);
    const 前2 = `import fs = require("fs");\nexport const v = fs;`;
    expect(比对(前2, [`export { v } from "./n/x";`, `import fs = require("fs");\nexport const v = fs;`], 名)).toEqual([]);
  });
  it("第五轮2：import type 与 import 互换：报", () => {
    const 前 = `import { T } from "lib";\nexport const v: T = 1 as any;`;
    const r = 比对(前, [`export { v } from "./n/x";`, `import type { T } from "lib";\nexport const v: T = 1 as any;`], 名);
    expect(r.some((d) => d.includes("import 绑定丢失"))).toBe(true);
  });
});
