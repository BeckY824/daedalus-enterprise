/** T-0699 U3：设置页公式数据的取数和只下发给能配的人。人和数都是编的 */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 可标已开票键, 权限组织 } from "@/lib/enterprise/org";
import { 开票列表财务 } from "@/lib/enterprise/permissions";
import { 以谁的身份 } from "@/lib/enterprise/visibility";
import { 写能力开关, 清能力缓存 } from "@/lib/capability-store";
import { 读公式设置, 读按人提成数据 } from "@/packs/finance/lib/commission-formula-settings";

const 原开票财务 = [...开票列表财务];
beforeEach(async () => { await resetDb(); invalidateSettingsCache(); 清能力缓存(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => { 开票列表财务.clear(); for (const id of 原开票财务) 开票列表财务.add(id); vi.unstubAllEnvs(); invalidateSettingsCache(); 清能力缓存(); });

it("每人的公式和版本；坏的标坏、版本照带；费用项和谁看不到哪个", async () => {
  const 人 = async (k: string, bizRole: string) => {
    const u = await prisma.user.create({ data: { email: `${k}@x`, name: k, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    return { id: u.id, role: "SALES" };
  };
  const [甲, 乙, 丙] = [await 人("a", "sales"), await 人("b", "sales"), await 人("c", "sales_mgr")];
  const 看 = await prisma.entCustomFeeField.create({ data: { name: "都能看", sortOrder: 1, enabled: true, fillRoles: "[]" } });
  const 藏 = await prisma.entCustomFeeField.create({ data: { name: "只销管看", sortOrder: 2, enabled: true, fillRoles: "[]", viewRoles: JSON.stringify(["sales_mgr"]) } });
  const 式 = { 行: [{ 项们: [{ 项: "底价", 号: "+" }], 比例: 2 }], 下限: null, 上限: null };
  await prisma.setting.create({ data: { key: "entCommissionFormulaByUser", value: JSON.stringify({ [甲.id]: { 版本: 3, ...式 }, [乙.id]: { 版本: 4, 行: "坏" }, 不在这批: { 版本: 1, ...式 } }) } });
  const r = await 读公式设置([甲, 乙, 丙], (await 权限组织())!);
  expect(r.按人).toEqual({ [甲.id]: { 公式: { 版本: 3, ...式 }, 版本: 3 }, [乙.id]: { 公式: "坏", 版本: 4 } });
  expect(r.费用们.map((x) => x.id)).toEqual([看.id, 藏.id]);
  expect(r.看不到).toEqual({ [甲.id]: [藏.id], [乙.id]: [藏.id] });
});

it("设置页按人提成的取数：每人选开着时总管理、财务拿到公式；别的角色、开关关着时返回里没有公式", async () => {
  const 造 = async (k: string, role: string, bizRole: string, line: string | null = null) => {
    const u = await prisma.user.create({ data: { email: `${k}@x`, name: k, title: "", role, password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole, line } });
    return u;
  };
  const 总管理 = await 造("dir", "ADMIN", "director"), 财务 = await 造("fin", "SALES", "admin"), 销售 = await 造("s", "SALES", "sales");
  const 别人 = { 销售, 销管: await 造("sm", "MANAGER", "sales_mgr"), 条线总管理: await 造("ld", "MANAGER", "director", "内贸"), 只读管理员: await 造("ro", "SALES", "admin"), 教练: await 造("co", "SALES", "coach") };
  开票列表财务.add(财务.id);
  await setSetting(可标已开票键, [财务.id]);
  const 公式 = { 版本: 1, 行: [{ 项们: [{ 项: "底价", 号: "+" }], 比例: 2.37 }], 下限: null, 上限: null };
  await prisma.setting.create({ data: { key: "entCommissionFormulaByUser", value: JSON.stringify({ [销售.id]: 公式 }) } });
  await 写能力开关("finance-mgmt", true); await 写能力开关("settle-pick", true);
  invalidateSettingsCache();
  const org = (await 权限组织())!, users = await prisma.user.findMany();
  const 取 = (me: { id: string; role: string }) => 以谁的身份(me.id, () => 读按人提成数据(me, org, users));
  for (const me of [总管理, 财务]) expect((await 取(me)).公式?.按人, me.name).toEqual({ [销售.id]: { 公式, 版本: 1 } });
  for (const [名, me] of Object.entries(别人)) {
    const r = await 取(me);
    expect(r.开关.每人选, 名).toBe(true);
    expect(r.公式, 名).toBeUndefined();
    expect(JSON.stringify(r), 名).not.toContain("2.37");
  }
  await 写能力开关("settle-pick", false);
  expect((await 取(总管理)).公式, "每人选关着").toBeUndefined();
});
