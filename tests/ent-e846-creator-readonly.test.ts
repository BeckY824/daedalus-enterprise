/**
 * E-846 项目创建人只读可见（用户 12-04 定）：创建人（不分角色）永远能打开自己建的项目，只读；进了公海也能看。纯函数，不碰库。
 * 详情里的钱 / 客户名下别的项目由 load.ts 按 创建人只读看 收，这里钉的是判定本身：能看、不能编 / 转 / 放回公海、
 * 有别的路径（负责人、组员、上级）能看的不算「只读视图」。
 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织, type 组织 } from "@/lib/enterprise/org-core";
import { 能看项目, 能编辑项目, 能转让项目, 创建人只读看, type 权限项目 } from "@/lib/enterprise/permissions";

type 行 = { id: string; role?: string; bizRole?: string; managerId?: string | null };
const 组织of = (们: 行[]): 组织 => 建组织(
  们.map((m) => ({ id: m.id, role: m.role ?? "SALES", active: true })),
  们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole ?? "", line: null, managerId: m.managerId ?? null, dottedManagerId: null, noSettings: false })),
  [],
);
const org = 组织of([
  { id: "own", bizRole: "sales" },
  { id: "mkt", bizRole: "marketing_mgr" },
  { id: "mem", bizRole: "market" },
  { id: "sale2", bizRole: "sales" },
  { id: "sup", bizRole: "sales_mgr" },
  { id: "norole", bizRole: "" },
]);
const 当 = (id: string) => ({ id, role: "SALES" });

beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("E-846 项目创建人只读", () => {
  const 项目 = (创: string): 权限项目 => ({ ownerId: "own", creatorId: 创, pooledAt: null });
  const 公海 = (创: string): 权限项目 => ({ ownerId: "", creatorId: 创, pooledAt: new Date() });

  it.each(["mkt", "mem", "sale2", "sup", "norole"])("%s 建的、别人负责的：能看，是只读视图，不能编 / 转", (创) => {
    const p = 项目(创);
    expect(能看项目(当(创), p, org)).toBe(true);
    expect(创建人只读看(当(创), p, org)).toBe(true);
    expect(能编辑项目(当(创), p, org)).toBe(false);
    expect(能转让项目(当(创), p, org)).toBe(false);
  });

  it("进了公海也能看（只读）", () => {
    expect(能看项目(当("sale2"), 公海("sale2"), org)).toBe(true);
    expect(创建人只读看(当("sale2"), 公海("sale2"), org)).toBe(false); // 公海谁都看得到，不算「只靠创建人」
    expect(能编辑项目(当("sale2"), 公海("sale2"), org)).toBe(false);
  });

  it("不是创建人、也没别的路径 = 看不了", () => {
    expect(能看项目(当("sale2"), 项目("mkt"), org)).toBe(false);
    expect(创建人只读看(当("sale2"), 项目("mkt"), org)).toBe(false);
  });

  it("自己既是创建人又是负责人：不是只读视图，照常能编", () => {
    const p: 权限项目 = { ownerId: "own", creatorId: "own", pooledAt: null };
    expect(创建人只读看(当("own"), p, org)).toBe(false);
    expect(能编辑项目(当("own"), p, org)).toBe(true);
  });

  it("已加入的组员建的项目：别的路径也能看，不是只读视图", () => {
    const p: 权限项目 = { ownerId: "own", creatorId: "sale2", pooledAt: null, 已加入: ["sale2"] };
    expect(创建人只读看(当("sale2"), p, org)).toBe(false);
  });
});

describe("E-846 创建人只读视图不反推合同状态 / 钱（load.ts）", () => {
  const 源 = readFileSync("src/app/(app)/projects/[id]/load.ts", "utf8");
  it("必填差：创建只读时不算（节点配了「合同已生效」或合同金额 / 定金必填，也读不到必填为空 / 还差哪样）", () => {
    expect(源).toMatch(/const 必填差 = !公海 && !创建只读 && 项目按必填走\(规则, p\)/);
    expect(源).toMatch(/const 有效沟通差 = 企业 && !创建只读 &&/);
  });
  it("「只能看字段」创建只读时不列合同状态", () => {
    expect(源).toMatch(/只能看字段:[^\n]*创建只读 && 名 === "合同状态"/);
  });
});
