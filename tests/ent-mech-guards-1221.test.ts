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
    for (const 设置目录 of ["src/app/(app)/settings", "src/components/settings"].map((d) => path.join(根, d))) {
      const 文件们 = readdirSync(设置目录).filter((n) => /\.tsx$/.test(n));
      expect(文件们.length, `${设置目录} 一个文件都没扫到：目录挪了就改名单`).not.toBe(0);
      for (const f of 文件们) expect(readFileSync(path.join(设置目录, f), "utf8"), `${f} 期望无界面版本开关`).not.toMatch(/切回旧版|新旧界面|旧界面开关/);
    }
  });
});

describe("P-界面-79 手机客户列表可勾选、批量条只放「转让给同事」", () => {
  it("客户页手机卡的批量条只调批量转让钮，不放退回公海、删除、领取；没有批量转让权的不摆", () => {
    const 客户页 = 读("src/app/(app)/customers/CustomersView.tsx");
    const 起 = 客户页.indexOf("手机卡={到期手机卡(");
    expect(起, "客户页传了手机卡").toBeGreaterThan(0);
    const 卡段 = 客户页.slice(起, 客户页.indexOf("})}", 起));
    expect(卡段, "没有批量转让权（摆批量转让 为假）时手机不摆批量条").toMatch(/批量: 摆批量转让 \? /);
    expect(卡段, "手机批量条放的是批量转让钮").toContain("批量转让钮(");
    expect(卡段, "手机批量条不放别的批量动作").not.toMatch(/退回|放入公海|删除|领取|分配/);
  });
  it("谁能勾和电脑同一判断：不可勾 只写一处，手机卡不另传", () => {
    const 客户页 = 读("src/app/(app)/customers/CustomersView.tsx");
    expect(客户页.split("不可勾={").length - 1).toBe(1);
  });
});

describe("P-界面-80 项目管理看板（占位，现状不开发）", () => {
  it("占位，现状不开发：源码里没有「项目管理看板」入口或路由（Even 发规划后再定，E-1139 四）", () => {
    expect(existsSync(path.join(根, "src/app/(app)/project-board"))).toBe(false);
    expect(读("src/lib/enterprise/switch-table.ts")).not.toContain("项目管理看板");
  });
});
