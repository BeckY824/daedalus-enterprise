/**
 * T-0926：导入和待确认的移交碰上。现负责人自己发起了移交、还没了结时：
 *   - 撤回导入换的负责人：这一行不撤，原因进「留下」明细
 *   - 再导入 / 定冲突采用原系统要把负责人换走：负责人这一格不写、原因进「没写进去的」，其余格照写；移交了结后再导能换
 * 人名、客户名都是编造的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 写一批 } from "@/lib/enterprise-import/apply";
import { 撤回一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 换适配器, 现成适配器 } from "@/lib/enterprise-import/adapter";
import { 同步一次, 拉全量试跑 } from "@/lib/enterprise-import/sync";
import type { 原始记录 } from "@/lib/enterprise-import/types";

const 我 = { id: "tester-id", name: "测试员" };
const 客户 = (id: string, 名称: string, 电话: string, 负责人: string, 备注 = ""): 原始记录 => ({ 实体: "customer", 外部ID: id, 字段: { 客户名称: 名称, 手机号码: 电话, 客户负责人: 负责人, 备注 } });
const 一号 = (负责人: string, 备注 = "") => 客户("fs-1", "杭州云帆科技有限公司", "13800000001", 负责人, 备注);
const 二号 = (负责人: string, 备注 = "") => 客户("fs-2", "宁波海川贸易", "13800000002", 负责人, 备注);
let 飞书: 原始记录[] = [], 起 = 0, 次 = 0;

const 人 = async (名: string) => (await prisma.user.findFirstOrThrow({ where: { name: 名 } })).id;
const 查 = (名: string) => prisma.customer.findFirstOrThrow({ where: { name: 名 } });
const 云帆 = () => 查("杭州云帆科技有限公司"), 海川 = () => 查("宁波海川贸易");
const 挂移交 = async (from: string, to: string) => prisma.entHandover.create({
  data: { kind: "转让", fromUserId: await 人(from), toUserId: await 人(to), byUserId: await 人(from), customerIds: JSON.stringify([(await 云帆()).id]), counts: JSON.stringify({ 客户: 1 }) },
});
/** 每次往后推一小时：同步间隔够，时钟由起跑那刻推出来 */
const 同步 = async () => {
  const r = await 同步一次("feishu", { 用户: 我, 现在: new Date(起 + ++次 * 3_600_000) });
  expect(r.结果).toBe("成功");
  return prisma.entImportBatch.findUniqueOrThrow({ where: { id: r.批次Id! } });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  起 = Date.now();
  次 = 0;
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  for (const [email, name] of [["zw@x", "张伟"], ["ln@x", "李娜"], ["wq@x", "王强"]]) {
    const u = await prisma.user.create({ data: { email, name, title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  }
  飞书 = [一号("张伟"), 二号("张伟")];
  换适配器("feishu", new 现成适配器("feishu", () => 飞书.map((r) => ({ ...r, 字段: { ...r.字段 } }))));
  const { 批次Id } = await 拉全量试跑("feishu", 我.id);
  expect((await 写一批(批次Id, 我)).完了).toBe(true);
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { 换适配器("feishu", null); vi.unstubAllEnvs(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("撤回导入换的负责人", () => {
  it("导入换上的负责人已发起移交：这一行不撤、写原因，别的行照撤", async () => {
    飞书 = [一号("李娜"), 二号("李娜")];
    const 批 = await 同步();
    expect((await 云帆()).salesOwnerId).toBe(await 人("李娜"));
    const h = await 挂移交("李娜", "王强");
    const r = await 撤回一批(批.id, 我);
    expect(r.留下).toHaveLength(1);
    expect(r.留下[0]).toMatchObject({ 实体: "customer", 外部ID: "fs-1", 原因: expect.stringMatching(/已经发起移交，还没了结.*撤回移交/) });
    expect([(await 云帆()).salesOwnerId, (await 海川()).salesOwnerId]).toEqual([await 人("李娜"), await 人("张伟")]);
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
  });
});

describe("导入把负责人换走", () => {
  it("现负责人已发起移交：负责人不换、写原因，备注照写；别的行照换；移交撤回后同一份再导能换", async () => {
    const h = await 挂移交("张伟", "王强");
    飞书 = [一号("李娜", "新备注"), 二号("李娜")];
    const 批 = await 同步();
    expect(await 云帆()).toMatchObject({ salesOwnerId: await 人("张伟"), remark: "新备注" });
    expect((await 海川()).salesOwnerId).toBe(await 人("李娜"));
    const 明细 = JSON.parse(批.note!) as { 外部ID: string; 原因: string }[];
    expect(明细).toHaveLength(1);
    expect(明细[0]).toMatchObject({ 外部ID: "fs-1", 原因: expect.stringMatching(/^负责人没改：.*已经发起移交，还没了结.*其余的格照写/) });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
    await prisma.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    await 同步();
    expect((await 云帆()).salesOwnerId).toBe(await 人("李娜"));
  });

  it("定冲突采用原系统也一样：负责人不换、备注照写", async () => {
    await prisma.customer.update({ where: { id: (await 云帆()).id }, data: { salesOwnerId: await 人("王强"), remark: "我们改的" } });
    飞书 = [一号("李娜", "原系统改的"), 二号("张伟")];
    await 同步();
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    await 挂移交("王强", "张伟");
    const r = await 定冲突([冲.id], "采用原系统", 我);
    expect(await 云帆()).toMatchObject({ salesOwnerId: await 人("王强"), remark: "原系统改的" });
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: r.批次Id! } })).note).toContain("已经发起移交，还没了结");
  });
});
