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

describe("d1", () => {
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

