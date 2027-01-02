/** T-1629 戊：渠道历任的存和读。数据全是编造的 */
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache } from "@/lib/settings";
import { saveChannel } from "@/packs/channels/ui/actions";
import { 停用分拣 } from "@/lib/biz-core/offboard-db";
import { 离职转给接手人 } from "@/lib/enterprise/offboard-move";
import { 停用记离职 } from "@/lib/enterprise/tenure-db";
import { 读历任 } from "@/packs/channels/lib/tenure-db";
import { 历任口of } from "@/packs/channel-tenure-steps";

const 起 = 1_700_020_000_000;
const 天 = 86_400_000;
const 到 = (n: number) => vi.setSystemTime(new Date(起 + n * 天));

let 甲: string, 乙: string, 管: string;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(1_700_020_000_000) });
  await resetDb();
  invalidateSettingsCache();
  const 建 = (name: string, role = "MEMBER") => prisma.user.create({ data: { name, role, email: `${name}@example.test`, password: "x" } });
  const a = await 建("测试管理", "ADMIN");
  await prisma.entMember.create({ data: { userId: a.id, bizRole: "marketing_mgr" } }); // 建、改渠道要市场管理或系统管理员
  [管, 甲, 乙] = [a.id, (await 建("测试甲")).id, (await 建("测试乙")).id];
  mocks.user = { id: a.id, name: a.name, role: "ADMIN", email: a.email! };
});
afterEach(() => vi.useRealTimers());
afterAll(() => prisma.$disconnect());

const 存 = async (input: { id?: string; name: string; channelOwnerId: string; remark?: string }) => {
  const r = await saveChannel({ phone: null, remark: null, ...input });
  expect(r).toMatchObject({ ok: true });
};
const 建渠道 = async (name: string) => {
  await 存({ name, channelOwnerId: 甲 });
  return (await prisma.channel.findFirstOrThrow({ where: { name } })).id;
};
const 段 = async (channelId: string) =>
  (await prisma.entChannelTenure.findMany({ where: { channelId }, orderBy: { startAt: "asc" } })).map((r) => [r.userId, r.startAt.getTime(), r.endAt?.getTime() ?? null]);
const 离职 = (userId: string, 接手人: string) =>
  prisma.$transaction(async (tx) => {
    await 停用记离职(tx, userId, 管, vi.getMockedSystemTime()!);
    await 离职转给接手人(tx, await 停用分拣(tx, userId, "转交", false), userId, 接手人, 管, false);
  });

describe("渠道历任", () => {
  it("新建一段；改别的不多一段；换人旧段关新段开、时刻相同", async () => {
    const id = await 建渠道("编造渠道一");
    expect(await 段(id)).toEqual([[甲, 起, null]]);
    到(1);
    await 存({ id, name: "编造渠道一", channelOwnerId: 甲, remark: "改备注" });
    expect(await 段(id)).toEqual([[甲, 起, null]]);
    到(2);
    await 存({ id, name: "编造渠道一", channelOwnerId: 乙 });
    expect(await 段(id)).toEqual([[甲, 起, 起 + 2 * 天], [乙, 起 + 2 * 天, null]]);
  });

  it("负责人清空：旧段关、不开新段", async () => {
    const id = await 建渠道("编造渠道二");
    到(1);
    await prisma.$transaction((tx) => 历任口of(() => true).换人(tx, id, null, 管, vi.getMockedSystemTime()!));
    expect(await 段(id)).toEqual([[甲, 起, 起 + 天]]);
  });

  it("离职交接：每个渠道各切一段，旧段读成离职", async () => {
    const ids = [await 建渠道("编造渠道三"), await 建渠道("编造渠道四")];
    到(5);
    await 离职(甲, 乙);
    const 表 = await 读历任(ids, prisma);
    for (const id of ids) {
      expect(表.get(id)).toEqual([
        { 人: 甲, 接手时刻: 起, 转正时刻: null, 离开: { 原因: "离职", 时刻: 起 + 5 * 天 } },
        { 人: 乙, 接手时刻: 起 + 5 * 天, 转正时刻: null, 离开: null },
      ]);
    }
  });

  it("先换渠道、三个月后离职：读成离职，时刻是离职那天", async () => {
    const id = await 建渠道("编造渠道五");
    到(3);
    await 存({ id, name: "编造渠道五", channelOwnerId: 乙 });
    expect((await 读历任([id], prisma)).get(id)![0].离开).toEqual({ 原因: "换渠道", 时刻: 起 + 3 * 天 });
    到(93);
    await 离职(甲, 乙);
    expect((await 读历任([id], prisma)).get(id)![0].离开).toEqual({ 原因: "离职", 时刻: 起 + 93 * 天 });
    expect(await 段(id)).toHaveLength(2);
  });

  it("没装渠道包：不写这张表", async () => {
    const c = await prisma.channel.create({ data: { name: "编造渠道六", channelOwnerId: 甲, createdById: 管 } });
    await prisma.$transaction((tx) => 历任口of(() => false).换人(tx, c.id, 甲, 管, vi.getMockedSystemTime()!));
    expect(await prisma.entChannelTenure.count()).toBe(0);
  });
});

/** 守卫：写渠道的地方，只要可能写到 channelOwnerId，紧跟着就得经过 换人 */
it("写 Channel.channelOwnerId 的地方都经过 换人", () => {
  const 文件们 = (dir: string): string[] =>
    fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? (e.name === "generated" ? [] : 文件们(path.join(dir, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(dir, e.name)] : [],
    );
  const 漏: string[] = [];
  let 查到 = 0;
  for (const f of 文件们("src")) {
    const 码 = fs.readFileSync(f, "utf8");
    if (/(UPDATE|INSERT INTO)\s+\\?"?Channel\b/.test(码)) 漏.push(`${f}：原始语句写渠道表`);
    for (const m of 码.matchAll(/\.channel\.(create|createMany|createManyAndReturn|update|updateMany|upsert)\(/g)) {
      let i = m.index + m[0].length;
      for (let 深 = 1; 深 && i < 码.length; i++) 深 += 码[i] === "(" ? 1 : 码[i] === ")" ? -1 : 0;
      const 参 = 码.slice(m.index, i);
      if (!/channelOwnerId|\.\.\.|\bdata\s*\}|\bdata,|data:(?!\s*\{)/.test(参)) continue; // 字面量里没有负责人的（启停、改名）不算
      查到++;
      const 后面 = 码.slice(i).split("\n").slice(0, 8).join("\n");
      if (!/换人\(/.test(后面)) 漏.push(`${f}:${码.slice(0, m.index).split("\n").length}`);
    }
  }
  expect(漏).toEqual([]);
  expect(查到).toBeGreaterThanOrEqual(5);
});
