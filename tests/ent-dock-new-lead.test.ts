import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { 这一家的工具 } from "@/lib/agent/run";

const 读 = (p: string) => readFileSync(path.resolve(p), "utf8");

// 卡的真渲染在 ent-dock-new-lead.ui.test.ts；这里守它装不进去的两处接线和发给模型的说明
describe("右侧面板新建线索卡（T-1380）", () => {
  it("首页和面板走同一个取数函数", () => {
    expect(读("src/app/(app)/dashboard/page.tsx")).toContain("取新线索卡数据(user)");
    expect(读("src/app/(app)/dashboard/new-lead-data.ts")).toContain("取新线索卡数据(await requireUser())");
  });
  it("面板两处对话都传取到的几格，打开面板才取", () => {
    const dock = 读("src/components/AiDock.tsx");
    expect(dock.match(/<HomeChat[\s\S]*?\{\.\.\.新线索\}/g)).toHaveLength(2);
    expect(dock).toContain("useDockNewLead(企业版 && pathname !== \"/dashboard\", 开着,");
  });
  it("只用项目时发给模型的 propose_lead 说明：分配方式改不了，不要说已填", () => {
    const 说明 = 这一家的工具({ projectMode: true }, true).TOOL_MAP.get("propose_lead")!.description;
    expect(说明).toMatch(/分配方式.*当前进程你改不了.*不要说已经填好/);
  });
});
