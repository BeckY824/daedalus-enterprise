/**
 * 待认领（pending-claim.ts，E-564 第 3、4 条）：11-17 补建批次里 11-17 之后客户名下没新沟通、也没人推进过节点的项目，不算持有、单列待认领。
 * 判定现算：记新沟通 / 真人推节点就掉出来；系统节点日志不算推进；各处数字一致。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 持有数, 各人持有数, 算持有 } from "@/lib/biz-core/holding-cap";
import { 算一个持有含待认领 } from "@/lib/project-core/db";
import { 待认领条件, 成员表项目数条件 } from "@/lib/project-core/pending-claim";
import { 注入待认领起点, 测试补建起点 as 待认领沟通起点 } from "./helpers/pending-claim-start";
import { 取补建起点, 取卡着起点, 取卡着建于起点, 取小标上线时刻, 设待认领起点, 补建起点key, 卡着起点key, 卡着建于key, 小标上线key } from "@/lib/project-core/pending-claim-start";
import { invalidateSettingsCache, setSetting, 设置原值们 } from "@/lib/settings";
import { 复盘概况of } from "@/packs/board/lib/review-extras-db";
import { 待认领的ids } from "@/lib/project/pending-claim-db";
import { 各人待认领数 } from "@/lib/project-core/pending-claim-db";
import { 补建批次 } from "@/lib/project-core/system-created";
import { 数新线索 } from "@/lib/project/list";
import { 首页卡条件 } from "@/lib/project-core/home-cards";
import { 生效组织规则 } from "@/lib/project-core/org-rules-store";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 项目现在 } from "@/packs/board/ui/overview/project-stats";
import { 读渠道统计 } from "@/packs/channels/lib/channel-stats-db";

let 王: { id: string }, 渠道: string;
let 手机序 = 0; // 固定递增，不用随机号（随机号有撞号的可能）

async function 补建(客户名: string, o: { importBatch?: string | null } = {}) {
  const c = await prisma.customer.create({ data: { name: 客户名, phone: `139${String(++手机序).padStart(8, "0")}`, salesOwnerId: 王.id, channelId: 渠道 } });
  const p = await prisma.project.create({
    data: { customerId: c.id, name: 客户名, phase: "线索", node: "潜客培育", ownerId: 王.id, creatorId: "system", importBatch: o.importBatch === undefined ? 补建批次 : o.importBatch, channelId: 渠道 },
  });
  return { c, p };
}
const 待 = async (id: string) => (await prisma.project.count({ where: { id, ...待认领条件() } })) === 1;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  注入待认领起点();
  王 = await prisma.user.create({ data: { email: "w@t", password: "x", name: "王", role: "SALES" } });
  渠道 = (await prisma.channel.create({ data: { name: "展会|线下", channelOwnerId: 王.id } })).id;
});
afterAll(async () => {
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("待认领条件", () => {
  it("补建项目没有新沟通：待认领、不算持有；非补建批次不受影响", async () => {
    const { p } = await 补建("甲");
    await 补建("乙", { importBatch: null });
    expect(await 待(p.id)).toBe(true);
    expect(await 持有数(prisma, 王.id)).toBe(1); // 只有非补建的乙
    expect((await 各人持有数(prisma, [王.id]))[王.id]).toBe(1);
    expect(await prisma.project.count({ where: { ownerId: 王.id, ...算持有() } })).toBe(1);
    expect((await 各人待认领数([王.id]))[王.id]).toBe(1);
    expect((await 待认领的ids([p, { id: "x", importBatch: null }])).has(p.id)).toBe(true);
  });

  it("旧沟通（起点前）、任务提醒、同号留痕、删掉的都不算新沟通；起点之后的真沟通才让它掉出", async () => {
    const { c, p } = await 补建("甲");
    const 基 = { customerId: c.id, ownerId: 王.id, content: "x" };
    await prisma.followUp.create({ data: { ...基, type: "PHONE", title: "旧", createdAt: new Date(待认领沟通起点.getTime() - 1000) } });
    await prisma.followUp.create({ data: { ...基, type: "TASK", title: "任务" } });
    await prisma.followUp.create({ data: { ...基, type: "REMIND", title: "提醒" } });
    await prisma.followUp.create({ data: { ...基, type: "PHONE", title: "同号再次录入（来源不同）" } });
    await prisma.followUp.create({ data: { ...基, type: "PHONE", title: "删了的", deletedAt: new Date() } });
    expect(await 待(p.id)).toBe(true);
    await prisma.followUp.create({ data: { ...基, type: "PHONE", title: "新沟通" } });
    expect(await 待(p.id)).toBe(false);
    expect(await 持有数(prisma, 王.id)).toBe(1);
    expect((await 各人待认领数([王.id]))[王.id] ?? 0).toBe(0);
  });

  it("真人推一次节点掉出；系统 / 历史分析的节点日志、建档那条、转让不算推进", async () => {
    const { p } = await 补建("甲");
    const 日志 = (o: object) => prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 王.id, toPhase: "线索", toNode: "线索验证", fromPhase: "线索", fromNode: "潜客培育", ...o } });
    await 日志({ userId: "system" });
    await 日志({ userId: "history-analysis" });
    await 日志({ fromPhase: null, fromNode: null }); // 建档
    await 日志({ kind: "transfer" });
    expect(await 待(p.id)).toBe(true);
    await 日志({});
    expect(await 待(p.id)).toBe(false);
    expect(await 持有数(prisma, 王.id)).toBe(1);
  });
});

describe("各处数字一致", () => {
  it("持有数 + 待认领 = 补建 + 非补建的线索总数；首页新线索角标、首页暂未跟进、渠道统计都不数待认领；进手核上限不 +1", async () => {
    const 甲 = await 补建("甲");
    await 补建("乙");
    await 补建("丙", { importBatch: null });
    await prisma.followUp.create({ data: { customerId: 甲.c.id, ownerId: 王.id, type: "PHONE", title: "新", content: "x" } });
    // 甲有新沟通、乙待认领、丙非补建
    expect(await 持有数(prisma, 王.id)).toBe(2);
    expect((await 各人待认领数([王.id]))[王.id]).toBe(1);
    expect(await 数新线索()).toBe(2);
    const 规则 = await 生效组织规则();
    const 暂未 = await prisma.project.count({ where: 首页卡条件("no-follow", 规则, 字典of(true), new Date(), [王.id]) });
    expect(暂未).toBe(1); // 只有丙：甲客户有沟通且补建、乙待认领、丙没人记过
    const 统计 = (await 读渠道统计([{ id: 渠道, createdAt: new Date("2026-01-01"), endDate: null }], new Date()))[渠道];
    expect(统计.关联项目).toBe(2);
    expect(统计.待认领).toBe(1);
    const 乙 = await prisma.project.findFirstOrThrow({ where: { name: "乙" } });
    expect(await 算一个持有含待认领(prisma, { id: 乙.id, phase: "线索", result: null, node: "潜客培育", source: null })).toBe(false);
    expect(await 算一个持有含待认领(prisma, { id: 甲.p.id, phase: "线索", result: null, node: "潜客培育", source: null })).toBe(true);
  });
});

describe("数据页按人（数据页按人排待认领 = false）", () => {
  it("线索 / 商机 / 订单扣掉待认领、「待认领」列有数；阶段分布照算", async () => {
    await 补建("乙"); // 待认领
    const 甲 = await 补建("甲");
    await prisma.followUp.create({ data: { customerId: 甲.c.id, ownerId: 王.id, type: "PHONE", title: "新", content: "x" } }); // 掉出待认领
    await 补建("丙", { importBatch: null });
    const r = await 项目现在("CNY");
    const 行 = r.按人.find((x) => x.id === 王.id)!;
    expect(行.待认领).toBe(1);
    expect(行.线索).toBe(2); // 甲 + 丙，乙扣掉
    expect(行.商机).toBe(0);
    expect(行.订单).toBe(0);
    // 阶段分布照算：三个线索项目都在
    expect(r.阶段.find((x) => x.phase === "线索")!.count).toBe(3);
  });
});

describe("边界与补充（审查第二轮）", () => {
  it("沟通起点前后 1 毫秒：差 1 毫秒仍待认领，正好在起点就算新沟通", async () => {
    const { c, p } = await 补建("甲");
    const 基 = { customerId: c.id, ownerId: 王.id, type: "PHONE", title: "沟通", content: "x" };
    await prisma.followUp.create({ data: { ...基, createdAt: new Date(待认领沟通起点.getTime() - 1) } });
    expect(await 待(p.id)).toBe(true);
    await prisma.followUp.create({ data: { ...基, createdAt: new Date(待认领沟通起点.getTime()) } });
    expect(await 待(p.id)).toBe(false);
    const { c: c2, p: p2 } = await 补建("乙");
    await prisma.followUp.create({ data: { ...基, customerId: c2.id, createdAt: new Date(待认领沟通起点.getTime() + 1) } });
    expect(await 待(p2.id)).toBe(false);
  });

  it("沟通记在同一个客户的别的项目上，也让这个补建项目掉出待认领（判定看客户名下沟通）", async () => {
    const { c, p } = await 补建("甲");
    await prisma.project.create({ data: { customerId: c.id, name: "甲-另一个", phase: "线索", node: "线索验证", ownerId: 王.id, creatorId: 王.id } });
    expect(await 待(p.id)).toBe(true);
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 王.id, type: "PHONE", title: "挂在别的项目上的沟通", content: "x" } });
    expect(await 待(p.id)).toBe(false);
  });

  it("公海、已结局的补建项目不带待认领小标、不进待认领 N、不进渠道统计的待认领", async () => {
    const 甲 = await 补建("甲"); // 还在走
    const 公海 = await 补建("公海");
    const 结局 = await 补建("结局");
    await prisma.project.update({ where: { id: 公海.p.id }, data: { pooledAt: new Date() } });
    await prisma.project.update({ where: { id: 结局.p.id }, data: { result: "流失" } });
    const ids = await 待认领的ids([甲.p, 公海.p, 结局.p]);
    expect([...ids]).toEqual([甲.p.id]);
    expect(await 待(公海.p.id)).toBe(true); // 条件本身不管公海 / 结局，由 待认领的ids 加还在走
    const 统计 = (await 读渠道统计([{ id: 渠道, createdAt: new Date("2026-01-01"), endDate: null }], new Date()))[渠道];
    expect(统计.待认领).toBe(1);
  });

  it("成员表「项目数」：订单阶段照数、待认领和仅记录用的不数，和弹层按三阶段对得上", async () => {
    await 补建("待认领的"); // 排掉
    const 订单 = await 补建("订单的", { importBatch: null });
    await prisma.project.update({ where: { id: 订单.p.id }, data: { phase: "订单", node: "合同签订" } });
    await 补建("线索的", { importBatch: null });
    const 公海 = await 补建("公海的", { importBatch: null });
    await prisma.project.update({ where: { id: 公海.p.id }, data: { pooledAt: new Date() } });
    const 组 = await prisma.project.groupBy({ by: ["ownerId", "phase"], where: 成员表项目数条件(), _count: { _all: true } });
    const 王的 = Object.fromEntries(组.filter((g) => g.ownerId === 王.id).map((g) => [g.phase, g._count._all]));
    expect(王的).toEqual({ 线索: 1, 订单: 1 });
    expect((await 各人待认领数([王.id]))[王.id]).toBe(1);
  });

  it("复盘「待认领」格：在跟不数它，待认领单列；掉出后回到在跟", async () => {
    const { c } = await 补建("甲");
    await 补建("丙", { importBatch: null });
    const 读 = async () => (await 复盘概况of(undefined, { id: 王.id, role: "SALES" }, "CNY")).概况;
    let r = await 读();
    expect([r.在跟, r.待认领]).toEqual([1, 1]);
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 王.id, type: "PHONE", title: "新", content: "x" } });
    r = await 读();
    expect([r.在跟, r.待认领 ?? 0]).toEqual([2, 0]);
  });
});

describe("起点存 Setting（12-05 起不写死在代码里）", () => {
  it("起点读不到：补建那支不启用（取不到任何项目、不放宽成全算待认领），并记一次日志", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    设待认领起点({ 补建: null, 卡着: null });
    const a = await 补建("没起点的");
    expect(await 待(a.p.id)).toBe(false);
    expect(await 持有数(prisma, 王.id)).toBe(1);
    expect(await prisma.project.count({ where: { ...待认领条件(), NOT: { id: a.p.id } } })).toBe(0);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it("起点读不到：两支都不启用（取不到任何项目），反复查也只各 warn 一次", async () => {
    (globalThis as unknown as { __pendingClaimStarts?: { 提醒过: Set<string> } }).__pendingClaimStarts?.提醒过.clear(); // 当新进程，还没提醒过
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    设待认领起点({ 补建: null, 卡着: null });
    await 补建("没起点的甲");
    await 补建("没起点的乙");
    for (let i = 0; i < 3; i++) expect(await prisma.project.count({ where: 待认领条件() })).toBe(0);
    const 文案 = warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("[待认领]"));
    expect(文案.filter((m) => m.includes("「补建」"))).toHaveLength(1);
    expect(文案.filter((m) => m.includes("「卡着」"))).toHaveLength(1);
    warn.mockRestore();
  });

  it("读设置时把库里的起点换上进程里那份；库里没有的键、不合法的值不动原值", async () => {
    设待认领起点({ 补建: null, 卡着: null });
    const 起点文 = new Date(Date.now() + 365 * 86400e3).toISOString();
    await setSetting(补建起点key, 起点文);
    await setSetting(卡着起点key, "不是时刻");
    invalidateSettingsCache();
    await 设置原值们([补建起点key, 卡着起点key]);
    expect(取补建起点()?.toISOString()).toBe(起点文);
    expect(取卡着起点()).toBeNull();
    // 库里换了键以外的行、没有这两个键：不把已换上的清掉
    await prisma.setting.deleteMany();
    invalidateSettingsCache();
    await 设置原值们([补建起点key]);
    expect(取补建起点()?.toISOString()).toBe(起点文);
  });

  it("导入回填两个起点（第三批）：读设置换上；读不到 = null 并各 warn 一次", async () => {
    (globalThis as unknown as { __pendingClaimStarts?: { 提醒过: Set<string> } }).__pendingClaimStarts?.提醒过.clear();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    设待认领起点({ 卡着建于: null, 小标上线: null });
    expect(取卡着建于起点()).toBeNull();
    expect(取卡着建于起点()).toBeNull();
    expect(取小标上线时刻()).toBeNull();
    expect(warn.mock.calls.map((c) => String(c[0])).filter((m) => m.includes("[导入回填]"))).toHaveLength(2);
    const 基 = Date.now();
    const 建于文 = new Date(基 + 365 * 86400e3).toISOString();
    const 上线文 = new Date(基 + 400 * 86400e3).toISOString();
    await setSetting(卡着建于key, 建于文);
    await setSetting(小标上线key, 上线文);
    invalidateSettingsCache();
    await 设置原值们([卡着建于key, 小标上线key]);
    expect(取卡着建于起点()?.toISOString()).toBe(建于文);
    expect(取小标上线时刻()?.toISOString()).toBe(上线文);
    warn.mockRestore();
  });
});
