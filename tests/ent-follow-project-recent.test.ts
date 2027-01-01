/**
 * T-0668 包 1 + 包 3（E-1473 第五节、E-1478）：候选项目「最近在跟」排第一（该项目上最近一条沟通的发生时间；没有沟通的按项目更新时间）。
 *   沟通不算：待办 / 提醒、已删、同号留痕、发生时间在注入的「现在」之后的。X³ / 飞书 / 客户页下拉共用 可记沟通项目们 这一个顺序。
 *   查沟通只用一句按项目取 MAX 的查询（候选再多也是 1 次，旧写法每个项目查 1 次）。
 *   包 3：系统写入（没人在场选）走 系统写沟通挂哪个项目：1 个挂它；几个挂最近在跟的并说明有几个；0 个回 null（按例外记在客户上）；
 *     可传「优先负责人」只在他名下挑、挑不到记客户上（不挂同事的项目）。三处缺口：上级代选「我还在跟」、重复咨询活跃支（没传项目时）、重复咨询沉睡支记材料（没分出去时）。
 * 时间全是按注入的固定「现在」往前挪出来的，不写死日历日期（红线 3）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 可记沟通项目们, 定沟通挂哪个项目, 沟通要选项目话 } from "@/lib/biz-core/follow-needs-project";
import { 最近在跟们, 系统写沟通挂哪个项目 } from "@/lib/project-core/follow-needs-project";
import { 本套名, 字典of } from "@/lib/project-core/nodes";
import { 跟进去处们 } from "@/lib/enterprise/customer-follow-feed";
import { 同号标题 } from "@/lib/project-core/same-number-mark";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 活跃支重复咨询 } from "@/lib/enterprise/repeat-inquiry-v1";
import { 记沉睡材料 } from "@/lib/enterprise/repeat-inquiry-v1-run";

const 天 = 86_400_000;
let 现在: Date, 我: string, 同事: string, 客户: string;
const 前 = (n: number) => new Date(现在.getTime() - n * 天);
const 后 = (n: number) => new Date(现在.getTime() + n * 天);
let 序 = 0;
const 项目 = (名: string, 更新前天: number, 补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: 名, customerId: 客户, ownerId: 我, creatorId: 我, phase: "商机", node: "明确需求", updatedAt: 前(更新前天), ...补 } });
const 记 = async (projectId: string, occurredAt: Date, 补: Record<string, unknown> = {}) => {
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: `聊了${++序}`, customerId: 客户, ownerId: 我, occurredAt, ...补 } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId, node: "明确需求" } });
  return f;
};
const 名们 = async (现 = 现在) => (await 可记沟通项目们({ id: 我 }, 客户, 现)).可记.map((p) => p.name);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.setSystemTime(new Date(Date.UTC(2000, 5, 1))); // 注入固定时钟（只换 Date），不用真实今天；用完在 afterEach 还原
  现在 = new Date();
  我 = (await prisma.user.create({ data: { email: "s1", name: "小王", title: "", role: "SALES", password: "x" } })).id;
  同事 = (await prisma.user.create({ data: { email: "s2", name: "小李", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 我, bizRole: "sales" }, { userId: 同事, bizRole: "sales" }] });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 我 } })).id;
});

afterEach(() => { vi.useRealTimers(); });

describe("包 1：候选项目最近在跟排第一", () => {
  it("沟通新的排前；没沟通的按项目更新时间和有沟通的一起排（更新晚于别人最近沟通的排前）", async () => {
    const 甲 = await 项目("甲", 90); // 更新很早，但 3 天前刚跟过
    await 记(甲.id, 前(3));
    await 项目("乙", 10); // 没沟通，10 天前更新
    const 丙 = await 项目("丙", 1); // 昨天更新，但最近一条沟通是 30 天前
    await 记(丙.id, 前(30));
    // 键：甲 3 天前、乙 10 天前、丙 30 天前（有沟通按沟通时间）
    // 守：有沟通的项目按最近一条沟通时间排、没有的按更新时间，两类混排；不是只看项目更新时间（那样会是 丙、乙、甲）
    expect(await 名们()).toEqual(["甲", "乙", "丙"]);
  });

  it("旧排法（项目更新时间）和新排法不同：更新时间最晚的不一定排第一（撤改动这条红）", async () => {
    const 旧新 = await 项目("刚改过没沟通的", 1);
    const 在跟 = await 项目("最近在跟的", 50);
    await 记(在跟.id, 前(0.5));
    expect(await 名们()).toEqual(["最近在跟的", "刚改过没沟通的"]);
    void 旧新;
  });

  it("不算沟通的不抬排名：待办 / 提醒、已删的、同号留痕、发生时间在「现在」之后的", async () => {
    const 甲 = await 项目("甲", 10);
    await 记(甲.id, 前(10));
    const 乙 = await 项目("乙", 20); // 只有这些不算数的 → 退回项目更新时间（20 天前）
    await 记(乙.id, 前(1), { type: "TASK" });
    await 记(乙.id, 前(1), { type: "REMIND" });
    await 记(乙.id, 前(1), { deletedAt: 前(0.1) });
    await 记(乙.id, 前(1), { title: `${同号标题}（重复咨询）` });
    await 记(乙.id, 后(5)); // 将来的
    const 丙 = await 项目("丙", 15);
    await 记(丙.id, 前(12));
    expect(await 名们()).toEqual(["甲", "丙", "乙"]);
  });

  it("沟通时间恰好相同：按项目更新时间再按 id，稳定不抖", async () => {
    const a = await 项目("甲", 5);
    const b = await 项目("乙", 2);
    const 同刻 = 前(4);
    await 记(a.id, 同刻);
    await 记(b.id, 同刻);
    expect(await 名们()).toEqual(["乙", "甲"]);
    expect(await 名们()).toEqual(["乙", "甲"]);
  });

  it("只在一个在推项目时不用查沟通；售后、已结束、公海的项目不进候选", async () => {
    await 项目("在推", 3);
    await 项目("结束", 1, { result: "丢单" });
    await 项目("公海", 1, { pooledAt: 前(1) });
    expect(await 名们()).toEqual(["在推"]);
  });

  it("定沟通挂哪个项目：几个仍要人选（不猜）、一个自动挂；顺序变了不改这条", async () => {
    const 甲 = await 项目("甲", 5);
    expect(await 定沟通挂哪个项目({ id: 我 }, 客户, null)).toEqual({ ok: true, projectId: 甲.id, 售后回访: false });
    await 项目("乙", 2);
    expect(await 定沟通挂哪个项目({ id: 我 }, 客户, null)).toEqual({ ok: false, error: 沟通要选项目话 });
  });

  it("边界：候选超过 20 个也排对（造 25 个，第 25 个最近在跟排第一）", async () => {
    for (let i = 1; i <= 24; i++) await 项目(`P${i}`, 100 + i);
    const 末 = await 项目("最近", 200);
    await 记(末.id, 前(0.1));
    const 们 = await 名们();
    expect(们).toHaveLength(25);
    expect(们[0]).toBe("最近");
    expect(们[1]).toBe("P1");
  });

  it("查沟通只发一句 SQL（按项目取 MAX），候选再多也不是每个项目查一次（旧写法 25 个候选 = 25 次 findFirst）", async () => {
    const ids: string[] = [];
    for (let i = 1; i <= 24; i++) ids.push((await 项目(`P${i}`, 100 + i)).id);
    const 末 = await 项目("最近", 200);
    ids.push(末.id);
    await 记(末.id, 前(0.1));
    await 记(ids[0], 前(5));
    await 记(ids[0], 前(2)); // 同一项目几条沟通只取最近一条
    let 次数 = 0;
    const 计数库 = { $queryRawUnsafe: ((...a: Parameters<typeof prisma.$queryRawUnsafe>) => { 次数++; return prisma.$queryRawUnsafe(...a); }) as typeof prisma.$queryRawUnsafe };
    const 出 = await 最近在跟们(ids, 现在, 计数库);
    expect(次数).toBe(1);
    expect(出.size).toBe(2);
    expect(出.get(末.id)).toBe(前(0.1).getTime());
    expect(出.get(ids[0])).toBe(前(2).getTime());
    expect((await 最近在跟们([], 现在, 计数库)).size).toBe(0);
    expect(次数).toBe(1); // 没有候选不查
  });

  it("客户页记沟通框的下拉来源（跟进去处们）：能记的在推项目带「记序」= 最近在跟的名次；记不了的不参与排、不带", async () => {
    await 项目("刚改过没沟通的", 1);
    const 在跟 = await 项目("最近在跟的", 50);
    await 记(在跟.id, 前(0.5));
    const 别人 = await 项目("同事的", 2, { ownerId: 同事, creatorId: 同事 });
    await 记(别人.id, 前(0.1));
    const 去处 = await 跟进去处们({ id: 我, role: "SALES" }, 客户, async (ids) => new Set(ids));
    const 序 = Object.fromEntries(去处.map((p) => [p.名, p.记序]));
    expect(序).toEqual({ 最近在跟的: 0, 刚改过没沟通的: 1, 同事的: undefined });
  });
});

describe("包 3：系统写入模式 系统写沟通挂哪个项目", () => {
  it("0 个在推项目：回 null（沟通按例外记在客户上）；结束 / 公海 / 待分配 / 已删的不算", async () => {
    await 项目("结束", 1, { result: "丢单" });
    await 项目("公海", 1, { pooledAt: 前(1) });
    await 项目("待分配", 1, { awaitAssignAt: 前(1) });
    await 项目("已删", 1, { deletedAt: 前(1) });
    expect(await 系统写沟通挂哪个项目(客户, 现在)).toMatchObject({ projectId: null, 在推数: 0 });
  });

  it("1 个：挂它，节点带上；几个：挂最近在跟的、回在推数；不管调的人能不能记（系统写没有人在场）", async () => {
    const 甲 = await 项目("甲", 5, { ownerId: 同事, creatorId: 同事, node: "明确需求" });
    expect(await 系统写沟通挂哪个项目(客户, 现在)).toMatchObject({ projectId: 甲.id, 在推数: 1, node: 本套名("明确需求", 字典of(true)) });
    const 乙 = await 项目("乙", 40);
    await 记(乙.id, 前(1));
    expect(await 系统写沟通挂哪个项目(客户, 现在)).toMatchObject({ projectId: 乙.id, 在推数: 2 });
  });
  it("优先负责人：只在负责人名下的在推项目里挑，挑不到回 null（不退到同事的项目）；传 null（客户没有负责人）一律回 null；不传不限", async () => {
    const 我的 = await 项目("我的", 40);
    const 同事的 = await 项目("同事的", 5, { ownerId: 同事, creatorId: 同事 });
    await 记(同事的.id, 前(1));
    expect(await 系统写沟通挂哪个项目(客户, 现在)).toMatchObject({ projectId: 同事的.id, 在推数: 2 });
    expect(await 系统写沟通挂哪个项目(客户, 现在, undefined, 我)).toMatchObject({ projectId: 我的.id, 在推数: 1, name: "我的" });
    await prisma.project.update({ where: { id: 我的.id }, data: { result: "丢单" } });
    expect(await 系统写沟通挂哪个项目(客户, 现在, undefined, 我)).toMatchObject({ projectId: null, 在推数: 0 });
    expect(await 系统写沟通挂哪个项目(客户, 现在, undefined, null)).toMatchObject({ projectId: null, 在推数: 0 });
  });
});

describe("包 3：三处缺口都走同一个判定", () => {
  it("重复咨询活跃支没传项目：客户名下有在推项目就挂最近在跟的那个（不建待办）；没有才记在客户上", async () => {
    const 负责人 = (await prisma.user.create({ data: { email: "o1", name: "负责人", title: "", role: "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: 负责人, bizRole: "sales" } });
    const 旧 = await 项目("旧", 30, { ownerId: 负责人, creatorId: 负责人 });
    const 新 = await 项目("新", 60, { ownerId: 负责人, creatorId: 负责人 });
    await 记(新.id, 前(1));
    const r = await 以谁的身份(我, () => 活跃支重复咨询({ 我: { id: 我, name: "小王" }, customerId: 客户, projectId: null, ownerId: 负责人, 现在 }));
    expect(r.触发).toBe(true);
    if (!r.触发) return;
    expect(r.todoId).toBeNull();
    const 链 = await prisma.followUpProject.findUnique({ where: { followUpId: r.followUpId } });
    expect(链?.projectId).toBe(新.id);
    expect(链?.projectId).not.toBe(旧.id);
    expect(await prisma.entRepeatTodo.count()).toBe(0);
    // 全结束 → 记在客户上
    await prisma.project.updateMany({ where: { customerId: 客户 }, data: { result: "丢单" } });
    const r2 = await 以谁的身份(我, () => 活跃支重复咨询({ 我: { id: 我, name: "小王" }, customerId: 客户, projectId: null, ownerId: 负责人, 现在: new Date(现在.getTime() + 3600_000) }));
    if (!r2.触发) throw new Error("应触发");
    expect(await prisma.followUpProject.count({ where: { followUpId: r2.followUpId } })).toBe(0);
  });
});

describe("包 3：重复咨询沉睡支记材料（没分出去时）", () => {
  it("客户名下还有在推项目就挂最近在跟的；一个都没有才记在客户上、不挂", async () => {
    const 甲 = await 项目("甲", 20);
    const 乙 = await 项目("乙", 50);
    await 记(乙.id, 前(1));
    const 果 = await 以谁的身份(我, () => 记沉睡材料({ id: 我, name: "小王" }, 客户, null, 我, "测试", { 渠道: "编的渠道" }, 现在));
    expect(果).toMatchObject({ 挂项目: "乙", 挂了: true }); // 文案要说挂到了哪个项目
    const f = await prisma.followUp.findFirstOrThrow({ where: { customerId: 客户, content: { contains: "来源：重复咨询" } } });
    expect((await prisma.followUpProject.findUnique({ where: { followUpId: f.id } }))?.projectId).toBe(乙.id);
    expect(甲.id).not.toBe(乙.id);
    await prisma.project.updateMany({ where: { customerId: 客户 }, data: { pooledAt: 前(1) } });
    expect(await 以谁的身份(我, () => 记沉睡材料({ id: 我, name: "小王" }, 客户, null, 我, "测试", {}, new Date(现在.getTime() + 60_000)))).toMatchObject({ 挂项目: null, 挂了: false });
    const 全 = await prisma.followUp.findMany({ where: { customerId: 客户, content: { contains: "来源：重复咨询" } }, orderBy: { createdAt: "asc" } });
    expect(全).toHaveLength(2);
    expect(await prisma.followUpProject.count({ where: { followUpId: 全[1].id } })).toBe(0);
  });
});
