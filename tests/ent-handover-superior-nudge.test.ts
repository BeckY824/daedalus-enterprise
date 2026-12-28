/** T-1334 丙：停用账号名下客户没交接，到期前先催停用前的直属上级。时钟 = 传进去的「今天」，从跑的那天往后推，不写日历日期 */
import { describe, it, expect, beforeEach, vi } from "vitest";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 读组织 } from "@/lib/enterprise/org";
import { 交接挂起兜底 } from "@/lib/enterprise/tri-state-notice";
import { 待交接理由 } from "@/lib/enterprise/tri-state-quota";
import { 工作日数 } from "@/lib/enterprise/tri-state";
import { beijingDay } from "@/lib/business-clock";

// 固定时钟（某个周三北京 10:00；只假 Date，定时器照走）
vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(1_949_767_200_000);

const 起时 = new Date();
const 起 = beijingDay(起时);
/** 起点之后第几个自然日 */
const 日 = (n: number) => beijingDay(new Date(起时.getTime() + n * 86_400_000));
/** 第一个满 k 个工作日的那天 */
const 工作日后 = (k: number) => {
  for (let n = 1; n < 60; n++) if (工作日数(起, 日(n)) === k) return 日(n);
  throw new Error("找不到");
};

let 序 = 0;
const 建人 = async (name: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email: name, name, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId, line: bizRole === "director" ? null : "内贸" } });
  return id;
};
const 停用 = (id: string, active = false) => prisma.user.update({ where: { id }, data: { active } });
const 挂客户 = async (owner: string, at = 起时) => {
  const c = await prisma.customer.create({ data: { name: `客户${++序}`, phone: `1391000${String(序).padStart(4, "0")}`, salesOwnerId: owner } });
  await prisma.entCustomerStateLog.create({ data: { customerId: c.id, fromState: "跟进中", toState: "跟进中", via: "自动", reason: 待交接理由, fromOwnerId: owner, at } });
  return c.id;
};
const 扫 = async (今天: string) => 交接挂起兜底(await 读组织(), 今天);
const 收到 = (u: string) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: { startsWith: "tri-offboard-" } }, select: { dedupeKey: true, title: true, body: true, link: true }, orderBy: { dedupeKey: "asc" } });
const 类 = async (u: string) => (await 收到(u)).map((x) => x.dedupeKey!.split(":")[0].replace("tri-offboard-", "")).sort();

let 系: string, 上: string, 走: string;
beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  系 = await 建人("sys", "director", null, "ADMIN");
  上 = await 建人("boss", "sales_mgr", null);
  走 = await 建人("leaver", "sales", 上);
  await 停用(走);
});

describe("停用账号客户没交接：先催停用前的直属上级", () => {
  it("上级收一条，按人合一条；扫两遍不重复", async () => {
    await 挂客户(走);
    await 挂客户(走);
    await 扫(起);
    await 扫(起);
    await 扫(日(1));
    const 们 = await 收到(上);
    expect(们).toHaveLength(1);
    expect(们[0].body).toBe("leaver的账号停用了，名下还有 2 位客户没交接，请安排接手人");
    expect(们[0].link).toContain("/projects/handover");
    expect(await 收到(系)).toHaveLength(0);
  });

  it("过半期限还没人发起：再催一次，只一次", async () => {
    await 挂客户(走);
    await 扫(起);
    await 扫(工作日后(7));
    expect(await 类(上)).toEqual(["first"]);
    await 扫(工作日后(8));
    await 扫(工作日后(9));
    expect(await 类(上)).toEqual(["first", "half"]);
  });

  it("到期照旧推系统管理员，上级不再加发", async () => {
    await 挂客户(走);
    await 扫(起);
    await 扫(工作日后(8));
    await 扫(工作日后(16));
    expect(await 类(上)).toEqual(["first", "half"]);
    expect(await 类(系)).toEqual(["stuck"]);
  });

  it("已发起交接、客户都转走：不再催", async () => {
    const c1 = await 挂客户(走);
    const 二 = await 建人("leaver2", "sales", 上);
    await 停用(二);
    const c2 = await 挂客户(二);
    await 扫(起);
    expect(await 类(上)).toEqual(["first", "first"]);
    const 接 = await 建人("taker", "sales", 上);
    await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 走, toUserId: 接, byUserId: 上, status: "待确认", customerIds: JSON.stringify([c1]) } });
    await prisma.customer.update({ where: { id: c2 }, data: { salesOwnerId: 接 } });
    await 扫(工作日后(8));
    expect(await 类(上)).toEqual(["first", "first"]);
  });

  it("上级也停用或没有：给总管理", async () => {
    await 挂客户(走);
    await 停用(上);
    const 无上级 = await 建人("orphan", "sales");
    await 停用(无上级);
    await 挂客户(无上级);
    await 扫(起);
    expect(await 类(系)).toEqual(["first", "first"]);
    expect(await 收到(上)).toHaveLength(0);
  });

  it("停用后又启用：不催", async () => {
    await 挂客户(走);
    await 扫(起);
    expect(await 类(上)).toEqual(["first"]);
    await 停用(走, true);
    await 扫(工作日后(8));
    expect(await 类(上)).toEqual(["first"]);
  });

  it("名下没有客户：不发", async () => {
    const 空 = await 建人("empty", "sales", 上);
    await 停用(空);
    await 挂客户(走);
    await 扫(起);
    const 们 = await 收到(上);
    expect(们).toHaveLength(1);
    expect(们[0].dedupeKey).toBe(`tri-offboard-first:${走}`);
  });

  it("上线时已停用很久的：只走原来的到期那条；已过半的只收催的一条", async () => {
    await 挂客户(走, new Date(起时.getTime() - 60 * 86_400_000));
    const 二 = await 建人("leaver2", "sales", 上);
    await 停用(二);
    await 挂客户(二);
    await 扫(工作日后(10));
    expect((await 收到(上)).map((x) => x.dedupeKey)).toEqual([`tri-offboard-half:${二}`]);
    expect((await 收到(系)).map((x) => x.dedupeKey)).toEqual([`tri-offboard-stuck:${走}`]);
  });

  it("停用当时已收到「等交接」通知：不再发第一条，过半照催", async () => {
    await 挂客户(走);
    await prisma.entNotice.create({ data: { userId: 上, kind: "交接", title: "等交接", body: "", dedupeKey: `停用待交接:${走}:1` } });
    await 扫(起);
    expect(await 收到(上)).toHaveLength(0);
    await 扫(工作日后(8));
    expect(await 类(上)).toEqual(["half"]);
  });
});
