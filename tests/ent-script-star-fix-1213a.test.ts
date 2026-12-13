/**
 * 话术库 + 录音加精 审后修（1213A-small6）：
 *  ① 提名 / 重提 / 撤销提名 判完权限后包 加精写：销售教练（只读角色）能成；只读管理员、财务直接调被拒（不靠写拦兜）；切换视图里都被拒、库里一笔不落
 *  ② 场景表空时读页面带写：只读管理员 / 教练首个打开不报错（系统写）；切换视图首个打开不写、内存给默认四项
 *  ③ 去掉「合并重复预置场景」；改场景名的重名检查把停用的也算
 *  ④ 补种四条一个事务：撞主键当别人已补，中途断的下次补齐，管理员停用 / 改名的不补回
 *  ⑤ 重提条件更新带 scriptId；⑥ 重提审计带原话术 id、原确认人；⑦ 待确认「提名于」= 这一次提名的时间（排序同）
 * 走真「加上限定」的 prisma + 仓库的「以谁的身份」；切换视图走真视图票 + 假 cookie（同 ent-view-as-effects）。不依赖日期：时刻全是注入的固定值。
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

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
import { prisma, defaultClient as raw } from "@/lib/prisma";
import { readSecret } from "@/lib/secret";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 注入授权读取 } from "@/lib/capability";
import { 清能力缓存 } from "@/lib/capability-store";
import { 读组织于 } from "@/lib/enterprise/org";
import { 视图票, 签视图票 } from "@/lib/enterprise/view-as";
import { 读场景, 查话术, 改场景名, 停用场景, 确保默认场景 } from "@/lib/enterprise/script-lib";
import { 提名, 撤销提名, 确认提名, 查待确认 } from "@/lib/enterprise/recording-star";
import { 删话术 } from "@/lib/enterprise/script-lib";

type 人 = { id: string; role: string; name: string };
const 人们: Record<string, 人> = {};
let 还原: (() => void) | null = null;
const 固定时刻 = new Date(1_000_000_000_000);
let 录音: string;
const 可见 = async () => true;
const 组织 = () => 读组织于(raw as never);
const 入 = { title: "开场先问用量", body: "先问月用量再报价", sceneId: null as string | null, bizLine: "内贸" as string | null };
const 星 = () => raw.entRecordingStar.findUnique({ where: { attachmentId: 录音 } });

const 签会话 = (sub: string) => new SignJWT({}).setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode(readSecret()));
/** 总管理（director）登录着，切到 谁 的视角 */
async function 切到(谁: string) {
  罐.票.clear();
  罐.票.set("crm_session", await 签会话(人们.director.id));
  罐.票.set(视图票, await 签视图票(人们.director.id, 谁));
  忘掉企业版范围();
}
const 作为 = <T,>(k: string, f: () => Promise<T>) => 以谁的身份(人们[k].id, f);
/** 被拒 = 抛错（写拦）或回 ok:false */
async function 被拒(p: Promise<unknown>): Promise<boolean> {
  try {
    const r = await p;
    return !!r && typeof r === "object" && "ok" in r && (r as { ok: boolean }).ok === false;
  } catch {
    return true;
  }
}

beforeEach(async () => {
  await resetDb();
  罐.票.clear();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  // director = 没设业务线的总管理 = 系统管理员；admin = 只读管理员；finance = 财务（只读管理员，挂在财务部门下）
  for (const r of ["director", "sales_mgr", "sales", "coach", "admin", "finance", "other"] as const) {
    const u = await raw.user.create({ data: { email: `sf-${r}`, name: `名-${r}`, title: r === "finance" ? "财务" : "", role: r === "director" || r === "admin" || r === "finance" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole: r === "other" ? "sales" : r === "finance" ? "admin" : r } });
    人们[r] = { id: u.id, role: u.role, name: u.name };
  }
  await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: 人们.sales_mgr.id } });
  const c = await raw.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 人们.sales.id, bizLine: "内贸" } });
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: c.id, ownerId: 人们.sales.id, occurredAt: 固定时刻 } });
  录音 = (await raw.attachment.create({ data: { followUpId: f.id, name: "通话.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 人们.sales.id } })).id;
});
afterEach(() => {
  还原?.();
  罐.票.clear();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

describe("① 提名 / 重提 / 撤销：销售教练能成，只读管理员 / 财务被拒", () => {
  it("销售教练：提名成功；撤销自己的提名成功；再提名（重提）成功", async () => {
    const org = await 组织();
    const r1 = await 作为("coach", () => 提名(人们.coach, org, 录音, "讲得好", 可见));
    expect(r1.ok).toBe(true);
    const id = (await 星())!.id;
    expect(await 作为("coach", () => 撤销提名(人们.coach, org, id))).toMatchObject({ ok: true });
    expect((await 星())?.status).toBe("撤销");
    const r2 = await 作为("coach", () => 提名(人们.coach, org, 录音, "再来", 可见));
    expect(r2.ok).toBe(true);
    expect(await 星()).toMatchObject({ id, status: "待确认", note: "再来" });
  });
  it("只读管理员、财务直接调 提名：被拒，库里没有提名；调 重提：同样被拒、状态不动", async () => {
    const org = await 组织();
    for (const k of ["admin", "finance"]) {
      expect(await 被拒(作为(k, () => 提名(人们[k], org, 录音, "", 可见))), k).toBe(true);
    }
    expect(await raw.entRecordingStar.count()).toBe(0);
    const 旧 = await raw.entRecordingStar.create({ data: { attachmentId: 录音, followUpId: (await raw.attachment.findUniqueOrThrow({ where: { id: 录音 } })).followUpId!, nominatorId: 人们.sales.id, status: "撤销" } });
    for (const k of ["admin", "finance"]) {
      expect(await 被拒(作为(k, () => 提名(人们[k], org, 录音, "", 可见))), k).toBe(true);
    }
    expect((await raw.entRecordingStar.findUniqueOrThrow({ where: { id: 旧.id } })).status).toBe("撤销");
  });
  it("只读管理员、财务直接调 撤销提名：被拒（含提名人是他自己的老数据），状态不动", async () => {
    const org = await 组织();
    const fid = (await raw.attachment.findUniqueOrThrow({ where: { id: 录音 } })).followUpId!;
    const 星行 = await raw.entRecordingStar.create({ data: { attachmentId: 录音, followUpId: fid, nominatorId: 人们.admin.id } });
    for (const k of ["admin", "finance"]) expect(await 被拒(作为(k, () => 撤销提名(人们[k], org, 星行.id))), k).toBe(true);
    expect((await raw.entRecordingStar.findUniqueOrThrow({ where: { id: 星行.id } })).status).toBe("待确认");
    // 系统管理员照旧能撤销
    expect(await 作为("director", () => 撤销提名(人们.director, org, 星行.id))).toMatchObject({ ok: true });
  });
  it("切换视图里：提名、重提、撤销提名都被拒，库里一笔不落", async () => {
    const org = await 组织();
    const fid = (await raw.attachment.findUniqueOrThrow({ where: { id: 录音 } })).followUpId!;
    await 切到(人们.sales.id);
    expect(await 被拒(提名(人们.sales, org, 录音, "", 可见))).toBe(true);
    expect(await raw.entRecordingStar.count()).toBe(0);
    const 旧 = await raw.entRecordingStar.create({ data: { attachmentId: 录音, followUpId: fid, nominatorId: 人们.sales.id, status: "撤销" } });
    expect(await 被拒(提名(人们.sales, org, 录音, "", 可见))).toBe(true);
    expect((await raw.entRecordingStar.findUniqueOrThrow({ where: { id: 旧.id } })).status).toBe("撤销");
    await raw.entRecordingStar.update({ where: { id: 旧.id }, data: { status: "待确认" } });
    expect(await 被拒(撤销提名(人们.sales, org, 旧.id))).toBe(true);
    expect((await raw.entRecordingStar.findUniqueOrThrow({ where: { id: 旧.id } })).status).toBe("待确认");
  });
});

describe("② 场景表空时读页面带写", () => {
  it("只读管理员 / 销售教练首个打开：不报错，补进默认四项", async () => {
    for (const k of ["admin", "coach"]) {
      await raw.entScriptScene.deleteMany();
      const 场景们 = await 作为(k, () => 读场景(false));
      expect(场景们.map((s) => s.name), k).toEqual(["首次联系", "价格异议", "催回复", "复购"]);
      expect(await raw.entScriptScene.count(), k).toBe(4);
    }
    await raw.entScriptScene.deleteMany();
    expect(await 作为("admin", () => 查话术({}))).toEqual([]);
    expect(await raw.entScriptScene.count()).toBe(4);
  });
  it("切换视图首个打开：不报错、内存里给默认四项，库里仍 0 行", async () => {
    await 切到(人们.sales.id);
    const 场景们 = await 读场景(false);
    expect(场景们.map((s) => s.name)).toEqual(["首次联系", "价格异议", "催回复", "复购"]);
    expect(场景们.every((s) => s.preset && s.在用)).toBe(true);
    expect(await 查话术({})).toEqual([]);
    expect(await raw.entScriptScene.count()).toBe(0);
  });
});

describe("③ 去掉合并重复预置场景；改名重名把停用的也算", () => {
  it("同名预置有两份（一份被管理员停用）：打开页面不再误删停用的那份", async () => {
    await 确保默认场景();
    await raw.entScriptScene.update({ where: { id: "preset-scene-1" }, data: { disabledAt: 固定时刻 } });
    await raw.entScriptScene.create({ data: { name: "价格异议", sortOrder: 9, preset: true } });
    await 读场景(true);
    await 读场景(true);
    expect(await raw.entScriptScene.count()).toBe(5);
    expect((await raw.entScriptScene.findUnique({ where: { id: "preset-scene-1" } }))?.disabledAt).not.toBeNull();
  });
  it("改成一个停用场景的名字：拒，并说清是停用的同名场景；改成在用的同名仍是「已有同名场景」", async () => {
    await 确保默认场景();
    await 停用场景("preset-scene-1", 固定时刻);
    const r = await 改场景名("preset-scene-2", "价格异议");
    expect(r).toMatchObject({ ok: false, error: "已有一个停用的同名场景" });
    expect(await 改场景名("preset-scene-2", "首次联系")).toMatchObject({ ok: false, error: "已有同名场景" });
    expect((await raw.entScriptScene.findUniqueOrThrow({ where: { id: "preset-scene-2" } })).name).toBe("催回复");
  });
});

describe("④ 补种四条一个事务", () => {
  it("并发补种只成四条、不报错（撞主键当别人已补）", async () => {
    await Promise.all([确保默认场景(), 确保默认场景(), 确保默认场景()]);
    expect(await raw.entScriptScene.count()).toBe(4);
  });
  it("补到一半断了：一条都不落，下次打开补齐四条", async () => {
    const 原事务 = prisma.$transaction.bind(prisma) as (fn: (tx: unknown) => Promise<unknown>) => Promise<unknown>;
    const 假 = vi.spyOn(prisma, "$transaction").mockImplementationOnce(((fn: (tx: unknown) => Promise<unknown>) =>
      原事务((tx) => {
        let 次 = 0;
        const 场景 = (tx as { entScriptScene: { create: (a: unknown) => Promise<unknown> } }).entScriptScene;
        const 包 = new Proxy(场景, { get: (t, k) => (k === "create" ? (a: unknown) => { if (++次 === 3) throw new Error("断了"); return t.create(a); } : Reflect.get(t, k)) });
        return fn(new Proxy(tx as object, { get: (t, k) => (k === "entScriptScene" ? 包 : Reflect.get(t, k)) }));
      })) as never);
    await 确保默认场景().catch(() => {});
    假.mockRestore();
    // 中途断：事务回滚后表仍空（若没有事务，这里会留着前两条）
    expect(await raw.entScriptScene.count()).toBe(0);
    await 确保默认场景();
    expect(await raw.entScriptScene.count()).toBe(4);
  });
  it("管理员停用 / 改名过的起始场景不会被补回", async () => {
    await 确保默认场景();
    await 停用场景("preset-scene-0", 固定时刻);
    await 改场景名("preset-scene-3", "老客户复购");
    await 确保默认场景();
    await 读场景(true);
    expect(await raw.entScriptScene.count()).toBe(4);
    expect((await raw.entScriptScene.findUniqueOrThrow({ where: { id: "preset-scene-0" } })).disabledAt).not.toBeNull();
    expect((await raw.entScriptScene.findUniqueOrThrow({ where: { id: "preset-scene-3" } })).name).toBe("老客户复购");
  });
});

describe("⑤⑥⑦ 重提：条件带 scriptId、审计带原话术和原确认人、待确认「提名于」按这一次", () => {
  it("源码：重提的条件更新 where 带 scriptId", () => {
    const 源 = fs.readFileSync(path.resolve(__dirname, "../src/lib/enterprise/recording-star.ts"), "utf8");
    expect(源).toMatch(/updateMany\(\{ where: \{ id: 有\.id, status: 重提自, scriptId: 有\.scriptId \}/);
  });
  it("话术被删后重提：审计 detail 带原话术 id、原确认人 id", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const r = await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见);
    expect(r.ok).toBe(true);
    const 原话术 = (r as { scriptId: string }).scriptId;
    await 删话术(原话术, 固定时刻);
    expect((await 提名(人们.other, org, 录音, "再来", 可见)).ok).toBe(true);
    const 审 = await raw.auditLog.findMany({ where: { entity: "EntRecordingStar", entityId: id, action: "create" }, orderBy: { createdAt: "asc" } });
    const 末 = JSON.parse(审[审.length - 1].detail as string);
    expect(末.原话术).toBe(原话术);
    expect(末.原确认人).toBe(人们.sales_mgr.id);
  });
  it("待确认页「提名于」是这一次提名的时间，排序同（重提的排前面，不按第一次建行的时间）", async () => {
    const org = await 组织();
    const fid = (await raw.attachment.findUniqueOrThrow({ where: { id: 录音 } })).followUpId!;
    const 另录音 = (await raw.attachment.create({ data: { followUpId: fid, name: "二.mp3", mime: "audio/mpeg", size: 10, sha256: "1".repeat(64), userId: 人们.sales.id } })).id;
    const 旧 = await raw.entRecordingStar.create({ data: { attachmentId: 录音, followUpId: fid, nominatorId: 人们.other.id, status: "撤销", createdAt: new Date(1_000_000_000_000) } });
    const 新 = await raw.entRecordingStar.create({ data: { attachmentId: 另录音, followUpId: fid, nominatorId: 人们.other.id, createdAt: new Date(1_100_000_000_000) } });
    await raw.entRecordingStar.update({ where: { id: 新.id }, data: { updatedAt: new Date(1_200_000_000_000) } });
    expect((await 提名(人们.other, org, 录音, "再来", 可见)).ok).toBe(true);
    const 行 = await 作为("director", () => 查待确认(人们.director, org, 可见));
    expect(行.map((x) => x.id)).toEqual([旧.id, 新.id]);
    expect(new Date(行[0].提名于).getTime()).toBeGreaterThan(1_200_000_000_000);
    expect(行[1].提名于).toBe(new Date(1_200_000_000_000).toISOString());
  });
});
