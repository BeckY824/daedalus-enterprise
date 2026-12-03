/**
 * 公海客户号码打码：审查补的出口用例（E-628 三 审查必改 1、2、3）。
 * 每个出口：公海客户 JSON.stringify(结果) 不含原号（联系人的号、备注 / 沟通里写的号都算）；领回后同一出口含原号。
 * 客户名、项目名不过公海文字打码（交回里写明），这里不测。
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "x", email: "x@local", role: "SALES", title: "", avatar: null as string | null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/app/(app)/contacts/ContactsView", () => ({ default: () => null }));

import { prisma, defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 无负责人占位邮箱 } from "@/lib/pool";
import { 导出客户, 开始完整导出, 读取完整导出批次 } from "@/app/(app)/customers/export-action";
import { 全局搜索 } from "@/app/(app)/global-search";
import { 搜客户 } from "@/app/(app)/customers/[id]/pick";
import ContactsPage from "@/app/(app)/contacts/page";
import { TOOL_MAP, type ToolContext } from "@/lib/agent/tools";
import { 公海文字打码 } from "@/lib/enterprise/phone-mask";
import { 预览联系人们 } from "@/lib/enterprise/customer-merge";
import { 客户沟通汇总, 列表最近一句们 } from "@/lib/enterprise/customer-follow-feed";
import { loadFollowHistory } from "@/app/(app)/customers/[id]/follow-history-actions";
import { 认回其一 } from "@/lib/phone";

type 人 = { id: string; name: string; role: string };
async function 造人(key: string, 业务: { bizRole: string }): Promise<人> {
  const u = await raw.user.create({ data: { email: `${key}@test`, name: key, title: "", role: "SALES", password: "x", active: true } });
  await raw.entMember.create({ data: { userId: u.id, ...业务 } });
  return { id: u.id, name: key, role: "SALES" };
}
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name, role: u.role }; };

let 总管理: 人;
const 联系号 = "13866665678";
const 备注号 = "13711112222";
const 沟通号 = "13722223333";
const 全部原号 = [联系号, 备注号, 沟通号];

const ctx = (): ToolContext => ({
  userId: 总管理.id, userName: 总管理.name,
  b: { customer: "客户", brief: "", statusLabels: {}, 术语: {} } as never, recordOffset: 0, proposals: [],
});
const 跑 = (名: string, args: Record<string, unknown>) => 以谁的身份(总管理.id, () => TOOL_MAP.get(名)!.run(args, ctx()));
const 全文 = (r: { summary: string; data: unknown }) => `${r.summary}\n${JSON.stringify(r.data)}`;
const 不含 = (t: string, 们 = 全部原号) => { for (const h of 们) expect(t).not.toContain(h); };
const 含 = (t: string, 们 = 全部原号) => { for (const h of 们) expect(t).toContain(h); };

beforeAll(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await prisma.setting.upsert({ where: { key: 规则.按组织看客户.key }, update: { value: "true" }, create: { key: 规则.按组织看客户.key, value: "true" } });
  总管理 = await 造人("director", { bizRole: "director" });
  const 占位 = await raw.user.create({ data: { email: 无负责人占位邮箱, name: "占位", title: "", role: "SALES", password: "x", active: false } });
  await raw.customer.create({ data: { id: "cj", name: "公海甲", phone: "", salesOwnerId: 占位.id, remark: `老板私人号 ${备注号} 别外传` } });
  await raw.customerPool.create({ data: { customerId: "cj", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });
  await raw.contact.create({ data: { id: "pj", name: "联系人甲", phone: 联系号, customerId: "cj", isPrimary: true, remark: `备用 ${备注号}` } });
  await raw.followUp.create({ data: { customerId: "cj", ownerId: 总管理.id, type: "PHONE", title: "回电", content: `他留的新号 ${沟通号}，晚上打`, occurredAt: new Date(Date.UTC(2026, 10, 1)) } });
  await raw.task.create({ data: { customerId: "cj", ownerId: 总管理.id, title: `回拨 ${沟通号}` } });
  忘掉企业版范围();
}, 120_000);
afterAll(async () => {
  vi.unstubAllEnvs();
  忘掉企业版范围();
  await prisma.$disconnect();
});

// 每条用例开头都先把客户放回公海（上一条失败时停在「领回」状态也不连累后面）
beforeEach(async () => { await raw.customerPool.upsert({ where: { customerId: "cj" }, update: {}, create: { customerId: "cj", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } }); });
const 领回 = () => raw.customerPool.deleteMany({ where: { customerId: "cj" } });
const 再入公海 = () => raw.customerPool.create({ data: { customerId: "cj", reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) } });

describe("公海文字打码（纯函数）", () => {
  it("在公海才打；日期、金额不动；客户名不过这里", () => {
    expect(公海文字打码(`打 ${备注号} 或 2026-11-18 08:00，报价 1250000.00 元`, true)).toBe("打 137****2222 或 2026-11-18 08:00，报价 1250000.00 元");
    expect(公海文字打码(`打 ${备注号}`, false)).toBe(`打 ${备注号}`);
    expect(公海文字打码("010-88886666", true)).toBe("010-****");
    expect(公海文字打码(null, true)).toBeNull();
  });
});

describe("导出（导出客户、读一批 两段）", () => {
  it("导出客户：客户表和跟进表都没有原号；领回后有", async () => {
    当(总管理);
    const 导 = async (条件: object) => JSON.stringify(await 以谁的身份(总管理.id, () => 导出客户(条件 as never)));
    const t = await 导({ pool: "1" });
    expect(t).toContain("公海甲");
    不含(t);
    await 领回();
    含(await 导({}), 全部原号);
    await 再入公海();
  });
  it("读一批（完整导出）：客户段、跟进段都没有原号；领回后有", async () => {
    当(总管理);
    const 全 = async (条件: object) => {
      const 起 = await 以谁的身份(总管理.id, () => 开始完整导出(条件 as never));
      const a = await 以谁的身份(总管理.id, () => 读取完整导出批次(条件 as never, 起.截止, "客户"));
      const b = await 以谁的身份(总管理.id, () => 读取完整导出批次(条件 as never, 起.截止, "跟进"));
      return JSON.stringify([a, b]);
    };
    const t = await 全({ pool: "1" });
    expect(t).toContain("公海甲");
    不含(t);
    await 领回();
    含(await 全({}), [备注号, 沟通号]);
    await 再入公海();
  });
});

describe("AI：get_customer、query_records", () => {
  it("get_customer：备注、联系人、沟通时间线、任务都没有原号；领回后有", async () => {
    const t = 全文(await 跑("get_customer", { id: "cj" }));
    expect(t).toContain("138****5678");
    不含(t);
    await 领回();
    含(全文(await 跑("get_customer", { id: "cj" })));
    await 再入公海();
  });
  it("query_records 联系人表：电话和备注都没有原号；领回后有", async () => {
    const q = () => 跑("query_records", { 表: "联系人", 条件: [{ 字段: "姓名", 运算: "包含", 值: "联系人甲" }] });
    const t = 全文(await q());
    expect(t).toContain("联系人甲");
    不含(t);
    await 领回();
    含(全文(await q()), [联系号, 备注号]);
    await 再入公海();
  });
  it("query_records 跟进记录表：内容没有原号；领回后有", async () => {
    const q = () => 跑("query_records", { 表: "跟进记录", 条件: [{ 字段: "标题", 运算: "包含", 值: "回电" }] });
    const t = 全文(await q());
    expect(t).toContain("回电");
    不含(t);
    await 领回();
    含(全文(await q()), [沟通号]);
    await 再入公海();
  });
});

describe("联系人页、搜客户、全局搜索", () => {
  it("联系人页：行里没有原号（电话、备注）；领回后有", async () => {
    当(总管理);
    const 页 = async () => JSON.stringify(((await 以谁的身份(总管理.id, () => ContactsPage({ searchParams: Promise.resolve({}) }))) as unknown as { props: { rows: unknown } }).props.rows);
    const t = await 页();
    expect(t).toContain("联系人甲");
    不含(t);
    await 领回();
    含(await 页(), [联系号, 备注号]);
    await 再入公海();
  });
  it("搜客户（选客户弹窗）：附注里没有原号；领回后有", async () => {
    当(总管理);
    const 搜 = async () => JSON.stringify(await 以谁的身份(总管理.id, () => 搜客户(联系号)));
    const t = await 搜();
    expect(t).toContain("公海甲");
    不含(t);
    await 领回();
    含(await 搜(), [联系号]);
    await 再入公海();
  });
  it("全局搜索：结果里没有原号；领回后有", async () => {
    当(总管理);
    const 搜 = async () => JSON.stringify(await 以谁的身份(总管理.id, () => 全局搜索(联系号)));
    const t = await 搜();
    expect(t).toContain("联系人甲");
    不含(t, [联系号]);
    await 领回();
    含(await 搜(), [联系号]);
    await 再入公海();
  });
});

describe("客户页沟通记录、列表最近一句", () => {
  it("沟通汇总、旧版翻页、列表最近一句：公海没有原号；领回后有", async () => {
    当(总管理);
    const 读 = async () => JSON.stringify([
      await 以谁的身份(总管理.id, () => 客户沟通汇总(总管理, "cj")),
      await 以谁的身份(总管理.id, () => loadFollowHistory("cj")),
      await 以谁的身份(总管理.id, () => 列表最近一句们(总管理, [{ id: "cj", lastFollowAt: new Date(Date.UTC(2026, 10, 1)) }], false)),
    ]);
    const t = await 读();
    expect(t).toContain("回电");
    不含(t, [沟通号]);
    await 领回();
    含(await 读(), [沟通号]);
  });
});

describe("合并预览的联系人号码", () => {
  it("在公海的那家按公海码，不在公海的那家原样", async () => {
    await raw.customer.create({ data: { id: "cn", name: "普通乙", phone: "", salesOwnerId: 总管理.id } });
    await raw.contact.create({ data: { id: "pn", name: "联系人乙", phone: "13900001111", customerId: "cn", isPrimary: true } });
    await raw.contactMethod.create({ data: { customerId: "cn", contactId: "pn", kind: "phone", value: "13900001111", numberKey: "13900001111" } });
    await raw.contactMethod.create({ data: { customerId: "cj", contactId: "pj", kind: "phone", value: 联系号, numberKey: 联系号 } });
    await raw.contactMethod.create({ data: { customerId: "cj", contactId: "pj", kind: "wechat", value: "wxid_secret01", numberKey: "wxid_secret01" } }); // gitleaks:allow
    // 合并本身会拦下在公海的客户（先领出来再并），预览联系人们 仍按公海码出，防兜底之外的路径漏出
    const 乙 = JSON.stringify(await 以谁的身份(总管理.id, () => 预览联系人们(prisma, "cn", 总管理)));
    const 甲 = JSON.stringify(await 以谁的身份(总管理.id, () => 预览联系人们(prisma, "cj", 总管理)));
    expect(乙).toContain("13900001111");
    expect(甲).toContain("138****5678");
    不含(甲, [联系号]);
    expect(甲).not.toContain("wxid_secret01"); // gitleaks:allow
  });
});

describe("认回打码号：能对上的原号不止一个时不认", () => {
  const 们 = [{ kind: "phone", value: "13866665678" }, { kind: "phone", value: "13877775678" }];
  it("两个原号打出同一个公海码 = 按出现顺序逐个对应，提交里多出来的才不认", () => {
    const 用过 = new Map<string, number>();
    expect(认回其一("138****5678", "phone", 们, 用过)).toEqual({ 号: "13866665678" });
    expect(认回其一("138****5678", "phone", 们, 用过)).toEqual({ 号: "13877775678" });
    expect(认回其一("138****5678", "phone", 们, 用过)).toEqual({ 不认: true });
    // 不同种类、不同样子各算各的
    expect(认回其一("138****5678", "phone", 们, new Map())).toEqual({ 号: "13866665678" });
  });
  it("只对上一个、或同一个号出现两次 = 认回；一个都对不上 = 原样", () => {
    expect(认回其一("138****5678", "phone", [{ kind: "phone", value: "13866665678" }, { kind: "phone", value: "13866665678" }])).toEqual({ 号: "13866665678" });
    expect(认回其一("138****5678", "phone", [...们, { kind: "phone", value: "13999991111" }].slice(0, 1))).toEqual({ 号: "13866665678" });
    expect(认回其一("139****0000", "phone", 们)).toEqual({ 号: "139****0000" });
  });
});
