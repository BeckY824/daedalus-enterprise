/** T-1376：停用同事名下客户的「转让」置灰话——直属上级走离职交接，不说「直属上级能转让」；不放权 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { 建组织 } from "@/lib/project-core/org-core";
import { 能转让客户, 非上级不能转让话 } from "@/lib/enterprise/permissions";
import fs from "node:fs";
import { 别人的转让话, 转让置灰话 } from "@/lib/enterprise/transfer-why-off";

const 人 = [["总管", "sales_mgr"], ["主管", "sales_mgr", "总管"], ["停甲", "sales", "主管"], ["同事", "sales", "主管"], ["别组", "sales_mgr"], ["停管", "sales_mgr", "总管"], ["停乙", "sales", "停管"], ["停丙", "sales"]] as const;
const o = 建组织(
  人.map(([id]) => ({ id, role: "SALES", active: !id.startsWith("停") })),
  人.map(([userId, bizRole, managerId]) => ({ userId, deptId: null, bizRole, line: null, managerId: managerId ?? null, dottedManagerId: null, noSettings: false })),
  [],
);
const 谁 = (id: string) => ({ id, role: "SALES" });

describe("停用负责人的转让置灰话", () => {
  beforeEach(() => { vi.stubEnv("CRM_ENTERPRISE", "1"); });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("直属上级：指到离职交接；仍不能直接转", () => {
    expect(转让置灰话(谁("主管"), "停甲", o)).toBe("这位负责人已停用，请回客户列表，点页头「离职交接」办理");
    expect(能转让客户(谁("主管"), { salesOwnerId: "停甲", 在公海: false }, o)).toBe(false);
  });
  it("隔级、别组经理、普通同事和原来一样", () => {
    for (const me of ["总管", "别组", "同事"]) expect(转让置灰话(谁(me), "停甲", o)).toBe(非上级不能转让话);
  });
  it("直属上级也停用、或没设直属上级：只有系统管理员能办", () => {
    for (const 主 of ["停乙", "停丙"]) expect(转让置灰话(谁("总管"), 主, o)).toBe("负责人已停用且没有在职的直属上级，只有系统管理员能办");
  });
  it("项目页和客户页同一句（T-1413）：项目页不绕过停用这一支；本人转不出自己的那句只给客户页", () => {
    for (const me of ["主管", "总管", "别组", "同事"]) expect(别人的转让话(谁(me), "停甲", o)).toBe(转让置灰话(谁(me), "停甲", o));
    const 项目页 = fs.readFileSync("src/app/(app)/projects/[id]/load.ts", "utf8");
    expect(项目页).toContain("别人的转让话(me, p.ownerId, org)");
    expect(项目页).not.toContain("转让为什么不给");
  });
  it("负责人在职：和原来一样", () => {
    expect(转让置灰话(谁("主管"), "同事", o)).toBeNull();
    expect(转让置灰话(谁("别组"), "同事", o)).toBe(非上级不能转让话);
  });
});
