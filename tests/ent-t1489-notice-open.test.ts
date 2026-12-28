/** T-1489：通知链接只给打得开的收件人；打不开的照发、不带链接，话里写该找谁 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { 现在 } from "./helpers/score-clock";
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { 照限定 } from "@/lib/team-scope";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 仅项目客户们 } from "@/lib/enterprise/project-only-customers";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 验号码 } from "@/lib/enterprise/contact-format";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 加天 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";
import { 同号再次录入 } from "@/lib/enterprise/same-number-collab";
import { 重复咨询沉睡开关key } from "@/lib/enterprise/repeat-sleep-switch";
import { 项目换客户, 撤销换客户 } from "@/lib/enterprise/project-move-customer";
import { 按能开发 } from "@/lib/enterprise/notice-open";
import { 成立后的客户 } from "@/lib/enterprise/share-confirm";

const 号码 = "13800138000";
const 好号 = () => {
  const r = 验号码("手机号", 号码);
  if (!r.ok) throw new Error("号码样例没过格式");
  return r;
};
const 前 = (n: number) => 加天(beijingDay(new Date()), -n);
const 那天 = (n: number) => new Date(`${前(n)}T00:00:00+08:00`);

type 人 = { id: string; name: string; email: string; role: string };
async function 造人(id: string, name: string, bizRole: string, line: string | null = "内贸"): Promise<人> {
  const u = await raw.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}
const 客户 = (owner: string, 补: Record<string, unknown> = {}, phone = 号码) =>
  raw.customer.create({ data: { name: `编的客户-${owner}`, phone: "", salesOwnerId: owner, createdAt: 那天(400), contacts: { create: { name: "", phone, isPrimary: true, createdAt: 那天(400) } }, ...补 } });
const 项目 = (customerId: string, ownerId: string, 补: Record<string, unknown> = {}) =>
  raw.project.create({ data: { name: "编的项目", customerId, ownerId, creatorId: ownerId, phase: "线索", node: "潜客培育", bizLine: "内贸", createdAt: 那天(400), updatedAt: 那天(400), ...补 } });

/** 按收件人自己的身份查链接指的那条记录（客户页另认只负责项目的受限详情） */
async function 查得到(u: string, link: string): Promise<number> {
  const [, 类, id] = /^\/(projects|customers)\/([^/?#]+)/.exec(link)!;
  忘掉企业版范围();
  const n = await 照限定(() => 以谁的身份(u, async () =>
    类 === "projects"
      ? prisma.project.count({ where: { id } })
      : (await prisma.customer.count({ where: { id } })) || ([...(await 仅项目客户们({ id: u, role: "" })).keys()].includes(id) ? 1 : 0)));
  忘掉企业版范围();
  return n;
}
const 那条 = async (userId: string, 条件: (n: { kind: string; title: string }) => boolean) => {
  await 等通知推完();
  const 们 = (await raw.entNotice.findMany({ where: { userId } })).filter(条件);
  expect(们, `${userId} 应收到一条`).toHaveLength(1);
  return 们[0];
};
async function 打得开(u: 人, 条件: Parameters<typeof 那条>[1], link: string) {
  const n = await 那条(u.id, 条件);
  expect(n.link, u.id).toBe(link);
  expect(await 查得到(u.id, n.link!), u.id).toBe(1);
  expect(n.body).not.toContain("你打不开");
}
async function 打不开(u: 人, 条件: Parameters<typeof 那条>[1], link: string, 找谁: string | null) {
  const n = await 那条(u.id, 条件);
  expect(n.link || "", u.id).toBe("");
  expect(await 查得到(u.id, link), u.id).toBe(0);
  if (找谁) expect(n.body).toContain(`请找负责人 ${找谁}`);
}
const 录 = async (我: 人) => {
  mocks.user = 我;
  忘掉企业版范围();
  const r = await 以谁的身份(我.id, () => 同号再次录入(我, 好号(), { 入口: "手工建档", 内容: "客户又来问了" }));
  忘掉企业版范围();
  await 等通知推完();
  return r;
};

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  await setSetting("enterprise.repeat_inquiry.entry_v1", false);
  invalidateSettingsCache();
  忘掉企业版范围();
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  await setSetting(规则.线索分配.key, true);
  mocks.user = null;
});
afterEach(async () => {
  await 等通知推完();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  忘掉企业版范围();
  invalidateSettingsCache();
});
afterAll(async () => { await raw.$disconnect(); });

describe("沉睡客户再咨询、挑不到人（项目在名下）", () => {
  it("直属上级、系统管理员带链接；平级和别线销售管理不带链接、写负责人", async () => {
    const 负责人 = await 造人("owner1", "小甲", "sales");
    const 市场 = await 造人("mkt1", "小丙", "channel_ops", null);
    const 本线 = await 造人("smgr1", "小戊", "sales_mgr");
    const 别线 = await 造人("smgr2", "小庚", "sales_mgr", "外贸");
    const 平级 = await 造人("smgr3", "小壬", "sales_mgr");
    const 总管 = await 造人("dir1", "小己", "director", null);
    await raw.entMember.update({ where: { userId: 负责人.id }, data: { managerId: 本线.id } });
    const c = await 客户(负责人.id);
    const p = await 项目(c.id, 负责人.id);
    await setSetting(重复咨询沉睡开关key, true);
    await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 前(95) }, 三态: { ...默认三态规则, 开: true } });
    invalidateSettingsCache();
    const { 自动分配不参与key } = await import("@/lib/enterprise/lead-assign");
    await setSetting(自动分配不参与key, { [本线.id]: "禁止", [别线.id]: "禁止", [总管.id]: "禁止", [平级.id]: "禁止" });
    invalidateSettingsCache();
    await 录(市场);
    const 是 = (n: { title: string }) => n.title.includes("挑不到人");
    const link = `/projects/${p.id}`;
    await 打得开(本线, 是, link);
    await 打得开(总管, 是, link);
    await 打不开(别线, 是, link, 负责人.name);
    await 打不开(平级, 是, link, 负责人.name);
  });
});

describe("同号撞号", () => {
  const 撞 = (n: { kind: string }) => n.kind === "撞号";
  it("项目在名下：项目负责人带链接；客户负责人打不开项目时不带链接、写项目负责人", async () => {
    const 客户主 = await 造人("cust1", "小甲", "sales");
    const 项目主 = await 造人("proj1", "小乙", "sales");
    const 录的 = await 造人("rec1", "小丁", "sales");
    const c = await 客户(客户主.id);
    const p = await 项目(c.id, 项目主.id);
    await 录(录的);
    await 打得开(项目主, 撞, `/projects/${p.id}`);
    await 打不开(客户主, 撞, `/projects/${p.id}`, 项目主.name);
  });
  it("待分配：本线销售管理带链接；别线销售管理不带链接（还没有负责人，不写人名）", async () => {
    const 建的 = await 造人("mkt9", "小庚", "channel_ops", null);
    const 本线 = await 造人("smgr1", "小戊", "sales_mgr");
    const 别线 = await 造人("smgr2", "小壬", "sales_mgr", "外贸");
    const 录的 = await 造人("rec1", "小丁", "sales");
    const c = await 客户(建的.id);
    const p = await 项目(c.id, 建的.id, { awaitAssignAt: new Date() });
    await 录(录的);
    await 打得开(本线, 撞, `/projects/${p.id}`);
    await 打不开(别线, 撞, `/projects/${p.id}`, null);
  });
});

describe("项目换客户和撤销", () => {
  it("按换到哪位客户分：打得开的带链接，打不开的不带链接、写项目负责人", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(现在);
    const 管 = await 造人("boss", "老板", "director", null);
    await raw.user.update({ where: { id: 管.id }, data: { role: "ADMIN" } });
    const 项目主 = await 造人("yi", "小乙", "sales");
    const 原主 = await 造人("bing", "小丙", "sales");
    const 目标主 = await 造人("ding", "小丁", "sales");
    const a = await 客户(原主.id, {}, "13900000001");
    const b = await 客户(目标主.id, {}, "13900000002");
    const p = await 项目(a.id, 项目主.id, { phase: "商机", node: "明确需求" });
    const me = { id: 管.id, name: 管.name, role: "ADMIN" };
    忘掉企业版范围();
    const r = await 项目换客户(prisma, p.id, b.id, me, 现在);
    if (!r.ok) throw new Error(r.error);
    const 换了 = (n: { title: string }) => n.title.includes("换到了");
    const 到 = `/customers/${b.id}?project=${p.id}`;
    await 打得开(项目主, 换了, 到);
    await 打得开(目标主, 换了, 到);
    await 打不开(原主, 换了, 到, 项目主.name);

    忘掉企业版范围();
    expect(await 撤销换客户(prisma, r.logId, me, new Date(现在.getTime() + 10_000))).toEqual({ ok: true });
    const 撤了 = (n: { title: string }) => n.title.startsWith("撤销了");
    const 回 = `/customers/${a.id}?project=${p.id}`;
    await 打得开(项目主, 撤了, 回);
    await 打得开(原主, 撤了, 回);
    await 打不开(目标主, 撤了, 回, 项目主.name);
  });
});

describe("项目在公海：原负责人回避", () => {
  it("原负责人项目页打不开，不带链接；别的销售带链接", async () => {
    const 原主 = await 造人("owner1", "小甲", "sales");
    const 别人 = await 造人("sales2", "小丁", "sales");
    const c = await 客户(别人.id);
    const p = await 项目(c.id, 原主.id, { pooledAt: new Date(), poolPrevOwnerId: 原主.id });
    const link = `/projects/${p.id}`;
    忘掉企业版范围();
    await 按能开发([原主.id, 别人.id], { kind: "待分配", title: "公海项目", body: "x", link, key: "t1489-pool" }, { id: 原主.id, name: "小甲" });
    const 是 = (n: { title: string }) => n.title === "公海项目";
    await 打得开(别人, 是, link);
    await 打不开(原主, 是, link, null);
  });
});

describe("第 3 趟：共享确认成立、不对本人写「找自己」、不带链接的话", () => {
  it("共享确认已同意：客户负责人再次录入撞号的通知带链接（点开会到客户页）", async () => {
    const 客户主 = await 造人("cust1", "小甲", "sales");
    const 项目主 = await 造人("proj1", "小乙", "sales");
    const 录的 = await 造人("rec1", "小丁", "sales");
    const c = await 客户(客户主.id);
    const p = await 项目(c.id, 项目主.id);
    await raw.entShareConfirm.create({ data: { projectId: p.id, customerId: c.id, creatorId: 项目主.id, state: "已同意", createdAt: new Date(), decidedAt: new Date() } });
    await 录(录的);
    const n = await 那条(客户主.id, (x) => x.kind === "撞号");
    expect(n.link).toBe(`/projects/${p.id}`);
    expect(n.body).not.toContain("你打不开");
    忘掉企业版范围();
    expect(await 以谁的身份(客户主.id, () => 成立后的客户(客户主, p.id))).toBe(c.id);
  });
  it("不带链接的撞号通知不叫人点开；带链接的照旧", async () => {
    const 客户主 = await 造人("cust1", "小甲", "sales");
    const 项目主 = await 造人("proj1", "小乙", "sales");
    const 录的 = await 造人("rec1", "小丁", "sales");
    const c = await 客户(客户主.id);
    await 项目(c.id, 项目主.id);
    await 录(录的);
    const 撞 = (x: { kind: string }) => x.kind === "撞号";
    expect((await 那条(项目主.id, 撞)).body).toContain("打开去沟通记录看");
    const 无 = await 那条(客户主.id, 撞);
    expect(无.body).not.toContain("打开去");
    expect(无.body).toContain("沟通记录");
  });
  it.each([
    ["待分配", { awaitAssignAt: new Date() }],
    ["公海", { pooledAt: new Date() }],
    ["名下（市场管理负责）", {}],
    ["名下（负责人停用了）", {}],
  ] as const)("换客户和撤销，项目%s：打不开的人写系统管理员，不叫人找自己", async (态, 补) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(现在);
    const 管 = await 造人("boss", "老板", "director", null);
    await raw.user.update({ where: { id: 管.id }, data: { role: "ADMIN" } });
    const 建的 = await 造人("mkt9", "小庚", "channel_ops", null);
    const 原主 = await 造人("bing", "小丙", "sales");
    const 目标主 = await 造人("ding", "小丁", "sales");
    const a = await 客户(原主.id, {}, "13900000001");
    const b = await 客户(目标主.id, {}, "13900000002");
    const p = await 项目(a.id, 建的.id, 补);
    const me = { id: 管.id, name: 管.name, role: "ADMIN" };
    const 停了 = 态 === "名下（负责人停用了）";
    if (停了) await raw.user.update({ where: { id: 建的.id }, data: { active: false } });
    忘掉企业版范围();
    const r = await 项目换客户(prisma, p.id, b.id, me, 现在);
    if (!r.ok) throw new Error(r.error);
    const 核 = async (标题: (t: string) => boolean, 外人: 人) => {
      await 等通知推完();
      const 们 = (await raw.entNotice.findMany({ where: { userId: { in: [建的.id, 外人.id] } } })).filter((n) => 标题(n.title));
      expect(们).toHaveLength(2);
      expect(们.some((n) => n.userId === 外人.id)).toBe(true);
      for (const n of 们) {
        expect(n.link || "", n.userId).toBe("");
        expect(n.body).not.toContain(`请找负责人 ${n.userId === 建的.id ? 建的.name : "系统管理员"}`);
        if (n.userId === 建的.id || 态 !== "名下（市场管理负责）") expect(n.body, n.userId).toContain("请找系统管理员");
        else expect(n.body, n.userId).toContain(`请找负责人 ${建的.name}`);
      }
    };
    await 核((t) => t.includes("换到了"), 原主);
    忘掉企业版范围();
    expect(await 撤销换客户(prisma, r.logId, me, new Date(现在.getTime() + 10_000))).toEqual({ ok: true });
    await 核((t) => t.startsWith("撤销了"), 目标主);
  });
});
