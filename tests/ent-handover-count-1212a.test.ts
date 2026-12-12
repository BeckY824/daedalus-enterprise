/**
 * T-0259 离职交接「待交接」数字口径：客户页横幅、页头角标、离职交接页自己的合计三处同一个数（lib/enterprise/handover-count.ts）。
 * 说法：待交接客户 N 位·涉及 M 位（角标只放 N）。
 * 覆盖：三处同数；等接手人确认中的仍算；离职者名下 0 客户不算进 M、角标没有数；直属上级只算自己下属的；总管理算全部；历史创建人停用账号不进。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接客户 as 发起交接客户 } from "@/app/(app)/projects/handover/actions";
import { 读离职交接, 离职交接概况, 离职交接入口 } from "@/lib/enterprise/offboard-handover";
import { 汇总待交接, 待交接说 } from "@/lib/enterprise/handover-count";

let 系统: string, 上级甲: string, 上级乙: string, 接手: string, 只读: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
};
const 建客户 = (salesOwnerId: string) =>
  prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId, followStatus: "待跟进" } });

/** 页面那边的数：读离职交接 出来的各人客户列表，走和页面一样的 汇总待交接 */
const 页面数 = async (me: { id: string; role: string }) => 汇总待交接((await 读离职交接(me)).map((p) => p.客户.length));

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  上级甲 = await 建人("mgrA", "sales_mgr");
  上级乙 = await 建人("mgrB", "sales_mgr");
  接手 = await 建人("taker", "sales", 上级甲);
  只读 = await 建人("ro", "admin", null, "ADMIN");
});
afterEach(() => { vi.unstubAllEnvs(); });

/** 甲的下属：离职 2 位（各 2、1 位客户）；乙的下属：离职 1 位（3 位客户）；另一位离职、名下只有线索（0 客户） */
async function 造() {
  const 甲1 = await 建人("a1", "sales", 上级甲);
  const 甲2 = await 建人("a2", "sales", 上级甲);
  const 乙1 = await 建人("b1", "sales", 上级乙);
  const 空 = await 建人("empty", "sales", 上级甲);
  const 客户们 = { 甲1: [await 建客户(甲1), await 建客户(甲1)], 甲2: [await 建客户(甲2)], 乙1: [await 建客户(乙1), await 建客户(乙1), await 建客户(乙1)] };
  await prisma.lead.create({ data: { name: "线索甲", ownerId: 空 } });
  当(系统, "ADMIN");
  for (const id of [甲1, 甲2, 乙1, 空]) await deactivateUser(id, "");
  return { 甲1, 甲2, 乙1, 空, 客户们 };
}

describe("待交接数字三处同口径", () => {
  it("总管理 / 系统管理员算全部：页面、入口角标、横幅同一份（N=6，M=3；名下 0 客户的不算进 M）", async () => {
    await 造();
    const me = { id: 系统, role: "ADMIN" };
    const 页 = await 页面数(me);
    const 概况 = await 离职交接概况(me);
    expect(页).toEqual({ 客户数: 6, 人数: 3 });
    expect(概况.概况).toEqual(页);
    expect(概况.入口).toBe(页.客户数);
    expect(await 离职交接入口(me)).toBe(6);
    expect(待交接说(页)).toBe("待交接客户 6 位·涉及 3 位");
  });

  it("直属上级只算自己下属的：甲 N=3 M=2，乙 N=3 M=1；三处一致", async () => {
    await 造();
    for (const [id, 期望] of [[上级甲, { 客户数: 3, 人数: 2 }], [上级乙, { 客户数: 3, 人数: 1 }]] as const) {
      const me = { id, role: "SALES" };
      expect(await 页面数(me)).toEqual(期望);
      const g = await 离职交接概况(me);
      expect(g.概况).toEqual(期望);
      expect(g.入口).toBe(期望.客户数);
    }
  });

  it("等接手人确认中的仍算待交接：发起交接后三处数字不变", async () => {
    const d = await 造();
    const 前 = await 页面数({ id: 系统, role: "ADMIN" });
    当(上级甲);
    expect((await 发起交接客户(d.甲1, d.客户们.甲1[0].id, 接手)).ok).toBe(true);
    当(系统, "ADMIN");
    expect(await prisma.entHandover.count({ where: { status: "待确认" } })).toBe(1);
    const me = { id: 系统, role: "ADMIN" };
    expect(await 页面数(me)).toEqual(前);
    expect((await 离职交接概况(me)).概况).toEqual(前);
    expect((await 离职交接概况({ id: 上级甲, role: "SALES" })).概况).toEqual({ 客户数: 3, 人数: 2 });
  });

  it("离职者名下 0 客户（只有线索）：入口照旧摆（角标 0 不显示数），N / M 都不算他", async () => {
    const 空 = await 建人("only-lead", "sales", 上级乙);
    await prisma.lead.create({ data: { name: "线索乙", ownerId: 空 } });
    当(系统, "ADMIN");
    await deactivateUser(空, "");
    const g = await 离职交接概况({ id: 上级乙, role: "SALES" });
    expect(g.概况).toEqual({ 客户数: 0, 人数: 0 });
    expect(g.入口).toBe(0);
    expect(await 页面数({ id: 上级乙, role: "SALES" })).toEqual({ 客户数: 0, 人数: 0 });
  });

  it("权限照旧：只读管理员、没下属的销售入口不摆、数是 0", async () => {
    await 造();
    for (const me of [{ id: 只读, role: "ADMIN" }, { id: 接手, role: "SALES" }]) {
      expect((await 离职交接概况(me)).入口).toBeNull();
      expect(await 页面数(me)).toEqual({ 客户数: 0, 人数: 0 });
    }
  });

  it("历史创建人停用账号不进：它名下的客户三处都不算", async () => {
    const 历史 = (await prisma.user.create({ data: { email: "former-x@placeholder.local", name: "历史创建人", title: "", role: "SALES", password: "x", active: false } })).id;
    await 建客户(历史);
    当(系统, "ADMIN");
    const me = { id: 系统, role: "ADMIN" };
    expect(await 页面数(me)).toEqual({ 客户数: 0, 人数: 0 });
    expect((await 离职交接概况(me)).概况).toEqual({ 客户数: 0, 人数: 0 });
  });
});

describe("汇总待交接 纯函数", () => {
  it("0 位的人不计入 M；空为 0", () => {
    expect(汇总待交接([])).toEqual({ 客户数: 0, 人数: 0 });
    expect(汇总待交接([2, 0, 1])).toEqual({ 客户数: 3, 人数: 2 });
  });
});
