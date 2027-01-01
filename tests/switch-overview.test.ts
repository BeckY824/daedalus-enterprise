/**
 * 开关全览的纯函数（P2-3.3 阶段一）：来源判定、值话（数从传入的组织规则读、不写死）、功能模块行。
 */
import { describe, it, expect } from "vitest";
import { 全览, 值话of, type 全览入参 } from "@/lib/enterprise/switch-overview";
import { 开关表, type 开关键 } from "@/lib/enterprise/switch-table";

const 默认值 = Object.fromEntries(开关表.map((s) => [s.k, s.默认])) as Record<开关键, boolean | string>;
const 三态 = { 内贸: { 沉睡: 11, 待回收: 22, 进公海: 33 }, 外贸: { 沉睡: 44, 待回收: 55, 进公海: 66 } };
const 入 = (改: Partial<全览入参> = {}, 值: Partial<Record<开关键, boolean | string>> = {}): 全览入参 => ({
  值: { ...默认值, ...值 }, 上次: {}, 最近包: null, 持有上限: 7, 节点范围: "全部", 三态, 字段权限表改过: false,
  能力: { project: { 有效: true, 授权允许: true, 库值: undefined }, "ai-assistant": { 有效: false, 授权允许: true, 库值: false }, prebrief: { 有效: false, 授权允许: false, 库值: undefined }, "audit-log": { 有效: true, 授权允许: true, 库值: undefined }, "scene-pack": { 有效: true, 授权允许: true, 库值: undefined } },
  ...改,
});
const 行 = (r: ReturnType<typeof 全览>, k: string) => r.find((x) => x.键 === k);

describe("来源", () => {
  it("没人拨过 = 默认；值不是默认又没留痕 = —", () => {
    expect(行(全览(入()), "org_scope")).toMatchObject({ 来源: "默认" });
    expect(行(全览(入({}, { org_scope: true })), "org_scope")).toMatchObject({ 来源: "—" });
  });
  it("有改动留痕：手动；比不出：—", () => {
    expect(行(全览(入({ 上次: { org_scope: { at: "2000-01-01T00:00:00.000Z" } } }, { org_scope: true })), "org_scope")?.来源).toBe("手动");
    expect(行(全览(入({ 上次: { org_scope: { 比不出: true } } }, { org_scope: true })), "org_scope")?.来源).toBe("—");
  });
  it("最近一次改它的就在包那一次里：场景包；包之后又改过：手动；包没改过它：不算", () => {
    const 包 = { 包: "协同" as const, at: "2000-01-01T00:01:00.000Z", 改了: ["org_scope", "cap:ai-assistant"] };
    const 值 = { org_scope: true };
    expect(行(全览(入({ 最近包: 包, 上次: { org_scope: { at: "2000-01-01T00:00:30.000Z" } } }, 值)), "org_scope")?.来源).toBe("场景包");
    expect(行(全览(入({ 最近包: 包, 上次: { org_scope: { at: "2000-01-01T00:09:00.000Z" } } }, 值)), "org_scope")?.来源).toBe("手动");
    expect(行(全览(入({ 最近包: 包, 上次: { org_scope: { at: "1999-12-31T00:00:00.000Z" } } }, 值)), "org_scope")?.来源).toBe("手动");
    expect(行(全览(入({ 最近包: 包, 上次: { field_perm: { at: "2000-01-01T00:00:30.000Z" } } }, { field_perm: true })), "field_perm")?.来源).toBe("手动");
    expect(行(全览(入({ 最近包: 包 })), "cap:ai-assistant")?.来源).toBe("场景包");
    expect(行(全览(入({ 最近包: { ...包, 改了: [] } })), "cap:ai-assistant")?.来源).toBe("开通或手动");
  });
});

describe("功能模块", () => {
  it("scene-pack 不列；恒开 / 底线写恒开；授权没含写授权未含；库里关写手动", () => {
    const r = 全览(入());
    expect(行(r, "cap:scene-pack")).toBeUndefined();
    expect(行(r, "cap:audit-log")).toMatchObject({ 来源: "恒开", 值: true });
    expect(行(r, "cap:prebrief")).toMatchObject({ 来源: "授权未含", 值: false });
    expect(行(r, "cap:ai-assistant")).toMatchObject({ 来源: "开通或手动", 值: false, 值话: "关" });
    expect(行(r, "cap:project")).toMatchObject({ 来源: "默认", 值: true });
  });
});

describe("值话：数都从传入的规则读", () => {
  it("持有上限 / 三态天数 / 节点范围 / 表没改过 / 父关着", () => {
    const 参 = 入({}, { hold_cap: true, tri_state: true, node_advance: true, field_perm: true, no_quota: true, lead_assign: false, node_timeout: false });
    expect(值话of("hold_cap", true, 参)).toBe("开 · 每人 7 个");
    expect(值话of("tri_state", true, 参)).toContain("内贸 11 / 22 / 33 天");
    expect(值话of("tri_state", true, 参)).toContain("外贸 44 / 55 / 66 天");
    expect(值话of("node_advance", true, { ...参, 节点范围: "新建" })).toBe("开 · 开启之后新建的");
    expect(值话of("field_perm", true, 参)).toBe("开 · 表没改过");
    expect(值话of("no_quota", true, 参)).toBe("开 · 不起作用");
    expect(值话of("push_perm", "仅上级推", 参)).toBe("仅上级推");
    expect(值话of("org_scope", false, 参)).toBe("关");
  });
});

describe("来源：往次套用（审后必改 1、2）", () => {
  const 基 = 0;
  const 时 = (分: number) => new Date(基 + 分 * 60_000).toISOString();
  const 协 = { 包: "协同" as const, at: 时(10), 改了: ["market_review", "cap:ai-assistant"] };
  const 强 = { 包: "强管控" as const, at: 时(2000), 改了: ["hold_cap"] };
  it("先套协同再套强管控：两档都开的项（只在协同里改了）仍是场景包「协同」，不被标手动", () => {
    const r = 全览(入({ 最近包: 强, 往次包: [协], 上次: { market_review: { at: 时(9) } } }, { market_review: true }));
    expect(行(r, "market_review")).toMatchObject({ 来源: "场景包" });
    expect(行(r, "market_review")?.来源话).toContain("协同");
  });
  it("套用之后又手动改过（不在任何一次套用的时间窗里）：手动", () => {
    const r = 全览(入({ 最近包: 强, 往次包: [协], 上次: { market_review: { at: 时(5000) } } }, { market_review: true }));
    expect(行(r, "market_review")?.来源).toBe("手动");
  });
  it("功能模块：单项留痕摘要带应用场景包 X = 场景包 X；否则 = 开通或手动", () => {
    expect(行(全览(入({ 能力来源: { "ai-assistant": "强管控" } })), "cap:ai-assistant")).toMatchObject({ 来源: "场景包" });
    expect(行(全览(入({ 能力来源: { "ai-assistant": "手动" }, 最近包: { ...协, at: 时(10) } })), "cap:ai-assistant")?.来源).toBe("开通或手动");
  });
  it("组织规则类开关日志比不出：键在某次套用的改了里 = 场景包；默认值且不在任何包里 = 默认", () => {
    const r = 全览(入({ 最近包: 强, 上次: { hold_cap: { 比不出: true }, first_two: { 比不出: true } } }, { hold_cap: true }));
    expect(行(r, "hold_cap")?.来源).toBe("场景包");
    expect(行(r, "first_two")).toMatchObject({ 来源: "默认", 来源话: "默认（日志比不出）" });
  });
  it("来源说明注明近 400 条日志内", () => {
    expect(行(全览(入({ 上次: { org_scope: { at: 时(1) } } }, { org_scope: true })), "org_scope")?.来源话).toContain("近 400 条日志");
  });
});
