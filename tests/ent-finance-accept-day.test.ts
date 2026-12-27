/**
 * 验收日期单独一格（T-1157）：填了的日期 → 勾验收通过的时刻 → 最早一份验收报告；改了跟着重算应收日。
 * 数据都是编的；钟用注入的固定毫秒数。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "测试s1", email: "s1@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日 } from "@/lib/enterprise/cn-workday";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存, 载入能力开关 } from "@/lib/capability-store";
import { 勾交付 } from "@/lib/project/db";
import { 改验收日期, 读验收日格, 验收日话 } from "@/lib/project/finance-board/accept-day";
import { 改验收日期Action } from "@/app/(app)/projects/[id]/finance/accept-day-actions";
import { 财务提醒扫一遍 } from "@/lib/project/finance-board/due-remind";
import { 带验收事件 } from "@/lib/project/finance-board/stage-db";
import { DELETE as 删附件口 } from "@/app/api/attachments/[id]/route";
import { 改项目附件类型 } from "@/lib/project/attach-kind-db";

const T0 = 1_900_000_000_000, 天 = 86_400_000;
/** T0 + n 天的北京 10:46 */
const 第 = (n: number) => new Date(T0 + n * 天 + 9 * 3_600_000);
const 日 = (n: number) => 北京日(第(n));
const 零点 = (n: number) => new Date(`${日(n)}T00:00:00+08:00`);
let 销售: string, 别人: string, 财务: string, 客户id: string, 项目id: string;

const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};
const 开 = async (板块: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", 板块); invalidateSettingsCache(); 清能力缓存(); await 载入能力开关(); };
const 钟 = (n: number) => vi.setSystemTime(第(n));
const 身 = (id: string) => ({ id, name: "测试", role: "SALES" });
const 做为 = (id: string) => { mocks.user = { id, name: "测试", email: "a@x", role: "SALES", title: "", avatar: null }; };
const 勾 = async (v: boolean) => expect(await 勾交付(身(销售) as never, 项目id, "acceptancePassed", v)).toMatchObject({ ok: true });
const 改 = (d: string, 现在 = 第(10), 谁 = 销售) => 改验收日期(身(谁) as never, 项目id, d, 现在);
const 段 = (extra: Record<string, unknown> = {}) => prisma.entPaymentStage.create({ data: { projectId: 项目id, sort: 1, name: "尾款", amount: 1000, currency: "CNY", triggerEvent: "验收", days: 30, dayKind: "自然日", ...extra } });
const 读段 = () => prisma.entPaymentStage.findFirstOrThrow({ where: { projectId: 项目id } });
const 读项目 = () => prisma.project.findUniqueOrThrow({ where: { id: 项目id } });
const 报告 = (n: number) => prisma.attachment.create({ data: { projectId: 项目id, tag: "验收报告", name: "a.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 销售, createdAt: 第(n) } });

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] }); 钟(0);
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  销售 = await 造人("s1", "SALES", "sales"); 别人 = await 造人("s2", "SALES", "sales"); 财务 = await 造人("fin", "SALES", "admin");
  await setSetting("business", { projectMode: true });
  客户id = (await prisma.customer.create({ data: { name: "编造客户一", phone: "13800000001", salesOwnerId: 销售 } })).id;
  项目id = (await prisma.project.create({ data: { name: "编造订单一", customerId: 客户id, ownerId: 销售, creatorId: 销售, phase: "订单", node: "生产备货", contractAmount: 1000, contractCurrency: "CNY" } })).id;
  忘掉企业版范围();
  await 开(true);
  做为(销售);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("验收日期", () => {
  it("没改过的老数据：列留空，应收日按勾的时刻", async () => {
    await 段(); await 勾(true);
    expect((await 读项目()).acceptanceDate).toBeNull();
    expect(await 读段()).toMatchObject({ eventAt: 第(0), dueAt: 零点(30) });
    expect(await 读验收日格({ id: 项目id })).toEqual({ 验收日: 日(0) });
  });
  it("改早后应收日跟着变；日志有前后值", async () => {
    await 段(); await 勾(true);
    expect(await 改(日(-5))).toMatchObject({ ok: true, 变了: true });
    expect(await 读段()).toMatchObject({ eventAt: 零点(-5), dueAt: 零点(25) });
    expect(await 读验收日格({ id: 项目id })).toEqual({ 验收日: 日(-5) });
    const 记 = await prisma.auditLog.findMany({ where: { action: "acceptance-date" } });
    expect(记).toHaveLength(1);
    expect(JSON.parse(记[0].detail!)).toEqual({ 改前: 日(0), 改后: 日(-5) });
    expect(await 改(日(-5))).toMatchObject({ ok: true, 变了: false });
  });
  it("明天拒；北京零点前后各一条", async () => {
    await 勾(true);
    expect(await 改(日(11))).toEqual({ ok: false, error: 验收日话.未来 });
    const 前 = new Date(零点(11).getTime() - 1000);
    expect(await 改(日(11), 前)).toEqual({ ok: false, error: 验收日话.未来 });
    expect(await 改(日(11), 零点(11))).toMatchObject({ ok: true });
    expect(await 改("2000-02-30")).toEqual({ ok: false, error: 验收日话.格式 });
  });
  it("没勾也没报告拒；只有报告可改", async () => {
    expect(await 改(日(-1))).toEqual({ ok: false, error: 验收日话.没验收 });
    expect(await 读验收日格({ id: 项目id })).toEqual({});
    await 段(); await 报告(-2);
    expect(await 改(日(-3))).toMatchObject({ ok: true });
    expect(await 读段()).toMatchObject({ eventAt: 零点(-3), dueAt: 零点(27) });
  });
  it("别人直接调动作被拒，财务不是负责人也拒", async () => {
    await 段(); await 勾(true);
    for (const id of [别人, 财务]) {
      做为(id);
      expect(await 改验收日期Action(项目id, 日(-5))).toMatchObject({ ok: false });
    }
    expect((await 读项目()).acceptanceDate).toBeNull();
    expect((await 读段()).dueAt).toEqual(零点(30));
  });
  it("手填应收日的段不动，取消也留着", async () => {
    await 段({ dueManual: true, dueAt: 零点(60) }); await 勾(true); await 改(日(-5));
    expect((await 读段()).dueAt).toEqual(零点(60));
    await 勾(false);
    expect((await 读段()).dueAt).toEqual(零点(60));
  });
  it("改过日期再取消（没报告）：日期和应收日一起清；再勾按新的一刻", async () => {
    await 段(); await 勾(true); await 改(日(-5)); await 勾(false);
    expect((await 读项目()).acceptanceDate).toBeNull();
    expect(await 读段()).toMatchObject({ eventAt: null, dueAt: null });
    钟(3); await 勾(true);
    expect((await 读段()).dueAt).toEqual(零点(33));
  });
  it("改过日期再取消（有报告）：日期和应收日留着；再勾还按填的", async () => {
    await 段(); await 报告(-2); await 勾(true); await 改(日(-5)); await 勾(false);
    expect((await 读项目()).acceptanceDate).toEqual(零点(-5));
    expect(await 读段()).toMatchObject({ eventAt: 零点(-5), dueAt: 零点(25) });
    await prisma.entPaymentStage.updateMany({ data: { eventAt: null, dueAt: null } });
    钟(3); await 勾(true);
    expect((await 读段()).dueAt).toEqual(零点(25));
  });
  it("同一到期日不重发；改了日期按新到期日提醒", async () => {
    await 段(); await 勾(true); await 改(日(-5));
    const 条 = () => prisma.entNotice.count({ where: { userId: 销售, dedupeKey: { startsWith: "dueitem:fin:" } } });
    await 财务提醒扫一遍(第(25));
    expect(await 条()).toBe(1);
    await 改(日(-6), 第(25)); await 改(日(-5), 第(25));
    await 财务提醒扫一遍(第(25));
    expect(await 条()).toBe(1);
  });
  const 传 = (n: number) => 带验收事件(项目id, 第(n), (db) => db.attachment.create({ data: { projectId: 项目id, tag: "验收报告", name: "a.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 销售, createdAt: 第(n) } }));
  const 默认就是起算日 = async (n: number) => {
    const s = await 读段();
    expect(await 读验收日格({ id: 项目id })).toEqual({ 验收日: 日(n) });
    expect(北京日(s.eventAt!)).toBe(日(n));
    expect(s.dueAt).toEqual(零点(n + 30));
  };
  it("先传报告后勾：框里默认的那天＝应收日起算的那天", async () => {
    await 段(); 钟(-2); await 传(-2); 钟(0); await 勾(true);
    await 默认就是起算日(-2);
  });
  it("先勾后传报告：框里默认的那天＝应收日起算的那天", async () => {
    await 段(); await 勾(true); 钟(3); await 传(3);
    await 默认就是起算日(0);
  });
  it("删掉唯一那份验收报告、又没勾：日期和应收日一起清", async () => {
    await 段(); const 件 = await 传(-2); await 改(日(-5));
    expect((await 删附件口(new Request("http://x"), { params: Promise.resolve({ id: 件.id }) })).status).toBe(200);
    expect((await 读项目()).acceptanceDate).toBeNull();
    expect(await 读段()).toMatchObject({ eventAt: null, dueAt: null });
    expect(await 读验收日格({ id: 项目id })).toEqual({});
  });
  const 删 = async (id: string) => expect((await 删附件口(new Request("http://x"), { params: Promise.resolve({ id }) })).status).toBe(200);
  const 改类型 = async (id: string, 类: string) => expect(await 改项目附件类型({ ...身(销售), email: "a@x", title: "", avatar: null } as never, id, 类)).toMatchObject({ ok: true });
  const 一致 = async (n: number | null) => {
    const s = await 读段();
    const 天数 = (d: Date | null) => (d ? 北京日(d) : null);
    expect({ 框: (await 读验收日格({ id: 项目id })).验收日 ?? null, 段日: 天数(s.eventAt), 应收: 天数(s.dueAt) })
      .toEqual({ 框: n === null ? null : 日(n), 段日: n === null ? null : 日(n), 应收: n === null ? null : 日(n + 30) });
  };
  const 别的件 = (n: number) => prisma.attachment.create({ data: { projectId: 项目id, tag: "其它", name: "b.pdf", mime: "application/pdf", size: 1, sha256: "y", userId: 销售, createdAt: 第(n) } });

  it("没勾，换一份报告（先传新的再删旧的）", async () => {
    await 段(); const 旧 = await 传(-5); await 传(0); await 删(旧.id); await 一致(0);
  });
  it("先传报告、后勾、再删报告；接着取消勾选应收日清掉", async () => {
    await 段(); const 旧 = await 传(-5); await 勾(true); await 删(旧.id); await 一致(0);
    await 勾(false); await 一致(null);
  });
  it("没勾，唯一的报告改成其它", async () => {
    await 段(); const 件 = await 传(-5); await 改类型(件.id, "其它"); await 一致(null);
  });
  it("填过日期、唯一的报告改走，过后再勾：旧日期不冒出来", async () => {
    await 段(); const 件 = await 传(-5); await 改(日(-8)); await 改类型(件.id, "其它"); 钟(3); await 勾(true); await 一致(3);
  });
  it("已勾，把更早传的附件改成验收", async () => {
    await 段(); const 件 = await 别的件(-5); await 勾(true); await 改类型(件.id, "验收"); await 一致(-5);
  });

  /** 老单：按勾的时刻记的段，另有一份更早的报告 */
  const 老单 = async () => { await 勾(true); const 件 = await 报告(-5); await 段({ eventAt: 第(0), dueAt: 零点(30) }); return 件; };
  it("老单打开：框显示段上那天，应收日不变", async () => {
    await 老单(); await 一致(0);
    expect((await 读段()).dueAt).toEqual(零点(30));
  });
  it("老单删、改和起算无关的附件：应收日不变", async () => {
    const 早 = await 老单();
    await 删((await 别的件(-9)).id); await 一致(0);
    const 件 = await 别的件(-3); await 改类型(件.id, "验收"); await 一致(0);
    await 改类型(件.id, "其它"); await 一致(0);
    await 删((await 报告(-2)).id); await 一致(0);
    await 删(早.id); await 一致(0);
  });
  it("删报告时应收日清不掉：报告也不删", async () => {
    await 段(); const 件 = await 传(-2);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER zz_stage BEFORE UPDATE ON "EntPaymentStage" BEGIN SELECT RAISE(ABORT,'no'); END`);
    try { await expect(删(件.id)).rejects.toThrow(); } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER zz_stage`); }
    expect(await prisma.attachment.count({ where: { id: 件.id } })).toBe(1);
    await 一致(-2);
  });
  it("开关关着照旧：动作拒绝、不下发，勾和取消不写日期列", async () => {
    await 开(false); await 段();
    await 勾(true);
    expect(await 改(日(-5))).toEqual({ ok: false, error: 验收日话.关着 });
    expect(await 读验收日格({ id: 项目id })).toEqual({});
    expect(await 读段()).toMatchObject({ eventAt: null, dueAt: null });
    await 勾(false);
    expect((await 读项目()).acceptanceDate).toBeNull();
  });
});

/** accept-day.ts 顶上那张表，逐格。一单四段：手填 / 全额到账 / 部分到账 / 没到账，期望按这个顺序写「应收日是第几天」 */
describe("验收依据变了，哪些段挪", () => {
  const 传 = (n: number) => 带验收事件(项目id, 第(n), (db) => db.attachment.create({ data: { projectId: 项目id, tag: "验收报告", name: "a.pdf", mime: "application/pdf", size: 1, sha256: "x", userId: 销售, createdAt: 第(n) } }));
  const 删 = async (id: string) => expect((await 删附件口(new Request("http://x"), { params: Promise.resolve({ id }) })).status).toBe(200);
  const 改型 = async (id: string, 类: string) => expect(await 改项目附件类型({ ...身(销售), email: "a@x", title: "", avatar: null } as never, id, 类)).toMatchObject({ ok: true });
  const 收 = async (到: [string, number][]) => {
    const 款 = await prisma.entProjectPayment.create({ data: { projectId: 项目id, amount: 到.reduce((a, [, x]) => a + x, 0), currency: "CNY", paidAt: 第(-20), confirmedAt: 第(-20) } as never });
    for (const [stageId, amount] of 到) await prisma.entPaymentAlloc.create({ data: { projectId: 项目id, paymentId: 款.id, stageId, amount } });
  };
  const 四段 = async () => {
    const 手 = await 段({ name: "手", dueManual: true, dueAt: 零点(50) });
    const 全 = await 段({ name: "全", sort: 2 }), 部 = await 段({ name: "部", sort: 3 }), 无 = await 段({ name: "无", sort: 4 });
    await 收([[全.id, 1000], [部.id, 400]]);
  };
  const 应收是 = async (...期: (number | null)[]) => {
    const 们 = await prisma.entPaymentStage.findMany({ where: { projectId: 项目id }, orderBy: { sort: "asc" } });
    expect(们.map((s) => (s.dueAt ? 北京日(s.dueAt) : null))).toEqual(期.map((n) => (n === null ? null : 日(n))));
  };

  it("第一次勾：没记过的都记上，手填不动", async () => {
    await 四段(); await 勾(true); await 应收是(50, 30, 30, 30);
  });
  it("取消勾、没有报告：只清没到账的；第 10 天再勾：部分和没到账的挪", async () => {
    await 四段(); await 勾(true); await 勾(false); await 应收是(50, 30, 30, null);
    钟(10); await 勾(true); await 应收是(50, 30, 40, 40);
  });
  it("取消勾、还有报告：部分和没到账的挪到报告那天", async () => {
    await 四段(); await 勾(true); 钟(3); await 传(3); await 应收是(50, 30, 30, 30);
    await 勾(false); await 应收是(50, 30, 33, 33);
  });
  for (const [名, 去] of [["删", (id: string) => 删(id)], ["改走", (id: string) => 改型(id, "其它")]] as const) {
    it(`${名}唯一的报告、又没勾：只清没到账的；第 10 天传对的：部分和没到账的挪`, async () => {
      await 四段(); const a = await 传(0); await 去(a.id); await 应收是(50, 30, 30, null);
      钟(10); await 传(10); await 应收是(50, 30, 40, 40);
    });
    it(`${名}起算那份、还有别的：部分和没到账的挪`, async () => {
      await 四段(); const 旧 = await 传(-5); await 传(0); await 应收是(50, 25, 25, 25);
      await 去(旧.id); await 应收是(50, 25, 30, 30);
    });
  }
  it("更早的附件改成验收：部分和没到账的挪", async () => {
    await 四段(); await 勾(true);
    const b = await prisma.attachment.create({ data: { projectId: 项目id, tag: "其它", name: "b.pdf", mime: "application/pdf", size: 1, sha256: "y", userId: 销售, createdAt: 第(-9) } });
    await 改型(b.id, "验收"); await 应收是(50, 30, 21, 21);
  });
  it("人改验收日期：手填以外都挪", async () => {
    await 四段(); await 勾(true); await 改(日(-5)); await 应收是(50, 25, 25, 25);
  });
  it("填过日期、取消勾、第 10 天再勾：旧填的日期不冒出来", async () => {
    await 四段(); await 勾(true); await 改(日(-8)); await 勾(false); await 应收是(50, 22, 22, null);
    钟(10); await 勾(true); await 应收是(50, 22, 40, 40);
  });
  it("上线前传报告记的段（时刻比附件早几毫秒）：删掉那份，应收日挪到勾的那天", async () => {
    await 勾(true); const a = await 报告(-5);
    await 段({ eventAt: new Date(第(-5).getTime() - 7), dueAt: 零点(25) });
    await 删(a.id); await 应收是(30);
  });
  it("老单按勾的那天记的段：同一天多传一份报告又删掉，应收日不动", async () => {
    await 勾(true); await 报告(-5);
    await 段({ eventAt: 第(0), dueAt: 零点(30) });
    const a = await 报告(0); await 删(a.id); await 应收是(30);
  });
});
