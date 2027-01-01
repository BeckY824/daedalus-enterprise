/** 要本人动手的消息进「要处理」、办完自动收掉（T-1592、T-1593）：真库，数据编造，时刻固定 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 消息现况们 } from "@/lib/enterprise/notice-live";
import { 提二次新建审批, 审二次新建, 扫二次新建超时 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 存回收上限, 记回收, 解除回收暂停 } from "@/lib/enterprise/recycle-cap";
import { 停用待交接通知 } from "@/lib/enterprise/offboard-void";
import { 出错告诉管理员 } from "@/lib/enterprise/scheduled-assign";

const T0 = 1_900_030_000_000; // 北京上午：夜里不算到期（T-1781），时刻落在凌晨「已过期」那一格判不出来
const 刻 = (分: number) => new Date(T0 + 分 * 60_000);
type 人 = { id: string; name: string; role: string };
let 管: 人, 上: 人, 甲: 人, 乙: 人, 号 = 0;
const 刷 = () => { invalidateSettingsCache(); 清能力缓存(); 忘掉企业版范围(); };
const 建 = async (key: string, role: string, bizRole: string, managerId?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId } });
  return { id: u.id, name: u.name, role };
};
const 单子 = async (改: object = {}) => {
  const n = ++号;
  const c = await prisma.customer.create({ data: { name: `编造客户${n}`, phone: `1390000${String(n).padStart(4, "0")}`, salesOwnerId: 甲.id } });
  const p = await prisma.project.create({ data: { name: `编造项目${n}`, customerId: c.id, ownerId: 甲.id, creatorId: 甲.id, phase: "订单", node: "生产备货", ...改 } });
  return { c: c.id, p: p.id };
};
const 发 = (u: 人, dedupeKey: string, 分 = 2) => prisma.entNotice.create({ data: { userId: u.id, kind: "编造", title: "编造", dedupeKey, createdAt: 刻(分) } });
const 态 = async (u: 人, n: { id: string }) => { 忘掉企业版范围(); return (await 消息现况们(u, [n], 刻(60)))[n.id].态; };
const 收到 = (u: 人, 头: string) => prisma.entNotice.findMany({ where: { userId: u.id, dedupeKey: { startsWith: 头 } }, orderBy: { createdAt: "asc" } });

beforeEach(async () => {
  await resetDb(); 号 = 0; 刷();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 建("管", "ADMIN", "director");
  上 = await 建("上", "SALES", "sales_mgr", 管.id);
  甲 = await 建("甲", "SALES", "sales", 上.id);
  乙 = await 建("乙", "SALES", "sales", 上.id);
  await setSetting("business", { projectMode: true });
  for (const k of ["finance-mgmt", "finance-board", "invoice-by-amount"] as const) await 写能力开关(k, true);
  await setSetting(指定人键, { 财务: [], 生产: [甲.id], 发运: [乙.id] });
  刷(); await 载入能力开关();
});
afterEach(() => { vi.unstubAllEnvs(); 刷(); });
afterAll(async () => { await resetDb(); await prisma.$disconnect(); });

describe("发货", () => {
  const 货 = (p: string, 改: object = {}) => prisma.entShipment.create({ data: { projectId: p, seq: ++号, status: "已放行", method: "叫车", verdict: "同意", verdictAt: 刻(1), ...改 } });
  it("可以发货了请叫车：发运要办，生产和负责人只看；叫好车、撤回放行、项目取消就收掉", async () => {
    const { p } = await 单子(), s = await 货(p), 键 = `ship-verdict:${s.id}:${刻(1).getTime()}`;
    const [运, 产, 负] = [await 发(乙, `${键}:岗`), await 发(甲, `${键}:岗`), await 发(甲, 键)];
    expect([await 态(乙, 运), await 态(甲, 产), await 态(甲, 负)]).toEqual(["要办", "只看", "只看"]);
    await prisma.entShipment.update({ where: { id: s.id }, data: { status: "已安排" } });
    expect(await 态(乙, 运)).toBe("已办");
    await prisma.entShipment.update({ where: { id: s.id }, data: { status: "已放行", verdictAt: 刻(5) } }); // 撤回后又放行
    const 新 = await 发(乙, `ship-verdict:${s.id}:${刻(5).getTime()}:岗`, 5);
    expect([await 态(乙, 运), await 态(乙, 新)]).toEqual(["已办", "要办"]);
    await prisma.project.update({ where: { id: p }, data: { deletedAt: 刻(6) } });
    expect(await 态(乙, 新)).toBe("已办");
  });
  it("自提的单发运不用叫车：只看", async () => {
    const { p } = await 单子(), s = await 货(p, { method: "自提" });
    expect(await 态(乙, await 发(乙, `ship-verdict:${s.id}:${刻(1).getTime()}:岗`))).toBe("只看");
  });
  it("同一单又送一次财务、又备一次货：只有最新那条要办；三种备货消息都认", async () => {
    const { p } = await 单子(), 待 = await 货(p, { status: "待放行" }), 备 = await 货((await 单子()).p, { status: "待备货" });
    const [a, b] = [await 发(管, `ship-ask:${待.id}:1`, 1), await 发(管, `ship-ask:${待.id}:2`, 2)];
    expect([await 态(管, a), await 态(管, b)]).toEqual(["已办", "要办"]);
    const 们 = [await 发(甲, `ship-ready-ask:${备.id}`, 1), await 发(甲, `ship-goods:${备.id}:2`, 2), await 发(甲, `ship-reready:${备.id}:3`, 3)];
    expect(await Promise.all(们.map((n) => 态(甲, n)))).toEqual(["已办", "已办", "要办"]);
    await prisma.entShipment.update({ where: { id: 备.id }, data: { status: "已备好" } });
    expect(await 态(甲, 们[2])).toBe("已办");
  });
});

it("30 天内再次新建：上级要办；24 小时转给别人后原来那位收掉；批完收掉，结果那条只看", async () => {
  await 提二次新建审批(乙, "13900009001", 刻(-10), {});
  const [n] = await 收到(上, "repeat-create-gate:");
  expect(await 态(上, n)).toBe("要办");
  const g = await prisma.entRepeatCreateGate.findFirstOrThrow();
  // 提交时刻钉在北京上午：按跑测试的那一刻算，加 25 小时可能落进夜里，夜里不转（E-1786）
  await prisma.entRepeatCreateGate.update({ where: { id: g.id }, data: { createdAt: 刻(0) } });
  await 写能力开关("dedup-trace", true); 刷(); await 载入能力开关();
  expect(await 扫二次新建超时(刻(25 * 60))).toBe(1);
  const [转] = await 收到(管, "repeat-create-gate-up:");
  expect([await 态(上, n), await 态(管, 转)]).toEqual(["已办", "要办"]);
  expect((await 审二次新建(管, g.id, true)).ok).toBe(true);
  const [果] = await 收到(乙, "repeat-create-gate-done:");
  expect([await 态(管, 转), await 态(乙, 果)]).toEqual(["已办", "只看"]);
});

it("跨负责人合并：确认人要办，别人只看；执行中先不收，过期、拒绝就收掉；结果那条只看", async () => {
  const [a, b] = [await 单子(), await 单子()];
  const r = await prisma.entProjectMergeRequest.create({ data: { fromProjectId: a.p, fromOwnerId: 甲.id, intoProjectId: b.p, intoOwnerId: 乙.id, customerId: a.c, byUserId: 乙.id, confirmerIds: JSON.stringify([{ userId: 上.id, 层级: "实线上级" }]), confirmerRole: "实线上级", snapshot: "{}", expiresAt: 刻(600) } });
  const [n, 旁, 果] = [await 发(上, `xmerge:${r.id}:发起`), await 发(乙, `xmerge:${r.id}:发起`), await 发(乙, `xmerge:${r.id}:结束`)];
  expect([await 态(上, n), await 态(乙, 旁), await 态(乙, 果)]).toEqual(["要办", "只看", "只看"]);
  const 改 = (data: object) => prisma.entProjectMergeRequest.update({ where: { id: r.id }, data });
  await 改({ status: "执行中" }); expect(await 态(上, n)).toBe("只看");
  await 改({ status: "待确认", expiresAt: 刻(30) }); expect(await 态(上, n)).toBe("已办");
  await 改({ status: "已拒绝", expiresAt: 刻(600) }); expect(await 态(上, n)).toBe("已办");
});

it("下属回收满：上级要办，本人那条只看；恢复后收掉", async () => {
  await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: true }, 刻(0));
  await 记回收(甲.id, "超时", "x1", 刻(1));
  const [n] = (await 收到(上, "recap-full:")), [本] = await 收到(甲, "recap-full:");
  expect(n.dedupeKey).toMatch(/:confirm$/);
  expect([await 态(上, n), await 态(甲, 本)]).toEqual(["要办", "只看"]);
  await 解除回收暂停(甲.id, 刻(2)); 刷(); await 载入能力开关();
  expect(await 态(上, n)).toBe("已办");
});

describe("停用的同事等交接", () => {
  const 停 = async () => { const x = await 单子(); await prisma.user.update({ where: { id: 甲.id }, data: { active: false } }); 刷(); await 载入能力开关(); await 停用待交接通知(甲.id, 甲.name, { 客户: 1, 项目: 1 }, 管.id); return x; };
  it("上级要办；等接手人确认时只看，交完收掉", async () => {
    const x = await 停(), [n] = await 收到(上, "停用待交接:");
    expect(await 态(上, n)).toBe("要办");
    const h = await prisma.entHandover.create({ data: { kind: "离职", fromUserId: 甲.id, toUserId: 乙.id, byUserId: 上.id, status: "待确认", way: "转交", customerIds: "[]" } });
    expect(await 态(上, n)).toBe("只看"); // 对方拒了还要再交，先不收
    await prisma.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    expect(await 态(上, n)).toBe("要办");
    await prisma.customer.update({ where: { id: x.c }, data: { salesOwnerId: 乙.id } });
    expect(await 态(上, n)).toBe("要办"); // 项目还没交
    await prisma.project.update({ where: { id: x.p }, data: { ownerId: 乙.id } });
    expect(await 态(上, n)).toBe("已办");
  });
  it("又停用一次只认新的；催办那两种也认；恢复启用全收", async () => {
    await 停();
    const [n] = await 收到(上, "停用待交接:");
    const 新 = await prisma.entNotice.create({ data: { userId: 上.id, kind: "交接", title: "编造", dedupeKey: `停用待交接:${甲.id}:9`, createdAt: new Date(n.createdAt.getTime() + 60_000) } });
    const 催 = await 发(上, `tri-offboard-half:${甲.id}`);
    expect([await 态(上, n), await 态(上, 新), await 态(上, 催)]).toEqual(["已办", "要办", "要办"]);
    expect(await 态(乙, await 发(乙, `tri-offboard-half:${甲.id}`))).toBe("只看");
    await prisma.user.update({ where: { id: 甲.id }, data: { active: true } }); 刷(); await 载入能力开关();
    expect([await 态(上, 新), await 态(上, 催)]).toEqual(["已办", "已办"]);
  });
  it("交接挂起催裁决：那几笔有一笔还等确认就要办", async () => {
    const 造 = (status: string) => prisma.entHandover.create({ data: { kind: "离职", fromUserId: 甲.id, toUserId: 乙.id, byUserId: 上.id, status, way: "转交", customerIds: "[]" } });
    const [a, b] = [await 造("已完成"), await 造("待确认")], n = await 发(管, `tri-handover-stuck:${甲.id}:${a.id},${b.id}`);
    expect(await 态(管, n)).toBe("要办");
    await prisma.entHandover.update({ where: { id: b.id }, data: { status: "已完成" } });
    expect(await 态(管, n)).toBe("已办");
  });
});

it("重复咨询请指定销售：没指定要办，指定或关掉就收；汇总剩一条也算；没写成那种只看", async () => {
  const { c } = await 单子();
  const 记 = (状态: string, 改: object = {}) => ({ 状态, 类: "没人接", 客户编号: "NO.1", 渠道: { id: null, 名: "编造" }, 对接人: { 没填: true }, 沟通: { 方式: null, 类型: "OTHER", 发起方: null, 时间: 刻(0).toISOString(), 内容: "编造" }, 没建原因: "编造", 线: null, 客户负责人: { id: 甲.id, 名: "甲" }, 通知了: { 类别: "直属上级", 人: [] }, 交的人: { id: 乙.id, 名: "乙" }, 交的时间: 刻(0).toISOString(), ...改 });
  const 行 = await prisma.entDupeHit.create({ data: { userId: 乙.id, keyType: "手机号", keyValue: "编造", customerId: c, unbuilt: JSON.stringify([记("待补建", { 逐条提醒: true }), 记("待补建", { 提醒于: 刻(1).toISOString() })]) } });
  const 格 = Math.floor(刻(0).getTime() / 600_000);
  const [没, 坏, 逐, 汇] = [await 发(上, `repeat-no-taker:${c}:${乙.id}:${格}`), await 发(上, `repeat-no-taker:${c}:${乙.id}:没写成:1`), await 发(上, `repeat-unbuilt-remind:${行.id}:0`), await 发(上, `repeat-unbuilt-remind:${行.id}:0:汇总`)];
  const 全 = () => Promise.all([没, 坏, 逐, 汇].map((n) => 态(上, n)));
  expect(await 全()).toEqual(["要办", "只看", "要办", "要办"]);
  expect(await 态(乙, await 发(乙, `repeat-unbuilt-remind:${行.id}:0`))).toBe("只看");
  await prisma.customer.update({ where: { id: c }, data: { salesOwnerId: 管.id } }); // 换了负责人，上级管不着了
  expect(await 全()).toEqual(["只看", "只看", "只看", "只看"]);
  await prisma.customer.update({ where: { id: c }, data: { salesOwnerId: 甲.id } });
  const 改 = (们: object[]) => prisma.entDupeHit.update({ where: { id: 行.id }, data: { unbuilt: JSON.stringify(们) } });
  await 改([记("已补建", { 逐条提醒: true }), 记("待补建", { 提醒于: 刻(1).toISOString() })]);
  expect(await 全()).toEqual(["要办", "只看", "已办", "要办"]);
  await 改([记("已补建", { 逐条提醒: true }), 记("已关闭", { 提醒于: 刻(1).toISOString() })]);
  expect(await 全()).toEqual(["已办", "只看", "已办", "已办"]);
});

it("定时分配出错：线索还等分配就要办，分出去收掉；公海客户等分配：出了公海收掉", async () => {
  const { p, c } = await 单子({ phase: "线索", node: "线索验证", awaitAssignAt: 刻(0) });
  await 出错告诉管理员({ id: p, name: "编造项目", scheduledAssignAt: 刻(1) }, new Error("编造"), 刻(2));
  const [n] = await 收到(管, "sched-error:");
  expect(await 态(管, n)).toBe("要办");
  await prisma.project.update({ where: { id: p }, data: { awaitAssignAt: null } });
  expect(await 态(管, n)).toBe("已办");
  await prisma.customerPool.create({ data: { customerId: c } });
  const 海 = await 发(管, `repeat-v1-pool-assign:${c}:1`), 旁 = await 发(甲, `repeat-v1-pool-assign:${c}:1`);
  expect([await 态(管, 海), await 态(甲, 旁)]).toEqual(["要办", "只看"]);
  await prisma.customerPool.delete({ where: { customerId: c } });
  expect(await 态(管, 海)).toBe("已办");
});

it("停在市场复核：开着市场要办；规则关了改交系统管理员，市场那条收掉", async () => {
  const 市 = await 建("市", "SALES", "marketing_mgr", 管.id), { p } = await 单子({ phase: "线索", node: "线索验证" });
  await prisma.entLeadVerify.create({ data: { projectId: p, pending: "市场复核" } });
  const [m, g] = [await 发(市, `verify:${p}:市场复核:1`), await 发(管, `verify:${p}:市场复核:1`)];
  const 开关 = async (v: boolean) => { await setSetting("enterprise.rule.market_review", v); 刷(); await 载入能力开关(); };
  await 开关(true);
  expect(await 态(市, m)).toBe("要办");
  await 开关(false);
  expect([await 态(市, m), await 态(管, g)]).toEqual(["已办", "要办"]);
});

describe("财务板块", () => {
  it("请重传合同：没传要办，传了、转走了收掉；请两次只认新的", async () => {
    const { p } = await 单子(), 旧 = await 发(甲, `contract-reupload:${p}:${刻(1).getTime()}`, 1), 新 = await 发(甲, `contract-reupload:${p}:${刻(3).getTime()}`, 3);
    expect([await 态(甲, 旧), await 态(甲, 新)]).toEqual(["已办", "要办"]);
    await prisma.project.update({ where: { id: p }, data: { ownerId: 乙.id } });
    expect(await 态(甲, 新)).toBe("已办");
    await prisma.project.update({ where: { id: p }, data: { ownerId: 甲.id } });
    await prisma.project.update({ where: { id: p }, data: { result: "丢单" } });
    expect(await 态(甲, 新)).toBe("只看");
    await prisma.project.update({ where: { id: p }, data: { result: null } });
    await prisma.attachment.create({ data: { projectId: p, name: "合同.pdf", mime: "application/pdf", size: 1, sha256: "a", tag: "合同", userId: 甲.id, createdAt: 刻(5) } });
    expect(await 态(甲, 新)).toBe("已办");
  });
  it("退款被退回：没重登要办；看过、又登记了都收掉", async () => {
    const { p } = await 单子();
    const 退 = (分: number, status: string) => prisma.entRefund.create({ data: { projectId: p, kind: "退多付", paymentId: "编造", amount: 1, currency: "CNY", byUserId: 甲.id, status, createdAt: 刻(分) } });
    const r = await 退(1, "已退回"), n = await 发(甲, `refund-return:${r.id}`);
    expect(await 态(甲, n)).toBe("要办");
    await prisma.entNotice.update({ where: { id: n.id }, data: { readAt: 刻(3) } });
    expect(await 态(甲, n)).toBe("已办");
    await prisma.entNotice.update({ where: { id: n.id }, data: { readAt: null } });
    await 退(4, "待确认");
    expect(await 态(甲, n)).toBe("已办");
  });
  it("取消的单要作废发票、登记退款：财务和负责人各自要办；差额变过、取消撤了就收掉", async () => {
    const { p } = await 单子({ result: "丢单" });
    await prisma.entProjectFinance.create({ data: { projectId: p, cancelStatus: "已核" } });
    const [票, 退, 过] = [await 发(管, `cancel-invoice:${p}:1:CNY:5`), await 发(甲, `cancel-refund:${p}:1:CNY:5`), await 发(甲, `cancel-refund:${p}:1:CNY:9:过:z`)];
    expect([await 态(管, 票), await 态(甲, 退), await 态(甲, 过)]).toEqual(["要办", "要办", "已办"]);
    await prisma.project.update({ where: { id: p }, data: { result: null } });
    expect([await 态(管, 票), await 态(甲, 退)]).toEqual(["已办", "已办"]);
  });
});
