/**
 * 1212A-71（E-1251）：「新建客户限角色」开关。
 * 关着 = 谁能新建照旧（和 能新建和领取 同）；开着 = 角色含 销售 / 渠道运营 / 项目运营 任一才能新建（并集），领取不受影响。
 * 纯函数用例，不查库、不看日期。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织, type 组织 } from "@/lib/project-core/org-core";
import {
  能新建, 能新建和领取, 能给客户建项目, 不能新建项目话, 被新建限角色拦, 打开后不能新建的人们, 角色不能新建话, 只读角色话, 没业务角色不能新建话,
} from "@/lib/enterprise/permissions";

type 行 = { id: string; role?: string; bizRole: string; line?: string | null };
const 人们: 行[] = [
  { id: "sysadm", role: "ADMIN", bizRole: "director" },
  { id: "dirline", role: "ADMIN", bizRole: "director", line: "内贸" },
  { id: "mgr", role: "MANAGER", bizRole: "sales_mgr" },
  { id: "mgrsales", role: "MANAGER", bizRole: "sales_mgr,sales" },
  { id: "mkt", bizRole: "marketing_mgr" },
  { id: "mktch", bizRole: "marketing_mgr,channel_ops" },
  { id: "ch", bizRole: "channel_ops" },
  { id: "po", bizRole: "project_ops" },
  { id: "s", bizRole: "sales" },
  { id: "adm", role: "ADMIN", bizRole: "admin" },
  { id: "adms", role: "ADMIN", bizRole: "admin,sales" },
  { id: "coach", bizRole: "coach" },
  { id: "none", bizRole: "" },
];

function 组(开: boolean | undefined): 组织 {
  const org = 建组织(
    人们.map((m) => ({ id: m.id, role: m.role ?? "SALES", active: true })),
    人们.map((m) => ({ userId: m.id, deptId: null, bizRole: m.bizRole, line: m.line ?? null, managerId: null, dottedManagerId: null, noSettings: false })),
    [],
  );
  if (开 !== undefined) org.新建限角色开着 = 开;
  return org;
}
const 当 = (id: string) => ({ id, role: 人们.find((x) => x.id === id)?.role ?? "SALES" });
const 全 = 人们.map((m) => m.id);

beforeEach(() => vi.stubEnv("CRM_ENTERPRISE", "1"));
afterEach(() => vi.unstubAllEnvs());

describe("开关关着（没填 / false）：和以前逐格一样", () => {
  for (const 开 of [undefined, false]) {
    it(`新建开着=${String(开)}：能新建 = 能新建和领取，话也是原来的`, () => {
      const org = 组(开);
      expect(全.map((id) => 能新建(当(id), org))).toEqual(全.map((id) => 能新建和领取(当(id), org)));
      expect(全.map((id) => 被新建限角色拦(当(id), org))).toEqual(全.map(() => false));
      expect(不能新建项目话(当("mgr"), org)).toBeNull();
      expect(不能新建项目话(当("adm"), org)).toBe(只读角色话);
      expect(不能新建项目话(当("none"), org)).toBe(没业务角色不能新建话);
    });
  }
});

describe("开关开着：角色含 销售 / 渠道运营 / 项目运营 任一才能新建", () => {
  const org = 组(true);
  it("销售、渠道运营、项目运营能；多角色取并集（销售管理兼销售、市场管理兼渠道运营、管理员兼销售都能）", () => {
    expect(["s", "ch", "po", "mgrsales", "mktch", "adms"].map((id) => 能新建(当(id), org))).toEqual([true, true, true, true, true, true]);
  });
  it("只勾销售管理、市场管理的，和总管理（系统管理员、条线总管理）都不能新建", () => {
    expect(["mgr", "mkt", "sysadm", "dirline"].map((id) => 能新建(当(id), org))).toEqual([false, false, false, false]);
    expect(["mgr", "mkt", "sysadm", "dirline"].map((id) => 不能新建项目话(当(id), org))).toEqual(Array(4).fill(角色不能新建话));
  });
  it("只读角色（管理员、销售教练）和没设角色的照旧不能，话还是原来那句", () => {
    expect(["adm", "coach", "none"].map((id) => 能新建(当(id), org))).toEqual([false, false, false]);
    expect(不能新建项目话(当("adm"), org)).toBe(只读角色话);
    expect(不能新建项目话(当("none"), org)).toBe(没业务角色不能新建话);
  });
  it("拒绝的话是用户定的原句", () => {
    expect(角色不能新建话).toBe("你的角色不能新建客户。需要的话请系统管理员在设置里加上「销售」或「运营」角色");
  });
  it("领取不受影响：能新建和领取 逐格和关着一样，给客户建项目的尺也不动", () => {
    const 关 = 组(false);
    expect(全.map((id) => 能新建和领取(当(id), org))).toEqual(全.map((id) => 能新建和领取(当(id), 关)));
    expect(全.map((id) => 能给客户建项目(当(id), org, false))).toEqual(全.map((id) => 能给客户建项目(当(id), 关, false)));
    expect(能新建和领取(当("mgr"), org)).toBe(true);
    expect(能新建和领取(当("sysadm"), org)).toBe(true);
  });
  it("不是企业版（老规矩）一律不拦", () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect(能新建(当("mgr"), org)).toBe(true);
    expect(被新建限角色拦(当("mgr"), org)).toBe(false);
  });
});

describe("打开前核名单", () => {
  it("现在能新建、打开后不能：销售管理、市场管理、总管理；已经不能的（只读、没角色）和会留着的不算", () => {
    const 关 = 组(false);
    expect(打开后不能新建的人们(关).sort()).toEqual(["dirline", "mgr", "mkt", "sysadm"]);
    expect(打开后不能新建的人们(组(true)).sort()).toEqual(["dirline", "mgr", "mkt", "sysadm"]);
    expect(打开后不能新建的人们(null)).toEqual([]);
  });
});

describe("关着时三类人（只读、没设角色、销售管理）的界面判定逐格同原来（71b）", () => {
  it("被新建限角色拦 全 否：只认它的入口（联系人空态、首页开始卡 / 新线索钮 / 对话框、?new=1）和关着之前一样摆", () => {
    for (const 开 of [undefined, false]) {
      const org = 组(开);
      expect(["adm", "none", "mgr", "mkt", "sysadm"].map((id) => 被新建限角色拦(当(id), org))).toEqual([false, false, false, false, false]);
    }
  });
  it("开着时同三类人都被拦（只读、没设角色走自己的原话，其余走新话）", () => {
    const org = 组(true);
    expect(["adm", "none", "mgr"].map((id) => 被新建限角色拦(当(id), org))).toEqual([true, true, true]);
  });
  it("打开后名单 = 开着时 能新建 为否、关着时为是的那批（同一个函数）", () => {
    const org = 组(false);
    const 单 = 打开后不能新建的人们(org);
    expect(单).toEqual(全.filter((id) => 能新建(当(id), org) && !能新建(当(id), 组(true))));
    expect(单).toEqual(打开后不能新建的人们(组(true)));
  });
});
