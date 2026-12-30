/** 解耦第 3 条（T-1688）：归类和化简脚本，每种写法一格。不连库。 */
import { describe, it, expect } from "vitest";
import { 用例为假, 归类, 找调用, 解析 } from "../scripts/ent-rule-audit.mjs";
import { 化简 } from "../scripts/ent-rule-simplify.mjs";

const 改 = (字: string) => (化简("a.ts", 字) as { 字: string }).字;
const 类 = (字: string) => { const sf = 解析("a.ts", 字); return 归类(找调用(sf)[0], sf).类 as string; };

describe("恒真判断化简", () => {
  it("恒真的 if：留正文", () => {
    expect(改(`if (有规矩("项目")) {\n  a();\n}\n`)).toBe(`a();\n`);
  });
  it("恒真的三元", () => {
    expect(改(`const x = 有规矩("项目") ? a : b;`)).toBe(`const x = a;`);
  });
  it("取反后提前返回：整行删", () => {
    expect(改(`function f() {\n  if (!有规矩("项目")) return 1;\n  return 2;\n}\n`)).toBe(`function f() {\n  return 2;\n}\n`);
  });
  it("和别的条件用 && || 连着", () => {
    expect(改(`if (!有规矩("项目") || !id) f();`)).toBe(`if (!id) f();`);
    expect(改(`const x = 有规矩("项目") && y;`)).toBe(`const x = y;`);
    // 值要原样往外传的 x && true 不省
    expect(改(`const x = y && 有规矩("项目");`)).toBe(`const x = y && 有规矩("项目");`);
  });
  it("当参数传：换成 true", () => {
    expect(改(`f(有规矩("项目"), 1);`)).toBe(`f(true, 1);`);
  });
  it("权限、财务组和会吞掉另一半的不动", () => {
    for (const s of [`f(有规矩("权限"));`, `f(有规矩("财务"));`, `const x = 有规矩("项目") || g();`]) expect(改(s)).toBe(s);
    expect(类(`const x = 有规矩("项目") || g();`)).toBe("丁");
  });
  it("分类：包、读开关", () => {
    expect(类(`f(有规矩("渠道"));`)).toBe("丙");
    expect(类(`if (有规矩("移交") && 规则.换负责人带待办) f();`)).toBe("乙");
    expect(类(`f(有规矩("项目"));`)).toBe("甲");
  });
  it("用例替身设成假：认得出来", () => {
    expect(用例为假(`vi.stubEnv("CRM_ENTERPRISE", "")`)).toBe("设成假");
    expect(用例为假(`vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => false }))`)).toBe("设成假");
    expect(用例为假(`process.env.CRM_ENTERPRISE = "";`)).toBe("设成假");
    expect(用例为假(`vi.stubEnv("CRM_ENTERPRISE", "1")`)).toBeNull();
    // 默认就是企业版：什么都没设的用例不算假
    expect(用例为假(`it("x", () => {})`)).toBeNull();
    expect(process.env.CRM_ENTERPRISE).toBe("1");
  });
  it("用例替身回变量、变量被设成非真：也认得出来", () => {
    const 替身 = `vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => mocks.企业版 }));`;
    expect(用例为假(`${替身}\nmocks.企业版 = false;`)).toBe("设成假");
    expect(用例为假(`const mocks = vi.hoisted(() => ({ 企业版: false }));\n${替身}`)).toBe("设成假");
    expect(用例为假(`${替身}\nmocks.企业版 = 开;`)).toBe("设成假");
    expect(用例为假(`const mocks = vi.hoisted(() => ({ 企业版: true }));\n${替身}\nmocks.企业版 = true;`)).toBeNull();
    expect(用例为假(`vi.stubEnv("CRM_ENTERPRISE", 开);`)).toBe("设成假");
  });
  it("定义文件不化简：里面的 企业版() 就是开关本身", () => {
    const 字 = `export const 有规矩 = (_组: string) => 企业版();\nif (企业版()) f();\n`;
    for (const 文件 of ["src/lib/house-rules.ts", "/x/y/src/lib/enterprise/switch.ts"]) expect(化简(文件, 字)).toEqual({ 字, 处: 0 });
  });
  it("脚本跑两遍，第二遍零改动", () => {
    const 一 = 化简("a.ts", `if (!有规矩("项目")) f();\nconst x = 有规矩("项目") ? a : b;\n`) as { 字: string; 处: number };
    expect(一.处).toBe(2);
    expect(化简("a.ts", 一.字)).toEqual({ 字: 一.字, 处: 0 });
  });
});
