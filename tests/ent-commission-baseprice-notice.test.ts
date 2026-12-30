/**
 * E-534 / M-提成-01：没填底价的项目进到订单不拦，改成提醒负责人（站内，同一项目只发一次）；存量补发脚本的规矩。
 * 手动（改项目节点 收口）、导入（改项目）都经 改项目节点，两条入口各钉一条；占位 / 公海 / 停用负责人不发。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 改项目节点 } from "@/lib/project/node-write";
import { 补底价键, 读底价提示, 读项目提成, 存项目底价 } from "@/packs/finance/lib/commission-db";
import { 补发补底价提醒 } from "@/packs/finance/lib/commission-baseprice-resend";
import { 读组织 } from "@/lib/enterprise/org";
import { 改项目, 读项目, 建项目 } from "@/lib/enterprise-import/project-target";

let 乙: string, 客户: string;
let 序 = 0;
const 建人 = async (email: string, 补: Record<string, unknown> = {}) => (await raw.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", ...补 } })).id;
const 项目 = async (补: Record<string, unknown> = {}) =>
  (await raw.project.create({ data: { name: `项目${++序}`, customerId: 客户, ownerId: 乙, creatorId: 乙, phase: "商机", node: "方案报价", ...补 } })).id;
const 手动进订单 = (id: string) =>
  raw.$transaction((tx) => 改项目节点(tx, {
    projectId: id, 从: { phase: "商机", node: "方案报价", result: null }, 到: { phase: "订单", node: "生产备货", result: null },
    操作人: { id: 乙 }, 另写: {}, 留痕: { userId: 乙 },
  }));
const 提醒们 = (projectId: string) => raw.entNotice.findMany({ where: { dedupeKey: 补底价键(projectId) } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = await 建人("yi");
  客户 = (await raw.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 乙 } })).id;
});
afterEach(async () => { await 等通知推完(); vi.unstubAllEnvs(); 忘掉企业版范围(); invalidateSettingsCache(); });

describe("进订单没底价：提醒负责人，不拦", () => {
  it("手动进订单、没提成行：项目照进订单，负责人 1 条站内提醒，链接去项目页，不推飞书", async () => {
    const id = await 项目();
    await 手动进订单(id);
    expect(await raw.project.findUniqueOrThrow({ where: { id } })).toMatchObject({ phase: "订单", node: "生产备货" });
    const 们 = await 提醒们(id);
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ userId: 乙, link: `/projects/${id}?card=project-commission-fold#project-commission-fold`, feishuStatus: "没推" });
    expect(们[0].title).toContain("已进订单，还没填项目底价，请补上");
  });

  it("提成行在、底价为空：同样提醒；填了底价：不发", async () => {
    const 空 = await 项目();
    await raw.entCommission.create({ data: { projectId: 空, basePrice: null } });
    await 手动进订单(空);
    expect(await 提醒们(空)).toHaveLength(1);
    const 有 = await 项目();
    await raw.entCommission.create({ data: { projectId: 有, basePrice: 5000 } });
    await 手动进订单(有);
    expect(await 提醒们(有)).toHaveLength(0);
  });

  it("导入进订单没底价：导入单不计提成、不催（T-1143）；之后手动再进 1 条", async () => {
    const id = await 项目();
    await prisma.$transaction(async (tx) => 改项目(tx, id, { stage: "生产备货", status: "OPEN" }, (await 读项目(tx, id))!, "2026-11-29T03:00:00.000Z", 乙));
    expect(await 提醒们(id)).toHaveLength(0);
    await raw.project.update({ where: { id }, data: { phase: "商机", node: "方案报价" } });
    await 手动进订单(id);
    expect(await 提醒们(id)).toHaveLength(1);
  });

  it("待分配占位、公海里、负责人停用：不发", async () => {
    const 占位 = await 项目({ awaitAssignAt: new Date("2026-12-01T00:00:00Z") });
    const 公海 = await 项目({ pooledAt: new Date("2026-11-01T00:00:00Z") });
    const 停 = await 建人("off", { active: false });
    const 停用 = await 项目({ ownerId: 停 });
    for (const id of [占位, 公海, 停用]) { await 手动进订单(id); expect(await 提醒们(id)).toHaveLength(0); }
  });
});

describe("提成卡：待补底价", () => {
  const 卡 = async (id: string) => {
    const p = await raw.project.findUniqueOrThrow({ where: { id } });
    return (await 读项目提成({ id: 乙, role: "ADMIN" }, p, [], null, (u) => u, raw))!;
  };
  it("订单阶段没底价 = 待补底价；有底价、不在订单 = 没有", async () => {
    const 订单 = await 项目({ phase: "订单", node: "生产备货" });
    expect((await 卡(订单)).待补底价).toBe(true);
    await raw.entCommission.create({ data: { projectId: 订单, basePrice: 1 } });
    expect((await 卡(订单)).待补底价).toBeUndefined();
    expect((await 卡(await 项目())).待补底价).toBeUndefined();
  });
});

describe("进订单底价提醒按项目只发一次（E-562）", () => {
  it("进订单 1 条；退回线索再进订单不再发；换了负责人再进也不发；填底价后标已读", async () => {
    await raw.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
    const id = await 项目();
    await 手动进订单(id);
    expect(await 提醒们(id)).toHaveLength(1);
    await raw.project.update({ where: { id }, data: { phase: "线索", node: "潜客培育" } });
    await 手动进订单(id);
    expect(await 提醒们(id)).toHaveLength(1);
    const 丙 = await 建人("bing");
    await raw.project.update({ where: { id }, data: { phase: "商机", node: "方案报价", ownerId: 丙 } });
    await 手动进订单(id);
    expect(await 提醒们(id)).toHaveLength(1);
    expect((await 提醒们(id))[0].readAt).toBeNull();
    // 负责人换回乙（只有负责人能填底价）
    await raw.project.update({ where: { id }, data: { ownerId: 乙 } });
    expect((await 存项目底价({ id: 乙, role: "SALES" } as never, id, 5000)).ok).toBe(true);
    expect((await 提醒们(id))[0].readAt).not.toBeNull();
  });
});

describe("项目头部的没填底价标记：谁能打开项目谁看得到，不受提成卡范围限制（E-560）", () => {
  const 读 = async (id: string, me: { id: string; role: string }) => {
    const p = await raw.project.findUniqueOrThrow({ where: { id } });
    const org = await 读组织();
    return { 卡: await 读项目提成(me as never, p, [], org, (u) => u, raw), 标: await 读底价提示(me as never, p, org, raw) };
  };
  it("销售教练：看不到提成卡，头部标记照样有；负责人本人有且能填；填了底价、实际提成已固定、不在订单都没有", async () => {
    const 教练 = await 建人("coach");
    await raw.entMember.create({ data: { userId: 教练, bizRole: "coach" } });
    await raw.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
    const 订单 = await 项目({ phase: "订单", node: "生产备货" });
    const 教练看 = await 读(订单, { id: 教练, role: "SALES" });
    expect(教练看.卡).toBeNull();
    expect(教练看.标).toEqual({ 能填: false });
    expect((await 读(订单, { id: 乙, role: "SALES" })).标).toEqual({ 能填: true });
    expect((await 读(await 项目(), { id: 教练, role: "SALES" })).标).toBeNull();
    await raw.entCommission.create({ data: { projectId: 订单, basePrice: 1 } });
    expect((await 读(订单, { id: 教练, role: "SALES" })).标).toBeNull();
    const 固定 = await 项目({ phase: "订单", node: "生产备货" });
    await raw.entCommission.create({ data: { projectId: 固定, basePrice: null, fixedAt: new Date(), fixedBase: 0, fixedRateBase: 2, fixedRatePremium: 30, fixedDeal: 100, fixedTotal: 1 } });
    expect((await 读(固定, { id: 乙, role: "SALES" })).标).toBeNull();
  });
});

describe("导入新建订单阶段项目 / 填底价 / 撤回", () => {
  const 建 = (ownerId: string | null) =>
    prisma.$transaction((tx) => 建项目(tx, { name: `导入${++序}`, customerId: 客户, stage: "生产备货", status: "OPEN", ownerId }, "2026-11-29T03:00:00.000Z", undefined, 乙));
  it("建项目直接落订单是导入单：有没有负责人都不催（T-1143）", async () => {
    const 有 = await 建(乙);
    expect(await 提醒们(有)).toHaveLength(0);
    const 无 = await 建(null);
    expect(await 提醒们(无)).toHaveLength(0);
  });
  it("负责人填上底价：提醒标已读", async () => {
    const id = await 项目();
    await 手动进订单(id);
    expect((await 提醒们(id))[0].readAt).toBeNull();
    await raw.entMember.create({ data: { userId: 乙, bizRole: "sales" } });
    const r = await 存项目底价({ id: 乙, role: "SALES" } as never, id, 5000);
    expect(r.ok).toBe(true);
    expect((await 提醒们(id))[0].readAt).not.toBeNull();
  });
});

describe("存量补发（脚本核心）", () => {
  const S = new Date("2026-10-30T00:00:00+08:00");
  const 记进订单 = (projectId: string, at: string, 补: Record<string, unknown> = {}) =>
    raw.projectNodeLog.create({ data: { projectId, userId: 乙, at: new Date(at), fromPhase: "商机", fromNode: "方案报价", toPhase: "订单", toNode: "生产备货", kind: "node", ...补 } });
  it("--dry 只数不写；正式写按负责人在职、没底价、订单阶段，一项目一条；重跑 0 新记", async () => {
    const 要 = await 项目({ phase: "订单", node: "生产备货" });
    const 底价空行 = await 项目({ phase: "订单", node: "生产备货" });
    await raw.entCommission.create({ data: { projectId: 底价空行, basePrice: null } });
    await 记进订单(底价空行, "2026-11-10T00:00:00Z");
    const 有底价 = await 项目({ phase: "订单", node: "生产备货" });
    await raw.entCommission.create({ data: { projectId: 有底价, basePrice: 9 } });
    await 项目({ phase: "商机" });
    const 停 = await 建人("off", { active: false });
    await 项目({ phase: "订单", node: "生产备货", ownerId: 停 });
    const 干 = await raw.$transaction((tx) => 补发补底价提醒(tx, false, S));
    expect(干).toEqual({ 符合: 2, 新记: 0, 来源: { 节点记录: 1, 创建时间: 1 } });
    expect(await raw.entNotice.count()).toBe(0);
    const 行: string[] = [];
    const 写 = await raw.$transaction((tx) => 补发补底价提醒(tx, true, S, (id, 新) => 行.push(`${id}:${新}`)));
    expect(写).toMatchObject({ 符合: 2, 新记: 2 });
    expect(行.sort()).toEqual([`${要}:true`, `${底价空行}:true`].sort());
    expect(await 提醒们(要)).toHaveLength(1);
    expect(await 提醒们(有底价)).toHaveLength(0);
    expect(await raw.$transaction((tx) => 补发补底价提醒(tx, true, S))).toMatchObject({ 符合: 2, 新记: 0 });
    expect(await raw.entNotice.count()).toBe(2);
  });

  it("--since 之前进订单的不选；多次进订单取最近一次；转让行不算；没记录的按创建时间", async () => {
    const 早 = await 项目({ phase: "订单", node: "生产备货" });
    await 记进订单(早, "2026-10-29T15:59:00Z"); // 北京 10-29 23:59
    const 晚 = await 项目({ phase: "订单", node: "生产备货" });
    await 记进订单(晚, "2026-10-29T16:00:00Z"); // 北京 10-30 00:00，含
    const 再进 = await 项目({ phase: "订单", node: "生产备货" });
    await 记进订单(再进, "2026-09-01T00:00:00Z");
    await 记进订单(再进, "2026-11-20T00:00:00Z");
    const 仅转让 = await 项目({ phase: "订单", node: "生产备货" });
    await 记进订单(仅转让, "2026-09-01T00:00:00Z");
    await 记进订单(仅转让, "2026-11-20T00:00:00Z", { kind: "transfer", fromPhase: "订单" });
    const 老导入 = await 项目({ phase: "订单", node: "生产备货" });
    await raw.project.update({ where: { id: 老导入 }, data: { createdAt: new Date("2026-08-01T00:00:00Z") } });
    const 干 = await raw.$transaction((tx) => 补发补底价提醒(tx, false, S));
    expect(干).toEqual({ 符合: 2, 新记: 0, 来源: { 节点记录: 2, 创建时间: 0 } });
    const 行: string[] = [];
    await raw.$transaction((tx) => 补发补底价提醒(tx, true, S, (id) => 行.push(id)));
    expect(行.sort()).toEqual([晚, 再进].sort());
    expect(await 提醒们(早)).toHaveLength(0);
    expect(await 提醒们(仅转让)).toHaveLength(0);
    expect(await 提醒们(老导入)).toHaveLength(0);
  });

  it("补发文案分两类（E-564）：没结局 = 还没填底价；交付结清 = 已结清只差底价；都带项目名；进订单实时发的那条不变", async () => {
    const 没结局 = await 项目({ phase: "订单", node: "生产备货", name: "甲项目" });
    const 结清 = await 项目({ phase: "订单", node: "生产备货", name: "乙项目", result: "交付结清" });
    const 旧名 = await 项目({ phase: "订单", node: "生产备货", name: "丙项目", result: "成功交付" });
    await raw.$transaction((tx) => 补发补底价提醒(tx, true, S));
    expect((await 提醒们(没结局))[0].title).toBe("项目「甲项目」还没填底价，请补上");
    expect((await 提醒们(结清))[0].title).toBe("项目「乙项目」已经结清，只差底价，补上才算得出提成");
    expect((await 提醒们(旧名))[0].title).toBe("项目「丙项目」已经结清，只差底价，补上才算得出提成");
    const 实时 = await 项目({ name: "丁项目" });
    await 手动进订单(实时);
    expect((await 提醒们(实时))[0].title).toBe("项目「丁项目」已进订单，还没填项目底价，请补上");
  });

  it("since 无效报错；脚本没给 --since 报错退出", async () => {
    await expect(raw.$transaction((tx) => 补发补底价提醒(tx, false, new Date("x")))).rejects.toThrow("since");
    const { spawnSync } = await import("node:child_process");
    const r = spawnSync("npx", ["tsx", "scripts/ent-commission-baseprice-notice.ts", "--dry"], { env: { ...process.env, CRM_ENTERPRISE: "1" }, encoding: "utf8" });
    expect(r.status).toBe(2);
    expect(r.stderr).toContain("--since");
  });
});
