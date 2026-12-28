/**
 * 客户导入碰到停用渠道、短号（T-1393）：停用的预览标出、不自动挂，原文进备注，可改选；预览后才停用的落库时也不挂；
 * 不到 10 位的号不参与查重，预览提一句，照导。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 预览导入, 执行导入, type 导入方案 } from "@/app/(app)/customers/import-actions";
import { 字段表, 猜列 } from "@/lib/import/fields";
import { 改动键 } from "@/lib/import/plan";
import { getBusiness } from "@/lib/business";
import { 清空暂存 } from "@/lib/import/staging";

let 抖音: string;
let 停号: string;
let 开号: string;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  清空暂存();
  invalidateSettingsCache();
  忘掉企业版范围();
  const 老板 = (await prisma.user.create({ data: { email: "boss", name: "老板", title: "", role: "ADMIN", password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: 老板, bizRole: "director" } });
  mocks.user = { ...mocks.user, id: 老板 };
  抖音 = (await prisma.entChannelMain.create({ data: { name: "抖音", ownerId: 老板, sort: 1 } })).id;
  const 建 = async (name: string, active: boolean) =>
    (await prisma.channel.create({ data: { name, platform: "抖音", mainId: 抖音, channelOwnerId: 老板, active } })).id;
  停号 = await 建("抖音|旧号", false);
  开号 = await 建("抖音|官方号", true);
});
afterEach(() => vi.unstubAllEnvs());

async function 方案(数据: string[][], 表头 = ["客户名称", "手机号", "来源渠道"]): Promise<导入方案> {
  return { 表头, 数据, 映射: 猜列(表头, 字段表(await getBusiness())), 重复行: "跳过" };
}
async function 预(p: 导入方案) {
  const r = await 预览导入(p);
  if (!r.ok) throw new Error(r.error);
  return r.预览;
}
const 导 = async (p: 导入方案) => expect(await 执行导入(p, "a.xlsx")).toMatchObject({ ok: true });
const 客 = (name: string) => prisma.customer.findFirstOrThrow({ where: { name } });
const 停用行 = (看: Awaited<ReturnType<typeof 预>>) => 看.待复核.filter((q) => q.标 === "已停用").map((q) => q.原值);

describe("导入：停用渠道与短号（T-1393）", () => {
  it("停用的子渠道：预览标出、给可改选的名单（不含停用的），改选了就按改选的挂（有子渠道列也认）", async () => {
    const p = await 方案([["甲", "13900000001", "抖音", "旧号"]], ["客户名称", "手机号", "来源渠道", "子渠道"]);
    const 看 = await 预(p);
    expect(停用行(看)).toEqual(["抖音|旧号"]);
    expect(看.可选渠道).toEqual(["抖音|官方号"]);
    const 改 = { ...p, 改过: { [改动键(p.映射.indexOf("channelName"), "抖音|旧号")]: "抖音|官方号" } };
    expect(停用行(await 预(改))).toEqual([]);
    await 导(改);
    expect((await 客("甲")).channelId).toBe(开号);
  });

  it("主渠道停用、子渠道自己没停：按停用算", async () => {
    await prisma.entChannelMain.update({ where: { id: 抖音 }, data: { active: false } });
    const p = await 方案([["甲", "13900000001", "抖音|官方号"]]);
    expect(停用行(await 预(p))).toEqual(["抖音|官方号"]);
    await 导(p);
    expect((await 客("甲")).channelId).toBeNull();
  });

  it("启用的渠道照旧：不标、不给改选名单，挂上", async () => {
    const p = await 方案([["甲", "13900000001", "抖音|官方号"]]);
    const 看 = await 预(p);
    expect(停用行(看)).toEqual([]);
    expect(看.可选渠道).toBeUndefined();
    await 导(p);
    expect((await 客("甲")).channelId).toBe(开号);
  });

  it("停用的不改选：渠道留空，原文进备注，停用渠道上不挂人", async () => {
    await 导(await 方案([["甲", "13900000001", "抖音|旧号"]]));
    const c = await 客("甲");
    expect(c.channelId).toBeNull();
    expect(c.remark ?? "").toContain("抖音|旧号");
    expect(await prisma.customer.count({ where: { channelId: 停号 } })).toBe(0);
  });

  it("预览时启用、落库前才停用：不挂，原文进备注", async () => {
    const p = await 方案([["甲", "13900000001", "抖音|官方号"]]);
    expect(停用行(await 预(p))).toEqual([]);
    await prisma.channel.update({ where: { id: 开号 }, data: { active: false } });
    await 导(p);
    const c = await 客("甲");
    expect(c.channelId).toBeNull();
    expect(c.remark ?? "").toContain("抖音|官方号");
  });

  it("不到 10 位的号：预览说几行、第几行，照样导进来", async () => {
    const p = await 方案([["甲", "13900000001", ""], ["乙", "1390000", ""]]);
    const 看 = await 预(p);
    expect(看).toMatchObject({ 新建: 2, 短号: 1, 短号行号: [3] });
    await 导(p);
    // 企业版客户没有电话字段（E-260），号落在主联系人上
    expect(await prisma.contact.count({ where: { customerId: (await 客("乙")).id, phone: "1390000" } })).toBe(1);
  });
});
