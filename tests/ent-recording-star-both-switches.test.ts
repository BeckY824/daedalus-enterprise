/**
 * 话术库（65）+ 录音加精两个开关一起开（12-14 同一天打开，1212A 第 3 列）：
 *  销售不在话术库可见范围时，仍能提名自己看得到的录音、看得到「待确认 / 已加精」，但进不了话术库页、左栏没有入口、提示语不叫他去话术库看；
 *  销售管理 / 总管理 / 系统管理员能确认，确认后进话术库；教练按现有规则（范围没设，不能确认）；只读管理员不能确认。
 * 时刻用注入的固定 Date；可见判定注入桩（真实判定在 api/attachments/access.ts，另有用例）。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { defaultClient as raw } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 清能力缓存 } from "@/lib/capability-store";
import { 注入授权读取, 新功能开着, 能力表 } from "@/lib/capability";
import { 注入能力载入器, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 读组织于 } from "@/lib/enterprise/org";
import { 查话术 } from "@/packs/coach/lib/script-lib";
import { 能进话术库 } from "@/packs/coach/lib/script-roles";
import {
  存确认设置, 提名, 撤销提名, 驳回提名, 确认提名, 读按钮状态, 能进待确认,
} from "@/packs/coach/lib/recording-star";

type 人 = { id: string; role: string; name: string };
const 人们: Record<string, 人> = {};
let 还原: (() => void) | null = null;
const 固定时刻 = new Date(1_000_000_000_000);
let 录音: string;
let 能看 = true;
const 可见 = async () => 能看;
const 组织 = () => 读组织于(raw as never);
const 入 = { title: "开场先问用量", body: "先问月用量再报价，电话 13812345678 不要留", sceneId: null as string | null, bizLine: "内贸" as string | null };

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  清能力缓存();
  能看 = true;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  还原 = 注入授权读取(() => ({ 状态: "缺失", 原因: "无" }));
  for (const r of ["director", "sales_mgr", "sales", "coach", "admin", "other"] as const) {
    const bizRole = r === "other" ? "sales" : r;
    const u = await raw.user.create({ data: { email: `rs-${r}`, name: `名-${r}`, title: "", role: r === "director" || r === "admin" ? "ADMIN" : "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: u.id, bizRole } });
    人们[r] = { id: u.id, role: u.role, name: u.name };
  }
  await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: 人们.sales_mgr.id } });
  const c = await raw.customer.create({ data: { name: "测试客户甲", phone: "13700000000", salesOwnerId: 人们.sales.id, bizLine: "外贸" } });
  const f = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: c.id, ownerId: 人们.sales.id, occurredAt: 固定时刻 } });
  录音 = (await raw.attachment.create({ data: { followUpId: f.id, name: "通话13812345678.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 人们.sales.id } })).id;
});
afterEach(() => {
  还原?.();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 星 = () => raw.entRecordingStar.findUnique({ where: { attachmentId: 录音 } });
const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "..", p), "utf8");
const 还原们: (() => void)[] = [];
afterEach(() => { while (还原们.length) 还原们.pop()!(); 清能力缓存(); });
const 两个都开 = async () => {
  还原们.push(注入能力载入器(async () => new Map(Object.entries({ "script-library": "true", "recording-star": "true" }).map(([k, v]) => [`${能力键前缀}${k}`, v]))));
  清能力缓存();
  await 载入能力开关();
};

/** layout.tsx 左栏入口的同一个表达式（话术库入口 = 能进话术库 || 能进待确认） */
const 左栏有入口 = async (me: 人, org: Awaited<ReturnType<typeof 组织>>) => 新功能开着(能力表.话术库) && ((await 能进话术库(me, org)) || (await 能进待确认(me, org)));

describe("两个开关一起开：销售不在话术库名单", () => {
  beforeEach(async () => { await 两个都开(); });
  it("前提：销售不在话术库可见范围（默认名单 = 总管理、销售管理，系统管理员永远在）；教练、只读管理员、其他销售也不在", async () => {
    const org = await 组织();
    expect(await 能进话术库(人们.sales, org)).toBe(false);
    for (const k of ["coach", "admin", "other"]) expect(await 能进话术库(人们[k], org), k).toBe(false);
    for (const k of ["director", "sales_mgr"]) expect(await 能进话术库(人们[k], org), k).toBe(true);
  });
  it("销售：进不了话术库页（既不能进库、也不是确认人）、左栏没有入口", async () => {
    const org = await 组织();
    expect(await 能进待确认(人们.sales, org)).toBe(false);
    expect(await 左栏有入口(人们.sales, org)).toBe(false);
    // 页面规则（源码守）：进库 或 只待确认 才不 404；销售两样都不是
    const 页 = 读("src/app/(app)/script-library/page.tsx");
    expect(页).toMatch(/if \(!进库 && !只待确认\) return <NoScriptAccess \/>/);
    // 管理员 / 销售管理 / 总管理照常有入口
    for (const k of ["director", "sales_mgr"]) expect(await 左栏有入口(人们[k], org), k).toBe(true);
  });
  it("销售仍能提名自己看得到的录音，提名后看得到「待确认」；看不到的录音不能提名", async () => {
    const org = await 组织();
    const 前 = await 读按钮状态(人们.sales, org, 录音, 可见);
    expect(前).toMatchObject({ 状态: null, 能提名: true });
    const r = await 提名(人们.sales, org, 录音, "开场好", 可见);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    expect(await 读按钮状态(人们.sales, org, 录音, 可见)).toMatchObject({ 状态: "待确认", 能提名: false, 能撤销: true });
    expect((await raw.entRecordingStar.count())).toBe(1);
    // 看不到录音的人：不出按钮（null），也不能提名
    能看 = false;
    expect(await 读按钮状态(人们.other, org, 录音, 可见)).toBeNull();
    expect((await 提名(人们.other, org, 录音, "", 可见)).ok).toBe(false);
  });
  it("提示语不叫销售去话术库看：重复提名 / 已加精后再提名的报错、提名弹窗和成功提示都不出现「话术库」", async () => {
    const org = await 组织();
    await 提名(人们.sales, org, 录音, "", 可见);
    const 重 = await 提名(人们.sales, org, 录音, "", 可见);
    expect(重.ok).toBe(false);
    expect(JSON.stringify(重)).not.toContain("话术库");
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(true);
    const 再 = await 提名(人们.sales, org, 录音, "", 可见);
    expect(再.ok).toBe(false);
    expect(JSON.stringify(再)).not.toContain("话术库");
    // 按钮组件里用户看得到的字（去掉注释行）不含「话术库」
    const 按钮 = 读("src/packs/coach/ui/components/RecordingStarButton.tsx").split("\n").filter((l) => !/^\s*(\/\*\*|\*|\/\/)/.test(l)).join("\n");
    expect(按钮).not.toContain("话术库");
  });
  it("确认后销售看得到「已加精」，话术进了话术库（名单里的人查得到），销售本人仍进不去", async () => {
    const org = await 组织();
    await 提名(人们.sales, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(true);
    expect(await 读按钮状态(人们.sales, org, 录音, 可见)).toMatchObject({ 状态: "已确认", 能提名: false, 能撤销: false });
    const 话 = await 查话术({});
    expect(话).toHaveLength(1);
    expect(话[0]).toMatchObject({ 来源: "录音", 来源录音: 录音 });
    expect(await 能进话术库(人们.sales, org)).toBe(false);
  });
});

describe("两个开关一起开：谁能确认", () => {
  beforeEach(async () => { await 两个都开(); });
  it("销售管理（负责人的直属上级）、总管理、系统管理员各自能确认并进话术库；每人一条提名各确认一次", async () => {
    const org = await 组织();
    for (const k of ["sales_mgr", "director"] as const) {
      await raw.entRecordingStar.deleteMany({});
      await raw.entScript.deleteMany({});
      await 提名(人们.sales, org, 录音, "", 可见);
      const id = (await 星())!.id;
      expect(await 能进待确认(人们[k], org), `${k} 进待确认`).toBe(true);
      const r = await 确认提名(人们[k], org, id, 入, 固定时刻, 可见);
      expect(r.ok, `${k} ${JSON.stringify(r)}`).toBe(true);
      expect(await raw.entScript.count(), k).toBe(1);
      expect(await 星(), k).toMatchObject({ status: "已确认", decidedById: 人们[k].id });
    }
  });
  it("系统管理员 = 无条线的总管理：确认成；条线总管理只管本线（别线的录音不能确认）", async () => {
    await raw.entMember.update({ where: { userId: 人们.director.id }, data: { line: "内贸" } });
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { line: "外贸" } });
    const org = await 组织();
    await 提名(人们.sales, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    await raw.entMember.update({ where: { userId: 人们.director.id }, data: { line: null } });
    expect((await 确认提名(人们.director, await 组织(), id, 入, 固定时刻, 可见)).ok).toBe(true);
  });
  it("教练按现有规则：范围没设，勾了也不能确认（T-0442 起能进待确认页，只看自己提名的）；只读管理员不能确认、不进话术库", async () => {
    const org = await 组织();
    await 提名(人们.sales, org, 录音, "", 可见);
    const id = (await 星())!.id;
    await 存确认设置(人们.director, org, { 角色: ["销售管理", "总管理", "销售教练", "系统管理员"] });
    for (const k of ["coach", "admin", "sales", "other"]) {
      expect((await 确认提名(人们[k], org, id, 入, 固定时刻, 可见)).ok, `${k} 不能确认`).toBe(false);
      expect(await 能进待确认(人们[k], org), `${k} 进不进待确认`).toBe(k === "coach");
    }
    expect(await 能进话术库(人们.admin, org)).toBe(false);
    expect(await raw.entScript.count()).toBe(0);
    expect(await 星()).toMatchObject({ status: "待确认" });
  });
  it("只读管理员 / 教练 / 销售也不能驳回；提名人本人能撤销自己的提名", async () => {
    const org = await 组织();
    await 提名(人们.sales, org, 录音, "", 可见);
    const id = (await 星())!.id;
    for (const k of ["coach", "admin", "sales", "other"]) expect((await 驳回提名(人们[k], org, id, "x", 固定时刻, 可见)).ok, k).toBe(false);
    expect((await 撤销提名(人们.sales, org, id)).ok).toBe(true);
  });
});
