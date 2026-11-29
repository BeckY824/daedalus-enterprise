/**
 * 设置：改必填清单前试算（C-05）、组织规则改回上一版（C-02）服务端。
 *   - 试算：只数在推（没结束、不在公海）、停在清单改了的节点上、按新清单还差的项目；没改的节点、没改清单不算；没权限改必填清单的人拿不到
 *   - 改回上一版：只系统管理员（业务角色）；只回最近一次；回退本身留一行（摘要「改回上一版」打头、detail 存回退后整份）；
 *     最近一次已经是回退、只有一行留痕、现在的设置和最近一行对不上（脚本改过）都拒；回完设置和上一版一样
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 默认组织规则 } from "@/lib/project/org-rules";
import { 读组织规则 } from "@/lib/project/org-rules-store";
import { 改组织规则 } from "@/app/(app)/projects/actions";
import { 试算必填Action, 预览回退Action, 回退上一版Action } from "@/app/(app)/settings/revert-trial-actions";

let 系统: string, 销售: string, 客户: string;
const 当 = (id: string, role: string) => { mocks.user = { ...mocks.user, id, role, name: id === 系统 ? "系统管理员甲" : "销售乙" }; };
const 项目 = (补: Record<string, unknown> = {}) =>
  prisma.project.create({ data: { name: "项目", customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "线索", node: "潜客培育", ...补 } });
const 日志们 = () => prisma.auditLog.findMany({ where: { entity: "Setting", entityId: "orgRules" }, orderBy: [{ at: "asc" }, { id: "asc" }] });

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  await setSetting("business", { projectMode: true });
  const 建 = async (email: string, bizRole: string, role: string) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole } });
    return id;
  };
  系统 = await 建("sys", "director", "ADMIN");
  销售 = await 建("sales", "sales", "SALES");
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 销售, customerNo: 123 } })).id;
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("改必填清单前试算", () => {
  beforeEach(async () => {
    当(系统, "ADMIN");
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { ...默认组织规则.节点推进, 开: true, 必填: {} } });
  });

  it("数在推、停在改了的节点、按新清单还差的；结束的、在公海的、别的节点的、已填齐的不算；名单带还差什么", async () => {
    await 项目({ name: "缺级别甲" });
    await 项目({ name: "缺级别乙" });
    await 项目({ name: "已填", level: "A" });
    await 项目({ name: "已结束", result: "丢单" });
    await 项目({ name: "在公海", pooledAt: new Date() });
    await 项目({ name: "别的节点", node: "线索验证" });
    const r = await 试算必填Action({ 潜客培育: ["项目级别"] });
    if (!r.ok) throw new Error(r.error);
    expect(r.结果.总数).toBe(2);
    expect(r.结果.各节点).toEqual([{ 节点: "潜客培育", 数: 2 }]);
    expect(r.结果.前几条.map((x) => x.名).sort()).toEqual(["缺级别乙", "缺级别甲"]);
    expect(r.结果.前几条[0].还差).toEqual(["项目级别"]);
    // 保存逻辑没动：试算不写设置、不留痕
    expect((await 读组织规则()).节点推进.必填).toEqual({});
    expect(await 日志们()).toHaveLength(0);
  });

  it("清单没改 = 不算；名单只给前 20 条", async () => {
    for (let i = 0; i < 22; i++) await 项目({ name: `项目${i}` });
    const 没改 = await 试算必填Action({});
    expect(没改).toMatchObject({ ok: true, 结果: { 总数: 0 } });
    const r = await 试算必填Action({ 潜客培育: ["项目级别"] });
    if (!r.ok) throw new Error(r.error);
    expect(r.结果.总数).toBe(22);
    expect(r.结果.前几条).toHaveLength(20);
  });

  it("没权限改必填清单的人（销售）拿不到", async () => {
    当(销售, "SALES");
    const r = await 试算必填Action({ 潜客培育: ["项目级别"] });
    expect(r.ok).toBe(false);
  });
});

describe("改回上一版", () => {
  const 改 = async (必填: Record<string, string[]>) => { 当(系统, "ADMIN"); expect(await 改组织规则({ 节点推进: { 必填 } })).toMatchObject({ ok: true }); };

  it("只系统管理员：销售、销售管理、只读管理员都拒", async () => {
    const 建 = async (email: string, bizRole: string) => {
      const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "ADMIN", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole } });
      return id;
    };
    const 管 = await 建("smgr", "sales_mgr"), 读 = await 建("adm", "admin");
    await 改({ 潜客培育: ["项目级别"] });
    await 改({ 潜客培育: ["项目级别", "项目标签"] });
    for (const [id, role] of [[销售, "SALES"], [管, "ADMIN"], [读, "ADMIN"]] as const) {
      当(id, role);
      expect(await 预览回退Action()).toMatchObject({ ok: false, error: "只有系统管理员能改回上一版" });
      expect(await 回退上一版Action()).toMatchObject({ ok: false });
    }
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目级别", "项目标签"] });
  });

  it("只有一行留痕：没有上一版", async () => {
    await 改({ 潜客培育: ["项目级别"] });
    当(系统, "ADMIN");
    expect(await 预览回退Action()).toMatchObject({ ok: false });
    expect(await 回退上一版Action()).toMatchObject({ ok: false });
  });

  it("预览给差异和必填试算；回退后设置回到上一版、留一行；不能连着再回", async () => {
    await 项目({ name: "缺标签" });
    await 改({ 潜客培育: ["项目级别"] });
    await 改({ 潜客培育: ["项目级别", "项目标签"] });
    当(系统, "ADMIN");
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    expect(预.谁).toBe("系统管理员甲");
    expect(预.话们.join("；")).toContain("必填");
    // 回到「只配项目级别」：缺级别的项目还是被拦（试算按上一版算）
    expect(预.试算?.总数).toBe(1);
    expect(await 日志们()).toHaveLength(2);

    expect(await 回退上一版Action()).toEqual({ ok: true });
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目级别"] });
    const 行们 = await 日志们();
    expect(行们).toHaveLength(3);
    expect(行们[2].summary.startsWith("改回上一版：")).toBe(true);
    expect(JSON.parse(行们[2].detail ?? "{}").节点推进.必填).toEqual({ 潜客培育: ["项目级别"] });
    expect(行们[2].userName).toBe("系统管理员甲");

    expect(await 预览回退Action()).toMatchObject({ ok: false });
    expect(await 回退上一版Action()).toMatchObject({ ok: false });
    expect(await 日志们()).toHaveLength(3);
  });

  it("现在的设置和最近一行留痕对不上（脚本直接改过）：拒，不抹别人的改动", async () => {
    await 改({ 潜客培育: ["项目级别"] });
    await 改({ 潜客培育: ["项目标签"] });
    await setSetting("orgRules", { ...(await 读组织规则()), 节点推进: { ...(await 读组织规则()).节点推进, 必填: { 潜客培育: ["需求"] } } });
    invalidateSettingsCache();
    当(系统, "ADMIN");
    const r = await 回退上一版Action();
    expect(r).toMatchObject({ ok: false });
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["需求"] });
  });
});
