/** 话术库（T-1018）：改标题时操作日志记「旧名→新名」；销售新建话术只能选本线和通用（下拉与服务端同一口径） */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import type { ReactNode } from "react";

const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } as Record<string, unknown> }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));

import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { 清能力缓存, 注入能力载入器, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 存话术库名单, 存新话术, 存话术修改 } from "@/packs/coach/ui/script-library/actions";
import ScriptLibraryPage from "@/app/(app)/script-library/page";
import ScriptLibraryView from "@/packs/coach/ui/script-library/ScriptLibraryView";

const 人们: Record<string, { id: string; name: string }> = {};
const 还原们: (() => void)[] = [];
const 作为 = async <T,>(k: string, f: () => Promise<T>) => {
  登录.user = { id: 人们[k].id, name: 人们[k].name, email: `${k}@x.com`, role: k === "director" ? "ADMIN" : "SALES", title: "", avatar: null };
  return 以谁的身份(人们[k].id, f);
};
const 日志 = async (id: string) => (await raw.auditLog.findMany({ where: { entity: "EntScript", entityId: id, action: "update" } })).map((a) => a.summary);

/** 页面传给话术列表的下拉项 */
function 找视图(n: ReactNode): Record<string, unknown> | null {
  if (Array.isArray(n)) return n.map(找视图).find(Boolean) ?? null;
  if (!n || typeof n !== "object" || !("props" in n)) return null;
  const e = n as { type: unknown; props: Record<string, unknown> };
  return e.type === ScriptLibraryView ? e.props : 找视图(e.props.children as ReactNode);
}
const 下拉 = (k: string) => 作为(k, async () => 找视图(await ScriptLibraryPage({ searchParams: Promise.resolve({}) }))?.可选业务线);

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原们.push(注入授权读取(() => ({ 状态: "缺失", 原因: "无" })));
  还原们.push(注入能力载入器(async () => new Map([[`${能力键前缀}script-library`, "true"]])));
  清能力缓存();
  await 载入能力开关();
  // director 没设业务线 = 系统管理员；coachSales 兼教练，看得到全部线
  for (const [k, bizRole, line] of [["director", "director", null], ["sales", "sales", "内贸"], ["coachSales", "sales,coach", "外贸"]] as const) {
    const u = await raw.user.create({ data: { email: `sl-${k}`, name: `名-${k}`, title: "", role: k === "director" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole, line } });
    人们[k] = { id: u.id, name: u.name };
  }
  await 作为("director", () => 存话术库名单(["director", "sales"]));
  invalidateSettingsCache();
});
afterEach(() => {
  while (还原们.length) 还原们.pop()!();
  清能力缓存();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("改话术的操作日志", () => {
  it("改了标题记「旧名→新名」，没改标题照旧", async () => {
    expect(await 作为("sales", () => 存新话术("旧标题", "内容", null, "内贸"))).toEqual({ ok: true });
    const { id } = (await raw.entScript.findFirst())!;
    await 作为("sales", () => 存话术修改(id, "旧标题", "内容二", null, "内贸"));
    expect(await 日志(id)).toEqual(["修改话术「旧标题」"]);
    await 作为("sales", () => 存话术修改(id, " 新标题 ", "内容二", null, "内贸"));
    expect(await 日志(id)).toContain("修改话术「旧标题→新标题」");
  });
});

describe("销售新建话术的业务线", () => {
  it("下拉只列本线和通用，系统管理员全列", async () => {
    expect(await 下拉("sales")).toEqual(["内贸", "通用"]);
    expect(await 下拉("coachSales")).toEqual(["外贸", "通用"]);
    expect(await 下拉("director")).toEqual(["内贸", "外贸", "通用"]);
  });
  it("服务端同样拦：兼教练的销售也不能建到别的线", async () => {
    expect(await 作为("coachSales", () => 存新话术("甲", "内容", null, "内贸"))).toMatchObject({ ok: false });
    expect(await raw.entScript.count()).toBe(0);
    for (const l of ["外贸", "通用"]) expect(await 作为("coachSales", () => 存新话术(`乙${l}`, "内容", null, l))).toEqual({ ok: true });
    expect(await 作为("director", () => 存新话术("丙", "内容", null, "内贸"))).toEqual({ ok: true });
  });
});

describe("销售改话术的业务线（T-1018）", () => {
  const 线 = async () => (await raw.entScript.findFirstOrThrow()).bizLine;
  it("兼教练的销售只能改成本线或通用；没动业务线照旧能存；总管理照旧", async () => {
    await 作为("coachSales", () => 存新话术("甲", "内容", null, "外贸"));
    const { id } = await raw.entScript.findFirstOrThrow();
    expect(await 作为("coachSales", () => 存话术修改(id, "甲", "内容", null, "内贸"))).toMatchObject({ ok: false });
    expect(await 线()).toBe("外贸");
    expect(await 作为("coachSales", () => 存话术修改(id, "甲", "内容", null, "通用"))).toEqual({ ok: true });
    expect(await 作为("director", () => 存话术修改(id, "甲", "内容", null, "内贸"))).toEqual({ ok: true });
    expect(await 作为("coachSales", () => 存话术修改(id, "甲", "内容二", null, "内贸"))).toEqual({ ok: true });
    expect(await 线()).toBe("内贸");
  });
});
