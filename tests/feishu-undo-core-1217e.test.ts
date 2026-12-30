import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 读 = (p: string) => readFileSync(p, "utf8");

describe("1217e：网页撤销与飞书卡撤销共用一份", () => {
  it("共用文件导出 读未变跟进 / 撤这条", async () => {
    const m = await import("@/packs/feishu/lib/feishu-undo-core");
    expect(typeof m.读未变跟进).toBe("function");
    expect(typeof m.撤这条).toBe("function");
  });
  it("飞书卡和网页都从共用文件调，自己不再写撤销 / 判变动", () => {
    const 卡 = 读("src/packs/feishu/lib/feishu-card-action.ts");
    const 页 = 读("src/packs/feishu/lib/feishu-page-flow.ts");
    for (const 源 of [卡, 页]) {
      expect(源).toContain("feishu-undo-core");
      expect(源).not.toContain("undoProposal");
      expect(源).not.toMatch(/data:\s*\{\s*status:\s*"discarded"/);
    }
    expect(页).not.toContain("f.content !== 态.写入内容");
  });
});
