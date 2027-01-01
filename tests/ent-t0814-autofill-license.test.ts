/**
 * T-0814：自动填入字段、自动推进归付费授权。授权不含 = 手动记沟通不出补画像卡；有授权、管理员关了开关 = 建议卡保留；
 * 没有授权文件 = 没设算开，行为不变。数据全是编的。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 注入授权读取 } from "@/lib/capability";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { invalidateSettingsCache } from "@/lib/settings";
import { 取画像建议 } from "@/lib/project/profile-suggest";
import { 自动填入开着, 自动推进开着 } from "@/lib/biz-core/autofill-switch";
import { 开关of } from "@/lib/enterprise/switch-table";
import { 粘贴开关们 } from "@/lib/enterprise/paste-switches";

vi.mock("@/lib/llm", () => ({
  llmEnabled: async () => true,
  chatJSON: async () => ({ 建议: [{ 键: "budgetLevel", 值: "预算充足", 来源: "预算批下来了" }] }),
}));

let 还原 = () => {};
const 授权含 = (启用功能: string[]) => { 还原 = 注入授权读取(() => ({ 状态: "有效", 授权: { 版本: 1, 客户: "编的", 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能, 签发时间: "x" } })); };
let 人 = { id: "", name: "销售甲", role: "SALES" };
let 项目 = "", 沟通 = "";

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  清能力缓存();
  const u = await prisma.user.create({ data: { email: "a@x", name: "销售甲", title: "", role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
  人 = { id: u.id, name: u.name, role: "SALES" };
  const c = await prisma.customer.create({ data: { name: "编的客户", phone: "", salesOwnerId: u.id } });
  const p = await prisma.project.create({ data: { name: "编的项目", customerId: c.id, ownerId: u.id, creatorId: u.id, phase: "线索", node: "潜客培育" } });
  项目 = p.id;
  const f = await prisma.followUp.create({ data: { type: "PHONE", title: "", content: "预算批下来了", occurredAt: new Date(1_700_000_000_000), customerId: c.id, ownerId: u.id } });
  await prisma.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "潜客培育" } });
  沟通 = f.id;
});
afterEach(() => { 还原(); 还原 = () => {}; vi.unstubAllEnvs(); 清能力缓存(); });

const 出卡 = async () => !!(await 取画像建议(人, 项目, 沟通)).卡;

describe("付费授权", () => {
  it("没有授权文件：出卡，两个开关没设算开", async () => {
    expect(await 出卡()).toBe(true);
    expect([自动填入开着(), 自动推进开着()]).toEqual([true, true]);
  });
  it("授权不含：不出卡，两个开关都不起作用", async () => {
    授权含(["project"]);
    expect(await 出卡()).toBe(false);
    expect([自动填入开着(), 自动推进开着()]).toEqual([false, false]);
  });
  it("有授权、管理员关了自动填入：建议卡保留", async () => {
    授权含(["project", "home-paste-autofill"]);
    await 写能力开关("home-paste-autofill", false);
    expect(自动填入开着()).toBe(false);
    expect(await 出卡()).toBe(true);
  });
  it("两个开关标付费、不再挂在粘贴直写下面", () => {
    expect([开关of.paste_autofill.名, 开关of.paste_autoadvance.名]).toEqual(["自动填入字段（付费）", "自动推进（付费）"]);
    expect([开关of.paste_autofill.parent, 开关of.paste_autoadvance.parent]).toEqual([undefined, undefined]);
    expect(粘贴开关们.filter((x) => x.k.startsWith("paste_auto")).map((x) => x.名)).toEqual(["自动填入字段（付费）", "自动推进（付费）"]);
  });
});
