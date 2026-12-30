/**
 * 1217A-211 必改 2：设置 › 操作日志里的费用字段改动，范围不是「全部」时只给「看得到这个项目的金额 + 看得到这个字段」的人看；
 * 筛在取 200 条之前（被筛掉的不占名额）。数据都是编的，不依赖真实今天（日志时间用固定起点往后排）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 写能力开关 } from "@/lib/capability-store";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 权限组织 } from "@/lib/enterprise/org";
import { 日志范围of } from "@/lib/enterprise/log-scope";
import { 读操作日志, 日志取数上限 } from "@/lib/enterprise/log-read";
import { 加费用字段 } from "@/packs/finance/lib/fee-fields-admin";
import { 费用值动作 } from "@/packs/finance/lib/fee-values";

const 起点 = 1_700_000_000_000;
type 人 = { id: string; name: string; email: string; role: string; title: string; avatar: null };
const 造人 = async (key: string, name: string, role: string, bizRole: string, managerId: string | null = null): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, line: null, deptId: null, managerId } });
  return { id: u.id, name, email: `${key}@x`, role, title: "", avatar: null };
};
let 管理: 人, 销管: 人, 下属: 人, 别组销管: 人, 别组: 人, 看得见项目: string, 看不见项目: string, 公开字段: string, 私有字段: string;
let 秒 = 0;
const 记费用 = (userId: string, 项目: string, 字段Id: string, 摘要: string) =>
  prisma.auditLog.create({ data: { userId, userName: userId, action: 费用值动作, entity: "Project", entityId: 项目, at: new Date(起点 + ++秒 * 1000), summary: 摘要, detail: JSON.stringify({ 字段Id, 改前: null, 改后: 123 }) } });
const 读 = (谁: 人) => 以谁的身份(谁.id, async () => 读操作日志(日志范围of(谁, await 权限组织(), false), 谁));

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 秒 = 0;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管理 = await 造人("adm", "ADMIN", "ADMIN", "director");
  销管 = await 造人("sm", "测试销管甲", "SALES", "sales_mgr");
  下属 = await 造人("sub", "测试销售甲", "SALES", "sales", 销管.id);
  别组销管 = await 造人("sm2", "测试销管乙", "SALES", "sales_mgr");
  别组 = await 造人("oth", "测试销售乙", "SALES", "sales", 别组销管.id);
  await setSetting("business", { projectMode: true });
  await 写能力开关("finance-mgmt", true); invalidateSettingsCache();
  const c = await prisma.customer.create({ data: { name: "编造客户一", phone: "13900000001", salesOwnerId: 下属.id } });
  const 造 = async (name: string, owner: 人) => (await prisma.project.create({ data: { name, customerId: c.id, ownerId: owner.id, creatorId: owner.id, amount: 10, phase: "订单", node: "合同签订", contractAmount: 1000 } as never })).id;
  看得见项目 = await 造("编造订单甲", 下属); 看不见项目 = await 造("编造订单乙", 别组);
  const 加 = async (名: string, view: string[] | null) => { const r = await 以谁的身份(管理.id, () => 加费用字段(管理, { name: 名, fillRoles: ["sales"], viewRoles: view }, new Date(起点))); if (!r.ok) throw new Error(r.error); return r.id; };
  公开字段 = await 加("保险费", null); 私有字段 = await 加("物流费用", ["director"]);
  忘掉企业版范围();
});
afterEach(async () => { await 写能力开关("finance-mgmt", undefined); vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("设置 › 操作日志：费用字段改动按「看得到项目金额 + 看得到字段」筛", () => {
  it("销售管理只看到：看得到的项目 × 看得到的字段；私有字段、看不到的项目那几条没有金额也没有字段名；别的日志照旧", async () => {
    await prisma.auditLog.create({ data: { userId: 下属.id, userName: "x", action: "update", entity: "Project", entityId: 看得见项目, at: new Date(起点), summary: "普通改动" } });
    await 记费用(下属.id, 看得见项目, 公开字段, "项目「编造订单甲」保险费：— → ¥ 123");
    await 记费用(下属.id, 看得见项目, 私有字段, "项目「编造订单甲」物流费用：— → ¥ 123");
    await 记费用(下属.id, 看不见项目, 公开字段, "项目「编造订单乙」保险费：— → ¥ 123");
    const 摘要们 = (await 读(销管)).map((l) => l.summary);
    expect(摘要们).toContain("普通改动");
    expect(摘要们).toContain("项目「编造订单甲」保险费：— → ¥ 123");
    expect(摘要们.join("|")).not.toContain("物流费用");
    expect(摘要们.join("|")).not.toContain("编造订单乙");
  });
  it("系统管理员（范围 = 全部）照旧全看", async () => {
    await 记费用(下属.id, 看得见项目, 私有字段, "项目「编造订单甲」物流费用：— → ¥ 123");
    await 记费用(下属.id, 看不见项目, 公开字段, "项目「编造订单乙」保险费：— → ¥ 123");
    expect((await 以谁的身份(管理.id, () => 读操作日志({ 全部: true }, 管理))).filter((l) => l.action === 费用值动作)).toHaveLength(2);
  });
  it("筛在取 200 条之前：被筛掉的费用日志不占名额，更早的普通日志还在", async () => {
    await prisma.auditLog.create({ data: { userId: 下属.id, userName: "x", action: "update", entity: "Project", entityId: 看得见项目, at: new Date(起点 - 1000), summary: "更早的普通改动" } });
    for (let i = 0; i < 日志取数上限 + 5; i++) await 记费用(下属.id, 看得见项目, 私有字段, `项目「编造订单甲」物流费用 第${i}次`);
    const 行 = await 读(销管);
    expect(行.map((l) => l.summary)).toEqual(["更早的普通改动"]);
  });
  it("财务管理关着：销售管理看不到任何费用字段日志", async () => {
    await 记费用(下属.id, 看得见项目, 公开字段, "项目「编造订单甲」保险费：— → ¥ 123");
    await 写能力开关("finance-mgmt", undefined); invalidateSettingsCache();
    expect(await 读(销管)).toEqual([]);
  });
});
