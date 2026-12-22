/** T-0699 U3：设置页公式数据的取数和只下发给能配的人。人和数都是编的 */
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 权限组织 } from "@/lib/enterprise/org";
import { 读公式设置 } from "@/lib/project/commission-formula-settings";

beforeEach(async () => { await resetDb(); invalidateSettingsCache(); vi.stubEnv("CRM_ENTERPRISE", "1"); });
afterEach(() => { vi.unstubAllEnvs(); invalidateSettingsCache(); });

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

it("设置页：公式只在「每人选」开着、且这个人能配时才取才下发", () => {
  const body = readFileSync("src/app/(app)/settings/SettingsBody.tsx", "utf8");
  expect(body).toContain("开关.每人选 && 能配每人提成比例(me, o) ? await 读公式设置(在内, o) : undefined");
  expect(body.match(/读公式设置\(/g)).toHaveLength(1);
});
