/**
 * 录音加精（6.3 第三块）：提名 / 确认 / 驳回 / 撤销、多确认人两种规则、确认人设置变更、可见（注入）、开关两态（源码守）。
 * 不依赖日期：时刻用注入的固定 Date；可见判定注入桩（真实判定在 api/attachments/access.ts，另有用例）。
 */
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
import { 查话术 } from "@/lib/enterprise/script-lib";
import {
  录音加精开着, 主管of, 读确认设置, 存确认设置, 提名, 撤销提名, 驳回提名, 确认提名, 读按钮状态, 查待确认, 默认确认角色, 默认业务线,
} from "@/lib/enterprise/recording-star";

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
  it("所有人都能提名（销售、教练、管理员、别的同事），理由里的号码打码；同一录音不能重复提名", async () => {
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

describe("确认（默认 任一位）", () => {
  it("默认确认人：主管（负责人的直属上级）、总管理、系统管理员；其他人、教练不能确认", async () => {
    const org = await 组织();
    expect((await 读确认设置()).角色).toEqual([...默认确认角色]);
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    for (const k of ["other", "sales", "coach", "admin"]) expect((await 确认提名(人们[k], org, id, 入, 固定时刻, 可见)).ok, k).toBe(false);
    expect(await raw.entScript.count()).toBe(0);
  });
  it("主管确认：生成话术，来源 = 录音、号码打码、业务线按所选；已确认后不能再提名 / 确认", async () => {
    const org = await 组织();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const r = await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见);
    expect(r).toMatchObject({ ok: true, 已入库: true });
    const 话 = (await 查话术({}))[0];
    expect(话).toMatchObject({ title: "开场先问用量", bizLine: "内贸", 来源: "录音", 来源录音: 录音 });
    expect(话.body).not.toContain("13812345678");
    expect(await 星()).toMatchObject({ status: "已确认", decidedById: 人们.sales_mgr.id });
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 提名(人们.sales, org, 录音, "", 可见)).ok).toBe(false);
    expect(await raw.entScript.count()).toBe(1);
  });
  it("确认人只看内贸线时，不能把话术放到外贸线；通用 / 自己的线可以", async () => {
    await raw.entMember.update({ where: { userId: 人们.sales_mgr.id }, data: { line: "内贸" } });
    const org2 = await 组织();
    await 提名(人们.other, org2, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org2, id, { ...入, bizLine: "外贸" }, 固定时刻, 可见)).ok).toBe(false);
    expect(await raw.entScript.count()).toBe(0);
    expect((await 确认提名(人们.sales_mgr, org2, id, { ...入, bizLine: "内贸" }, 固定时刻, 可见)).ok).toBe(true);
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

describe("多确认人两种规则", () => {
  it("每位：选中的每一类都要有人确认；不是最后一票的人只记票、不入库，最后一票写话术", async () => {
    const org = await 组织();
    expect((await 存确认设置(人们.sales_mgr, org, { 角色: ["主管", "总管理"], 规则: "每位" })).ok).toBe(false); // 销售管理不能改设置
    // admin = 管理员（只读，org-core 角色定义），不是系统管理员（无业务线的 director），改不了设置
    expect((await 存确认设置(人们.admin, org, { 角色: ["主管", "总管理"], 规则: "每位" })).ok).toBe(false);
    expect((await 存确认设置(人们.director, org, { 角色: ["主管", "总管理"], 规则: "每位" })).ok).toBe(true); // 没设业务线的总管理 = 系统管理员
    invalidateSettingsCache();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    const a = await 确认提名(人们.sales_mgr, org, id, { ...入, title: "", body: "" }, 固定时刻, 可见);
    expect(a).toMatchObject({ ok: true, 已入库: false });
    expect(await raw.entScript.count()).toBe(0);
    expect((await 星())?.status).toBe("待确认");
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(false); // 不能重复投
    const b = await 确认提名(人们.director, org, id, 入, 固定时刻, 可见);
    expect(b).toMatchObject({ ok: true, 已入库: true });
    expect(await raw.entScript.count()).toBe(1);
    expect(await raw.entRecordingStarVote.count()).toBe(2);
  });
  it("每位：负责人没有直属上级时不要求「主管」这一类", async () => {
    const org0 = await 组织();
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: null } });
    const org = await 组织();
    void org0;
    await raw.setting.create({ data: { key: "coach.star.confirmers", value: JSON.stringify(["主管", "总管理"]) } });
    await raw.setting.create({ data: { key: "coach.star.rule", value: JSON.stringify("每位") } });
    invalidateSettingsCache();
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect(await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).toMatchObject({ ok: true, 已入库: true });
  });
});

describe("确认人设置变更", () => {
  it("只有系统管理员能改；至少选一类、规则只认 任一 / 每位；改了留审计、没变不留；改后教练能确认、主管不能", async () => {
    const org = await 组织();
    expect((await 存确认设置(人们.sales, org, { 角色: ["销售教练"], 规则: "任一" })).ok).toBe(false);
    expect((await 存确认设置(人们.director, org, { 角色: [], 规则: "任一" })).ok).toBe(false);
    expect((await 存确认设置(人们.director, org, { 角色: ["销售教练"], 规则: "乱写" })).ok).toBe(false);
    expect((await 存确认设置(人们.director, org, { 角色: ["销售教练"], 规则: "任一" })).ok).toBe(true);
    expect((await 存确认设置(人们.director, org, { 角色: ["销售教练"], 规则: "任一" })).ok).toBe(true); // 没变
    expect(await raw.auditLog.count({ where: { entity: "Setting", entityId: "coach.star.confirmers" } })).toBe(1);
    invalidateSettingsCache();
    expect((await 读确认设置()).角色).toEqual(["销售教练"]);
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect((await 确认提名(人们.coach, org, id, 入, 固定时刻, 可见)).ok).toBe(true);
  });
});

describe("开关两态与入口（源码守）", () => {
  const 读 = (p: string) => fs.readFileSync(path.resolve(__dirname, "../src", p), "utf8");
  it("每个动作先过 门（开关 + 视图），写动作 门(true)；读动作关着回 null / 空", () => {
    const 动作 = 读("app/(app)/script-library/star-actions.ts");
    expect(动作).toMatch(/if \(!录音加精开着\(\)\) return \{ ok: false, 错: 没开话 \}/);
    expect((动作.match(/await 门\(true\)/g) ?? []).length).toBe(5);
    expect((动作.match(/await 门\(false\)/g) ?? []).length).toBe(3);
  });
  it("入口：录音旁按钮挂在 FollowAttachments 的音频行；话术库页有待确认页签；设置页有确认人卡", () => {
    expect(读("components/FollowAttachments.tsx")).toContain("<RecordingStarButton attachmentId={a.id} />");
    expect(读("app/(app)/script-library/page.tsx")).toContain('sp.tab === "pending"');
    expect(读("app/(app)/settings/SettingsView.tsx")).toContain("<RecordingStarCard />");
  });
  it("来源录音可见：页面按附件同一判定（认附件父记录），看不到只给文字", () => {
    expect(读("app/(app)/script-library/page.tsx")).toContain("认附件父记录(a, false)");
    expect(读("app/(app)/script-library/ScriptLibraryView.tsx")).toContain("slib-source-hidden");
  });
});

describe("事务与并发（12-11 审查）", () => {
  const 设规则 = async (角色: string[], 规则: string) => {
    await raw.setting.create({ data: { key: "coach.star.confirmers", value: JSON.stringify(角色) } });
    await raw.setting.create({ data: { key: "coach.star.rule", value: JSON.stringify(规则) } });
    invalidateSettingsCache();
  };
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
  it("「每位」两人同时投、各自都不是（投前看的）最后一票：凑齐后只写一条话术", async () => {
    const org = await 组织();
    await 设规则(["主管", "总管理"], "每位");
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    // 两人都带完整摘要同时点：先看都不是最后一票的并发，用同一个星行并发提交
    const 结果们 = await Promise.all([
      确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见),
      确认提名(人们.director, org, id, 入, 固定时刻, 可见),
    ]);
    expect(结果们.every((r) => r.ok || /刷新|已经/.test((r as { error: string }).error))).toBe(true);
    const 入库数 = 结果们.filter((r) => r.ok && r.已入库).length;
    expect(入库数).toBe(1);
    expect(await raw.entScript.count()).toBe(1);
    expect((await 星())?.status).toBe("已确认");
  });
  it("并发凑齐：不是最后一票的人（摘要空）后到，事务里重算发现自己凑齐 = 要求补摘要、票回滚；补了摘要才入库", async () => {
    const org = await 组织();
    await 设规则(["主管", "总管理"], "每位");
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    // 模拟「投前看没凑齐、事务内已被另一人凑齐前一票」：先在库里放主管那一票，再让总管理带空摘要提交（算进度会判他是最后一票 → 直接要摘要）
    await raw.entRecordingStarVote.create({ data: { starId: id, userId: 人们.sales_mgr.id, roles: "主管" } });
    const 空 = await 确认提名(人们.director, org, id, { ...入, title: "", body: "" }, 固定时刻, 可见);
    expect(空.ok).toBe(false);
    expect(await raw.entRecordingStarVote.count()).toBe(1);
    expect(await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).toMatchObject({ ok: true, 已入库: true });
    expect(await raw.entScript.count()).toBe(1);
  });
  it("主管为空兜底：只选「主管」、负责人没有直属上级 = 总管理能确认（挂靠审批同一兜底）；有直属上级仍是上级", async () => {
    const org1 = await 组织();
    expect(主管of(org1, 人们.sales.id)).toBe(人们.sales_mgr.id);
    await raw.entMember.update({ where: { userId: 人们.sales.id }, data: { managerId: null } });
    const org = await 组织();
    expect(主管of(org, 人们.sales.id)).toBe(人们.director.id);
    await 设规则(["主管"], "任一");
    await 提名(人们.other, org, 录音, "", 可见);
    const id = (await 星())!.id;
    expect((await 确认提名(人们.sales_mgr, org, id, 入, 固定时刻, 可见)).ok).toBe(false);
    expect(await 确认提名(人们.director, org, id, 入, 固定时刻, 可见)).toMatchObject({ ok: true, 已入库: true });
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
