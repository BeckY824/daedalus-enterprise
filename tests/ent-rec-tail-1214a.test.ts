/**
 * 1214A 录音草稿提示 2 处 + 公海页脚 1 处：
 *   1. 「最后约 N 秒没存上」：页面被强杀后读本机「录到哪了」记号；正常结束 / 没记号不出；算不出写「最后一小段可能没存上」
 *   2. 断网提示不再写「约 0 秒」
 *   3. 公海页脚「共 X 行，其中 Y 行是别的业务线、只显示名称」；Y 为 0 / 开关关着和原来一字不差
 * 时间全是注入的毫秒数，不读真实今天。
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { 慢话, type 队列状态 } from "@/components/CoachRecorder/uploader";
import { 记进度, 尾丢话, 清存不下记号, 清进度 } from "@/components/CoachRecorder/chunk-store";
import { 分页总数文案 } from "@/app/(app)/pool/pool-footer";

const 库 = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), m };
};
const 基 = 1_000_000; // 任意固定起点（毫秒），不是日历日期
const 片 = 15_000;

describe("草稿条：最后约 N 秒没存上", () => {
  it("录了 21 秒、只交出 1 片（15 秒）→ 约 6 秒", () => {
    const s = 库();
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 + 21_000, 已存毫秒: 片 }, s);
    expect(尾丢话("u", "r", s)).toBe("最后约 6 秒没存上");
  });
  it("还没交出任何片、录了 9 秒 → 约 9 秒", () => {
    const s = 库();
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 + 9_000, 已存毫秒: 0 }, s);
    expect(尾丢话("u", "r", s)).toBe("最后约 9 秒没存上");
  });
  it("正常结束（完）不出这句；没有记号也不出", () => {
    const s = 库();
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 + 21_000, 已存毫秒: 片, 完: true }, s);
    expect(尾丢话("u", "r", s)).toBeNull();
    expect(尾丢话("u", "别的", s)).toBeNull();
  });
  it("差不到 1 秒不出", () => {
    const s = 库();
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 + 片 + 400, 已存毫秒: 片 }, s);
    expect(尾丢话("u", "r", s)).toBeNull();
  });
  it("算不出（心跳早于开录、存下的比录的长很多、字段缺）→ 最后一小段可能没存上", () => {
    const s = 库();
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 - 5_000, 已存毫秒: 0 }, s);
    expect(尾丢话("u", "r", s)).toBe("最后一小段可能没存上");
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 + 1_000, 已存毫秒: 片 }, s);
    expect(尾丢话("u", "r", s)).toBe("最后一小段可能没存上");
    s.setItem("crec-prog:u:r", JSON.stringify({ 段: 1 }));
    expect(尾丢话("u", "r", s)).toBe("最后一小段可能没存上");
  });
  it("清存不下记号（取消 / 丢掉 / 保存都走它）一起清掉进度记号", () => {
    const s = 库();
    记进度("u", "r", { 段: 1, 起: 基, 心跳: 基 + 21_000, 已存毫秒: 片 }, s);
    清存不下记号("u", "r", s);
    expect(尾丢话("u", "r", s)).toBeNull();
    记进度("u", "r2", { 段: 1, 起: 基, 心跳: 基 + 21_000, 已存毫秒: 片 }, s);
    清进度("u", "r2", s);
    expect(s.m.size).toBe(0);
  });
});

const 状: 队列状态 = { 待传字节: 0, 速度: null, 慢: false, 重试中: true, 错: null, 待登录: false, 已传片: 0, 停了: false };
describe("断网提示不写「约 0 秒」", () => {
  it("正在重试的那一小片（641 字节）也算：写约 1 秒，不写 0", () => {
    const 话 = 慢话({ ...状, 待传字节: 641 }, 3_000)!;
    expect(话).toContain("还有约 1 秒的录音没传上去");
    expect(话).not.toContain("约 0 秒");
  });
  it("字节折算多秒照旧（向上取整）", () => {
    expect(慢话({ ...状, 待传字节: 45_000 }, 3_000)).toBe("网络断了，还有约 15 秒的录音没传上去，联网后自动补传，先别关页面");
  });
  it("真是 0 字节就不写秒数", () => {
    const 话 = 慢话({ ...状, 待传字节: 0 }, 3_000)!;
    expect(话).toBe("网络断了，还有录音没传上去，联网后自动补传，先别关页面");
    expect(话).not.toMatch(/约 \d+ 秒/);
  });
  it("「网络较慢」那句同理", () => {
    const 话 = 慢话({ ...状, 重试中: false, 慢: true, 待传字节: 0 }, 3_000)!;
    expect(话).not.toMatch(/约 \d+ 秒/);
    expect(慢话({ ...状, 重试中: false, 慢: true, 待传字节: 300 }, 3_000)).toContain("还有约 1 秒");
  });
});

describe("公海页脚总数文案", () => {
  const 出 = (...a: Parameters<typeof 分页总数文案>) => renderToStaticMarkup(分页总数文案(...a) as never).replace(/<[^>]+>/g, "");
  it("别线 0 / 不传（开关关着）：和原来一字不差", () => {
    expect(出(3610, { 客户: 3610, 项目: 0 })).toBe("共 3,610 位客户");
    expect(出(3610, { 客户: 3610, 项目: 0 }, undefined, false, 0)).toBe("共 3,610 位客户");
    expect(出(12, { 客户: 10, 项目: 2 })).toBe("共 12 行（客户 10 位、项目 2 个）");
  });
  it("别线 > 0：共 X 行，其中 Y 行是别的业务线、只显示名称；「其中…」整块可换行", () => {
    const n = (v: number) => v.toLocaleString("zh-CN");
    expect(出(12656, { 客户: 12656, 项目: 0 }, n, false, 9046)).toBe("共 12,656 行，其中 9,046 行是别的业务线、只显示名称");
    const html = renderToStaticMarkup(分页总数文案(5, { 客户: 5, 项目: 0 }, n, true, 2) as never);
    expect(html).toContain('class="pool-pg-other"');
    expect(html).toContain("pool-pg-total");
  });
});

describe("进度记号的写法（注入时钟）", () => {
  it("心跳每秒写、片交了更新已存、正常结束写完、取消清掉", async () => {
    const { 建进度记号 } = await import("@/components/CoachRecorder/rec-progress");
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    vi.useFakeTimers();
    let 钟 = 基;
    const 记 = 建进度记号({ 账号: "u", 段: 1, 起: 基, 每片毫秒: 片, 编号: Promise.resolve("r"), 钟: () => 钟 }).开();
    await Promise.resolve();
    钟 = 基 + 21_000; 记.片交了(0); await vi.advanceTimersByTimeAsync(1_000);
    expect(尾丢话("u", "r")).toBe("最后约 6 秒没存上");
    记.记完();
    expect(尾丢话("u", "r")).toBeNull();
    记.清();
    expect(store.size).toBe(0);
    vi.useRealTimers(); vi.unstubAllGlobals();
  });
});
