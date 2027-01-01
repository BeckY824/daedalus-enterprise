/**
 * E-612（E-984 起默认不限，本文件把设置 ent.releaseCapPerDay 设 20 验证可回退的限额路径）：放回公海单人单日 20 条上限。第 20 条直接放、第 21 条起挂「待直属上级审批」（线索仍在他名下、不在公海），
 * 上级批了才进公海、驳回线索留在他名下；北京自然日；批量跨界拆开；直属上级没有 / 离职 → 总管理；系统管理员不受限；
 * 超时自动收回、向导「公海捞取」不算；撤销放进公海不占额度；通知与去重。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { readFileSync } from "node:fs";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 种消息, 读了 } from "./helpers/notice-wiring";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 每日上限设置键 } from "@/lib/enterprise/release-cap";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 撤销公海, 退回原因选项, 批准放回, 驳回放回, 放回额度预告 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海 } from "@/app/(app)/projects/actions";
import { 放回公海 } from "@/lib/flows/release-to-pool";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 持有数 } from "@/lib/biz-core/holding-cap";
import { 待我批的放回 } from "@/lib/enterprise/release-cap"; import { 待审批的项目ids } from "@/lib/biz-core/release-cap-pending";
import { 权限组织 } from "@/lib/biz-core/org";
import { beijingDay } from "@/lib/business-clock";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 总管二: 人;
let 上级: 人;
let 上上级: 人;
let 乙: 人;
let 丙: 人;
let 无上级: 人;

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { 当(u); return 以谁的身份(u.id, fn); };
let 序号 = 0;
const 客户 = async (ownerId: string, name: string) => (await raw.customer.create({ data: { name, phone: "", salesOwnerId: ownerId, contacts: { create: { name: `${name}联系人`, phone: `139${String(10000000 + ++序号)}`, isPrimary: true } } } })).id;
const 项目 = async (ownerId: string, customerId: string, name: string) => (await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId } })).id;
const 多个客户 = async (ownerId: string, n: number) => { const ids: string[] = []; for (let i = 0; i < n; i++) ids.push(await 客户(ownerId, `限额客户${序号}-${i}`)); return ids; };
const 通知of = async (u: 人) => {
  await 等通知推完();
  return raw.entNotice.findMany({ where: { userId: u.id, kind: "放回审批" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, link: true, dedupeKey: true } });
};
const 原因 = async () => (await 退回原因选项())[0];
const 今日 = () => beijingDay(new Date());
/** 把这位今天已放回的条数垫到 n（直接写台账，省得真放 20 次） */
const 垫 = async (u: 人, n: number, day = 今日()) => {
  await raw.entReleaseCap.createMany({ data: Array.from({ length: n }, (_, i) => ({ userId: u.id, day, kind: "customer", targetId: `垫-${u.id}-${day}-${i}`, status: "已放回" })) });
};
const 在公海 = async (id: string) => !!(await raw.customerPool.findUnique({ where: { customerId: id } }));
const 负责人 = async (id: string) => (await raw.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }))!.salesOwnerId;

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  总管二 = await 造人("dir2@x", "总管乙", "ADMIN", "director");
  上上级 = await 造人("mgr0@x", "上上级", "MANAGER", "sales_mgr");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr", 上上级.id);
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  无上级 = await 造人("solo@x", "销售独", "SALES", "sales");
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  await setSetting(每日上限设置键, 20); // E-984：默认不限；本文件测「把上限设回 20」时的旧规则（可回退路径）
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("E-612 客户放回：第 20 条直接放、第 21 条挂审批", () => {
  it("逐条放：前 20 条进公海，第 21 条挂待审批（线索仍在他名下、不在公海），上级收到通知", async () => {
    const ids = await 多个客户(乙.id, 21);
    const 原 = await 原因();
    for (let i = 0; i < 20; i++) expect(await 以(乙, async () => 放进公海([ids[i]], 原))).toMatchObject({ ok: true, updated: 1 });
    const r = await 以(乙, async () => 放进公海([ids[20]], 原));
    expect(r).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
    expect(await 在公海(ids[20])).toBe(false);
    expect(await 负责人(ids[20])).toBe(乙.id);
    const 行 = await raw.entReleaseCap.findMany({ where: { userId: 乙.id, status: "待审批" } });
    expect(行).toHaveLength(1);
    expect(行[0]).toMatchObject({ kind: "customer", targetId: ids[20], approverId: 上级.id, day: 今日() });
    const 收 = await 通知of(上级);
    expect(收).toHaveLength(1);
    expect(收[0].title).toContain("销售乙");
    expect(收[0].link).toBe("/pool/approvals");
    expect(await 通知of(上上级)).toHaveLength(0);
  });

  it("第 20 条是边界：已放 19 条再放 1 条直接进，再放 1 条才挂", async () => {
    await 垫(乙, 19);
    const [a, b] = await 多个客户(乙.id, 2);
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(乙, async () => 放进公海([b], await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
  });

  it("批量一次跨过 20：前面的照常进公海、超出的挂审批，回 N 条已放回、M 条待审批；通知合成一条", async () => {
    await 垫(乙, 18);
    const ids = await 多个客户(乙.id, 5);
    const r = await 以(乙, async () => 放进公海(ids, await 原因()));
    expect(r).toMatchObject({ ok: true, updated: 2, 待审批: 3 });
    for (const id of ids.slice(0, 2)) expect(await 在公海(id)).toBe(true);
    for (const id of ids.slice(2)) { expect(await 在公海(id)).toBe(false); expect(await 负责人(id)).toBe(乙.id); }
    const 收 = await 通知of(上级);
    expect(收).toHaveLength(1);
    expect(收[0].title).toContain("3 条");
  });

  it("同一条已经在待审批，再放不重复挂、也不占额度", async () => {
    await 垫(乙, 20);
    const [a] = await 多个客户(乙.id, 1);
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
    expect(await raw.entReleaseCap.count({ where: { targetId: a, status: "待审批" } })).toBe(1);
    expect(await 通知of(上级)).toHaveLength(1);
  });

  it("系统管理员不受限：一次放 25 条全进公海、不记台账", async () => {
    const ids = await 多个客户(乙.id, 25);
    const r = await 以(总管, async () => 放进公海(ids, await 原因()));
    expect(r).toMatchObject({ ok: true, updated: 25 });
    expect(r.ok && r.待审批).toBeFalsy();
    expect(await raw.entReleaseCap.count()).toBe(0);
  });

  it("销售管理自己放回也适用：第 21 条交他自己的直属上级", async () => {
    await 垫(上级, 20);
    const [a] = await 多个客户(上级.id, 1);
    expect(await 以(上级, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
    expect((await raw.entReleaseCap.findFirst({ where: { targetId: a } }))!.approverId).toBe(上上级.id);
  });

  it("撤销放进公海不占额度：撤回的那条台账作废，再放照样直接进", async () => {
    await 垫(乙, 19);
    const [a, b] = await 多个客户(乙.id, 2);
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    expect(await 以(乙, () => 撤销公海("放进", [{ id: a, 值: "" }]))).toMatchObject({ ok: true, updated: 1 });
    expect((await raw.entReleaseCap.findFirst({ where: { targetId: a } }))!.status).toBe("已作废");
    expect(await 以(乙, async () => 放进公海([b], await 原因()))).toMatchObject({ ok: true, updated: 1 });
  });

  it("预告：已放 18 条、这次放 5 条，会挂起 3 条；系统管理员预告 0", async () => {
    await 垫(乙, 18);
    expect(await 以(乙, () => 放回额度预告(5))).toMatchObject({ 已用: 18, 会挂起: 3, 审批人: "上级某" });
    expect(await 以(总管, () => 放回额度预告(50))).toMatchObject({ 会挂起: 0 });
  });
});

describe("E-612 北京日界", () => {
  it("北京 23:59 还是当天、满 20 条会挂；过北京 0 点算新一天、额度清零", async () => {
    await 垫(乙, 20, "2026-12-01");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T15:59:00Z")); // 北京 12-01 23:59
    const [a, b] = await 多个客户(乙.id, 2);
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
    vi.setSystemTime(new Date("2026-12-01T16:00:30Z")); // 北京 12-02 00:00:30
    expect(await 以(乙, async () => 放进公海([b], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    expect((await raw.entReleaseCap.findFirst({ where: { targetId: b } }))!.day).toBe("2026-12-02");
  });

  it("前一天放满 20 条，今天不受影响", async () => {
    await 垫(乙, 20, "2026-11-30");
    const [a] = await 多个客户(乙.id, 1);
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, updated: 1 });
  });
});

describe("E-612 上级批准 / 驳回", () => {
  async function 挂一条() {
    await 垫(乙, 20);
    const [a] = await 多个客户(乙.id, 1);
    await 以(乙, async () => 放进公海([a], await 原因()));
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: a, status: "待审批" } }))!;
    return { a, 行 };
  }

  it("直属上级批准：客户进公海、台账已批准，申请人收到「已获批准」，列表里不再有", async () => {
    const { a, 行 } = await 挂一条();
    const org = (await 权限组织())!;
    expect(await 以(上级, () => 待我批的放回({ id: 上级.id }, org))).toHaveLength(1);
    const r = await 以(上级, () => 批准放回([行.id]));
    expect(r).toMatchObject({ ok: true, 批了: 1 });
    expect(await 在公海(a)).toBe(true);
    expect((await raw.entReleaseCap.findUnique({ where: { id: 行.id } }))!.status).toBe("已批准");
    const 乙收 = await 通知of(乙);
    expect(乙收.map((n) => n.title).join()).toContain("已获批准");
    // 批过的不能再批
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: false });
  });

  it("等批期间那一项退回原因被停用：提交时核过了，照样批得过去", async () => {
    const { a, 行 } = await 挂一条();
    await raw.entDictItem.updateMany({ where: { kind: "recycle", name: await 原因() }, data: { active: false } });
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
    expect(await 在公海(a)).toBe(true);
  });
  it("驳回要理由：不写不行；驳回后线索留在他名下、申请人收到理由；批准过的不能再驳回", async () => {
    const { a, 行 } = await 挂一条();
    const 键 = [`release-cap:${行.id}`, "release-cap:别的单"];
    await 种消息(上级.id, ...键);
    expect(await 以(上级, () => 驳回放回([行.id], "  "))).toMatchObject({ ok: false });
    expect(await 读了(...键)).toEqual([false, false]);
    expect(await 以(上级, () => 驳回放回([行.id], "还在跟，不放"))).toMatchObject({ ok: true });
    expect(await 读了(...键)).toEqual([true, false]);
    expect(await 在公海(a)).toBe(false);
    expect(await 负责人(a)).toBe(乙.id);
    const 行2 = (await raw.entReleaseCap.findUnique({ where: { id: 行.id } }))!;
    expect(行2).toMatchObject({ status: "已驳回", note: "还在跟，不放", decidedById: 上级.id });
    const 乙收 = await 通知of(乙);
    expect(乙收.some((n) => n.title.includes("没有批准") && n.body.includes("还在跟，不放"))).toBe(true);
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: false });
  });

  it("驳回的不占额度：驳回后今天还能再放", async () => {
    const { 行 } = await 挂一条();
    await 以(上级, () => 驳回放回([行.id], "不放"));
    // 垫的 20 条仍占着，但那条被驳回的不算：再放仍然挂（20 条已满），把垫的清掉一条验证被驳的不计
    await raw.entReleaseCap.deleteMany({ where: { targetId: `垫-${乙.id}-${今日()}-0` } });
    const [b] = await 多个客户(乙.id, 1);
    expect(await 以(乙, async () => 放进公海([b], await 原因()))).toMatchObject({ ok: true, updated: 1 });
  });

  it("不相干的人（同级销售、非审批人的管理）批不了、也看不到", async () => {
    const { 行 } = await 挂一条();
    expect(await 以(丙, () => 批准放回([行.id]))).toMatchObject({ ok: false });
    expect(await 以(上上级, () => 批准放回([行.id]))).toMatchObject({ ok: false });
    expect(await 以(乙, () => 批准放回([行.id]))).toMatchObject({ ok: false });
    const org = (await 权限组织())!;
    expect(await 以(丙, () => 待我批的放回({ id: 丙.id }, org))).toHaveLength(0);
  });

  it("系统管理员能批任何一条；整批批：一次批多条", async () => {
    await 垫(乙, 20);
    const ids = await 多个客户(乙.id, 3);
    await 以(乙, async () => 放进公海(ids, await 原因()));
    const 行们 = await raw.entReleaseCap.findMany({ where: { status: "待审批" } });
    expect(行们).toHaveLength(3);
    const r = await 以(总管, () => 批准放回(行们.map((x) => x.id)));
    expect(r).toMatchObject({ ok: true, 批了: 3 });
    for (const id of ids) expect(await 在公海(id)).toBe(true);
    // 3 条合一条通知
    expect((await 通知of(乙)).filter((n) => n.title.includes("3 条"))).toHaveLength(1);
  });

  it("批准时线索已不在他名下（被转走）：不放，标已作废并说明原因", async () => {
    const { a, 行 } = await 挂一条();
    await raw.customer.update({ where: { id: a }, data: { salesOwnerId: 丙.id } });
    忘掉企业版范围();
    const r = await 以(上级, () => 批准放回([行.id]));
    expect(r).toMatchObject({ ok: true, 批了: 0 });
    expect(r.ok && r.没成).toHaveLength(1);
    expect(await 在公海(a)).toBe(false);
    expect((await raw.entReleaseCap.findUnique({ where: { id: 行.id } }))!.status).toBe("已作废");
  });
});

describe("E-612 审批人：没有直属上级或已离职交给总管理", () => {
  it("没设直属上级：通知所有在岗总管理，任一总管理能批", async () => {
    await 垫(无上级, 20);
    const [a] = await 多个客户(无上级.id, 1);
    expect(await 以(无上级, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, 待审批: 1 });
    expect((await raw.entReleaseCap.findFirst({ where: { targetId: a } }))!.approverId).toBeNull();
    expect(await 通知of(总管)).toHaveLength(1);
    expect(await 通知of(总管二)).toHaveLength(1);
    expect(await 通知of(上级)).toHaveLength(0);
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: a } }))!;
    expect(await 以(总管二, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
  });

  it("直属上级已离职（停用）：交给总管理，上级本人批不了", async () => {
    await raw.user.update({ where: { id: 上级.id }, data: { active: false } });
    忘掉企业版范围();
    await 垫(乙, 20);
    const [a] = await 多个客户(乙.id, 1);
    expect(await 以(乙, async () => 放进公海([a], await 原因()))).toMatchObject({ ok: true, 待审批: 1 });
    expect(await 通知of(总管)).toHaveLength(1);
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: a } }))!;
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: false });
    expect(await 以(总管, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
  });

  it("上级批之前已停用：存的审批人不在岗时总管理接手能批", async () => {
    await 垫(乙, 20);
    const [a] = await 多个客户(乙.id, 1);
    await 以(乙, async () => 放进公海([a], await 原因()));
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: a } }))!;
    await raw.user.update({ where: { id: 上级.id }, data: { active: false } });
    忘掉企业版范围();
    expect(await 以(总管二, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
  });
});

describe("E-612 项目放回", () => {
  it("第 21 条项目挂审批：项目仍在他名下、不在公海；上级批了才进公海", async () => {
    await 垫(乙, 20);
    const c = await 客户(乙.id, "项目客户");
    const p = await 项目(乙.id, c, "限额项目");
    const r = await 以(乙, () => 放回项目公海(p));
    expect(r).toMatchObject({ ok: false, 待审批: true });
    expect((await raw.project.findUnique({ where: { id: p } }))!).toMatchObject({ ownerId: 乙.id, pooledAt: null });
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: p, status: "待审批" } }))!;
    expect(行).toMatchObject({ kind: "project", approverId: 上级.id });
    expect(await 通知of(上级)).toHaveLength(1);
    expect(await 以(上级, () => 批准放回([行.id]))).toMatchObject({ ok: true, 批了: 1 });
    expect((await raw.project.findUnique({ where: { id: p } }))!.pooledAt).not.toBeNull();
  });

  it("项目驳回：留在他名下", async () => {
    await 垫(乙, 20);
    const c = await 客户(乙.id, "项目客户二");
    const p = await 项目(乙.id, c, "限额项目二");
    await 以(乙, () => 放回项目公海(p));
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: p } }))!;
    await 以(上级, () => 驳回放回([行.id], "不放"));
    expect((await raw.project.findUnique({ where: { id: p } }))!).toMatchObject({ ownerId: 乙.id, pooledAt: null });
  });

  it("没满 20 条：项目照常放回，记一条已放回", async () => {
    const c = await 客户(乙.id, "项目客户三");
    const p = await 项目(乙.id, c, "限额项目三");
    expect(await 以(乙, () => 放回项目公海(p))).toMatchObject({ ok: true });
    expect((await raw.project.findUnique({ where: { id: p } }))!.pooledAt).not.toBeNull();
    expect(await raw.entReleaseCap.count({ where: { userId: 乙.id, kind: "project", status: "已放回" } })).toBe(1);
  });

  it("向导「公海捞取」（分配放行）不是退回，不占也不受额度限制", async () => {
    await 垫(乙, 20);
    const c = await 客户(乙.id, "项目客户四");
    const p = await 项目(乙.id, c, "限额项目四");
    const r = await 以(乙, () => 放回公海(乙, p, null, { 分配放行: true }));
    expect(r).toMatchObject({ ok: true });
    expect("待审批" in r).toBe(false);
    expect(await raw.entReleaseCap.count({ where: { targetId: p } })).toBe(0);
  });
});

describe("E-612 不计入的入口", () => {
  it("超时自动收回、离职停用放进公海不走限额（源码里只有两个人手放回入口占额度）", () => {
    const 读 = (p: string) => readFileSync(p, "utf8");
    expect(读("src/lib/flows/release-to-pool.ts").match(/占额度们\(/g)).toHaveLength(1);
    expect(读("src/app/(app)/customers/pool-actions.ts").match(/占额度们\(/g)).toHaveLength(1);
    const 超时 = 读("src/lib/flows/timeout-reclaim.ts").split("export async function 公海超时收回(")[1].split("\nexport async function ")[0];
    expect(超时).not.toContain("占额度们");
    expect(读("src/lib/enterprise/offboard-move.ts")).not.toContain("release-cap");
    expect(读("src/lib/enterprise/pool-link.ts")).not.toContain("release-cap");
  });

  it("当日用量只数已放回 + 待审批 + 已批准（已驳回、已作废、别人的、别的日子不数）", async () => {
    const 现 = 今日();
    const 加 = (userId: string, status: string, day = 现) => raw.entReleaseCap.create({ data: { userId, day, kind: "customer", targetId: `x-${Math.random()}`, status } });
    for (const s of ["已放回", "待审批", "已批准", "已驳回", "已作废"]) await 加(乙.id, s);
    await 加(丙.id, "已放回");
    await 加(乙.id, "已放回", "2020-01-01");
    expect((await 以(乙, () => 放回额度预告(0))).已用).toBe(3);
  });
});

describe("E-615 待审批期间退出超时计时、不计持有；系统管理员留痕", () => {
  it("待审批的项目 / 待审批客户名下的项目：不计持有；批准进公海或驳回后恢复计数", async () => {
    const c1 = await 客户(乙.id, "持有客户一");
    const c2 = await 客户(乙.id, "持有客户二");
    const p1 = await 项目(乙.id, c1, "持有项目一");
    const p2 = await 项目(乙.id, c2, "持有项目二");
    const 基 = await 持有数(raw, 乙.id);
    expect(基).toBe(2);
    await 垫(乙, 20);
    await 以(乙, async () => 放进公海([c1], await 原因())); // 客户挂审批：名下项目 p1 也退出
    expect(await 待审批的项目ids(raw, 乙.id)).toEqual([p1]);
    expect(await 持有数(raw, 乙.id)).toBe(1);
    await 以(乙, () => 放回项目公海(p2));
    expect(await 持有数(raw, 乙.id)).toBe(0);
    const 行们 = await raw.entReleaseCap.findMany({ where: { status: "待审批" } });
    await 以(上级, () => 驳回放回(行们.map((x) => x.id), "不放"));
    expect(await 持有数(raw, 乙.id)).toBe(2);
    expect(await 待审批的项目ids(raw, 乙.id)).toEqual([]);
  });

  it("驳回后重新计时的起点从台账的驳回时刻读：不改项目的回复时间两格、不动已有的链行（扫描行为见 ent-release-cap20-overdue）", async () => {
    await 垫(乙, 20);
    const c = await 客户(乙.id, "计时客户");
    const p = await 项目(乙.id, c, "计时项目");
    const 旧 = new Date(Date.now() - 5 * 86400_000);
    await raw.project.update({ where: { id: p }, data: { replyStartAt: 旧, replyEndAt: 旧 } });
    await raw.entReplyOverdue.create({ data: { projectId: p, anchorAt: 旧, holderId: 乙.id, since: 旧, overdueAt: 旧 } });
    await 以(乙, () => 放回项目公海(p));
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: p } }))!;
    const 前 = Date.now();
    await 以(上级, () => 驳回放回([行.id], "不放"));
    const { 重计时刻们 } = await import("@/lib/enterprise/release-cap");
    const 重计 = (await 重计时刻们(raw, [{ id: p, customerId: c, ownerId: 乙.id }])).get(p)!;
    expect(重计.getTime()).toBeGreaterThanOrEqual(前 - 1000);
    const 项 = (await raw.project.findUnique({ where: { id: p } }))!;
    expect(项.replyStartAt).toEqual(旧);
    expect(项.replyEndAt).toEqual(旧);
    expect((await raw.entReplyOverdue.findUnique({ where: { projectId: p } }))!.since).toEqual(旧);
  });

  it("待审批的项目只认申请人名下：转给别人的项目、别人名下客户的挂起行不算", async () => {
    const c = await 客户(乙.id, "转手客户");
    const p = await 项目(乙.id, c, "转手项目");
    await raw.entReleaseCap.create({ data: { userId: 乙.id, day: 今日(), kind: "project", targetId: p, status: "待审批" } });
    expect(await 待审批的项目ids(raw, 乙.id)).toEqual([p]);
    await raw.project.update({ where: { id: p }, data: { ownerId: 丙.id } });
    expect(await 待审批的项目ids(raw, 乙.id)).toEqual([]);
    expect(await 待审批的项目ids(raw)).toEqual([]);
    // 客户行：客户转给别人了，名下项目也不算
    const c2 = await 客户(乙.id, "转手客户二");
    const p2 = await 项目(乙.id, c2, "转手项目二");
    await raw.entReleaseCap.create({ data: { userId: 乙.id, day: 今日(), kind: "customer", targetId: c2, status: "待审批" } });
    expect(await 待审批的项目ids(raw, 乙.id)).toEqual([p2]);
    await raw.customer.update({ where: { id: c2 }, data: { salesOwnerId: 丙.id } });
    expect(await 待审批的项目ids(raw, 乙.id)).toEqual([]);
  });

  it("目标离开申请人名下（转走、进公海）：待审批行自动作废，说明「已不在申请人名下」，不算重新计时；上级列表里不再出现", async () => {
    const c = await 客户(乙.id, "离开客户");
    const p = await 项目(乙.id, c, "离开项目");
    const c2 = await 客户(乙.id, "离开客户二");
    await raw.entReleaseCap.createMany({ data: [
      { userId: 乙.id, day: 今日(), kind: "project", targetId: p, status: "待审批", approverId: 上级.id },
      { userId: 乙.id, day: 今日(), kind: "customer", targetId: c2, status: "待审批", approverId: 上级.id },
    ] });
    expect((await 以(上级, async () => 待我批的放回(上级, (await 权限组织())!))).length).toBe(2);
    await raw.project.update({ where: { id: p }, data: { ownerId: 丙.id } });
    await raw.customerPool.create({ data: { customerId: c2, userId: 乙.id, reason: "手动" } });
    expect((await 以(上级, async () => 待我批的放回(上级, (await 权限组织())!))).length).toBe(0);
    const 行们 = await raw.entReleaseCap.findMany({ where: { userId: 乙.id } });
    expect(行们.map((r) => `${r.status}|${r.note}`).sort()).toEqual(["已作废|已不在申请人名下", "已作废|已不在申请人名下"]);
    const { 重计时刻们 } = await import("@/lib/enterprise/release-cap");
    expect((await 重计时刻们(raw, [{ id: p, customerId: c, ownerId: 乙.id }])).size).toBe(0);
  });

  it("撤销放回按那条已放回记录自己的日子作废（昨天放的今天撤也能找到）", async () => {
    const { 作废已放回 } = await import("@/lib/enterprise/release-cap");
    await raw.entReleaseCap.create({ data: { userId: 乙.id, day: "2020-05-05", kind: "customer", targetId: "旧客户", status: "已放回" } });
    expect(await 作废已放回(raw, 乙.id, "customer", ["旧客户"])).toBe(1);
    const 行 = (await raw.entReleaseCap.findFirst({ where: { targetId: "旧客户" } }))!;
    expect(行).toMatchObject({ status: "已作废", note: "撤销放回", day: "2020-05-05" });
  });

  it("批准放回：每条单独兜住，照申请人身份放（以谁的身份），出错只作废这一条并重新计时", () => {
    const 源 = readFileSync("src/app/(app)/customers/pool-actions.ts", "utf8");
    expect(源).toContain("await 放一条(行)");
    expect(源).toContain("退回时出错，没有退回");
    expect(源).toContain("以谁的身份(u.id, () => 放进公海核心(");
    expect(源).toContain("以谁的身份(u.id, () => 放回公海(");
    expect(源).toMatch(/status: "已作废", note: 原因, decidedAt: new Date\(\) \}[\s\S]{0,80}驳回后重新计时\(\[行\]\)/);
  });

  it("待审批的线索不进超时扫描的链（链上的查询排除它）", () => {
    const 源 = readFileSync("src/lib/enterprise/reply-overdue.ts", "utf8");
    expect(源).toContain("待审批的项目ids(prisma)");
    // a5626188：大数组 notIn 改成内存滤（不进 SQL，免得过千超参数），语义同：待审批的不进链；行为断言见 ent-sql-chunk-1203.test.ts 的「待审批的不起链」
    expect(源).toContain(".filter((p) => !待审批挂.has(p.id))");
    expect(源).not.toContain("id: { notIn: 待审批们 }");
    expect(readFileSync("src/lib/flows/timeout-reclaim.ts", "utf8")).toContain("待审批放回的线索退出超时回收");
  });

  it("系统管理员放回（批量一条带条数和 ids、项目一条）都写「管理员放回公海」日志，普通销售不写", async () => {
    const ids = await 多个客户(乙.id, 3);
    await 以(总管, async () => 放进公海(ids, await 原因()));
    const c = await 客户(乙.id, "管理员项目客户");
    const p = await 项目(乙.id, c, "管理员项目");
    await 以(总管, () => 放回项目公海(p));
    const 日志 = await raw.auditLog.findMany({ where: { action: "admin-release" }, orderBy: { at: "asc" } });
    expect(日志).toHaveLength(2);
    expect(JSON.parse(日志[0].detail!)).toMatchObject({ 条数: 3, ids: expect.arrayContaining(ids) });
    expect(日志[0].userId).toBe(总管.id);
    expect(JSON.parse(日志[1].detail!)).toMatchObject({ 条数: 1 });
    const [x] = await 多个客户(丙.id, 1);
    await 以(丙, async () => 放进公海([x], await 原因()));
    expect(await raw.auditLog.count({ where: { action: "admin-release" } })).toBe(2);
  });
});
