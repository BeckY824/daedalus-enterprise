import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { 能力, 新功能开着, 能力表, 能力来源, 二阶段前已有, 恒开能力, 底线能力, 能力层级, 轻量预设, 新客户默认关, 注入能力来源, 注入授权读取, 注入开关读取, 授权模式判定, type 授权, type 授权状态 } from "@/lib/capability";
import { 新功能默认关 } from "@/lib/capability-data";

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
const 授 = (o: Partial<授权> = {}): 授权 => ({ 版本: 1, 客户: "测试", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: [], 签发时间: new Date().toISOString(), ...o });
const 有效 = (o: Partial<授权>): 授权状态 => ({ 状态: "有效", 授权: 授(o) });
const 无效状态: Array<[string, 授权状态]> = [
  ["缺失", { 状态: "缺失", 原因: "x" }],
  ["签名不对", { 状态: "签名不对", 原因: "x" }],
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
    还原.push(注入开关读取((k) => (k === "coach-recording" ? false : undefined)));
    expect(授权模式判定()).toBe("现状");
    expect(能力(能力表.教练录音)).toBe(false); // 现有，开关关
    expect(能力(能力表.项目)).toBe(true); // 现有，开关没设 = 现状
  });

  it.each(无效状态)("%s：二阶段新增的能力一律关（开关显式 true 也救不回）", (_n, 状) => {
    还原.push(注入授权读取(() => 状));
    还原.push(注入开关读取(() => true));
    还原.push(注入能力来源({ "coach-topic": "新增" }));
    expect(能力(能力表.教练话题)).toBe(false);
    expect(能力(能力表.项目)).toBe(true);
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
      const r = 注入授权读取(() => ({ 状态: "有效", 授权: { ...授(), 试验田: v as unknown as boolean, 启用功能: [能力表.项目] } }));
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

  it("拨钟 +400 天：各种授权下，每一项能力的判定和基准时刻完全一致（到期只展示、不参与判定）", () => {
    const 基准 = new Date();
    const 授权们: Array<授权状态> = [
      有效({ 试验田: true, 到期: new Date(基准.getTime() + 150 * 86400e3).toISOString() }),
      有效({ 启用功能: [能力表.项目], 到期: new Date(基准.getTime() + 150 * 86400e3).toISOString() }),
      有效({ 启用功能: ["*"], 到期: "2000-01-01" }),
      { 状态: "缺失", 原因: "x" },
    ];
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      for (const 状 of 授权们) {
        还原.push(注入授权读取(() => 状));
        vi.setSystemTime(基准);
        const 前 = 全.map((k) => 能力(k));
        const 模式前 = 授权模式判定();
        vi.setSystemTime(new Date(基准.getTime() + 400 * 24 * 3600 * 1000));
        expect(全.map((k) => 能力(k))).toEqual(前);
        expect(授权模式判定()).toBe(模式前);
      }
    } finally {
      vi.useRealTimers();
    }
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
  it("底线 = 查重留痕、回收站入口、审计；恒开 = 软删除", () => {
    expect([...底线].sort()).toEqual(["audit-log", "dedup-trace", "recycle-bin"]);
    expect([...恒开能力]).toEqual(["soft-delete"]);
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
    expect(能力("dedup-trace")).toBe(true);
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
  it("轻量预设（E-771 + E-1018）：七项关，其余增强层全开，恒开 / 底线恒开", () => {
    const 关五项 = ["ai-assistant", "ai-research", "coach-recording", "coach-topic", "objection-judge", "prebrief", "review-card"];
    expect(关五项.length).toBe(7);
    expect([...新客户默认关].sort()).toEqual([...关五项].sort());
    for (const k of 全) {
      if (关五项.includes(k)) expect(轻量预设[k], k).toBe(false);
      else expect(轻量预设[k], k).toBe(!新功能默认关.includes(k));
    }
    for (const k of ["soft-delete", "dedup-trace", "recycle-bin", "audit-log"] as const) expect(轻量预设[k]).toBe(true);
    expect(轻量预设["scene-pack"]).toBe(true);
    expect(轻量预设["onboarding-guide"]).toBe(false);
    expect(轻量预设["personal-export"]).toBe(false);
  });
  it("c2 零变化：现状模式不读轻量预设——五项在没设开关时照旧开（现有功能），底线开；运行时代码只有预设数据文件 / 场景包引用它", () => {
    还原.push(注入授权读取(() => 无效状态[0][1]));
    还原.push(注入开关读取(() => undefined));
    expect(授权模式判定()).toBe("现状");
    for (const k of ["ai-assistant", "ai-research", "coach-recording", "coach-topic", "objection-judge", "prebrief", "review-card"] as const) {
      // 新增 key（战前速览、复盘卡）在白名单里：现状下没设 = 关（新功能开着），现有 key 没设 = 开
      expect(二阶段前已有.includes(k) ? 能力(k) : 新功能开着(k), k).toBe(二阶段前已有.includes(k));
    }
    for (const k of 底线) expect(能力(k)).toBe(true);
    const 引用 = ["lib", "packs"].flatMap((根) => (fs.readdirSync(`src/${根}`, { recursive: true }) as string[]).map((f) => `${根}/${f}`))
      .filter((f) => /\.tsx?$/.test(f))
      .filter((f) => fs.readFileSync("src/" + f, "utf8").includes("轻量预设"))
      .sort();
    expect(引用).toEqual(["lib/capability-data.ts", "lib/capability.ts", "lib/enterprise/scene-packs.ts"]);
  });
});

describe("recycle-bin 与 soft-delete（方案 a）", () => {
  it("soft-delete 恒开：任何授权模式、开关全关、新增标记都关不掉；非企业版 false", () => {
    还原.push(注入开关读取(() => false));
    还原.push(注入能力来源({ "soft-delete": "新增" }));
    const 状态: 授权状态[] = [有效({ 试验田: true }), 有效({ 启用功能: [] }), ...无效状态.map(([, s]) => s)];
    for (const s of 状态) {
      const r = 注入授权读取(() => s);
      expect(能力("soft-delete")).toBe(true);
      r();
    }
    delete process.env.CRM_ENTERPRISE;
    expect(能力("soft-delete")).toBe(false);
  });
  it("recycle-bin：非试验田恒开（开关关也开）", () => {
    还原.push(注入开关读取(() => false));
    for (const s of [有效({ 启用功能: [] }), 有效({ 启用功能: ["*"] }), 无效状态[0][1]]) {
      const r = 注入授权读取(() => s);
      expect(能力("recycle-bin")).toBe(true);
      r();
    }
  });
  it("recycle-bin：试验田下开关关了就关、没设就开", () => {
    还原.push(注入授权读取(() => 有效({ 试验田: true })));
    还原.push(注入开关读取((k) => (k === "recycle-bin" ? false : undefined)));
    expect(能力("recycle-bin")).toBe(false);
    expect(能力("soft-delete")).toBe(true);
    还原.pop()!();
    还原.push(注入开关读取(() => undefined));
    expect(能力("recycle-bin")).toBe(true);
  });
});

describe("读取函数异常降级", () => {
  it("授权读取抛异常：按现状，不抛；现有照开关、新增关、底线开", () => {
    还原.push(注入授权读取(() => { throw new Error("boom"); }));
    还原.push(注入能力来源({ "coach-topic": "新增" }));
    expect(授权模式判定()).toBe("现状");
    expect(() => 能力("project")).not.toThrow();
    expect(能力("project")).toBe(true);
    expect(能力("coach-topic")).toBe(false);
    expect(能力("audit-log")).toBe(true);
  });
  it("开关读取抛异常：不抛，按不干预", () => {
    还原.push(注入授权读取(() => 有效({ 启用功能: ["project"] })));
    还原.push(注入开关读取(() => { throw new Error("boom"); }));
    expect(能力("project")).toBe(true);
    expect(能力("dashboard")).toBe(false);
  });
  it("启用功能缺失 / 是字符串 / 不是数组：按格式错误走现状，不抛、不子串误判", () => {
    for (const 坏 of [undefined, "project", "*", 1, { 0: "project" }]) {
      const r = 注入授权读取(() => ({ 状态: "有效", 授权: { ...授(), 启用功能: 坏 as unknown as string[] } }));
      expect(授权模式判定()).toBe("现状");
      expect(() => 能力("project-blocker")).not.toThrow();
      expect(能力("audit-log")).toBe(true);
      r();
    }
  });
});

describe("授权模式 × 来源 × 开关 全组合", () => {
  const 模式们: Array<[string, () => 授权状态]> = [
    ["现状", () => 无效状态[0][1]],
    ["按授权-已列", () => 有效({ 启用功能: ["coach-topic"] })],
    ["按授权-未列", () => 有效({ 启用功能: [] })],
    ["试验田", () => 有效({ 试验田: true })],
  ];
  const 开关们: Array<[string, boolean | undefined]> = [["没设", undefined], ["true", true], ["false", false]];
  // 期望：key = coach-topic（增强层）
  const 期望 = (模式: string, 来源: "现有" | "新增", 开关: boolean | undefined): boolean => {
    if (模式 === "现状" && 来源 === "新增") return false;
    if (模式 === "按授权-未列") return false;
    return 开关 !== false;
  };
  for (const [模式名, 取] of 模式们) {
    for (const 来源 of ["现有", "新增"] as const) {
      for (const [开关名, 开关值] of 开关们) {
        it(`${模式名} / ${来源} / 开关${开关名}`, () => {
          还原.push(注入授权读取(取));
          还原.push(注入开关读取(() => 开关值));
          还原.push(注入能力来源({ "coach-topic": 来源 }));
          expect(能力("coach-topic")).toBe(期望(模式名, 来源, 开关值));
        });
      }
    }
  }
});

describe("key 表守卫", () => {
  it("能力来源只读（冻结）", () => {
    expect(Object.isFrozen(能力来源)).toBe(true);
  });
  it("不在「二阶段前已有」名单里的 key 必须标「新增」；名单只许缩不许涨（涨了要改这里的快照）", () => {
    const 快照 = [
      "project", "customer-pool", "customer-import", "customer-merge", "soft-delete", "recycle-bin", "dedup-trace", "audit-log",
      "lead", "auto-assign", "bulk-transfer", "lead-quota", "channel", "commission", "project-blocker", "reply-overdue", "objection-judge", "ai-assistant",
      "ai-research", "coach-recording", "coach-topic", "attachment-perm", "dashboard", "follow-perm", "release-cap", "home-paste-autofill", "home-paste-autoadvance",
    ];
    expect([...二阶段前已有].sort()).toEqual([...快照].sort());
    expect(二阶段前已有).not.toContain("scene-pack"); // P2-L3i 新增类：现状模式关
    expect(能力来源["scene-pack"]).toBe("新增");
    expect(二阶段前已有).not.toContain("onboarding-guide"); // 7.1 场景引导：新增类，现状模式关
    expect(能力来源["onboarding-guide"]).toBe("新增");
    for (const k of 全) expect(能力来源[k]).toBe(二阶段前已有.includes(k) ? "现有" : "新增");
  });
  it("key 命名：单数、小写短横线（后几段可带数字：cold-21-43 库里早在用，不能改名）", () => {
    for (const k of 全) expect(k).toMatch(/^[a-z]+(-[a-z0-9]+)*$/);
    expect(全).not.toContain("leads");
    expect(全).not.toContain("channels");
    expect(全).not.toContain("attachments");
    expect(全).not.toContain("coach-rec");
  });
});

describe("纯数据守卫（P2-L3j）", () => {
  it("scene-packs.ts 的依赖链里没有 prisma / capability-store / 动态 import", () => {
    const 解析 = (from: string, spec: string): string | null => {
      let base: string;
      if (spec.startsWith("@/")) base = path.join(process.cwd(), "src", spec.slice(2));
      else if (spec.startsWith(".")) base = path.resolve(path.dirname(from), spec);
      else return null; // 外部包
      for (const c of [base + ".ts", base + ".tsx", path.join(base, "index.ts")]) if (fs.existsSync(c)) return c;
      return null;
    };
    const 看 = new Set<string>();
    const 坏: string[] = [];
    const 走 = (f: string) => {
      if (看.has(f)) return;
      看.add(f);
      const 码 = fs.readFileSync(f, "utf8").split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
      if (/\bimport\s*\(/.test(码)) 坏.push(`${path.relative(process.cwd(), f)}：动态 import`);
      for (const m of 码.matchAll(/(?:from|import)\s+["']([^"']+)["']/g)) {
        const spec = m[1];
        if (/prisma|capability-store|\/settings$|\/lib\/capability$/.test(spec) || spec === "@prisma/client") 坏.push(`${path.relative(process.cwd(), f)} → ${spec}`);
        const t = 解析(f, spec);
        if (t) 走(t);
      }
    };
    走(path.join(process.cwd(), "src/lib/enterprise/scene-packs.ts"));
    expect(坏).toEqual([]);
    expect([...看].some((f) => f.endsWith("capability-data.ts"))).toBe(true);
  });
});
