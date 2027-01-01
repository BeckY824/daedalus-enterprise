/**
 * T-0834：① 每人每月限额关着，设置页（组织规则、谁能改设置、设置搜索、规则关着时的回收暂停卡）不出现「配额」；开着一字不变
 *         ② 设了「只看某人」的人在自己名下的客户、项目上，话说准是因为设了「只看某人」，不说「只有负责人能改」
 *         ③ 他不参加自动分配：线勾了部门（按部门挑人）时，池子里、「前面约几条」里都没有他
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App } from "antd";
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh() {}, push() {} }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/settings" }));
vi.mock("@/app/(app)/settings/org-actions", () => ({}));
vi.mock("@/app/(app)/settings/exempt-actions", () => ({}));
vi.mock("@/app/(app)/leads/assign-actions", () => ({}));

import { 规则, 规则名们, 规则名话, 规则说明话 } from "@/lib/enterprise/rules-table";
import { 搜设置 } from "@/lib/enterprise/settings-registry";
import { 只看某人话, 只看换话 } from "@/lib/enterprise/permissions";
import { 客户事项挡of, 不能改客户事项话 } from "@/lib/enterprise/follow-perm";
import { 只读横幅 } from "@/lib/enterprise/readonly-reason";
import { 项目管不了话 } from "@/lib/project-core/profile-undo-hint";
import { 自动分配池 } from "@/lib/enterprise/assign-eta";
import type { 组织 } from "@/lib/project-core/org-core";
import EditPermCard from "@/app/(app)/settings/seg/EditPerm";
import OrgRulesCard from "@/app/(app)/settings/seg/OrgRules";
import LeadAssignCard from "@/app/(app)/settings/LeadAssignCard";

afterEach(() => { vi.unstubAllEnvs(); });
const 画 = (el: Parameters<typeof renderToStaticMarkup>[0]) => renderToStaticMarkup(createElement(App, null, el)).replace(/ data-[a-z-]+="[^"]*"/g, "");
const ctx = (没限额: boolean) => ({
  value: { 没限额, 规则开着: Object.fromEntries(规则名们.map((n) => [n, n === "线索分配"])), 线索不设配额: 没限额 ? null : true, 改权限: {} },
  能改: true, 忙: () => false, 占() {}, 刷新() {}, 问后果: async () => false, 不设配额: true, 拨不设() {}, 只看: null, 跑: async () => true, 存: async () => ({ ok: true }), 就地: {},
}) as never;

describe("限额关着，设置里不提配额", () => {
  it("组织规则、谁能改设置", () => {
    expect(画(createElement(OrgRulesCard, { ctx: ctx(true) }))).not.toContain("配额");
    expect(画(createElement(EditPermCard, { ctx: ctx(true) }))).not.toContain("配额");
    const 开 = 画(createElement(OrgRulesCard, { ctx: ctx(false) }));
    expect(开).toContain("线索分配和配额");
    expect(开).toContain(规则.线索分配.说明);
    expect(画(createElement(EditPermCard, { ctx: ctx(false) }))).toContain("线索分配配额");
  });
  it("规则关着时的回收暂停卡", () => {
    const 卡 = (规则没限额: boolean) => 画(createElement(LeadAssignCard, { rows: [], 仅回收暂停: [], 规则没限额 }));
    expect(卡(true)).not.toContain("配额");
    expect(卡(false)).toContain("「线索分配和配额」规则没开：配额和自动分配先不用");
  });
  it("名和说明：只换「线索分配」这一条", () => {
    expect(规则名们.filter((n) => 规则名话(n, true) !== 规则[n].名)).toEqual(["线索分配"]);
    expect(规则名们.every((n) => 规则名话(n) === 规则[n].名 && 规则说明话(n) === 规则[n].说明)).toBe(true);
  });
  it("设置搜索：搜「配额」只剩那个付费开关自己；搜「线索分配」还找得到规则，名里没有配额", () => {
    const 搜 = (词: string, 能力: string[]) => 搜设置(词, new Set(["org", "lead", "editwho", "quota"]), { 企业版: true, 生效能力: new Set(能力) });
    expect(搜("配额", []).map((h) => h.项.id)).toEqual(["org.switch.lead_quota"]);
    const 规则项 = 搜("线索分配", []).find((h) => h.项.id === "org.rule.lead_assign")!.项;
    expect(JSON.stringify(规则项)).not.toContain("配额");
    expect(搜("谁能改", []).map((h) => h.项.id)).not.toContain("org.settings_who");
    expect(搜("配额", ["lead-quota"]).map((h) => h.项.id)).toEqual(expect.arrayContaining(["org.rule.lead_assign", "org.rule.no_quota", "quota.person"]));
    expect(搜("谁能改", ["lead-quota"]).map((h) => h.项.id)).toContain("org.settings_who");
  });
});

const 人 = (id: string) => ({ userId: id, deptId: "d", 角色们: ["sales"], line: "内贸" });
const org = {
  成员: new Map([["甲", 人("甲")], ["乙", 人("乙")]]), 部门: new Map([["d", { id: "d", name: "编的部门", parentId: null }]]), 只看某人: new Map([["甲", "乙"]]),
} as unknown as 组织;

describe("设了「只看某人」", () => {
  it("话换成因为设了「只看某人」；没设的人原话不动", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    const 准 = `${只看某人话}，要改请找管理员`;
    expect(只看换话(org, "甲", "只有项目负责人能改")).toBe(准);
    expect(只看换话(org, "乙", "只有项目负责人能改")).toBe("只有项目负责人能改");
    const 挡 = (id: string) => 客户事项挡of({ id, role: "SALES" } as never, { salesOwnerId: "甲", 在公海: false }, org, async () => []);
    expect(await 挡("甲")).toBe(准);
    expect(await 挡("乙")).toBe(不能改客户事项话);
    expect(只读横幅(null, "甲", "客户", 只看某人话).说明).toBe(准);
    const 撤 = 项目管不了话({ 负责人名: null, 自己负责: true, 能领: false, 自己放的: false, 只看话: 只看某人话 });
    expect(撤.状态 + 撤.下一步).not.toContain("角色变了");
    expect(撤.状态).toContain(只看某人话);
  });
  it("线勾了部门：自动分配池里没有他（前面约几条跟着写「—」）", () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    expect(自动分配池(org, null, "内贸", { 内贸: ["d"], 外贸: [] })).toEqual(["乙"]);
  });
});
