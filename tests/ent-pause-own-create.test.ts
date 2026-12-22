/**
 * 1215A-06：管理员那一侧的「暂停」也拦本人自己新建（Even E-1136 第 10 条、E-1137 第三节）。
 * 三种状态 × 各入口：手动暂停、手动禁止、回收满自动暂停（再加原来的本人关接收对拍）；服务端提交那一刻读到的状态为准（管理员刚暂停、本人正提交）；
 * 时钟用全局注入的接收时钟（tests/setup-receive-clock.ts），回收事件时刻按它往前推，不写日历日期。数据全是编的。
 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { saveCustomer } from "@/app/(app)/customers/actions";
import { 建档向导, 建档只建客户 } from "@/app/(app)/projects/actions";
import { 给客户建项目 } from "@/app/(app)/customers/[id]/project-actions";
import { 执行导入, 预览导入 } from "@/app/(app)/customers/import-actions";
import { 接收现在 } from "@/lib/enterprise/receive-clock";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 自动分配不参与key } from "@/lib/enterprise/lead-assign";
import { 存回收上限, 记回收, 解除回收暂停 } from "@/lib/enterprise/recycle-cap";
import { 手动暂停自建话 } from "@/lib/enterprise/receive-pause";
import { 自建提前话 } from "@/lib/enterprise/receive-create-ui";
import { 自建不接收话 } from "@/lib/enterprise/receive-create";
import { BUSINESS_PRESETS } from "@/lib/business-config";
import { 字段表, 猜列 } from "@/lib/import/fields";

afterAll(() => prisma.$disconnect());
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
let 总管理: 人, 销管: 人, 销售: 人, 别人: 人;
let 号序 = 0;
const 造人 = async (key: string, role: string, bizRole: string, line?: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, ...(line ? { line } : {}) } });
  return { id: u.id, name: key, email: `${key}@x`, role, title: "", avatar: null };
};
const 以 = <T,>(u: 人, fn: () => Promise<T>): Promise<T> => { mocks.user = { ...u }; 忘掉企业版范围(); invalidateSettingsCache(); return 以谁的身份(u.id, fn); };
const 新号 = () => `139100${String(++号序).padStart(5, "0")}`;
const 客户入参 = (负责: string, 名: string) => ({
  name: 名, phone: 新号(), school: null, grade: null, major: null, followStatus: "待跟进", decisionStatus: "了解中", expectedSignAt: null, remark: null,
  salesOwnerId: 负责, channelId: null, referrerCustomerId: null, touchpoint: "公司资源", 企业资料: { bizLine: "内贸" },
});
const 跟进 = { type: "PHONE", content: "电话聊了需求", occurredAt: new Date(接收现在().getTime() - 30 * 24 * 3600_000).toISOString(), 节点: "潜客培育", 明确回复: false };
const 向导入参 = (负责: string, 名: string, 分配方式?: number) => ({
  客户: 客户入参(负责, 名), 联系人: { name: "王经理", position: "采购", phone: 新号() },
  项目: { name: "一期", amount: 0, currency: "CNY", ownerId: 负责, 业务线: "内贸", ...(分配方式 === undefined ? {} : { 分配方式 }) }, 跟进, 向导页: true, // 真页面（ProjectWizard）交 true；首页 AI 卡不交（下面「首页 AI 建档卡」组钉住：服务端按最终负责人判，替别人建不误拦）
}) as never;
const 只建入参 = (负责: string, 名: string) => ({ 客户: 客户入参(负责, 名), 联系人: { name: "李经理", position: "采购", phone: "" }, 跟进 }) as never;
const 行数 = async () => ({ 客户: await prisma.customer.count(), 项目: await prisma.project.count(), 联系人: await prisma.contact.count() });
const 成了 = (r: unknown) => (r as { ok?: boolean }).ok === true;

type 态 = "暂停" | "禁止" | "回收满" | "本人关";
const 话of = (t: 态): string => (t === "本人关" ? 自建不接收话 : t === "回收满" ? "" : 手动暂停自建话(t));
const 进入 = async (u: 人, t: 态) => {
  if (t === "本人关") await 存本人接收(u.id, { 接收: false });
  else if (t === "回收满") {
    const 现在 = 接收现在();
    await 存回收上限({ 超时: 1, 沉睡: null, 能自领公海: false }, new Date(现在.getTime() - 3600_000));
    await 记回收(u.id, "超时", `对象-${u.id}`, new Date(现在.getTime() - 1800_000));
  } else {
    await setSetting(规则.线索分配.key, true);
    await setSetting(自动分配不参与key, { [u.id]: t });
  }
  invalidateSettingsCache();
};
const 离开 = async (u: 人, t: 态) => {
  if (t === "本人关") await 存本人接收(u.id, { 接收: true });
  else if (t === "回收满") await 解除回收暂停(u.id, 接收现在());
  else await setSetting(自动分配不参与key, {});
  invalidateSettingsCache();
};
const 拦了 = (r: unknown, t: 态) => (r as { ok?: boolean; error?: string }).ok === false && (r as { error?: string }).error === 话of(t);
const 全部态: 态[] = ["暂停", "本人关"]; // 1215A-06c：「禁止」不管自建（只挡自动、指定），单独一条用例；1215A-06e：「回收满」也不拦自建，单独一组

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  总管理 = await 造人("director", "ADMIN", "director");
  销管 = await 造人("mgr", "MANAGER", "sales_mgr");
  销售 = await 造人("sales", "SALES", "sales");
  别人 = await 造人("other", "SALES", "sales", "内贸");
});

describe.each(全部态)("自己新建被拦：%s", (t) => {
  it("新建客户（saveCustomer，含首页 AI 卡 / 手机走的同一动作）：拦、话说清、不多行；恢复后照建", async () => {
    await 进入(销售, t);
    const 前 = await 行数();
    const r = await 以(销售, () => saveCustomer(客户入参(销售.id, "客户甲") as never));
    expect(拦了(r, t), JSON.stringify(r)).toBe(true);
    expect(await 行数()).toEqual(前);
    await 离开(销售, t);
    expect(成了(await 以(销售, () => saveCustomer(客户入参(销售.id, "客户甲") as never)))).toBe(true);
  });
  it("建档向导（新客户 + 项目，含首页 AI 卡）：默认 / 暂不分配 / 个人自持都拦、不多行", async () => {
    await 进入(销售, t);
    const 前 = await 行数();
    for (const 方式 of [undefined, 3, 4]) expect(拦了(await 以(销售, () => 建档向导(向导入参(销售.id, `向导${方式}`, 方式))), t), `方式 ${方式}`).toBe(true);
    expect(await 行数()).toEqual(前);
    await 离开(销售, t);
    expect(成了(await 以(销售, () => 建档向导(向导入参(销售.id, "向导恢复"))))).toBe(true);
  });
  it("建档只建客户 / 客户下新建项目：拦、不多行", async () => {
    const c = await prisma.customer.create({ data: { name: "自己的客户", phone: 新号(), salesOwnerId: 销售.id, bizLine: "内贸" } });
    await 进入(销售, t);
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => 建档只建客户(只建入参(销售.id, "只建甲"))), t)).toBe(true);
    const 项目入参 = { customerId: c.id, 项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: 销售.id, 业务线: "内贸" }, 跟进 } as never;
    expect(拦了(await 以(销售, () => 给客户建项目(项目入参)), t)).toBe(true);
    expect(await 行数()).toEqual(前);
  });
  it("别人替他建（总管理、销售管理建、负责人是别人）：不拦这位建的人", async () => {
    await 进入(总管理, t);
    const r = await 以(总管理, () => saveCustomer(客户入参(别人.id, "替别人") as never));
    expect(成了(r), JSON.stringify(r)).toBe(true);
    await 进入(销管, t);
    const r2 = await 以(销管, () => saveCustomer(客户入参(别人.id, "管替别人") as never));
    expect(成了(r2), JSON.stringify(r2)).toBe(true);
  });
  it("销售管理自己新建也拦（角色不同、同一处判）", async () => {
    await 进入(销管, t);
    expect(拦了(await 以(销管, () => saveCustomer(客户入参(销管.id, "示例管自建") as never)), t)).toBe(true);
  });
  it("Excel 导入（新行落自己名下）：预览标行并写出话、真导入进不了、不多客户；恢复后照建", async () => {
    await 进入(总管理, t);
    const 表头 = ["姓名", "手机"];
    const 方案 = (数据: string[][]) => ({ 表头, 数据, 映射: 猜列(表头, 字段表(BUSINESS_PRESETS["通用销售"])), 重复行: "补空" as const });
    const 数据 = [["导入甲", 新号()], ["导入乙", 新号()]];
    const 看 = await 以(总管理, () => 预览导入(方案(数据)));
    if (!看.ok) throw new Error(看.error);
    expect(看.预览.新建被拦).toEqual({ 行: 2, 话: 话of(t) });
    const 关 = await 以(总管理, () => 执行导入(方案(数据), "a.xlsx"));
    if (!关.ok) throw new Error(关.error);
    expect([关.新建, 关.进不了]).toEqual([0, 2]);
    expect(await prisma.customer.count()).toBe(0);
    await 离开(总管理, t);
    const 开 = await 以(总管理, () => 执行导入(方案(数据), "b.xlsx"));
    if (!开.ok) throw new Error(开.error);
    expect(开.新建).toBe(2);
  });
  it("表单提前提示：管理员暂停 → 给整句（不给去设置的链接）；本人关 → 给 null 走原话", async () => {
    await 进入(销售, t);
    expect(await 自建提前话(销售.id)).toBe(t === "本人关" ? null : 话of(t));
  });
});

describe("两人同时：以服务端提交那一刻的状态为准", () => {
  it("表单打开时没暂停（提前提示为空），管理员暂停后本人提交 → 服务端拦；管理员恢复后再提交 → 成", async () => {
    expect(await 自建提前话(销售.id)).toBeNull();
    await 进入(销售, "暂停");
    const 前 = await 行数();
    expect(拦了(await 以(销售, () => saveCustomer(客户入参(销售.id, "刚暂停") as never)), "暂停")).toBe(true);
    expect(await 行数()).toEqual(前);
    await 离开(销售, "暂停");
    expect(成了(await 以(销售, () => saveCustomer(客户入参(销售.id, "刚恢复") as never)))).toBe(true);
  });
  it("存着的草稿 / 已填内容：被拦时库里不落行，同一份入参恢复后原样能建（不丢内容在前端，服务端只给原因）", async () => {
    const 入参 = 客户入参(销售.id, "草稿客户");
    await 进入(销售, "暂停");
    expect(拦了(await 以(销售, () => saveCustomer(入参 as never)), "暂停")).toBe(true);
    expect(await prisma.customer.count({ where: { name: "草稿客户" } })).toBe(0);
    await 离开(销售, "暂停");
    expect(成了(await 以(销售, () => saveCustomer(入参 as never)))).toBe(true);
    expect(await prisma.customer.count({ where: { name: "草稿客户" } })).toBe(1);
  });
});

describe("规则「线索分配」没开：手动暂停不管（和指定同一口径）", () => {
  it("规则关着 + 手动暂停 → 照建", async () => {
    await setSetting(规则.线索分配.key, false);
    await setSetting(自动分配不参与key, { [销售.id]: "暂停" });
    invalidateSettingsCache();
    expect(成了(await 以(销售, () => saveCustomer(客户入参(销售.id, "规则关着") as never)))).toBe(true);
  });
});

describe("手动禁止（1215A-06c）：自己新建照旧放行", () => {
  it("禁止的人新建客户 / 提前提示为空 / 归档导入落到他名下照导", async () => {
    await 进入(销售, "禁止");
    expect(await 自建提前话(销售.id)).toBeNull();
    expect(成了(await 以(销售, () => saveCustomer(客户入参(销售.id, "禁止自建") as never)))).toBe(true);
    expect(await prisma.customer.count({ where: { name: "禁止自建" } })).toBe(1);
  });
});

describe("回收满（1215A-06e）：不拦本人自己新建；回收满 + 手动暂停 = 拦（话是手动暂停那句）", () => {
  it("回收满的人新建客户 / 建档向导 / 客户下新建项目 / 提前提示 / Excel 导入落自己名下：都不拦", async () => {
    const c = await prisma.customer.create({ data: { name: "自己的客户", phone: 新号(), salesOwnerId: 销售.id, bizLine: "内贸" } });
    await 进入(销售, "回收满");
    await 进入(总管理, "回收满");
    expect(await 自建提前话(销售.id)).toBeNull();
    expect(成了(await 以(销售, () => saveCustomer(客户入参(销售.id, "回收满自建") as never)))).toBe(true);
    expect(成了(await 以(销售, () => 建档向导(向导入参(销售.id, "回收满向导"))))).toBe(true);
    expect(成了(await 以(销售, () => 建档只建客户(只建入参(销售.id, "回收满只建"))))).toBe(true);
    const 项目入参 = { customerId: c.id, 项目: { name: "新一单", amount: 0, currency: "CNY", ownerId: 销售.id, 业务线: "内贸" }, 跟进 } as never;
    expect(成了(await 以(销售, () => 给客户建项目(项目入参)))).toBe(true);
    const 表头 = ["姓名", "手机"];
    const 方案 = { 表头, 数据: [["回收满导入", 新号()]], 映射: 猜列(表头, 字段表(BUSINESS_PRESETS["通用销售"])), 重复行: "补空" as const };
    const 看 = await 以(总管理, () => 预览导入(方案));
    if (!看.ok) throw new Error(看.error);
    expect(看.预览.新建被拦).toBeUndefined();
    const 开 = await 以(总管理, () => 执行导入(方案, "c.xlsx"));
    if (!开.ok) throw new Error(开.error);
    expect(开.新建).toBe(1);
  });
  it("回收满 + 手动暂停 同一人：拦、话用手动暂停那句；手动暂停恢复后即放行", async () => {
    await 进入(销售, "回收满");
    await 进入(销售, "暂停");
    const 前 = await 行数();
    const r = await 以(销售, () => saveCustomer(客户入参(销售.id, "两样都有") as never));
    expect((r as { ok?: boolean }).ok).toBe(false);
    expect((r as { error?: string }).error).toBe(手动暂停自建话("暂停"));
    expect(await 自建提前话(销售.id)).toBe(手动暂停自建话("暂停"));
    expect(await 行数()).toEqual(前);
    await 离开(销售, "暂停");
    expect(成了(await 以(销售, () => saveCustomer(客户入参(销售.id, "只剩回收满") as never)))).toBe(true);
  });
});
