/**
 * 渠道列表「MQL 合格率（市场判定）」列（T-0098 / E-951 / E-952 ②）：
 * 判合格 ÷ 判过（未判不进分母，一条没判 null）；主渠道 = 子渠道按条数合起来；和顶部看板同一个算法函数、同一批项目；
 * 开关关着（项目不带 市场判）结果和原来一模一样；起算前的判定不进（起算过滤在 起算后的判定）；时钟一律固定毫秒常量。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { 算渠道统计, 合并统计, 市场合格率, type 统计用项目, type 统计用渠道 } from "@/lib/enterprise/channel-stats";
import { 算分期统计, 算看板底数, 算看板 } from "@/lib/enterprise/channel-dash";
import { 起算后的判定 } from "@/lib/enterprise/market-judge-core";
import { 列表目录 } from "@/lib/enterprise/list-cols-table";

const H = 3_600_000;
const 今 = new Date(2_000_000_000_000);
const 起 = new Date(1_900_000_000_000);
const 渠道们: 统计用渠道[] = ["c1", "c2"].map((id) => ({ id, createdAt: new Date(今.getTime() - 100 * H), endDate: null }));
const 项 = (channelId: string, 市场判?: "合格" | "不合格" | null): 统计用项目 => ({
  channelId, phase: "线索", result: null, amount: 0, currency: "CNY", createdAt: new Date(今.getTime() - H), 节点们: [],
  ...(市场判 === undefined ? {} : { 市场判 }),
});

describe("渠道列表 MQL 合格率", () => {
  const 项们 = [項("c1", "合格"), 項("c1", "合格"), 項("c1", "不合格"), 項("c1", null), 項("c2", "不合格"), 項("c2", null)];
  function 項(c: string, 判: "合格" | "不合格" | null) { return 项(c, 判); }

  it("合格 ÷ 判过，未判不进分母；和销售验证互不影响", () => {
    const 表 = 算渠道统计(渠道们, 项们, [], 今);
    expect(表.c1.市场判过).toBe(3);
    expect(表.c1.市场判合格).toBe(2);
    expect(市场合格率(表.c1)).toBeCloseTo(2 / 3);
    expect(市场合格率(表.c2)).toBe(0);
  });
  it("一条没判 = null；没给（开关关着）= null", () => {
    expect(市场合格率(算渠道统计(渠道们, [项("c1", null)], [], 今).c1)).toBeNull();
    expect(市场合格率(算渠道统计(渠道们, [项("c1")], [], 今).c1)).toBeNull();
    expect(市场合格率(undefined)).toBeNull();
  });
  it("开关关着：统计里不多出这两个键，和原来一模一样", () => {
    const 关 = 算渠道统计(渠道们, [项("c1"), 项("c1")], [], 今).c1;
    expect("市场判过" in 关).toBe(false);
    expect("市场判合格" in 关).toBe(false);
    const 合 = 合并统计([关]);
    expect("市场判过" in 合).toBe(false);
  });
  it("起算前的判定不进：起算过滤后的 市场判 = null，不进分母", () => {
    const m = 起算后的判定([{ projectId: "a", verdict: "合格", at: new Date(起.getTime() - H) }, { projectId: "b", verdict: "不合格", at: new Date(起.getTime() + H) }], 起);
    const 表 = 算渠道统计(渠道们, [{ ...项("c1", m.get("a") ?? null) }, { ...项("c1", m.get("b") ?? null) }], [], 今).c1;
    expect(表.市场判过).toBe(1);
    expect(表.市场判合格).toBe(0);
  });
  it("主渠道 = 子渠道按条数合起来（不平均比率）", () => {
    const 表 = 算渠道统计(渠道们, 项们, [], 今);
    const 合 = 合并统计([表.c1, 表.c2]);
    expect(合.市场判过).toBe(4);
    expect(合.市场判合格).toBe(2);
    expect(市场合格率(合)).toBe(0.5); // 平均比率会得 (2/3+0)/2
  });
  it("和顶部看板同一个数：同一批项目、同一档、同一个算法", () => {
    const 期 = 算分期统计(渠道们, 项们, [], 今).全部;
    const 底 = 算看板底数(["c1", "c2"], 项们.map((p) => ({ ...p, createdAt: p.createdAt!, 判定: p.判定 ?? null, 市场判: p.市场判 ?? null })), [], 今, null, true).全部;
    const 看 = 算看板(渠道们.map((c) => ({ id: c.id, name: c.id, attr: null, channelOwnerName: "—" })), 底, false);
    const 合 = 合并统计([期.c1, 期.c2]);
    expect(看.市场合格率).toBe(市场合格率(合));
    expect(看.市场判过).toBe(合.市场判过);
    expect(看.市场合格).toBe(合.市场判合格);
  });
  it("补建的项目分档不算新建（同看板），「全部」照算", () => {
    const 补 = { ...项("c1", "合格"), 补建: true };
    const 期 = 算分期统计(渠道们, [补], [], 今);
    expect(期.全部.c1.市场判过).toBe(1);
    expect(市场合格率(期.本月.c1)).toBeNull();
  });
});

describe("读库与登记守卫", () => {
  const 读 = (p: string) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
  it("列表和看板共用 取渠道底 读的那份判定：已删 / 被并掉的项目不在 行 里，判定行不挪也不进分子分母", () => {
    const db = 读("src/lib/enterprise/channel-stats-db.ts");
    expect(db).toMatch(/判们[^\n]*读市场判定们\(行\.filter/);
    expect(读("src/lib/enterprise/channel-dash-db.ts")).not.toContain("读市场判定们(");
  });
  it("列说明注册：列表目录 channels 登记了这一列，页面上列键、列名与登记一致", () => {
    const 列 = 列表目录.channels.列.find((c) => c.键 === "市场合格率");
    expect(列?.名).toBe("MQL 合格率（市场判定）");
    const v = 读("src/app/(app)/channels/ChannelsView.tsx");
    expect(v).toContain('key: "市场合格率"');
    expect(v).toContain('列名: "MQL 合格率（市场判定）"');
    // 开关关着不摆列
    expect(v).toContain("判开 ? [{ ...市场列<Row>");
    expect(v).toContain("判开 ? [{ ...市场列<主渠道汇总>");
  });
});
