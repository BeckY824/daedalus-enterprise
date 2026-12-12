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
  it("领取不受影响：给客户建项目、load.ts 的 能领 仍按 能新建和领取", () => {
    expect(去注释(读("src/lib/enterprise/permissions.ts"))).toMatch(/export function 能给客户建项目[\s\S]*?return 能新建和领取\(me, org\) && !客户只读;/);
    expect(去注释(读("src/app/(app)/projects/[id]/load.ts"))).toMatch(/const 能领 = !企业 \|\| 能新建和领取\(me, org\);/);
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
    expect(v).toMatch(/\.\.\.\(能新建 \? \[\{ key: "customer"/);
    expect(v).toMatch(/项目看板 && 能新建 \? \[\{ key: "project"/);
    expect(v).toMatch(/primary: 能新建 \? \{ label: `新建第一位/);
  });
  it("领取钮、批量领取、领不回提示仍按 能新建和领取 && 能领", () => {
    expect(v).toMatch(/const 有领取 = !不问归属 && 能新建和领取 && 能领/);
    expect(v).toMatch(/公海里 && 能新建和领取 && 能领 && \(/);
  });
  it("客户页、新线索页、项目看板、市场看板落点、?new=1 地址、首页、联系人空态都传 能新建", () => {
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/能新建客户: 能新建\(me, await 权限组织\(\)\)/);
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/能新建=\{能新建\(me, 删权限org\)\}/);
    expect(去注释(读("src/app/(app)/customers/page.tsx"))).toMatch(/直接新建=\{sp\.new === "1" && 能新建\(me, 删权限org\)\}/);
    expect(去注释(读("src/app/(app)/leads/page.tsx"))).toMatch(/能新建=\{能新建\(me, await 权限组织\(\)\)\}/);
    expect(去注释(读("src/app/(app)/projects/board-page.tsx"))).toMatch(/能新建\(me, await 权限组织\(\)\)\} \/>/);
    expect(去注释(读("src/app/(app)/dashboard/page.tsx"))).toMatch(/<NoAiHome[^>]*能新建=\{!企业版\(\) \|\| 能新建\(user, await 权限组织\(\)\)\}/);
    expect(去注释(读("src/app/(app)/contacts/page.tsx"))).toMatch(/能新建客户=\{!企 \|\| 能新建\(me, await 权限组织\(\)\)\}/);
  });
});
