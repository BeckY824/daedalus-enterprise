/**
 * T-1752：负责人本人转让先审核——审核通过、驳回两个动作。数据全是编的，时钟固定注入。
 */
import { afterAll, beforeAll, beforeEach, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath() {}, revalidateTag() {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
const 当前 = vi.hoisted(() => ({ 我: { id: "sys", name: "sys", role: "SALES" } }));
/** 撤回「读单子之后、改状态之前」插一步（撤回和审核通过几乎同时） */
const 插队 = vi.hoisted(() => ({ 做: null as null | (() => Promise<unknown>) }));
const 暂停 = vi.hoisted(() => ({ 人: "" }));
/** 审核「读单子之后、写单子之前」插一步（在查回收暂停那道闸里） */
const 审中 = vi.hoisted(() => ({ 做: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/enterprise/recycle-cap", async (原) => {
  const 实 = await 原<typeof import("@/lib/enterprise/recycle-cap")>();
  return { ...实, 回收暂停问题: async (...参: Parameters<typeof 实.回收暂停问题>) => { const 做 = 审中.做; 审中.做 = null; await 做?.(); return 参[0] === 暂停.人 ? "回收次数已满，暂停接收" : 实.回收暂停问题(...参); } };
});
vi.mock("@/lib/enterprise/handover-db", async (原) => {
  const 实 = await 原<typeof import("@/lib/enterprise/handover-db")>();
  return { ...实, 了结: async (...参: Parameters<typeof 实.了结>) => { const 做 = 插队.做; 插队.做 = null; await 做?.(); return 实.了结(...参); } };
});
vi.mock("@/lib/auth", () => ({ requireUser: async () => 当前.我, getCurrentUser: async () => 当前.我 }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 撤回交接, 改接手人, 确认交接 } from "@/app/(app)/customers/handover-actions";
import { 审核通过交接, 审核驳回交接 } from "@/app/(app)/customers/handover-review-actions";
import { 审核相关 } from "@/app/(app)/customers/handover-review-read";
import { 审核通知 } from "@/lib/enterprise/handover-review";
import { 挂起移交作废 } from "@/lib/enterprise/handover-expire";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 默认组织规则 } from "@/lib/project-core/org-rules";

const 人们: [string, string, string | null][] = [
  ["sys", "director", null], ["mgr", "sales_mgr", null], ["mgr2", "sales_mgr", null],
  ["n1", "sales", "mgr"], ["n2", "sales", "mgr"], ["n3", "sales", "mgr"],
];
const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 天 = 86400_000;

beforeAll(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterAll(async () => { vi.useRealTimers(); vi.unstubAllEnvs(); await prisma.$disconnect(); });
beforeEach(async () => {
  暂停.人 = "";
  审中.做 = null;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  await resetDb();
  invalidateSettingsCache();
  await prisma.user.createMany({ data: 人们.map(([id]) => ({ id, name: id, email: `${id}@x`, password: "x", role: "SALES" })) });
  await prisma.entMember.createMany({ data: 人们.map(([userId, bizRole, managerId]) => ({ userId, bizRole, managerId })) });
  await setSetting("business", { projectMode: true });
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "c", name: "名-c", phone: "", salesOwnerId: "n1" } });
}, 60_000);

const 单 = (to = "n2", status = "待审核") => prisma.entHandover.create({ data: { id: "h", kind: "转让", fromUserId: "n1", toUserId: to, byUserId: "n1", customerIds: JSON.stringify(["c"]), counts: JSON.stringify({ 客户: 1 }), status, reviewerId: "mgr" } });
const 做 = <T>(我: string, 干: () => Promise<T>) => { 当前.我 = { id: 我, name: 我, role: "SALES" }; 忘掉企业版范围(); return 以谁的身份(我, 干); };
const 现接手 = async () => (await prisma.entHandover.findUnique({ where: { id: "h" } }))?.toUserId ?? "";
const 过 = async (我: string, 改线?: Parameters<typeof 审核通过交接>[2]) => { const to = await 现接手(); return 做(我, () => 审核通过交接("h", to, 改线)); };
const 驳 = async (我: string, 因 = "客户还在谈价") => { const to = await 现接手(); return 做(我, () => 审核驳回交接("h", 因, to)); };
const 看 = () => prisma.entHandover.findUniqueOrThrow({ where: { id: "h" } });
const 归 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: "c" } })).salesOwnerId;
const 通知 = async (userId: string) => (await prisma.entNotice.findMany({ where: { userId } })).map((n) => n.title);
const 没写 = async () => {
  expect(await 看()).toMatchObject({ status: "待审核", reviewedAt: null });
  expect(await 归()).toBe("n1");
  expect(await prisma.entNotice.count()).toBe(0);
  expect(await prisma.auditLog.count()).toBe(0);
};

it("审核通过：变待确认，记审核人和时间，通知接手人，客户不动", async () => {
  await 单();
  await 审核通知({ id: "n1", name: "n1" }, "h");
  expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: "mgr" } })).link).toBe("/customers?handover=review");
  expect(await 过("mgr")).toMatchObject({ ok: true });
  expect(await 看()).toMatchObject({ status: "待确认", reviewerId: "mgr", reviewedAt: 此刻 });
  expect(await 归()).toBe("n1");
  expect(await 通知("n2")).toHaveLength(1);
});

it("上级本人就是接手人：通过即接手", async () => {
  await 单("mgr");
  expect(await 过("mgr")).toMatchObject({ ok: true, 客户: 1 });
  expect(await 看()).toMatchObject({ status: "已确认", reviewerId: "mgr", reviewedAt: 此刻 });
  expect(await 归()).toBe("mgr");
});

it("驳回：变已驳回，归属不动，通知发起人", async () => {
  await 单();
  expect(await 驳("mgr")).toMatchObject({ ok: true });
  expect(await 看()).toMatchObject({ status: "已驳回", reviewerId: "mgr", reviewedAt: 此刻, doneById: "mgr" });
  expect(await 归()).toBe("n1");
  expect(await 通知("n1")).toHaveLength(1);
  expect(await 通知("n2")).toEqual([]);
});

it("驳回理由必填", async () => {
  await 单();
  expect(await 驳("mgr", "  ")).toEqual({ ok: false, error: "请写驳回理由" });
  await 没写();
});

it("不是审核人：发起人、接手人、别的上级都拒，什么都不写", async () => {
  await 单();
  for (const 我 of ["n1", "n2", "mgr2", "sys"]) {
    expect(await 过(我)).toMatchObject({ ok: false, error: expect.stringContaining("审核人") });
    expect(await 驳(我)).toMatchObject({ ok: false, error: expect.stringContaining("审核人") });
  }
  await 没写();
});

it("两边同时点：只有一次生效", async () => {
  await 单();
  const 果 = await Promise.all([过("mgr"), 过("mgr")]);
  expect(果.filter((r) => r.ok)).toHaveLength(1);
  expect(果.find((r) => !r.ok)).toMatchObject({ error: "这条已经处理过了，刷新看看" });
  expect(await 通知("n2")).toHaveLength(1);
});

it("已撤回、已作废的单：提示处理过了", async () => {
  await 单();
  expect((await 做("n1", () => 撤回交接("h"))).ok).toBe(true);
  expect(await 过("mgr")).toEqual({ ok: false, error: "这条已经处理过了，刷新看看" });
  await prisma.entHandover.update({ where: { id: "h" }, data: { status: "已作废" } });
  expect(await 驳("mgr")).toEqual({ ok: false, error: "这条已经处理过了，刷新看看" });
  expect((await 看()).status).toBe("已作废");
});

it("待审核时接手人不能直接确认", async () => {
  await 单();
  expect((await 做("n2", () => 确认交接("h"))).ok).toBe(false);
  await 没写();
});

it("接手人已停用：不通过，说明原因，单子仍待审核", async () => {
  await 单();
  await prisma.user.update({ where: { id: "n2" }, data: { active: false } });
  expect(await 过("mgr")).toMatchObject({ ok: false, error: expect.stringContaining("停用") });
  await 没写();
});

it("通过后满 7 天才过期：审核前已经挂了多久不算", async () => {
  const 午 = new Date(此刻.getTime() + 6 * 3600_000); // 北京中午：到点落在夜里的要等天亮才作废（T-1787）
  vi.setSystemTime(午);
  await 单();
  await prisma.entHandover.update({ where: { id: "h" }, data: { createdAt: new Date(午.getTime() - 8 * 天) } });
  expect((await 过("mgr")).ok).toBe(true);
  vi.setSystemTime(new Date(午.getTime() + 6 * 天 + 3600_000));
  await 挂起移交作废(new Date()); // 头一轮只发预告，满一天的下一轮才作废
  vi.setSystemTime(new Date(午.getTime() + 7 * 天 - 1000));
  await 挂起移交作废(new Date());
  expect((await 看()).status).toBe("待确认");
  vi.setSystemTime(new Date(午.getTime() + 7 * 天 + 2 * 3600_000));
  await 挂起移交作废(new Date());
  expect((await 看()).status).toBe("已作废");
});

it("撤回和审核通过撞在一起：撤回成功，收过「等你确认」的接手人也收到撤回通知", async () => {
  await 单();
  插队.做 = async () => { expect((await 过("mgr")).ok).toBe(true); 当前.我 = { id: "n1", name: "n1", role: "SALES" }; };
  expect((await 做("n1", () => 撤回交接("h"))).ok).toBe(true);
  expect((await 看()).status).toBe("已撤回");
  const 收到 = await 通知("n2");
  expect(收到).toHaveLength(2);
  expect(收到.join()).toContain("撤回");
});

it.each(["n2", "mgr"])("接手人 %s 回收暂停：不通过，说明原因，单子仍待审核", async (to) => {
  await 单(to);
  暂停.人 = to;
  const r = await 过("mgr");
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining("单子仍待审核") });
  expect(JSON.stringify(r)).not.toContain("改接手人");
  await 没写();
});

const 项目 = (id: string, ownerId: string, customerId = "c") =>
  prisma.project.create({ data: { id, name: `项目-${id}`, customerId, ownerId, creatorId: ownerId, phase: "商机", node: "痛点挖掘" } });
const 带项目的单 = async () => {
  await 项目("pj", "n1");
  await 单();
  await prisma.entHandover.update({ where: { id: "h" }, data: { projectIds: JSON.stringify(["pj"]) } });
};
const 拦下 = async (因: string) => {
  const r = await 过("mgr");
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining(因) });
  expect(r).toMatchObject({ error: expect.stringContaining("单子仍待审核") });
  await 没写();
};

it("接手人只能销售（已分出的项目、接手人是市场）：不通过，说明原因，单子仍待审核", async () => {
  await prisma.entMember.update({ where: { userId: "n2" }, data: { bizRole: "marketing_mgr" } });
  忘掉企业版范围();
  await 带项目的单();
  await 拦下("负责人只能是销售");
});

it("接手人冷却中（这位刚从他手里收回）：不通过，说明原因，单子仍待审核", async () => {
  await prisma.customerOwnerLog.create({ data: { customerId: "c", kind: "pool-release", userId: "mgr", fromOwnerId: "n2", reason: "超时回收", at: new Date(此刻.getTime() - 天) } });
  await 单();
  await 拦下("天内不能回到");
});

it("跨业务线没确认：不通过，说明原因，单子仍待审核", async () => {
  await prisma.entMember.update({ where: { userId: "n1" }, data: { line: "内贸" } });
  await prisma.entMember.update({ where: { userId: "n2" }, data: { line: "外贸" } });
  await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "内贸" } });
  忘掉企业版范围();
  await 单();
  await 拦下("业务线");
});

it("接手人被手动暂停：不通过，说明原因，单子仍待审核", async () => {
  await setSetting(规则.线索分配.key, true); // 规则关着时不看手拨的状态
  await setSetting(自动分配不参与key, { n2: "暂停" });
  invalidateSettingsCache();
  await 单();
  await 拦下("暂停");
});

it("接手人持有到上限：通过时放行，接手人确认时拦，交接停在待确认", async () => {
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 1 } });
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "c2", name: "名-c2", phone: "", salesOwnerId: "n2" } });
  await 项目("pj2", "n2", "c2");
  await 带项目的单();
  expect((await 过("mgr")).ok).toBe(true);
  const r = await 做("n2", () => 确认交接("h"));
  expect(r).toMatchObject({ ok: false, error: expect.stringContaining("最多还能") });
  expect((await 看()).status).toBe("待确认");
  expect(await 归()).toBe("n1");
});

it("审过以后发起人换接手人：退回待审核，新的那位要重新审才能接", async () => {
  await 单();
  await 审核通知({ id: "n1", name: "n1" }, "h");
  expect(await 过("mgr")).toMatchObject({ ok: true });
  expect(await 做("n1", () => 改接手人("h", "n3"))).toMatchObject({ ok: true });
  expect(await 看()).toMatchObject({ status: "待审核", toUserId: "n3", reviewerId: "mgr" });
  expect(await 通知("n3")).toEqual([]);
  expect(await 做("n3", () => 确认交接("h"))).toMatchObject({ ok: false });
  expect(await 归()).toBe("n1");
  const 审 = await prisma.entNotice.findMany({ where: { userId: "mgr", dedupeKey: "handover:h:审核" } });
  expect(审).toHaveLength(1);
  expect(审[0]).toMatchObject({ readAt: null, title: expect.stringContaining("n3") });
  expect(await 过("mgr")).toMatchObject({ ok: true });
  expect(await 通知("n3")).toHaveLength(1);
  expect(await 做("n3", () => 确认交接("h"))).toMatchObject({ ok: true });
  expect(await 归()).toBe("n3");
});

it("没审过的老单换接手人也要审；换回原来那位，通过后再提醒 TA 一次", async () => {
  await 单("n2", "待确认");
  expect(await 做("n1", () => 改接手人("h", "n3"))).toMatchObject({ ok: true });
  expect(await 过("mgr")).toMatchObject({ ok: true });
  expect(await 做("n1", () => 改接手人("h", "n2"))).toMatchObject({ ok: true });
  expect(await 过("mgr")).toMatchObject({ ok: true });
  expect(await 做("n1", () => 改接手人("h", "n3"))).toMatchObject({ ok: true });
  expect(await 过("mgr")).toMatchObject({ ok: true });
  expect(await prisma.entNotice.findMany({ where: { userId: "n3", dedupeKey: "handover:h:发起" } })).toMatchObject([{ readAt: null }]);
});

it("直属上级只能看（管理员角色）：不卡着，换总管理审", async () => {
  await prisma.entMember.update({ where: { userId: "mgr" }, data: { bizRole: "admin" } });
  忘掉企业版范围();
  await 单();
  await prisma.entHandover.update({ where: { id: "h" }, data: { reviewerId: "mgr" } });
  await 审核通知({ id: "n1", name: "n1" }, "h");
  expect(await 通知("mgr")).toEqual([]);
  expect(await 通知("sys")).toHaveLength(1);
  expect(await 过("mgr")).toMatchObject({ ok: false });
  expect(await 过("sys")).toMatchObject({ ok: true });
  expect(await 看()).toMatchObject({ status: "待确认", reviewerId: "sys" });
});

it("审核条和动作认同一批人：直属上级只能看时，条上给总管理", async () => {
  await prisma.entMember.update({ where: { userId: "mgr" }, data: { bizRole: "admin" } });
  忘掉企业版范围();
  await 单();
  await prisma.entHandover.update({ where: { id: "h" }, data: { reviewerId: "mgr" } });
  expect((await 做("sys", () => 审核相关())).等我审核.map((x) => x.id)).toEqual(["h"]);
  expect((await 做("mgr", () => 审核相关())).等我审核).toEqual([]);
});

it("换人重审时撤回：新接手人不知情、收不到撤回；审核人那条标已读", async () => {
  await 单();
  await 审核通知({ id: "n1", name: "n1" }, "h");
  await 过("mgr");
  await 做("n1", () => 改接手人("h", "n3"));
  expect(await 做("n1", () => 撤回交接("h"))).toMatchObject({ ok: true });
  expect(await 通知("n3")).toEqual([]);
  expect((await prisma.entNotice.findFirstOrThrow({ where: { userId: "mgr", dedupeKey: "handover:h:审核" } })).readAt).not.toBeNull();
});

/* ───── 审核人改业务线（T-1752 补二） ───── */
const 原确认 = JSON.stringify([{ 种: "客户", id: "c", 原负责人: "n1", 原线: "内贸", 新线: "内贸" }]);
const 改外贸 = [{ 种: "客户" as const, id: "c", 新线: "外贸" as const }];
const 客户线 = async () => (await prisma.customer.findUniqueOrThrow({ where: { id: "c" } })).bizLine;
async function 跨线单(to = "n2") {
  await prisma.entMember.update({ where: { userId: "n1" }, data: { line: "内贸" } });
  await prisma.entMember.update({ where: { userId: to }, data: { line: "外贸" } });
  await prisma.customer.update({ where: { id: "c" }, data: { bizLine: "内贸" } });
  忘掉企业版范围();
  await 单(to);
  await prisma.entHandover.update({ where: { id: "h" }, data: { lineConfirm: 原确认 } });
}
const 线没动 = async () => {
  await 没写();
  expect((await 看()).lineConfirm).toBe(原确认);
  expect(await 客户线()).toBe("内贸");
};

it("看到的接手人和单上对不上（或没带）：通过、驳回都拒，什么都不写", async () => {
  await 跨线单();
  for (const 看到 of ["n3", undefined as unknown as string]) {
    expect(await 做("mgr", () => 审核通过交接("h", 看到, 改外贸))).toEqual({ ok: false, error: "接手人换过了，刷新再审" });
    expect(await 做("mgr", () => 审核驳回交接("h", "测试原因", 看到))).toEqual({ ok: false, error: "接手人换过了，刷新再审" });
  }
  await 线没动();
});

const 坏改线: [string, unknown][] = [
  ["少了", []],
  ["多了", [...改外贸, { 种: "项目", id: "pj", 新线: "外贸" }]],
  ["换了编号", [{ 种: "客户", id: "c9", 新线: "外贸" }]],
  ["重复", [...改外贸, ...改外贸]],
  ["线不认", [{ 种: "客户", id: "c", 新线: "暂不分配" }]],
  ["种不认", [{ 种: "线索", id: "c", 新线: "外贸" }]],
  ["不是数组", "外贸"],
  ["空项", [null]],
];
it.each(坏改线)("改线%s：拒，一个字不写", async (_名, 改线) => {
  await 跨线单();
  expect(await 过("mgr", 改线 as never)).toEqual({ ok: false, error: "刷新再审" });
  await 线没动();
});

it("单上没确认过线却交来改线：拒", async () => {
  await 单();
  expect(await 过("mgr", 改外贸)).toEqual({ ok: false, error: "刷新再审" });
  await 没写();
});

it("改线后通过：原线和原负责人只认单上的，写进单子和操作日志，发起人收到说明，确认后按改后的线落", async () => {
  await 跨线单();
  const 夹带 = [{ ...改外贸[0], 原负责人: "n3", 原线: "外贸" }];
  expect(await 过("mgr", 夹带)).toMatchObject({ ok: true });
  expect(await 看()).toMatchObject({ status: "待确认" });
  expect(JSON.parse((await 看()).lineConfirm!)).toEqual([{ 种: "客户", id: "c", 原负责人: "n1", 原线: "内贸", 新线: "外贸" }]);
  expect(await 客户线()).toBe("内贸");
  expect((await prisma.auditLog.findMany()).map((a) => JSON.stringify(a.detail)).join()).toContain("审核改线");
  const 信 = await prisma.entNotice.findMany({ where: { userId: "n1" } });
  expect(信).toHaveLength(1);
  expect(信[0].body).toContain("客户「名-c」：你选的是内贸，审核改成外贸");
  expect((await 做("n2", () => 确认交接("h"))).ok).toBe(true);
  expect(await 客户线()).toBe("外贸");
});

it.each([["没传改线", undefined], ["改线和单上一样", [{ 种: "客户" as const, id: "c", 新线: "内贸" as const }]]])("%s：单上的线不变，不另通知发起人", async (_名, 改线) => {
  await 跨线单();
  expect((await 过("mgr", 改线)).ok).toBe(true);
  expect((await 看()).lineConfirm).toBe(原确认);
  expect(await 通知("n1")).toEqual([]);
});

it("审核人就是接手人：改后的线在接手那一笔里写好，发起人收到说明", async () => {
  await 跨线单("mgr");
  expect(await 过("mgr", 改外贸)).toMatchObject({ ok: true, 客户: 1 });
  expect((await 看()).status).toBe("已确认");
  expect(JSON.parse((await 看()).lineConfirm!)[0]).toMatchObject({ 原线: "内贸", 新线: "外贸" });
  expect(await 客户线()).toBe("外贸");
  expect((await prisma.entNotice.findMany({ where: { userId: "n1" } })).map((n) => n.body).join()).toContain("你选的是内贸，审核改成外贸");
});

it("审核人就是接手人、接手在事务里失败：单子和客户上的线都不变", async () => {
  await setSetting("orgRules", { ...默认组织规则, 公海: { ...默认组织规则.公海, 持有上限开: true, 默认上限: 1 } });
  invalidateSettingsCache();
  await prisma.customer.create({ data: { id: "c2", name: "名-c2", phone: "", salesOwnerId: "mgr" } });
  await 项目("pj2", "mgr", "c2"); await 项目("pj3", "n1"); // 上限按项目数，不按客户数
  await 跨线单("mgr");
  expect(await 过("mgr", 改外贸)).toMatchObject({ ok: false, error: expect.stringContaining("仍待审核") });
  await 线没动();
});

it.each([["接手人", { toUserId: "n3" }], ["线", { lineConfirm: "[]" }]])("审核中途%s被换掉：不通过，不盖掉新值", async (_名, 新值) => {
  await 跨线单();
  审中.做 = () => prisma.entHandover.update({ where: { id: "h" }, data: 新值 });
  expect((await 过("mgr", 改外贸)).ok).toBe(false);
  expect(await 看()).toMatchObject({ status: "待审核", ...新值 });
});
