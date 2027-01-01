/** T-1135 甲：渠道余额怎么算、提醒线、低了发一条消息 */
import { 北京日 } from "./helpers/beijing-date";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "老板", email: "a@x", role: "ADMIN", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { addChannelInvest, deleteChannelInvest, setChannelBalanceLine } from "@/packs/channels/ui/actions";
import { 渠道余额, 余额预警 } from "@/packs/channels/lib/channel-stats";

const 日 = (n: number) => new Date(1_700_020_000_000 + n * 86_400_000);
const 日字 = (n: number) => 北京日(日(n));

let 老板: string, 负责人: string, 市管: string, 停用市管: string, 销售: string, 渠道: string;
const 当 = (id: string) => { mocks.user = { ...mocks.user, id, role: "SALES" }; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, bizRole: string, active = true) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x", active } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  老板 = await 建人("boss", "director");
  负责人 = await 建人("own", "channel_ops");
  市管 = await 建人("mm", "marketing_mgr");
  停用市管 = await 建人("mm-off", "marketing_mgr", false);
  销售 = await 建人("s1", "sales");
  渠道 = (await prisma.channel.create({ data: { name: "平台甲|官方号", channelOwnerId: 负责人 } })).id;
  当(市管);
});
afterEach(() => vi.unstubAllEnvs());

const 录 = async (kind: string, amount: number, n: number, currency = "CNY") => {
  const r = await addChannelInvest({ channelId: 渠道, amount, currency, date: 日字(n), kind });
  if (!r.ok) throw new Error(r.error);
  return r.id;
};
const 设线 = (金额: number | null, 币种 = "CNY") => setChannelBalanceLine(渠道, 金额, 币种);
const 消息 = () => prisma.entNotice.findMany({ where: { kind: "渠道余额" }, orderBy: { createdAt: "asc" } });
const 读渠道 = () => prisma.channel.findUniqueOrThrow({ where: { id: 渠道 } });

describe("余额怎么算", () => {
  it("只减第一笔充值那天起的消耗（当天算），充值前的不减；按币种各算各的", () => {
    expect(渠道余额([
      { amount: 900, currency: "CNY", kind: "消耗", date: 日(1) },
      { amount: 50000, currency: "CNY", kind: "充值", date: 日(2) },
      { amount: 200, currency: "CNY", kind: "消耗", date: 日(2) },
      { amount: 48000, currency: "CNY", date: 日(3) },
      { amount: 70, currency: "USD", kind: "消耗", date: 日(3) },
    ])).toEqual([{ 币种: "CNY", 合计: 1800 }]);
  });

  it("没录过充值不出数", () => {
    expect(渠道余额([{ amount: 10, currency: "CNY", kind: "消耗", date: 日(1) }])).toEqual([]);
  });

  it("按自己的线和币种比：低于才算，等于不算，没设线不算", () => {
    const 行 = [{ amount: 100, currency: "CNY", kind: "充值", date: 日(1) }];
    expect(余额预警(行, 101, "CNY")).toEqual([{ 币种: "CNY", 合计: 100 }]);
    expect(余额预警(行, 100, "CNY")).toEqual([]);
    expect(余额预警(行, 101, "USD")).toEqual([]);
    expect(余额预警(行, null, null)).toEqual([]);
  });
});

describe("提醒线和消息", () => {
  it("低了发给负责人和在职市场管理；再录两笔还是一条", async () => {
    expect(await 设线(5000)).toEqual({ ok: true });
    await 录("充值", 50000, 1);
    expect(await 消息()).toEqual([]);
    await 录("消耗", 48200, 2);
    const 们 = await 消息();
    expect(们.map((x) => x.userId).sort()).toEqual([负责人, 市管].sort());
    expect(们.map((x) => x.userId)).not.toContain(停用市管);
    expect(们[0]).toMatchObject({ title: "渠道余额低于提醒线", body: "渠道「平台甲|官方号」余额剩 ¥1,800，低于提醒线 ¥5,000，请看要不要充值", link: "/channels" });
    expect((await 读渠道()).balanceLowAt).not.toBeNull();
    await 录("消耗", 100, 3);
    await 录("消耗", 100, 3);
    expect(await 消息()).toHaveLength(2);
  });

  it("没录过充值不提醒；正好等于线不提醒", async () => {
    await 设线(5000);
    await 录("消耗", 100, 1);
    expect(await 消息()).toEqual([]);
    await 录("充值", 5000, 2);
    expect(await 消息()).toEqual([]);
    expect((await 读渠道()).balanceLowAt).toBeNull();
  });

  it("充值补上后再次低于，再发一条", async () => {
    await 设线(500);
    await 录("充值", 600, 1);
    await 录("消耗", 200, 2);
    await 录("充值", 1000, 3);
    expect((await 读渠道()).balanceLowAt).toBeNull();
    await 录("消耗", 1000, 4);
    expect(await 消息()).toHaveLength(4);
  });

  it("两个人同时各录一笔都压到线下，只发一条", async () => {
    await 设线(500);
    await 录("充值", 1000, 1);
    await Promise.all([录("消耗", 600, 2), 录("消耗", 700, 2)]);
    expect(await 消息()).toHaveLength(2);
  });

  it("充值是美元、线是人民币：不比不提醒", async () => {
    await 设线(5000);
    await 录("充值", 100, 1, "USD");
    await 录("消耗", 90, 2, "USD");
    expect(await 消息()).toEqual([]);
  });

  it("删掉一笔消耗回到线上：清掉标记", async () => {
    await 设线(500);
    await 录("充值", 1000, 1);
    const id = await 录("消耗", 600, 2);
    expect((await 读渠道()).balanceLowAt).not.toBeNull();
    expect((await deleteChannelInvest(id)).ok).toBe(true);
    expect((await 读渠道()).balanceLowAt).toBeNull();
  });

  it("改线立刻重算；清空 = 不提醒；记操作日志", async () => {
    await 录("充值", 100, 1);
    await 设线(500);
    expect(await 消息()).toHaveLength(2);
    expect(await 设线(null)).toEqual({ ok: true });
    expect(await 读渠道()).toMatchObject({ balanceLine: null, balanceLineCurrency: null, balanceLowAt: null });
    expect(await prisma.auditLog.count({ where: { entityId: 渠道, summary: { contains: "提醒线" } } })).toBe(2);
    expect((await 设线(-1)).ok).toBe(false);
    expect((await 设线(10, "abc")).ok).toBe(false);
  });

  it("没权限的人改线被拒", async () => {
    for (const 谁 of [负责人, 销售]) {
      当(谁);
      expect((await 设线(500)).ok).toBe(false);
    }
    expect((await 读渠道()).balanceLine).toBeNull();
  });
});
