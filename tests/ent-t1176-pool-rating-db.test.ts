/** T-1176 公海认领评级：存、看得到谁、按评级排序、领取记下、开关 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "内销", email: "s1", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 公海按线开关key } from "@/lib/enterprise/pool-by-line-switch";
import { 公海评级开关key, 公海评级钟一遍, 重算公海评级, 待重算公海客户, 取评级信号 } from "@/lib/enterprise/pool-rating-db";
import { 客户有电话们 } from "@/lib/enterprise/unified-pool-db";
import { 读公海评级, 读公海按评级 } from "@/lib/enterprise/pool-rating-read";
import { 公海数依赖 } from "@/lib/enterprise/pool-kw-count";
import { 记换负责人 } from "@/lib/owner-log-db";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 字段权限key } from "@/lib/enterprise/field-perm";
import { 规则 } from "@/lib/enterprise/rules";
import { 领取, 分配公海 } from "@/app/(app)/customers/pool-actions";

// 固定时钟：数据的时间和「现在」都从它出
const 基 = new Date(Date.UTC(2000, 0, 1, 4));
const 现在 = new Date(基.getTime() + 60_000);
let 我: string, 占位: string, 内: string, 内2: string, 外: string, 不在池: string;
let 序 = 0;
async function 客户(名: string, 线: string, 进池: boolean, 内容: string) {
  const c = await prisma.customer.create({ data: { name: 名, phone: `1310000${String(++序).padStart(4, "0")}`, bizLine: 线, salesOwnerId: 占位, createdAt: 基, updatedAt: 基 } });
  await prisma.contactMethod.create({ data: { customerId: c.id, kind: "phone", value: `1310000${序}`, numberKey: `1310000${序}`, formatStatus: "正常", createdAt: 基 } as never });
  await prisma.followUp.create({ data: { customerId: c.id, ownerId: 占位, type: "PHONE", title: "沟通", content: 内容, occurredAt: 基, createdAt: 基, updatedAt: 基 } });
  if (进池) await prisma.customerPool.create({ data: { customerId: c.id, at: 基 } });
  return c.id;
}

afterEach(() => vi.useRealTimers());
beforeEach(async () => {
  // 回避、冷却这些按「当前时间」判的也走同一个钟
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(现在);
  await resetDb();
  invalidateSettingsCache();
  我 = (await prisma.user.create({ data: { email: "s1", name: "内销", title: "", role: "SALES", password: "x" } })).id;
  占位 = (await prisma.user.create({ data: { email: "s9", name: "占位", title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({ data: [{ userId: 我, bizRole: "sales", line: "内贸" }] });
  mocks.user = { ...mocks.user, id: 我, email: "s1", role: "SALES" };
  内 = await 客户("客户甲", "内贸", true, "给了报价");
  内2 = await 客户("客户乙", "内贸", true, "打过招呼");
  外 = await 客户("客户丙", "外贸", true, "给了报价");
  不在池 = await 客户("客户丁", "内贸", false, "给了报价");
  await setSetting(公海按线开关key, true);
});
const me = () => ({ id: 我, role: "SALES" });
const 开 = () => setSetting(公海评级开关key, true);
const 全部 = () => [内, 内2, 外, 不在池];

describe("公海认领评级 存和读", () => {
  it("开关关着：不算、不存、不查", async () => {
    expect(await 公海评级钟一遍(现在)).toBe(0);
    expect(await 重算公海评级(全部(), 现在)).toBe(0);
    expect((await 读公海评级(me(), 全部())).size).toBe(0);
    expect(await 读公海按评级(me(), { 跳过: 0, 取几: 10 })).toBeNull();
    await 记换负责人(prisma as never, [{ customerId: 内, from: 占位, to: 我 }], 我, "claim");
    expect([await prisma.customerPoolRating.count(), await prisma.customerPoolRatingClaim.count()]).toEqual([0, 0]);
  });

  it("钟：只算公海里的；沟通改了只重算那一位；第二天全重算", async () => {
    await 开();
    expect(await 公海评级钟一遍(现在)).toBe(3);
    const 界 = new Date(0);
    expect(await 待重算公海客户(界)).toEqual([]);
    await prisma.followUp.updateMany({ where: { customerId: 内2 }, data: { content: "看了场地", updatedAt: new Date(现在.getTime() + 1000) } });
    expect(await 待重算公海客户(界)).toEqual([内2]);
    expect((await 待重算公海客户(new Date(现在.getTime() + 86_400_000))).length).toBe(3);
  });

  it("有电话、有微信邮箱：和公海页「有无电话」同一套，四处都查，回收站里的联系人不算", async () => {
    const 建 = async (phone: string) => (await prisma.customer.create({ data: { name: "客户己", phone, bizLine: "内贸", salesOwnerId: 占位 } })).id;
    const 老格 = await 建("13100009001"), 主表 = await 建(""), 删了 = await 建(""), 微 = await 建(""), 邮 = await 建("");
    await prisma.contact.create({ data: { customerId: 主表, name: "联系人", phone: "13100009002" } });
    const c = await prisma.contact.create({ data: { customerId: 删了, name: "联系人", phone: "13100009003", wechat: "wx-del", deletedAt: 基 } });
    for (const [kind, value] of [["phone", "13100009003"], ["wechat", "wx-del"]]) {
      await prisma.contactMethod.create({ data: { customerId: 删了, contactId: c.id, kind, value, numberKey: value, formatStatus: "正常" } as never });
    }
    await prisma.contact.create({ data: { customerId: 微, name: "联系人", wechat: "wx-1" } });
    await prisma.contact.create({ data: { customerId: 邮, name: "联系人", email: "a@example.com" } });
    const ids = [老格, 主表, 删了, 微, 邮];
    const s = await 取评级信号(prisma as never, ids);
    expect(ids.map((id) => [s.get(id)!.有电话, s.get(id)!.有微信邮箱])).toEqual([[true, false], [true, false], [false, false], [false, true], [false, true]]);
    expect([...(await 客户有电话们(ids))].sort()).toEqual([老格, 主表].sort());
  });

  it("别业务线、不在公海的不下发，也不进排序和计数", async () => {
    await 开();
    await 公海评级钟一遍(现在);
    const 读 = await 读公海评级(me(), 全部());
    expect([...读.keys()].sort()).toEqual([内, 内2].sort());
    expect(读.get(内)!.理由).toBe("报过价，半年内有跟进");
    const 页 = (await 读公海按评级(me(), { 跳过: 0, 取几: 10 }))!;
    expect(页.ids).toEqual([内, 内2]);
    expect(页.总数).toBe(2);
    expect((await 读公海按评级(me(), { 升: true, 跳过: 0, 取几: 1 }))!.ids).toEqual([内2]);
  });

  it("开关关着：领取记评级不在事务里读设置表", async () => {
    const 读 = vi.fn();
    await 记换负责人({ ...(prisma as never as object), customer: prisma.customer, customerOwnerLog: prisma.customerOwnerLog, entDupeHit: prisma.entDupeHit, entCustomerStateLog: prisma.entCustomerStateLog, entCustomerMerge: prisma.entCustomerMerge, setting: { findUnique: 读 } } as never, [{ customerId: 内, from: 占位, to: 我 }], 我, "claim");
    expect(读).not.toHaveBeenCalled();
  });

  it("评级写过，公海计数缓存作废", () => {
    expect(公海数依赖).toContain("CustomerPoolRating");
  });

  it("领取和分配记下当时的级和分；没存过的记「未评」，不当场算；普通转让不记", async () => {
    await 开();
    await 重算公海评级([内], 现在);
    const 存 = await prisma.customerPoolRating.findUniqueOrThrow({ where: { customerId: 内 } });
    await prisma.$transaction((tx) => 记换负责人(tx, [{ customerId: 内, from: 占位, to: 我 }, { customerId: 内2, from: 占位, to: 我 }], 我, "claim"));
    await 记换负责人(prisma as never, [{ customerId: 外, from: 占位, to: 我 }], 我, "assign");
    const 记 = await prisma.customerPoolRatingClaim.findMany();
    expect(记.map((r) => r.customerId).sort()).toEqual([内, 内2].sort());
    expect(记.find((r) => r.customerId === 内)).toMatchObject({ grade: 存.grade, score: 存.score, version: 存.version, toUserId: 我, kind: "claim" });
    expect(记.find((r) => r.customerId === 内2)).toMatchObject({ grade: null, score: null, version: 存.version });
    expect(await prisma.customerPoolRating.count()).toBe(1);
  });

  it("号码和别人重复：只标先核对", async () => {
    await 开();
    await 重算公海评级([内, 内2], 现在);
    expect((await 读公海评级(me(), [内])).get(内)!.先核对).toBe(false);
    const m = await prisma.contactMethod.findFirstOrThrow({ where: { customerId: 内 } });
    await prisma.contactMethod.create({ data: { customerId: 不在池, kind: m.kind, value: m.value, numberKey: m.numberKey, formatStatus: "正常" } as never });
    await 重算公海评级([内, 内2], 现在);
    const 读 = await 读公海评级(me(), [内, 内2]);
    expect([读.get(内)!.先核对, 读.get(内2)!.先核对]).toEqual([true, false]);
  });

  it("自己放回要回避的、名字要打码的不下发", async () => {
    await 开();
    await 公海评级钟一遍(现在);
    await prisma.customer.update({ where: { id: 内 }, data: { poolPrevOwnerId: 我 } });
    忘掉企业版范围();
    // 回避跟着请求里的人走；用例里没有请求，用同一个人的身份读
    await 以谁的身份(我, async () => {
      expect([...(await 读公海评级(me(), 全部())).keys()]).toEqual([内2]);
      expect((await 读公海按评级(me(), { 跳过: 0, 取几: 10 }))!.ids).toEqual([内2]);
    });
    await setSetting(规则.字段权限.key, true);
    await setSetting(字段权限key, { 电话: { sales: "藏" } });
    invalidateSettingsCache();
    expect((await 读公海评级(me(), 全部())).size).toBe(0);
    expect((await 读公海按评级(me(), { 跳过: 0, 取几: 10 }))!.总数).toBe(0);
  });

  for (const 开着 of [true, false]) {
    it(`真实领取、批量分配动作：开关${开着 ? "开着记下" : "关着不记"}`, async () => {
      if (开着) {
        await 开();
        await 重算公海评级([内], 现在);
      }
      // 公海分配不跨业务线当负责人，批量两位都用内贸的
      const 内3 = await 客户("客户戊", "内贸", true, "打过招呼");
      const r = await 领取([内]);
      expect(r).toMatchObject({ ok: true, updated: 1 });
      const 总 = (await prisma.user.create({ data: { email: "d1", name: "总管", title: "", role: "ADMIN", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: 总, bizRole: "director" } });
      mocks.user = { ...mocks.user, id: 总, email: "d1", role: "ADMIN" };
      const 分 = await 分配公海([内2, 内3], 我);
      expect(分, JSON.stringify(分)).toMatchObject({ ok: true, updated: 2 });
      const 记 = await prisma.customerPoolRatingClaim.findMany();
      expect(记.map((x) => `${x.customerId}:${x.kind}:${x.toUserId}:${x.byUserId}:${x.grade === null}`).sort()).toEqual(
        开着 ? [`${内}:claim:${我}:${我}:false`, `${内2}:pool-assign:${我}:${总}:true`, `${内3}:pool-assign:${我}:${总}:true`].sort() : []);
    });
  }
});
