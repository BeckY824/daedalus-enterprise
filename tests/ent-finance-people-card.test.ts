/**
 * 设置页三份名单（T-1056）：只有系统管理员改得了；日志写清加了谁、减了谁；总开关关着这个动作不改任何东西。人和数据都是编的。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";

const 谁 = vi.hoisted(() => ({ me: null as unknown }));
// 下拉的选项在静态渲染里看不到：换成原生 select，好查哪一项置灰、写的什么
vi.mock("antd", async (原) => {
  const { createElement: h } = await import("react");
  const Select = (p: { "aria-label"?: string; options?: { value: string; label: string; disabled?: boolean }[] }) =>
    h("select", { "aria-label": p["aria-label"] }, p.options?.map((o) => h("option", { key: o.value, value: o.value, disabled: o.disabled }, o.label)));
  return { ...(await 原<object>()), Select };
});
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<typeof import("@/lib/auth")>()), requireUser: async () => 谁.me, getCurrentUser: async () => 谁.me }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 读指定人原文, 存指定人 } from "@/lib/enterprise/finance-people";
import { 读组织 } from "@/lib/enterprise/org";
import { 设指定人 } from "@/app/(app)/settings/org-actions";
import { 合名单, 指定人键 } from "@/lib/enterprise/finance-people-core";
import { 搜设置 } from "@/lib/enterprise/settings-registry";

type 人 = { id: string; name: string; role: string };
let 管: 人, 甲: 人, 乙: 人;
const 造 = async (key: string, bizRole: string): Promise<人> => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: `测试${key}`, role: "SALES", password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return { id: u.id, name: u.name, role: "SALES" };
};
const 清 = () => { invalidateSettingsCache(); 忘掉企业版范围(); };
const 开 = async (v: boolean) => { await 写能力开关("finance-mgmt", true); await 写能力开关("finance-board", v); 清(); };

beforeEach(async () => {
  await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造("dir", "director"); 甲 = await 造("a", ""); 乙 = await 造("b", "sales");
  await 开(true);
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("设指定人", () => {
  it("系统管理员能改，日志写加了谁、减了谁", async () => {
    谁.me = 管;
    expect(await 设指定人("生产", [甲.id])).toEqual({ ok: true }); 清();
    expect(await 设指定人("生产", [乙.id])).toEqual({ ok: true });
    expect((await 读指定人原文()).生产).toEqual([乙.id]);
    const 志 = (await prisma.auditLog.findMany({ where: { entity: "Setting" } })).map((x) => x.summary);
    expect(志).toContain("改生产名单：加上 测试a；去掉 无");
    expect(志).toContain("改生产名单：加上 测试b；去掉 测试a");
  });
  it("两位管理员拿着同一份旧名单先后存：各自的加减都在，去掉的不会自己回来（T-1581）", async () => {
    谁.me = 管;
    const 丙 = await 造("c", "sales");
    await 设指定人("生产", [甲.id, 乙.id]); 清();
    const 旧 = [甲.id, 乙.id];
    expect(await 设指定人("生产", [甲.id], 旧)).toEqual({ ok: true, 名单: [甲.id] }); 清();
    expect(await 设指定人("生产", [甲.id, 乙.id, 丙.id], 旧)).toEqual({ ok: true, 名单: [甲.id, 丙.id] });
    expect((await 读指定人原文()).生产).toEqual([甲.id, 丙.id]);
    expect((await prisma.auditLog.findMany({ where: { entity: "Setting" } })).map((x) => x.summary)).toContain("改生产名单：加上 测试c；去掉 无");
    expect((await 设指定人("生产", [], "乱填")).ok).toBe(false);
  });
  it("不是系统管理员，直接调动作也拦", async () => {
    谁.me = 乙;
    expect((await 设指定人("发运", [乙.id])).ok).toBe(false);
    expect((await 读指定人原文()).发运).toEqual([]);
  });
  it("总开关关着：改不了；设置搜索里还是原来那一项", async () => {
    await 开(false); 谁.me = 管;
    expect((await 设指定人("发运", [甲.id])).ok).toBe(false);
    expect((await 读指定人原文()).发运).toEqual([]);
    const 找 = (能力: string[]) => 搜设置("已开票", new Set(["duties"]), { 生效能力: new Set(能力), 财务管理开: true }).map((x) => x.项.id);
    expect(找(["finance-mgmt"])).toContain("org.invoice_markers");
    expect(找(["finance-mgmt"])).not.toContain("org.finance_people");
    expect(找(["finance-mgmt", "finance-board"])).toContain("org.finance_people");
    expect(找(["finance-mgmt", "finance-board"])).not.toContain("org.invoice_markers");
  });
  it("两位管理员同时存同一份名单：被后一次盖掉的人记在「拿掉的」里，不会变回普通账号", async () => {
    const org = await 读组织();
    const 果 = await Promise.all([存指定人(管, org, "生产", [甲.id]), 存指定人(管, org, "生产", [乙.id])]);
    expect(果).toEqual([{ ok: true }, { ok: true }]);
    const 原 = JSON.parse((await prisma.setting.findUniqueOrThrow({ where: { key: 指定人键 } })).value) as { 生产: string[]; 拿掉的?: string[] };
    expect([...原.生产, ...(原.拿掉的 ?? [])].sort()).toEqual([甲.id, 乙.id].sort());
  });
});

it("合名单：先后各去掉一位会合成空的；删了又加回来、两人加同一位不重复", () => {
  expect(合名单(["a", "b"], ["b"], ["a"])).toEqual([]);
  expect(合名单(["a", "b"], ["b", "a"], ["a", "b"])).toEqual(["a", "b"]);
  expect(合名单(["a"], ["a", "c"], ["a", "c"])).toEqual(["a", "c"]);
});

describe("财务名单下拉", () => {
  it("没有业务角色的人置灰并写清原因；已经在名单里的标出来提示补角色", async () => {
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { createElement } = await import("react");
    const { default: Card } = await import("@/packs/finance/ui/settings/seg/FinancePeople");
    const 成员 = [{ id: "a", name: "测试甲" }, { id: "b", name: "测试乙" }, { id: "c", name: "测试丙" }];
    const 数据 = { 名单: { 财务: ["b"], 生产: [], 发运: [] }, 停用: [], 财务候选: ["a", "b", "c"], 可进: ["a", "b", "c"], 财务缺角色: ["a", "b"], 能改: true };
    const ctx = { value: { 成员 }, 能改: true, 只看: null, 忙: () => false, 存: () => {} };
    const html = renderToStaticMarkup(createElement(Card as never, { ctx, 数据 } as never));
    const 财务段 = html.slice(html.indexOf('data-testid="org-finance-people-财务"'), html.indexOf('data-testid="org-finance-people-生产"'));
    expect(财务段).toContain('<option value="a" disabled="">测试甲（TA 还没有业务角色，先在成员里设好角色再加）</option>');
    expect(财务段).toContain('<option value="b">测试乙（岗位账号）</option>');
    expect(财务段).toContain('<option value="c">测试丙</option>');
    expect(财务段).toContain("测试乙还没有业务角色，财务权限不算数，只能进发货待办。先在成员里补上角色。");
    expect(html.slice(html.indexOf('data-testid="org-finance-people-生产"'))).not.toMatch(/<option[^>]* disabled/);
  });
});
