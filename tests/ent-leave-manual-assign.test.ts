/**
 * T-0384 离职交接人工指定（E-1137 第三节 / E-1312 第三条）：全公司找不到别的能接手的人时，系统管理员人工指定并留记录。
 *   找不到 = 在职、能当负责人的人都被管理员暂停（或本人关了接收）；还找得到人时这条路不存在，服务端直调也被拒。
 *   只有系统管理员：直属上级不行；原因必填；停用的人不能选；公海回避冷却绕不过；两个管理员同时指定只成一次；
 *   记录（操作日志）和通知各一条；接手人是被暂停的，仍要点确认，确认后客户备注带原因。
 * 数据全是编的；时间用注入的接收时钟偏移，不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { deactivateUser } from "@/app/(app)/settings/actions";
import { 交接人工指定, 交接全部 } from "@/app/(app)/projects/handover/actions";
import { 确认交接, 改接手人 } from "@/app/(app)/customers/handover-actions";
import { 接手状况of, 人工指定前缀 } from "@/lib/enterprise/leave-manual-assign";
import dayjs from "dayjs";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 补内贸线 } from "./helpers/seed-line";
import { 公海分配候选 } from "@/lib/owners";
import { 成员选项, 带暂停 } from "@/lib/utils";
import { 暂停置灰话们, 暂停置灰话们除, 暂停可指定的人, 只留候选的暂停话 } from "@/lib/enterprise/leave-manual-assign";
import { 读组织 } from "@/lib/enterprise/org";
import { 方向可指定 } from "@/lib/enterprise/designate-options";
import { 指定选项 } from "@/lib/enterprise/designate-options";
import { 分配候选人 } from "@/app/(app)/leads/assign-actions";
import { 建档向导数据 } from "@/app/(app)/projects/new/wizard-data";

let 系统: string, 系统二: string, 上级: string, 离职: string, 甲: string, 乙: string;
let 号 = 0;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id }; };
const 建人 = async (email: string, bizRole: string, managerId: string | null = null, role = "SALES") => {
  const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  await 补内贸线();
  return id;
};
const 建客户 = async (owner: string) => (await prisma.customer.create({ data: { name: `客户${String(++号).padStart(2, "0")}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: owner, followStatus: "待跟进" } })).id;
/** 手拨「暂停」：这些人此刻都被管理员暂停（规则「线索分配」开着才看） */
const 暂停 = async (...ids: string[]) => {
  await setSetting(规则.线索分配.key, true);
  await setSetting(自动分配不参与key, Object.fromEntries(ids.map((i) => [i, "暂停"])));
  invalidateSettingsCache();
};
const 待确认们 = () => prisma.entHandover.findMany({ where: { kind: "离职", status: "待确认" } });
const 日志们 = () => prisma.auditLog.findMany({ where: { action: "handover" } });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  号 = 0;
  系统 = await 建人("sys", "director", null, "ADMIN");
  系统二 = await 建人("sys2", "director", null, "ADMIN");
  上级 = await 建人("mgr", "sales_mgr");
  离职 = await 建人("leaver", "sales", 上级);
  甲 = await 建人("a", "sales", 上级);
  乙 = await 建人("b", "sales", 上级);
  当(系统, "ADMIN");
  await deactivateUser(离职, "");
  await 补内贸线();
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const 全停 = () => 暂停(系统, 系统二, 上级, 甲, 乙);

describe("找不到才有这条路", () => {
  it("只剩暂停的人：状况 = 找不到、能人工选的列出原因；还有一位没暂停 = 找得到、不列入口", async () => {
    await 全停();
    const 状 = await 接手状况of(离职);
    expect(状.找得到).toBe(false);
    expect(状.可人工选.map((u) => u.id)).toEqual(expect.arrayContaining([甲, 乙]));
    expect(状.可人工选.every((u) => u.话.includes("暂停"))).toBe(true);
    await 暂停(系统, 系统二, 上级, 甲); // 乙放开
    expect((await 接手状况of(离职)).找得到).toBe(true);
  });

  it("系统管理员能指定：建一笔待确认、原因写进记录、客户还在离职者名下", async () => {
    const c = await 建客户(离职);
    await 全停();
    const r = await 交接人工指定(离职, 甲, { 全部: true }, "全员暂停期间业务不能断");
    expect(r.ok).toBe(true);
    const 们 = await 待确认们();
    expect(们).toHaveLength(1);
    expect(们[0]).toMatchObject({ toUserId: 甲, byUserId: 系统, way: "全部", reason: `${人工指定前缀}全员暂停期间业务不能断` });
    expect((await prisma.customer.findUniqueOrThrow({ where: { id: c } })).salesOwnerId).toBe(离职);
  });

  it("直属上级不能指定（FORBIDDEN），一笔不建", async () => {
    await 建客户(离职);
    await 全停();
    当(上级);
    await expect(交接人工指定(离职, 甲, { 全部: true }, "我想指定")).rejects.toThrow("FORBIDDEN");
    expect(await 待确认们()).toHaveLength(0);
  });

  it("还有别人没暂停：直调被拒，话说清；一笔不建", async () => {
    await 建客户(离职);
    await 暂停(系统, 系统二, 上级, 甲); // 乙没暂停
    const r = await 交接人工指定(离职, 甲, { 全部: true }, "想绕过");
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("还有能接手的人") });
    expect(await 待确认们()).toHaveLength(0);
  });

  it("没填原因 / 全是空格：拒", async () => {
    await 建客户(离职);
    await 全停();
    expect(await 交接人工指定(离职, 甲, { 全部: true }, "")).toMatchObject({ ok: false, error: expect.stringContaining("原因") });
    expect(await 交接人工指定(离职, 甲, { 全部: true }, "   ")).toMatchObject({ ok: false });
    expect(await 待确认们()).toHaveLength(0);
  });

  it("停用的人永远不能选；没业务角色的人不能选", async () => {
    await 建客户(离职);
    await 全停();
    const 停 = await 建人("gone", "sales", 上级);
    await prisma.user.update({ where: { id: 停 }, data: { active: false } });
    await 暂停(系统, 系统二, 上级, 甲, 乙, 停);
    expect(await 交接人工指定(离职, 停, { 全部: true }, "选停用的")).toMatchObject({ ok: false });
    const 无角色 = (await prisma.user.create({ data: { email: "norole", name: "norole", title: "", role: "SALES", password: "x" } })).id;
    expect(await 交接人工指定(离职, 无角色, { 全部: true }, "没角色")).toMatchObject({ ok: false });
    expect(await 待确认们()).toHaveLength(0);
  });

  it("回避期的人借不了这条路：原负责人 90 天内放进公海的客户，管理员也指定不到他", async () => {
    const c = await 建客户(离职);
    await prisma.customerOwnerLog.create({ data: { customerId: c, userId: 甲, fromOwnerId: 甲, toOwnerId: "占位", kind: "pool-release", at: dayjs(接收现在()).subtract(10, "day").toDate() } });
    await 全停();
    const r = await 交接人工指定(离职, 甲, { 全部: true }, "硬指定");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(/\d+ ?天/);
    expect(await 待确认们()).toHaveLength(0);
    expect((await 交接人工指定(离职, 乙, { 全部: true }, "换一位")).ok).toBe(true);
  });

  it("两个管理员同时指定同一批：只成一笔", async () => {
    await 建客户(离职);
    await 全停();
    const 跑 = (id: string, to: string) => { 当(id, "ADMIN"); return 交接人工指定(离职, to, { 全部: true }, "同时点"); };
    const 结 = await Promise.allSettled([跑(系统, 甲), 跑(系统二, 乙)]);
    expect(await 待确认们()).toHaveLength(1);
    expect(结.filter((x) => x.status === "fulfilled" && x.value.ok).length).toBe(1);
  });
});

describe("记录、通知、确认", () => {
  it("操作日志一条（带原因和人工指定）、通知接手人一条；被暂停的接手人能确认，客户备注带原因", async () => {
    const c = await 建客户(离职);
    await 全停();
    const r = await 交接人工指定(离职, 甲, { 全部: true }, "全员暂停期间业务不能断");
    expect(r.ok).toBe(true);
    const 日志 = (await 日志们()).filter((l) => (l.detail ?? "").includes("人工指定"));
    expect(日志).toHaveLength(1);
    expect(日志[0].summary).toContain("全员暂停期间业务不能断");
    const 通知 = await prisma.entNotice.findMany({ where: { userId: 甲 } });
    expect(通知).toHaveLength(1);
    // 接手人确认：被暂停也能确认（人工指定那一道放行）
    当(甲);
    const h = (await 待确认们())[0];
    expect(await 确认交接(h.id)).toMatchObject({ ok: true });
    const 客户 = await prisma.customer.findUniqueOrThrow({ where: { id: c } });
    expect(客户.salesOwnerId).toBe(甲);
    expect(客户.remark ?? "").toContain("人工指定");
    expect(客户.remark ?? "").toContain("全员暂停期间业务不能断");
  });

  it("普通交接（非人工指定）给被暂停的人：照旧被拦", async () => {
    await 建客户(离职);
    await 全停();
    const r = await 交接全部(离职, 甲);
    expect(r).toMatchObject({ ok: false, error: expect.stringContaining("暂停") });
  });
});

describe("下拉置灰（B）", () => {
  it("置灰候选：暂停的人照样列出、带原因；默认候选仍不列；成员选项把他置灰并写原因，没暂停的不动", async () => {
    await 暂停(甲);
    当(系统, "ADMIN");
    const 灰 = await 公海分配候选({ id: 系统, role: "ADMIN" }, { 置灰: true });
    const 他 = 灰.find((u) => u.id === 甲);
    expect(他).toMatchObject({ 暂停话: expect.stringContaining("暂停") });
    expect(灰.find((u) => u.id === 乙)).not.toHaveProperty("暂停话");
    expect((await 公海分配候选({ id: 系统, role: "ADMIN" })).some((u) => u.id === 甲)).toBe(false);
    const 选项 = 成员选项(灰);
    expect(选项.find((o) => o.value === 甲)).toMatchObject({ disabled: true, label: expect.stringContaining("暂停") });
    expect(选项.find((o) => o.value === 乙)).toEqual({ value: 乙, label: "b" });
  });
  it("带暂停：话们空 = 原样；规则「线索分配」关着 = 没人置灰（和服务端闸同一口径）", async () => {
    const us = [{ id: 甲, name: "a", email: "a@x" }];
    expect(带暂停(us, {})).toBe(us);
    await 暂停(甲);
    expect(await 暂停置灰话们()).toHaveProperty(甲);
    await setSetting(规则.线索分配.key, false);
    invalidateSettingsCache();
    expect(await 暂停置灰话们()).toEqual({});
  });
});

it("本人关了接收的也灰（T-1561，服务端哪种办法都拦）；只关周末假日接收的不灰；又被暂停的写暂停", async () => {
  await setSetting("enterprise.receive_self", { [甲]: { 接收: false, 周末假日接收: false }, [乙]: { 接收: true, 周末假日接收: false } });
  invalidateSettingsCache();
  expect(await 暂停置灰话们()).toEqual({ [甲]: "「接收新线索」关着" });
  await 暂停(甲);
  expect((await 暂停置灰话们())[甲]).toContain("暂停");
});

describe("置灰补齐：可指定名单 / 分配框 / 建档向导 / 卡片 / 项目转让 / 客户表单", () => {
  it("可指定名单：暂停的人不在名单里也照列、灰着写原因；不在名单的普通人仍不列；现值是暂停的人不重复", async () => {
    await 暂停(甲);
    const 灰 = 成员选项(带暂停([{ id: 甲, name: "a", email: "a@x" }, { id: 乙, name: "b", email: "b@x" }, { id: 上级, name: "m", email: "m@x" }], await 暂停置灰话们()));
    const 出 = 指定选项(灰, [乙], null, 甲, [甲]);
    expect(出.map((o) => o.value)).toEqual([甲, 乙]);
    expect(出.find((o) => o.value === 甲)).toMatchObject({ disabled: true, label: expect.stringContaining("暂停") });
    expect(出.some((o) => o.value === 上级)).toBe(false);
    expect(指定选项(灰, [乙], null, null, [甲]).filter((o) => o.value === 甲)).toHaveLength(1);
  });
  it("话们除现任：只去掉传进来的现任负责人，自己被暂停自己也灰（项目转给自己照样查暂停，project/db.ts）", async () => {
    await 暂停(甲, 乙);
    // 项目页（load.ts）只传现任负责人：乙是现任，操作人甲自己被暂停 = 甲仍在话里（灰）
    const 话 = await 暂停置灰话们除(乙);
    expect(话).not.toHaveProperty(乙);
    expect(话).toHaveProperty(甲);
    // 什么都不去掉（null）= 全部暂停的人都灰
    expect(Object.keys(await 暂停置灰话们除(null)).sort()).toEqual([甲, 乙].sort());
    expect(await 暂停置灰话们除(甲, 乙)).toEqual({});
  });
  it("分配框候选：暂停的人带暂停话，没暂停的不带", async () => {
    await 暂停(甲);
    当(系统, "ADMIN");
    const 行 = (await 分配候选人()) ?? [];
    expect(行.find((r) => r.userId === 甲)).toMatchObject({ 暂停话: expect.stringContaining("暂停") });
    expect(行.find((r) => r.userId === 乙)).not.toHaveProperty("暂停话");
  });
  it("建档向导数据：别人被暂停带暂停话，自己（暂停了也）不带", async () => {
    await 暂停(甲, 乙);
    const 数 = await 建档向导数据({ id: 甲, name: "a", email: "a@x", role: "SALES", title: "", avatar: null } as never);
    expect(数.users.find((u) => u.id === 乙)).toMatchObject({ 暂停话: expect.stringContaining("暂停") });
    expect(数.users.find((u) => u.id === 甲)).not.toHaveProperty("暂停话");
  });
});

describe("审后改（T-0384）", () => {
  const 人工给甲 = async () => {
    await 建客户(离职);
    await 全停();
    expect((await 交接人工指定(离职, 甲, { 全部: true }, "全员暂停期间业务不能断")).ok).toBe(true);
  };
  it("人工指定改给别人：放行跟着清掉（原因留在操作日志），新接手人被暂停后确认被拒", async () => {
    await 人工给甲();
    await 暂停(系统, 系统二, 上级, 甲); // 乙放开，才能被改成接手人
    当(系统, "ADMIN");
    expect(await 改接手人((await 待确认们())[0].id, 乙)).toMatchObject({ ok: true });
    const h = (await 待确认们())[0];
    expect(h.toUserId).toBe(乙);
    expect(h.reason).toBeNull();
    expect((await 日志们()).some((l) => (l.summary ?? "").includes("全员暂停期间业务不能断"))).toBe(true);
    await 全停(); // 乙现在也被暂停
    当(乙);
    expect(await 确认交接(h.id)).toMatchObject({ ok: false, error: expect.stringContaining("暂停") });
    expect((await 待确认们())).toHaveLength(1);
  });
  it("改给别人后乙正常确认：客户备注和待确认条都不带人工原因", async () => {
    const c = await 建客户(离职);
    await 全停();
    await 交接人工指定(离职, 甲, { 全部: true }, "全员暂停期间业务不能断");
    await 暂停(系统, 系统二, 上级, 甲);
    当(系统, "ADMIN");
    await 改接手人((await 待确认们())[0].id, 乙);
    await 暂停(); // 全放开
    当(乙);
    expect(await 确认交接((await 待确认们())[0].id)).toMatchObject({ ok: true });
    const 客户 = await prisma.customer.findUniqueOrThrow({ where: { id: c } });
    expect(客户.salesOwnerId).toBe(乙);
    expect(客户.remark ?? "").not.toContain("全员暂停期间业务不能断");
    expect(客户.remark ?? "").not.toContain("人工指定");
  });
  it("非离职的转让单即使 reason 长得像人工指定，被暂停的接手人也不放行", async () => {
    const c = await 建客户(上级);
    await prisma.entHandover.create({ data: { kind: "转让", status: "待确认", fromUserId: 上级, toUserId: 甲, byUserId: 上级, way: "单个", customerIds: JSON.stringify([c]), projectIds: "[]", reason: `${人工指定前缀}伪造` } });
    await 暂停(甲);
    当(甲);
    const h = (await prisma.entHandover.findMany({ where: { kind: "转让" } }))[0];
    expect(await 确认交接(h.id)).toMatchObject({ ok: false, error: expect.stringContaining("暂停") });
  });
  it("暂停可指定：只收除了暂停其余都合格的人（销售 / 销售管理），不收不是这些角色的、停用的", async () => {
    await 暂停(甲, 系统二, 离职);
    const 们 = await 暂停可指定的人(await 读组织());
    expect(们).toContain(甲);
    expect(们).not.toContain(系统二);
    expect(们).not.toContain(离职);
    expect(们).not.toContain(乙);
  });
  it("指定选项：没在「暂停可指定」里的暂停同事（别的线 / 别的角色）不露；在的灰着露", async () => {
    await 暂停(甲, 乙);
    const 灰 = 成员选项(带暂停([{ id: 甲, name: "a", email: "a@x" }, { id: 乙, name: "b", email: "b@x" }], await 暂停置灰话们()));
    const 内贸表 = { 内贸: [甲], 外贸: [乙] };
    const 内贸 = 指定选项(灰, [], null, null, 方向可指定([甲, 乙], 内贸表, "内贸"));
    expect(内贸.map((o) => o.value)).toEqual([甲]);
    expect(内贸[0]).toMatchObject({ disabled: true });
    expect(指定选项(灰, [], null, null, null)).toEqual([]);
  });
  it("客户列表只发候选里有的暂停话", () => {
    expect(只留候选的暂停话({ [甲]: "暂停", [乙]: "暂停" }, [{ id: 甲 }])).toEqual({ [甲]: "暂停" });
  });
});
