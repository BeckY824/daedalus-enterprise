/**
 * T-0605（E-1412 第 08 条）：新建时负责人下拉只列所选业务线的人——下发的名单和服务端 新建跨线问题 是同一把尺。
 * 数据全是编的，不涉及日期。
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 新建跨线问题 } from "@/lib/enterprise/owner-same-line-new";
import { 本方向能选 } from "@/lib/enterprise/designate-options";
import { 取业务线成员 } from "@/app/(app)/customers/form-data-action";

describe("本方向能选", () => {
  const 表 = { 内贸: ["n1", "n2"], 外贸: ["w1"] };
  it("选了内贸 / 外贸只留那条线；没选、暂不分配、名单没取到 = 全列", () => {
    const 留 = (线: string | null | undefined, t: typeof 表 | null = 表) => ["n1", "n2", "w1", "没线"].filter(本方向能选(t, 线, { id: "x", 自己可: true }));
    expect(留("内贸")).toEqual(["n1", "n2"]);
    expect(留("外贸")).toEqual(["w1"]);
    for (const 线 of [null, undefined, "", "暂不分配"]) expect(留(线)).toHaveLength(4);
    expect(留("外贸", null)).toHaveLength(4);
  });
  it("我自己看能不能留在自己名下，不看名单", () => {
    expect(本方向能选(表, "外贸", { id: "n1", 自己可: false })("n1")).toBe(false);
    expect(本方向能选(表, "外贸", { id: "管理员", 自己可: true })("管理员")).toBe(true);
  });
});

describe("取业务线成员", () => {
  const ids: Record<string, string> = {};
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    for (const [k, bizRole, line] of [["管理员", "director", null], ["内渠", "channel_ops", "内贸"], ["内销", "sales", "内贸"], ["外销", "sales", "外贸"], ["外销管", "sales_mgr", "外贸"], ["没线", "sales", null]] as const) {
      const u = await prisma.user.create({ data: { email: `${k}@x`, name: k, title: "", role: k === "管理员" ? "ADMIN" : "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
      ids[k] = u.id;
    }
    忘掉企业版范围();
  });
  it("录入人是内贸渠道运营，外贸照列外贸的人；每个人在不在名单里都和服务端拒不拒一致", async () => {
    mocks.user = { ...mocks.user, id: ids.内渠, name: "内渠" };
    await 以谁的身份(ids.内渠, async () => {
      const 表 = (await 取业务线成员())!;
      expect(new Set(表.外贸)).toEqual(new Set([ids.外销, ids.外销管]));
      for (const 线 of ["内贸", "外贸"] as const) for (const k of ["内销", "外销", "外销管", "没线"]) {
        expect(表[线].includes(ids[k]), `${线} ${k}`).toBe((await 新建跨线问题(ids.内渠, ids[k], 线)) === null);
      }
    });
  });
  it("停用的人不在名单里", async () => {
    await prisma.user.update({ where: { id: ids.外销 }, data: { active: false } });
    忘掉企业版范围();
    mocks.user = { ...mocks.user, id: ids.内渠, name: "内渠" };
    expect((await 以谁的身份(ids.内渠, () => 取业务线成员()))!.外贸).toEqual([ids.外销管]);
  });
});
