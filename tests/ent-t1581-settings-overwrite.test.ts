/**
 * 两个人各开一页改组织规则，后存的不把先存的盖掉（T-1581）：按打开时看到的那份逐格合；同一格改得不同整笔不存。不依赖日期
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 改组织规则, 预览超时回收 } from "@/actions/project-rule-actions";
import { 读组织规则 } from "@/lib/project-core/org-rules-store";
import { 算组织规则 } from "@/lib/project/org-rules-merge";
import { 规整组织规则 } from "@/lib/project-core/org-rules";
import { 企业版字典 } from "@/lib/project-core/stage-dict";

let 甲: string, 乙: string;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  甲 = (await prisma.user.create({ data: { email: "a1", name: "周宁", title: "", role: "ADMIN", password: "x" } })).id;
  乙 = (await prisma.user.create({ data: { email: "a2", name: "陈禾", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 甲, bizRole: "director" } });
  mocks.user = { ...mocks.user, id: 甲 };
  expect(await 改组织规则({
    公海: { 默认上限: 10, 每人上限: { [甲]: 5 } },
    超时回收: { 节点天数: { 潜客培育: 7, 线索验证: 5 }, 外贸节点天数: { 潜客培育: 14 } },
    节点推进: { 必填: { 潜客培育: ["来源"] } },
  })).toMatchObject({ ok: true });
});
afterEach(() => { vi.unstubAllEnvs(); });

const 天 = async () => (await 读组织规则()).超时回收;

describe("节点天数", () => {
  const 看 = { 节点天数: { 潜客培育: 7, 线索验证: 5 }, 外贸节点天数: { 潜客培育: 14 } };
  const 存 = (内: Record<string, number | null>, 外: Record<string, number | null> = 看.外贸节点天数) => 改组织规则({ 超时回收: { 节点天数: 内, 外贸节点天数: 外 } }, 看);

  it("各改各的节点：两处都在，回来的是合出来那份", async () => {
    expect(await 存({ 潜客培育: 3, 线索验证: 5 })).toMatchObject({ ok: true });
    expect(await 存({ 潜客培育: 7, 线索验证: null }, { 潜客培育: 20 })).toMatchObject({ ok: true, 表: { 节点天数: { 潜客培育: 3 }, 外贸节点天数: { 潜客培育: 20 } } });
    expect((await 天()).节点天数).toEqual({ 潜客培育: 3 });
  });

  it("同一节点改得不同：后存的整笔不存，话里写哪个节点；先看会收回几个也同样拦", async () => {
    await 存({ 潜客培育: 3, 线索验证: 5 });
    const 错 = { ok: false, error: "「潜客培育」刚被别人改过，没存上。刷新后再改" };
    expect(await 存({ 潜客培育: 4, 线索验证: 9 })).toEqual(错);
    expect(await 预览超时回收({ 超时回收: { 节点天数: { 潜客培育: 4 } } }, 看)).toEqual(错);
    expect((await 天()).节点天数).toEqual({ 潜客培育: 3, 线索验证: 5 });
    await 存(看.节点天数, { 潜客培育: 21 });
    expect(await 存(看.节点天数, { 潜客培育: 22 })).toMatchObject({ error: "外贸「潜客培育」刚被别人改过，没存上。刷新后再改" });
  });

  it("同一节点改得一样：存成", async () => {
    await 存({ 潜客培育: 3, 线索验证: 5 });
    expect(await 存({ 潜客培育: 3, 线索验证: 6 })).toMatchObject({ ok: true });
    expect((await 天()).节点天数).toEqual({ 潜客培育: 3, 线索验证: 6 });
  });

  it("没交看到的：照旧整份替换，返回不多带东西", async () => {
    await 存({ 潜客培育: 3, 线索验证: 5 });
    expect(await 改组织规则({ 超时回收: { 节点天数: { 线索验证: 8 } } })).toEqual({ ok: true, 收回: 0 });
    expect((await 天()).节点天数).toEqual({ 线索验证: 8 });
  });

  it("只能改自己几个节点的人：别人的改动不算成 TA 的，自己越权照旧拦", () => {
    const 现在 = 规整组织规则({ 超时回收: { 开: true, 节点天数: { 潜客培育: 7, 线索验证: 9 } } }, 企业版字典);
    const 看的 = { 节点天数: { 潜客培育: 7, 线索验证: 5 } };
    const 算 = (节点天数: Record<string, number>) => 算组织规则(现在, { 超时回收: { 节点天数 } }, 看的, ["潜客培育"]);
    expect(算({ 潜客培育: 3, 线索验证: 5 })).toMatchObject({ 新: { 超时回收: { 节点天数: { 潜客培育: 3, 线索验证: 9 } } } });
    expect(算({ 潜客培育: 3, 线索验证: 6 })).toMatchObject({ error: expect.stringContaining("「线索验证」由总管理员改") });
  });
});

describe("持有上限", () => {
  it("一个改默认、一个改某人：都在；同一个人改得不同写名字；默认改得不同也拒", async () => {
    const 看 = { 每人上限: { [甲]: 5 } };
    expect(await 改组织规则({ 公海: { 默认上限: 20, 每人上限: { [甲]: 5 } } }, { ...看, 默认上限: 10 })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 公海: { 每人上限: { [甲]: 5, [乙]: 0 } } }, 看)).toMatchObject({ ok: true, 表: { 默认上限: 20 } });
    expect((await 读组织规则()).公海).toMatchObject({ 默认上限: 20, 每人上限: { [甲]: 5, [乙]: 0 } });
    expect(await 改组织规则({ 公海: { 每人上限: { [甲]: 5, [乙]: 3 } } }, 看)).toMatchObject({ ok: false, error: "「陈禾」刚被别人改过，没存上。刷新后再改" });
    expect(await 改组织规则({ 公海: { 默认上限: 30 } }, { 默认上限: 10 })).toMatchObject({ ok: false, error: "「默认每人最多几个」刚被别人改过，没存上。刷新后再改" });
  });
});

describe("必填", () => {
  it("各改各的节点都在；同时存也不丢", async () => {
    const 看 = (await 读组织规则()).节点推进.必填;
    const 项 = 看.潜客培育 ?? [];
    const rs = await Promise.all([
      改组织规则({ 节点推进: { 必填: { ...看, 线索验证: ["来源"] } } }, { 必填: 看 }),
      改组织规则({ 节点推进: { 必填: { ...看, 潜客培育: [] } } }, { 必填: 看 }),
    ]);
    expect(rs.map((r) => r.ok)).toEqual([true, true]);
    expect(项.length).toBe(1);
    expect((await 读组织规则()).节点推进.必填).toEqual({ 线索验证: ["来源"] });
  });
});

describe("阶段规则：结束状态叫法、字数上限（T-1591）", () => {
  const 叫 = (线索: [string | null, string | null], 商机: [string | null, string | null]) => ({ 阶段: { 出口叫法: { 线索, 商机 } } });
  const 现 = async () => (await 读组织规则()).阶段;

  it("各改各的叫法都在，前后空格去掉后回给页面；清空那格不带走别人的；同一格改得不同写哪一格", async () => {
    const 看 = { 出口叫法: {} };
    expect(await 改组织规则(叫([null, null], ["签了", null]), 看)).toMatchObject({ ok: true });
    expect(await 改组织规则(叫(["转出去了 ", null], [null, null]), 看)).toMatchObject({ ok: true, 表: { 出口叫法: { "线索·0": "转出去了", "商机·0": "签了" } } });
    expect((await 现()).出口叫法).toEqual({ 线索: ["转出去了", null], 商机: ["签了", null] });
    expect(await 改组织规则(叫([null, null], ["签下了", null]), 看)).toEqual({ ok: false, error: "「商机阶段走成的叫法」刚被别人改过，没存上。刷新后再改" });
    const 新看 = { 出口叫法: { "线索·0": "转出去了", "商机·0": "签了" } };
    expect(await 改组织规则(叫([null, null], ["签了", null]), 新看)).toMatchObject({ ok: true });
    expect((await 现()).出口叫法).toEqual({ 商机: ["签了", null] });
  });

  it("两人把同一阶段的两个叫法改成一样的字：后存的照旧被拦", async () => {
    await 改组织规则(叫(["完了", null], [null, null]), { 出口叫法: {} });
    expect(await 改组织规则(叫([null, "完了"], [null, null]), { 出口叫法: {} })).toMatchObject({ ok: false, error: expect.stringContaining("不能叫一样的名字") });
  });

  it("两个字数上限各改各的都在；同一个改得不同就拒；没交看到的照旧整份替换", async () => {
    const 看 = { 培育计划上限: null, 无效原因上限: null };
    expect(await 改组织规则({ 阶段: { 培育计划上限: 50, 无效原因上限: null } }, 看)).toMatchObject({ ok: true });
    expect(await 改组织规则({ 阶段: { 培育计划上限: null, 无效原因上限: 30 } }, 看)).toMatchObject({ ok: true, 表: { 培育计划上限: 50, 无效原因上限: 30 } });
    expect(await 改组织规则({ 阶段: { 培育计划上限: 60, 无效原因上限: null } }, 看)).toEqual({ ok: false, error: "「培育计划」的字数上限刚被别人改过，没存上。刷新后再改" });
    expect(await 改组织规则({ 阶段: { 培育计划上限: null, 无效原因上限: 20 } })).toMatchObject({ ok: true });
    expect(await 现()).toMatchObject({ 培育计划上限: null, 无效原因上限: 20 });
  });

  it("叫法形状不对：交了看到的也照旧报错，不写坏", async () => {
    expect(await 改组织规则({ 阶段: { 出口叫法: { 线索: ["只一个"] } } } as never, { 出口叫法: {} })).toMatchObject({ ok: false });
    expect((await 现()).出口叫法).toEqual({});
  });
});
