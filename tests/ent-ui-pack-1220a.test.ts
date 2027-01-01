/**
 * 1220a UI 小包静态守门（T-0471 / T-0472 / T-0417）：
 * - 余下的表单没填好：红字在格下，保存键不再浮第二句（写 没填好话 + 原因在别处）
 * - 看板卡读屏字：没有金额可读时不写「¥ 0」
 * - 阶段页签条：切换后当前页签滚进可见区
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { 没填好话, 没填好话数, 是没填好话 } from "../src/lib/form-validation";

const 读 = (p: string) => readFileSync(p, "utf8");
const A = "src/app/(app)/";
const 路 = (f: string) => (f.startsWith("components/") ? "src/" : A) + f;

describe("T-0471 余下表单：没填好红字在格下，键不浮第二句", () => {
  const 们: [string, number][] = [
    ["customers/[id]/ContactForm.tsx", 1],
    ["components/customer/PlanForm.tsx", 1],
    ["components/customer/TaskForm.tsx", 1],
    ["customers/[id]/CompletePlanModal.tsx", 1],
    ["customers/[id]/ContractForm.tsx", 1],
    ["components/project/BlockerPanel.tsx", 2],
  ];
  for (const [f, 个] of 们) {
    it(f, () => {
      const s = 读(路(f));
      expect(s).not.toMatch(/有[几一]项没填好，看标红的/);
      // 两种写法都算：只认没填好话；或再加「服务端原因已写到格下 / 按钮上方」（T-0916，lib/form-reject）；或再加「缺手机号写在方式格下」（T-0958）
      expect((s.match(/原因在别处=\{(?:是没填好话|\(因\) => 拒\.原因在别处\(因\) \|\| 是没填好话\(因\)|\(因\) => 是没填好话\(因\) \|\| 是缺手机号\(因\))\}/g) ?? []).length).toBeGreaterThanOrEqual(个);
    });
  }
});

describe("T-0417 看板卡读屏字不带「¥ 0」", () => {
  it("零金额且没待核时 aria-label 不拼金额", () => {
    const s = 读(A + "projects/ProjectsView.tsx");
    expect(s).toContain("读屏金额");
    expect(s).not.toMatch(/aria-label=\{`[^`]*\$\{金额\(订单展示金额\(r\)\.数, 订单展示金额\(r\)\.币种\)\}/);
  });
});

describe("T-0471 阶段页签条自动滚", () => {
  it("切换后把当前页签滚进条内（只动条的横向，不带整页）", () => {
    const s = 读(A + "projects/[id]/ProjectStages.tsx");
    expect(s).toContain("页签条");
    expect(s).toMatch(/页签条[\s\S]{0,600}条\.scrollLeft = 页签到/);
  });
});

describe("T-0472 徽章颜色、千分位", () => {
  it("级别章：S 不用红（墨色实心），A 不用红（蓝），红只留给危险", () => {
    const css = 读("src/app/styles/05-record.css");
    const 行 = (k: string) => css.split("\n").find((l) => l.startsWith(`.cust-level-${k} `)) ?? "";
    expect(行("S")).not.toContain("--danger");
    expect(行("A")).not.toContain("--danger");
    expect(行("S")).toContain("--ink");
    expect(行("B")).not.toContain("--warning");
    expect(行("B")).not.toContain("--danger");
  });
  it("数字滚动默认格式带千分位", () => {
    expect(读("src/components/CountUp.tsx")).toContain('(Math.round(n) || 0).toLocaleString("en-US")');
  });
  it("数字滚动：负零不写成「-0」", () => {
    expect(读("src/components/CountUp.tsx")).toContain("|| 0");
    expect((Math.round(-0.3) || 0).toLocaleString("en-US")).toBe("0");
  });
});

describe("1220a 审修：焦点、「有几项」按实际个数", () => {
  it("ContactForm 校验没过时焦点跳到第一处没填好的格", () => {
    const s = 读(A + "customers/[id]/ContactForm.tsx");
    expect(s).toContain("跳到第一处(form)");
    expect(s).toMatch(/set两格红\(true\);[\s\S]{0,200}跳到第一处\(form\)/);
  });
  it("没填好话数：一处写「一项」，多处写「几项」，保存键都认得", () => {
    expect(没填好话数(1)).toBe("有一项没填好，看标红的");
    expect(没填好话数(2)).toBe(没填好话);
    expect(是没填好话(没填好话数(1))).toBe(true);
    expect(是没填好话(没填好话)).toBe(true);
    expect(是没填好话("别的")).toBe(false);
  });
  it("BlockerPanel 按实际没填的个数写", () => {
    const s = 读("src/components/project/BlockerPanel.tsx");
    expect(s).toContain("没填好话数(1)");
    expect(s).toMatch(/没填好话数\(\(缺方案 \? 1 : 0\) \+ \(缺结果 \? 1 : 0\)\)/);
  });
});
