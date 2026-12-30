import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

// vitest 里 react cache 是直通的，换成真的按参数记（等于一直在同一次打开里）；新一次打开() 全部清掉
const 次 = vi.hoisted(() => ({ 号: 0 }));
vi.mock("react", async (orig) => ({
  ...(await orig<typeof import("react")>()),
  cache: (fn: (...a: unknown[]) => unknown) => {
    let 号 = -1;
    let 根 = new Map<unknown, unknown>();
    return (...a: unknown[]) => {
      if (号 !== 次.号) [号, 根] = [次.号, new Map()];
      let n = 根;
      for (const k of a) n = (n.get(k) ?? n.set(k, new Map()).get(k)) as Map<unknown, unknown>;
      return n.has("值") ? n.get("值") : n.set("值", fn(...a)).get("值");
    };
  },
}));
// 取行助手的几条用例自己指定范围对象；没指定时照真的算（下面接测试库那几条）
const 范围 = vi.hoisted(() => ({ 现: undefined as object | undefined }));
vi.mock("@/lib/team-scope", async (orig) => {
  const 原 = await orig<typeof import("@/lib/team-scope")>();
  return { ...原, 现在的限定: async (db: Parameters<typeof 原.现在的限定>[0]) => 范围.现 ?? (await 原.现在的限定(db)) };
});

// 只有一条用例打开「现判那层一律放过」，单看查询层挡不挡得住
const 现判 = vi.hoisted(() => ({ 放过: false }));
vi.mock("@/lib/enterprise/permissions", async (orig) => {
  const 原 = await orig<typeof import("@/lib/enterprise/permissions")>();
  return { ...原, 能看项目: (...a: Parameters<typeof 原.能看项目>) => 现判.放过 || 原.能看项目(...a) };
});

// 数项目行查了几次：默认 prisma 外面套一层只记数（取行助手认的还是这一个对象）
const 记 = vi.hoisted(() => ({ 项目单查: 0 }));
vi.mock("@/lib/prisma", async (orig) => {
  const 原 = await orig<typeof import("@/lib/prisma")>();
  const prisma = new Proxy(原.prisma, {
    get(t, k) {
      const v = Reflect.get(t, k) as Record<string, (...a: unknown[]) => unknown>;
      if (k !== "project") return v;
      return new Proxy(v, { get: (d, m) => (...a: unknown[]) => (m === "findUnique" && 记.项目单查++, (Reflect.get(d, m) as (...b: unknown[]) => unknown).apply(d, a)) });
    },
  });
  return { ...原, prisma };
});

import { prisma } from "@/lib/prisma";
import { 全部里的一行, 范围里的一行 } from "@/lib/project/request-rows";
import { 打得开项目 } from "@/lib/project/finance-board/visible";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 看全部 } from "@/lib/team-scope";
import { 看得到金额 } from "@/lib/project/fee-values";
import { 权限组织 } from "@/lib/enterprise/org";
import { 看已删, 看待确认 } from "@/lib/enterprise/soft-delete-core";

describe("同一次打开里按 id 取一行（T-1759）", () => {
  it("同一行只查一次；拿到的是复制件", async () => {
    const 查 = vi.fn(async () => ({ 成员: ["甲"], 时: new Date(0) }));
    const a = await 全部里的一行(prisma, "种", "p1", 查);
    a.成员.push("改过");
    const b = await 全部里的一行(prisma, "种", "p1", 查);
    expect(b).toEqual({ 成员: ["甲"], 时: new Date(0) });
    expect(查).toHaveBeenCalledTimes(1);
  });

  it("带范围和看全部查同一行，两次结果互不串（看不到的照旧看不到）", async () => {
    const 带范围 = {}, 全部 = {};
    范围.现 = 带范围;
    expect(await 范围里的一行(prisma, "种", "p2", async () => null)).toBeNull();
    范围.现 = 全部;
    expect(await 范围里的一行(prisma, "种", "p2", async () => ({ id: "p2" }))).toEqual({ id: "p2" });
    范围.现 = 带范围;
    expect(await 范围里的一行(prisma, "种", "p2", async () => ({ id: "串了" }))).toBeNull();
    范围.现 = undefined;
  });

  it("看已删里外各查各的", async () => {
    expect(await 全部里的一行(prisma, "种", "p3", async () => "没删的")).toBe("没删的");
    expect(await 看已删(() => 全部里的一行(prisma, "种", "p3", async () => "连回收站"))).toBe("连回收站");
  });

  it("看待确认里外各查各的", async () => {
    // 看待确认 里面同时也算 看已删，要和「只看已删」分开
    expect(await 看已删(() => 全部里的一行(prisma, "种", "p6", async () => "连回收站"))).toBe("连回收站");
    expect(await 看待确认(() => 全部里的一行(prisma, "种", "p6", async () => "连待确认"))).toBe("连待确认");
  });

  it("第一次查询失败，后面再问重新查", async () => {
    const 查 = vi.fn(async () => "好了").mockRejectedValueOnce(new Error("库忙"));
    await expect(全部里的一行(prisma, "种", "p5", 查)).rejects.toThrow("库忙");
    expect(await 全部里的一行(prisma, "种", "p5", 查)).toBe("好了");
    expect(查).toHaveBeenCalledTimes(2);
  });

  it("事务里改完再读，读到新值", async () => {
    const tx = {};
    let 值 = 1;
    expect(await 全部里的一行(tx, "种", "p4", async () => 值)).toBe(1);
    值 = 2;
    expect(await 全部里的一行(tx, "种", "p4", async () => 值)).toBe(2);
    expect(await 范围里的一行(tx, "种", "p4", async () => 值)).toBe(2);
  });
});

describe("打得开项目、看得到金额在会记的同一次打开里，看不到的人照旧看不到（T-1759）", () => {
  type 人 = { id: string; role: string };
  let 看得到: 人, 看不到: 人, 项目: string, org: Awaited<ReturnType<typeof 权限组织>>;
  const 金额问 = (u: 人) => 以谁的身份(u.id, () => 看得到金额(u, org, 项目));

  beforeAll(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    await resetDb();
    invalidateSettingsCache();
    await setSetting("business", { projectMode: true });
    await setSetting("enterprise.rule.org_scope", true);
    invalidateSettingsCache();
    const 造人 = async (k: string) => {
      const u = await prisma.user.create({ data: { email: `${k}@x`, name: k, title: "", role: "SALES", password: "x" } });
      await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales" } });
      return { id: u.id, role: "SALES" };
    };
    看得到 = await 造人("jia");
    看不到 = await 造人("yi");
    const c = await prisma.customer.create({ data: { name: "编造客户", phone: "13900000001", salesOwnerId: 看得到.id } });
    项目 = (await prisma.project.create({ data: { name: "编造项目", customerId: c.id, ownerId: 看得到.id, creatorId: 看得到.id, phase: "订单", node: "生产备货", currency: "CNY", amount: 100 } })).id;
    org = await 权限组织();
  });
  beforeEach(() => {
    次.号++;
    忘掉企业版范围();
  });
  afterEach(() => {
    现判.放过 = false;
  });
  afterAll(async () => {
    vi.unstubAllEnvs();
    invalidateSettingsCache();
    await prisma.$disconnect();
  });

  it.each([["看得到的人先问", true], ["看不到的人先问", false]])("打得开项目：%s，各是各的，项目行只查一次", async (_, 先看得到) => {
    记.项目单查 = 0;
    for (const u of 先看得到 ? [看得到, 看不到] : [看不到, 看得到]) expect(await 打得开项目(u, org, 项目)).toBe(u === 看得到);
    expect(记.项目单查).toBe(1);
  });

  it.each([["看得到的人先问", true], ["看不到的人先问", false]])("看得到金额：%s，看不到的人拿 null", async (_, 先看得到) => {
    for (const u of 先看得到 ? [看得到, 看不到] : [看不到, 看得到]) {
      const 得 = await 金额问(u);
      if (u === 看得到) expect(得).toMatchObject({ name: "编造项目" });
      else expect(得).toBeNull();
    }
  });

  it("先在看全部里问过，再由看不到的人带范围问：仍是 null（现判那层放过也一样）", async () => {
    expect(await 看全部(() => 看得到金额(看得到, org, 项目))).not.toBeNull();
    expect(await 金额问(看不到)).toBeNull();
    现判.放过 = true;
    expect(await 金额问(看不到)).toBeNull();
  });
});
