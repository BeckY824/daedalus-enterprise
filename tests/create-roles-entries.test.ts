/**
 * 1212A-71（E-1251）：新建和领取拆开后，每个入口各守各的（源码守门，不起服务）。
 * 新建 = 能新建 / 不能新建项目话 / 被新建限角色拦；领取 = 能新建和领取（公海领取、load.ts 的 能领）不动。
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const 读 = (p: string) => readFileSync(p, "utf8");
const 去注释 = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:])\/\/.*$/gm, "$1");

describe("服务端新建入口都过 新建限角色 这一关", () => {
  it("saveCustomer 新建口（建档向导、只建客户、首页 AI 建客户、背调存客户都经这里）", () => {
    const s = 去注释(读("src/app/(app)/customers/actions.ts"));
    expect(s).toMatch(/!改前 && 被新建限角色拦\(me, await 权限组织\(\)\)\) return \{ ok: false, error: 角色不能新建话 \}/);
  });
  it("建档前挡（建档向导、建档只建客户共用）走 不能新建项目话，它按 能新建", () => {
    expect(去注释(读("src/app/(app)/projects/actions.ts"))).toMatch(/不能新建项目话\(me, await 权限组织\(\)\)/);
    const p = 去注释(读("src/lib/enterprise/permissions.ts"));
    expect(p).toMatch(/export function 不能新建项目话[\s\S]*?if \(能新建\(me, org\)\) return null;/);
  });
  it("领取不受影响：给客户建项目、load.ts 的 能领 仍按 能新建和领取（1214A p1 起再加 能领公海）", () => {
    expect(去注释(读("src/lib/enterprise/permissions.ts"))).toMatch(/export function 能给客户建项目[\s\S]*?return 能新建和领取\(me, org\) && !客户只读;/);
    expect(去注释(读("src/app/(app)/projects/[id]/load.ts"))).toMatch(/const 能领 = !企业 \|\| \(能新建和领取\(me, org\) && 能领公海\(me, org\)\);/);
  });
  it("给客户建项目 / 导入 / 查重领取并自动分配 不引用 新建限角色（照旧放行）", () => {
    for (const f of ["src/app/(app)/customers/[id]/project-actions.ts", "src/lib/enterprise/dedupe-claim.ts", "src/app/(app)/customers/import-actions.ts", "src/lib/enterprise-import/apply.ts"]) {
      expect(去注释(读(f)), f).not.toMatch(/被新建限角色拦|角色不能新建话|能新建\(/);
    }
  });
});

describe("界面入口：新建按钮按 能新建，领取按钮仍按 能新建和领取", () => {
  const v = 去注释(读("src/app/(app)/customers/CustomersView.tsx"));
  it("客户页「新建客户」「新建项目」「新建第一位」按 能新建", () => {
    // T-1214：「新建客户 / 新建项目」并成一个「新建」钮
    expect(v).toMatch(/const 新建项 = 能新建 \? \[\{ key: "new", label: "新建"/);
    expect(v).toMatch(/<NewMenuButton key="new"[^\n]*项=\{新建项\}/);
    expect(v).toMatch(/primary: 能新建 \? \{ label: `新建第一位/);
  });
  it("领取钮、批量领取、领不回提示仍按 能新建和领取 && 能领", () => {
    expect(v).toMatch(/const 有领取 = !不问归属 && 能新建和领取 && 能领/);
    expect(v).toMatch(/公海里 && 能新建和领取 && 能领 && \(/);
  });
  it("客户页、新线索页、项目看板、市场看板落点、?new=1 地址、首页、联系人空态都传 能新建", () => {
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/能新建客户: 能新建\(me, await 权限组织\(\)\)/);
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/能新建=\{能新建\(me, 删权限org\)\}/);
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/直接新建=\{sp\.new === "1" && !新建拦\}/);
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/const 新建拦 = sp\.new === "1" \? 新建拦话\(me, 删权限org\) : null;/);
    expect(去注释(读("src/app/(app)/leads/page.tsx"))).toMatch(/能新建=\{能新建\(me, await 权限组织\(\)\)\}/);
    expect(去注释(读("src/app/(app)/projects/board-page.tsx"))).toMatch(/能新建\(me, await 权限组织\(\)\)\} \/>/);
    expect(去注释(读("src/app/(app)/dashboard/page.tsx"))).toMatch(/<NoAiHome[^>]*能新建=\{!新建拦\(user, await 权限组织\(\)\)\}/);
    // 首页走 新建拦（T-0929）：里面同时有 被新建限角色拦 和 只看的人
    expect(去注释(读("src/app/(app)/dashboard/page.tsx"))).toMatch(/const 新建拦 = [^\n]*=> 被新建限角色拦\(user, org\) \|\| !!只看的人\(org, user\.id\);/);
    expect(去注释(读("src/app/(app)/contacts/page.tsx"))).toMatch(/能新建客户=\{!被新建限角色拦\(me, await 权限组织\(\)\) && !只看的人\(await 权限组织\(\), me\.id\)\}/);
  });
});

describe("关着时逐字不变（71b）：原来没判权限的入口，只认「被新建限角色拦」，不能借 能新建 多判只读 / 没设角色", () => {
  it("联系人空态、首页（空库开始卡、没配 AI 的首页、首页对话 / 新线索卡）不再用 能新建( 判，只用 被新建限角色拦", () => {
    for (const f of ["src/app/(app)/contacts/page.tsx", "src/app/(app)/dashboard/page.tsx"]) {
      const t = 去注释(读(f));
      expect(t, f).not.toMatch(/[^被]能新建\(/);
      expect(t, f).toMatch(/被新建限角色拦\(/);
    }
  });
  it("客户页 ?new=1 直接开表单：办不了的人不开、说一句（T-1571，新建拦话 = 能新建 为否）", () => {
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/直接新建=\{sp\.new === "1" && !新建拦\}/);
  });
  it("线索新建、线索转化也过同一道拦（开着才判）", () => {
    const t = 去注释(读("src/app/(app)/leads/actions.ts"));
    expect(t).toMatch(/!input\.id && 被新建限角色拦\(user, await 权限组织\(\)\)\) return \{ ok: false as const, error: 角色不能新建话 \}/);
    expect(t).toMatch(/被新建限角色拦\(user, await 权限组织\(\)\)\) return \{ ok: false as const, error: 角色不能新建话 \};?\s*const 老入口[\s\S]*?const lead = await prisma\.lead\.findUnique/);
  });
  it("设置页人数 / 名单用 能新建（和服务端同一个函数，开关分别设关 / 开各问一遍）", () => {
    expect(去注释(读("src/lib/enterprise/permissions.ts"))).toMatch(/export function 打开后不能新建的人们[\s\S]*?能新建\(\{ id \}, 关着\) && !能新建\(\{ id \}, 开着\)/);
  });
});
