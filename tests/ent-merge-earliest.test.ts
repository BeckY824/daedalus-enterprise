/** 合并取建档更早那家（E-1050）：四项取值、预览红格与说明、合并留痕、撤回恢复 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 看已删 } from "@/lib/enterprise/soft-delete-core";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 合并预览, 执行合并, 撤回合并 } from "@/lib/enterprise/customer-merge";

type 人 = { id: string; name: string; role: string };
let 乙: 人;
let 市场: 人;
let 序 = 0;
const 现在 = 1_800_000_000_000; // 固定时间戳，只用于排先后
const 早前 = (天: number) => new Date(现在 - 天 * 86_400_000);

async function 造人(email: string, name: string, role: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name, role };
}
async function 客户(补: Record<string, unknown> = {}) {
  序++;
  return (await raw.customer.create({
    data: { name: `测试客户${序}`, phone: "", salesOwnerId: 乙.id, contacts: { create: { name: `联系人${序}`, phone: `1390000${String(序).padStart(4, "0")}`, isPrimary: true } }, ...补 },
  })).id;
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  乙 = await 造人("yi", "乙", "SALES");
  市场 = await 造人("mk", "市场甲", "SALES");
  await raw.entMember.createMany({ data: [{ userId: 乙.id, bizRole: "sales" }, { userId: 市场.id, bizRole: "market" }] });
  await setSetting("business", { projectMode: true });
});
afterEach(async () => {
  await 等通知推完();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 读 = (id: string) => 看已删(() => raw.customer.findUniqueOrThrow({ where: { id }, include: { creator: true } }));

describe("四项取建档较早那家", () => {
  it("被并那家建档更早：创建人、渠道、触点、客户分配都取它；撤回换回原值；合并单记来源", async () => {
    const 渠道甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 渠道乙 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 渠道甲.id, attributionChannelId: 渠道甲.id, channelOwnerId: 乙.id, touchpoint: null, assignWay: "自持", creator: { create: { userId: 乙.id } } });
    const b = await 客户({ createdAt: 早前(9), channelId: 渠道乙.id, attributionChannelId: 渠道乙.id, channelOwnerId: 市场.id, touchpoint: null, assignWay: "非自持", creator: { create: { userId: 市场.id } } });
    const p = await 合并预览(prisma, a, b, 乙);
    expect(p.并排.find((x) => x.格 === "客户分配")).toMatchObject({ 留下: "自持", 并掉: "非自持", 不同: true, 标红: true });
    expect(p.取早).toMatchObject({ 按: "并掉", 不同: ["创建人", "来源渠道", "客户分配"] });
    expect(p.取早!.取.map((x) => x.值)).toEqual(["市场甲", "渠道乙", "非自持"]);
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await 读(a)).toMatchObject({ channelId: 渠道乙.id, attributionChannelId: 渠道乙.id, channelOwnerId: 市场.id, touchpoint: null, assignWay: "非自持", creator: { userId: 市场.id } });
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } });
    expect(JSON.parse(单.detail).取早).toMatchObject({ 按: "并掉", 来源: { 创建人: "并掉", 来源渠道: "并掉", 渠道触点: "留下", 客户分配: "并掉" } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 渠道甲.id, attributionChannelId: 渠道甲.id, channelOwnerId: 乙.id, touchpoint: null, assignWay: "自持", creator: { userId: 乙.id } });
  });

  it("建档时间相同、编号小的那家关联记录更晚：判编号大的那家更早（编号只作最后参考）", async () => {
    const 同刻 = 早前(5);
    const a = await 客户({ createdAt: 同刻, customerNo: 7001, assignWay: "自持", contacts: { create: { name: "晚联系人", phone: "13900070001", isPrimary: true, createdAt: 早前(1) } } });
    const b = await 客户({ createdAt: 同刻, customerNo: 7002, assignWay: "非自持", contacts: { create: { name: "早联系人", phone: "13900070002", isPrimary: true, createdAt: 早前(3) } } });
    const p = await 合并预览(prisma, a, b, 乙);
    expect(p.取早).toMatchObject({ 按: "并掉", 不同: ["客户分配"] });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "非自持" });
  });

  it("留下那家建档更早：四项都不动；只有客户分配不同也出说明、不要求勾选", async () => {
    const a = await 客户({ createdAt: 早前(9), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(1), assignWay: "非自持" });
    const p = await 合并预览(prisma, a, b, 乙);
    expect(p.要勾选).toBe(false);
    expect(p.取早).toMatchObject({ 按: "留下", 不同: ["客户分配"] });
    expect(p.取早!.取).toEqual([{ 格: "客户分配", 值: "自持" }]);
    expect((await 执行合并(prisma, a, b, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "自持" });
  });

  it("合并后留下那家的值又被改过：撤回不覆盖，写进没还原", async () => {
    const a = await 客户({ createdAt: 早前(1), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(9), assignWay: "非自持" });
    const r = await 执行合并(prisma, a, b, 乙);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await raw.customer.update({ where: { id: a }, data: { assignWay: "出公海归您" } });
    const u = await 撤回合并(prisma, r.mergeId, 乙);
    expect(u.ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "出公海归您" });
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } });
    expect(JSON.parse(单.undoLeft ?? "{}").没还原).toContainEqual({ 类: "客户资料", id: "客户分配", 原因: "合并之后被改过，保留现在的值" });
  });

  it("更早那家是空的：不拿空盖有值的", async () => {
    const a = await 客户({ createdAt: 早前(1), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(9), assignWay: null });
    expect((await 执行合并(prisma, a, b, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "自持" });
  });

  it("渠道 + 触点成对取：更早家「渠道X + 触点空」vs 留下家「渠道空 + 公司资源」→ 合后渠道X、触点空", async () => {
    const x = await raw.channel.create({ data: { name: "渠道X", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: null, touchpoint: "公司资源" });
    const b = await 客户({ createdAt: 早前(9), channelId: x.id, touchpoint: null });
    expect((await 执行合并(prisma, a, b, 乙, { 已核对: true })).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: x.id, touchpoint: null });
  });

  it("渠道 + 触点成对取：更早家「渠道空 + 客户介绍」vs 留下家「渠道Y + 触点空」→ 合后渠道空、客户介绍；撤回还原", async () => {
    const y = await raw.channel.create({ data: { name: "渠道Y", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: y.id, attributionChannelId: y.id, channelOwnerId: 市场.id, touchpoint: null });
    const b = await 客户({ createdAt: 早前(9), channelId: null, touchpoint: "客户介绍" });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await 读(a)).toMatchObject({ channelId: null, attributionChannelId: null, channelOwnerId: null, touchpoint: "客户介绍" });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: y.id, attributionChannelId: y.id, channelOwnerId: 市场.id, touchpoint: null });
  });

  it("渠道归属一起换：并掉那家没记渠道负责人时取它渠道的负责人；归属渠道跟着换，撤回三列一起还原", async () => {
    const 甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 乙渠 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id });
    const b = await 客户({ createdAt: 早前(9), channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: null });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await 读(a)).toMatchObject({ channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id });
  });

  it("合并后单改了渠道负责人：撤回时渠道组整组保留现在的值、进没还原", async () => {
    const 甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 乙渠 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id });
    const b = await 客户({ createdAt: 早前(9), channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await raw.customer.update({ where: { id: a }, data: { channelOwnerId: 乙.id } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 乙.id });
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } });
    expect(JSON.parse(单.undoLeft ?? "{}").没还原).toContainEqual({ 类: "客户资料", id: "来源渠道", 原因: "合并之后被改过，保留现在的值" });
  });

  it("同一渠道：更早家（X，触点空）并进留下家（X，公司资源）→ 合后仍是（X，公司资源）", async () => {
    const x = await raw.channel.create({ data: { name: "渠道X", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: x.id, attributionChannelId: x.id, channelOwnerId: 市场.id, touchpoint: "公司资源" });
    const b = await 客户({ createdAt: 早前(9), channelId: x.id, attributionChannelId: x.id, channelOwnerId: 市场.id, touchpoint: null });
    expect((await 执行合并(prisma, a, b, 乙, { 已核对: true })).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: x.id, touchpoint: "公司资源" });
  });

  it("合并后只改了触点：撤回时渠道三列一起保留、来源渠道和渠道触点都进没还原", async () => {
    const 甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 乙渠 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id, touchpoint: null });
    const b = await 客户({ createdAt: 早前(9), channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id, touchpoint: "客户介绍" });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await raw.customer.update({ where: { id: a }, data: { touchpoint: "公司资源" } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id, touchpoint: "公司资源" });
    const 没 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } })).undoLeft ?? "{}").没还原;
    expect(没).toContainEqual({ 类: "客户资料", id: "来源渠道", 原因: "合并之后被改过，保留现在的值" });
    expect(没).toContainEqual({ 类: "客户资料", id: "渠道触点", 原因: "合并之后被改过，保留现在的值" });
  });

  it("旧单有「改.来源渠道」但没有「渠道组」：撤回不崩，来源渠道进没还原", async () => {
    const 甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 乙渠 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id });
    const b = await 客户({ createdAt: 早前(9), channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const 单 = await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } });
    const 明 = JSON.parse(单.detail);
    expect(明.取早.渠道组).toBeTruthy();
    delete 明.取早.渠道组;
    await raw.entCustomerMerge.update({ where: { id: r.mergeId }, data: { detail: JSON.stringify(明) } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 乙渠.id });
    const 没 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } })).undoLeft ?? "{}").没还原;
    expect(没).toContainEqual({ 类: "客户资料", id: "来源渠道", 原因: "合并之后被改过，保留现在的值" });
  });

  it("合并后有人改了创建人：撤回保留现值并记进没还原", async () => {
    const a = await 客户({ createdAt: 早前(1), creator: { create: { userId: 乙.id } } });
    const b = await 客户({ createdAt: 早前(9), creator: { create: { userId: 市场.id } } });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    await raw.customerCreator.update({ where: { customerId: a }, data: { userId: 乙.id } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ creator: { userId: 乙.id } });
    const 没 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } })).undoLeft ?? "{}").没还原;
    expect(没).toContainEqual({ 类: "客户资料", id: "创建人", 原因: "合并之后被改过，保留现在的值" });
  });

  it("留下那家原来没有创建人行：撤回后那行被删掉", async () => {
    const a = await 客户({ createdAt: 早前(1) });
    const b = await 客户({ createdAt: 早前(9), creator: { create: { userId: 市场.id } } });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(await 读(a)).toMatchObject({ creator: { userId: 市场.id } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await raw.customerCreator.findUnique({ where: { customerId: a } })).toBeNull();
  });

  it("老单 detail 完全没有取早字段：撤回成功", async () => {
    const a = await 客户({ createdAt: 早前(1), assignWay: "自持" });
    const b = await 客户({ createdAt: 早前(9), assignWay: "非自持" });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const 明 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } })).detail);
    expect(明.取早).toBeTruthy();
    delete 明.取早;
    await raw.entCustomerMerge.update({ where: { id: r.mergeId }, data: { detail: JSON.stringify(明) } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "非自持" });
  });

  it("只换了来源渠道、触点两家一样；合并后只改触点：撤回整组保留，来源渠道进没还原", async () => {
    const 甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 乙渠 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id, touchpoint: "客户介绍" });
    const b = await 客户({ createdAt: 早前(9), channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id, touchpoint: "客户介绍" });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const 明 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } })).detail);
    expect(明.取早.改.渠道触点).toBeUndefined();
    expect(明.取早.渠道组.写下.touchpoint).toBe("客户介绍");
    await raw.customer.update({ where: { id: a }, data: { touchpoint: "公司资源" } });
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id, touchpoint: "公司资源" });
    const 没 = JSON.parse((await raw.entCustomerMerge.findUniqueOrThrow({ where: { id: r.mergeId } })).undoLeft ?? "{}").没还原;
    expect(没).toContainEqual({ 类: "客户资料", id: "来源渠道", 原因: "合并之后被改过，保留现在的值" });
  });

  it("只换了来源渠道、触点没变、合并后没人动：撤回渠道照常还原", async () => {
    const 甲 = await raw.channel.create({ data: { name: "渠道甲", channelOwnerId: 乙.id } });
    const 乙渠 = await raw.channel.create({ data: { name: "渠道乙", channelOwnerId: 市场.id } });
    const a = await 客户({ createdAt: 早前(1), channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id, touchpoint: "客户介绍" });
    const b = await 客户({ createdAt: 早前(9), channelId: 乙渠.id, attributionChannelId: 乙渠.id, channelOwnerId: 市场.id, touchpoint: "客户介绍" });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect((await 撤回合并(prisma, r.mergeId, 乙)).ok).toBe(true);
    expect(await 读(a)).toMatchObject({ channelId: 甲.id, attributionChannelId: 甲.id, channelOwnerId: 乙.id, touchpoint: "客户介绍" });
  });

  it("判较早不受回收站记录影响：被并那家只有回收站里的联系人更早，仍判留下那家更早", async () => {
    const 同刻 = 早前(20);
    const a = await 客户({ createdAt: 同刻, assignWay: "自持", contacts: { create: { name: "甲联系人", phone: "13900080001", isPrimary: true, createdAt: 早前(8) } } });
    const b = await 客户({ createdAt: 同刻, assignWay: "非自持", contacts: { create: { name: "乙联系人", phone: "13900080002", isPrimary: true, createdAt: 早前(2) } } });
    await raw.contact.create({ data: { customerId: b, name: "回收站联系人", phone: "13900080003", createdAt: 早前(15), deletedAt: 早前(1) } });
    const p = await 合并预览(prisma, a, b, 乙);
    expect(p.取早).toMatchObject({ 按: "留下" });
    const r = await 执行合并(prisma, a, b, 乙, { 已核对: true });
    expect(r.ok).toBe(true);
    expect(await 读(a)).toMatchObject({ assignWay: "自持" });
  });
});

describe("预览建档日按北京日（T-0353）", () => {
  it("建档时刻在 UTC 前一天 17:00–24:00 = 北京次日：预览显示北京日，不差一天；固定时刻不取真实今天", async () => {
    // 固定瞬间：某日 UTC 20:30 = 北京次日 04:30；另一家 UTC 15:59 = 北京同日 23:59
    const 跨日 = new Date(现在 - (现在 % 86_400_000) + 20.5 * 3_600_000);
    const 同日末 = new Date(现在 - (现在 % 86_400_000) + 15.98 * 3_600_000);
    const a = await 客户({ createdAt: 跨日 });
    const b = await 客户({ createdAt: 同日末 });
    const 北京日 = (d: Date) => new Date(d.getTime() + 8 * 3_600_000).toISOString().slice(0, 10);
    const 行 = (await 合并预览(prisma, a, b, 乙)).并排.find((x) => x.格 === "建档时间")!;
    expect(行.留下).toBe(北京日(跨日));
    expect(行.并掉).toBe(北京日(同日末));
    expect(行.留下).not.toBe(跨日.toISOString().slice(0, 10));
  });
});
