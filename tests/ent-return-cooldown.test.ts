/**
 * 公海转回冷却 · 纯逻辑（E-926 二）：冷却挡 / 设置解析 / 留痕转事件 / 提示文案。
 * 时钟用 vi.setSystemTime 以真实 Date.now() 为基准偏移，不写死日历日期；期望值跟着输入时间算。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import {
  补认导入入池, 导入对时毫秒, 导入入池理由, 冷却挡, 冷却提示, 解析冷却设置, 默认冷却设置, 领客户项目应留公海, 客户留痕转事件, 项目留痕转事件,
  type 冷却设置, type 收回事件,
} from "@/lib/enterprise/return-cooldown";
import { 还在冷却 } from "@/lib/enterprise/pool-cooldown";
import { 系统, 超时自动转理由 } from "@/lib/project-core/timeout";

const 天 = 86400_000;
const 北京偏移 = 8 * 3600_000;
const 北京零点 = (t: number) => Math.floor((t + 北京偏移) / 天) * 天 - 北京偏移;
let 基: number;
const 前 = (n: number) => new Date(基 - n * 天);
const 设 = (补: Partial<冷却设置> = {}): 冷却设置 => ({ ...默认冷却设置, ...补 });
const A = "user-a", B = "user-b", C = "user-c";
const 客 = (事件: 收回事件[], 经上级 = false) => ({ 类: "客户" as const, 事件, 经上级 });

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"] }); 基 = 北京零点(Date.now()) + 天 / 2; vi.setSystemTime(基); });
afterEach(() => { vi.useRealTimers(); });

describe("冷却挡：核心判定", () => {
  it("自己放公海：冷却期内不能转回他，别人不受影响，提示带收回日", () => {
    const 事件: 收回事件[] = [{ 人: A, at: 前(10), 方式: "自己放" }];
    const r = 冷却挡(客(事件), A, new Date(), 设());
    expect(r).not.toBeNull();
    expect(r!.收回时刻).toEqual(前(10));
    expect(r!.原因).toBe("这家客户 80 天内不能回到他手里");
    expect(冷却挡(客(事件), B, new Date(), 设())).toBeNull();
  });

  it("系统收回、上级代放都算", () => {
    for (const 方式 of ["系统收回", "上级代放"] as const) {
      expect(冷却挡(客([{ 人: A, at: 前(1), 方式 }]), A, new Date(), 设())).not.toBeNull();
    }
  });

  it("超时转走：设置开（默认）挡，关则放行", () => {
    const 事件: 收回事件[] = [{ 人: A, at: 前(5), 方式: "超时转走" }];
    expect(冷却挡(客(事件), A, new Date(), 设())).not.toBeNull();
    expect(冷却挡(客(事件), A, new Date(), 设({ 超时转走也记: false }))).toBeNull();
    // 同一个人另有一笔进公海：关着超时也照挡（按进公海那笔）
    expect(冷却挡(客([...事件, { 人: A, at: 前(30), 方式: "自己放" }]), A, new Date(), 设({ 超时转走也记: false }))).not.toBeNull();
  });

  it("冷却天数边界：按北京自然日，第 N-1 天末还挡（剩 1 天），第 N 天 00:00 起放行（当初下午退的也一样）", () => {
    const 零点 = 北京零点(基);
    for (const N of [1, 7, 90]) {
      const at = new Date(零点 - N * 天 + 15 * 3600_000); // N 天前的下午
      const 挡 = (t: number) => 冷却挡(客([{ 人: A, at, 方式: "自己放" }]), A, new Date(t), 设({ 冷却天数: N }));
      expect(挡(零点 - 1)!.剩余天数).toBe(1);
      expect(挡(零点)).toBeNull();
      expect(挡(零点 - 1) !== null).toBe(还在冷却(at, new Date(零点 - 1), N));
      expect(还在冷却(at, new Date(零点), N)).toBe(false);
    }
    expect(冷却挡(客([{ 人: A, at: 前(89), 方式: "自己放" }]), A, new Date(), 设())).not.toBeNull();
    expect(冷却挡(客([{ 人: A, at: 前(91), 方式: "自己放" }]), A, new Date(), 设())).toBeNull();
    // 天数可改
    expect(冷却挡(客([{ 人: A, at: 前(31), 方式: "自己放" }]), A, new Date(), 设({ 冷却天数: 30 }))).toBeNull();
    expect(冷却挡(客([{ 人: A, at: 前(29), 方式: "自己放" }]), A, new Date(), 设({ 冷却天数: 30 }))).not.toBeNull();
  });

  it("永久（冷却天数 null）：多久都挡", () => {
    expect(冷却挡(客([{ 人: A, at: 前(3650), 方式: "自己放" }]), A, new Date(), 设({ 冷却天数: null }))).not.toBeNull();
  });

  it("经第三人转手仍挡：中间人放一次公海只会多一个人上名单，洗不掉 A", () => {
    const 事件: 收回事件[] = [
      { 人: A, at: 前(20), 方式: "自己放" },
      { 人: B, at: 前(10), 方式: "自己放" }, // B 领走后又放回
      { 人: C, at: 前(5), 方式: "系统收回" },
    ];
    for (const 人 of [A, B, C]) expect(冷却挡(客(事件), 人, new Date(), 设())).not.toBeNull();
    expect(冷却挡(客(事件), "someone-else", new Date(), 设())).toBeNull();
  });

  it("同一个人多次被收回：按最近一次起算", () => {
    const 事件: 收回事件[] = [{ 人: A, at: 前(200), 方式: "自己放" }, { 人: A, at: 前(5), 方式: "系统收回" }];
    expect(冷却挡(客(事件), A, new Date(), 设())!.收回时刻).toEqual(前(5));
  });

  it("上级开关：关着时上级操作放行、本人路径仍挡；开着（默认）上级也挡", () => {
    const 事件: 收回事件[] = [{ 人: A, at: 前(3), 方式: "自己放" }];
    expect(冷却挡(客(事件, true), A, new Date(), 设())).not.toBeNull();
    expect(冷却挡(客(事件, true), A, new Date(), 设({ 上级也挡: false }))).toBeNull();
    expect(冷却挡(客(事件, false), A, new Date(), 设({ 上级也挡: false }))).not.toBeNull();
  });

  it("撤销不算：标已撤销的事件不进名单；空新负责人不挡", () => {
    expect(冷却挡(客([{ 人: A, at: 前(1), 方式: "自己放", 已撤销: true }]), A, new Date(), 设())).toBeNull();
    expect(冷却挡(客([{ 人: A, at: 前(1), 方式: "自己放" }]), "", new Date(), 设())).toBeNull();
  });

  it("项目同理，提示写「这个项目」", () => {
    const r = 冷却挡({ 类: "项目", 事件: [{ 人: A, at: 前(2), 方式: "系统收回" }] }, A, new Date(), 设());
    expect(r!.原因).toBe("这个项目 88 天内不能回到他手里");
  });

  it("没有事件、收回时刻在未来（时钟差）", () => {
    expect(冷却挡(客([]), A, new Date(), 设())).toBeNull();
    expect(冷却挡(客([{ 人: A, at: new Date(基 + 1000), 方式: "自己放" }]), A, new Date(), 设())).not.toBeNull();
  });
});

describe("提示只写剩余天数、不写日历日期", () => {
  it("带名字、永久不写天数、剩余天数向上取整且至少 1", () => {
    expect(冷却提示("客户", 12, "某人")).toBe("这家客户 12 天内不能回到「某人」手里");
    expect(冷却提示("项目", null)).toBe("这个项目不能回到他手里");
    expect(冷却提示("客户", 12, "某人", "自己放")).toBe("这家客户是你放回公海的，12 天内领不回来");
    expect(冷却提示("项目", null, "某人", "系统收回")).toBe("这个项目是从你名下收回的，领不回来");
    const r = 冷却挡(客([{ 人: A, at: 前(89), 方式: "自己放" }]), A, new Date(), 设(), "某人");
    expect(r!.剩余天数).toBe(1);
    expect(r!.原因).toBe("这家客户 1 天内不能回到「某人」手里");
    expect(/\d+月\d+日/.test(r!.原因)).toBe(false);
  });
});

describe("领客户带公海项目：名单内的留公海", () => {
  it("设置开（默认）：领取人在项目名单冷却内 → 留公海；设置关或冷却已过 → 照旧带走", () => {
    const 事件: 收回事件[] = [{ 人: A, at: 前(5), 方式: "自己放" }];
    expect(领客户项目应留公海(事件, A, new Date(), 设())).toBe(true);
    expect(领客户项目应留公海(事件, B, new Date(), 设())).toBe(false);
    expect(领客户项目应留公海(事件, A, new Date(), 设({ 领客户项目留公海: false }))).toBe(false);
    expect(领客户项目应留公海([{ 人: A, at: 前(100), 方式: "自己放" }], A, new Date(), 设())).toBe(false);
  });
});

describe("设置解析", () => {
  it("没存 / 坏值 → 默认", () => {
    for (const v of [null, undefined, "x", 3, []]) expect(解析冷却设置(v)).toEqual(默认冷却设置);
    expect(默认冷却设置).toEqual({ 冷却天数: 90, 上级也挡: true, 超时转走也记: true, 领客户项目留公海: true });
  });
  it("冷却天数：留空 / 0 / 负数 = 永久；小数取整；坏值回默认", () => {
    expect(解析冷却设置({ 冷却天数: null }).冷却天数).toBeNull();
    expect(解析冷却设置({ 冷却天数: "" }).冷却天数).toBeNull();
    expect(解析冷却设置({ 冷却天数: 0 }).冷却天数).toBeNull();
    expect(解析冷却设置({ 冷却天数: -3 }).冷却天数).toBeNull();
    expect(解析冷却设置({ 冷却天数: 30.9 }).冷却天数).toBe(30);
    expect(解析冷却设置({ 冷却天数: "abc" }).冷却天数).toBe(90);
    expect(解析冷却设置({}).冷却天数).toBe(90);
  });
  it("三个开关各自读，非布尔回默认", () => {
    expect(解析冷却设置({ 上级也挡: false, 超时转走也记: false, 领客户项目留公海: false })).toMatchObject({ 上级也挡: false, 超时转走也记: false, 领客户项目留公海: false });
    expect(解析冷却设置({ 上级也挡: "no" }).上级也挡).toBe(true);
  });
});

describe("留痕转事件", () => {
  const t = new Date(基);
  it("客户：pool-release 按操作人分自己放 / 系统收回 / 上级代放；overdue-assign 算超时转走；别的种类、没 from 的不算", () => {
    const 事件 = 客户留痕转事件([
      { kind: "pool-release", userId: A, fromOwnerId: A, at: t },
      { kind: "pool-release", userId: 系统.id, fromOwnerId: B, at: t },
      { kind: "pool-release", userId: "boss", fromOwnerId: C, at: t },
      { kind: "overdue-assign", userId: 系统.id, fromOwnerId: A, at: t },
      { kind: "assign", userId: "boss", fromOwnerId: A, at: t },
      { kind: "claim", userId: A, fromOwnerId: A, at: t },
      { kind: "pool-release", userId: A, fromOwnerId: null, at: t },
    ]);
    expect(事件.map((e) => [e.人, e.方式])).toEqual([[A, "自己放"], [B, "系统收回"], [C, "上级代放"], [A, "超时转走"]]);
  });
  it("项目：只认 系统 + 超时自动转理由 的 transfer；手动转让和主动放弃转出不算", () => {
    const 事件 = 项目留痕转事件([
      { kind: "pool-release", userId: 系统.id, fromOwnerId: A, at: t, reason: null },
      { kind: "transfer", userId: 系统.id, fromOwnerId: B, at: t, reason: `分配方式：X；${超时自动转理由}（原负责人 超时）` },
      { kind: "transfer", userId: 系统.id, fromOwnerId: C, at: t, reason: "分配方式：X；同事 主动放弃（豁免）转给你" },
      { kind: "transfer", userId: "boss", fromOwnerId: C, at: t, reason: 超时自动转理由 },
      { kind: "transfer", userId: "boss", fromOwnerId: C, at: t, reason: null },
      { kind: "pool-claim", userId: A, fromOwnerId: A, at: t, reason: null },
    ]);
    expect(事件.map((e) => [e.人, e.方式])).toEqual([[A, "系统收回"], [B, "超时转走"]]);
  });
});

describe("平均分配带冷却（审后必改 B）", () => {
  it("没人冷却时和轮流发一样；冷却的人跳过、谁都接不了的单列", async () => {
    const { 平均分配, 平均分配带冷却 } = await import("@/lib/enterprise/handover-average");
    const 客户们 = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
    expect([...平均分配带冷却(客户们, ["x", "y"], new Map()).分]).toEqual([...平均分配(客户们, ["x", "y"])]);
    const r = 平均分配带冷却(客户们, ["x", "y"], new Map([["a", new Set(["x"])], ["b", new Set(["x", "y"])]]));
    expect(r.单列).toEqual(["b"]);
    expect(r.分.get("x")).not.toContain("a");
    expect([...r.分.values()].flat().sort()).toEqual(["a", "c", "d", "e"]);
  });

  it("E-978 第 5 条：导入放进公海的留痕不进冷却名单（客户、项目都排除），守卫导入理由与导入侧一致", async () => {
    const { 无主入池理由 } = await import("@/lib/enterprise-import/project-target");
    const 现 = new Date();
    expect(客户留痕转事件([{ kind: "pool-release", userId: "u", fromOwnerId: "a", at: 现, reason: 无主入池理由 }])).toEqual([]);
    expect(项目留痕转事件([{ kind: "pool-release", userId: "u", fromOwnerId: "a", at: 现, reason: 无主入池理由 }])).toEqual([]);
    expect(客户留痕转事件([{ kind: "pool-release", userId: "a", fromOwnerId: "a", at: 现, reason: null }])).toHaveLength(1);
  });

  it("导入理由整串等值：手动放回写的「回收原因：字典值」，字典值带这几个字也照常进冷却；常量与导入侧同一串", async () => {
    const { 无主入池理由 } = await import("@/lib/enterprise-import/project-target");
    expect(导入入池理由).toBe(无主入池理由);
    const 现 = new Date();
    for (const reason of ["回收原因：导入时没有负责人（人工）", "回收原因：其他：导入时没有负责人", "导入时没有负责人"]) {
      expect(客户留痕转事件([{ kind: "pool-release", userId: "a", fromOwnerId: "a", at: 现, reason }])).toHaveLength(1);
      expect(项目留痕转事件([{ kind: "pool-release", userId: "a", fromOwnerId: "a", at: 现, reason }])).toHaveLength(1);
    }
  });

  it("老数据补认：reason 空 + 同客户导入账本时刻相差在窗口内才当导入入池；窗口外 / 没账本 / 别的客户 / 非 pool-release 不动", () => {
    const 现 = new Date();
    const 行 = (customerId: string, 补: object = {}) => ({ customerId, kind: "pool-release", userId: "u", fromOwnerId: "a", at: 现, reason: null as string | null, ...补 });
    const 账 = new Map([["c1", [new Date(现.getTime() + 导入对时毫秒)]], ["c2", [new Date(现.getTime() + 导入对时毫秒 + 1)]]]);
    const 出 = 补认导入入池([行("c1"), 行("c2"), 行("c3"), 行("c1", { reason: "回收原因：线索质量不达标" }), 行("c1", { kind: "overdue-assign" }), 行("c1", { reason: "" })], 账);
    expect(出.map((r) => r.reason)).toEqual([导入入池理由, null, null, "回收原因：线索质量不达标", null, 导入入池理由]);
    expect(客户留痕转事件(出)).toHaveLength(4); // 补认掉的 2 条排除，其余含超时转走各算一条
  });
});
