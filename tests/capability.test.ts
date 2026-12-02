import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { 能力, 能力表, 能力来源, 底线能力, 能力层级, 轻量预设, 注入授权读取, 注入开关读取, 授权模式判定, type 授权, type 授权状态 } from "@/lib/capability";

const 还原: Array<() => void> = [];
let 旧环境: string | undefined;
beforeEach(() => {
  旧环境 = process.env.CRM_ENTERPRISE;
  process.env.CRM_ENTERPRISE = "1";
});
afterEach(() => {
  while (还原.length) 还原.pop()!();
  if (旧环境 === undefined) delete process.env.CRM_ENTERPRISE;
  else process.env.CRM_ENTERPRISE = 旧环境;
});

const 全 = Object.values(能力表);
const 授 = (o: Partial<授权> = {}): 授权 => ({ 启用功能: [], ...o });
const 有效 = (o: Partial<授权>): 授权状态 => ({ 状态: "有效", 授权: 授(o) });
const 无效状态: Array<[string, 授权状态]> = [
  ["缺失", { 状态: "缺失", 原因: "x" }],
  ["签名不对", { 状态: "签名不对", 原因: "x" }],
  ["过期", { 状态: "过期", 原因: "x", 授权: 授({ 试验田: true, 启用功能: ["*"] }) }],
  ["格式错误", { 状态: "格式错误", 原因: "x" }],
  ["读不了", { 状态: "读不了", 原因: "x" }],
];

describe("能力注册表：五种授权状态", () => {
  it("有效 + 试验田：全开", () => {
    还原.push(注入授权读取(() => 有效({ 试验田: true })));
    expect(授权模式判定()).toBe("试验田");
    for (const k of 全) expect(能力(k)).toBe(true);
  });

  it("有效、非试验田：只开启用功能里列的", () => {
    还原.push(注入授权读取(() => 有效({ 启用功能: [能力表.项目] })));
    expect(授权模式判定()).toBe("按授权");
    expect(能力(能力表.项目)).toBe(true);
    expect(能力(能力表.AI助手)).toBe(false);
  });

  it("有效、非试验田、启用功能含 *：全开", () => {
    还原.push(注入授权读取(() => 有效({ 启用功能: ["*"] })));
    for (const k of 全) expect(能力(k)).toBe(true);
  });

  it.each(无效状态)("%s：按现状能力——现有功能照开关取值、不是全开授权", (_n, 状) => {
    还原.push(注入授权读取(() => 状));
    还原.push(注入开关读取((k) => (k === "coach-rec" ? false : undefined)));
    expect(授权模式判定()).toBe("现状");
    expect(能力(能力表.教练录音)).toBe(false); // 现有，开关关
    expect(能力(能力表.项目)).toBe(true); // 现有，开关没设 = 现状
  });

  it.each(无效状态)("%s：二阶段新增的能力一律关", (_n, 状) => {
    还原.push(注入授权读取(() => 状));
    const 旧 = 能力来源[能力表.教练话题];
    (能力来源 as Record<string, string>)[能力表.教练话题] = "新增";
    try {
      expect(能力(能力表.教练话题)).toBe(false);
      expect(能力(能力表.项目)).toBe(true);
    } finally {
      (能力来源 as Record<string, string>)[能力表.教练话题] = 旧;
    }
  });

  it("除「有效」以外的状态，授权里写了试验田 / * 也不会全开新增能力", () => {
    for (const [, 状] of 无效状态) {
      还原.push(注入授权读取(() => 状));
      expect(授权模式判定()).not.toBe("试验田");
      还原.pop()!();
    }
  });

  it("试验田必须严格等于布尔 true：字符串 \"true\" / \"false\" / 1 都不算", () => {
    for (const v of ["true", "false", 1, "yes"]) {
      const r = 注入授权读取(() => ({ 状态: "有效", 授权: { 试验田: v as unknown as boolean, 启用功能: [能力表.项目] } }));
      expect(授权模式判定()).toBe("按授权");
      expect(能力(能力表.AI助手)).toBe(false);
      expect(能力(能力表.项目)).toBe(true);
      r();
    }
  });

  it("到期只看授权状态：状态「有效」时授权里的到期日再早也不另判", () => {
    还原.push(注入授权读取(() => 有效({ 启用功能: ["*"], 到期: "2000-01-01" })));
    expect(能力(能力表.项目)).toBe(true);
  });

  it("开关关了某能力：只关它；试验田下开关照样生效", () => {
    还原.push(注入授权读取(() => 有效({ 试验田: true })));
    还原.push(注入开关读取((k) => (k === "ai-research" ? false : undefined)));
    expect(能力(能力表.AI调研)).toBe(false);
    expect(能力(能力表.渠道)).toBe(true);
  });

  it("授权没启用时，开关打开也救不回来", () => {
    还原.push(注入授权读取(() => 有效({ 启用功能: [] })));
    还原.push(注入开关读取(() => true));
    expect(能力(能力表.项目)).toBe(false);
  });

  it("默认（没注入）= 缺失 = 现状，不全开新增", () => {
    expect(授权模式判定()).toBe("现状");
  });

  it("非企业版：全部 false（含试验田授权）", () => {
    delete process.env.CRM_ENTERPRISE;
    还原.push(注入授权读取(() => 有效({ 试验田: true })));
    for (const k of 全) expect(能力(k)).toBe(false);
  });

  it("能力表：key 值唯一，每个 key 都标了 现有 / 新增", () => {
    expect(new Set(全).size).toBe(全.length);
    for (const k of 全) expect(["现有", "新增"]).toContain(能力来源[k]);
  });
});

describe("底线三层", () => {
  const 底线 = 底线能力;
  it("底线 = 查重留痕、回收站、审计", () => {
    expect([...底线].sort()).toEqual(["audit-log", "dedup-trace", "soft-delete"]);
  });
  it("非试验田授权（有效 / 五种状态里别的）：底线恒开，授权没列、开关关都关不掉", () => {
    还原.push(注入开关读取(() => false));
    const 状态: 授权状态[] = [有效({ 启用功能: [] }), ...无效状态.map(([, s]) => s)];
    for (const s of 状态) {
      const r = 注入授权读取(() => s);
      for (const k of 底线) expect(能力(k)).toBe(true);
      expect(能力(能力表.项目)).toBe(false); // 增强层照关
      r();
    }
  });
  it("试验田授权：底线保留开关取值", () => {
    还原.push(注入授权读取(() => 有效({ 试验田: true })));
    还原.push(注入开关读取((k) => (k === "audit-log" ? false : undefined)));
    expect(能力("audit-log")).toBe(false);
    expect(能力("soft-delete")).toBe(true);
  });
  it("非企业版：底线也 false", () => {
    delete process.env.CRM_ENTERPRISE;
    还原.push(注入授权读取(() => ({ 状态: "缺失", 原因: "x" })));
    for (const k of 底线) expect(能力(k)).toBe(false);
  });
  it("增强层全可关：开关关了就关（试验田、按授权、现状都一样）", () => {
    还原.push(注入开关读取(() => false));
    for (const s of [有效({ 试验田: true }), 有效({ 启用功能: ["*"] }), 无效状态[0][1]]) {
      const r = 注入授权读取(() => s);
      for (const k of 全.filter((x) => 能力层级(x) === "增强")) expect(能力(k)).toBe(false);
      r();
    }
  });
  it("轻量预设：覆盖全部 key，底线为 true", () => {
    expect(Object.keys(轻量预设).sort()).toEqual([...全].sort());
    for (const k of 底线) expect(轻量预设[k]).toBe(true);
  });
});
