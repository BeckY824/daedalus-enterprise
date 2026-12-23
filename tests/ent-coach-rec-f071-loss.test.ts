/**
 * F-071 丢段修复（不开浏览器、不连库）：按路径读面板源码，守住四处约定。
 *   - 录着（按住、点按都一样）挂 beforeunload；等片传完（收）时也挂
 *   - 第一段被拒：提示写明已传的在草稿条里，并 router.refresh()
 *   - /drop 只经 丢或存：飞书录出错、开录抛错都不再直接 drop
 */
import { 被拒话, 能另存的段 } from "@/components/CoachRecorder/panel-util";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const 源 = readFileSync("src/components/CoachRecorder/HoldToTalkPanel.tsx", "utf8");

it("beforeunload 不再只限点按；收（等传完）也挂", () => {
  expect(源).not.toMatch(/if \(式 === "点按"\) window\.addEventListener\("beforeunload"/);
  // 挂载条件含「录」「收」两态：各有一个 effect 在该阶才挂，且都成对摘掉
  expect(源).toMatch(/if \(阶 !== "录"\) return;[\s\S]*?addEventListener\("beforeunload"[\s\S]*?removeEventListener\("beforeunload"/);
  expect(源).toMatch(/if \(阶 !== "收"\) return;[\s\S]*?addEventListener\("beforeunload"[\s\S]*?removeEventListener\("beforeunload"/);
});

it("传片被拒：每种 4xx 都说原因和怎么办（T-0871）；面板用这一句、刷新草稿条，不发 drop", () => {
  const 状 = (错码: number, 错本应用 = true) => ({ 待传字节: 1, 速度: null, 慢: false, 重试中: false, 错: "原因", 错码, 错本应用, 停了: false, 待登录: false, 已传片: 0 });
  // [状态码, 本应用明说, 段, 存不下, 要有, 不许有]
  const 例: [number, boolean, number, boolean, string[], string[]][] = [
    [413, true, 1, false, ["另存这段录音", "传录音文件"], ["接着传", "前面录的还在"]],
    [415, true, 2, false, ["另存这段录音", "前面录的还在", "保存已传的"], ["接着传"]],
    [403, true, 1, false, ["恢复以后到草稿条点「接着传」", "另存这段录音"], ["再传也不会收"]],
    [409, true, 2, false, ["草稿条", "接着传", "这个窗口不能再录"], ["再传也不会收"]],
    [413, false, 1, false, ["草稿条", "接着传"], ["再传也不会收"]],
    [413, false, 1, true, ["存不下", "关掉这个窗口就没了", "另存这段录音"], ["留在这台设备上"]],
  ];
  for (const [码, 本, 段, 存不下, 有, 没有] of 例) {
    const 话 = 被拒话(状(码, 本), { 段, 存不下 });
    expect(话).toContain("录音已停下，这一段没传上去（原因）");
    for (const x of 有) expect(话, `${码} ${本} 段${段} 存不下=${存不下}`).toContain(x);
    for (const x of 没有) expect(话, `${码} ${本} 段${段} 存不下=${存不下}`).not.toContain(x);
  }
  const i = 源.indexOf("if (末.错) {");
  expect(i).toBeGreaterThan(0);
  const 块 = 源.slice(i, 源.indexOf("const 秒 = Math.round", i));
  expect(块).toContain("被拒话(末");
  expect(块).toContain("router.refresh()");
  expect(块).not.toContain("/drop`");
});

it("能另存的段：从第 0 片起连着的才给（中间的片没有文件头）；乱序照片号排", () => {
  const 片 = (段: number, 号: number) => ({ 段, 片: 号, 数据: new Blob([String(号)]) });
  expect(能另存的段([片(2, 1), 片(2, 0), 片(3, 1), 片(4, 0), 片(4, 2)]).map((x) => [x.段, x.片们.length])).toEqual([[2, 2]]);
});

it("/drop 只出现在取消 / 太短、（丢或存 里 drop 分支）；传片被拒不发（T-0871）；飞书录出错、开录抛错走 丢或存", () => {
  // 直接调 /drop 的位置：取消 / 太短 分支（丢）；其余都经 丢或存
  const 行 = 源.split("\n");
  const 处 = 行.map((l, n) => (l.includes("/drop`") ? n : -1)).filter((n) => n >= 0);
  const 前文 = (n: number) => 行.slice(Math.max(0, n - 12), n + 1).join("\n");
  const 在 = (n: number) => (/if \(丢\) \{/.test(前文(n)) ? "取消太短" : /async function 丢或存/.test(前文(n)) ? "丢或存" : "别处");
  const 各 = 处.map(在);
  expect(各).not.toContain("别处");
  expect(各).toEqual(["取消太短"]);
  // 飞书录出错、开录抛错：调用点都带队列已传片数走 丢或存
  // 守：两处调用点仍然带「队列已传片数」走 丢或存（已传的不丢）；第三个参数是这一次录音的幂等号，让服务端认得是同一次
  expect(源).toMatch(/await 丢或存\(id, x\.队列\.状态\(\)\.已传片, x\.令牌\)/);
  expect(源).toMatch(/await 丢或存\(id, 队列\.状态\(\)\.已传片, 令牌\)/);
  // 丢或存 本体已搬到 panel-util.ts：那里仍按已传片数决定 finish / drop
  expect(readFileSync("src/components/CoachRecorder/panel-util.ts", "utf8")).toMatch(/async function 丢或存[\s\S]{0,200}丢段怎么办\(已传片\)/);
});

it("409 且这条在别处已放弃 / 已待提交（结束）：不提「接着传」「传录音文件」，只指面板里真有的「另存这段录音」；存不下的说关掉就没了（T-0871）", () => {
  const 状 = { 待传字节: 1, 速度: null, 慢: false, 重试中: false, 错: "这条录音已经放弃了", 错码: 409, 错本应用: true, 停了: false, 待登录: false, 已传片: 1 };
  for (const 段 of [1, 2]) for (const 存不下 of [false, true]) {
    const 话 = 被拒话(状, { 段, 存不下, 结束: true });
    expect(话).toContain("请先在这里点「另存这段录音」");
    for (const x of ["接着传", "传录音文件", "保存已传的", "草稿条"]) expect(话, `段${段} 存不下=${存不下}`).not.toContain(x);
    expect(话.includes("关掉这个窗口就没了")).toBe(存不下);
    expect(话.includes("这台设备上")).toBe(!存不下);
  }
});

it("项目进了公海 / 被删 / 没权限：先说真原因再说另存，不说「已经放弃了」「在别处已经结束」", () => {
  const 状 = (错: string, 错码: number) => ({ 待传字节: 1, 速度: null, 慢: false, 重试中: false, 错, 错码, 错本应用: true, 停了: false, 待登录: false, 已传片: 1 });
  for (const [因, 码] of [["项目进了公海", 409], ["项目已删除", 409], ["你没有权限再录这个项目", 403]] as const) {
    expect(被拒话(状(因, 码), { 段: 1, 存不下: false, 结束: 码 === 409 })).toBe(`${因}，录音已停下。先点「另存这段录音」存成文件，再关窗口`);
    expect(被拒话(状(因, 码), { 段: 2, 存不下: true, 结束: true })).toBe(`${因}，录音已停下。先点「另存这段录音」存成文件，再关窗口；这台设备存不下它，关掉就没了`);
  }
});
