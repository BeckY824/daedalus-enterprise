/**
 * 企业版超时回收（D-34，lib/project/timeout.ts + lib/project/db.ts 公海超时收回 / 超时预览 / 记项目沟通）。
 *   - 回收日：起点 + 节点天数；下一步时间只提醒、不收回（11-18 客户定），填没填、过没过都不改回收日
 *   - 扫库：没开不扫；订单阶段、有结局的、已在公海的不收；没设时长的节点企业版按默认 7 天（见 project-stages-enterprise.test.ts）；收了留痕（理由写超时）+ 负责人一条待办
 *   - 一天按同一份规则扫一次，规则改了当天再扫；团队模式只扫自己名下的
 *   - 记沟通：开了超时回收的线索 / 商机阶段要下一步时间；谁能记；跟进推后起点
 *   - 不是企业版（CRM_ENTERPRISE 不设）：Setting 里开着也不扫、记沟通不要下一步时间
 */
import { 沟通不是组员话, 沟通项目在公海话 } from "@/lib/project/follow-needs-project";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ 团队: false }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => (mocks.团队 ? { teamId: "t", key: "k", device: "d" } : null) }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 公海超时收回, 超时预览, 记项目沟通 } from "@/lib/project/db";
import { 超时回收日, 节点超时天数, 已超时, 超时理由, 超时起点, 计时起点, 是超时自动转痕, 超时自动转理由, 系统 } from "@/lib/project/timeout";
import { 即将逾期的项目 } from "@/lib/project/home-cards-db";
import { 默认组织规则, type 组织规则 } from "@/lib/project/org-rules";
import { 读组织规则 } from "@/lib/project/org-rules-store";
import { 要下一步时间, 规整向导 } from "@/lib/project/wizard";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";

const 开着 = (节点天数: Record<string, number>): 组织规则 => ({ ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数 } });

describe("超时起点", () => {
  it("取最晚的那个，空的跳过", () => {
    const 早 = new Date("2026-10-01T08:00:00Z"), 晚 = new Date("2026-10-05T08:00:00Z");
    expect(超时起点(早, null, 晚, undefined).getTime()).toBe(晚.getTime());
    expect(超时起点(晚, "2026-10-01T00:00:00Z").getTime()).toBe(晚.getTime());
    expect(超时起点(早).getTime()).toBe(早.getTime());
  });
});

describe("超时自动转那行不算起点（客户 11-19 第 14 题 B）", () => {
  const 轮转原因 = `分配方式：自动分配；${超时自动转理由}（原负责人 甲 超时没记有效沟通）`;
  it("转让 + 操作人系统 + 原因带「超时未跟进自动转」三样都对上才算（reply-overdue.ts 超时转理由 就是这串，见 ent-reply-overdue.test.ts）", () => {
    expect(是超时自动转痕({ kind: "transfer", userId: 系统.id, reason: 轮转原因 })).toBe(true);
    // 手动转让（真成员）原因里碰巧有这几个字也照算接手
    expect(是超时自动转痕({ kind: "transfer", userId: "u1", reason: 轮转原因 })).toBe(false);
    // 系统做的别的转让：定时分配到点、没原因的
    expect(是超时自动转痕({ kind: "transfer", userId: 系统.id, reason: "分配方式：自动分配；原定 11-20 15:00 定时分配" })).toBe(false);
    expect(是超时自动转痕({ kind: "transfer", userId: 系统.id, reason: null })).toBe(false);
    // 领取、节点变更、超时收回进公海
    expect(是超时自动转痕({ kind: "pool-claim", userId: 系统.id, reason: 轮转原因 })).toBe(false);
    expect(是超时自动转痕({ kind: "node", userId: 系统.id, reason: 轮转原因 })).toBe(false);
    expect(是超时自动转痕({ kind: "pool-release", userId: 系统.id, reason: 超时理由 })).toBe(false);
  });
});

describe("超时回收日", () => {
  const 规则 = 开着({ 潜客培育: 7, 明确需求: 3 });
  const 起 = "2026-10-01T10:00:00";

  it("起点 + 节点天数；那天到了就算超时", () => {
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育" }, 起)).toBe("2026-10-08");
    expect(已超时("2026-10-08", "2026-10-07T23:59:00")).toBe(false);
    expect(已超时("2026-10-08", "2026-10-08T00:01:00")).toBe(true);
    expect(已超时(null)).toBe(false);
  });

  it("没开、没设时长的节点、订单阶段、有结局、在公海：不收", () => {
    expect(超时回收日(默认组织规则, { phase: "线索", node: "潜客培育" }, 起)).toBeNull();
    expect(超时回收日(规则, { phase: "线索", node: "线索验证" }, 起)).toBeNull();
    expect(超时回收日(开着({ 潜客培育: 7 }), { phase: "订单", node: "潜客培育" }, 起)).toBeNull();
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育", result: "线索流失" }, 起)).toBeNull();
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育", pooledAt: new Date() }, 起)).toBeNull();
  });

  it("下一步时间只提醒、不收回（11-18）：早于节点天数的不提前收；晚的不延长；比起点早的也不算", () => {
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育", nextStepAt: "2026-10-03T15:00:00" }, 起)).toBe("2026-10-08");
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育", nextStepAt: "2026-10-01T09:00:00" }, 起)).toBe("2026-10-08");
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育", nextStepAt: "2026-10-20" }, 起)).toBe("2026-10-08");
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育", nextStepAt: "2026-09-28" }, 起)).toBe("2026-10-08");
  });
});

describe("内贸、外贸分开的时长（C7）", () => {
  const 规则: 组织规则 = { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 潜客培育: 7 }, 外贸节点天数: { 潜客培育: 3, 线索验证: 5 } } };
  const 起 = "2026-10-01T10:00:00";

  it("外贸项目按外贸那套；内贸、暂不分配、没传线按内贸", () => {
    expect(节点超时天数(规则, "潜客培育", undefined, "外贸")).toBe(3);
    expect(节点超时天数(规则, "潜客培育", undefined, "内贸")).toBe(7);
    expect(节点超时天数(规则, "潜客培育", undefined, "暂不分配")).toBe(7);
    expect(节点超时天数(规则, "潜客培育")).toBe(7);
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育" }, 起, undefined, "外贸")).toBe("2026-10-04");
    expect(超时回收日(规则, { phase: "线索", node: "潜客培育" }, 起, undefined, "内贸")).toBe("2026-10-08");
  });

  it("外贸那格空着 = 跟内贸一样；内贸也没设 = 字典默认（团队版字典没默认 = 不收）；外贸单设了、内贸没设的节点只收外贸", () => {
    const 只内贸: 组织规则 = { ...默认组织规则, 超时回收: { 开: true, 起算日: null, 节点天数: { 潜客培育: 7 } } };
    expect(节点超时天数(只内贸, "潜客培育", undefined, "外贸")).toBe(7);
    expect(节点超时天数(规则, "线索验证", undefined, "外贸")).toBe(5);
    expect(节点超时天数(规则, "线索验证", undefined, "内贸")).toBeNull();
    expect(超时回收日(规则, { phase: "线索", node: "线索验证" }, 起, undefined, "内贸")).toBeNull();
  });
});

describe("计时起算日（10-31）", () => {
  const 带起算日 = (起算日: string | null): 组织规则 => ({ ...默认组织规则, 超时回收: { 开: true, 起算日, 节点天数: { 潜客培育: 3 } } });
  const 线索 = { phase: "线索", node: "潜客培育" };

  it("起点早于起算日：从起算日算，之前的日子不计入；起点晚于起算日：照原来的起点", () => {
    expect(超时回收日(带起算日("2026-11-01"), 线索, "2026-10-01T10:00:00")).toBe("2026-11-04");
    expect(超时回收日(带起算日("2026-11-01"), 线索, "2026-11-10T10:00:00")).toBe("2026-11-13");
    expect(超时回收日(带起算日(null), 线索, "2026-10-01T10:00:00")).toBe("2026-10-04");
    expect(计时起点(带起算日("2026-11-01"), "2026-10-01T10:00:00").format("YYYY-MM-DD")).toBe("2026-11-01");
    expect(计时起点(带起算日(null), "2026-10-01T10:00:00").format("YYYY-MM-DD")).toBe("2026-10-01");
  });

  it("起算日之前不判超时，之后照常判", () => {
    const 回收日 = 超时回收日(带起算日("2026-11-01"), 线索, "2026-10-01T10:00:00");
    expect(已超时(回收日, "2026-10-31T12:00:00")).toBe(false);
    expect(已超时(回收日, "2026-11-03T23:00:00")).toBe(false);
    expect(已超时(回收日, "2026-11-04T00:01:00")).toBe(true);
  });

  it("下一步时间不论早于还是晚于起算日，都不提前收（11-18）", () => {
    expect(超时回收日(带起算日("2026-11-01"), { ...线索, nextStepAt: "2026-10-20" }, "2026-10-01T10:00:00")).toBe("2026-11-04");
    expect(超时回收日(带起算日("2026-11-01"), { ...线索, nextStepAt: "2026-11-01T15:00:00" }, "2026-10-01T10:00:00")).toBe("2026-11-04");
  });

  it("规则里没有起算日（老数据 / 外面拼的）：照原来的起点", () => {
    const 老 = { ...默认组织规则, 超时回收: { 开: true, 节点天数: { 潜客培育: 3 } } } as unknown as 组织规则;
    expect(超时回收日(老, 线索, "2026-10-01T10:00:00")).toBe("2026-10-04");
  });
});

describe("扫库收回", () => {
  let 老板: { id: string; name: string; role: string };
  let 乙: { id: string; name: string; role: string };
  let 丙: { id: string; name: string; role: string };
  let 客户: string;

  async function 人(email: string, role: string) {
    const u = await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } });
    return { id: u.id, name: u.name, role };
  }
  async function 项目(ownerId: string, 补: Record<string, unknown> = {}) {
    return prisma.project.create({ data: { name: "一号项目", customerId: 客户, ownerId, creatorId: ownerId, ...补 } });
  }
  const 天后 = (n: number) => dayjs().add(n, "day").toDate();

  beforeEach(async () => {
    await resetDb();
    invalidateSettingsCache();
    mocks.团队 = false;
    老板 = await 人("boss", "ADMIN");
    乙 = await 人("yi", "SALES");
    丙 = await 人("bing", "SALES");
    // 老板 = 系统管理员（director、没设业务线），乙、丙 = 销售
    await prisma.entMember.createMany({ data: [{ userId: 老板.id, bizRole: "director" }, { userId: 乙.id }, { userId: 丙.id }] });
    客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 乙.id } })).id;
    await prisma.contact.create({ data: { name: "联系人甲", customerId: 客户 } });
    vi.stubEnv("CRM_ENTERPRISE", "1");
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("不是企业版：Setting 里开着也不扫、不收；记沟通不要下一步时间", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    await setSetting("orgRules", 开着({ 潜客培育: 1 }));
    const p = await 项目(乙.id);
    expect(await 公海超时收回(老板, 天后(400))).toBe(0);
    expect(await prisma.project.count({ where: { pooledAt: { not: null } } })).toBe(0);
    const r = await 记项目沟通(乙, p.id, { type: "PHONE", content: "聊了报价", occurredAt: dayjs().format("YYYY-MM-DD HH:mm") });
    expect(r.ok).toBe(true);
  });

  it("没开：什么都不做", async () => {
    await 项目(乙.id);
    expect(await 公海超时收回(老板, 天后(400))).toBe(0);
    expect(await prisma.project.count({ where: { pooledAt: { not: null } } })).toBe(0);
  });

  it("超时的回公海：留痕写理由、负责人一条待办、清下一步时间；没到的、没设时长的（5 天还没到默认 7 天）、订单的、有结局的不动", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 3, 明确需求: 10, 生产备货: 1 }));
    const 超 = await 项目(乙.id, { nextStepAt: 天后(1) });
    const 没到 = await 项目(乙.id, { phase: "商机", node: "明确需求" });
    const 没设 = await 项目(乙.id, { node: "线索验证" });
    const 订单 = await 项目(乙.id, { phase: "订单", node: "生产备货" });
    const 结局 = await 项目(乙.id, { result: "线索流失" });

    expect(await 超时预览(开着({ 潜客培育: 3, 明确需求: 10 }), 天后(5))).toBe(1);
    expect(await 公海超时收回(老板, 天后(5))).toBe(1);

    const 现 = await prisma.project.findUniqueOrThrow({ where: { id: 超.id } });
    expect(现.pooledAt).not.toBeNull();
    expect(现.nextStepAt).toBeNull();
    expect(现.ownerId).toBe(""); // 企业版进公海清负责人（11-01 C-01），乙在留痕里
    for (const id of [没到.id, 没设.id, 订单.id, 结局.id]) {
      expect((await prisma.project.findUniqueOrThrow({ where: { id } })).pooledAt).toBeNull();
    }
    const log = await prisma.projectNodeLog.findFirstOrThrow({ where: { projectId: 超.id } });
    expect(log).toMatchObject({ kind: "pool-release", fromOwnerId: 乙.id, toOwnerId: null, reason: 超时理由, userId: "system" }); // QA #16：记「系统」，不记打开页面 / 跑定时的那位
    const 待办 = await prisma.task.findMany({ where: { ownerId: 乙.id } });
    expect(待办).toHaveLength(1);
    expect(待办[0].title).toContain("「一号项目」在「潜客培育」超过处理时长");
    expect(待办[0].customerId).toBe(客户);
    expect(await prisma.auditLog.count({ where: { action: "pool", entity: "Project" } })).toBe(1);
  });

  it("填了下一步时间且已过期、没满节点天数：不收；满节点天数照收（11-18 客户定：下一步时间只提醒）", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 30 }));
    const p = await 项目(乙.id, { nextStepAt: 天后(2) });
    expect(await 超时预览(开着({ 潜客培育: 30 }), 天后(3))).toBe(0);
    expect(await 公海超时收回(老板, 天后(3))).toBe(0);
    invalidateSettingsCache();
    await setSetting("projectTimeoutSweptOn", null);
    expect(await 公海超时收回(老板, 天后(29))).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).pooledAt).toBeNull();
    invalidateSettingsCache();
    await setSetting("projectTimeoutSweptOn", null);
    expect(await 公海超时收回(老板, 天后(30))).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).pooledAt).not.toBeNull();
  });

  it("客户上记了跟进、节点刚推过：起点往后挪，不收", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    const p = await 项目(乙.id, { createdAt: 天后(-10) });
    await prisma.customer.update({ where: { id: 客户 }, data: { lastFollowAt: 天后(-1) } });
    expect(await 超时预览(开着({ 潜客培育: 3 }))).toBe(0);
    await prisma.customer.update({ where: { id: 客户 }, data: { lastFollowAt: null } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 乙.id, at: 天后(-1), fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" } });
    expect(await 超时预览(开着({ 潜客培育: 3 }))).toBe(0);
    expect(await 超时预览(开着({ 潜客培育: 1 }))).toBe(1);
  });

  it("起点过滤（客户 11-19 第 14 题 B）：超时自动转那行不推后起点；手动转让、领取、换节点、系统别的转让照推；首页紧筛同一口径", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    const p = await 项目(乙.id, { createdAt: 天后(-10) });
    const 底 = { projectId: p.id, at: 天后(-1), fromPhase: "线索", fromNode: "潜客培育", toPhase: "线索", toNode: "潜客培育" };
    const 轮转原因 = `分配方式：自动分配；${超时自动转理由}（原负责人 丙 超时没记有效沟通）`;
    // 只有轮转那行：起点还是建项目那天，照收
    await prisma.projectNodeLog.create({ data: { ...底, userId: 系统.id, kind: "transfer", fromOwnerId: 丙.id, toOwnerId: 乙.id, reason: 轮转原因 } });
    expect(await 超时预览(开着({ 潜客培育: 3 }))).toBe(1);
    // 再加一行照推的，就不收；每样换着试
    const 照推: { userId: string; kind: string; fromOwnerId?: string; toOwnerId?: string; reason?: string | null }[] = [
      { userId: 老板.id, kind: "transfer", fromOwnerId: 丙.id, toOwnerId: 乙.id, reason: 轮转原因 }, // 手动转让（原因里碰巧有这几个字）
      { userId: 乙.id, kind: "pool-claim", fromOwnerId: 丙.id, toOwnerId: 乙.id },
      { userId: 乙.id, kind: "node" },
      { userId: 系统.id, kind: "transfer", fromOwnerId: 丙.id, toOwnerId: 乙.id, reason: null }, // 系统做的没原因的转让（OR 拆开那条，别被 NULL 筛掉）
      { userId: 系统.id, kind: "transfer", fromOwnerId: 丙.id, toOwnerId: 乙.id, reason: "分配方式：自动分配；原定定时分配" },
    ];
    for (const 补 of 照推) {
      const 行 = await prisma.projectNodeLog.create({ data: { ...底, at: 天后(-1), ...补 } });
      expect(await 超时预览(开着({ 潜客培育: 3 })), JSON.stringify(补)).toBe(0);
      await prisma.projectNodeLog.delete({ where: { id: 行.id } });
    }
    // 首页「即将逾期」（10 天收：建项目 8 天前 → 2 天后收）：最近只有轮转那行照数；手动转让一行就不数了
    await prisma.project.update({ where: { id: p.id }, data: { createdAt: 天后(-8) } });
    const 十天 = 开着({ 潜客培育: 10 });
    expect(await 即将逾期的项目(十天)).toEqual([p.id]);
    await prisma.projectNodeLog.create({ data: { ...底, at: new Date(), userId: 老板.id, kind: "transfer", fromOwnerId: 丙.id, toOwnerId: 乙.id } });
    expect(await 即将逾期的项目(十天)).toEqual([]);
  });

  it("同一天同一份规则只扫一次；改了时长当天再扫", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 30 }));
    await 项目(乙.id);
    expect(await 公海超时收回(老板, 天后(5))).toBe(0);
    // 挂在另一个客户下：⑧ 起多项目客户整体进客户公海，同一客户的第二个项目跟着客户走、不单独收
    const 客户乙 = (await prisma.customer.create({ data: { name: "客户乙", phone: "13800000002", salesOwnerId: 乙.id } })).id;
    await prisma.contact.create({ data: { name: "联系人乙", customerId: 客户乙 } });
    await 项目(乙.id, { createdAt: 天后(-40), customerId: 客户乙 });
    expect(await 公海超时收回(老板, 天后(5))).toBe(0);
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    invalidateSettingsCache();
    expect(await 公海超时收回(老板, 天后(5))).toBe(2);
  });

  it("客户在客户公海里：项目不收，等人领客户一起带走；客户被领走后照常算", async () => {
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    const p = await 项目(乙.id);
    await prisma.customerPool.create({ data: { customerId: 客户, userId: 乙.id } });
    expect(await 超时预览(开着({ 潜客培育: 3 }), 天后(5))).toBe(0);
    expect(await 公海超时收回(老板, 天后(5))).toBe(0);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).pooledAt).toBeNull();
    expect(await prisma.task.count()).toBe(0);

    await prisma.customerPool.delete({ where: { customerId: 客户 } });
    invalidateSettingsCache();
    await setSetting("projectTimeoutSweptOn", null);
    expect(await 公海超时收回(老板, 天后(5))).toBe(1);
  });

  it("起算日（10-31）：规则里存了起算日，之前不收、过了起算日 + 天数照常收；改了起算日按新的；没存起算日 = 不设（12-05 起代码里没有默认值）", async () => {
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 节点天数: { 潜客培育: 3 } } });
    expect((await 读组织规则()).超时回收.起算日).toBeNull();
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: "2026-11-01", 节点天数: { 潜客培育: 3 } } });
    invalidateSettingsCache();
    expect((await 读组织规则()).超时回收.起算日).toBe("2026-11-01");
    const p = await 项目(乙.id, { createdAt: new Date("2026-10-01T02:00:00Z") });
    const 那天 = (d: string) => dayjs(`${d} 12:00`).toDate();
    expect(await 公海超时收回(老板, 那天("2026-10-31"))).toBe(0);
    await setSetting("projectTimeoutSweptOn", null);
    expect(await 公海超时收回(老板, 那天("2026-11-03"))).toBe(0);
    // 改配置：起算日往后挪到 11-10，11-04 也不收
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: "2026-11-10", 节点天数: { 潜客培育: 3 } } });
    invalidateSettingsCache();
    await setSetting("projectTimeoutSweptOn", null);
    expect(await 公海超时收回(老板, 那天("2026-11-04"))).toBe(0);
    // 改回 11-01 那天：11-04 = 起算日 + 3 天，照常收
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { 开: true, 起算日: "2026-11-01", 节点天数: { 潜客培育: 3 } } });
    invalidateSettingsCache();
    await setSetting("projectTimeoutSweptOn", null);
    expect(await 公海超时收回(老板, 那天("2026-11-04"))).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).pooledAt).not.toBeNull();
  });

  it("团队模式只扫自己名下的", async () => {
    mocks.团队 = true;
    await setSetting("orgRules", 开着({ 潜客培育: 3 }));
    await 项目(乙.id);
    const 丙的 = await 项目(丙.id);
    expect(await 公海超时收回(丙, 天后(5))).toBe(1);
    expect((await prisma.project.findUniqueOrThrow({ where: { id: 丙的.id } })).pooledAt).not.toBeNull();
    expect(await prisma.project.count({ where: { pooledAt: null } })).toBe(1);
  });

  describe("记项目沟通", () => {
    const 沟通 = (补: Record<string, unknown> = {}) => ({ type: "PHONE", content: "聊了报价", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), 阶段: "线索", 明确回复: false, ...补 });

    it("开了超时回收：线索 / 商机阶段不填下一步时间不让存，说清楚缺什么；订单阶段不要", async () => {
      await setSetting("orgRules", 开着({ 潜客培育: 3 }));
      const p = await 项目(乙.id);
      expect(await 记项目沟通(乙, p.id, 沟通())).toEqual({ ok: false, error: 要下一步时间 });
      expect(await 记项目沟通(乙, p.id, 沟通({ 下一步时间: dayjs().subtract(1, "day").format("YYYY-MM-DD") }))).toEqual({ ok: false, error: "下一步时间不能早于今天" });
      const 下一步 = dayjs().add(2, "day").format("YYYY-MM-DD");
      const r = await 记项目沟通(乙, p.id, 沟通({ 下一步时间: 下一步 }));
      expect(r.ok).toBe(true);
      const 现 = await prisma.project.findUniqueOrThrow({ where: { id: p.id } });
      expect(dayjs(现.nextStepAt).format("YYYY-MM-DD")).toBe(下一步);
      expect(await prisma.followUpProject.findUniqueOrThrow({ where: { followUpId: r.followUpId! } })).toMatchObject({ projectId: p.id, node: "潜客培育" });
      expect((await prisma.customer.findUniqueOrThrow({ where: { id: 客户 } })).lastFollowAt).not.toBeNull();

      const 订单 = await 项目(乙.id, { phase: "订单", node: "生产备货" });
      expect((await 记项目沟通(乙, 订单.id, 沟通({ 阶段: "订单" }))).ok).toBe(true);
    });

    it("没开：下一步时间可填可不填", async () => {
      const p = await 项目(乙.id);
      expect((await 记项目沟通(乙, p.id, 沟通())).ok).toBe(true);
      expect((await prisma.project.findUniqueOrThrow({ where: { id: p.id } })).nextStepAt).toBeNull();
    });

    it("谁能记：负责人、系统管理员、进了组的组员（11-17）；别人、在公海里的都不行", async () => {
      // V3.5.1：负责人本人和系统管理员（老板）能记；11-17 客户定：已进组的组员也能记，别人不行
      const 拒 = { ok: false, error: 沟通不是组员话 };
      const p = await 项目(乙.id);
      expect(await 记项目沟通(丙, p.id, 沟通())).toEqual(拒);
      await prisma.projectMember.create({ data: { projectId: p.id, userId: 丙.id, inviteStatus: "JOINED", invitedById: 乙.id } });
      expect((await 记项目沟通(丙, p.id, 沟通())).ok).toBe(true);
      expect((await 记项目沟通(老板, p.id, 沟通())).ok).toBe(true);
      expect((await 记项目沟通(乙, p.id, 沟通())).ok).toBe(true);
      await prisma.project.update({ where: { id: p.id }, data: { pooledAt: new Date() } });
      expect(await 记项目沟通(乙, p.id, 沟通())).toEqual({ ok: false, error: 沟通项目在公海话 });
      expect(await 记项目沟通(乙, "没这个", 沟通())).toMatchObject({ ok: false, error: expect.stringContaining("不在了") });
    });
  });
});

describe("建档向导：开了超时回收首条跟进要下一步时间", () => {
  const 输入 = (下一步时间?: string) => ({
    联系人: { name: "张三" },
    项目: { name: "项目" },
    跟进: { type: "PHONE", content: "聊了", occurredAt: dayjs().format("YYYY-MM-DD HH:mm"), 下一步时间 },
  });
  it("没开不要；开了不填报错；填了带出来", () => {
    expect("error" in 规整向导({ id: "me" }, 输入() as never)).toBe(false);
    expect(规整向导({ id: "me" }, 输入() as never, new Date(), true)).toEqual({ error: 要下一步时间 });
    const r = 规整向导({ id: "me" }, 输入(dayjs().add(1, "day").format("YYYY-MM-DD")) as never, new Date(), true);
    expect("error" in r ? r.error : r.跟进.nextStepAt).toBeInstanceOf(Date);
  });
});
