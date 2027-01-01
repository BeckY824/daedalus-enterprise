/**
 * T-1629 卯：渠道包停用时，离职交接换渠道负责人照常记历任；别的路仍写不进渠道包的表。数据全是编造的
 */
import { describe, it, expect, vi, beforeEach, afterAll } from "vitest";

// 写拦在引库时套上，环境变量要在引库之前设好
vi.hoisted(() => void (process.env.CRM_PACKS_PAUSED = "渠道"));

import { prisma } from "@/lib/prisma";
import { 停用话 } from "@/lib/packs-off";
import { 搬归属, 记历任段 } from "@/lib/packs-paused";
import { 停用分拣 } from "@/lib/offboard-db";
import { 离职转给接手人 } from "@/lib/offboard-move";
import { 停用记离职 } from "@/lib/enterprise/tenure-db";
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
    await expect(prisma.channel.create({ data: { name: "编造渠道二", createdById: 管 } })).rejects.toThrow(话);
    expect(await prisma.entChannelTenure.count()).toBe(1);
  });

  it("记历任那段里写别的渠道表、删改历任照拒", async () => {
    await expect(记历任段(() => prisma.channel.create({ data: { name: "编造渠道二", createdById: 管 } }))).rejects.toThrow(话);
    await expect(记历任段(() => prisma.channel.updateMany({ where: { id: 渠 }, data: { channelOwnerId: 乙 } }))).rejects.toThrow(话);
    await expect(记历任段(() => prisma.entChannelTenure.deleteMany({ where: { channelId: 渠 } }))).rejects.toThrow(话);
    expect(await prisma.entChannelTenure.count()).toBe(1);
  });
});
