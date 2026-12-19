/**
 * T-0581 写库脚本共用：空跑 ID 清单差分 + 时间参数必须带时区（scripts/ent-batch-dry-diff.ts）。
 * 路径写全（related-tests 按路径选用例）：scripts/ent-batch-dry-diff.ts
 * 时间一律由固定注入的毫秒基准推出，不写日历日期字面量（红线 3）。
 */
import { describe, it, expect } from "vitest";
import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { 差分, 写ID清单, 读ID清单, 核对清单或抛, 解析带时区时间, 北京日界 } from "../scripts/ent-batch-dry-diff";

const 基准 = 1_750_000_000_000; // 固定注入的时钟
const 元 = { 脚本: "ent-x.ts", 批次: "x-1", 依据: "E-1", 生成于: 基准 };
const 临时 = () => mkdtempSync(path.join(tmpdir(), "dry-diff-"));
/** 把毫秒按给定分钟偏移写成 ISO 带偏移串（测试造输入用） */
const 带偏移 = (ms: number, 偏分: number) => {
  const s = new Date(ms + 偏分 * 60e3).toISOString().slice(0, 19);
  const a = Math.abs(偏分);
  return `${s}${偏分 === 0 ? "Z" : `${偏分 < 0 ? "-" : "+"}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`}`;
};

describe("差分：空跑 101 vs 真写 100", () => {
  it("一致 → 空", () => expect(差分(["b", "a"], ["a", "b"])).toEqual({ 多: [], 少: [] }));
  it("真写少一条 → 少里列出那条 id（期望 少=[c9]）", () => {
    const 空跑 = Array.from({ length: 101 }, (_, i) => `c${i}`);
    const 真写 = 空跑.filter((x) => x !== "c9");
    expect(差分(空跑, 真写)).toEqual({ 多: [], 少: ["c9"] });
  });
  it("真写多一条 → 多里列出", () => expect(差分(["a"], ["a", "z"])).toEqual({ 多: ["z"], 少: [] }));
});

describe("清单落盘与核对", () => {
  it("落盘排序去重、条数对；一致放行", () => {
    const d = 临时();
    try {
      const f = path.join(d, "ids.json");
      写ID清单(f, 元, ["b", "a", "a"]);
      expect(JSON.parse(readFileSync(f, "utf8"))).toMatchObject({ 条数: 2, ids: ["a", "b"], 脚本: "ent-x.ts", 批次: "x-1" });
      expect(读ID清单(f).ids).toEqual(["a", "b"]);
      expect(核对清单或抛(f, "ent-x.ts", ["b", "a"]).条数).toBe(2);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it("不一致抛错，信息带多 / 少的 id 和『整单回滚』", () => {
    const d = 临时();
    try {
      const f = path.join(d, "ids.json");
      写ID清单(f, 元, ["a", "b", "c"]);
      expect(() => 核对清单或抛(f, "ent-x.ts", ["a", "b", "z"])).toThrow(/整单回滚.*真写多出 1 条：z.*真写少了 1 条：c/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it("清单属于别的脚本 / 不是清单 → 抛", () => {
    const d = 临时();
    try {
      const f = path.join(d, "ids.json");
      写ID清单(f, 元, ["a"]);
      expect(() => 核对清单或抛(f, "ent-other.ts", ["a"])).toThrow(/不是 ent-other.ts/);
      expect(() => 读ID清单(path.join(d, "没有.json"))).toThrow(/读不了/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
});

describe("时间参数必须带时区", () => {
  it("带 +08:00 / Z / -05:00 都解析成同一时刻", () => {
    const 整 = Math.floor(基准 / 1000) * 1000;
    for (const 偏 of [480, 0, -300]) expect(解析带时区时间(带偏移(整, 偏)), `偏移 ${偏}`).toBe(整);
  });
  it.each([
    ["不带时区", (m: number) => new Date(m).toISOString().slice(0, 19)],
    ["只有日期", (m: number) => new Date(m).toISOString().slice(0, 7) + "-01"],
    ["偏移没冒号", (m: number) => new Date(m).toISOString().slice(0, 19) + "+0800"],
    ["空串", () => ""],
  ])("%s → 拒，提示里有『时区』", (_n, 造) => {
    expect(() => 解析带时区时间(造(基准))).toThrow(/时区/);
  });
  it("不存在的时刻（25 点）拒", () => {
    expect(() => 解析带时区时间(new Date(基准).toISOString().slice(0, 11) + "25:00:00+08:00")).toThrow(/真实存在/);
  });
});

describe("北京日界", () => {
  it("北京 23:30 与次日 00:30 分属两天，止 = 次日起", () => {
    const 零点 = 北京日界(基准).起; // 基准所在北京日的 0 点
    const 前 = 北京日界(零点 - 30 * 60e3), 后 = 北京日界(零点 + 30 * 60e3);
    expect(前.止, "23:30 的日界止 = 次日 0 点").toBe(零点);
    expect(后.起, "00:30 的日界起 = 当日 0 点").toBe(零点);
    expect(后.止 - 后.起).toBe(24 * 3600e3);
  });
  it("日界不随机器时区：零点换成北京时间正好是 00:00", () => {
    const { 起 } = 北京日界(基准);
    expect(new Date(起 + 8 * 3600e3).toISOString().slice(11, 19)).toBe("00:00:00");
  });
});
