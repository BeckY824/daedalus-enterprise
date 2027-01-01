/**
 * T-0926：客户直接转给新负责人之后，新负责人自己又发起了申请移交（等接手人确认）。这时把那次转让撤掉，
 * 负责人改回去了、那笔移交还挂着，谁也确认不了。四个入口（上级撤销直接转、条线撤回转让、异议判还、撤销自动分配）写之前都查：
 * 有就整批不动、说清是移交还在等确认，不带客户名。同时到的只成一边。人名、客户名都是编造的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = await vi.hoisted(async () => ({
  /** 两个人的请求真并发时各认各的 */
  谁在点: new (await import("node:async_hooks")).AsyncLocalStorage<{ id: string; name: string; role: string }>(),
  /** 事务外判完、进事务之前插进来的那一下（只跑一次） */
  中间: null as null | (() => Promise<void>),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => ({ email: "", title: "", avatar: null, ...mocks.谁在点.getStore() }) }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/contract-owner", async (原) => {
  const 真 = await 原<typeof import("@/lib/contract-owner")>();
  return { ...真, 钉住老签约: async () => { await 真.钉住老签约(); const 插 = mocks.中间; mocks.中间 = null; if (插) await 插(); } };
});

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 自动分配不参与key, 不设配额key } from "@/lib/biz-core/lead-assign";
import { assignSalesOwner, 撤销改负责人, 条线撤回转让 } from "@/app/(app)/customers/actions";
import { 撤回交接, 确认交接 } from "@/actions/handover-actions";
import { 审核通过交接 } from "@/app/(app)/customers/handover-review-actions";
import { 分配公海, 撤销公海, 放进公海, 退回原因选项 } from "@/app/(app)/customers/pool-actions"; import { 领取 } from "@/actions/pool-claim-actions";
import { 自动分配线索, 撤销自动分配 } from "@/app/(app)/leads/assign-actions";
import { 分配公海项目, 撤销公海项目 } from "@/app/(app)/pool/actions";
import { 提异议 } from "@/lib/enterprise/objection";
import { 裁定 } from "@/lib/enterprise/objection-judge";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 线总管: 人, 上级: 人, 市场: 人, 甲: 人, 乙: 人, 丙: 人, 号 = 0;
const 造人 = async (key: string, role: string, bizRole: string, managerId?: string, line: string | null = "内贸"): Promise<人> => {
  const u = await raw.user.create({ data: { email: `${key}@x`, name: `名${key}`, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, line, managerId: managerId ?? null } });
  return { id: u.id, name: u.name, role };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => mocks.谁在点.run(u, () => 以谁的身份(u.id, fn));
const 建客户 = async (主: 人) => (await raw.customer.create({ data: { name: `机密客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: 主.id, bizLine: "内贸" } })).id;
const 主of = async (c: string) => (await raw.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId;
/** 这位客户上还没了结的移交，各是什么状态 */
const 挂着 = async (c: string) => (await raw.entHandover.findMany({ where: { status: { in: ["待审核", "待确认"] } } })).filter((h) => h.customerIds.includes(c)).map((h) => h.status);
const 直转 = async (cs: string[]) => {
  const r = await 以(上级, () => assignSalesOwner(cs, 乙.id, null, undefined, { 说明: "测试原因" }));
  if (!r.ok) throw new Error(r.error);
  return r;
};
const 移交 = (c: string) => 以(乙, () => assignSalesOwner([c], 丙.id));
/** 本人刚发起：待审核 */
const 发起移交 = async (c: string) => { expect(await 移交(c)).toMatchObject({ ok: true, 交接中: 1 }); };
/** 发起后直属上级审过：待确认 */
const 移交成 = async (c: string) => {
  await 发起移交(c);
  const h = (await raw.entHandover.findMany({ where: { status: "待审核" } })).find((x) => x.customerIds.includes(c))!;
  expect(await 以(上级, () => 审核通过交接(h.id, h.toUserId))).toMatchObject({ ok: true });
};
const 撤 = (r: Awaited<ReturnType<typeof 直转>>) => 以(上级, () => 撤销改负责人(r.原值 ?? [], 乙.id, r.带过来));
/** 没撤成：说清移交还没了结、先去撤回移交（不是叫人刷新重试），不带客户名 */
/** 撤销条只能点一次：直接转、自动分配的结尾给下一步；条线撤回、异议裁定能重来，写「再来操作」 */
const 拦住 = (r: { ok: boolean; error?: string }, 结尾 = "再来操作") => {
  expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/已经发起移交，还没了结.*请先让新负责人（或总管理）撤回移交，或让接手人拒收，/) });
  expect(r.error!.endsWith(`拒收，${结尾}`)).toBe(true);
  expect(r.error).not.toContain("机密客户");
};

beforeEach(async () => {
  mocks.中间 = null;
  号 = 0;
  await resetDb();
  invalidateSettingsCache();
  // 注入时钟：停在起跑那一刻，不写死日历日期（库里默认时刻走真实时钟，所以不能取别的日子）
  vi.useFakeTimers({ toFake: ["Date"], now: Math.floor(Date.now() / 1000) * 1000 });
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir", "ADMIN", "director", undefined, null);
  线总管 = await 造人("linedir", "ADMIN", "director");
  上级 = await 造人("mgr", "MANAGER", "sales_mgr");
  市场 = await 造人("mkt", "SALES", "marketing_mgr", undefined, null);
  甲 = await 造人("jia", "SALES", "sales", 上级.id);
  乙 = await 造人("yi", "SALES", "sales", 上级.id);
  丙 = await 造人("bing", "SALES", "sales", 上级.id);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  await setSetting(不设配额key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  invalidateSettingsCache();
  忘掉企业版范围();
});

const 直接转回 = "再直接转回原负责人";
it("发起移交后被改成只能看的：撤回说清找谁，不抛错；移交照旧等着，总管理能撤（T-1588）", async () => {
  const c = await 建客户(乙); await 移交成(c);
  const h = await raw.entHandover.findFirstOrThrow();
  await raw.entMember.update({ where: { userId: 乙.id }, data: { bizRole: "admin" } });
  忘掉企业版范围(); // 角色刚改，别用旧的
  expect(await 以(乙, () => 撤回交接(h.id))).toEqual({ ok: false, error: "管理员只能看，不能改任何数据；这笔交接请找总管理或系统管理员撤回" });
  expect(await 挂着(c)).toEqual(["待确认"]);
  expect(await 以(总管, () => 撤回交接(h.id))).toMatchObject({ ok: true });
});

describe("上级撤销直接转", () => {
  it("一批里有一位新负责人已发起移交：整批不撤，移交照旧等确认", async () => {
    const a = await 建客户(甲), b = await 建客户(甲);
    const r = await 直转([a, b]);
    await 移交成(a);
    const 回 = await 撤(r);
    拦住(回, 直接转回);
    expect(回).toMatchObject({ error: expect.stringMatching(/^1 位.*一条都没改/) });
    expect([await 主of(a), await 主of(b), await 挂着(a)]).toEqual([乙.id, 乙.id, ["待确认"]]);
    expect(await raw.customerOwnerLog.count({ where: { kind: "assign" } })).toBe(2);
  });

  it("判完到写之间才发起的也拦", async () => {
    const c = await 建客户(甲);
    const r = await 直转([c]);
    mocks.中间 = () => 发起移交(c);
    拦住(await 撤(r), 直接转回);
    expect([await 主of(c), await 挂着(c)]).toEqual([乙.id, ["待审核"]]);
  });

  it("移交已撤回的不拦；挂着的是别的客户也不拦", async () => {
    const c = await 建客户(甲), 别的 = await 建客户(乙);
    const r = await 直转([c]);
    await 移交成(c);
    await raw.entHandover.updateMany({ data: { status: "已撤回" } });
    await 移交成(别的);
    expect(await 撤(r)).toMatchObject({ ok: true, updated: 1 });
    expect([await 主of(c), await 挂着(别的)]).toEqual([甲.id, ["待确认"]]);
  });

  it("真并发：撤销和新负责人发起移交同时到，只成一边", async () => {
    for (let i = 0; i < 8; i++) {
      const c = await 建客户(甲);
      const r = await 直转([c]);
      await Promise.allSettled(i % 2 ? [撤(r), 移交(c)] : [移交(c), 撤(r)]);
      const 主 = await 主of(c);
      expect([主, await 挂着(c)], `第 ${i} 次`).toEqual(主 === 甲.id ? [甲.id, []] : [乙.id, ["待审核"]]);
    }
  });
});

describe("条线撤回转让", () => {
  for (const 时 of ["判定前", "判定后"] as const) it(`新负责人${时}发起了移交：不撤，移交照旧`, async () => {
    const c = await 建客户(甲);
    await 直转([c]);
    if (时 === "判定前") await 移交成(c);
    else mocks.中间 = () => 发起移交(c);
    拦住(await 以(线总管, () => 条线撤回转让(c, "转错人了")));
    expect([await 主of(c), await 挂着(c)]).toEqual([乙.id, [时 === "判定前" ? "待确认" : "待审核"]]);
    expect(await raw.auditLog.count({ where: { summary: { contains: "撤回了" } } })).toBe(0);
  });
});

describe("异议判还", () => {
  it("移交挂上之后原负责人才提异议：裁定撤回不落、异议仍待裁定；移交了结后能裁", async () => {
    const c = await 建客户(甲);
    await 直转([c]);
    await 移交成(c);
    const 行 = await raw.entTransferObjection.findFirstOrThrow({ where: { customerId: c, kind: "客户" } });
    expect(await 以(甲, () => 提异议(甲, 行.id, "这单我在跟"))).toMatchObject({ ok: true });
    拦住(await 以(总管, () => 裁定(总管, 行.id, "撤回", "退回去")));
    expect([await 主of(c), await 挂着(c)]).toEqual([乙.id, ["待确认"]]);
    expect((await raw.entTransferObjection.findUniqueOrThrow({ where: { id: 行.id } })).status).toBe("待裁定");
    await raw.entHandover.updateMany({ data: { status: "已撤回" } });
    expect(await 以(总管, () => 裁定(总管, 行.id, "撤回", "退回去"))).toMatchObject({ ok: true, 结果: "撤回" });
    expect(await 主of(c)).toBe(甲.id);
  });
});

describe("异议待裁定和移交确认不互相等", () => {
  it("接手人确认不了、裁定也拦：新负责人撤回移交后就能裁", async () => {
    const c = await 建客户(甲);
    await 直转([c]);
    await 移交成(c);
    const 行 = await raw.entTransferObjection.findFirstOrThrow({ where: { customerId: c, kind: "客户" } });
    expect(await 以(甲, () => 提异议(甲, 行.id, "这单我在跟"))).toMatchObject({ ok: true });
    const h = await raw.entHandover.findFirstOrThrow({ where: { status: "待确认" } });
    expect(await 以(丙, () => 确认交接(h.id))).toMatchObject({ ok: false, error: expect.stringContaining("裁定后再确认") });
    拦住(await 以(总管, () => 裁定(总管, 行.id, "撤回", "退回去")));
    expect(await 以(乙, () => 撤回交接(h.id))).toMatchObject({ ok: true });
    expect(await 以(总管, () => 裁定(总管, 行.id, "撤回", "退回去"))).toMatchObject({ ok: true, 结果: "撤回" });
    expect([await 主of(c), await 挂着(c)]).toEqual([甲.id, []]);
  });
});

describe("撤销公海领取 / 分配", () => {
  const 进公海 = async (n: number) => {
    const cs: string[] = [];
    await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
    for (let i = 0; i < n; i++) cs.push(await 建客户(甲));
    // 退回公海要联系人有号码（编造的号）
    for (const [i, customerId] of cs.entries()) await raw.contact.create({ data: { customerId, name: `联系人${i}`, phone: `1380000000${i}`, isPrimary: true } });
    const [原因] = await 以(甲, () => 退回原因选项());
    expect(回执(await 以(甲, () => 放进公海(cs, 原因))).updated).toBe(n);
    return cs;
  };
  const 在公海 = async (c: string) => !!(await raw.customerPool.findUnique({ where: { customerId: c } }));
  const 回执 = <R extends { ok: boolean }>(r: R) => { if (!r.ok) throw new Error(JSON.stringify(r)); return r as Extract<R, { ok: true }>; };

  it("[P-转-67] 领取：发起了移交的那一位不撤、写原因，其余照撤", async () => {
    const [a, b] = await 进公海(2);
    const r = 回执(await 以(乙, () => 领取([a, b])));
    await 移交成(a);
    const 撤 = await 以(乙, () => 撤销公海("领取", r.原负责人 ?? [], r.带过来, undefined, r.公海项目));
    expect(撤).toMatchObject({ ok: true, updated: 1, unchanged: 1, 有没撤成: true, 提示: "已撤销 1 位；1 位已经发起移交，还没了结，这次没有撤销，请先撤回移交（或让接手人拒收），移交撤回后，请用「退回公海」退回去" });
    expect([await 主of(a), await 挂着(a), await 在公海(a), await 在公海(b)]).toEqual([乙.id, ["待确认"], false, true]);
  });

  it("分配：分到的人发起了移交，分配人撤不了、说清原因；移交撤回后能撤", async () => {
    const [c] = await 进公海(1);
    const r = 回执(await 以(总管, () => 分配公海([c], 乙.id)));
    await 移交成(c);
    const 撤 = () => 以(总管, () => 撤销公海("分配", r.原负责人 ?? [], r.带过来, 乙.id, r.公海项目));
    expect(await 撤()).toEqual({ ok: false, error: "这位已经发起移交，还没了结，这次没有撤销，请先让分到的人（或总管理）撤回移交，或让接手人拒收，移交撤回后，请用「退回公海」退回去" });
    expect([await 主of(c), await 挂着(c), await 在公海(c)]).toEqual([乙.id, ["待确认"], false]);
    const h = await raw.entHandover.findFirstOrThrow({ where: { status: "待确认" } });
    expect(await 以(乙, () => 撤回交接(h.id))).toMatchObject({ ok: true });
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect(await 在公海(c)).toBe(true);
  });
});

describe("撤销线索公海分配（客户整包出公海，T-0931）", () => {
  /** n 位客户各带两个项目，跟着客户一起进了公海；只点每位的第一个项目分给乙，客户和第二个项目整包跟着出来 */
  const 整包分配 = async (n: number) => {
    await setSetting("business", { projectMode: true });
    invalidateSettingsCache();
    await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
    const 们: { c: string; p: string; p2: string }[] = [];
    for (let i = 0; i < n; i++) {
      const c = await 建客户(甲);
      await raw.contact.create({ data: { customerId: c, name: `联系人${i}`, phone: `1380000000${i}`, isPrimary: true } });
      const 建项目 = async (名: string) => (await raw.project.create({ data: { name: `${名}${i}`, customerId: c, ownerId: 甲.id, creatorId: 甲.id } })).id;
      们.push({ c, p: await 建项目("线索甲"), p2: await 建项目("线索乙") });
    }
    const [原因] = await 以(甲, () => 退回原因选项());
    expect(await 以(甲, () => 放进公海(们.map((x) => x.c), 原因))).toMatchObject({ ok: true, updated: n });
    const r = await 以(总管, () => 分配公海项目(们.map((x) => x.p), 乙.id));
    if (!r.ok) throw new Error(r.error);
    expect(r.分到).toHaveLength(n);
    expect(r.整包?.原).toHaveLength(n);
    return { 们, 撤: () => 以(总管, () => 撤销公海项目("分配", r.分到, 乙.id, r.整包)) };
  };
  /** 一位客户和它两个项目：各在不在公海 */
  const 在公海 = async (x: { c: string; p: string; p2: string }) => [
    !!(await raw.customerPool.findUnique({ where: { customerId: x.c } })),
    ...(await Promise.all([x.p, x.p2].map(async (id) => !!(await raw.project.findUniqueOrThrow({ where: { id } })).pooledAt))),
  ];

  it("[P-转-67] 分到的人已发起移交：客户和两个项目都不动、写原因；移交撤回后能整包撤", async () => {
    const { 们: [x], 撤 } = await 整包分配(1);
    await 移交成(x.c);
    const r = await 撤();
    expect(await 在公海(x)).toEqual([false, false, false]);
    expect([await 主of(x.c), await 挂着(x.c)]).toEqual([乙.id, ["待确认"]]);
    expect(r).toEqual({ ok: false, error: "这位已经发起移交，还没了结，这次没有撤销，请先让分到的人（或总管理）撤回移交，或让接手人拒收，移交撤回后，请用「退回公海」退回去" });
    const h = await raw.entHandover.findFirstOrThrow({ where: { status: "待确认" } });
    expect(await 以(乙, () => 撤回交接(h.id))).toMatchObject({ ok: true });
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect(await 在公海(x)).toEqual([true, true, true]);
  });

  it("两位里一位有移交：那一位整位不动，另一位整位撤成，话里说清", async () => {
    const { 们: [x, y], 撤 } = await 整包分配(2);
    await 移交成(x.c);
    const r = await 撤();
    expect([await 在公海(x), await 在公海(y)]).toEqual([[false, false, false], [true, true, true]]);
    expect(r).toEqual({
      ok: true, updated: 1, unchanged: 1, 有没撤成: true, 随客户没撤: 1,
      提示: "已撤销 1 个项目；另撤销 1 位客户；1 位已经发起移交，还没了结，这次没有撤销，请先让分到的人（或总管理）撤回移交，或让接手人拒收，移交撤回后，请用「退回公海」退回去；1 个项目跟着客户一起没撤",
    });
  });

  it("撤到一半分到的人才发起移交：客户和两个项目都不动，不拆成一半（T-0935）", async () => {
    const { 们: [x], 撤 } = await 整包分配(1);
    mocks.中间 = () => 发起移交(x.c);
    expect(await 撤()).toMatchObject({ ok: false, error: expect.stringContaining("已经发起移交，还没了结") });
    expect(mocks.中间).toBeNull();
    expect(await 在公海(x)).toEqual([false, false, false]);
    expect([await 主of(x.c), await 挂着(x.c)]).toEqual([乙.id, ["待审核"]]);
  });

  it("撤到一半移交撤回了：客户和两个项目一起回公海（T-0935）", async () => {
    const { 们: [x], 撤 } = await 整包分配(1);
    await 移交成(x.c);
    const h = await raw.entHandover.findFirstOrThrow({ where: { status: "待确认" } });
    mocks.中间 = async () => { expect(await 以(乙, () => 撤回交接(h.id))).toMatchObject({ ok: true }); };
    expect(await 撤()).toMatchObject({ ok: true, updated: 1 });
    expect(await 在公海(x)).toEqual([true, true, true]);
  });

  it("两个标签页同时撤：后到的认成刚才已经撤回，不把先到的成果算成自己的，操作日志只有一条（T-0935）", async () => {
    const { 们: [x], 撤 } = await 整包分配(1);
    mocks.中间 = async () => { expect(await 撤()).toMatchObject({ ok: true, updated: 1 }); };
    const r = await 撤();
    expect(mocks.中间).toBeNull();
    expect(r).toMatchObject({ ok: true, updated: 0, 已撤回: 1, 提示: expect.stringContaining("刚才已经撤回公海了") });
    expect(await 在公海(x)).toEqual([true, true, true]);
    expect(await raw.auditLog.count({ where: { entity: "Project", summary: { startsWith: "撤销分配：" } } })).toBe(1);
  });
});

describe("撤销自动分配", () => {
  it("市场转销售连客户一起转的，新负责人已发起移交：整批不撤，客户和线索都不动", async () => {
    const 全部 = await raw.entMember.findMany({ select: { userId: true } });
    await setSetting(自动分配不参与key, 全部.map((x) => x.userId).filter((id) => id !== 乙.id));
    invalidateSettingsCache();
    const c = await 建客户(市场);
    const p = (await raw.project.create({ data: { name: "线索一", customerId: c, ownerId: 市场.id, creatorId: 市场.id } })).id;
    const r = await 以(总管, () => 自动分配线索(p, { 项目: true, 原负责人: 市场.id }));
    if (!r.ok) throw new Error(r.error);
    expect(await 主of(c)).toBe(乙.id);
    await 移交成(c);
    拦住(await 以(总管, () => 撤销自动分配(p, r.还原)), "再手工转回原负责人");
    expect([await 主of(c), await 挂着(c), (await raw.project.findUniqueOrThrow({ where: { id: p } })).ownerId]).toEqual([乙.id, ["待确认"], 乙.id]);
  });
});
