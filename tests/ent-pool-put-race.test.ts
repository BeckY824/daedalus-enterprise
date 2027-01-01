/**
 * T-0902：退回公海途中（事务外读完、进事务之前）客户换了负责人、或同事新建了线索，不许只改一半。
 *   - 人工退回：这位整位不动，回一句请刷新；一批里别的照放，变了的单独报数，不占当日额度、不挂审批
 *   - 上级批准后放：没放成按老做法作废这条申请、写原因
 *   - 自动的（重复咨询收回、恢复后停用负责人去向、三态夜扫）：跳过这位，别的照收
 *   - 两人同时退、退回和转让同时到：只成一边，客户和线索总在同一处
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = await vi.hoisted(async () => ({
  /** 两个人的请求真并发时各认各的（全局那个 user 会互相盖） */
  谁在点: new (await import("node:async_hooks")).AsyncLocalStorage<{ id: string; name: string; role: string }>(),
  /** 判完权限（查验证中那道）插进来的那一下、进「查完再写」事务之前插进来的那一下（各只跑一次） */
  判完: null as null | (() => Promise<void>),
  写前: null as null | (() => Promise<void>),
  /** 事务外读完、进事务之前插进来的那一下（只跑一次） */
  中间: null as null | (() => Promise<void>),
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => ({ ...mocks.user, ...mocks.谁在点.getStore() }) }));
vi.mock("@/lib/contract-owner", async (原) => {
  const 真 = await 原<typeof import("@/lib/contract-owner")>();
  return { ...真, 钉住老签约: async () => { await 真.钉住老签约(); const 插 = mocks.中间; mocks.中间 = null; if (插) await 插(); } };
});
vi.mock("@/lib/project/lead-verify-guard", async (原) => {
  const 真 = await 原<typeof import("@/lib/project/lead-verify-guard")>();
  return { ...真, 客户有验证中线索: async (...a: Parameters<typeof 真.客户有验证中线索>) => { const r = await 真.客户有验证中线索(...a); const 插 = mocks.判完; mocks.判完 = null; if (插) await 插(); return r; } };
});
vi.mock("@/lib/check-then-write", async (原) => {
  const 真 = await 原<typeof import("@/lib/check-then-write")>();
  return { ...真, 查完再写: async (...a: Parameters<typeof 真.查完再写>) => { const 插 = mocks.写前; mocks.写前 = null; if (插) await 插(); return 真.查完再写(...a); } };
});
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { assignSalesOwner } from "@/app/(app)/customers/actions";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则 } from "@/lib/project-core/org-rules";
import { 恢复后停用负责人去向 } from "@/lib/enterprise/restore-inactive-owner";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 每日上限设置键, 客户不在名下说明 } from "@/lib/enterprise/release-cap";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 批准放回, 驳回放回, 退回原因选项, 重复咨询收回公海 } from "@/app/(app)/customers/pool-actions";
import { 重复咨询转令牌 } from "@/lib/enterprise/scheduled-assign-token";
import { 补内贸线 } from "./helpers/seed-line";
import { saveBusiness, getBusiness } from "@/lib/business";

type 人 = { id: string; name: string; role: string };
let 总管: 人, 上级: 人, 乙: 人, 丙: 人, 丁: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(10000000 + ++序号)}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string, 位: { phase: string; node: string; result?: string } = { phase: "线索", node: "线索验证" }) =>
  (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, ...位 } })).id;
const 原因 = async () => (await 退回原因选项())[0];
const 开 = async (v = true) => { await setSetting(规则.退回前判断.key, v); invalidateSettingsCache(); };

beforeEach(async () => {
  mocks.中间 = mocks.判完 = mocks.写前 = null;
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr");
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  丁 = await 造人("ding@x", "销售丁", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await setSetting(规则.按组织看客户.key, true);
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 态 = async (c: string) => ({
  池: !!(await raw.customerPool.findUnique({ where: { customerId: c } })),
  主: (await raw.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId,
  项: (await raw.project.findMany({ where: { customerId: c }, orderBy: { name: "asc" } })).map((p) => ({ 主: p.ownerId, 池: !!p.pooledAt })),
});
const 转给丙 = (c: string) => async () => {
  await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 丙.id } });
  await raw.project.updateMany({ where: { customerId: c }, data: { ownerId: 丙.id } });
};
const 归丙没动 = () => ({ 池: false, 主: 丙.id, 项: [{ 主: 丙.id, 池: false }] });
const 退 = async (u: 人, ids: string[], 判?: string) => 以(u, async () => 放进公海(ids, await 原因(), 判));
const 通知数 = async () => { await 等通知推完(); return raw.entNotice.count(); };

describe("人工退回途中变了", () => {
  beforeEach(async () => { await 补内贸线(); 忘掉企业版范围(); });
  for (const 开着 of [true, false]) it(`客户转给了别人：拒，客户和线索都不动（退回前判断 ${开着 ? "开" : "关"}）`, async () => {
    await 开(开着);
    const c = await 客户(乙.id, "转走的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = 转给丙(c);
    const r = await 退(乙, [c], 开着 ? "需培育" : undefined);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("请刷新") });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.entReleaseCap.count({ where: { targetId: c } })).toBe(0);
    expect(await raw.customerOwnerLog.count({ where: { customerId: c } })).toBe(0);
    expect(await 通知数()).toBe(0);
  });

  it("上级代退时转走：上级对新负责人也有权，照样拒", async () => {
    const c = await 客户(乙.id, "代退的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = 转给丙(c);
    expect((await 退(上级, [c])).ok).toBe(false);
    expect(await 态(c)).toEqual(归丙没动());
  });

  const 变法: [string, string, (c: string) => Promise<unknown>][] = [
    ["同事新建线索", "同事在推", (c) => 项目(丙.id, c, "同事的")],
    ["有了订单", "订单阶段", (c) => 项目(乙.id, c, "订单的", { phase: "订单", node: "备货生产" })],
    ["发起了交接", "转让交接", (c) => raw.entHandover.create({ data: { kind: "转让", fromUserId: 乙.id, toUserId: 丙.id, byUserId: 乙.id, customerIds: JSON.stringify([c]) } })],
    ["线索进了验证", "验证", async (c) => { const p = await raw.project.findFirstOrThrow({ where: { customerId: c } }); await raw.entLeadVerify.create({ data: { projectId: p.id, pending: "市场复核" } }); }],
  ];
  for (const [名, 词, 做] of 变法) it(`${名}：拒并说清，整位不动`, async () => {
    const c = await 客户(乙.id, "变了的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { await 做(c); };
    expect(await 退(乙, [c])).toMatchObject({ ok: false, error: expect.stringContaining(词) });
    const s = await 态(c);
    expect(s.池).toBe(false);
    expect(s.主).toBe(乙.id);
    expect(s.项.every((p) => !p.池)).toBe(true);
  });

  it("一批里只有一位转走：别的照放，变了的单独报数、不占额度", async () => {
    const a = await 客户(乙.id, "照放的"), c = await 客户(乙.id, "转走的");
    await 项目(乙.id, a, "线索甲");
    await 项目(乙.id, c, "线索乙");
    mocks.中间 = 转给丙(c);
    expect(await 退(乙, [a, c])).toMatchObject({ ok: true, updated: 1, 刚变了: 1, 放了: [a] });
    expect(await 态(a)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.entReleaseCap.count({ where: { targetId: c } })).toBe(0);
  });

  it("两人同时退同一位：只成一次，另一位得到一句话，不抛错", async () => {
    const c = await 客户(乙.id, "同时退");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { expect(await 退(上级, [c])).toMatchObject({ ok: true, updated: 1 }); };
    expect(await 退(乙, [c])).toEqual({ ok: false, error: `这位${(await getBusiness()).customer}刚被退回公海了，请刷新后再看` });
    expect(await 态(c)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await raw.customerOwnerLog.count({ where: { customerId: c, kind: "pool-release" } })).toBe(1);
    expect((await raw.customer.findUniqueOrThrow({ where: { id: c } })).poolReturns).toBe(1);
  });

  it("退回途中真的点了转让：转让算数，退回被拒", async () => {
    const c = await 客户(乙.id, "真转让");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { expect(await assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" })).toMatchObject({ ok: true }); };
    expect((await 退(上级, [c])).ok).toBe(false);
    expect(await 态(c)).toEqual(归丙没动());
  });

  it("反过来：转让途中客户被放进了公海，转让整批拒", async () => {
    const c = await 客户(乙.id, "先进公海");
    await 项目(乙.id, c, "线索");
    mocks.中间 = async () => { expect(await 退(上级, [c])).toMatchObject({ ok: true, updated: 1 }); };
    expect(await 以(上级, () => assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: false, error: expect.stringContaining("公海") });
    const s = await 态(c);
    expect(s).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(s.主).not.toBe(丙.id);
  });

  it("退回和转让两个请求同时到：不管谁先，客户和线索在同一处", async () => {
    for (let i = 0; i < 5; i++) {
      const c = await 客户(乙.id, `同时${i}`);
      await 项目(乙.id, c, "线索");
      const 因 = await 原因();
      await 以(上级, () => Promise.allSettled([放进公海([c], 因), assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" })]));
      const s = await 态(c);
      if (s.池) expect(s).toMatchObject({ 项: [{ 池: true }] });
      else expect(s).toEqual(归丙没动());
      if (s.池) expect([乙.id, 丙.id]).not.toContain(s.主);
    }
  });

  it("没人插进来：照旧整位进公海，回执不多一格", async () => {
    const c = await 客户(乙.id, "正常");
    const p = await 项目(乙.id, c, "线索");
    expect(await 退(乙, [c])).toEqual({ ok: true, updated: 1, unchanged: 0, 没权限: 0, 放了: [c], 公海项目: [p] });
  });
});

describe("负责人本人申请移交途中变了：整批不挂", () => {
  beforeEach(async () => { await 补内贸线(); 忘掉企业版范围(); });
  const 各自 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => mocks.谁在点.run(u, () => 以谁的身份(u.id, fn));
  const 移交 = (c: string[]) => 各自(乙, () => assignSalesOwner(c, 丁.id));
  const 直转 = (c: string) => 各自(上级, () => assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" }));
  /** 这位客户上还没了结的移交，各是什么状态（本人刚发起的是待审核） */
  const 挂着 = async (c: string) => (await raw.entHandover.findMany({ where: { status: { in: ["待审核", "待确认"] } } })).filter((h) => h.customerIds.includes(c)).map((h) => h.status);
  const 备 = async (名: string) => { const c = await 客户(乙.id, 名); await 项目(乙.id, c, "线索"); return c; };

  it("途中被退回公海：拒、请刷新，不留待确认的移交；一批里别的也不挂", async () => {
    const c = await 备("途中退"), 别的 = await 备("同批的");
    const 因 = await 原因();
    mocks.写前 = async () => { expect(await 各自(上级, () => 放进公海([c], 因))).toMatchObject({ ok: true, updated: 1 }); };
    expect(await 移交([c, 别的])).toMatchObject({ ok: false, error: expect.stringMatching(/公海.*请刷新/) });
    expect(await raw.entHandover.count()).toBe(0);
    expect(await 态(c)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await raw.auditLog.count({ where: { action: "assign" } })).toBe(0);
  });

  for (const 时 of ["写前", "判完"] as const) it(`途中被上级转给第三人（${时}）：拒、请刷新，不给已换人的客户挂旧移交`, async () => {
    const c = await 备("途中转");
    mocks[时] = async () => { expect(await 直转(c)).toMatchObject({ ok: true, updated: 1 }); };
    expect(await 移交([c])).toMatchObject({ ok: false, error: 时 === "写前" ? expect.stringMatching(/转走.*请刷新/) : expect.any(String) });
    expect(await raw.entHandover.count()).toBe(0);
    expect(await 态(c)).toEqual(归丙没动());
  });

  it("一批混着自己的和下属的（整批走申请）：下属那位判完权限后被转走，也不算到新负责人头上", async () => {
    const 主管的 = await 客户(上级.id, "主管自己的"), c = await 备("下属的");
    mocks.判完 = 转给丙(c);
    expect(await 各自(上级, () => assignSalesOwner([主管的, c], 丁.id))).toMatchObject({ ok: false, error: expect.stringContaining("请刷新") });
    expect(await raw.entHandover.count()).toBe(0);
  });

  it("反过来：上级直接转的途中本人刚发起移交，直接转整批拒，移交照旧等审核", async () => {
    const c = await 备("先挂上");
    mocks.中间 = async () => { expect(await 移交([c])).toMatchObject({ ok: true, 交接中: 1 }); };
    expect(await 直转(c)).toMatchObject({ ok: false, error: expect.stringMatching(/移交.*请刷新/) });
    expect((await 态(c)).主).toBe(乙.id);
    expect(await 挂着(c)).toEqual(["待审核"]);
  });

  it("真并发：移交和退回同时到，只成一边", async () => {
    const 因 = await 原因();
    for (let i = 0; i < 8; i++) {
      const c = await 备(`并发退${i}`);
      await Promise.allSettled([移交([c]), 各自(i % 2 ? 乙 : 上级, () => 放进公海([c], 因))]);
      const 池 = (await 态(c)).池;
      expect([池, await 挂着(c)], `第 ${i} 次`).toEqual(池 ? [true, []] : [false, ["待审核"]]);
    }
  });

  it("真并发：移交和上级直接转同时到，只成一边", async () => {
    for (let i = 0; i < 8; i++) {
      const c = await 备(`并发转${i}`);
      await Promise.allSettled([移交([c]), 直转(c)]);
      const 主 = (await 态(c)).主;
      expect([主, await 挂着(c)], `第 ${i} 次`).toEqual(主 === 丙.id ? [丙.id, []] : [乙.id, ["待审核"]]);
    }
  });

  it("没人插进来：照旧挂上一笔；本人挂着时上级直接转，照旧成并作废那笔", async () => {
    const c = await 备("正常移交");
    expect(await 移交([c])).toMatchObject({ ok: true, 交接中: 1, 申请移交: true });
    expect(await 挂着(c)).toEqual(["待审核"]);
    expect(await 直转(c)).toMatchObject({ ok: true, updated: 1 });
    expect(await 挂着(c)).toEqual([]);
  });
});

describe("批准后放回途中变了", () => {
  const 没放成 = async () => { await 等通知推完(); return raw.entNotice.findFirstOrThrow({ where: { title: { contains: "没有退成" } } }); };
  const 挂 = async (c: string) => {
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    await 退(乙, [await 客户(乙.id, "垫额度")]);
    expect(await 退(乙, [c])).toMatchObject({ ok: true, 待审批: 1 });
    return (await raw.entReleaseCap.findFirstOrThrow({ where: { targetId: c, status: "待审批" } })).id;
  };
  it("客户转走了：不放，申请作废，说法同点批准前就转走", async () => {
    const c = await 客户(乙.id, "审批客户");
    await 项目(乙.id, c, "线索");
    const id = await 挂(c);
    mocks.中间 = 转给丙(c);
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 0, 没成: [{ id, 原因: 客户不在名下说明 }] });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.entReleaseCap.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已作废", note: 客户不在名下说明 });
    const 通知 = await 没放成();
    expect(通知.userId).toBe(乙.id);
    expect(通知.body).not.toContain("你名下");
    expect(通知.body).not.toContain("他名下");
  });
  it("上级代下属退回挂的审批没放成：不对上级说「线索仍在你名下」", async () => {
    const c = await 客户(乙.id, "代退审批");
    await 项目(乙.id, c, "线索");
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    await 退(上级, [await 客户(上级.id, "垫额度")]);
    expect(await 退(上级, [c])).toMatchObject({ ok: true, 待审批: 1 });
    const { id } = await raw.entReleaseCap.findFirstOrThrow({ where: { targetId: c, status: "待审批" } });
    mocks.中间 = async () => { await 项目(丙.id, c, "同事的"); };
    expect(await 以(总管, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 0 });
    const 通知 = await 没放成();
    expect(通知.userId).toBe(上级.id);
    expect(通知.body).toContain("同事在推");
    expect(通知.body).not.toContain("你名下");
  });
  const 没批准 = async () => { await 等通知推完(); return raw.entNotice.findFirstOrThrow({ where: { title: { contains: "没有批准" } } }); };
  it("驳回本人退的：照旧写仍在你名下", async () => {
    const c = await 客户(乙.id, "驳回的");
    const id = await 挂(c);
    expect(await 以(上级, () => 驳回放回([id], "再跟跟"))).toMatchObject({ ok: true });
    expect(await 没批准()).toMatchObject({ userId: 乙.id, body: "上级某 驳回了：再跟跟。这些线索仍在你名下：驳回的。" });
  });
  it("驳回时客户已经在公海了：不说仍在你名下", async () => {
    const c = await 客户(乙.id, "已进公海的");
    const id = await 挂(c);
    await raw.customerPool.create({ data: { customerId: c, userId: 上级.id, reason: "手动" } });
    expect(await 以(上级, () => 驳回放回([id], "再跟跟"))).toMatchObject({ ok: true });
    expect(await 没批准()).toMatchObject({ userId: 乙.id, body: "上级某 驳回了：再跟跟。这些线索已在公海或已不在。" });
  });
  it("驳回上级代下属退的：不对上级说仍在你名下；和他自己的一起驳回时分开报数，只写自己名下那条是谁，同事的不带名字", async () => {
    const 下属的 = await 客户(乙.id, "代退驳回"), 自己的 = await 客户(上级.id, "自己的驳回");
    await setSetting(每日上限设置键, 1);
    invalidateSettingsCache();
    await 退(上级, [await 客户(上级.id, "垫额度")]);
    expect(await 退(上级, [下属的])).toMatchObject({ ok: true, 待审批: 1 });
    const 一 = await raw.entReleaseCap.findFirstOrThrow({ where: { targetId: 下属的, status: "待审批" } });
    expect(await 以(总管, () => 驳回放回([一.id], "再跟跟"))).toMatchObject({ ok: true });
    const 通知 = await 没批准();
    expect(通知.userId).toBe(上级.id);
    expect(通知.body).toBe("总管某 驳回了：再跟跟。这些线索没有放进公海，仍由其他同事负责。");
    await raw.entNotice.deleteMany();
    expect(await 退(上级, [下属的, 自己的])).toMatchObject({ ok: true, 待审批: 2 });
    const 二 = await raw.entReleaseCap.findMany({ where: { status: "待审批" } });
    expect(await 以(总管, () => 驳回放回(二.map((r) => r.id), "再跟跟"))).toMatchObject({ ok: true });
    expect((await 没批准()).body).toBe("总管某 驳回了：再跟跟。其中 1 条仍在你名下：自己的驳回；其中 1 条没有放进公海，仍由其他同事负责。");
  });
  it("同事新建了线索：不放，申请作废写原因", async () => {
    const c = await 客户(乙.id, "审批客户");
    await 项目(乙.id, c, "线索");
    const id = await 挂(c);
    mocks.中间 = async () => { await 项目(丙.id, c, "同事的"); };
    expect(await 以(上级, () => 批准放回([id]))).toMatchObject({ ok: true, 批了: 0 });
    expect(await 态(c)).toMatchObject({ 池: false, 主: 乙.id, 项: [{ 池: false }, { 池: false }] });
    expect(await raw.entReleaseCap.findUniqueOrThrow({ where: { id } })).toMatchObject({ status: "已作废", note: expect.stringContaining("同事在推") });
    expect((await 没放成()).body).toContain("线索仍在你名下");
  });
});

describe("自动进公海途中变了：跳过这位", () => {
  it("重复咨询收回：客户刚转走，不收、不记日志", async () => {
    const c = await 客户(乙.id, "沉睡的");
    await 项目(乙.id, c, "线索");
    mocks.中间 = 转给丙(c);
    expect(await 重复咨询收回公海(重复咨询转令牌, c, "测试收回")).toMatchObject({ ok: false, 拦: true });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.auditLog.count({ where: { action: "pool" } })).toBe(0);
  });

  it("恢复后停用负责人去向：刚转走的不动也不通知；同事刚建线索的留着并写原因", async () => {
    await raw.user.update({ where: { id: 乙.id }, data: { active: false } });
    const c = await 客户(乙.id, "恢复的"), d = await 客户(乙.id, "恢复的二");
    await 项目(乙.id, c, "线索");
    await 项目(乙.id, d, "线索");
    mocks.中间 = 转给丙(c);
    expect(await 恢复后停用负责人去向(c, 总管.id)).toBeNull();
    expect(await 态(c)).toEqual(归丙没动());
    mocks.中间 = async () => { await 项目(丙.id, d, "同事的"); };
    expect(await 恢复后停用负责人去向(d, 总管.id)).toMatchObject({ 进了公海: false, 没进原因: [expect.stringContaining("同事在推")] });
    expect((await 态(d)).池).toBe(false);
  });

  it("恢复后停用负责人去向：早就在验证的写「有线索在验证中」，途中才进验证的写「刚」", async () => {
    await raw.user.update({ where: { id: 乙.id }, data: { active: false } });
    const c = await 客户(乙.id, "早在验证"), d = await 客户(乙.id, "刚进验证");
    const p = await 项目(乙.id, c, "线索"), q = await 项目(乙.id, d, "线索");
    await raw.entLeadVerify.create({ data: { projectId: p, pending: "市场复核" } });
    expect(await 恢复后停用负责人去向(c, 总管.id)).toEqual({ 原: 乙.id, 进了公海: false, 没进原因: ["有线索在验证中"] });
    mocks.中间 = async () => { await raw.entLeadVerify.create({ data: { projectId: q, pending: "市场复核" } }); };
    expect(await 恢复后停用负责人去向(d, 总管.id)).toEqual({ 原: 乙.id, 进了公海: false, 没进原因: ["名下刚有线索进入验证"] });
    expect((await 态(c)).池 || (await 态(d)).池).toBe(false);
  });

  it("三态夜扫自动进公海：收之前刚转走的跳过，别的照收，不留半截", async () => {
    await 补内贸线();
    const 天 = 86400_000, 现在 = new Date("2010-06-01T00:10:00+08:00"), 起 = beijingDay(new Date(现在.getTime() - 210 * 天));
    vi.useFakeTimers({ toFake: ["Date"], now: 现在 }); // 固定时钟：转让留痕也记在这一天
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 起 }, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    const a = await 客户(乙.id, "照收的"), c = await 客户(乙.id, "转走的");
    await 项目(乙.id, a, "线索甲");
    await 项目(乙.id, c, "线索乙");
    const 早 = new Date(现在.getTime() - 230 * 天);
    await raw.customer.updateMany({ data: { createdAt: 早 } });
    await raw.project.updateMany({ data: { createdAt: 早 } });
    await 三态夜扫(new Date(现在.getTime() - 20 * 天));
    await raw.entCustomerClock.updateMany({ data: { noticeCount: 3, lastNoticeDay: beijingDay(new Date(现在.getTime() - 10 * 天)) } });
    mocks.中间 = async () => { expect(await 以(上级, () => assignSalesOwner([c], 丙.id, null, undefined, { 说明: "测试原因" }))).toMatchObject({ ok: true, updated: 1 }); };
    await 三态夜扫(现在);
    expect(mocks.中间).toBeNull();
    expect(await 态(a)).toMatchObject({ 池: true, 项: [{ 池: true }] });
    expect(await 态(c)).toEqual(归丙没动());
    expect(await raw.customerOwnerLog.count({ where: { customerId: c, kind: "pool-release" } })).toBe(0);
  });
});

describe("框开着时客户已经走了，再点确认（T-0942）", () => {
  it("已转给别人、自己看不到了：不算「已在公海」，回执里没有新负责人；确已被放进公海的仍算「已在公海」", async () => {
    const 转走 = await 客户(乙.id, "转走客户"), 进了 = await 客户(乙.id, "进了客户");
    const 选 = await 原因();
    await raw.customer.update({ where: { id: 转走 }, data: { salesOwnerId: 丁.id } });
    忘掉企业版范围();
    const r = await 以(乙, () => 放进公海([转走], 选));
    expect(r).toMatchObject({ ok: true, updated: 0, unchanged: 0 });
    expect(JSON.stringify(r)).not.toContain(丁.name);
    expect(await 以(乙, () => 放进公海([进了], 选))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(乙, () => 放进公海([进了], 选))).toMatchObject({ ok: true, updated: 0, unchanged: 1 });
  });
});
