/**
 * T-0945 上级代下属退回公海、超出每日上限要审批的：申请人是上级，不能拿他和现负责人比，不然下一分钟的清理就把申请作废了。
 * 比的是提交那一刻的负责人（挂起时存进 opts.原负责人）；真走 代退 → 清理 → 驳回 / 批准，开着「按组织看客户」。
 */
import { 填冷却天数, 操作步骤表 } from "@/lib/agent/howto";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "boss@local", role: "ADMIN", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 放进公海, 退回原因选项, 批准放回, 驳回放回, 放回额度预告 } from "@/app/(app)/customers/pool-actions";
import { 放回项目公海, 项目放回额度预告 } from "@/app/(app)/projects/actions";
import { 待审批话, 待审批另, 预告话, 领不回话, 项目退回说明, 线索退回后果, 领回话 } from "@/lib/enterprise/release-cap-words";
import { saveBusiness, getBusiness } from "@/lib/business";
import { 每日上限设置键, 今日已用, 清理离开名下的待审批, 待审批的项目ids, 待审批的客户ids, 重计时刻们, 待我批的放回 } from "@/lib/enterprise/release-cap";
import { 权限组织 } from "@/lib/enterprise/org";

type 人 = { id: string; name: string; role: string };
let 总管: 人;
let 上级: 人;
let 上上级: 人;
let 乙: 人;
let 丙: 人;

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
/** 这位收到的、和放回有关的通知（申请 / 审批结果 / 被代放回） */
const 通知of = async (u: 人) => {
  await 等通知推完();
  return (await raw.entNotice.findMany({ where: { userId: u.id, kind: { in: ["放回审批", "回收"] } }, orderBy: { createdAt: "asc" }, select: { title: true, body: true } })).map((n) => `${n.title}｜${n.body}`);
};
const 原因 = async () => (await 退回原因选项())[0];
const 在公海 = async (id: string) => !!(await raw.customerPool.findUnique({ where: { customerId: id } }));
const 负责人 = async (id: string) => (await raw.customer.findUnique({ where: { id }, select: { salesOwnerId: true } }))!.salesOwnerId;
const 转给 = async (kind: "customer" | "project", id: string, 谁: 人) => {
  if (kind === "customer") await raw.customer.update({ where: { id }, data: { salesOwnerId: 谁.id } });
  else await raw.project.update({ where: { id }, data: { ownerId: 谁.id } });
  忘掉企业版范围();
};
const 行of = (targetId: string) => raw.entReleaseCap.findFirstOrThrow({ where: { targetId }, orderBy: { createdAt: "desc" } });
const 清 = async (id: string) => { await 清理离开名下的待审批(); const r = await raw.entReleaseCap.findUniqueOrThrow({ where: { id } }); return `${r.status}|${r.note ?? ""}`; };
const 设上限 = async (n: number) => { await setSetting(每日上限设置键, n); invalidateSettingsCache(); };
/** 真走一遍退回：上限 1，先退一位自己的把额度用完，再退 目标，挂成待审批 */
async function 挂(谁: 人, kind: "customer" | "project", id: string) {
  await 设上限(1);
  const 垫 = await 客户(谁.id, "垫额度");
  expect(await 以(谁, async () => 放进公海([垫], await 原因()))).toMatchObject({ ok: true, updated: 1 });
  if (kind === "customer") expect(await 以(谁, async () => 放进公海([id], await 原因()))).toMatchObject({ ok: true, updated: 0, 待审批: 1 });
  else expect(await 以(谁, async () => 放回项目公海(id, await 原因()))).toMatchObject({ ok: false, 待审批: true });
  const 行 = await 行of(id);
  expect(行).toMatchObject({ userId: 谁.id, status: "待审批" });
  await raw.entNotice.deleteMany();
  return 行.id;
}
const 备 = async (kind: "customer" | "project", 主: 人 = 乙) => {
  const c = await 客户(主.id, "代退的客户");
  return kind === "customer" ? c : 项目(主.id, c, "代退的项目");
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  总管 = await 造人("dir@x", "总管某", "ADMIN", "director");
  上上级 = await 造人("mgr0@x", "上上级", "MANAGER", "sales_mgr");
  上级 = await 造人("mgr@x", "上级某", "MANAGER", "sales_mgr", 上上级.id);
  乙 = await 造人("yi@x", "销售乙", "SALES", "sales", 上级.id);
  丙 = await 造人("bing@x", "销售丙", "SALES", "sales", 上级.id);
  await raw.user.create({ data: { email: "no-owner@placeholder.local", name: "无负责人", role: "SALES", password: "x", active: false } });
  当(总管);
  await saveBusiness({ ...(await getBusiness()), projectMode: true });
  await raw.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: JSON.stringify(true) }, create: { key: 规则.按组织看客户.key, value: JSON.stringify(true) } });
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe.each(["customer", "project"] as const)("T-0945 上级代退挂审批（%s）", (kind) => {
  const 没动 = async (id: string, 主: 人) => {
    if (kind === "customer") { expect(await 在公海(id)).toBe(false); expect(await 负责人(id)).toBe(主.id); }
    else expect(await raw.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ ownerId: 主.id, pooledAt: null });
  };

  it("清理不作废，审批人看得到；驳回后上级和原负责人各收到一条，额度算在上级头上", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    expect(await 清(号)).toBe("待审批|");
    expect((await 以(上上级, async () => 待我批的放回(上上级, (await 权限组织())!))).map((r) => r.id)).toEqual([号]);
    expect([await 今日已用(raw, 上级.id), await 今日已用(raw, 乙.id)]).toEqual([2, 0]);
    expect(await 以(上上级, () => 驳回放回([号], "再跟跟"))).toMatchObject({ ok: true });
    await 没动(id, 乙);
    expect(await 通知of(上级)).toEqual(["你的 1 条退回公海申请没有批准｜上上级 驳回了：再跟跟。这些线索没有放进公海，仍由其他同事负责。"]);
    expect(await 通知of(乙)).toEqual([`上级某 替你申请的 1 条退回公海申请未获批准｜上上级 驳回了：再跟跟。线索仍在你名下：${kind === "customer" ? "代退的客户" : "代退的项目"}，请继续跟进。`]);
  });

  it("清理后批准：进公海，上级收到已批准，原负责人收到被放回", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    expect(await 清(号)).toBe("待审批|");
    expect(await 以(上上级, () => 批准放回([号]))).toMatchObject({ ok: true, 批了: 1, 没成: [] });
    if (kind === "customer") expect(await 在公海(id)).toBe(true);
    else expect((await raw.project.findUniqueOrThrow({ where: { id } })).pooledAt).not.toBeNull();
    expect(await 通知of(上级)).toEqual([expect.stringMatching(/^你的 1 条退回公海申请已获批准｜上上级 批准了，已放进公海：.+。$/)]);
    const 收 = await 通知of(乙);
    expect(收).toHaveLength(1);
    expect(收[0]).toContain(kind === "customer" ? "上级某 把你名下的客户退回了公海" : "上级某 把你名下的项目退回了线索公海");
  });

  it("提交后转给上级的另一位下属：清理作废，说明写原负责人", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    await 转给(kind, id, 丙);
    expect(await 清(号)).toBe("已作废|已不在原负责人名下");
  });

  it("没等清理就批准，客户已转给另一位下属：不放，不退掉别人的", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    await 转给(kind, id, 丙);
    expect(await 以(上上级, () => 批准放回([号]))).toMatchObject({ ok: true, 批了: 0, 没成: [{ id: 号, 原因: "已不在原负责人名下" }] });
    await 没动(id, 丙);
    expect((await 行of(id)).note).toBe("已不在原负责人名下");
    expect(await 通知of(上级)).toEqual([`你的一条退回公海没有退成｜上上级 批准了，但没能退回：${kind === "customer" ? "这位客户" : "这个项目"}已经换了负责人或已在公海，没有退回。`]);
    expect([await 通知of(乙), await 通知of(丙)]).toEqual([[], []]);
  });

  it("批准时申请人已经不是他的上级：不放", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    await raw.entMember.update({ where: { userId: 乙.id }, data: { managerId: 上上级.id } });
    忘掉企业版范围();
    expect(await 以(上上级, () => 批准放回([号]))).toMatchObject({ ok: true, 批了: 0 });
    await 没动(id, 乙);
  });

  it("上级自己的申请，提交后转给了下属：照旧作废、原话不变；没等清理就批准也不放", async () => {
    const id = await 备(kind, 上级), id2 = await 备(kind, 上级);
    const 号 = await 挂(上级, kind, id);
    await 转给(kind, id, 乙);
    expect(await 清(号)).toBe("已作废|已不在申请人名下");
    const 号2 = await 挂二(id2);
    await 转给(kind, id2, 乙);
    expect(await 以(上上级, () => 批准放回([号2]))).toMatchObject({ ok: true, 批了: 0 });
    await 没动(id2, 乙);
  });
  const 挂二 = async (id: string) => {
    const r = await 以(上级, async () => (kind === "customer" ? 放进公海([id], await 原因()) : 放回项目公海(id, await 原因())));
    expect(r).toMatchObject(kind === "customer" ? { ok: true, 待审批: 1 } : { ok: false, 待审批: true });
    return (await 行of(id)).id;
  };

  it("旧行没存原负责人：申请人还能代退现负责人的留着，管不着了的作废", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    await raw.entReleaseCap.update({ where: { id: 号 }, data: { opts: null } });
    expect(await 清(号)).toBe("待审批|");
    await 转给(kind, id, 上上级);
    expect(await 清(号)).toBe("已作废|已不在申请人名下");
  });

  it("已进公海：作废", async () => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    if (kind === "customer") await raw.customerPool.create({ data: { customerId: id, userId: 上级.id, reason: "手动" } });
    else await raw.project.update({ where: { id }, data: { pooledAt: new Date(0) } });
    expect(await 清(号)).toBe("已作废|已不在原负责人名下");
  });
});

describe("T-0945 计时与上限关着", () => {
  it("代退待审批期间也退出计时，驳回后按原负责人重新计时", async () => {
    const c = await 客户(乙.id, "计时客户");
    const p = await 项目(乙.id, c, "计时项目");
    const 号 = await 挂(上级, "customer", c);
    expect([await 待审批的项目ids(raw), await 待审批的项目ids(raw, 乙.id), await 待审批的项目ids(raw, 上级.id)]).toEqual([[p], [p], []]);
    expect([...(await 待审批的客户ids(raw))]).toEqual([c]);
    await 以(上上级, () => 驳回放回([号], "再跟跟"));
    expect([...(await 重计时刻们(raw, [{ id: p, customerId: c, ownerId: 乙.id }])).keys()]).toEqual([p]);
  });

  it("项目有了结局：代退的申请作废", async () => {
    const p = await 备("project");
    const 号 = await 挂(上级, "project", p);
    await raw.project.update({ where: { id: p }, data: { result: "输单" } });
    expect(await 清(号)).toBe("已作废|已不在原负责人名下");
  });

  it("上限 0：代退直接进公海，台账不多存", async () => {
    await 设上限(0);
    const c = await 备("customer");
    expect(await 以(上级, async () => 放进公海([c], await 原因()))).toMatchObject({ ok: true, updated: 1 });
    expect(await 行of(c)).toMatchObject({ status: "已放回", opts: null });
  });
});

describe("T-0965 挂审批的话：本人退的说「你名下」，上级代退的说「原负责人名下」", () => {
  const 垫满 = async (谁: 人) => { await 设上限(1); expect(await 以(谁, async () => 放进公海([await 客户(谁.id, "垫额度")], await 原因()))).toMatchObject({ ok: true, updated: 1 }); await 等通知推完(); await raw.entNotice.deleteMany(); };
  const 退客户们 = async (谁: 人, ids: string[]) => {
    const 预 = await 以(谁, () => 放回额度预告(ids.length, ids));
    const r = await 以(谁, async () => 放进公海(ids, await 原因()));
    if (!r.ok || !r.待审批) throw new Error("没挂上审批");
    return [预告话(预.已用, 预.会挂起, 预.审批人, 预.归), 待审批话(r.待审批, r.待审批归), 待审批另(r.待审批, r.待审批归)];
  };
  const 退项目 = async (谁: 人, id: string) => {
    const 预 = await 以(谁, () => 项目放回额度预告(id));
    const r = await 以(谁, async () => 放回项目公海(id, await 原因()));
    return [预告话(预.已用, 预.会挂起, 预.审批人, 预.归), r.ok ? "" : r.error];
  };
  const 审批人看到 = async (kind: string) => ({ 通知: (await 通知of(上上级)).concat(await 通知of(上级)).join(), 代退: (await 以(上上级, async () => 待我批的放回({ ...上上级, role: "ADMIN" }, (await 权限组织())!))).filter((r) => r.kind === kind).map((r) => r.代退) });

  it("本人退：客户、项目、预告、给审批人的通知都照旧", async () => {
    await 垫满(上级);
    const c = await 客户(上级.id, "自己的客户"), c2 = await 客户(上级.id, "自己的客户二");
    for (const 话 of [...await 退客户们(上级, [c]), ...await 退项目(上级, await 项目(上级.id, c2, "自己的项目"))]) expect(话).toContain("批准前仍在你名下");
    const 看 = await 审批人看到("project");
    expect(看.通知).toContain("批准前线索仍在他名下");
    expect(看.通知).not.toContain("原负责人");
    expect(看.代退).toEqual([false]);
  });

  it("代退：三处都说原负责人名下，给审批人的通知也是；自己的和代退的混着一批说各自负责人", async () => {
    await 垫满(上级);
    const c2 = await 客户(乙.id, "代退的客户二");
    for (const 话 of [...await 退客户们(上级, [await 客户(乙.id, "代退的客户")]), ...await 退项目(上级, await 项目(乙.id, c2, "代退的项目"))]) { expect(话).toContain("批准前仍在原负责人名下"); expect(话).not.toContain("你名下"); }
    const 看 = await 审批人看到("project");
    expect(看.通知).toContain("批准前线索仍在原负责人名下");
    expect(看.通知).not.toContain("他名下");
    expect(看.代退).toEqual([true]);
    for (const 话 of await 退客户们(上级, [await 客户(上级.id, "混一"), await 客户(乙.id, "混二")])) expect(话).toContain("批准前仍在各自负责人名下");
  });
});

describe("T-0978 退回确认框说的是谁：本人说「你」，直属上级、总管理代退说原负责人", () => {
  const 框话 = async (看的人: 人) => {
    const c = await 客户(乙.id, "乙的客户"), p = await 项目(乙.id, c, "乙的项目");
    const 预们 = [await 以(看的人, () => 放回额度预告(1, [c])), await 以(看的人, () => 项目放回额度预告(p))];
    const 归们 = 预们.map((x) => x.归), 天 = 预们[0].冷却天数;
    expect(预们.map((x) => x.冷却天数)).toEqual([90, 90]); // 没存设置 = 默认 90
    const 代 = 看的人.id === 乙.id ? undefined : 乙.name;
    return { 归们, 客户: 领不回话(归们[0], 乙.name, "它", 天), 项目: 项目退回说明(代, 天), 线索: 线索退回后果(代, 天).map((x) => x.话).join(), 旧版: 领回话(代) };
  };

  it("X³ 步骤里的天数填得上：数字、永久都不留占位", () => {
    expect(填冷却天数(操作步骤表, 7)).toContain("你自己 7 天内不能再领回来");
    expect(填冷却天数(操作步骤表, null)).toContain("你自己不能再领回来");
    for (const 天 of [7, null]) expect(填冷却天数(操作步骤表, 天)).not.toContain("{{");
  });

  it("天数跟着设置走；永久照旧话；预告没取到不说数", () => {
    expect(领不回话(undefined, "", "它", 7)).toBe("你 7 天内不能再领回来，也看不到它；满 7 天还在公海的，可以再领");
    expect(领不回话(undefined, "", "它", null)).toBe("你不能再领回来，也看不到它了");
    expect(领不回话(undefined, "", "它")).toBe("你冷却期内不能再领回来，也看不到它");
  });

  it("本人退", async () => {
    const 话 = await 框话(乙);
    expect(话.归们).toEqual([undefined, undefined]);
    expect(话.客户).toBe("你 90 天内不能再领回来，也看不到它；满 90 天还在公海的，可以再领");
    expect(话.项目).toContain("你作为原负责人 90 天内不能再领回来");
    expect(话.项目).toContain("你在这个项目上没做完的待办");
    expect(话.线索).toContain("你 90 天内不能再领回来");
    expect(话.旧版).toContain("你自己不能再领回来");
  });

  it.each([["直属上级", () => 上级], ["总管理", () => 总管]] as const)("%s代退", async (_名, 谁) => {
    const 话 = await 框话(谁());
    expect(话.归们).toEqual(["原负责人", "原负责人"]);
    expect(话.客户).toBe("原负责人 销售乙 90 天内不能再领回来，也看不到它；满 90 天还在公海的，可以再领");
    expect(话.项目).toContain("原负责人 销售乙 90 天内不能再领回来，也看不到它；满 90 天还在公海的，可以再领；TA 会记成这个项目的历史负责人，TA 在这个项目上");
    expect(话.旧版).toContain("原负责人 销售乙 不能再领回来");
    for (const t of [话.项目, 话.线索]) expect(t).toContain("原负责人 销售乙 90 天内不能再领回来");
    for (const t of [话.项目, 话.线索, 话.旧版]) { expect(t).not.toContain("你"); }
  });

  it("退不了的人拿编号来问，不说在不在别人名下", async () => {
    const c = await 客户(乙.id, "乙的客户"), p = await 项目(乙.id, c, "乙的项目");
    expect((await 以(丙, () => 放回额度预告(1, [c]))).归).toBeUndefined();
    expect((await 以(丙, () => 项目放回额度预告(p))).归).toBeUndefined();
  });
});

describe("T-1546 退回公海的通知写明是哪一条", () => {
  const 全 = async (u: 人) => {
    await 等通知推完();
    return raw.entNotice.findMany({ where: { userId: u.id, kind: "放回审批" }, orderBy: { createdAt: "asc" }, select: { title: true, body: true, link: true } });
  };
  const 页 = (kind: string, id: string) => `/${kind === "customer" ? "customers" : "projects"}/${id}`;

  it.each(["customer", "project"] as const)("本人申请后驳回：还归他的写名、链到详情（%s）", async (kind) => {
    const id = await 备(kind);
    const 号 = await 挂(乙, kind, id);
    expect(await 以(上级, () => 驳回放回([号], "再跟一跟"))).toMatchObject({ ok: true });
    const [n] = await 全(乙);
    expect(n.body).toContain("仍在你名下：代退的");
    expect(n.link).toBe(页(kind, id));
  });

  it.each(["customer", "project"] as const)("代退驳回：原负责人写名带链接，申请人不写名没链接（%s）", async (kind) => {
    const id = await 备(kind);
    const 号 = await 挂(上级, kind, id);
    expect(await 以(上上级, () => 驳回放回([号], "再跟一跟"))).toMatchObject({ ok: true });
    const [主] = await 全(乙);
    expect(主.body).toContain("代退的");
    expect(主.link).toBe(页(kind, id));
    const [申] = await 全(上级);
    expect(申.body).not.toContain("代退的");
    expect(申.link).toBeNull();
  });

  it("本人申请后批准：申请人那条写名", async () => {
    const id = await 备("customer");
    const 号 = await 挂(乙, "customer", id);
    expect(await 以(上级, () => 批准放回([号]))).toMatchObject({ ok: true });
    expect((await 全(乙))[0].body).toContain("已放进公海：代退的客户。");
  });

  it("给审批人的待审批通知写名", async () => {
    await 设上限(1);
    const 垫 = await 客户(乙.id, "垫额度");
    await 以(乙, async () => 放进公海([垫], await 原因()));
    await raw.entNotice.deleteMany();
    const id = await 备("customer");
    await 以(乙, async () => 放进公海([id], await 原因()));
    expect((await 全(上级))[0].body).toContain("代退的客户");
  });

  it("批准时已转给别人：没退成那条不写名、没链接", async () => {
    const id = await 备("customer");
    const 号 = await 挂(乙, "customer", id);
    await 转给("customer", id, 丙);
    await 以(上级, () => 批准放回([号]));
    const [n] = await 全(乙);
    expect(n.body).toContain("没能退回");
    expect(n.body).not.toContain("代退的客户");
    expect(n.link).toBeNull();
  });
});
