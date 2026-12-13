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

