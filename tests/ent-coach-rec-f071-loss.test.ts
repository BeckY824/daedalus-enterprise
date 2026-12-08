/**
 * F-071 丢段修复（不开浏览器、不连库）：按路径读面板源码，守住四处约定。
 *   - 录着（按住、点按都一样）挂 beforeunload；等片传完（收）时也挂
 *   - 第一段被拒：提示写明已传的在草稿条里，并 router.refresh()
 *   - /drop 只经 丢或存：飞书录出错、开录抛错都不再直接 drop
 */
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const 源 = readFileSync("src/components/CoachRecorder/HoldToTalkPanel.tsx", "utf8");

it("beforeunload 不再只限点按；收（等传完）也挂", () => {
  expect(源).not.toMatch(/if \(式 === "点按"\) window\.addEventListener\("beforeunload"/);
  expect((源.match(/addEventListener\("beforeunload"/g) ?? []).length).toBe(2);
  expect(源).toMatch(/if \(阶 !== "收"\) return;/);
});

it("第一段被拒：提示带「草稿条」并 router.refresh()", () => {
  const i = 源.indexOf("第一段被拒");
  expect(i).toBeGreaterThan(0);
  const 段 = 源.slice(i, i + 400);
  expect(段).toContain("已传上去的在草稿条里");
  expect(段).toContain("router.refresh()");
});

it("/drop 只剩两处直接调用（取消 / 太短、补段被拒）；飞书录出错、开录抛错走 丢或存", () => {
  expect((源.match(/\/drop`/g) ?? []).length).toBe(2);
  expect((源.match(/丢或存\(/g) ?? []).length).toBe(3); // 定义 + 2 个调用点
  expect(源).toContain("丢段怎么办(已传片)");
});
