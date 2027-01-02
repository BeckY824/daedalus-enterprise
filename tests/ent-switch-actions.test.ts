/**
 * 设置开关 N4 / N5（11-23）：开关总览的两个读动作服务端各自判「能进设置」。
 *   - 条线总管理、销售管理（账号 ADMIN 也一样）、只读管理员、市场管理、销售、勾了「不管设置」的总管理：都 403，什么都不给
 *   - 系统管理员：开关现状 给齐 21 项的值（子开关在父开关关着时照实给）、持有上限先数、字段权限表改没改过
 *   - 读开关改动：每个开关最近一次真变了的那行（orgRules 相邻两行比），比不出写 { 比不出: true }，不挂人名和时间
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { 开关表 } from "@/lib/enterprise/switch-table";
import { resetDb } from "./reset";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 存通讯录凭据 } from "@/lib/enterprise-import/org-sync";
import { 开关现状, 读开关改动 } from "@/app/(app)/settings/switch-actions";
import { 改组织规则 } from "@/actions/project-rule-actions";
import { 设规则 } from "@/app/(app)/settings/org-actions";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { 仅记录用来源 } from "@/lib/project-core/system-created";
import { 持有数 } from "@/lib/biz-core/holding-cap";
import { 北京日 } from "./helpers/beijing-date";

let 系统: string, 不管设置: string;
const 别人们: string[] = [];
const 当 = (id: string, role = "SALES") => { mocks.user = { ...mocks.user, id, role, name: id === 系统 ? "系统管理员甲" : "别人" }; };

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
  别人们.length = 0;
  const 建人 = async (email: string, bizRole: string, extra: { line?: string; role?: string; noSettings?: boolean } = {}) => {
    const id = (await prisma.user.create({ data: { email, name: email, title: "", role: extra.role ?? "SALES", password: "x" } })).id;
    await prisma.entMember.create({ data: { userId: id, bizRole, line: extra.line ?? null, noSettings: extra.noSettings ?? false } });
    return id;
  };
  系统 = await 建人("sys", "director", { role: "ADMIN" });
  不管设置 = await 建人("nos", "director", { noSettings: true });
  别人们.push(await 建人("linedir", "director", { line: "外贸" }), await 建人("smgr", "sales_mgr", { role: "ADMIN" }),
    await 建人("adm", "admin", { role: "ADMIN" }), await 建人("mkt", "marketing_mgr"), await 建人("s", "sales"));
});
afterEach(() => { vi.unstubAllEnvs(); });

describe("只有系统管理员拿得到", () => {
  it("别的身份、勾了不管设置的总管理：两个读动作都 403", async () => {
    for (const id of [...别人们, 不管设置]) {
      当(id);
      expect(await 开关现状()).toMatchObject({ ok: false, status: 403 });
      // 起算时刻跟着 开关现状 带出：别的身份连这个字段都没有
      expect(await 开关现状()).not.toHaveProperty("起算时刻");
      expect(await 开关现状()).not.toHaveProperty("环境自检");
      expect(await 读开关改动()).toMatchObject({ ok: false, status: 403 });
    }
  });

  it("不是企业版：404", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    当(系统, "ADMIN");
    expect(await 开关现状()).toMatchObject({ ok: false, status: 404 });
  });
});

describe("系统管理员", () => {
  beforeEach(() => 当(系统, "ADMIN"));

  it("开关现状：开关表每一项的值、默认值；父开关关着子开关照实给；字段权限表没改过", async () => {
    await setSetting("enterprise.lead_assign.no_quota", true);
    const r = await 开关现状();
    if (!r.ok) throw new Error(r.error);
    expect(Object.keys(r.值).sort()).toEqual(开关表.map((s) => s.k).sort());
    expect(r.值).toMatchObject({ org_scope: false, lead_assign: false, no_quota: true, reply_overdue: true, repeat_sleep_assign: false, market_review: true, lead_giveup: false, weekend_clock: false, block_meaningless: true, push_perm: "负责人可推", hold_cap: false, tri_state: false, finance_mgmt: false, finance_board: false });
    expect(r.字段权限表改过).toBe(false);
    expect(r.全员).toBe(7);
    expect(r.持有上限).toEqual({ 默认上限: 30, 单设人数: 0, 到上限: 0 });
  });

  it("连接凭据自检：库里有 / 只在 env / 都没有 / 录音解不开；返回不含任何值", async () => {
    const 清 = () => { for (const k of ["ENT_FEISHU_APP_ID", "ENT_FEISHU_APP_SECRET", "ENT_DINGTALK_APP_KEY", "ENT_DINGTALK_APP_SECRET", "ENT_TENCENT_ASR_SECRET_ID", "ENT_TENCENT_ASR_SECRET_KEY", "ENT_TENCENT_ASR_SECRET_ID_ENC", "ENT_TENCENT_ASR_SECRET_KEY_ENC", "ENT_ASR_FAKE"]) vi.stubEnv(k, ""); };
    const 读 = async () => { invalidateSettingsCache(); const r = await 开关现状(); if (!r.ok) throw new Error(r.error); return r; };
    清();
    // 都没有
    expect((await 读()).环境自检).toEqual({ 飞书推送: false, 通讯录同步: false, 录音: false });
    // 只设一半不算
    vi.stubEnv("ENT_FEISHU_APP_ID", "SENTINEL-FS-ID-77");
    expect((await 读()).环境自检).toMatchObject({ 飞书推送: false, 通讯录同步: false });
    // 只在 env：已设
    vi.stubEnv("ENT_FEISHU_APP_SECRET", "SENTINEL-FS-SEC-88");
    vi.stubEnv("ENT_TENCENT_ASR_SECRET_ID", "SENTINEL-ID-1");
    vi.stubEnv("ENT_TENCENT_ASR_SECRET_KEY", "SENTINEL-KEY-2");
    const r1 = await 读();
    expect(r1.环境自检).toEqual({ 飞书推送: true, 通讯录同步: true, 录音: true });
    expect(JSON.stringify(r1)).not.toMatch(/SENTINEL/);
    // 库里有（设置页填的）、env 为空：已设
    清();
    await 存通讯录凭据("feishu", { appId: "SENTINEL-DB-ID", appSecret: "SENTINEL-DB-SEC" }, { id: 系统, name: "系统" });
    const r2 = await 读();
    expect(r2.环境自检).toMatchObject({ 飞书推送: true, 通讯录同步: true, 录音: false });
    expect(JSON.stringify(r2)).not.toMatch(/SENTINEL/);
    // 钉钉只在 env：通讯录同步已设、飞书推送没设
    清();
    await prisma.setting.deleteMany({ where: { key: { contains: "feishu" } } }); invalidateSettingsCache();
    vi.stubEnv("ENT_DINGTALK_APP_KEY", "k"); vi.stubEnv("ENT_DINGTALK_APP_SECRET", "s");
    expect((await 读()).环境自检).toMatchObject({ 飞书推送: false, 通讯录同步: true });
    // 录音：假通道已设；=0 没设；密文解不开 = 第三态
    清(); vi.stubEnv("ENT_ASR_FAKE", "1");
    expect((await 读()).环境自检.录音).toBe(true);
    vi.stubEnv("ENT_ASR_FAKE", "0");
    expect((await 读()).环境自检.录音).toBe(false);
    清();
    vi.stubEnv("ENT_TENCENT_ASR_SECRET_ID_ENC", "SENTINEL-坏密文"); vi.stubEnv("ENT_TENCENT_ASR_SECRET_KEY_ENC", "SENTINEL-坏密文");
    const r3 = await 读();
    expect(r3.环境自检.录音).toBe("解不开");
    expect(JSON.stringify(r3)).not.toMatch(/SENTINEL/);
  });

  it("起算时刻：有值排成北京时间（含跨零点）、没设 / 存坏了 = null（页面写未启用）", async () => {
    // 基准当天的北京日期拼出各时刻：前一天 16:30Z = 北京当天 00:30（跨零点）；15:59Z = 北京 23:59
    const 日 = 86400e3;
    const 北京零点 = Math.floor((Date.now() + 8 * 3600e3) / 日) * 日 - 8 * 3600e3;
    const 北京日串 = (零点: number) => 北京日(new Date(零点));
    const 超时转 = 北京零点 + 30 * 60e3; // 北京当天 00:30
    const 历史 = 北京零点 - 28 * 日 + 23 * 3600e3 + 59 * 60e3; // 北京 28 天前 23:59
    const 验证 = 北京零点 + 日 + 9 * 3600e3 + 5 * 60e3; // 北京次日 09:05
    await setSetting("enterprise.reply_overdue.since", new Date(超时转).toISOString());
    await setSetting("enterprise.reply_overdue.historyFrom", new Date(历史).toISOString());
    const r = await 开关现状();
    if (!r.ok) throw new Error(r.error);
    const 超时转串 = `${北京日串(北京零点)} 00:30（北京）`;
    expect(r.起算时刻).toMatchObject({ 超时转: 超时转串, 历史起算: `${北京日串(北京零点 - 28 * 日)} 23:59（北京）`, 验证时限: null, 存坏: [] });
    await setSetting("enterprise.reply_overdue.historyFrom", "坏的");
    await setSetting("enterprise.lead_verify_timeout.since", new Date(验证).toISOString());
    invalidateSettingsCache();
    const r2 = await 开关现状();
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.起算时刻).toMatchObject({ 超时转: 超时转串, 历史起算: null, 验证时限: `${北京日串(北京零点 + 日)} 09:05（北京）`, 存坏: ["历史起算"] });
    // 只读：读一遍不会替人写起算时刻
    expect(await prisma.setting.count({ where: { key: { in: ["enterprise.reply_overdue.since", "enterprise.reply_overdue.historyFrom", "enterprise.lead_verify_timeout.since"] } } })).toBe(3);
  });

  it("起算时刻：验证时限显示 max(自记, 超时转)——超时转晚于验证时限取超时转；超时转读不出显示 null 并标存坏；历史起算在将来带（未到）", async () => {
    // 起算时刻 = 现在往前推（取整到分钟），期望的北京时间文案跟着它算
    const 北京 = (d: Date) => new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
    const 基 = Math.floor(Date.now() / 60_000) * 60_000;
    const 验证自记 = new Date(基 - 5 * 86400_000);
    const 超时转 = new Date(基 - 3 * 86400_000);
    const 验证自记晚 = new Date(基 - 1 * 86400_000);
    await setSetting("enterprise.lead_verify_timeout.since", 验证自记.toISOString());
    await setSetting("enterprise.reply_overdue.since", 超时转.toISOString());
    // 将来时刻 = 现在 + 10 年（取整到分钟），期望的北京时间文案跟着它算
    const 将来 = new Date(Math.floor((Date.now() + 10 * 365 * 86400_000) / 60_000) * 60_000);
    const 将来北京 = new Date(将来.getTime() + 8 * 3600_000).toISOString().slice(0, 16).replace("T", " ");
    await setSetting("enterprise.reply_overdue.historyFrom", 将来.toISOString());
    invalidateSettingsCache();
    const r = await 开关现状();
    if (!r.ok) throw new Error(r.error);
    expect(r.起算时刻).toMatchObject({ 超时转: `${北京(超时转)}（北京）`, 历史起算: `${将来北京}（北京）（未到）`, 验证时限: `${北京(超时转)}（北京）`, 存坏: [] });
    // 验证时限自己更晚 → 取自己
    await setSetting("enterprise.lead_verify_timeout.since", 验证自记晚.toISOString());
    invalidateSettingsCache();
    const r2 = await 开关现状();
    if (!r2.ok) throw new Error(r2.error);
    expect(r2.起算时刻.验证时限).toBe(`${北京(验证自记晚)}（北京）`);
    // 超时转存坏：模块按现在算 = 一条不计 → 验证时限显示 null，两行都标存坏
    await setSetting("enterprise.reply_overdue.since", "坏的");
    invalidateSettingsCache();
    const r3 = await 开关现状();
    if (!r3.ok) throw new Error(r3.error);
    expect(r3.起算时刻).toMatchObject({ 超时转: null, 验证时限: null, 存坏: ["超时转", "验证时限"] });
    // 超时转存坏且验证时限自记没设：验证时限行也标存坏
    await prisma.setting.deleteMany({ where: { key: "enterprise.lead_verify_timeout.since" } });
    invalidateSettingsCache();
    const r3b = await 开关现状();
    if (!r3b.ok) throw new Error(r3b.error);
    expect(r3b.起算时刻).toMatchObject({ 超时转: null, 验证时限: null, 存坏: ["超时转", "验证时限"] });
    // 超时转没设：同样 null，但不算存坏
    await prisma.setting.deleteMany({ where: { key: "enterprise.reply_overdue.since" } });
    invalidateSettingsCache();
    const r4 = await 开关现状();
    if (!r4.ok) throw new Error(r4.error);
    expect(r4.起算时刻).toMatchObject({ 超时转: null, 验证时限: null, 存坏: [] });
  });

  it("起算时刻：库里什么都没有时全是 null，读一遍不写库", async () => {
    const r = await 开关现状();
    if (!r.ok) throw new Error(r.error);
    expect(r.起算时刻).toMatchObject({ 超时转: null, 历史起算: null, 验证时限: null, 存坏: [] });
    expect(await prisma.setting.count({ where: { key: { startsWith: "enterprise.re" } } })).toBe(0);
    expect(await prisma.setting.count({ where: { key: "enterprise.lead_verify_timeout.since" } })).toBe(0);
  });

  it("持有上限到上限人数：同 持有数（db.ts 算持有）——仅记录用的、待分配的不算，普通的、推进出去的算（X-147）", async () => {
    expect(await 改组织规则({ 公海: { 默认上限: 1 } })).toMatchObject({ ok: true });
    const 客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "", salesOwnerId: 系统 } })).id;
    const 建 = (ownerId: string, o: { source?: string; node?: string; awaitAssignAt?: Date } = {}) =>
      prisma.project.create({ data: { name: "p", customerId: 客户, ownerId, creatorId: ownerId, phase: "线索", node: "潜客培育", ...o } });
    const [销售, 市场] = [别人们[4], 别人们[3]];
    await 建(销售, { source: 仅记录用来源 });
    await 建(市场, { awaitAssignAt: new Date() });
    let r = await 开关现状();
    if (!r.ok) throw new Error(r.error);
    expect(r.持有上限.到上限).toBe(0);
    for (const id of [销售, 市场]) expect(await 持有数(prisma, id)).toBe(0);
    await 建(销售, { source: 仅记录用来源, node: "线索验证" });
    await 建(系统);
    r = await 开关现状();
    if (!r.ok) throw new Error(r.error);
    expect(r.持有上限.到上限).toBe(2);
  });

  it("读开关改动：单键开关认打开 / 关掉；组织规则相邻两行比出是哪个开关变了；最早那行比不出只写「比不出」", async () => {
    expect(await 设规则(true, "主动放弃")).toEqual({ ok: true });
    expect(await 改组织规则({ 公海: { 默认上限: 8 } })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 阶段: { 前两节点要沟通: true } })).toMatchObject({ ok: true });
    expect(await 改组织规则({ 节点推进: { 开: true } })).toMatchObject({ ok: true });
    const r = await 读开关改动();
    if (!r.ok) throw new Error(r.error);
    expect(r.上次.lead_giveup).toMatchObject({ 谁: "系统管理员甲", 动作: "打开" });
    expect(r.上次.first_two).toMatchObject({ 动作: "打开" });
    expect(r.上次.node_advance).toMatchObject({ 动作: "打开" });
    // 第一行（改默认上限）没有上一行可比：持有上限和没找到的开关都是「比不出」，不挂人名和时间
    expect(r.上次.hold_cap).toEqual({ 比不出: true });
    expect(r.上次.org_scope).toBeUndefined();
    // 操作日志摘要写的是哪项从什么变成什么（N9）
    const 摘要 = (await prisma.auditLog.findMany({ where: { entityId: "orgRules" }, orderBy: [{ at: "asc" }, { id: "asc" }] })).map((x) => x.summary);
    expect(摘要).toEqual(["组织规则：项目持有上限默认：30 个 → 8 个", "组织规则：前两个进程要沟通：关 → 开", "组织规则：节点推进：关 → 开"]);
    expect(默认组织规则.阶段.前两节点要沟通).toBe(false);
  });

  it("读开关改动：上一行是脚本写的 detail（不是整份规则）时比不出，不管真改没改的开关都写「比不出」，不挂下一行操作人", async () => {
    expect(await 改组织规则({ 公海: { 默认上限: 8 }, 阶段: { 前两节点要沟通: true } })).toMatchObject({ ok: true });
    const 第一行 = await prisma.auditLog.findFirstOrThrow({ where: { entityId: "orgRules" } });
    await prisma.auditLog.create({
      data: {
        at: new Date(第一行.at.getTime() + 1), userId: "script", userName: "脚本", action: "update", entity: "Setting", entityId: "orgRules",
        summary: "组织规则：脚本改了超时天数",
        detail: JSON.stringify({ 来源: "scripts/x.ts", 备份文件: "x.bak", 改动: [{ 项: "超时回收处理时长", 前: 5, 后: 7 }] }),
      },
    });
    await new Promise((r) => setTimeout(r, 5));
    expect(await 改组织规则({ 节点推进: { 开: true } })).toMatchObject({ ok: true });
    const r = await 读开关改动();
    if (!r.ok) throw new Error(r.error);
    // 比的是脚本行：比不出，没动过的不冒出「改上限」「打开」；甲真改的节点推进也一样写比不出；都不挂人名和时间
    expect(r.上次.hold_cap).toEqual({ 比不出: true });
    expect(r.上次.first_two).toEqual({ 比不出: true });
    expect(r.上次.node_advance).toEqual({ 比不出: true });
  });
});
