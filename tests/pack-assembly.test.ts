/**
 * 装配登记表（T-1704）：功能包的夜间活从 src/packs/assembly.ts 取。任务全换成假的（不碰库），
 * 只看：跑哪几件、次序、出错互不影响且日志和记录名不变、包没装不跑、开关关着什么都不跑。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { 包名 } from "@/lib/pack-slots";

const 台 = vi.hoisted(() => ({ 跑过: [] as string[], 记名: [] as string[], 坏: new Set<string>(), 企业: true }));
const 活 = vi.hoisted(() => (名: string, 回: unknown = 0) => async () => {
  台.跑过.push(名);
  if (台.坏.has(名)) throw new Error("假故障");
  return 回;
});

vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => 台.企业 }));
vi.mock("@/lib/business", () => ({ getBusiness: async () => ({ projectMode: true }) }));
vi.mock("@/lib/telemetry/job-error", () => ({
  盯夜扫任务: async (名: string, 做: () => unknown) => { 台.记名.push(名); return 做(); },
  记夜扫没跑: () => {}, 开夜扫一遍: () => {}, 收夜扫一遍: () => {},
}));
vi.mock("@/lib/project/db", () => ({ 公海超时收回明细: 活("超时回收", { 收回: 0, 将回收提醒: 0, 上次扫: null, 漏扫天数: 0, 补提醒: 0 }) }));
vi.mock("@/lib/project/timeout", () => ({ 系统: { id: "sys" }, 回收原因前缀: "回收原因：" }));
vi.mock("@/lib/enterprise/digest-round", () => ({ 在一轮里: (做: () => unknown) => 做() }));
vi.mock("@/lib/enterprise/soft-delete", () => ({ 每天清一次: 活("回收站清理", {}) }));
vi.mock("@/lib/enterprise/due-notice", () => ({ 钟上到期提醒明细: 活("到期提醒", null) }));
vi.mock("@/lib/enterprise/pool-rating-db", () => ({ 公海评级钟一遍: async () => {} }));
vi.mock("@/lib/enterprise/handover-expire", () => ({ 挂起移交作废: 活("移交作废") }));
vi.mock("@/lib/enterprise/attach-approval", () => ({ 关闭未审完挂靠: 活("挂靠审批") }));
vi.mock("@/lib/enterprise/tri-state-db", () => ({ 三态夜扫: 活("客户三态", null) }));
vi.mock("@/lib/enterprise/tri-state-notice", () => ({ 钟上三态提醒: 活("三态提醒"), 钟上交接挂起兜底: 活("交接兜底") }));
vi.mock("@/lib/enterprise/use-count", () => ({ 钟上清使用计数: 活("使用计数清理") }));
vi.mock("@/lib/enterprise/scan-notice", () => ({ 钟上扫库检测: 活("扫库检测"), 钟上清扫库记录: 活("扫库记录清理") }));
vi.mock("@/lib/enterprise/pending-claim-remind", () => ({ 钟上待认领提醒: 活("待认领提醒") }));
vi.mock("@/lib/enterprise/important-days", () => ({ 钟上重要日子提醒: 活("重要日子提醒") }));
vi.mock("@/lib/enterprise/reply-notice", () => ({ 钟上指定回复提醒: 活("指定回复提醒") }));
vi.mock("@/lib/enterprise/prebrief-push", () => ({ 钟上见面提醒: 活("见面提醒") }));
vi.mock("@/lib/enterprise/scheduled-assign", () => ({ 钟上定时分配: 活("定时分配", { 执行: 0, 没分出去: 0 }) }));
vi.mock("@/lib/enterprise/reply-overdue", () => ({ 钟上超时自动转: 活("超时自动转", { 提醒: 0, 转出: 0 }) }));
vi.mock("@/lib/enterprise/reply-overdue-stats", () => ({ 夜里分析链表: 活("链表统计") }));
vi.mock("@/lib/enterprise/unread-cc", () => ({ 钟上未读抄送: 活("未读抄送") }));
vi.mock("@/lib/enterprise/share-confirm", () => ({ 钟上共享确认: 活("共享确认") }));
vi.mock("@/lib/enterprise/repeat-unbuilt-clock", () => ({ 钟上待补建提醒: 活("待补建提醒") }));
vi.mock("@/lib/enterprise/notice-sources", () => ({ 验证待办跟人: async () => {} }));
vi.mock("@/lib/project/lead-verify-timeout", () => ({ 钟上验证时限: 活("验证时限") }));
vi.mock("@/lib/enterprise/delete-request", () => ({ 作废失效申请: 活("删除申请作废") }));
vi.mock("@/lib/enterprise/line-fix", () => ({ 作废失效分错线: async () => {}, 钟上分错线提醒: 活("分错业务线") }));
vi.mock("@/lib/enterprise/repeat-inquiry-v1", () => ({ 扫重复咨询待办: 活("重复咨询待办"), 扫二次新建超时: 活("二次新建审批") }));
vi.mock("@/lib/enterprise/merge-request", () => ({ 钟上扫过期合并申请: 活("合并申请") }));
vi.mock("@/lib/enterprise/project-merge-request", () => ({ 钟上扫过期跨并申请: 活("跨并申请扫过期") }));
vi.mock("@/lib/enterprise/ai-balance-low", () => ({ 钟上余额提醒: async () => {} }));
vi.mock("@/lib/enterprise/reason-class-run", () => ({ 钟上归原因: async () => {} }));
vi.mock("@/lib/enterprise/feishu-card-flow", () => ({ 每天清飞书暂存: 活("飞书暂存清理") }));
vi.mock("@/lib/enterprise/feishu-push", () => ({ 收拾卡住的推送: 活("飞书推送") }));
vi.mock("@/lib/enterprise/feishu-repush", () => ({ 处理重推请求: 活("飞书补推") }));
vi.mock("@/lib/enterprise/objection-judge", () => ({ 钟上特殊裁定月通知: 活("特殊裁定月通知") }));
vi.mock("@/lib/enterprise/objection-remind", () => ({ 钟上待裁提醒: 活("异议待裁提醒"), 钟上手工退回提醒: 活("异议手工退回提醒") }));
vi.mock("@/lib/project/finance-board/due-remind", () => ({ 钟上财务提醒: 活("财务提醒") }));

import { 启动夜扫, 停夜扫, 夜扫在跑 } from "@/lib/project/nightly";

// 改登记式之前钟上那一遍的次序
const 全部次序 = [
  "超时回收", "客户三态", "三态提醒", "交接兜底", "扫库检测", "扫库记录清理", "使用计数清理", "飞书暂存清理", "回收站清理", "到期提醒", "财务提醒",
  "待认领提醒", "重要日子提醒", "定时分配", "指定回复提醒", "见面提醒", "链表统计", "超时自动转", "未读抄送", "共享确认", "待补建提醒", "验证时限",
  "特殊裁定月通知", "异议待裁提醒", "异议手工退回提醒", "删除申请作废", "分错业务线", "移交作废", "挂靠审批", "重复咨询待办", "二次新建审批", "合并申请",
  "跨并申请扫过期", "飞书推送", "飞书补推",
];

// 一遍收尾以后另起的三件不算在这一遍里
const 一遍里的 = () => 台.记名.filter((x) => !["公海评级", "AI 余额提醒", "原因归类"].includes(x));

let 日志: string[] = [];
let 错: string[] = [];

async function 跑一遍(装?: (包: 包名) => boolean) {
  启动夜扫(60_000, undefined, 装);
  await 夜扫在跑();
}

beforeEach(() => {
  台.跑过 = []; 台.记名 = []; 台.坏 = new Set(); 台.企业 = true; 日志 = []; 错 = [];
  // 固定在过了 00:05 的时刻；只接管日期，定时器照真的走
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(2000, 0, 5, 12, 0) });
  vi.spyOn(console, "log").mockImplementation((x) => { 日志.push(String(x)); });
  vi.spyOn(console, "error").mockImplementation((x) => { 错.push(String(x)); });
});
afterEach(() => { 停夜扫(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("装配登记表 · 夜间任务", () => {
  it("正常一遍：任务名、次序和改前一样", async () => {
    await 跑一遍();
    expect(一遍里的()).toEqual(全部次序);
    expect(台.跑过).toEqual(全部次序);
    expect(错).toEqual([]);
  });

  it("包的活全出错：别的照跑，日志那句和记录名照旧", async () => {
    台.坏 = new Set(["飞书暂存清理", "财务提醒", "特殊裁定月通知", "异议待裁提醒", "异议手工退回提醒", "飞书推送", "飞书补推"]);
    await 跑一遍();
    expect(一遍里的()).toEqual(全部次序);
    expect(错).toEqual([
      "[飞书暂存] 清理出错，下一遍再试", "[财务提醒] 出错，下一遍再试", "[特殊裁定月通知] 出错，下一遍再试", "[异议待裁提醒] 出错，下一遍再试",
      "[异议手工退回提醒] 出错，下一遍再试", "[飞书推送] 收拾卡住的行出错，下一遍再试", "[飞书补推] 出错",
    ]);
    expect(日志.some((x) => x.startsWith("[定时补跑]"))).toBe(true);
  });

  it.each([
    ["财务", ["财务提醒"]],
    ["飞书", ["飞书暂存清理", "飞书推送", "飞书补推"]],
    ["教练", ["特殊裁定月通知", "异议待裁提醒", "异议手工退回提醒"]],
  ] as const)("%s包没装：只少它那几件，明细里没有 undefined", async (缺, 少) => {
    await 跑一遍((包) => 包 !== 缺);
    expect(一遍里的()).toEqual(全部次序.filter((x) => !(少 as readonly string[]).includes(x)));
    expect(台.跑过).toEqual(一遍里的());
    expect(日志.join("\n")).not.toContain("undefined");
  });

  it("开关关着（不是企业版）：钟不起，什么都不跑", async () => {
    台.企业 = false;
    await 跑一遍();
    expect(台.跑过).toEqual([]);
    expect(台.记名).toEqual([]);
  });
});
