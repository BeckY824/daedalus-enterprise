/**
 * T-1629 卯：归属名单的按钮和动作按正在看的那个人判（切换视图）；设了「只看某人」的市场人员不给看整张名单。数据全是编造的
 */
import { describe, it, expect, vi, beforeEach, afterEach, afterAll } from "vitest";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { SignJWT } from "jose";
import { prisma } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { requireUser } from "@/lib/auth";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 只看某人键 } from "@/lib/project-core/org-core";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 开始视图 } from "@/app/(app)/view-as-actions";
import { 能看归属名单 } from "@/packs/channels/lib/credit-access";
import { listChannelCredits } from "@/packs/channels/ui/credit-actions";

const 人 = { 总管: "", 销售: "", 市管: "" };

async function 登录成(id: string) {
  罐.票.clear();
  罐.票.set("crm_session", await new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(id).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret())));
  忘掉企业版范围();
}
/** 页面上有没有按钮、直接调动作成不成 */
const 判 = async () => [await 能看归属名单(await requireUser()), (await listChannelCredits()).ok];

beforeEach(async () => {
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  invalidateSettingsCache();
  await setSetting(规则.按组织看客户.key, true);
  const 建 = async (名: string, bizRole: string) => {
    const u = await prisma.user.create({ data: { email: `${名}@t`, name: 名, title: "", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole } });
    return u.id;
  };
  人.总管 = await 建("总管", "director");
  人.销售 = await 建("销售甲", "sales");
  人.市管 = await 建("市场管理甲", "marketing_mgr");
});
afterEach(() => {
  vi.unstubAllEnvs();
  罐.票.clear();
  忘掉企业版范围();
});
afterAll(() => prisma.$disconnect());

describe("归属名单按正在看的人判", () => {
  it("总管理切到销售的视图：没有按钮，直接调被拒；自己看时有", async () => {
    await 登录成(人.总管);
    expect(await 判()).toEqual([true, true]);
    expect(await 开始视图(人.销售)).toMatchObject({ ok: true });
    忘掉企业版范围();
    expect((await requireUser()).id).toBe(人.销售);
    expect(await 判()).toEqual([false, false]);
  });

  it("设了「只看某人」的市场人员：没有按钮，直接调被拒", async () => {
    await 登录成(人.市管);
    expect(await 判()).toEqual([true, true]);
    await setSetting(只看某人键, { [人.市管]: 人.销售 });
    忘掉企业版范围();
    expect(await 判()).toEqual([false, false]);
  });
});
