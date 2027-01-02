/**
 * 设置页只给系统管理员（11-03 D3-1）：后台设置、成员管理只有系统管理员看得到、改得了；
 * 别人（条线总管、销售管理、只读管理员、销售）只剩个人资料、登录与密码、快捷键、外观（回收站副手另有回收站）。
 *
 * 钉的是：服务端成员、业务配置的入口别人调一律 FORBIDDEN、一行不写；系统管理员照旧能改；
 * 页面上 只个人 = 企业版且进不了设置，只个人时目录只留那几栏、成员和日志都不往浏览器送。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { saveUser, saveBusinessSettings } from "@/actions/member-admin-actions";
import { getBusiness } from "@/lib/business";
import { 实段 } from "@/lib/enterprise/settings-groups";

let 系统: string, 条线总管: string, 销管: string, 只读: string, 销售: string;
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role }; };
const 新成员 = { name: "张三", email: "zhangsan", title: "", role: "SALES", active: true, password: "pass12345" };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  const 建人 = async (email: string, bizRole: string, line: string | null = null, role = "SALES") => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role, password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line } });
    return id;
  };
  系统 = await 建人("sys", "director");
  条线总管 = await 建人("linedir", "director", "外贸");
  销管 = await 建人("smgr", "sales_mgr", null, "ADMIN");
  只读 = await 建人("adm", "admin", null, "ADMIN");
  销售 = await 建人("s", "sales");
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("服务端", () => {
  it("条线总管、销售管理（账号 ADMIN 也一样）、只读管理员、销售：加成员、改业务配置都 FORBIDDEN，一行不写", async () => {
    const 原 = await getBusiness();
    for (const id of [条线总管, 销管, 只读, 销售]) {
      当(id, id === 销管 || id === 只读 ? "ADMIN" : "SALES");
      await expect(saveUser(新成员)).rejects.toThrow("FORBIDDEN");
      await expect(saveBusinessSettings({ ...原, customer: "学员" })).rejects.toThrow("FORBIDDEN");
    }
    expect(await prisma.user.count({ where: { email: "zhangsan" } })).toBe(0);
    expect((await getBusiness()).customer).toBe(原.customer);
  });

  it("系统管理员照旧能加成员", async () => {
    当(系统);
    expect(await saveUser(新成员)).toMatchObject({ ok: true });
    expect(await prisma.user.count({ where: { email: "zhangsan" } })).toBe(1);
  });
});

describe("页面", () => {
  it("只个人 = 企业版且进不了设置；只个人时不取项目模式、组织架构，成员和日志给空", async () => {
    const body = await readFile("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    // 只个人按登录身份算（P-界面-46，settings-scope.ts，各身份见 ent-settings-by-identity.test.ts）：只读管理员看得见、改不了，不再只个人
    expect(body).toContain('const 范围 = 设置范围of(me, 权限org, 有规矩("设置"));');
    expect(body).toContain("只读={只读}");
    expect(body).toContain("const 项目设置底读 = business.projectMode && !只个人");
    expect(body).toMatch(/const 组织架构: 组织架构 \| null = org && 开关 && 字段权限 && 改权限 && !只个人/);
    // 操作日志按范围取（E-490 B，log-scope.ts）：系统管理员全部、销售管理自己 + 下属、别人空；不再先全取再按只个人清空
    expect(body).toContain("const logs读 = 读操作日志页(日志范围, me);");
    expect(body).toContain("logs={认过名.slice(0, logs.length).map(成日志行)}");
    expect(body).toContain("users={(只个人 ? [] : users)");
    expect(body).toContain("只个人={只个人}");
  });

  it("只个人时目录只留个人资料、登录与密码、外观与快捷键、我能做什么与全公司规则（PR9）、线索分配（销售管理设配额 PR10b ③；市场管理拨暂停 11-21）、回收站", async () => {
    const view = await readFile("src/app/(app)/settings/SettingsView.tsx", "utf8");
    // 授权信息（2.2 审后必改 5b8a1cffd）：目录放行 license，但数据只给系统管理员、只读管理员（SettingsBody 其余身份传 null，栏目不出现）
    expect(view).toContain('.filter((x) => !只个人 || 只个人可见段.includes(x.key) || (销管看日志 && (x.key === "audit" || x.key === "blocks")))');
    // 只个人可见的段清单在设置项注册表里（单 1），这里认那一份
    const reg = await readFile("src/lib/enterprise/settings-registry.ts", "utf8");
    // T-1089 合段：keymap 并进 appearance、rules 并进 perm，只个人照旧看得到这两块内容
    expect(reg).toContain('只个人可见段: readonly string[] = ["profile", "password", "appearance", "perm", "quota", "assign", "trash", "license", "rates"]');
    expect(view).toContain('{ key: "appearance", label: "外观与快捷键", children: <><AppearanceTab /><KeymapTab /></> }');
    expect(view).toContain("{只个人 && <><RulesTab />");
    // 一页连续下拉：没带 ?tab= 或指到目录里没有的栏（如 members），落回第一个可见组（个人资料所在组）
    // T-1106 起默认组：有「成员与部门」落它，没有（只个人那一类）落第一个可见组
    expect(view).toContain("落点(写明的栏, 段们)?.组 ?? 默认组");
    expect(view).toContain('const 默认组 = 有的组.some((g) => g.key === "people") ? "people" : 有的组[0]?.key ?? "me"');
    // 回收次数「确认恢复」通知链到 ?tab=quota：市场管理那一边只有 assign 栏时落到它；有 quota 栏的落自己那栏（T-1089 这段判断挪进了 实段()，直接问行为）
    expect(实段("quota", ["profile", "assign"])).toBe("assign");
    expect(实段("quota", ["profile", "quota"])).toBe("quota");
    expect(实段("quota", ["profile"])).toBeNull();
  });
});
