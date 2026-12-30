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
import { 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 最近几周 } from "@/packs/board/lib/eff-talk";
import { loadFollowHistory } from "@/app/(app)/customers/[id]/follow-history-actions";
import { 创建人看的项目们 } from "@/app/(app)/customers/[id]/project-zone";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 认父记录 } from "@/app/api/attachments/access";
import { 取客户近况 } from "@/app/(app)/customers/[id]/pick";
import { saveFollowUp } from "@/app/(app)/customers/[id]/actions";
import { 读受限客户详情 } from "@/app/(app)/customers/[id]/restricted";
import { 读最近背调 } from "@/lib/research/latest";
import { 企业客户背调 } from "@/lib/research/actions";
import { 初始状态, 归约 } from "@/lib/research/state";
import { 冷却内容不显示 } from "@/lib/enterprise/cooldown-talk-hide";

const 现在 = new Date(1_700_013_600_000);
const 时 = 3600_000, 天 = 24 * 时;
const 前 = (毫秒: number) => new Date(现在.getTime() - 毫秒);
const 收起 = 冷却内容不显示;
const 原 = "t4_prev", 接 = "t4_next", 丙 = "t4_third", 上级 = "t4_boss", 管理员 = "t4_admin", 渠运 = "t4_channel";
const 人 = (id: string) => ({ id, name: `名${id}`, email: `${id}@t`, role: id === 管理员 ? "ADMIN" : "SALES", title: "", avatar: null });
const 以 = <T,>(id: string, 做: () => Promise<T>) => { 登录.user = 人(id); 忘掉企业版范围(); return 以谁的身份(id, 做); };

let 序 = 0;
async function 造客户(负责人: string, 创建人: string) {
  return (await prisma.customer.create({ data: { name: `编造客户${++序}`, phone: "", salesOwnerId: 负责人, lastFollowAt: 前(时), creator: { create: { userId: 创建人 } } } })).id;
}
const 造项目 = async (客户: string, 负责人: string, creatorId: string) =>
  (await prisma.project.create({ data: { name: `编造项目${++序}`, customerId: 客户, ownerId: 负责人, creatorId, phase: "线索", node: "潜客培育" } })).id;
const 记 = async (谁: string, 客户: string, 项目: string | null, 文: string, 写于 = 前(3 * 天)) =>
  (await prisma.followUp.create({ data: { type: "PHONE", title: "", content: 文, customerId: 客户, ownerId: 谁, createdAt: 写于, occurredAt: 前(时 - ++序 * 1000), ...(项目 ? { projectNode: { create: { projectId: 项目, node: "潜客培育" } } } : {}) } })).id;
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
    const 页 = await 客户页(渠运, c);
    expect.soft(页).toContain("客户上写"); expect.soft(页).not.toContain(收起); // 先认页面真有内容，空页不算过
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
    const 页 = await 客户页(渠运, c);
    expect(页).toContain("客户上写"); expect(页).not.toContain(收起);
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
      // 看的人自己的名字不另查库（T-0727），和别人的名字一样照出
      expect.soft(页.种 === "有" && 页.props.p.followUps.map((f) => `${f.content}:${f.who}`).sort()).toEqual([`${收起}:名${上级}`, `下属写:名${接}`].sort());
      expect.soft(页.种 === "有" && 页.props.p.ownerName).toBe(`名${接}`);
    }
    // 只有看的人自己（负责人、创建人、记录人都是他）：名字那一句整个省掉，名字照出
    const 独 = await 造客户(接, 接), 独项 = await 造项目(独, 接, 接);
    await 记(接, 独, 独项, "独自写");
    const 独页 = await 以(接, () => 读项目详情(人(接) as never, 独项));
    expect.soft(独页.种 === "有" && [独页.props.p.ownerName, 独页.props.p.creatorName, 独页.props.p.followUps.map((f) => f.who)]).toEqual([`名${接}`, `名${接}`, [`名${接}`]]);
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
    const 看 = (id: string) => 以(上级, () => 认父记录({ followUpId: id } as never, false));
    expect.soft(await 看(ids[上级])).toEqual({ 错: 收起, 状态: 404 });
    expect.soft(await 看(ids[接])).not.toHaveProperty("错");
  });
  it("收起后的那句话存不回去，不盖掉原文", async () => {
    const r = await 沟通公海码换回({ content: 收起 }, { content: "上级密文", title: "", participants: null, customerId: "x" });
    expect(r.ok).toBe(false);
  });
});

/** 客户归上级，他放回的项目被下属领走：客户页、项目页他都进得去 */
async function 摆只放项目() {
  const c = await 造客户(上级, 丙), p = await 造项目(c, 上级, 丙);
  const 旧 = await 记(上级, c, p, "上级密文"), 别人的 = await 记(接, c, p, "下属写");
  await 项目放回再归(p, 上级, 接);
  return { c, p, 旧, 别人的 };
}
const 改 = (谁: string, id: string, c: string, 文: string) => 以(谁, () => saveFollowUp({ id, customerId: c, type: "PHONE", title: "", content: 文, status: "已完成", occurredAt: 前(时).toISOString() } as never));
const 库里 = (id: string) => prisma.followUp.findUniqueOrThrow({ where: { id }, select: { content: true, updatedAt: true } });

describe("收起的沟通改不了，原文不会被盖", () => {
  it("提示句后加字、整段重写都拒，一行不写；项目页那条不给「修改」", async () => {
    const { c, p, 旧 } = await 摆只放项目();
    const 前样 = await 库里(旧), 日志 = await prisma.auditLog.count();
    for (const 文 of [`${收起}，补几个字`, "整段删掉重新写的一段话"]) expect.soft((await 改(上级, 旧, c, 文)).ok).toBe(false);
    expect.soft(await 库里(旧)).toEqual(前样);
    expect.soft(await prisma.auditLog.count()).toBe(日志);
    const 页 = await 以(上级, () => 读项目详情(人(上级) as never, p));
    if (页.种 !== "有") throw new Error("项目页打不开");
    expect.soft(页.props.p.可改沟通).toBe(true);
    expect.soft(页.props.p.followUps.map((f) => [f.content, !!f.正文收起]).sort()).toEqual([[收起, true], ["下属写", false]].sort());
  });
  it("下属写的照改；满 90 天、又领回来的，自己那条也照改", async () => {
    const { c, p, 旧, 别人的 } = await 摆只放项目();
    expect.soft(await 改(上级, 别人的, c, "下属写的，上级补充了客户的预算")).toMatchObject({ ok: true });
    await prisma.project.update({ where: { id: p }, data: { ownerId: 上级 } });
    expect.soft(await 改(上级, 旧, c, "领回来以后补充了客户的预算")).toMatchObject({ ok: true });
    await prisma.project.update({ where: { id: p }, data: { ownerId: 接 } });
    vi.setSystemTime(new Date(现在.getTime() + 90 * 天));
    expect.soft(await 改(上级, 旧, c, "满了回避期又补充了客户的预算")).toMatchObject({ ok: true });
  });
});

describe("只收放回那一刻之前写的", () => {
  /** 原放回客户和项目、接领走，再把原邀进项目组；原在放回后又写了一条 */
  async function 摆() {
    const c = await 造客户(原, 丙), p = await 造项目(c, 原, 丙);
    const 旧 = await 记(原, c, p, "放回前写");
    await 客户放回(c, 原); await 客户归(c, 接); await 项目放回再归(p, 原, 接);
    await prisma.projectMember.create({ data: { projectId: p, userId: 原, inviteStatus: "JOINED" } });
    return { c, p, 旧, 新: await 记(原, c, p, "进组后写", 前(天)) };
  }
  const 判 = async (c: string, ids: string[]) => [...(await 以(原, () => 冷却收起的沟通(人(原), ids.map((id) => ({ id, ownerId: 原, customerId: c })))))].sort();
  it("放回后进组新写的给正文、附件看得到也传得上；放回前写的照收", async () => {
    const { c, p, 旧, 新 } = await 摆();
    expect.soft(await 判(c, [旧, 新])).toEqual([旧]);
    const 页 = await 以(原, () => 读项目详情(人(原) as never, p));
    expect.soft(页.种 === "有" && 页.props.p.followUps.map((f) => f.content).sort()).toEqual([收起, "进组后写"].sort());
    for (const 传 of [false, true]) {
      expect.soft(await 以(原, () => 认父记录({ followUpId: 新 } as never, 传))).not.toHaveProperty("错");
      expect.soft(await 以(原, () => 认父记录({ followUpId: 旧 } as never, 传))).toEqual({ 错: 收起, 状态: 404 });
    }
  });
  it("项目进程同一套（T-0727）：进组后新记的给正文、能改；放回前记的收起", async () => {
    const { p } = await 摆();
    for (const [content, createdAt] of [["放回前记的进程", 前(100 * 天)], ["进组后记的进程", 前(60_000)]] as const) {
      await prisma.entProjectNote.create({ data: { projectId: p, kind: "内部会议", content, node: "潜客培育", ownerId: 原, occurredAt: createdAt, createdAt } });
    }
    const 页 = await 以(原, () => 读项目详情(人(原) as never, p));
    const 进程们 = 页.种 === "有" ? 页.props.p.进程们 ?? [] : [];
    expect(进程们.map((x) => [x.content, !!x.正文收起, !!x.可改到])).toEqual([["进组后记的进程", false, true], [收起, true, false]]);
  });
  it("放回过几次按最近一次；同一时刻写的算放回前；查不到写入时刻的照收", async () => {
    const { c, p, 旧, 新 } = await 摆();
    const 又放回 = 前(12 * 时);
    await prisma.projectNodeLog.create({ data: { projectId: p, userId: 原, fromOwnerId: 原, kind: "pool-release", at: 又放回, toPhase: "线索", toNode: "潜客培育" } });
    const 同刻 = await 记(原, c, p, "同一刻写", 又放回), 更新 = await 记(原, c, p, "再后来写", 前(时));
    expect(await 判(c, [旧, 新, 同刻, 更新, "没有这条"])).toEqual([旧, 新, 同刻, "没有这条"].sort());
  });
});

describe("放回后才导入的旧沟通（T-0829）：导入建的取发生时间和写入时刻里早的那个来比", () => {
  /** 原放回（两天前）、接领走，原又在组里；之后写进来两条原名下的沟通，写入时刻都在放回后 */
  async function 摆() {
    const c = await 造客户(原, 丙), p = await 造项目(c, 原, 丙);
    await 客户放回(c, 原); await 客户归(c, 接); await 项目放回再归(p, 原, 接);
    await prisma.projectMember.create({ data: { projectId: p, userId: 原, inviteStatus: "JOINED" } });
    const 写 = async (文: string, 发生: Date) => { const id = await 记(原, c, p, 文, 前(天)); await prisma.followUp.update({ where: { id }, data: { occurredAt: 发生 } }); return id; };
    const 批 = await prisma.entImportBatch.create({ data: { source: "excel", status: "done" } });
    const 标导入 = (id: string, kind = "create") => prisma.entImportRow.create({ data: { batchId: 批.id, entity: "followup", externalId: `编造-${id}`, targetId: id, kind, written: "{}" } });
    return { c, p, 写, 标导入 };
  }
  const 判 = async (c: string, ids: string[], 谁 = 原) => [...(await 以(谁, () => 冷却收起的沟通(人(谁), ids.map((id) => ({ id, ownerId: 原, customerId: c })))))].sort();
  it("导入的、发生在放回前：项目页正文收、附件也收；接手的人照看", async () => {
    const { c, p, 写, 标导入 } = await 摆();
    const 旧 = await 写("导入的旧话", 前(30 * 天)); await 标导入(旧);
    expect.soft(await 判(c, [旧])).toEqual([旧]);
    const 页 = await 以(原, () => 读项目详情(人(原) as never, p));
    expect.soft(页.种 === "有" && 页.props.p.followUps.map((f) => f.content)).toEqual([收起]);
    expect.soft(await 以(原, () => 认父记录({ followUpId: 旧 } as never, false))).toEqual({ 错: 收起, 状态: 404 });
    expect.soft(await 判(c, [旧], 接)).toEqual([]);
  });
  it("不误收：手写的把发生时间补成放回前、导入的发生在放回后、手写的只是后来被导入更新过，都照给", async () => {
    const { c, 写, 标导入 } = await 摆();
    const 补记 = await 写("补记上个月的电话", 前(30 * 天)), 新导 = await 写("导入的新话", 前(天)), 更新过 = await 写("手写后被导入更新", 前(30 * 天));
    await 标导入(新导); await 标导入(更新过, "update");
    expect(await 判(c, [补记, 新导, 更新过])).toEqual([]);
  });
});

describe("X³ 查表：沟通的标题、内容不给受回避的人分组", () => {
  const 分 = (谁: string, 列: string) => 工具(谁, "query_records", { 表: "跟进记录", 分组: 列 });
  it("按内容、标题分组不出正文；按类型分组照给；系统管理员照给", async () => {
    const { 旧 } = await 摆只放项目();
    await prisma.followUp.update({ where: { id: 旧 }, data: { title: "密题" } });
    for (const 列 of ["内容", "标题", "content", "title"]) {
      const r = await 分(上级, 列);
      expect.soft(JSON.stringify(r)).not.toMatch(/上级密文|密题/);
      expect.soft(r.data).toHaveProperty("error");
    }
    expect.soft(JSON.stringify((await 分(上级, "类型")).data)).toContain("条数");
    expect.soft(JSON.stringify((await 分(管理员, "内容")).data)).toContain("上级密文");
  });
  it("按内容筛、排：只出收起的那句，不出原文", async () => {
    await 摆只放项目();
    const r = await 工具(上级, "query_records", { 表: "跟进记录", 条件: [{ 字段: "内容", 运算: "包含", 值: "密文" }], 排序: { 字段: "内容", 方向: "升序" }, 取: 10 });
    expect.soft(JSON.stringify(r.data)).toContain(收起);
    expect.soft(JSON.stringify(r.data)).not.toContain("上级密文");
  });
});

describe("另两个入口接上了同一把尺", () => {
  it("上次背调：自己在回避项目上写的收正文；别人看照给", async () => {
    const { c, 旧 } = await 摆只放项目();
    await prisma.followUp.update({ where: { id: 旧 }, data: { type: "OTHER", title: "背调｜编造公司" } });
    const 读 = (谁: string) => 以(谁, () => 读最近背调(人(谁), c));
    expect.soft(await 读(上级)).toMatchObject({ id: 旧, title: "", content: 收起 });
    expect.soft(await 读(管理员)).toMatchObject({ title: "背调｜编造公司", content: "上级密文" });
  });
  it("受限客户详情：记在自己放回、还在公海的客户名下的收，别的照给", async () => {
    // 这一页只列他负责的项目，那上面的本来不收；老数据里沟通可能记在另一位客户名下（T-0803），那位是他放回的就要收
    const c = await 造客户(丙, 丙), 手上的 = await 造项目(c, 原, 丙), 别家 = await 造客户(原, 丙);
    await 记(原, 别家, 手上的, "放回前写"); await 记(原, c, 手上的, "手上写");
    await 客户放回(别家, 原);
    const 详 = await 以(原, () => 读受限客户详情(人(原) as never, c, null));
    expect(详?.沟通.map((f) => f.content).sort()).toEqual([收起, "手上写"].sort());
  });
});

describe("客户页「客户背调」卡（T-0841）：放回那一刻以前自己发起的收正文", () => {
  const 背调 = (谁: string, 客户: string, 文: string, 写于: Date) =>
    prisma.entCustomerResearch.create({ data: { customerId: 客户, state: JSON.stringify(归约(初始状态({ name: "编造公司" }), { type: "field", key: "business", value: 文, source: "https://example.invalid/a" })), report: 文, createdById: 谁, createdByName: `名${谁}`, createdAt: 写于 } });
  const 看 = async (谁: string, c: string) => (await 以(谁, () => 企业客户背调(c))).上次;
  async function 摆(原主 = 上级, 建 = 丙) {
    const c = await 造客户(原主, 建);
    await 背调(原主, c, "背调密文", 前(3 * 天));
    await 客户放回(c, 原主); await 客户归(c, 接);
    return c;
  }
  it("被下属领走：原负责人只见收起句，状态和公司名都不带；现负责人、系统管理员照看", async () => {
    const c = await 摆();
    const 见 = await 看(上级, c);
    expect.soft(见).toMatchObject({ 收起: 收起 });
    expect.soft(JSON.stringify(见)).not.toMatch(/背调密文|编造公司/);
    for (const 谁 of [接, 管理员]) expect.soft(JSON.stringify(await 看(谁, c)), 谁).toContain("背调密文");
  });
  it("领走后接手人新跑的、自己放回以后跑的：照给", async () => {
    const c = await 摆();
    await 背调(上级, c, "放回后自己跑", 前(天));
    expect.soft(JSON.stringify(await 看(上级, c))).toContain("放回后自己跑");
    await 背调(接, c, "接手人新跑", 前(时));
    expect.soft(JSON.stringify(await 看(上级, c))).toContain("接手人新跑");
  });
  it("满 90 天照给；自己又领回来照给", async () => {
    const c = await 摆();
    vi.setSystemTime(new Date(现在.getTime() + 90 * 天));
    expect.soft(JSON.stringify(await 看(上级, c))).toContain("背调密文");
    vi.setSystemTime(现在);
    expect.soft(await 看(上级, c)).toMatchObject({ 收起: 收起 });
    await 客户归(c, 上级);
    expect.soft(JSON.stringify(await 看(上级, c))).toContain("背调密文");
  });
  it("市场成员自己建的客户被领走：照给", async () => {
    expect(JSON.stringify(await 看(渠运, await 摆(渠运, 渠运)))).toContain("背调密文");
  });
});
