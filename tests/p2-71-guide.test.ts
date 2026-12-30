/**
 * 场景引导第一段（二阶段 7.1）：纯逻辑 + 源码守卫。没有时间比较、不写日历日期。
 * 按路径读源码的用例对应验收 1 / 2 / 3 / 6 / 9；节点触发、角色集合、跳过对应 5 / 8。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { 读全局样式 } from "./css-read";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 能力表 } from "@/lib/capability-data";
import { 二阶段前已有, 能力来源 } from "@/lib/capability";
import { 全部节点, 引导文案, 已完成, 拆已跳过, 角色节点们, 选节点, type 引导事实, type 引导身份 } from "@/lib/enterprise/guide-core";

const 读 = (p: string) => readFileSync(p, "utf8");
const 销售: 引导身份 = { 只读: false, 能分配: false, 看复盘: false, 系统管理员: false };
const 销管: 引导身份 = { 只读: false, 能分配: true, 看复盘: true, 系统管理员: false };
const 总管: 引导身份 = { 只读: false, 能分配: true, 看复盘: true, 系统管理员: false };
const 只读: 引导身份 = { 只读: true, 能分配: false, 看复盘: true, 系统管理员: false };
const 全成立: 引导事实 = { 客户数: 0, 项目数: 2, 待分配数: 3, 有AI: true, 有第二成员: true, 已设角色: true };
const 没跳过 = new Set<string>();

describe("标记（验收 1 / 2 / 3）", () => {
  const sql = 读("migrations/20261208000000-p2-guide-flag.sql");
  const sql2 = 读("migrations/20261208000001-p2-guide-done.sql");
  it("迁移给已有账号默认打标：guideSeen 默认 1；两个文件各一句 ADD COLUMN", () => {
    expect(sql).toMatch(/ADD COLUMN "guideSeen" BOOLEAN NOT NULL DEFAULT 1/);
    expect(sql2).toMatch(/ADD COLUMN "guideDone" TEXT NOT NULL DEFAULT ''/);
    for (const s of [sql, sql2]) {
      const 句 = s.split("\n").filter((l) => /^(ALTER|UPDATE|INSERT|DELETE|DROP|CREATE)/i.test(l));
      expect(句.length).toBe(1);
      expect(句[0]).toMatch(/^ALTER TABLE "User" ADD COLUMN/);
    }
  });
  it("guideSeen 进会话用户：layout 先看它，已看过的账号不再查库", () => {
    expect(读("src/lib/auth.ts")).toMatch(/guideSeen: user\.guideSeen/);
    expect(读("src/app/(app)/layout.tsx")).toMatch(/读引导状态\(user\.id, user\.guideSeen\)/);
    expect(读("src/lib/enterprise/guide.ts")).toMatch(/已看过 === true/);
  });
  it("layout 里 引导身份of 出错不拖垮整页：包 catch、先 unstable_rethrow、读不出就不弹", () => {
    const s = 读("src/app/(app)/layout.tsx");
    expect(s).toMatch(/引导身份of\(user\.id\)\.catch\(\(e: unknown\) => \{\s*unstable_rethrow\(e\);\s*return null;\s*\}\)/);
    expect(s).toMatch(/if \(!身份\) return null;/);
  });
  it("新建成员的两条路径显式写 guideSeen:false（才弹）", () => {
    const s = 读("src/app/(app)/settings/actions.ts");
    expect((s.match(/guideSeen: false/g) ?? []).length).toBe(2);
  });
  it("导入的成员（飞书组织同步）显式写 guideSeen:true（不弹）", () => {
    expect(读("src/lib/enterprise/org-sync.ts")).toMatch(/user\.create\(\{ data: \{[^}]*guideSeen: true/);
  });
  it("判老用户只靠标记：引导源码里没有时间比较", () => {
    for (const f of ["src/lib/enterprise/guide.ts", "src/lib/enterprise/guide-core.ts", "src/lib/enterprise/guide-who.ts"]) {
      expect(读(f).replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")).not.toMatch(/createdAt|Date\.now|new Date|dayjs/);
    }
  });
});

describe("5 个节点（验收 5）", () => {
  const 路径 = (n: string) => 引导文案[n as keyof typeof 引导文案].路径;
  it("条件成立才出、路径对才出", () => {
    for (const n of 全部节点.filter((x) => x !== "admin-setup")) expect(选节点(n === "project" ? "/customers/c1" : 路径(n), 总管, 全成立, 没跳过)).toBe(n);
    expect(选节点("/settings", 总管, 全成立, 没跳过)).toBeNull();
  });
  it("条件不成立不出", () => {
    expect(选节点("/customers", 总管, { ...全成立, 客户数: 1 }, 没跳过)).toBeNull(); // 有客户 = 导入节点已完成
    expect(选节点("/customers/c1", 总管, { ...全成立, 项目数: 0 }, 没跳过)).toBeNull();
    expect(选节点("/leads", 总管, { ...全成立, 待分配数: 0 }, 没跳过)).toBeNull();
    expect(选节点("/dashboard", 总管, { ...全成立, 有AI: false, 有第二成员: true, 已设角色: true }, 没跳过)).toBeNull();
  });
  it("项目推进节点在客户详情页出（企业版没有 /projects 入口），客户列表页不出；导入在列表页先出", () => {
    expect(选节点("/customers/c1", 总管, 全成立, 没跳过)).toBe("project");
    expect(选节点("/customers", 总管, { ...全成立, 客户数: 1 }, 没跳过)).toBeNull();
    expect(选节点("/customers", 总管, 全成立, 没跳过)).toBe("import");
    expect(选节点("/projects", 总管, 全成立, 没跳过)).toBeNull();
    expect(读("src/lib/enterprise/guide.ts")).toMatch(/deletedAt: null, phase: \{ not: "线索" \}/);
  });
  it("已完成 = 条件不成立：有客户 = 导入完成；没项目 / 没待分配 / 没配 AI 也算完成；复盘永远不算", () => {
    expect(已完成("import", 全成立)).toBe(false);
    expect(已完成("import", { ...全成立, 客户数: 1 })).toBe(true);
    expect(已完成("ai", { ...全成立, 有AI: false, 有第二成员: true, 已设角色: true })).toBe(true);
    expect(已完成("project", { ...全成立, 项目数: 0 })).toBe(true);
    expect(已完成("assign", { ...全成立, 待分配数: 0 })).toBe(true);
    expect(已完成("project", 全成立)).toBe(false);
    expect(已完成("assign", 全成立)).toBe(false);
    expect(已完成("review", { 客户数: 1, 项目数: 0, 待分配数: 0, 有AI: false, 有第二成员: true, 已设角色: true })).toBe(false);
  });
  it("没有项目的销售走完其余节点后全完（guideSeen 能翻 true），不会因项目节点永远挂着", () => {
    const 事: 引导事实 = { 客户数: 3, 项目数: 0, 待分配数: 0, 有AI: true, 有第二成员: true, 已设角色: true };
    const 全完 = (已: string[]) => 角色节点们(销售).every((n) => 已.includes(n) || 已完成(n, 事));
    expect(全完([])).toBe(false); // AI 节点还没跳过
    expect(全完(["ai"])).toBe(true); // import 有客户、project 没项目 = 已完成
    const 有项目 = { ...事, 项目数: 2 };
    expect(角色节点们(销售).every((n) => ["ai"].includes(n) || 已完成(n, 有项目))).toBe(false); // 有项目没推进 = 还要点
  });
  it("查询按身份裁：不能分配不查待分配数，只读不查客户数 / 项目数；四个查询并行", () => {
    const s = 读("src/lib/enterprise/guide.ts");
    expect(s).toMatch(/身\.只读 \? 1 : 客户总数/);
    expect(s).toMatch(/身\.只读 \? 0 : prisma\.project\.count/);
    expect(s).toMatch(/身\.能分配 && !身\.只读 \? 数待分配/);
    expect(s).toMatch(/Promise\.all/);
    expect(s).toMatch(/unstable_rethrow\(e\)/);
  });
  it("跳过：切换视图拒绝；记跳过用条件更新，不丢并发的一个", () => {
    expect(读("src/app/(app)/guide-actions.ts")).toMatch(/me\.视图由\) return \{ ok: false \}/);
    expect(读("src/lib/enterprise/guide.ts")).toMatch(/updateMany\(\{\s*where: \{ id: userId, guideDone: u\.guideDone \}/);
  });
  it("补画像卡在时藏起引导卡；AI 节点改叫「试试首页 AI」", () => {
    expect(读全局样式()).toMatch(/body:has\(\.profile-suggest-float\) \.guide-card \{ display: none; \}/);
    expect(引导文案.ai.标题).toBe("试试首页 AI");
  });
  it("跳过后不再出", () => {
    for (const n of 全部节点.filter((x) => x !== "admin-setup")) expect(选节点(n === "project" ? "/customers/c1" : 路径(n), 总管, 全成立, new Set([n]))).toBeNull();
    expect([...拆已跳过("import, ai,")]).toEqual(["import", "ai"]);
  });
});

describe("按角色出（验收 8）", () => {
  it("各角色节点集合", () => {
    expect(角色节点们(销售)).toEqual(["import", "project", "ai"]);
    expect(角色节点们(销管)).toEqual(["import", "project", "assign", "review", "ai"]);
    expect(角色节点们(总管)).toEqual(["import", "project", "assign", "review", "ai"]);
    expect(角色节点们(只读)).toEqual(["review", "ai"]);
  });
  it("只读管理员在需要写的节点上不出", () => {
    expect(选节点("/customers", 只读, 全成立, 没跳过)).toBeNull();
    expect(选节点("/customers/c1", 只读, 全成立, 没跳过)).toBeNull();
    expect(选节点("/leads", 只读, 全成立, 没跳过)).toBeNull();
  });
});

describe("非阻断与开关（验收 6 / 9）", () => {
  it("浮层不是模态框：没有 Modal / 遮罩，不挂键盘监听（只有「跳过」按钮）", () => {
    const s = 读("src/components/guide/GuideCard.tsx");
    // 7.2 起「看 30 秒视频」由用户点击才开 Drawer（浮层卡本身仍不弹模态、不盖遮罩），所以 Drawer 只允许出现在视频入口之后
    expect(s).not.toMatch(/Modal|mask|aria-modal/);
    expect(s.replace(/^import .*$/gm, "").replace(/\{视频 && \([\s\S]*$/, "")).not.toMatch(/Drawer/);
    expect(s).not.toMatch(/Escape|keydown|addEventListener/);
  });
  it("开关走 新功能开着（默认关），key 已登记进能力表（新增、现状模式关），引导里不新增 企业版() 调用、不强转能力key", () => {
    const s = 读("src/lib/enterprise/guide.ts");
    expect(s).toMatch(/新功能开着\(引导开关key\)/);
    expect(s).toMatch(/引导开关key = 能力表\.场景引导/);
    expect(s).not.toMatch(/(?:企业版|有规矩)\(|as 能力key/);
    expect(能力表.场景引导).toBe("onboarding-guide");
    expect(二阶段前已有).not.toContain("onboarding-guide");
    expect(能力来源["onboarding-guide"]).toBe("新增");
  });
  it("没写示例数据：引导代码不创建客户 / 项目", () => {
    const s = 读("src/lib/enterprise/guide.ts") + 读("src/app/(app)/guide-actions.ts");
    expect(s).not.toMatch(/\.(customer|project|lead)\.(create|createMany)/);
  });
});

describe("视频抽屉默认不弹", () => {
  it("抽屉开的初值是 useState(false)", () => {
    expect(读("src/components/guide/GuideCard.tsx")).toMatch(/\[抽屉开, set抽屉开\] = useState\(false\)/);
  });
});

describe("第二段：系统管理员「把系统配齐」（7.1 第二段）", () => {
  const 系管: 引导身份 = { 只读: false, 能分配: true, 看复盘: true, 系统管理员: true };
  const 没配齐: 引导事实 = { ...全成立, 有第二成员: false, 已设角色: false };
  it("只给能管设置的系统管理员；销售、销售管理、只读管理员都没有这个节点", () => {
    expect(角色节点们(系管)[0]).toBe("admin-setup");
    for (const 身 of [销售, 销管, 总管, 只读]) expect(角色节点们(身)).not.toContain("admin-setup");
  });
  it("设置页出；其他页不出；手机同一路径同一组件（不分端）", () => {
    expect(选节点("/settings", 系管, 没配齐, 没跳过)).toBe("admin-setup");
    expect(选节点("/customers", 系管, 没配齐, 没跳过)).toBe("import");
    expect(选节点("/settings", 销管, 没配齐, 没跳过)).toBeNull();
  });
  it("两项都配过才算完成：缺第二成员或缺角色都还出；配齐后不出、算已完成", () => {
    expect(选节点("/settings", 系管, { ...全成立, 有第二成员: true, 已设角色: false }, 没跳过)).toBe("admin-setup");
    expect(选节点("/settings", 系管, { ...全成立, 有第二成员: false, 已设角色: true }, 没跳过)).toBe("admin-setup");
    expect(选节点("/settings", 系管, 全成立, 没跳过)).toBeNull();
    expect(已完成("admin-setup", 全成立)).toBe(true);
    expect(已完成("admin-setup", 没配齐)).toBe(false);
  });
  it("可跳过；跳过后不再出", () => {
    expect(选节点("/settings", 系管, 没配齐, new Set(["admin-setup"]))).toBeNull();
  });
  it("文案原句", () => {
    expect(引导文案["admin-setup"].标题).toBe("先把系统配齐");
    expect(引导文案["admin-setup"].说明).toBe("还没加第二位成员，或还没给成员设业务角色。到设置里的成员、组织架构把人和角色配好，其他人才能开始用。");
  });
  it("不新增开关 key、不做示例数据按钮、不做选模板节点", () => {
    expect(全部节点).not.toContain("template" as never);
    expect(读("src/components/guide/GuideCard.tsx")).not.toMatch(/示例数据|DemoData/);
    expect(读("src/lib/enterprise/guide.ts")).toMatch(/引导开关key = 能力表\.场景引导/);
  });
  it("读「配齐」出错时视作已完成（不出卡），不按没配齐算", () => {
    const 源 = 读("src/lib/enterprise/guide.ts");
    expect(源).toMatch(/读配齐\(me\.id\)\.catch\(吞\(\{ 有第二成员: true, 已设角色: true \}\)\)/);
    expect(源).not.toMatch(/吞\(\{ 有第二成员: false/);
    expect(已完成("admin-setup", { ...没配齐, 有第二成员: true, 已设角色: true })).toBe(true);
  });
  it("查询只给系统管理员做；用能管设置of 判身份", () => {
    expect(读("src/lib/enterprise/guide.ts")).toMatch(/身\.系统管理员 \? 读配齐\(me\.id\)/);
    expect(读("src/lib/enterprise/guide-who.ts")).toMatch(/能管设置of\(org, userId\)/);
  });
});
