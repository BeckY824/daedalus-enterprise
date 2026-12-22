/** T-0786：丢单原因六项的写入脚本（scripts/ent-t0786-lost-reasons.ts）：预演零变化、空库恰好六项且顺序对、重跑和已有手工项都停下一项不加、不是系统管理员不行 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 加丢单原因 } from "../scripts/ent-t0786-lost-reasons";

const 原话 = ["价格超预算", "选了别家", "项目取消或延期", "需求不匹配", "联系不上", "其他"];
const 库里 = async () => (await prisma.entDictItem.findMany({ where: { kind: "lost" }, orderBy: { sort: "asc" } })).map((x) => x.name);
const 造人 = async (key: string, role: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${key}@x`, name: key, title: "", role, password: "x" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};
let 管 = "", 销售 = "";
beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  管 = await 造人("guan", "ADMIN", "director");
  销售 = await 造人("xiao", "SALES", "sales");
});
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

describe("丢单原因六项写入脚本", () => {
  it("预演：说要加哪六项，字典和设置零变化", async () => {
    const 数 = async () => [await prisma.entDictItem.count(), await prisma.setting.count()];
    const 前 = await 数();
    expect(await 加丢单原因(管, false)).toMatchObject({ ok: true, 现有: 0, 加了: [], 话: expect.stringContaining(原话.join("、")) });
    expect(await 数()).toEqual(前);
  });
  it("空库写一次恰好六项、顺序和名字一致；再跑停下，不重复加", async () => {
    expect(await 加丢单原因(管, true)).toMatchObject({ ok: true, 加了: 原话 });
    expect(await 库里()).toEqual(原话);
    expect(await 加丢单原因(管, true)).toMatchObject({ ok: false, 现有: 6, 加了: [] });
    expect(await 库里()).toEqual(原话);
  });
  it.each([true, false])("已有手工加的一项（启用 = %s）：停下，一项都不加", async (active) => {
    await prisma.entDictItem.create({ data: { kind: "lost", name: "价格", sort: 0, active } });
    expect(await 加丢单原因(管, true)).toMatchObject({ ok: false, 现有: 1, 加了: [] });
    expect(await 库里()).toEqual(["价格"]);
  });
  it("销售账号、不存在的账号：拒，不写", async () => {
    for (const id of [销售, "没有这个人", ""]) expect(await 加丢单原因(id, true)).toMatchObject({ ok: false, 加了: [] });
    expect(await 库里()).toEqual([]);
  });
});
