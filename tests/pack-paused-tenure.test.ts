/**
 * T-1629 卯：渠道包停用时，离职交接换渠道负责人照常记历任；别的路仍写不进渠道包的表。数据全是编造的
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

// 写拦在引库时套上，环境变量要在引库之前设好
vi.hoisted(() => void (process.env.CRM_PACKS_PAUSED = "渠道"));

import { prisma } from "@/lib/prisma";
import { 停用话 } from "@/lib/packs-off";
import { 搬归属, 补渠道段, 记历任段 } from "@/lib/packs-paused";
import { 落到渠道 } from "@/lib/enterprise/channel-main";
import { 主渠道入口前缀 } from "@/lib/biz-core/channel-main-core";
import { 停用分拣 } from "@/lib/biz-core/offboard-db";
import { 离职转给接手人 } from "@/lib/enterprise/offboard-move";
import { 停用记离职 } from "@/lib/enterprise/tenure-db";
import { 来访口 } from "@/packs/channel-visit-steps";
import { 项目附属改客户 } from "@/lib/enterprise/project-attached";
import { resetDb } from "./reset";

const 时 = new Date(1_700_020_000_000);
const 话 = 停用话("渠道");
let 甲 = "", 乙 = "", 管 = "", 渠 = "";

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("CRM_PACKS_PAUSED", "");
  await resetDb();
  const 建 = async (name: string) => (await prisma.user.create({ data: { name, email: `${name}@example.test`, password: "x" } })).id;
  [管, 甲, 乙] = [await 建("测试管理"), await 建("测试甲"), await 建("测试乙")];
  渠 = (await prisma.channel.create({ data: { name: "编造渠道", channelOwnerId: 甲, createdById: 管 } })).id;
  await prisma.entChannelTenure.create({ data: { channelId: 渠, userId: 甲, startAt: new Date(时.getTime() - 86_400_000), byUserId: 管 } });
  vi.stubEnv("CRM_PACKS_PAUSED", "渠道");
});
afterAll(async () => {
  vi.unstubAllEnvs();
  process.env.CRM_PACKS_PAUSED = "";
  await resetDb();
  await prisma.$disconnect();
});

describe("渠道停了", () => {
  it("停用名下有渠道的同事并交接：成功，历任多一行", async () => {
    await prisma.$transaction(async (tx) => {
      await 停用记离职(tx, 甲, 管, 时);
      await 离职转给接手人(tx, await 停用分拣(tx, 甲, "转交", false), 甲, 乙, 管, false);
    });
    expect((await prisma.channel.findUniqueOrThrow({ where: { id: 渠 } })).channelOwnerId).toBe(乙);
    const 段 = await prisma.entChannelTenure.findMany({ where: { channelId: 渠 }, orderBy: { startAt: "asc" } });
    expect(段.map((r) => [r.userId, r.endAt === null])).toEqual([[甲, false], [乙, true]]);
  });

  it("别的路新建、改历任和渠道表照旧被拒，搬归属里也不许新建", async () => {
    const 新段 = () => prisma.entChannelTenure.create({ data: { channelId: 渠, userId: 乙, startAt: 时, byUserId: 管 } });
    await expect(新段()).rejects.toThrow(话);
    await expect(搬归属(新段)).rejects.toThrow(话);
    await expect(prisma.entChannelTenure.updateMany({ where: { channelId: 渠 }, data: { endAt: 时 } })).rejects.toThrow(话);
    await expect(prisma.channel.create({ data: { name: "编造渠道二", channelOwnerId: 甲, createdById: 管 } })).rejects.toThrow(话);
    expect(await prisma.entChannelTenure.count()).toBe(1);
  });

  it("来源选还没有子渠道的主渠道：那一条渠道照常补上、历任有人；包在补渠道那段里也删改不了渠道", async () => {
    vi.stubEnv("CRM_PACKS_PAUSED", "");
    await prisma.entMember.create({ data: { userId: 甲, bizRole: "channel_ops" } });
    const 主 = await prisma.entChannelMain.create({ data: { name: "编造主渠道", ownerId: 甲 } });
    vi.stubEnv("CRM_PACKS_PAUSED", "渠道");
    const 落 = await 落到渠道(`${主渠道入口前缀}${主.id}`, { id: 管, name: "测试管理" });
    expect(落).toMatchObject({ ok: true });
    const 新 = await prisma.channel.findUniqueOrThrow({ where: { name: "编造主渠道" } });
    expect(落).toEqual({ ok: true, id: 新.id });
    expect(await prisma.entChannelTenure.count({ where: { channelId: 新.id, userId: 甲, endAt: null } })).toBe(1);
    await expect(补渠道段(() => prisma.channel.delete({ where: { id: 新.id } }))).rejects.toThrow(话);
  });

  it("记历任那段里写别的渠道表、删改历任照拒", async () => {
    await expect(记历任段(() => prisma.channel.create({ data: { name: "编造渠道二", channelOwnerId: 甲, createdById: 管 } }))).rejects.toThrow(话);
    await expect(记历任段(() => prisma.channel.updateMany({ where: { id: 渠 }, data: { channelOwnerId: 乙 } }))).rejects.toThrow(话);
    await expect(记历任段(() => prisma.entChannelTenure.deleteMany({ where: { channelId: 渠 } }))).rejects.toThrow(话);
    expect(await prisma.entChannelTenure.count()).toBe(1);
  });

  const 来访行 = async (customerId: string, projectId?: string) => {
    vi.stubEnv("CRM_PACKS_PAUSED", "");
    await prisma.entChannelVisit.create({ data: { customerId, projectId, channelId: 渠, channelOwnerId: 甲, at: 时, byUserId: 管, entry: "导入", state: "新客户" } });
    vi.stubEnv("CRM_PACKS_PAUSED", "渠道");
  };
  const 客 = async (name: string) => (await prisma.customer.create({ data: { name, phone: "", salesOwnerId: 甲 } })).id;

  it("来访：停着不记新的、不带累建客户；撤销导入照删；别的路新建和删都拒", async () => {
    const id = await prisma.$transaction(async (tx) => {
      const c = await tx.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: 甲 } });
      await 来访口.记来访(tx, { customerId: c.id, 渠道: 渠, at: 时, byUserId: 管, entry: "导入", state: "新客户" });
      return c.id;
    });
    expect(await prisma.entChannelVisit.count()).toBe(0);
    await 来访行(id);
    await expect(prisma.entChannelVisit.deleteMany({ where: { customerId: id } })).rejects.toThrow(话);
    await expect(prisma.entChannelVisit.create({ data: { customerId: id, channelId: 渠, at: 时, byUserId: 管, entry: "x", state: "活跃" } })).rejects.toThrow(话);
    expect(await prisma.$transaction((tx) => 来访口.删来访(tx, [id]))).toEqual({ count: 1 });
  });

  it("有来访的项目换客户：成功，来访跟着走", async () => {
    const [从, 到] = [await 客("编的客户甲"), await 客("编的客户乙")];
    const p = await prisma.project.create({ data: { name: "编的项目", customerId: 从, ownerId: 甲, creatorId: 甲, phase: "线索", node: "潜客培育" } });
    await 来访行(从, p.id);
    await prisma.$transaction((tx) => 项目附属改客户(tx, p.id, 从, 到));
    expect((await prisma.entChannelVisit.findMany()).map((v) => v.customerId)).toEqual([到]);
  });
});
