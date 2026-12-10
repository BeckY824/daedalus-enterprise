import { describe, expect, it } from "vitest";
import { 对话分组 } from "@/app/(app)/dashboard/chat-groups";

/* 注入时钟：now = 一个固定的毫秒数（北京时间那天是周三 06:13）。期望值按这个钟点往回推：
   周三 = 今天；周二、周一 = 本周（不含今天）；周日起 = 更早；北京 0 点前后一分钟分居两边 */
const 日 = 86_400_000;
const now = new Date(1_700_000_000_000);
const 行 = (id: string, 前: number) => ({ id, title: id, lastAskedAt: new Date(now.getTime() - 前).toISOString(), 条数: 1, pinnedAt: null });
const 名们 = (组: ReturnType<typeof 对话分组>, 名: string) => 组.find(([n]) => n === 名)![1].map((r) => r.id);

describe("对话分组：今天 / 本周（不含今天）/ 更早，按北京日历日", () => {
  const 北京今天零点前 = 6 * 3600_000 + 14 * 60_000; // 北京 0 点前 1 分钟（前一天 23:59）
  const 北京今天零点后 = 6 * 3600_000; // 北京 0:13，已是今天
  const 组 = 对话分组([行("now", 0), 行("零点后", 北京今天零点后), 行("零点前", 北京今天零点前), 行("周一", 2 * 日), 行("周日", 3 * 日), 行("旧", 30 * 日)], now);
  it("组序固定，早上问的到了晚上仍在今天", () => {
    expect(组.map(([n]) => n)).toEqual(["今天", "本周", "更早"]);
    expect(名们(组, "今天")).toEqual(["now", "零点后"]);
  });
  it("本周不含今天；周一算本周，上周日起算更早；北京 0 点前一分钟还是昨天", () => {
    expect(名们(组, "本周")).toEqual(["零点前", "周一"]);
    expect(名们(组, "更早")).toEqual(["周日", "旧"]);
  });
  it("没有的组返回空数组（界面不显示）", () => {
    expect(对话分组([行("a", 0)], now).map(([, r]) => r.length)).toEqual([1, 0, 0]);
  });
});
