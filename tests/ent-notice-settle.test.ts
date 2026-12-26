import { describe, expect, it, vi, beforeEach } from "vitest";

const 更新 = vi.fn(async (_: unknown) => ({ count: 1 }));
const 还待 = vi.fn(async () => 0);
let 看别人 = false;
let 未读键: string[] = [];
let 项目行: { id: string; result: string | null; nextStepAt: Date | null }[] = [];
vi.mock("@/lib/prisma", () => ({ prisma: { entNotice: { updateMany: (x: unknown) => 更新(x), findMany: async () => 未读键.map((dedupeKey) => ({ dedupeKey })) }, project: { findMany: async () => 项目行 }, entShareConfirm: { count: () => 还待() } } }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));
vi.mock("@/lib/enterprise/notice-live", () => ({ 消息现况们: async () => ({}) }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ id: "u-jia" }) }));
vi.mock("@/lib/enterprise/view-as", () => ({ 正在切换视图: async () => 看别人 }));

import { 划转办结, 共享办结, 计划办结, 下一步办结, 标这些已读 } from "@/lib/enterprise/notice-settle";
import { 看过消息 } from "@/app/(app)/notice-seen-actions";
import { 动作改过数据 } from "@/lib/page-fresh";
import { calendarDay } from "@/lib/schedule-date";

const 条件 = (i = 0) => (更新.mock.calls[i][0] as { where: Record<string, unknown> }).where;

describe("消息联动：办成即标已读", () => {
  beforeEach(() => { 更新.mockClear(); 还待.mockResolvedValue(0); 看别人 = false; 未读键 = []; 项目行 = []; });

  it("别人批了：收到这条的人都标（不限人）", async () => {
    await 划转办结(["cap-a"]);
    expect(条件().userId).toBeUndefined();
    expect(条件().dedupeKey).toEqual({ in: ["legacy-transfer:cap-a"] });
  });

  it("标已读失败不往外抛", async () => {
    const 警 = vi.spyOn(console, "warn").mockImplementation(() => {});
    更新.mockRejectedValueOnce(new Error("库忙"));
    await expect(划转办结(["cap-a"])).resolves.toBe(0);
    警.mockRestore();
  });

  it("键和前缀都空：一条不动", async () => {
    await 标这些已读({ 键: [] });
    expect(更新).not.toHaveBeenCalled();
  });

  it("还有别人没确认：只标办的这位", async () => {
    还待.mockResolvedValue(1);
    await 共享办结("p1", "u-jia");
    expect(条件().dedupeKey).toEqual({ in: ["share-confirm:ask:p1:u-jia"] });
  });

  it("改期：按这条计划的前缀标（之后新发的提醒是新行，仍未读）", async () => {
    await 计划办结(["plan-a"]);
    expect(条件()).toMatchObject({ readAt: null, OR: [{ dedupeKey: { startsWith: "due:plan:plan-a:" } }, { dedupeKey: { startsWith: "overdue:plan:plan-a:" } }] });
  });

  it("项目下一步改期：旧日子的提醒标已读，现在这天的不动", async () => {
    const 现在 = new Date(0), 这天 = calendarDay(现在), 前一天 = calendarDay(new Date(现在.getTime() - 86_400_000));
    项目行 = [{ id: "p1", result: null, nextStepAt: 现在 }];
    未读键 = [`due:next:p1:${前一天}`, `overdue:next:p1:${这天}`];
    await 下一步办结(["p1"]);
    expect(更新).toHaveBeenCalledTimes(1);
    expect(条件().dedupeKey).toEqual({ in: [`due:next:p1:${前一天}`] });
  });

  it("看过只标本人的；看别人时不写库；编号不对不写库", async () => {
    await 看过消息("邀请", "p1");
    expect(条件()).toMatchObject({ userId: "u-jia", OR: [{ dedupeKey: { startsWith: "invite:p1:u-jia:" } }] });
    更新.mockClear();
    看别人 = true;
    await 看过消息("邀请", "p1");
    看别人 = false;
    await 看过消息("邀请", "p1:u-yi");
    expect(更新).not.toHaveBeenCalled();
  });

  it("待办里点开计划那一行：只标这条计划的提醒；回有没有标到", async () => {
    expect(await 看过消息("跟进计划", "plan-a")).toBe(true);
    expect(条件()).toMatchObject({ userId: "u-jia", OR: [{ dedupeKey: { startsWith: "due:plan:plan-a:" } }, { dedupeKey: { startsWith: "overdue:plan:plan-a:" } }] });
    更新.mockResolvedValueOnce({ count: 0 });
    expect(await 看过消息("跟进计划", "plan-a")).toBe(false);
  });

  it("只有改过数据的服务端动作才发失效事件", () => {
    const 请求 = new Headers({ "next-action": "x" });
    expect(动作改过数据("POST", 请求, new Headers({ "x-action-revalidated": "1" }))).toBe(true);
    expect(动作改过数据("POST", 请求, new Headers())).toBe(false);
    expect(动作改过数据("POST", 请求, new Headers({ "x-action-revalidated": "0" }))).toBe(false);
    expect(动作改过数据("GET", 请求, new Headers({ "x-action-revalidated": "1" }))).toBe(false);
  });
});
