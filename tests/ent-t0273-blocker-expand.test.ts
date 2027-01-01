/**
 * T-0273：保存卡点后展开「卡点」那一块（客户详情嵌入版叫「当前卡点」）。
 * 结构按源码核：新建卡点框有 on存好 回调、保存成功时在关框前调；项目详情把它接到 set卡点开(true)。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 读 = (f: string) => fs.readFileSync(path.resolve(__dirname, "../src", f), "utf8");

describe("保存卡点后展开卡点块", () => {
  it("PublishBlockerModal：保存成功在关框前调 on存好", () => {
    expect(读("components/project/BlockerPanel.tsx")).toMatch(/成了=\{\(\) => \{ 稿\.存好了\(\); on存好\?\.\(\); onClose\(\); \}\}/);
  });
  it("ProjectDetail：on存好 接到 set卡点开(true)", () => {
    expect(读("app/(app)/projects/[id]/ProjectDetail.tsx")).toContain("on存好={() => set卡点开(true)}");
  });
});
