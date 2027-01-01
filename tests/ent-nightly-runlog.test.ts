/**
 * 夜扫 23 项任务出错写运行记录（短板 #2）：lib/project/nightly.ts 的钟 + lib/telemetry/job-error.ts。
 * 23 项全换成假的（不碰库），只看：某项抛错 → 有一条记录且不含编造的客户名 / 号码；成功清零连败；连败 n 递增；其他项照跑；写记录失败不影响下一项。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const 状态 = vi.hoisted(() => ({
  跑过: [] as string[],
  抛: new Map<string, unknown>(),
  全行: [] as Record<string, unknown>[],
  写坏: false,
}));
const 出错行们 = () => 状态.全行.filter((x) => x.type === "夜扫任务出错");
const 活 = vi.hoisted(() => (名: string, 返 = null as unknown) => async () => {
  状态.跑过.push(名);
  if (状态.抛.has(名)) throw 状态.抛.get(名);
  return 返;
});

vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("@/lib/project/db", () => ({ 公海超时收回明细: 活("超时回收", { 收回: 0, 将回收提醒: 0, 上次扫: null, 漏扫天数: 0, 补提醒: 0 }) }));
vi.mock("@/lib/project-core/timeout", () => ({ 系统: { id: "sys" }, 回收原因前缀: "回收原因：" }));
vi.mock("@/lib/enterprise/soft-delete", () => ({ 每天清一次: 活("回收站清理", {}) }));
vi.mock("@/lib/enterprise/due-notice", () => ({ 钟上到期提醒明细: 活("到期提醒") }));
vi.mock("@/lib/enterprise/handover-expire", () => ({ 挂起移交作废: 活("移交作废") }));
vi.mock("@/lib/enterprise/attach-approval", () => ({ 关闭未审完挂靠: 活("挂靠审批") }));
vi.mock("@/lib/enterprise/tri-state-db", () => ({ 三态夜扫: 活("客户三态") }));
vi.mock("@/lib/enterprise/tri-state-notice", () => ({ 钟上三态提醒: 活("三态提醒"), 钟上交接挂起兜底: 活("交接兜底") }));
vi.mock("@/lib/enterprise/use-count", () => ({ 钟上清使用计数: 活("使用计数清理") }));
vi.mock("@/lib/enterprise/scan-notice", () => ({ 钟上扫库检测: 活("扫库检测"), 钟上清扫库记录: 活("扫库记录清理") }));
vi.mock("@/lib/enterprise/reply-notice", () => ({ 钟上指定回复提醒: 活("指定回复提醒") }));
vi.mock("@/lib/enterprise/prebrief-push", () => ({ 钟上见面提醒: 活("见面提醒") }));
vi.mock("@/lib/enterprise/scheduled-assign", () => ({ 钟上定时分配: 活("定时分配") }));
vi.mock("@/lib/enterprise/reply-overdue", () => ({ 钟上超时自动转: 活("超时自动转") }));
vi.mock("@/lib/project/lead-verify-timeout", () => ({ 钟上验证时限: 活("验证时限") }));
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 收拾卡住的推送: 活("飞书推送") }));
vi.mock("@/lib/enterprise/merge-request", () => ({ 钟上扫过期合并申请: 活("合并申请") }));
vi.mock("@/lib/enterprise/unread-cc", () => ({ 钟上未读抄送: 活("未读抄送") }));
vi.mock("@/lib/enterprise/share-confirm", () => ({ 钟上共享确认: 活("共享确认") }));
vi.mock("@/lib/enterprise/repeat-unbuilt-clock", () => ({ 钟上待补建提醒: 活("待补建提醒") }));
vi.mock("@/lib/enterprise/reply-overdue-stats", () => ({ 夜里分析链表: 活("链表统计") }));
vi.mock("@/packs/feishu/lib/feishu-repush", () => ({ 处理重推请求: 活("飞书补推") }));
vi.mock("@/lib/enterprise/ai-balance-low", () => ({ 钟上余额提醒: async () => {} })); // 在一遍之后跑，见 r4
vi.mock("@/lib/telemetry/store", () => ({
  遥测开着: () => true,
  写一条: (x: Record<string, unknown>) => {
    if (状态.写坏) throw new Error("disk full");
    状态.全行.push(x);
    return true;
  },
}));

import { 启动夜扫, 停夜扫, 夜扫在跑 } from "@/lib/project/nightly";
import { 重置夜扫连败, 夜扫出错行, 盯夜扫任务, 记夜扫结果, 开夜扫一遍, 收夜扫一遍 } from "@/lib/telemetry/job-error";

const 各项 = ["超时回收", "客户三态", "三态提醒", "交接兜底", "扫库检测", "扫库记录清理", "使用计数清理", "回收站清理", "到期提醒", "定时分配", "指定回复提醒", "见面提醒", "超时自动转", "验证时限", "移交作废", "挂靠审批", "合并申请", "飞书推送", "未读抄送", "共享确认", "待补建提醒", "链表统计", "飞书补推"];
/** 注入的编造客户名 / 号码：不许出现在任何记录里 */
const 毒 = "张三丰客户 13800138000 zhang@example.com";

const 走一遍 = async () => {
  await vi.advanceTimersByTimeAsync(60_000);
  await 夜扫在跑();
};

beforeEach(() => {
  状态.跑过 = [];
  状态.抛.clear();
  状态.全行 = [];
  状态.写坏 = false;
  重置夜扫连败();
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval", "setTimeout", "clearTimeout"] });
  vi.setSystemTime(new Date("2026-11-30T03:00:00Z"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => {
  停夜扫();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("夜扫任务出错写运行记录", () => {
  it("23 项各抛一次错：各有一条记录（任务名、类名、耗时、连败 1），不含注入的客户名 / 号码；23 项都照跑", async () => {
    for (const 名 of 各项) 状态.抛.set(名, Object.assign(new TypeError(`客户 ${毒} 校验失败`), { code: undefined }));
    启动夜扫(60_000);
    await 夜扫在跑();
    expect(状态.跑过).toHaveLength(各项.length);
    expect(new Set(状态.跑过)).toEqual(new Set(各项));
    expect(出错行们()).toHaveLength(各项.length);
    for (const x of 出错行们()) {
      expect(x).toMatchObject({ k: "err", src: "server", type: "夜扫任务出错", name: "TypeError", kind: "nightly", role: "系统", n: 1 });
      expect(String(x.route)).toMatch(/^夜扫\//);
      expect(typeof x.ms).toBe("number");
    }
    expect(new Set(出错行们().map((x) => String(x.route).slice(3)))).toEqual(new Set(各项));
    const 全 = JSON.stringify(出错行们());
    for (const 毒词 of ["张三丰", "13800138000", "zhang@example.com", "校验失败"]) expect(全).not.toContain(毒词);
  });

  it("只一项抛错：只有一条记录，其他项照跑；成功的不写", async () => {
    状态.抛.set("到期提醒", new RangeError(毒));
    启动夜扫(60_000);
    await 夜扫在跑();
    expect(状态.跑过).toHaveLength(各项.length);
    expect(出错行们()).toHaveLength(1);
    expect(出错行们()[0]).toMatchObject({ route: "夜扫/到期提醒", name: "RangeError", n: 1 });
    expect(JSON.stringify(出错行们())).not.toContain("张三丰");
    // 原来的 console.error 照旧
    expect(console.error).toHaveBeenCalled();
  });

  it("连续失败 n 递增 1→2→3；成功一次清零，再失败从 1 重来", async () => {
    状态.抛.set("定时分配", new Error("x"));
    启动夜扫(60_000);
    await 夜扫在跑(); // 启动那遍 n=1
    await 走一遍();
    await 走一遍();
    expect(出错行们().map((x) => x.n)).toEqual([1, 2, 3]);
    状态.抛.delete("定时分配");
    await 走一遍();
    状态.抛.set("定时分配", new Error("x"));
    await 走一遍();
    expect(出错行们().map((x) => x.n)).toEqual([1, 2, 3, 1]);
  });

  it("T-0885：到点没跑不清零、不写「跑成」；连败后真跑成写一条「跑成」，之后再成功不写", async () => {
    const { 盯夜扫任务, 记夜扫没跑 } = await import("@/lib/telemetry/job-error");
    const 坏 = () => 盯夜扫任务("样例", () => { throw new Error("x"); }).catch(() => null);
    const 跑成们 = () => 状态.全行.filter((x) => x.type === "夜扫任务跑成" && x.route === "夜扫/样例");
    for (let i = 0; i < 3; i++) await 坏();
    await 盯夜扫任务("样例", () => 记夜扫没跑("样例"));
    expect(跑成们()).toHaveLength(0);
    await 坏();
    expect(出错行们().filter((x) => x.route === "夜扫/样例").map((x) => x.n)).toEqual([1, 2, 3, 4]);
    await 盯夜扫任务("样例", () => 1);
    await 盯夜扫任务("样例", () => 1);
    expect(跑成们()).toHaveLength(1);
  });

  it("写记录本身失败：不影响下一项任务，也不抛", async () => {
    状态.写坏 = true;
    状态.抛.set("超时回收", new Error("a"));
    状态.抛.set("客户三态", new Error("b"));
    启动夜扫(60_000);
    await 夜扫在跑();
    expect(状态.跑过).toHaveLength(各项.length);
    expect(出错行们()).toHaveLength(0);
  });

  it("错误码：只收 P+4 位数字（e.code 或消息里的独立 P 码）；别的码不记", () => {
    expect(夜扫出错行("回收站清理", Object.assign(new Error("x"), { code: "P2034" }), 5, 1).code).toBe("P2034");
    expect(夜扫出错行("回收站清理", new Error("Invalid P2024 timed out"), 5, 1).code).toBe("P2024");
    expect(夜扫出错行("回收站清理", Object.assign(new Error("x"), { code: "ECONNRESET 13800138000" }), 5, 1).code).toBeUndefined();
    const 行 = 夜扫出错行("合并申请", new Error(`${毒} P2002`), 7.6, 2, Date.parse("2026-11-30T00:00:00Z"));
    expect(行).toMatchObject({ ms: 8, n: 2, code: "P2002", msg: "夜扫任务「合并申请」出错" });
    expect(JSON.stringify(行)).not.toContain("张三丰");
  });
});

describe("夜扫完成写耗时记录（短板 #10 前置）", () => {
  const 完成行 = () => 状态.全行.filter((x) => x.type === "夜扫完成");

  it("起钟那遍写 1 行夜扫完成：开始 / 结束 / 总 ms / 每项耗时，项数对，没有出错项", async () => {
    启动夜扫(60_000);
    await 夜扫在跑();
    const 行 = 完成行();
    expect(行).toHaveLength(1);
    const x = 行[0] as { start: string; end: string; ms: number; boot: boolean; items: { 项: string; ms: number; 出错?: boolean }[] };
    expect(x.boot).toBe(true);
    expect(Date.parse(x.start)).toBeLessThanOrEqual(Date.parse(x.end));
    expect(typeof x.ms).toBe("number");
    const 名们 = x.items.map((i) => i.项);
    for (const 名 of 各项) expect(名们).toContain(名);
    expect(x.items.length).toBeGreaterThanOrEqual(各项.length);
    expect(x.items.every((i) => typeof i.ms === "number" && !i.出错)).toBe(true);
  });

  it("某项抛错：该项出错=true，其余项仍记；平时空转的后续遍数不写", async () => {
    状态.抛.set("到期提醒", new RangeError(毒));
    启动夜扫(60_000);
    await 夜扫在跑();
    const x = 完成行()[0] as { items: { 项: string; 出错?: boolean }[] };
    expect(x.items.filter((i) => i.出错).map((i) => i.项)).toEqual(["到期提醒"]);
    expect(x.items.length).toBeGreaterThanOrEqual(各项.length);
    expect(JSON.stringify(完成行())).not.toContain("张三丰");
    状态.抛.clear();
    状态.全行 = [];
    await 走一遍(); // 空转遍：快、没出错 → 不写
    expect(完成行()).toHaveLength(0);
    状态.抛.set("定时分配", new Error("x"));
    await 走一遍(); // 有项出错 → 写
    expect(完成行()).toHaveLength(1);
  });

  it("一直空转：每 10 分钟写 1 行（告警靠它知道系统还活着）；这期间因别的缘故写过就重新数", async () => {
    启动夜扫(60_000);
    await 夜扫在跑();
    状态.全行 = [];
    for (let i = 0; i < 9; i++) await 走一遍();
    expect(完成行()).toHaveLength(0);
    await 走一遍();
    expect(完成行()).toHaveLength(1);
    for (let i = 0; i < 5; i++) await 走一遍();
    状态.抛.set("定时分配", new Error("x"));
    await 走一遍();
    状态.抛.clear();
    expect(完成行()).toHaveLength(2);
    for (let i = 0; i < 9; i++) await 走一遍();
    expect(完成行()).toHaveLength(2);
    await 走一遍();
    expect(完成行()).toHaveLength(3);
  });

  it("夜扫完成行 k 是 info，不是 err（告警 / 日报按 k=err 算报错）", async () => {
    启动夜扫(60_000);
    await 夜扫在跑();
    expect(完成行()[0]).toMatchObject({ k: "info", type: "夜扫完成" });
  });

  it("任务内部吞掉的错（自己调了 记夜扫结果 后正常返回）：该项也记出错", async () => {
    开夜扫一遍(Date.now());
    await 盯夜扫任务("吞错项", async () => {
      记夜扫结果("吞错项", { e: new Error("x") }, 0);
      return null;
    });
    await 盯夜扫任务("好项", async () => null);
    收夜扫一遍(true);
    const x = 完成行()[0] as { items: { 项: string; 出错?: boolean }[] };
    expect(x.items).toEqual([{ 项: "吞错项", ms: expect.any(Number), 出错: true }, { 项: "好项", ms: expect.any(Number) }]);
  });

  it("整遍 ≥ 1 秒、无错、非起钟遍：也写；不足 1 秒不写", async () => {
    开夜扫一遍(Date.now());
    await 盯夜扫任务("慢项", async () => null);
    收夜扫一遍(false, Date.now() + 1000);
    expect(完成行()).toHaveLength(1);
    expect((完成行()[0] as { boot: boolean }).boot).toBe(false);
    状态.全行 = [];
    开夜扫一遍(Date.now());
    收夜扫一遍(false, Date.now() + 999);
    expect(完成行()).toHaveLength(0);
  });

  it("写记录失败：吞掉，夜扫照跑", async () => {
    状态.写坏 = true;
    启动夜扫(60_000);
    await 夜扫在跑();
    expect(状态.跑过).toHaveLength(各项.length);
  });
});
