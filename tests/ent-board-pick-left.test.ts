/** T-1765 审一必改 2、3：选中停用同事要写得出名字；团队算不算停用同事，与组织表读出先后无关 */
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 建组织 } from "@/lib/enterprise/org-core";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清首页缓存 } from "@/lib/home-cache";
import { 看板的人 } from "@/lib/project/board-member";
import { 算看谁 } from "@/lib/project/board-pick";
import { 看谁字 } from "@/app/(app)/overview/WhoPick";

describe("团队里的停用同事（纯函数）", () => {
  const 人 = (id: string, managerId: string | null) => ({ userId: id, deptId: null, bizRole: "sales", line: null, managerId, dottedManagerId: null });
  const org = 建组织(
    ["长", "兵", "甲", "乙"].map((id) => ({ id, role: "SALES", active: id === "长" || id === "兵" })),
    [人("长", null), 人("兵", "长"), 人("乙", "长"), 人("甲", "乙")],
    [],
  );

  it("停用同事的上级也停用：读出先后打乱，结果都一样", () => {
    const 原 = [...(org.离职上级 ?? [])];
    const 种子 = 7;
    let 数 = 种子;
    const 随机 = () => (数 = (数 * 48271) % 2147483647);
    const 序们 = [原, [...原].reverse(), ...Array.from({ length: 8 }, () => [...原].map((x) => [随机(), x] as const).sort((a, b) => a[0] - b[0]).map((x) => x[1]))];
    for (const 序 of 序们) {
      const { 合 } = 算看谁({ ...org, 离职上级: new Map(序) }, { 全看: true, 可选: ["长", "兵"] }, { 人: [], 队: ["长"], 线: [] }, {});
      expect([...合].sort(), `种子 ${种子} 顺序 ${JSON.stringify(序)}`).toEqual(["长", "兵", "乙"].sort());
    }
  });
});

describe("选中停用同事", () => {
  const 经理 = "l_mgr";
  const 在职 = "l_on";
  const 停用 = "l_off";
  const mgr = { id: 经理, role: "SALES" };

  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    清首页缓存();
    for (const [id, name, active] of [[经理, "测试经理", true], [在职, "测试在职", true], [停用, "测试停用", false]] as const) {
      await prisma.user.create({ data: { id, name, active, email: `${id}@example.com`, password: "x", role: "SALES" } });
    }
    await prisma.entMember.create({ data: { userId: 经理, bizRole: "sales_mgr" } });
    await prisma.entMember.create({ data: { userId: 在职, bizRole: "sales", managerId: 经理 } });
    await prisma.entMember.create({ data: { userId: 停用, bizRole: "sales", managerId: 经理 } });
    忘掉企业版范围();
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => {
    await resetDb();
    忘掉企业版范围();
  });

  const 框 = async (ownerId?: string) => {
    const r = await 看板的人(mgr, { ownerId });
    return { r, 字: 看谁字({ 选项: r.选项!, 团队: r.团队, 业务线: r.业务线 }, r.选 ?? { 人: [], 队: [], 线: [] }).全 };
  };

  it("只选停用同事：框里写他的名字", async () => {
    const { r, 字 } = await 框(停用);
    expect(r.谁).toEqual([停用]);
    expect(字).toBe("测试停用（已停用）");
  });
  it("停用加在职：两个都写出", async () => {
    const { 字 } = await 框(`${停用},${在职}`);
    expect(字).toBe("测试在职、测试停用（已停用）");
  });
  it("没选时停用同事不进下拉", async () => {
    const { r } = await 框();
    expect(r.选项!.map((o) => o.value)).not.toContain(停用);
  });

  const 总管理看 = async (ownerId: string) => {
    await prisma.user.create({ data: { id: "l_dir", name: "测试总管理", email: "l_dir@example.com", password: "x", role: "SALES" } });
    await prisma.entMember.create({ data: { userId: "l_dir", bizRole: "director" } });
    忘掉企业版范围();
    const r = await 看板的人({ id: "l_dir", role: "SALES" }, { ownerId });
    return { r, 字: 看谁字({ 选项: r.选项!, 团队: r.团队, 业务线: r.业务线 }, r.选 ?? { 人: [], 队: [], 线: [] }).全 };
  };
  it("总管理从按负责人表点停用同事：只看他一个人，框里写名字（已停用）", async () => {
    const { r, 字 } = await 总管理看(停用);
    expect(r.只看).toBe(停用);
    expect(r.谁).toEqual([停用]);
    expect(字).toBe("测试停用（已停用）");
  });
  it("总管理地址里塞不存在的 id：剔掉，回到全部", async () => {
    const { r } = await 总管理看("l_none");
    expect(r.只看).toBeUndefined();
    expect(r.谁).toBeUndefined();
    expect(r.选).toBeUndefined();
  });

  it.each([["教练", "SALES", "coach"], ["只读管理员", "ADMIN", null]])("%s地址里带停用同事：不认，回到全部、不给名字", async (_, role, bizRole) => {
    const id = "l_other";
    await prisma.user.create({ data: { id, name: "测试旁人", email: `${id}@example.com`, password: "x", role } });
    if (bizRole) await prisma.entMember.create({ data: { userId: id, bizRole } });
    忘掉企业版范围();
    const 人 = await 看板的人({ id, role }, { ownerId: 停用 });
    expect(人.只看).not.toBe(停用);
    expect(JSON.stringify(人)).not.toContain("测试停用");
  });
});
