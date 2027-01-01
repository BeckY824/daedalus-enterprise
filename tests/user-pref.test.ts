/**
 * 界面偏好跟账号走（T-0289，P-界面-81）的服务端这一半：键白名单、上限、存谁的只认会话、只读角色能存自己的、
 * 切换视图拒写且读到被看的人那份、首次带上只插不覆盖、迁移连跑两遍。真 加上限定 + 真会话票（同 ent-view-as-scan）。
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const 罐 = vi.hoisted(() => ({ 票: new Map<string, string>() }));
const 假头 = vi.hoisted(() => () => ({
  cookies: async () => ({
    get: (n: string) => (罐.票.has(n) ? { name: n, value: 罐.票.get(n)! } : undefined),
    getAll: () => [...罐.票].map(([name, value]) => ({ name, value })),
    has: (n: string) => 罐.票.has(n),
    set: (n: string, v: string) => void 罐.票.set(n, v),
    delete: (n: string) => void 罐.票.delete(n),
  }),
  headers: async () => new Headers(),
}));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));

import { SignJWT } from "jose";
import { prisma, defaultClient } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { getCurrentUser } from "@/lib/auth";
import { 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 等拦下留痕 } from "@/lib/biz-core/view-as";
import { 开始视图, 退出视图 } from "@/app/(app)/view-as-actions";
import { 存我的偏好, 改我的常用筛选 } from "@/app/(app)/pref-actions";
import { 读账号偏好, 首次带上 } from "@/lib/user-pref-db";
import { 偏好键类, 偏好值上限, 账号键of, 验偏好, 读偏好文 } from "@/lib/user-pref";

const 人 = { 总管: "", 只读: "", 教练: "", 甲: "", 乙: "" };
const 签 = (sub: string) => new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));
async function 登录成(id: string) {
  罐.票.clear();
  罐.票.set("crm_session", await 签(id));
  忘掉企业版范围();
}
const 全部行 = async () => (await defaultClient.userPref.findMany({ orderBy: [{ userId: "asc" }, { key: "asc" }] })).map((r) => [r.userId, r.key, r.value]);

beforeEach(async () => {
  罐.票.clear();
  await resetDb();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const [名, bizRole] of [["总管", "director"], ["只读", "admin"], ["教练", "coach"], ["甲", "sales"], ["乙", "sales"]] as const) {
    const u = await defaultClient.user.create({ data: { email: `${名}@t`, name: 名, title: "", role: "SALES", password: "x" } });
    await defaultClient.entMember.create({ data: { userId: u.id, bizRole } });
    人[名] = u.id;
  }
  忘掉企业版范围();
});
afterEach(() => { vi.unstubAllEnvs(); 罐.票.clear(); 忘掉企业版范围(); });
afterAll(() => prisma.$disconnect());

describe("键和值", () => {
  it("库里那格混了坏值（T-0848）：读的时候滤掉、好的留着；全坏或不是清单当没存过；空清单和 null 原样；读完库里一个字不动", async () => {
    for (const [文, 该] of [['["a",1,null,"-b"]', ["a", "-b"]], ["[1,null]", undefined], ["[]", []], ["null", null], ['{"a":1}', undefined], ['"a"', undefined], ["[", undefined]] as const) expect(读偏好文(文), 文).toEqual(该);
    await defaultClient.userPref.create({ data: { userId: 人.甲, key: "cols:customers", value: '["a",1,null,"-b"]' } });
    await defaultClient.userPref.create({ data: { userId: 人.甲, key: "cols:leads", value: "[1,null]" } });
    expect(await 读账号偏好(人.甲)).toEqual({ "cols:customers": ["a", "-b"] });
    expect((await 全部行()).map((r) => r[2])).toEqual(['["a",1,null,"-b"]', "[1,null]"]);
  });
  it("白名单外的键、不是字符串数组的值、超过 4 KB 的都拒，一行不落；常用筛选的键不走这条路", async () => {
    await 登录成(人.甲);
    for (const 键 of ["cols:nope", "x", "", "list-cols:customers", "shown:contacts", "__proto__", null, { a: 1 }]) expect((await 存我的偏好(键 as string, ["a"])).ok, String(键)).toBe(false);
    for (const 值 of [[1], "a", { a: 1 }, undefined, [["a"]]]) expect((await 存我的偏好("cols:customers", 值 as unknown as string[])).ok).toBe(false);
    expect((await 存我的偏好("cols:customers", ["列".repeat(偏好值上限 / 3)])).ok).toBe(false);
    expect(偏好键类("chips:customers")).toBe("chips");
    expect((await 存我的偏好("chips:customers", ["a"])).ok).toBe(false);
    expect(await 全部行()).toEqual([]);
    expect(验偏好("cols:customers", ["a".repeat(偏好值上限 - 4)]).ok).toBe(true);
  });

  it("src 里每个 DataList 的页、每个 useCustomFilters 的页都在白名单（漏登记的页会悄悄只存本机）", () => {
    const 源们 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "generated" ? [] : 源们(path.join(d, e.name))) : e.name.endsWith(".tsx") ? [path.join(d, e.name)] : []));
    const 列页 = new Set<string>(), 筛页 = new Set<string>();
    for (const f of [...源们("src/app"), ...源们("src/packs"), ...源们("src/actions"), ...源们("src/components/overview"), ...源们("src/components/project")]) {
      const s = fs.readFileSync(f, "utf8");
      if (/<DataList[\s<]/.test(s)) for (const m of s.matchAll(/\s页=(?:"([^"]+)"|\{([^}]*)\})/g)) for (const k of m[1] ? [m[1]] : [...m[2].matchAll(/"([^"]+)"/g)].map((x) => x[1])) 列页.add(k);
      for (const m of s.matchAll(/useCustomFilters\(\s*([^[]*?)\[/g)) for (const k of m[1].matchAll(/"([^"]+)"/g)) 筛页.add(k[1]);
    }
    expect(列页.size).toBeGreaterThanOrEqual(12);
    expect(筛页.size).toBeGreaterThanOrEqual(4);
    expect([...列页].filter((p) => !账号键of(`list-cols:${p}`))).toEqual([]);
    expect([...筛页].filter((p) => !账号键of(`list-filters:${p}`))).toEqual([]);
  });

  it("写库只有 user-pref-db.ts 一处（防重复提交的占号行除外），它的写函数只有点名的几处调，存的都是登录的本人", () => {
    const 源们 = (d: string): string[] => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === "generated" ? [] : 源们(path.join(d, e.name))) : /\.tsx?$/.test(e.name) ? [path.join(d, e.name)] : []));
    const 含 = (re: RegExp) => 源们("src").filter((f) => re.test(fs.readFileSync(f, "utf8"))).map((f) => path.basename(f)).sort();
    // submit-once.ts：防重复提交的占号行，借这张表存，不是账号偏好
    // ent-keys.ts：外部 AI 工具的个人钥匙（只存指纹），也是借这张表存，不走账号偏好那套键
    expect(含(/userPref\.(create|update|upsert)/)).toEqual(["ent-keys.ts", "submit-once.ts", "user-pref-db.ts"]);
    expect(含(/(写账号偏好|首次带上)\(/)).toEqual(["ideas-pref.ts", "playbook-actions.ts", "pref-actions.ts", "reply-actions.ts", "user-pref-db.ts"]);
  });
});

describe("存自己的", () => {
  it("存谁的只认会话：多传别人的编号没用；后写的盖前面的；恢复默认存成 null、行还在", async () => {
    await 登录成(人.甲);
    expect(await (存我的偏好 as (...a: unknown[]) => Promise<unknown>)("cols:customers", ["a", "-b"], false, 人.乙)).toEqual({ ok: true, 值: ["a", "-b"] });
    expect(await 全部行()).toEqual([[人.甲, "cols:customers", '["a","-b"]']]);
    await 存我的偏好("cols:customers", ["b"]);
    await 存我的偏好("shown:customers", ["owner"]);
    expect(await 读账号偏好(人.甲)).toEqual({ "cols:customers": ["b"], "shown:customers": ["owner"] });
    await 存我的偏好("cols:customers", null);
    expect(await 读账号偏好(人.甲)).toEqual({ "cols:customers": null, "shown:customers": ["owner"] });
    expect(await 读账号偏好(人.乙)).toEqual({});
  });

  it("只读管理员、销售教练能存自己的；别的写照样拦", async () => {
    for (const id of [人.只读, 人.教练]) {
      await 登录成(id);
      expect(await 存我的偏好("cols:customers", ["a"])).toEqual({ ok: true, 值: ["a"] });
      expect(await 存我的偏好("cols:customers", ["b"])).toEqual({ ok: true, 值: ["b"] });
      expect((await 存我的偏好("shown:projects", ["a"], true)).ok).toBe(true);
      expect(await 读账号偏好(id)).toEqual({ "cols:customers": ["b"], "shown:projects": ["a"] });
      await expect(prisma.setting.create({ data: { key: "t0289", value: "1" } }), id).rejects.toMatchObject({ code: "CRM_READONLY" });
    }
  });

  it("个人版不收", async () => {
    await 登录成(人.甲);
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect((await 存我的偏好("cols:customers", ["a"])).ok).toBe(false);
    expect(await 全部行()).toEqual([]);
  });

  it("首次带上：没行才插；已有行（含恢复默认的 null）一个字不动、回库里那份；两边同时进来只落一份", async () => {
    await 登录成(人.甲);
    expect(await 存我的偏好("cols:customers", ["旧"], true)).toEqual({ ok: true, 值: ["旧"] });
    expect(await 存我的偏好("cols:customers", ["另一台"], true)).toEqual({ ok: true, 值: ["旧"] });
    await 存我的偏好("cols:pool", null);
    expect(await 存我的偏好("cols:pool", ["旧"], true)).toEqual({ ok: true, 值: null });
    const 两 = await Promise.all([首次带上(人.乙, "cols:customers", '["1"]'), 首次带上(人.乙, "cols:customers", '["2"]')]);
    expect(两[0]).toBe(两[1]);
    expect(await defaultClient.userPref.count({ where: { userId: 人.乙 } })).toBe(1);
  });
});

it("切换视图：会话回的是被看的人，读到他那份；存、首次带上都拒，两个人的行都不变；退出后能存自己的", async () => {
  await 登录成(人.甲); await 存我的偏好("cols:customers", ["甲的"]);
  await 登录成(人.总管); await 存我的偏好("cols:customers", ["总管的"]);
  const 前 = await 全部行();
  expect(await 开始视图(人.甲)).toEqual({ ok: true });
  忘掉企业版范围();
  const 我 = (await getCurrentUser())!;
  expect(我.视图由?.id).toBe(人.总管);
  expect(await 读账号偏好(我.id)).toEqual({ "cols:customers": ["甲的"] });
  expect((await 存我的偏好("cols:customers", ["改"])).ok).toBe(false);
  expect((await 存我的偏好("cols:pool", ["改"], true)).ok).toBe(false);
  await 等拦下留痕();
  expect(await 全部行()).toEqual(前);
  await 退出视图();
  忘掉企业版范围();
  expect((await 存我的偏好("cols:customers", ["新"])).ok).toBe(true);
  expect(await 读账号偏好(人.总管)).toEqual({ "cols:customers": ["新"] });
  expect(await 读账号偏好(人.甲)).toEqual({ "cols:customers": ["甲的"] });
});

describe("常用筛选胶囊（T-0860）", () => {
  const 存 = (名: string, 筛: Record<string, string> = { level: "A" }) => 改我的常用筛选("customers", { 做: "存", 名, 筛 });
  const 名们 = async (id: string) => ((await 读账号偏好(id))["chips:customers"] as { 名: string }[] | undefined)?.map((x) => x.名);

  it("存、改名、删都只动自己的；两页分开；只读角色也能存；个人版不收", async () => {
    await 登录成(人.甲);
    const r = await 存("重点");
    if (!r.ok) throw new Error(r.error);
    expect(r.值).toEqual([{ id: expect.any(String), 名: "重点", 筛: { level: "A" } }]);
    expect(await 改我的常用筛选("customers", { 做: "改名", id: r.值[0].id, 名: "很重点" })).toMatchObject({ ok: true, 值: [{ 名: "很重点" }] });
    expect((await 改我的常用筛选("projects", { 做: "存", 名: "项目", 筛: { phase: "线索" } })).ok).toBe(true);
    await 登录成(人.只读);
    expect(await 改我的常用筛选("customers", { 做: "删", id: r.值[0].id })).toMatchObject({ ok: true, 值: [] });
    expect((await 存("我的")).ok).toBe(true);
    expect(await 名们(人.甲)).toEqual(["很重点"]);
    expect(await 名们(人.只读)).toEqual(["我的"]);
    vi.stubEnv("CRM_ENTERPRISE", "");
    expect((await 存("个人版")).ok).toBe(false);
  });

  it("搜索词、手机号、不认识的页和键、坏结构都拒，一行不落；整格超过 4 KB 也拒", async () => {
    await 登录成(人.甲);
    for (const k of ["keyword", "phone", "page"]) expect((await 存("甲", { [k]: "1" })).ok, k).toBe(false);
    for (const 页 of ["pool", "", "__proto__", null]) expect((await 改我的常用筛选(页 as "customers", { 做: "存", 名: "甲", 筛: { level: "A" } })).ok).toBe(false);
    for (const 坏 of [null, [], { 做: "清空" }]) expect((await 改我的常用筛选("customers", 坏 as never)).ok).toBe(false);
    expect(await 全部行()).toEqual([]);
    const 长 = `~${Array.from({ length: 16 }, (_, i) => `${"国".repeat(58)}${i}`).join(",")}`;
    expect((await 存("一", { country: 长 })).ok).toBe(true);
    expect(await 存("二", { country: 长 })).toMatchObject({ ok: false, error: expect.stringContaining("太长"), 值: [{ 名: "一" }] });
    expect(await 名们(人.甲)).toEqual(["一"]);
  });

  it("两台设备同时存：两颗都在；同时存到满也只有 8 个", async () => {
    await 登录成(人.甲);
    const r = await Promise.all(["一", "二", "三"].map((x) => 存(x)));
    expect(r.map((x) => x.ok)).toEqual([true, true, true]);
    expect((await 名们(人.甲))!.sort()).toEqual(["一", "三", "二"]);
    for (const x of ["四", "五", "六", "七"]) await 存(x);
    const 末 = await Promise.all([存("八"), 存("九")]);
    expect(末.filter((x) => x.ok)).toHaveLength(1);
    expect(末.find((x) => !x.ok)).toMatchObject({ error: expect.stringContaining("先删一个") });
    expect(await 名们(人.甲)).toHaveLength(8);
  });

  it("另一台删掉的再改名：说已经删掉，并带回库里最新那份", async () => {
    await 登录成(人.甲);
    const r = await 存("一"); await 存("二");
    const id = r.ok ? r.值[0].id : "";
    await 改我的常用筛选("customers", { 做: "删", id });
    expect(await 改我的常用筛选("customers", { 做: "改名", id, 名: "三" })).toMatchObject({ ok: false, error: expect.stringContaining("删掉"), 值: [{ 名: "二" }] });
  });

  it("切换视图：看得到被看的人那份，改不了", async () => {
    await 登录成(人.甲); await 存("甲的");
    await 登录成(人.总管);
    expect(await 开始视图(人.甲)).toEqual({ ok: true });
    忘掉企业版范围();
    const 前 = await 全部行();
    expect((await 存("改")).ok).toBe(false);
    await 等拦下留痕();
    expect(await 全部行()).toEqual(前);
  });

  it("库里坏值当没存过，之后照样能存", async () => {
    await defaultClient.userPref.create({ data: { userId: 人.甲, key: "chips:customers", value: '["旧写法"' } });
    expect(await 读账号偏好(人.甲)).toEqual({});
    await 登录成(人.甲);
    expect((await 存("一")).ok).toBe(true);
    expect(await 名们(人.甲)).toEqual(["一"]);
  });
});

it("读一次只一条查询；库里有坏值、不认识的键就当没存过", async () => {
  await defaultClient.userPref.createMany({ data: [
    { userId: 人.甲, key: "cols:customers", value: "{坏" }, { userId: 人.甲, key: "cols:pool", value: '{"a":1}' },
    { userId: 人.甲, key: "以后的键", value: '["a"]' }, { userId: 人.甲, key: "cols:leads", value: '["a"]' },
  ] });
  expect(await 读账号偏好(人.甲)).toEqual({ "cols:leads": ["a"] });
  expect(fs.readFileSync("src/lib/user-pref-db.ts", "utf8").split("export async function 读账号偏好")[1].split("\n}")[0].match(/prisma\./g)).toHaveLength(1);
  expect(fs.readFileSync("src/app/(app)/layout.tsx", "utf8").match(/读账号偏好\(/g)).toHaveLength(1);
});

it("迁移：空库、已有数据的旧库连跑两遍都过，存着的行不丢；列和 schema 建出来的一样", async () => {
  const sql = fs.readFileSync("migrations/20261222120000-user-pref.sql", "utf8");
  const db = new DatabaseSync(":memory:");
  db.exec('CREATE TABLE "User" ("id" TEXT NOT NULL PRIMARY KEY); INSERT INTO "User" VALUES (\'u1\')');
  db.exec(sql);
  db.prepare('INSERT INTO "UserPref" VALUES (?, ?, ?, ?)').run("u1", "cols:customers", "null", new Date(1_700_013_600_000).toISOString());
  db.exec(sql);
  expect(db.prepare('SELECT COUNT(*) n FROM "UserPref"').get()).toEqual({ n: 1 });
  const 列 = (rs: unknown[]) => (rs as { name: string; type: string; notnull: unknown; pk: unknown }[]).map((r) => [r.name, r.type, Number(r.notnull), Number(r.pk)]);
  expect(列(db.prepare('PRAGMA table_info("UserPref")').all())).toEqual(列(await defaultClient.$queryRawUnsafe('PRAGMA table_info("UserPref")')));
  db.close();
});
