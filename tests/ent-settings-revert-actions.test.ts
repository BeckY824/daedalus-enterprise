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
import { 读规则行 } from "@/lib/project/org-rules-revert";
import { 试算项目上限 } from "@/lib/project/required-trial";
import { 预览回退Action, 回退上一版Action } from "@/app/(app)/settings/revert-trial-actions";
import { POST } from "@/app/api/settings/required-trial/route";
import type { 试算答 } from "@/lib/project/required-trial";

const 试算必填Action = async (必填: Record<string, string[]>) =>
  (await (await POST(new Request("http://x/api/settings/required-trial", { method: "POST", body: JSON.stringify({ 必填 }) }))).json()) as 试算答;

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

  it("勾了「不管设置」的总管理、ADMIN 账号但业务角色是销售：预览和回退都拒（直接 POST 也一样）", async () => {
    const 建 = async (email: string, bizRole: string, 补: Record<string, unknown> = {}) => {
      const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "ADMIN", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole, ...补 } });
      return id;
    };
    const 不管 = await 建("nomgr", "director", { noSettings: true }), 账号管理员销售 = await 建("adminsales", "sales");
    await 改({ 潜客培育: ["项目级别"] });
    await 改({ 潜客培育: ["项目级别", "项目标签"] });
    for (const id of [不管, 账号管理员销售]) {
      当(id, "ADMIN");
      expect(await 预览回退Action()).toMatchObject({ ok: false, error: "只有系统管理员能改回上一版" });
      expect(await 回退上一版Action()).toMatchObject({ ok: false, error: "只有系统管理员能改回上一版" });
    }
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目级别", "项目标签"] });
  });

  it("上一次是后台脚本写的两种格式（新 / 整份新值）也能读成上一版", async () => {
    const 规则 = await 读组织规则();
    expect(读规则行(JSON.stringify({ 来源: "脚本", 备份文件: "x", 改动: "y", 新: 规则 }))).toEqual(规则);
    expect(读规则行(JSON.stringify({ 批次Id: "b", 整份旧值: {}, 整份新值: 规则 }))).toEqual(规则);
    expect(读规则行(JSON.stringify({ 批次Id: "b", 整份新值: JSON.stringify(规则) }))).toEqual(规则);
    expect(读规则行(null)).toBeNull();
    expect(读规则行(JSON.stringify({ 来源: "脚本", 新: { 公海: {} } }))).toBeNull();
  });

  it("预览：上一版超时回收 / 三态天数和现在不同时带回收预览", async () => {
    await 改({ 潜客培育: ["项目级别"] });
    当(系统, "ADMIN");
    const 现 = await 读组织规则();
    expect(await 改组织规则({ 超时回收: { ...现.超时回收, 开: true, 节点天数: { 潜客培育: 3 } } })).toMatchObject({ ok: true });
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    // 上一版超时回收是关着的：不收，不用预览
    expect(预.回收.超时).toBeNull();
    // 回退再上一层：现在开着、上一版关着 → 不预览；换一遍让上一版开着
    expect(await 改组织规则({ 超时回收: { ...现.超时回收, 开: false } })).toMatchObject({ ok: true });
    const 预2 = await 预览回退Action();
    if (!预2.ok) throw new Error(预2.error);
    expect(预2.回收.超时).toBe(0);
  });

  it("预览返回最近一行的 id；执行带别的 id（预览后又有人保存）拒并提示重新点", async () => {
    await 改({ 潜客培育: ["项目级别"] });
    await 改({ 潜客培育: ["项目级别", "项目标签"] });
    当(系统, "ADMIN");
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    expect(预.后台).toBe(false);
    await 改({ 潜客培育: ["项目级别", "项目标签", "需求"] });
    expect(await 回退上一版Action(预.行id)).toEqual({ ok: false, error: "设置刚被改过，请重新点一次" });
    expect(await 回退上一版Action()).toEqual({ ok: false, error: "设置刚被改过，请重新点一次" });
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["项目级别", "项目标签", "需求"] });
    const 再 = await 预览回退Action();
    if (!再.ok) throw new Error(再.error);
    expect(再.行id).not.toBe(预.行id);
    expect(await 回退上一版Action(再.行id)).toEqual({ ok: true });
  });

  it("三态开关两版不同：单独预览（现在关上一版开 → 数进公海；现在开上一版关 → 写关掉）；不走天数那句", async () => {
    当(系统, "ADMIN");
    const 现 = await 读组织规则();
    expect(现.三态.开).toBe(false);
    await 改组织规则({ 三态: { 开: true } });
    await 改组织规则({ 三态: { 开: false } });
    const 关到开 = await 预览回退Action();
    if (!关到开.ok) throw new Error(关到开.error);
    expect(关到开.回收.三态开关).toEqual({ 到: "开", 进公海: expect.any(Number) });
    expect(关到开.回收.三态).toBeNull();
    expect(await 回退上一版Action(关到开.行id)).toEqual({ ok: true });
    // 现在开着；再保存一次关 → 上一版开... 构造「现在开、上一版关」：先关再开
    await 改组织规则({ 三态: { 开: false } });
    await 改组织规则({ 三态: { 开: true } });
    const 开到关 = await 预览回退Action();
    if (!开到关.ok) throw new Error(开到关.error);
    expect(开到关.回收.三态开关).toEqual({ 到: "关", 进公海: null });
    expect(开到关.回收.三态).toBeNull();
  });

  it("上一版节点推进是关的：不试算，标节点推进关", async () => {
    await 项目({ name: "缺级别" });
    当(系统, "ADMIN");
    expect(await 改组织规则({ 节点推进: { 开: false, 必填: {} } })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 节点推进: { 开: true, 必填: { 潜客培育: ["项目级别"] } } })).toMatchObject({ ok: true });
    const 预 = await 预览回退Action();
    if (!预.ok) throw new Error(预.error);
    expect(预.节点推进关).toBe(true);
    expect(预.试算).toBeNull();
  });

  it("读上一版和写入之间别人保存了：不写、不抹他的改动", async () => {
    await 改({ 潜客培育: ["项目级别"] });
    await 改({ 潜客培育: ["项目级别", "项目标签"] });
    当(系统, "ADMIN");
    const 预 = await 预览回退Action();
    expect(预.ok).toBe(true);
    // 预览之后、点确认之前有人脚本改了库：现在和最近一行对不上 → 拒
    await setSetting("orgRules", { ...(await 读组织规则()), 节点推进: { ...(await 读组织规则()).节点推进, 必填: { 潜客培育: ["需求"] } } });
    invalidateSettingsCache();
    expect(await 回退上一版Action()).toMatchObject({ ok: false });
    expect((await 读组织规则()).节点推进.必填).toEqual({ 潜客培育: ["需求"] });
  });

  it("试算：恰好 3000 个不报「只算了」；超过上限才报，并给共多少个", async () => {
    const n = 试算项目上限 + 1;
    await prisma.project.createMany({ data: Array.from({ length: n }, (_, i) => ({ name: `批${i}`, customerId: 客户, ownerId: 销售, creatorId: 销售, phase: "线索", node: "潜客培育" })) });
    当(系统, "ADMIN");
    await prisma.project.deleteMany({ where: { name: "批0" } });
    const 恰好 = await 试算必填Action({ 潜客培育: ["项目级别"] });
    if (!恰好.ok) throw new Error(恰好.error);
    expect(恰好.结果.只算了).toBeNull();
    expect(恰好.结果.总数).toBe(试算项目上限);
    await 项目({ name: "多一个" });
    const 超 = await 试算必填Action({ 潜客培育: ["项目级别"] });
    if (!超.ok) throw new Error(超.error);
    expect(超.结果.只算了).toBe(试算项目上限);
    expect(超.结果.共).toBe(试算项目上限 + 1);
  }, 120_000);

  it("只有一行留痕：没有上一版", async () => {
    await 改({ 潜客培育: ["项目级别"] });
    当(系统, "ADMIN");
    expect(await 预览回退Action()).toMatchObject({ ok: false });
    expect(await 回退上一版Action()).toMatchObject({ ok: false });
  });

  it("预览给差异和必填试算；回退后设置回到上一版、留一行；不能连着再回", async () => {
    await 项目({ name: "缺标签" });
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { ...默认组织规则.节点推进, 开: true, 必填: {} } });
    invalidateSettingsCache();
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

    expect(await 回退上一版Action(预.行id)).toEqual({ ok: true });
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
