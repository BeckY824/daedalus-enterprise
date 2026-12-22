/**
 * T-0710：入口全表守卫（源码扫描）。每个写客户 Customer.assignWay 的口都得过 assign-five 的闸，新增入口漏接会红。
 * 项目 Project.assignMode 的写入口值都来自字典序号（是分配方式序号 → 分配方式叫法）或 五种分配方式 常量，不在这里扫。
 */
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

const 读 = (p: string) => readFileSync(path.resolve(__dirname, "..", p), "utf8");

describe("客户分配方式的写入口都接了五值闸", () => {
  const actions = 读("src/app/(app)/customers/actions.ts");
  it("编辑页 / 保存（规整企业资料）与行内改都走 核分配方式落值，不再直接拿「可选项(assign)」比", () => {
    expect((actions.match(/核分配方式落值\(/g) ?? []).length).toBeGreaterThanOrEqual(2);
    expect(actions).not.toMatch(/可选项\(\s*(字典|"assign")\s*\)\)\.includes\(v\)[^\n]*分配方式/);
    expect(actions).not.toContain('(await 可选项("assign")).includes(v)');
  });
  it("导入认值用五值可选名（不用整本 assign 字典的可选项）", () => {
    const 报 = 读("src/lib/enterprise-import/report.ts");
    expect(报).not.toContain('分配方式: await 可选项("assign")');
    expect(报).toContain("分配方式五值名");
  });
  it("页面下拉用五值（不列字典里多出来的第六项）", () => {
    for (const f of ["src/app/(app)/customers/page.tsx", "src/app/(app)/customers/[id]/page.tsx"]) expect(读(f), f).not.toContain('页面可选项("assign")');
  });
  it("系统推导写客户值（重算客户分配）落值前过五值", () => {
    expect(读("src/lib/enterprise/assign-write.ts")).toContain("是五值");
  });
});

/**
 * 扫 src 全部文件找客户分配方式的写入口：文件里有 prisma 写客户（customer.create / update / …）或原生 SQL 改客户表，并且出现「assignWay: 值」「.assignWay = 值」，
 * 或按列名循环写（客户新列）。每个文件登记处数和它过的闸；多一处、多一个文件都红——先接 核分配方式落值 / 归一分配落库 / 字典叫法，再来改这张表。
 * 扫不到的：整行对象原样写（{ ...快照 }）且文件里不提 assignWay 的，如 建回 那类要人工看。
 */
const 登记: Record<string, { 处: number; 闸: string[] }> = {
  "src/app/(app)/customers/actions.ts": { 处: 2, 闸: ["核分配方式落值("] },
  "src/lib/enterprise-import/apply.ts": { 处: 6, 闸: ["归一分配落库("] }, // 含 客户新列 循环写；读现值、建也用它
  "src/lib/enterprise-import/revert.ts": { 处: 4, 闸: ["归一分配落库(", "跟实写("] }, // 建回客户 + 记账
  "src/lib/enterprise/assign-write.ts": { 处: 7, 闸: ["是五值(", "是客户分配项("] },
  "src/lib/enterprise/customer-assign-way.ts": { 处: 10, 闸: ["客户分配叫法(", "归一分配落库("] },
  "src/lib/enterprise/customer-merge.ts": { 处: 2, 闸: ["合并后客户分配(", "归一分配落库("] },
  "src/lib/project/db.ts": { 处: 1, 闸: [] }, // 只读：拼必填核对用的行，不写客户这一格
};
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'])\/\/.*/g, "$1");
const 写客户 = /\bcustomer\s*\.\s*(?:create|createMany|update|updateMany|upsert)\s*\(|(?:UPDATE|INSERT INTO)\s+"?Customer"?\b/;
/** 出现处：assignWay: x（不含 select 的 true 和类型声明）、.assignWay = x、["assignWay"] = x、简写 { assignWay }、客户新列 */
const 出现 = /\bassignWay\b["']?\]?\s*(?::(?!\s*(?:true\b|string\b))|=(?![=>]))|[{,]\s*assignWay\s*(?=[,}])|客户新列/g;
const 数处 = (源: string) => { const s = 去注释(源); return 写客户.test(s) ? (s.match(出现) ?? []).length : 0; };
const 全部源 = () => (readdirSync(path.resolve(__dirname, "../src"), { recursive: true }) as string[])
  .map((f) => `src/${f.split(path.sep).join("/")}`).filter((f) => /\.tsx?$/.test(f) && !f.startsWith("src/generated/"));

describe("全仓扫写入口：新增一处没登记会红", () => {
  it("扫法认得各种写法；只读、select、类型声明不算", () => {
    const 头 = "await tx.customer.update({ where, data });\n";
    for (const s of ['data.assignWay = v;', 'data["assignWay"] = v;', "const d = { assignWay: v };", "const d = { assignWay };", "for (const k of 客户新列) d[k] = v;"]) expect(数处(头 + s), s).toBe(1);
    for (const s of ["select: { assignWay: true }", "type T = { assignWay: string | null };", "if (c.assignWay === v) return;", "// data.assignWay = v"]) expect(数处(头 + s), s).toBe(0);
    expect(数处("const 行 = { assignWay: r.assignWay };")).toBe(0);
  });
  it("登记表和源码一致，每个登记的文件都有它的闸", () => {
    const 扫到 = Object.fromEntries(全部源().map((f) => [f, 数处(读(f))] as const).filter(([, n]) => n > 0));
    expect(扫到, "写客户分配方式的地方变了：先接五值闸，再更新这张登记表").toEqual(Object.fromEntries(Object.entries(登记).map(([f, x]) => [f, x.处])));
    for (const [f, x] of Object.entries(登记)) for (const 闸 of x.闸) expect(去注释(读(f)), `${f} 缺 ${闸}`).toContain(闸);
  });
});
