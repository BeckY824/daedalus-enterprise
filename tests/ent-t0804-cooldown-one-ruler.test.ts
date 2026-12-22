/**
 * T-0804（E-978 第 5 条、E-585、E-855 / E-857、P-看-05）：原负责人 90 天回避期内，自己写的沟通正文在各入口同一把尺。
 * 甲：市场成员自己建的客户被别人领走后，本人写的给看；客户还在公海照收。
 * 乙：只放回项目、客户归别人：客户页、项目页、列表、名单、X³ 都收本人写的，别人写的照给；创建人摘要不列他回避中的项目。
 * 名字、文字全是编的；时刻从注入的时钟往前推。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 登录 = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { getBusiness } from "@/lib/business";
import { dayjs } from "@/lib/utils";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 冷却收起的沟通 } from "@/lib/enterprise/cooldown-talk-hide";
import { 沟通公海码换回 } from "@/lib/enterprise/pool-mask-restore";
import { 客户沟通汇总, 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { TOOLS } from "@/lib/agent/tools";
import { 有效沟通钻取of } from "@/lib/project/eff-talk-db";
import { 复盘沟通of } from "@/lib/project/review-tabs-db";
import { 最近几周 } from "@/lib/project/eff-talk";
import { loadFollowHistory } from "@/app/(app)/customers/[id]/follow-history-actions";
import { 创建人看的项目们 } from "@/app/(app)/customers/[id]/project-zone";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 认父记录 } from "@/app/api/attachments/access";
import { 取客户近况 } from "@/app/(app)/customers/[id]/pick";

const 现在 = new Date(1_700_013_600_000);
const 时 = 3600_000, 天 = 24 * 时;
const 前 = (毫秒: number) => new Date(现在.getTime() - 毫秒);
const 收起 = "客户或项目已放回公海或被收回，90 天内不显示内容";
const 原 = "t4_prev", 接 = "t4_next", 丙 = "t4_third", 上级 = "t4_boss", 管理员 = "t4_admin", 渠运 = "t4_channel";
const 人 = (id: string) => ({ id, name: `名${id}`, email: `${id}@t`, role: id === 管理员 ? "ADMIN" : "SALES", title: "", avatar: null });
const 以 = <T,>(id: string, 做: () => Promise<T>) => { 登录.user = 人(id); 忘掉企业版范围(); return 以谁的身份(id, 做); };

let 序 = 0;
async function 造客户(负责人: string, 创建人: string) {
  return (await prisma.customer.create({ data: { name: `编造客户${++序}`, phone: "", salesOwnerId: 负责人, lastFollowAt: 前(时), creator: { create: { userId: 创建人 } } } })).id;
}
const 造项目 = async (客户: string, 负责人: string, creatorId: string) =>
  (await prisma.project.create({ data: { name: `编造项目${++序}`, customerId: 客户, ownerId: 负责人, creatorId, phase: "线索", node: "潜客培育" } })).id;
const 记 = async (谁: string, 客户: string, 项目: string | null, 文: string) =>
  (await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 文, customerId: 客户, ownerId: 谁, createdAt: 前(3 * 天), occurredAt: 前(时 - ++序 * 1000), ...(项目 ? { projectNode: { create: { projectId: 项目, node: "潜客培育" } } } : {}) } })).id;
async function 客户放回(客户: string, 谁: string) {
  await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 谁, fromOwnerId: 谁, kind: "pool-release", at: 前(2 * 天), reason: "回收原因：编造" } });
  await prisma.customerPool.create({ data: { customerId: 客户, userId: 谁, at: 前(2 * 天) } });
  await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 管理员, poolPrevOwnerId: 谁 } });
}
async function 客户归(客户: string, 谁: string) {
  await prisma.customerPool.deleteMany({ where: { customerId: 客户 } });
  await prisma.customer.update({ where: { id: 客户 }, data: { salesOwnerId: 谁, poolPrevOwnerId: null } });
}
async function 项目放回再归(项目: string, 谁: string, 归: string) {
  await prisma.projectNodeLog.create({ data: { projectId: 项目, userId: 谁, fromOwnerId: 谁, kind: "pool-release", at: 前(2 * 天), toPhase: "线索", toNode: "潜客培育" } });
  await prisma.project.update({ where: { id: 项目 }, data: { ownerId: 归, pooledAt: null, poolPrevOwnerId: null } });
}

const 复盘 = async (看: string) => (await 以(看, () => 有效沟通钻取of([看], { 人: 看, 周们: 最近几周(现在, 4), 状态: "", 我: 人(看) }))).行.map((x) => x.内容).sort();
const 页签 = async (看: string) => (await 以(看, () => 复盘沟通of([看], { 段: "all", now: dayjs(现在), 我: 人(看) }))).行.map((x) => x.内容).sort();
const 客户页 = async (看: string, c: string) => (await 以(看, () => 客户沟通汇总(人(看), c))).rows.map((r) => r.content).sort();
const 工具 = (看: string, 名: string, 参: object) => 以(看, async () => TOOLS.find((x) => x.name === 名)!.run(参 as never, { userId: 看, userName: 看, b: await getBusiness(), recordOffset: 0, proposals: [] }));
const 最近一句 = async (看: string, c: string) => (await 以(看, () => 列表最近一句们(人(看), [{ id: c, lastFollowAt: 前(时) }], true)))[c];

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  vi.stubEnv("CRM_ENTERPRISE", "1");
  序 = 0;
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache();
  for (const [id, bizRole] of [[上级, "sales_mgr"], [管理员, "admin"], [原, "sales"], [接, "sales"], [丙, "sales"], [渠运, "channel_ops"]] as const) {
    await prisma.user.create({ data: { ...人(id), avatar: undefined, password: "x" } });
    await prisma.entMember.create({ data: { userId: id, bizRole, managerId: id === 接 ? 上级 : null } });
  }
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("甲：市场成员自己建的客户", () => {
  async function 摆(创建人: string = 渠运) {
    const c = await 造客户(渠运, 创建人), p = await 造项目(c, 渠运, 创建人);
    await 记(渠运, c, p, "项目上写"); await 记(渠运, c, null, "客户上写");
    await 客户放回(c, 渠运);
    return { c, p };
  }
  it("被别人领走：复盘两处、X³ my_recap、客户页对本人写的都给正文", async () => {
    const { c, p } = await 摆();
    await 客户归(c, 接); await prisma.project.update({ where: { id: p }, data: { ownerId: 接 } });
    expect.soft(await 复盘(渠运)).toEqual(["客户上写", "项目上写"].sort());
    expect.soft(await 页签(渠运)).not.toContain(收起); // 列不列得出照可见范围（没改），列出来的不收
    expect.soft(JSON.stringify((await 工具(渠运, "my_recap", { days: 7 })).data)).not.toContain(收起);
    expect.soft(await 客户页(渠运, c)).not.toContain(收起);
  });
  it("客户还在公海：照旧收", async () => {
    await 摆();
    expect(await 复盘(渠运)).toEqual([收起, 收起]);
    expect([...new Set(await 页签(渠运))]).toEqual([收起]);
  });
  it("客户不是自己建的：被领走也照收", async () => {
    const { c, p } = await 摆(丙);
    await 客户归(c, 接); await prisma.project.update({ where: { id: p }, data: { ownerId: 接 } });
    expect(await 复盘(渠运)).toEqual([收起, 收起]);
  });
  it("不是市场成员的创建人：照收", async () => {
    const c = await 造客户(原, 原);
    await 记(原, c, null, "销售写"); await 客户放回(c, 原); await 客户归(c, 接);
    expect(await 复盘(原)).toEqual([收起]);
  });
});

describe("乙：只放回项目、客户归别人", () => {
  /** 某人建的客户现归丙；他放回的项目被接领走，另一个项目是丙的 */
  async function 摆(建: string) {
    const c = await 造客户(丙, 建), 放回的 = await 造项目(c, 接, 建), 别的 = await 造项目(c, 丙, 丙);
    await 记(建, c, 放回的, "项目上写"); await 记(建, c, null, "客户上写");
    await 项目放回再归(放回的, 建, 接);
    return { c, 放回的, 别的 };
  }
  for (const 开 of [false, true]) it(`销售建的（公海按线${开 ? "开" : "关"}着）：客户页收这个项目上本人写的，创建人摘要不列它，别的项目还在`, async () => {
    if (开) { await setSetting(公海按线开关key, true); invalidateSettingsCache(); }
    const { c, 别的 } = await 摆(原);
    expect.soft(await 客户页(原, c)).toEqual([收起, "客户上写"].sort());
    expect.soft((await 以(原, () => 创建人看的项目们(人(原) as never, c, []))).map((x) => x.id)).toEqual([别的]);
  });
  it("渠运建的：照给", async () => {
    const { c } = await 摆(渠运);
    expect(await 客户页(渠运, c)).not.toContain(收起);
    expect(await 复盘(渠运)).toEqual(["客户上写", "项目上写"].sort());
  });
  it("过了 90 天：正文和项目行都给", async () => {
    const { c, 放回的, 别的 } = await 摆(原);
    vi.setSystemTime(new Date(现在.getTime() + 90 * 天));
    expect(await 客户页(原, c)).toEqual(["客户上写", "项目上写"].sort());
    expect((await 以(原, () => 创建人看的项目们(人(原) as never, c, []))).map((x) => x.id).sort()).toEqual([放回的, 别的].sort());
  });
});

describe("销售管理放回、下属领走：只收他自己写的，下属写的照给", () => {
  async function 摆(最后写: string = 上级) {
    const c = await 造客户(上级, 丙), p = await 造项目(c, 上级, 丙);
    const 先 = 最后写 === 上级 ? 接 : 上级;
    const ids = { [先]: await 记(先, c, p, 先 === 上级 ? "上级密文" : "下属写"), [最后写]: await 记(最后写, c, p, 最后写 === 上级 ? "上级密文" : "下属写") };
    await 客户放回(c, 上级); await 客户归(c, 接); await 项目放回再归(p, 上级, 接);
    return { c, p, ids };
  }
  for (const 开 of [false, true]) it(`客户页首屏、翻页、项目页、X³ 看客户 / 搜沟通 / 查表（公海按线${开 ? "开" : "关"}着）`, async () => {
    if (开) { await setSetting(公海按线开关key, true); invalidateSettingsCache(); }
    const { c, p } = await 摆();
    expect.soft(await 客户页(上级, c)).toEqual([收起, "下属写"].sort());
    const 翻 = await 以(上级, () => loadFollowHistory(c));
    expect.soft(翻.ok && 翻.rows.map((r) => r.content).sort()).toEqual([收起, "下属写"].sort());
    for (const 不取留痕 of [false, true]) {
      const 页 = await 以(上级, () => 读项目详情(人(上级) as never, p, { 不取留痕 }));
      expect.soft(页.种 === "有" && 页.props.p.followUps.map((f) => f.content).sort()).toEqual([收起, "下属写"].sort());
    }
    const 看 = JSON.stringify(await 工具(上级, "get_customer", { id: c }));
    expect.soft(看).toContain("下属写"); expect.soft(看).not.toContain("上级密文"); expect.soft(看).toContain("不是没跟进过");
    const 搜 = JSON.stringify((await 工具(上级, "search_followups", { keyword: "写", q: "写" })).data);
    expect.soft(搜).toContain("下属写");
    expect.soft(JSON.stringify((await 工具(上级, "search_followups", { keyword: "密文", q: "密文" })).data)).toContain(收起);
    const 查 = JSON.stringify((await 工具(上级, "query_records", { table: "跟进记录", 表: "跟进记录", limit: 10 })).data);
    expect.soft(查).toContain("下属写"); expect.soft(查).toContain(收起); expect.soft(查).not.toContain("上级密文");
    // 接手的下属、系统管理员不受影响
    expect.soft(await 客户页(接, c)).toEqual(["上级密文", "下属写"].sort());
    expect.soft(await 客户页(管理员, c)).toEqual(["上级密文", "下属写"].sort());
  });
  it("列表、中栏名单的最近一句：最近一条是自己写的不给，是下属写的照给；挑客户近况说实话", async () => {
    const 甲 = await 摆(), 乙 = await 摆(接);
    expect.soft([await 最近一句(上级, 甲.c), await 最近一句(上级, 乙.c), await 最近一句(接, 甲.c)]).toEqual([undefined, "下属写", "上级密文"]);
    const { data } = await 以(上级, () => 客户名单数据());
    const 名单 = JSON.stringify(data);
    expect.soft(名单).toContain("下属写"); expect.soft(名单).not.toContain("上级密文");
    await prisma.followUp.delete({ where: { id: 甲.ids[接] } });
    expect.soft(JSON.stringify(await 以(上级, () => 取客户近况(甲.c)))).toContain("有跟进，但");
  });
  it("导出用的判定：一批只收他自己写的；过了 90 天都不收", async () => {
    const { c, ids } = await 摆();
    const 行 = [上级, 接].map((谁) => ({ id: ids[谁], ownerId: 谁, customerId: c }));
    expect([...(await 以(上级, () => 冷却收起的沟通(人(上级), 行)))]).toEqual([ids[上级]]);
    vi.setSystemTime(new Date(现在.getTime() + 90 * 天));
    expect((await 以(上级, () => 冷却收起的沟通(人(上级), 行))).size).toBe(0);
    expect(await 客户页(上级, c)).toEqual(["上级密文", "下属写"].sort());
  });
  it("沟通上的图、录音：自己那条正文收起，附件也不给；下属那条照旧", async () => {
    const { ids } = await 摆();
    const 看 = (id: string) => 以(上级, () => 认父记录({ 类: "followUp", id } as never, false));
    expect.soft(await 看(ids[上级])).toEqual({ 错: 收起, 状态: 404 });
    expect.soft(await 看(ids[接])).not.toHaveProperty("错");
  });
  it("收起后的那句话存不回去，不盖掉原文", async () => {
    const r = await 沟通公海码换回({ content: 收起 }, { content: "上级密文", title: "", participants: null, customerId: "x" });
    expect(r.ok).toBe(false);
  });
});
