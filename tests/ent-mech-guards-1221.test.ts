/**
 * 机制表四条新行的测试 ID 守卫（T-0685，1221A）：锁住现状，不开发新功能。
 * 行文见 05-反馈与复盘/客户-Even/权限落地规划-V3.5.1-*.md；mech_check 按 ID 出现在 tests 里算已测。
 * 纯静态读源码，不碰库、不读时钟。
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

const 根 = path.join(__dirname, "..");
const 读 = (p: string) => readFileSync(path.join(根, p), "utf8");

describe("P-全局-19 找回密码弱网本版不做；授权到期只显示有效期，不按日子触发", () => {
  it("源码里没有「弱网」找回入口；license-view 只转格式不读时钟、不与现在比较", () => {
    const 命中: string[] = [];
    const 扫 = (d: string) => {
      for (const e of readdirSync(path.join(根, d), { withFileTypes: true })) {
        const p = `${d}/${e.name}`;
        if (e.isDirectory()) { if (e.name !== "generated") 扫(p); }
        else if (/\.(ts|tsx)$/.test(e.name) && readFileSync(path.join(根, p), "utf8").includes("弱网")) 命中.push(p);
      }
    };
    扫("src");
    expect(命中, "P-全局-19 期望源码无「弱网」找回").toEqual([]);
    const 视 = 读("src/lib/license-view.ts");
    expect(视, "到期只原样显示，不读现在").not.toMatch(/Date\.now\(|new Date\(\)/);
    expect(视).toContain("不与现在比较");
  });
});

describe("P-界面-78 UI 改版直接替换现有界面：不做开关、不并存旧界面", () => {
  it("开关表和设置页里没有「新界面 / 旧界面 / 切回旧版」类开关", () => {
    const 表 = 读("src/lib/enterprise/switch-table.ts");
    expect(表, "P-界面-78 期望开关表无界面版本开关").not.toMatch(/新界面|旧界面|切回旧|旧版界面|UI改版/);
    const 设置目录 = path.join(根, "src/app/(app)/settings");
    for (const f of readdirSync(设置目录).filter((n) => /\.tsx$/.test(n))) {
      expect(readFileSync(path.join(设置目录, f), "utf8"), `${f} 期望无界面版本开关`).not.toMatch(/切回旧版|新旧界面|旧界面开关/);
    }
  });
});

describe("P-界面-79 手机客户列表不补批量转让", () => {
  it("DataList 手机卡片那段没有勾选框 / 批量入口；客户页手机卡只有名字、节点、负责人、跟进、操作", () => {
    const 列表 = 读("src/components/DataList.tsx");
    const 起 = 列表.indexOf("{卡行 && 手机卡 && (");
    expect(起, "找到手机卡片渲染段").toBeGreaterThan(0);
    const 卡段 = 列表.slice(起, 起 + 3500);
    expect(卡段, "P-界面-79 手机卡片段期望无勾选 / 批量").not.toMatch(/Checkbox|rowSelection|批量|转让/);
    const 客户页 = 读("src/app/(app)/customers/CustomersView.tsx");
    const m = 客户页.match(/手机卡=\{\{([^}]*)\}\}/);
    expect(m, "客户页传了手机卡").not.toBeNull();
    expect(m![1], "手机卡只含约定五格").not.toMatch(/批量|转让|勾选/);
  });
});

describe("P-界面-80 项目管理看板（占位，现状不开发）", () => {
  it("占位，现状不开发：源码里没有「项目管理看板」入口或路由（Even 发规划后再定，E-1139 四）", () => {
    expect(existsSync(path.join(根, "src/app/(app)/project-board"))).toBe(false);
    expect(读("src/lib/enterprise/switch-table.ts")).not.toContain("项目管理看板");
  });
});
