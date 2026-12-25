/**
 * T-1086 手写原因的类别小条：项目详情（项目页和客户页项目区同一份取数）给出「原因类别」。
 * 人名、公司名都是编造的
 */
import { 回收原因前缀 } from "@/lib/project/timeout";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const 桩 = vi.hoisted(() => ({ 我: { id: "", name: "", role: "SALES" }, 开: true, 视图: false }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", async (原) => ({ ...(await 原<object>()), useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 桩.我, getCurrentUser: async () => 桩.我 }));
vi.mock("@/lib/enterprise/reason-text-db", async (原) => ({ ...(await 原<object>()), 原因填写开着: () => 桩.开 }));
vi.mock("@/lib/enterprise/view-as", async (原) => ({ ...(await 原<object>()), 视图中跳过: async () => 桩.视图 }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 忘掉跨请求记住的 } from "@/lib/request-memo";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 记原因待归 } from "@/lib/enterprise/reason-class-run";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import ReasonClass from "@/components/ReasonClass";

type 人 = { id: string; name: string; role: string };
let 上级: 人, 销售: 人;
const 句 = "客户那边说这个需求今年已经不做了";
const 丢 = "对方预算被砍掉了明年再说";
const 退 = "手上忙不过来先放回去给别人";

async function 造人(email: string, name: string, role: string, bizRole: string, managerId?: string): Promise<人> {
  const u = await raw.user.create({ data: { email, name, title: "", role, password: "x" } });
  await raw.entMember.create({ data: { userId: u.id, bizRole, managerId: managerId ?? null } });
  return { id: u.id, name, role };
}
async function 造项目() {
  const c = await raw.customer.create({ data: { name: "编造展具类别店", phone: "", salesOwnerId: 销售.id, contacts: { create: { name: "测试联系人", isPrimary: true } } } });
  const p = await raw.project.create({ data: { name: "编造类别项目", customerId: c.id, ownerId: 销售.id, creatorId: 销售.id } });
  await raw.entLeadVerify.create({ data: { projectId: p.id, invalidReason: 句 } });
  const 痕 = (reason: string) => raw.projectNodeLog.create({ data: { projectId: p.id, userId: 销售.id, toPhase: "线索", toNode: "线索验证", reason } });
  const 丢行 = await 痕(丢), 退行 = await 痕(`${回收原因前缀}${退}`), 无类行 = await 痕("老数据里的一句没有类别行");
  const 登 = (来源: "判无效" | "终止或丢单" | "项目退公海", sourceId: string, 原文: string) => raw.$transaction((tx) => 记原因待归(tx as never, { 来源, sourceId, 原文, authorId: 销售.id }));
  await 登("判无效", p.id, 句);
  await 登("终止或丢单", `${p.id}:${丢行.id}`, 丢);
  await 登("项目退公海", `${p.id}:${退行.id}`, 退);
  return { p: p.id, 丢: `${p.id}:${丢行.id}`, 退: `${p.id}:${退行.id}`, 无: `${p.id}:${无类行.id}` };
}
const 读 = async (谁: 人, id: string) => {
  桩.我 = 谁;
  const r = await 以谁的身份(谁.id, () => 读项目详情(谁 as never, id));
  if (r.种 !== "有") throw new Error(r.种);
  return r.props.p.原因类别;
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  忘掉跨请求记住的();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.stubEnv("LLM_API_KEY", "");
  桩.开 = true; 桩.视图 = false;
  const 系管 = await 造人("sa@x", "系管某某", "ADMIN", "director");
  上级 = await 造人("m1@x", "上级某某", "MANAGER", "sales_mgr", 系管.id);
  销售 = await 造人("s1@x", "销售某某", "SALES", "sales", 上级.id);
});
afterEach(() => { vi.unstubAllEnvs(); 忘掉企业版范围(); });

describe("项目详情的原因类别", () => {
  it("上级看：线索验证一条、留痕两条，都能改；没类别行的不给", async () => {
    const x = await 造项目();
    const 出 = (await 读(上级, x.p))!;
    expect(Object.keys(出).sort()).toEqual([x.p, x.丢, x.退].sort());
    expect(出[x.p]).toMatchObject({ 来源: "判无效", 状态: "待归纳", 能改: true });
    expect(出[x.丢]).toMatchObject({ 来源: "终止或丢单", 能改: true });
    expect(出[x.退]).toMatchObject({ 来源: "项目退公海", 能改: true });
    expect(出[x.丢].名单.length).toBeGreaterThan(0);
  });
  it("写的人自己看得到、不能改；上级切换视角看别人时也不能改", async () => {
    const x = await 造项目();
    expect((await 读(销售, x.p))![x.p]).toMatchObject({ 能改: false, 名单: [] });
    桩.视图 = true;
    expect(Object.values((await 读(上级, x.p))!).map((v) => v.能改)).toEqual([false, false, false]);
  });
  it("开关关着：不给这一项", async () => {
    const x = await 造项目();
    桩.开 = false;
    expect(await 读(上级, x.p)).toBeUndefined();
  });
  it("没归好的小条写「归类中」", () => {
    const html = renderToStaticMarkup(createElement(ReasonClass, { 现状: { 来源: "判无效", sourceId: "a", hash: "h", 状态: "待归纳", 类别: null, 能改: false, 名单: [] } }));
    expect(html).toContain("类别：归类中");
  });
});
