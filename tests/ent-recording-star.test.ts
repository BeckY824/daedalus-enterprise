/**
 * 录音加精（6.3 第三块）：提名 / 确认 / 驳回 / 撤销、确认人判定（勾选角色 + 带这条录音的负责人）、确认人设置变更、可见（注入）、开关两态（源码守）。
 * 不依赖日期：时刻用注入的固定 Date；可见判定注入桩（真实判定在 api/attachments/access.ts，另有用例）。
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
import { 注入授权读取, 现状放行新增, 能力表 } from "@/lib/capability";
import { 注入能力载入器, 载入能力开关, 能力键前缀 } from "@/lib/capability-store";
import { 读组织于 } from "@/lib/enterprise/org";
import { 查话术, 删话术 } from "@/packs/coach/lib/script-lib";
import { 能改话术 } from "@/packs/coach/lib/script-perm";
import {
  录音加精开着, 下级闭包, 我的确认角色, 读确认设置, 存确认设置, 提名, 撤销提名, 驳回提名, 确认提名, 读按钮状态, 查待确认, 默认确认角色, 默认业务线, 是确认人, 能进待确认,
} from "@/packs/coach/lib/recording-star";

type 人 = { id: string; role: string; name: string };
const 人们: Record<string, 人> = {};
let 还原: (() => void) | null = null;
const 固定时刻 = new Date(1_000_000_000_000);
let 录音: string;
let 跟进: string;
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
  跟进 = f.id;
  录音 = (await raw.attachment.create({ data: { followUpId: f.id, name: "通话13812345678.mp3", mime: "audio/mpeg", size: 10, sha256: "0".repeat(64), userId: 人们.sales.id } })).id;
});
afterEach(() => {
  还原?.();
  vi.unstubAllEnvs();
  忘掉企业版范围();
});

const 星 = () => raw.entRecordingStar.findUnique({ where: { attachmentId: 录音 } });

describe("提名", () => {
  it("除只读管理员、财务外都能提名（销售、教练、别的同事），理由里的号码打码；同一录音不能重复提名", async () => {
    const org = await 组织();
    const r1 = await 提名(人们.coach, org, 录音, "讲得好 13812345678", 可见);
    expect(r1.ok).toBe(true);
    expect((await 星())?.note).not.toContain("13812345678");
    const r2 = await 提名(人们.sales, org, 录音, "", 可见);
    expect(r2).toMatchObject({ ok: false });
    expect(await raw.entRecordingStar.count()).toBe(1);
  });
  it("不是沟通录音（图片 / 没挂沟通）和看不到的人不能提名", async () => {
    const org = await 组织();
    const 图 = await raw.attachment.create({ data: { followUpId: 跟进, name: "a.png", mime: "image/png", size: 1, sha256: "0".repeat(64) } });
    expect((await 提名(人们.sales, org, 图.id, "", 可见)).ok).toBe(false);
    const 无 = await raw.attachment.create({ data: { name: "b.mp3", mime: "audio/mpeg", size: 1, sha256: "0".repeat(64) } });
    expect((await 提名(人们.sales, org, 无.id, "", 可见)).ok).toBe(false);
    能看 = false;
    expect((await 提名(人们.other, org, 录音, "", 可见)).ok).toBe(false);
    expect(await raw.entRecordingStar.count()).toBe(0);
  });
  it("撤销：提名人或系统管理员；撤销后可以再提名（同一行，旧票清掉）；他人不行", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 撤销提名(人们.sales, org, id)).ok).toBe(false);
    expect((await 撤销提名(人们.other, org, id)).ok).toBe(true);
    expect((await 星())?.status).toBe("撤销");
    expect((await 撤销提名(人们.other, org, id)).ok).toBe(false);
    expect((await 提名(人们.sales, org, 录音, "再来", 可见)).ok).toBe(true);
    expect(await raw.entRecordingStar.count()).toBe(1);
    expect(await 星()).toMatchObject({ status: "待确认", nominatorId: 人们.sales.id });
  });
});

describe("确认（一位确认就算）", () => {
  it("默认确认人：销售管理（负责人的直属上级）、总管理、系统管理员；其他人、教练不能确认", async () => {
    const org = await 组织();
    expect((await 读确认设置()).角色).toEqual([...默认确认角色]);
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    for (const k of ["other", "sales", "coach", "admin"]) expect((await 确认提名(人们[k], org, id, 入, 固定时刻, 可见)).ok, k).toBe(false);
    expect(await raw.entScript.count()).toBe(0);
  });
  it("销售管理确认：生成话术，来源 = 录音、号码打码、业务线按所选；已确认后不能再提名 / 确认", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const r = await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见);
    expect(r).toMatchObject({ ok: true });
    const 话 = (await 查话术({}))[0];
    expect(话).toMatchObject({ title: "开场先问用量", bizLine: "内贸", 来源: "录音", 来源录音: 录音 });
    expect(话.body).not.toContain("13812345678");
    expect(await 星()).toMatchObject({ status: "已确认", decidedById: 人们.sales_mgr.id });
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 提名(人们.sales, org, 录音, "", 可见)).ok).toBe(false);
    expect(await raw.entScript.count()).toBe(1);
  });
  it("内贸销售管理确认外贸客户的录音：外贸 / 通用 / 内贸三类都成且留痕；不填仍拒；没资格的仍拒；入库后改外贸话术仍拒（E-1205 二.1）", async () => {
    await raw.entMember.update({ where: { userId: 人们.sales_mgr.id }, data: { line: "内贸" } });
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, { ...入, bizLine: null }, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.sales, org, id, { ...入, bizLine: "外贸" }, 固定时刻, 可见)).ok).toBe(false); // 没资格
    expect(await raw.entScript.count()).toBe(0);
    expect((await 确认提名(人们.sales_mgr, org, id, { ...入, bizLine: "外贸" }, 固定时刻, 可见)).ok).toBe(true);
    const 话 = (await 查话术({}))[0];
    expect(话.bizLine).toBe("外贸");
    // 入库后改 / 删越线仍拒（话术库口径不动）
    expect(能改话术(人们.sales_mgr, org, { createdById: 人们.sales_mgr.id, bizLine: "外贸" })).toBe(false);
    // 通用、内贸两类各在另一条录音上也成
    for (const [i, 线] of (["通用", "内贸"] as const).entries()) {
      const f2 = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: (await raw.customer.findFirst())!.id, ownerId: 人们.sales.id, occurredAt: 固定时刻 } });
      const a2 = await raw.attachment.create({ data: { followUpId: f2.id, name: `二${i}.mp3`, mime: "audio/mpeg", size: 10, sha256: String(i + 2).repeat(64), userId: 人们.sales.id } });
      await 提名(人们.other, org, a2.id, "", 可见);
      const s2 = (await raw.entRecordingStar.findUnique({ where: { attachmentId: a2.id } }))!.id;
      expect((await 确认提名(人们.sales_mgr, org, s2, { ...入, bizLine: 线 }, 固定时刻, 可见)).ok, 线).toBe(true);
    }
    const 审 = await raw.auditLog.findMany({ where: { entity: "EntScript", summary: { contains: "业务线 外贸 → " } } });
    expect(审.length).toBe(2); // 通用、内贸两条和客户线（外贸）不同才留痕；外贸那条与默认相同不留
  });
  it("业务线默认取客户的（外贸），确认人可改任一类；和默认不同才留痕", async () => {
    const org = await 组织();
    expect(await 默认业务线(跟进)).toBe("外贸");
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.director, org, id, { ...入, bizLine: null }, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.director, org, id, { ...入, bizLine: "乱写" }, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.director, org, id, { ...入, bizLine: "通用" }, 固定时刻, 可见)).ok).toBe(true);
    const 审 = await raw.auditLog.findMany({ where: { entity: "EntScript", summary: { contains: "业务线 外贸 → 通用" } } });
    expect(审.length).toBe(1);
  });
  it("标题 / 正文为空不入库、票也不记；看不到录音的确认人不能确认", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, { ...入, title: "" }, 固定时刻, 可见)).ok).toBe(false);
    expect(await raw.entRecordingStarVote.count()).toBe(0);
    能看 = false;
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 查待确认(人们.sales_mgr, org, 可见)).length).toBe(0);
    能看 = true;
    expect((await 查待确认(人们.sales_mgr, org, 可见)).length).toBe(1);
    expect((await 查待确认(人们.other, org, 可见)).length).toBe(1); // 提名人自己能看到
    expect((await 查待确认(人们.sales, org, 可见)).length).toBe(0); // 不是确认人也不是提名人
  });
});

describe("驳回", () => {
  it("确认人驳回一票即止，理由打码；驳回后不能再确认也不能重提；非确认人不能驳回", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 驳回提名(人们.sales, org, id, "", 固定时刻, 可见)).ok).toBe(false);
    expect((await 驳回提名(人们.sales_mgr, org, id, "太水 13812345678", 固定时刻, 可见)).ok).toBe(true);
    expect(await 星()).toMatchObject({ status: "驳回", decidedById: 人们.sales_mgr.id });
    expect((await 星())?.rejectNote).not.toContain("13812345678");
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 提名(人们.other, org, 录音, "", 可见)).ok).toBe(false);
    expect((await 读按钮状态(人们.other, org, 录音, 可见))?.状态).toBe("驳回");
  });
});

describe("能否确认 = 勾选的角色 AND 带这条录音的负责人（E-1210）", () => {
  const 设角色 = async (角色: string[]) => {
    await raw.setting.upsert({ where: { key: "coach.star.confirmers" }, create: { key: "coach.star.confirmers", value: JSON.stringify(角色) }, update: { value: JSON.stringify(角色) } });
    invalidateSettingsCache();
  };
  it("销售管理只能确认自己下属的录音；别人的销售管理不行", async () => {
    const 他 = await raw.user.create({ data: { email: "rs-mgr2", name: "名-mgr2", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 他.id, bizRole: "sales_mgr" } });
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名({ id: 他.id, role: "SALES", name: 他.name }, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    const r = await 确认提名(人们.sales_mgr, org, id, { ...入, bizLine: "通用" }, 固定时刻, 可见);
    expect(r.ok, JSON.stringify(r)).toBe(true);
  });
  it("销售管理的范围 = 全部下级（E-1222，不分虚线实线、不按线）：实线二级、虚线、虚线的虚线、实线的虚线、别线下级、三级链能确认；范围外不能，列表看不到", async () => {
    const 造 = async (k: string, 设: object) => {
      const u = await raw.user.create({ data: { email: `rs-x-${k}`, name: `名-x-${k}`, title: "", role: "SALES", password: "x" } });
      await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", ...设 } });
      return u.id;
    };
    const m = 人们.sales_mgr.id;
    await raw.entMember.update({ where: { userId: m }, data: { line: "内贸" } });
    const 二级 = await 造("l2", { managerId: 人们.sales.id, line: "内贸" });
    const 别线 = await 造("other-line", { managerId: m, line: "外贸" }); // E-1222 不按线：别线的下级也算
    const 虚 = await 造("dotted", { dottedManagerId: m, line: "外贸" });
    const 虚的下属 = await 造("dotted-sub", { managerId: 虚, line: "外贸" });
    const 虚虚 = await 造("dotted-dotted", { dottedManagerId: 虚, line: "内贸" });
    const 实虚 = await 造("real-dotted", { dottedManagerId: 二级, line: "内贸" });
    const 三级 = await 造("l3", { managerId: 二级, line: "内贸" });
    const 范围外 = await 造("outside", { line: "内贸" });
    const org = await 组织();
    const 选 = ["销售管理"] as const;
    for (const [名, id, 期望] of [["实线二级", 二级, true], ["虚线下属", 虚, true], ["虚线下属的实线下属", 虚的下属, true], ["别线", 别线, true], ["虚线的虚线", 虚虚, true], ["实线的虚线", 实虚, true], ["三级链", 三级, true], ["范围外", 范围外, false]] as const) {
      expect(我的确认角色(人们.sales_mgr, org, id, 选).length > 0, 名).toBe(期望);
    }
    // 环路不死循环：虚线 ↔ 实线互相指也只转一圈
    await raw.entMember.update({ where: { userId: m }, data: { dottedManagerId: 三级 } });
    const 环 = 下级闭包(await 组织(), m);
    expect(环.has(三级) && !环.has(m)).toBe(true);
    await raw.entMember.update({ where: { userId: m }, data: { dottedManagerId: null } });
    // 没填直属上级的负责人：不按部门往上找，销售管理不能确认；总管理 / 系统管理员各按范围
    const 部 = await raw.entDept.create({ data: { name: "甲部" } });
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: null, deptId: 部.id } });
    await raw.entMember.update({ where: { userId: m }, data: { deptId: 部.id } });
    const org2 = await 组织();
    const 全 = ["销售管理", "总管理", "系统管理员"] as const;
    expect(我的确认角色(人们.sales_mgr, org2, 人们.sales.id, 全)).toEqual([]);
    expect(我的确认角色(人们.director, org2, 人们.sales.id, 全)).toContain("总管理");
    expect(我的确认角色(人们.director, org2, 人们.sales.id, 全)).toContain("系统管理员"); // 账号 ADMIN = 系统管理员
    // 范围外的录音：待确认列表看不到、确认被拒
    const 外录 = await raw.followUp.create({ data: { type: "PHONE", title: "", content: "x", customerId: (await raw.customer.findFirst())!.id, ownerId: 范围外, occurredAt: 固定时刻 } });
    const 外音 = (await raw.attachment.create({ data: { followUpId: 外录.id, name: "外.mp3", mime: "audio/mpeg", size: 10, sha256: "1".repeat(64), userId: 范围外 } })).id;
    await 提名(人们.other, org2, 外音, "", 可见);
    const sid = (await raw.entRecordingStar.findUnique({ where: { attachmentId: 外音 } }))!.id;
    expect((await 查待确认(人们.sales_mgr, org2, 可见)).length).toBe(0);
    expect((await 确认提名(人们.sales_mgr, org2, sid, { ...入, bizLine: "通用" }, 固定时刻, 可见)).ok).toBe(false);
  });
  it("条线总管理只管本线的人：外线负责人的录音不能确认；无条线的总管理 / 系统管理员全覆盖", async () => {
    await 设角色(["总管理"]);
    await raw.entMember.update({ where: { userId: 人们.director.id }, data: { line: "内贸" } });
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { line: "外贸" } });
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    await raw.entMember.update({ where: { userId: 人们.director.id }, data: { line: null } });
    expect((await 确认提名(人们.director, await 组织(), id, 入, 固定时刻, 可见)).ok).toBe(true);
  });
  it("条线总管理：实线下属虚线带的别线人只给看、不能确认（看范围放宽到混合链，确认仍按写范围）；自己的虚线下属照旧能确认", async () => {
    const 造 = async (k: string, 设: object) => {
      const u = await raw.user.create({ data: { email: `rs-d-${k}`, name: `名-d-${k}`, title: "", role: "SALES", password: "x" } });
      await raw.entMember.create({ data: { userId: u.id, bizRole: "sales", ...设 } });
      return u.id;
    };
    const d = 人们.director.id;
    await raw.entMember.update({ where: { userId: d }, data: { line: "内贸" } });
    const 甲 = await 造("a", { managerId: d, line: "内贸" });
    const 乙 = await 造("b", { dottedManagerId: 甲, line: "外贸" });
    const 丙 = await 造("c", { dottedManagerId: d, line: "外贸" });
    const org = await 组织();
    expect(我的确认角色(人们.director, org, 甲, ["总管理"])).toEqual(["总管理"]);
    expect(我的确认角色(人们.director, org, 丙, ["总管理"])).toEqual(["总管理"]);
    expect(我的确认角色(人们.director, org, 乙, ["总管理"])).toEqual([]);
  });
  it("教练：待教练范围设置做好之前不覆盖任何人，勾了也不能确认", async () => {
    await 设角色(["销售教练"]);
    const org = await 组织();
    expect(我的确认角色(人们.coach, org, 人们.sales.id, ["销售教练"])).toEqual([]);
    await 提名(人们.other, org, 录音, "", 可见);
    expect((await 确认提名(人们.coach, org, (await 星())!.id, 入, 固定时刻, 可见)).ok).toBe(false);
  });
  it("设置里没勾的角色不能确认；老值「主管」读成「销售管理」", async () => {
    await 设角色(["主管"]);
    expect((await 读确认设置()).角色).toEqual(["销售管理"]);
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
  });
});

describe("确认人设置变更", () => {
  it("只有系统管理员能改；至少选一类、改了留审计、没变不留；改后销售管理能确认、教练勾了也不能（范围没设）", async () => {
    const org = await 组织();
    expect((await 存确认设置(人们.sales, org, { 角色: ["销售教练"] })).ok).toBe(false);
    expect((await 存确认设置(人们.director, org, { 角色: [] })).ok).toBe(false);
    expect((await 存确认设置(人们.director, org, { 角色: ["销售教练"] })).ok).toBe(true);
    expect((await 存确认设置(人们.director, org, { 角色: ["销售教练"] })).ok).toBe(true); // 没变
    expect(await raw.auditLog.count({ where: { entity: "Setting", entityId: "coach.star.confirmers" } })).toBe(1);
    invalidateSettingsCache();
    expect((await 读确认设置()).角色).toEqual(["销售教练"]);
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.coach, org, id, 入, 固定时刻, 可见)).ok).toBe(false); // 教练范围设置没做，勾了也不覆盖任何人
    await 存确认设置(人们.director, org, { 角色: ["销售管理", "系统管理员"] });
    invalidateSettingsCache();
    expect((await 确认提名(人们.sales_mgr, org, id, { ...入, bizLine: "通用" }, 固定时刻, 可见)).ok).toBe(true);
  });
});

describe("开关两态与入口（源码守）", () => {
  const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "../src", p), "utf8");
  it("每个动作先过 门（开关 + 视图），写动作 门(true)；读动作关着回 null / 空", () => {
    const 动作 = 读("packs/coach/ui/script-library/star-actions.ts");
    expect(动作).toMatch(/if \(!录音加精开着\(\)\) return \{ ok: false, 错: 没开话 \}/);
    expect((动作.match(/await 门\(true\)/g) ?? []).length).toBe(5);
    expect((动作.match(/await 门\(false\)/g) ?? []).length).toBe(3);
  });
  it("入口：录音旁按钮挂在 FollowAttachments 的音频行；话术库页有待确认页签；设置页有确认人卡", () => {
    expect(读("components/FollowAttachments.tsx")).toContain("<RecordingStarButton key={a.id} attachmentId={a.id}>");
    expect(读("app/(app)/script-library/page.tsx")).toContain('sp.tab === "pending"');
    expect(读("app/(app)/settings/SettingsView.tsx")).toContain("<设置卡口.RecordingStarCard />");
  });
  it("来源录音可见：页面按附件同一判定（认附件父记录），看不到只给文字", () => {
    expect(读("app/(app)/script-library/page.tsx")).toContain("认附件父记录(a, false)");
    expect(读("packs/coach/ui/script-library/ScriptLibraryView.tsx")).toContain("slib-source-hidden");
  });
});

describe("事务与并发（12-11 审查）", () => {
  it("确认事务回滚：话术建好后抢状态失败 = 话术、票、状态一并回滚（用「场景停用」让建话术失败，票也不留）", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const 场景 = await raw.entScriptScene.create({ data: { name: "停用的", sortOrder: 9, disabledAt: 固定时刻 } });
    const r = await 确认提名(人们.director, org, id, { ...入, sceneId: 场景.id }, 固定时刻, 可见);
    expect(r.ok).toBe(false);
    expect(await raw.entRecordingStarVote.count()).toBe(0);
    expect(await raw.entScript.count()).toBe(0);
    expect((await 星())?.status).toBe("待确认");
  });
  it("确认事务：状态在事务外被抢先改掉（驳回）= 不留话术、不留票", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const 可见钩: typeof 可见 = async () => { await raw.entRecordingStar.update({ where: { id }, data: { status: "驳回" } }); return true; };
    const r = await 确认提名(人们.director, org, id, 入, 固定时刻, 可见钩);
    expect(r.ok).toBe(false);
    expect(await raw.entScript.count()).toBe(0);
    expect(await raw.entRecordingStarVote.count()).toBe(0);
  });
  it("撤销后重新提名在一个事务里：状态改回待确认和清旧票一起成功；状态不是撤销时旧票不动", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    await raw.entRecordingStarVote.create({ data: { starId: id, userId: 人们.director.id, roles: "总管理" } });
    await 撤销提名(人们.other, org, id);
    expect((await 提名(人们.sales, org, 录音, "", 可见)).ok).toBe(true);
    expect((await 星())).toMatchObject({ status: "待确认", nominatorId: 人们.sales.id });
    expect(await raw.entRecordingStarVote.count()).toBe(0);
  });
  it("并发：两位确认人同时点，条件更新保证只成一笔、只写一条话术", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const 们 = await Promise.all([
      确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见),
      确认提名(人们.director, org, id, 入, 固定时刻, 可见),
    ]);
    expect(们.filter((r) => r.ok).length).toBe(1);
    expect(await raw.entScript.count()).toBe(1);
    expect((await 星())?.status).toBe("已确认");
    expect(await raw.entRecordingStarVote.count()).toBe(1);
  });
});

describe("录音加精开关两态（独立能力 recording-star，话术库也要开）", () => {
  const 还原们: (() => void)[] = [];
  afterEach(() => { while (还原们.length) 还原们.pop()!(); 清能力缓存(); });
  const 设开关 = async (m: Record<string, string>) => {
    还原们.push(注入能力载入器(async () => new Map(Object.entries(m).map(([k, v]) => [`${能力键前缀}${k}`, v]))));
    清能力缓存();
    await 载入能力开关();
  };
  it("现状放行新增里有它；都没设 = 关；只开话术库 = 关；只开录音加精 = 关；两个都开 = 开", async () => {
    expect(现状放行新增).toContain(能力表.录音加精);
    await 设开关({});
    expect(录音加精开着()).toBe(false);
    await 设开关({ "script-library": "true" });
    expect(录音加精开着()).toBe(false);
    await 设开关({ "recording-star": "true" });
    expect(录音加精开着()).toBe(false);
    await 设开关({ "script-library": "true", "recording-star": "true" });
    expect(录音加精开着()).toBe(true);
    await 设开关({ "script-library": "false", "recording-star": "true" });
    expect(录音加精开着()).toBe(false);
  });
});

describe("待确认入口 = 勾选的确认类别里真能确认的人（1212A-65b）", () => {
  const 还原们: (() => void)[] = [];
  afterEach(() => { while (还原们.length) 还原们.pop()!(); 清能力缓存(); });
  const 设开关 = async (m: Record<string, string>) => {
    还原们.push(注入能力载入器(async () => new Map(Object.entries(m).map(([k, v]) => [`${能力键前缀}${k}`, v]))));
    清能力缓存();
    await 载入能力开关();
  };
  it("是确认人：销售管理要有下级、总管理、系统管理员；没下级的销售管理、教练、销售、没勾的类别都不算", async () => {
    const org = await 组织();
    const 全 = ["销售管理", "总管理", "销售教练", "系统管理员"] as const;
    expect(是确认人(人们.sales_mgr, org, 全)).toBe(true); // sales 的直属上级
    expect(是确认人(人们.director, org, 全)).toBe(true);
    expect(是确认人(人们.coach, org, 全)).toBe(false); // 教练范围没设，勾了也不能确认
    expect(是确认人(人们.sales, org, 全)).toBe(false);
    expect(是确认人(人们.other, org, 全)).toBe(false);
    expect(是确认人(人们.sales_mgr, org, ["总管理", "系统管理员"])).toBe(false); // 没勾销售管理
    expect(是确认人(人们.director, org, ["销售管理"])).toBe(false);
    const 空 = await raw.user.create({ data: { email: "rs-mgr0", name: "名-mgr0", title: "", role: "SALES", password: "x" } });
    await raw.entMember.create({ data: { userId: 空.id, bizRole: "sales_mgr" } });
    expect(是确认人({ id: 空.id, role: "SALES" }, org, 全)).toBe(false); // 没下级 = 带不到任何录音
    expect(是确认人(人们.sales_mgr, null, 全)).toBe(false);
  });
  it("能进待确认：加精两个开关都开才算；读设置里勾的类别", async () => {
    const org = await 组织();
    await 设开关({ "script-library": "true" });
    expect(await 能进待确认(人们.sales_mgr, org)).toBe(false);
    await 设开关({ "script-library": "true", "recording-star": "true" });
    expect(await 能进待确认(人们.sales_mgr, org)).toBe(true);
    expect(await 能进待确认(人们.sales, org)).toBe(false);
    await raw.setting.upsert({ where: { key: "coach.star.confirmers" }, create: { key: "coach.star.confirmers", value: JSON.stringify(["总管理"]) }, update: { value: JSON.stringify(["总管理"]) } });
    invalidateSettingsCache();
    expect(await 能进待确认(人们.sales_mgr, org)).toBe(false);
    expect(await 能进待确认(人们.director, org)).toBe(true);
  });
  it("页面与左栏：只靠待确认进来的人只出待确认、不出「话术」页签；入口放行他们", () => {
    const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "../src", p), "utf8");
    const 页 = 读("app/(app)/script-library/page.tsx");
    expect(页).toMatch(/const 只待确认 = !进库 && \(await 能进待确认\(me, org\)\)/);
    expect(页).toMatch(/if \(!进库 && !只待确认 && !打法页\) return <NoScriptAccess \/>/);
    // 页签只在能进的不止一处时才出；只靠待确认进来的人只有这一处，不出
    expect(页).toMatch(/const 页签 = [^\n]*\(\[进库, 有待确认, 打法页\]\.filter\(Boolean\)\.length > 1 \? <StarTabs/);
    expect(页).toMatch(/\{页签\("pending"\)\}<StarPending/);
    expect(读("app/(app)/layout.tsx")).toMatch(/\(await 外壳口\.能进话术库\(user[^)]*\)[^)]*\)\) \|\| \(await 外壳口\.能进待确认\(user/);
  });
  it("撤销提名放到录音旁：按钮状态带提名 id 与能撤销；提名人能撤、旁人不能；重复提名的提示不再指向话术库", async () => {
    const org = await 组织();
    expect((await 提名(人们.other, org, 录音, "", 可见)).ok).toBe(true);
    const 我 = await 读按钮状态(人们.other, org, 录音, 可见);
    expect(我).toMatchObject({ 状态: "待确认", 能撤销: true, 星id: (await 星())!.id });
    expect((await 读按钮状态(人们.coach, org, 录音, 可见))?.能撤销).toBe(false);
    const 重 = await 提名(人们.other, org, 录音, "", 可见);
    expect(重).toMatchObject({ ok: false });
    expect(JSON.stringify(重)).not.toContain("话术库");
    const 按钮 = fs.readFileSync(path.resolve(__dirname, "../src/packs/coach/ui/components/RecordingStarButton.tsx"), "utf8");
    expect(按钮).toContain("撤销录音提名");
    expect(按钮).toContain('data-testid="star-withdraw-inline"');
  });
});

describe("加精后话术被删 / 只读角色不摆按钮（1213A 小改包 6）", () => {
  it("已加精后话术被删：状态回到没提名、能再提名；再确认出新话术；驳回的仍不能再提名", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const r = await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见);
    expect(r.ok).toBe(true);
    expect((await 读按钮状态(人们.other, org, 录音, 可见))).toMatchObject({ 状态: "已确认", 能提名: false });
    await 删话术((r as { scriptId: string }).scriptId, 固定时刻);
    expect((await 读按钮状态(人们.other, org, 录音, 可见))).toMatchObject({ 状态: null, 能提名: true });
    expect((await 提名(人们.other, org, 录音, "再来", 可见)).ok).toBe(true);
    expect(await 星()).toMatchObject({ status: "待确认", scriptId: null, id });
    expect(await raw.entRecordingStarVote.count()).toBe(0);
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(true);
    expect((await 读按钮状态(人们.other, org, 录音, 可见))?.状态).toBe("已确认");
    // 驳回的规则不动
    await raw.entRecordingStar.update({ where: { id }, data: { status: "驳回" } });
    expect((await 提名(人们.other, org, 录音, "", 可见)).ok).toBe(false);
  });
  it("只读管理员不摆提名按钮，教练和销售照旧", async () => {
    const org = await 组织();
    expect((await 读按钮状态(人们.admin, org, 录音, 可见))).toMatchObject({ 能提名: false });
    expect((await 读按钮状态(人们.coach, org, 录音, 可见))).toMatchObject({ 能提名: true });
    expect((await 读按钮状态(人们.sales, org, 录音, 可见))).toMatchObject({ 能提名: true });
  });
});
