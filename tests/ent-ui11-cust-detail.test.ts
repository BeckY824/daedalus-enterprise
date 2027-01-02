/**
 * UI-11（2-二-2a/b/c/d/e，客户详情视觉与 bug）守卫：
 * 样式在页级 detail-1210.css（热点 globals.css / styles/* 不动），结构按源码核；不依赖今天的日期。
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import { 教练发起标签 } from "@/packs/coach/lib/coach-topic";
import { 发起标 } from "@/packs/coach/ui/projects/id/CoachTopics";
import { 客户详情待办 } from "@/components/project/card-names";

const 读 = (p: string) => fs.readFileSync(p, "utf8");
const 页 = "src/app/(app)/customers/[id]";
const css = 读("src/components/customer/detail-1210.css");
const rv = 读(`${页}/RecordView.tsx`);

describe("页级 CSS 挂在两个页面上（不放组件里：界面用例的打包不认 css）", () => {
  it("客户详情页、项目详情页各引一次", () => {
    expect(读(`${页}/page.tsx`)).toContain('import "@/components/customer/detail-1210.css";');
    expect(读("src/app/(app)/projects/[id]/page.tsx")).toContain('detail-1210.css";');
  });
});

describe("2-二-2a 步骤条出口 / 已停留", () => {
  it("出口在节点排上时不再套右缘渐隐，改由出口左侧垫片渐隐", () => {
    expect(css).toMatch(/\.proj-stage-nodes\.fade-r:has\(> \.proj-stage-exit\) \{ -webkit-mask-image: none/);
    expect(css).toContain(".proj-stage-exit::before");
  });
  it("当前步骤居中时扣掉出口宽", () => {
    const 源 = 读("src/app/(app)/projects/[id]/ProjectStages.tsx");
    expect(源).toContain("const 可见 = ol.clientWidth - 出口宽;");
    expect(源).toContain("当前.offsetLeft - (可见 - 当前.offsetWidth) / 2"); // 真页量法在 ui25-measure「流程条」
  });
});

describe("2-二-2b 待办拆组", () => {
  it("标题不再写「所有待办」", () => {
    expect(客户详情待办).toBe("待办");
  });
  it("有同事计划 / 同事待办才分「我的待办」「同事计划」两组，同事组默认收着", () => {
    expect(rv).toContain('组头("我的待办"');
    expect(rv).toContain('组头("同事计划"');
    expect(rv).toMatch(/const \[同事组开, set同事组开\] = useState\(false\)/);
    expect(rv).toMatch(/const \[我的组开, set我的组开\] = useState\(true\)/);
    expect(rv).toContain("同事组数 > 0 &&");
  });
});

describe("2-二-2c 长备注 / 元信息", () => {
  it("备注 2 行省略，元信息项目 / 商机名至少留 7em", () => {
    expect(css).toMatch(/\.rec-field-clamp:not\(\.is-open\) \{ -webkit-line-clamp: 2; line-clamp: 2; \}/);
    expect(css).toContain("min-width: 7em");
  });
});

describe("2-二-2d 点评徽章 / 计数即时", () => {
  it("徽章按发起身份：上级类写身份，教练和推不出的写「教练发起」", () => {
    expect(发起标("实线上级")).toBe("实线上级");
    expect(发起标("虚线上级")).toBe("虚线上级");
    expect(发起标("条线总管理")).toBe("条线总管理");
    expect(发起标("系统管理员")).toBe("系统管理员");
    expect(发起标("销售教练")).toBe(教练发起标签);
    expect(发起标("—")).toBe(教练发起标签);
  });
  it("新记沟通保存后就地读回这一条（计数立即 +1）", () => {
    expect(rv).toContain("onSaved={(新id) => {");
    expect(rv).toContain("history.refreshRow(新id)");
    expect(读(`${页}/FollowUpForm.tsx`)).toContain("onSaved: (新id?: string) => void;");
  });
});

describe("2-二-2e 新建卡点弹窗", () => {
  it("挂在哪条沟通：已选和候选都一行省略，下拉不超视口", () => {
    expect(css).toContain(".pd-blk-pop { max-width: min(480px, calc(100vw - 32px)); }");
    expect(读("src/components/project/BlockerPanel.tsx")).toContain('classNames={{ popup: { root: "pd-blk-pop" } }}');
  });
});
