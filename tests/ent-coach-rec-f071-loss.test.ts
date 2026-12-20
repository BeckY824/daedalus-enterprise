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
  // 挂载条件含「录」「收」两态：各有一个 effect 在该阶才挂，且都成对摘掉
  expect(源).toMatch(/if \(阶 !== "录"\) return;[\s\S]*?addEventListener\("beforeunload"[\s\S]*?removeEventListener\("beforeunload"/);
  expect(源).toMatch(/if \(阶 !== "收"\) return;[\s\S]*?addEventListener\("beforeunload"[\s\S]*?removeEventListener\("beforeunload"/);
});

it("第一段被拒：提示带「草稿条」并 router.refresh()", () => {
  const i = 源.indexOf("第一段被拒");
  expect(i).toBeGreaterThan(0);
  const 段 = 源.slice(i, i + 400);
  expect(段).toContain("已传上去的在草稿条里");
  expect(段).toContain("router.refresh()");
});

it("/drop 只出现在取消 / 太短、补段被拒、（丢或存 里 drop 分支）；飞书录出错、开录抛错走 丢或存", () => {
  // 直接调 /drop 的位置：取消 / 太短 分支（丢）、补段被拒分支（x.段 > 1）；其余都经 丢或存
  const 行 = 源.split("\n");
  const 处 = 行.map((l, n) => (l.includes("/drop`") ? n : -1)).filter((n) => n >= 0);
  const 前文 = (n: number) => 行.slice(Math.max(0, n - 12), n + 1).join("\n");
  const 在 = (n: number) => (/if \(丢\) \{/.test(前文(n)) ? "取消太短" : /x\.段 > 1/.test(前文(n)) ? "补段被拒" : /async function 丢或存/.test(前文(n)) ? "丢或存" : "别处");
  const 各 = 处.map(在);
  expect(各).not.toContain("别处");
  expect(各).toEqual(expect.arrayContaining(["取消太短", "补段被拒"]));
  // 飞书录出错、开录抛错：调用点都带队列已传片数走 丢或存
  // 守：两处调用点仍然带「队列已传片数」走 丢或存（已传的不丢）；第三个参数是这一次录音的幂等号，让服务端认得是同一次
  expect(源).toMatch(/await 丢或存\(id, x\.队列\.状态\(\)\.已传片, x\.令牌\)/);
  expect(源).toMatch(/await 丢或存\(id, 队列\.状态\(\)\.已传片, 令牌\)/);
  // 丢或存 本体已搬到 panel-util.ts：那里仍按已传片数决定 finish / drop
  expect(readFileSync("src/components/CoachRecorder/panel-util.ts", "utf8")).toMatch(/async function 丢或存[\s\S]{0,200}丢段怎么办\(已传片\)/);
});
