import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { 页面表 } from "@/lib/use-count-pages";

/**
 * P-界面-77 / E-905 守卫：用户能看到的文案里不再出现「挂靠」，指这一页叫「重复客户处理」。
 * 范围（全仓字面量误报太多：联系人「挂靠」是另一个功能、数据库值 / 通知 key / 注释都不改）：
 *   1. src/lib/enterprise/repeat-inquiry-v1.ts 里所有 notify 调用
 *   2. src/lib/enterprise/attach-approval.ts 里所有 notify / 记或发 的 title / body 字符串
 *   3. src/app/(app)/projects/attach 目录下 .tsx 的字符串字面量与 JSX 文本（剔除注释）
 *   4. nav.ts 的页名、设置审计页标签
 *   5. use-count-pages.ts 的页名（设置 → 功能使用情况里看得到）
 */
const 根 = process.cwd();
const 读 = (p: string) => readFileSync(join(根, p), "utf8");
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\s\/\/ .*$/gm, "");

function 递归(目录: string): string[] {
  return readdirSync(join(根, 目录)).flatMap((n) => {
    const p = `${目录}/${n}`;
    return statSync(join(根, p)).isDirectory() ? 递归(p) : [p];
  });
}

const 字面量们 = (s: string) => s.match(/"(?:[^"\\\n]|\\.)*"|`(?:[^`\\]|\\.)*`|'(?:[^'\\\n]|\\.)*'/g) ?? [];

/** 带 notify( / title: / body: / error: 的行里的字符串字面量（不看变量名、函数名、kind / key 值） */
function 文案(src: string, 关键 = /\bnotify\(|\btitle:|\bbody:|\berror:/): string[] {
  return 去注释(src).split(/\n/).filter((l) => 关键.test(l)).flatMap(字面量们);
}

describe("用户可见文案不含「挂靠」（E-905）", () => {
  it("重复咨询 v1 的通知", () => {
    const 们 = 文案(读("src/lib/enterprise/repeat-inquiry-v1.ts"));
    expect(们.length).toBeGreaterThan(5);
    for (const l of 们) expect(l).not.toContain("挂靠");
  });
  it("attach-approval 发出的通知 title / body、报错", () => {
    const 行们 = 文案(读("src/lib/enterprise/attach-approval.ts"), /\btitle:|\bbody:|\berror:/);
    // 审批结果那两条通知随审批去掉（T-0554），剩进公海、自动关闭两条
    expect(行们.length).toBeGreaterThan(4);
    for (const l of 行们) expect(l).not.toContain("挂靠");
  });
  it("attach-approval 的合并通知类名（简种 第二个参数，进「… N 条」标题）", () => {
    const 类名们 = [...去注释(读("src/lib/enterprise/attach-approval.ts")).matchAll(/简种\(\s*"[^"]*"\s*,\s*("[^"]*")/g)].map((m) => m[1]);
    expect(类名们.length).toBeGreaterThan(0);
    for (const l of 类名们) expect(l).not.toContain("挂靠");
  });
  it("projects/attach 目录的 tsx 里字符串与 JSX 文本", () => {
    const 文件 = 递归("src/app/(app)/projects/attach").filter((f) => f.endsWith(".tsx"));
    expect(文件.length).toBeGreaterThan(0);
    for (const f of 文件) {
      const s = 去注释(读(f));
      const 字面量 = 字面量们(s);
      const jsx文本 = s.match(/>[^<>{}\n]*[一-龥][^<>{}\n]*</g) ?? [];
      for (const t of [...字面量, ...jsx文本]) expect(`${f}: ${t}`).not.toContain("挂靠");
    }
  });
  it("联系人关联其他客户这块（按钮、toast、报错、审计摘要 / 字段标签、合并提示）", () => {
    const 文件们 = [
      "src/app/(app)/customers/[id]/ContactLinks.tsx",
      "src/app/(app)/customers/[id]/contact-link-actions.ts",
      "src/app/(app)/customers/[id]/MergeHost.tsx",
      "src/app/(app)/customers/[id]/RecordView.tsx",
      "src/lib/enterprise/merge-hints.ts",
      "src/lib/enterprise/customer-merge.ts",
      "src/lib/enterprise/contact-merge.ts",
      "src/lib/enterprise/project-move-customer.ts",
    ];
    for (const f of 文件们) {
      const s = 去注释(读(f));
      // 模板字符串里 ${…} 是代码（引用的常量名带「挂靠」不算文案）
      const 字面量 = 字面量们(s).map((t) => t.replace(/\$\{[^}]*\}/g, ""));
      const jsx文本 = s.match(/(?<![=-])>[^<>{}\n]*[一-龥][^<>{}\n]*</g) ?? [];
      expect(字面量.length).toBeGreaterThan(0);
      for (const t of [...字面量, ...jsx文本]) expect(`${f}: ${t}`).not.toContain("挂靠");
    }
  });
  it("功能使用情况里的页名", () => {
    for (const [键, , 名] of 页面表) expect(`${键}: ${名}`).not.toContain("挂靠");
    // 键不改：改了历史计数就断了
    expect(页面表.find(([键]) => 键 === "page-proj-attach")).toEqual(["page-proj-attach", "/projects/attach", "打开重复客户处理页"]);
  });
  it("页名与审计页标签叫「重复客户处理」", () => {
    expect(读("src/lib/enterprise/nav.ts")).toContain('"/projects/attach")) return "重复客户处理"');
    expect(读("src/app/(app)/settings/AuditTab.tsx")).toContain('EntDupeHit: "重复客户处理"');
    expect(读("src/app/(app)/projects/attach/AttachView.tsx")).toContain('title="重复客户处理"');
  });
});
