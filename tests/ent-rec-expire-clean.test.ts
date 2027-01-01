/**
 * T-0889（E-1607 第 1 题 A）：声音留 7 天；文字存成沟通后一直留；没存成的满 7 天整条清掉（声音、转写、AI 点评草稿），行只留时刻和状态。
 * 红线：存成了的绝不动。最后一条是随机次序（存 / 撤 / 回收 / 删项目 / 恢复 / 停用 / 启用 / 本人删 / 到期清理 / 存和清理同时），失败打印种子。
 * 时钟都注入。用拷出来的一份库、单连接。
 */
import { describe, it, expect, beforeAll, afterAll, afterEach, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import dayjs from "dayjs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-ent-rec-expire-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: null as Record<string, unknown> | null }));
const 钩 = vi.hoisted(() => ({ 删文件前: null as null | (() => Promise<void>) }));
const 假头 = vi.hoisted(() => () => ({ cookies: async () => ({ get: () => undefined, set: () => {}, delete: () => {} }), headers: async () => new Headers() }));
vi.mock("next/headers", 假头);
vi.mock("next/headers.js", 假头);
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => 登录.user, getCurrentUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});
vi.mock("@/lib/business", async (原) => { const m = await 原<typeof import("@/lib/business")>(); return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) }; });
vi.mock("@/packs/feishu/lib/feishu-push", () => ({ 推通知们: async () => {} }));
vi.mock("@/lib/enterprise/recording/rec-store", async (原) => {
  const 真 = await 原<typeof import("@/lib/enterprise/recording/rec-store")>();
  return { ...真, 删录音文件: async (...a: Parameters<typeof 真.删录音文件>) => { const 做 = 钩.删文件前; 钩.删文件前 = null; await 做?.(); return 真.删录音文件(...a); } };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 规则 } from "@/lib/biz-core/rules";
import { invalidateSettingsCache } from "@/lib/settings";
import { 录音点评开关键, 停用成员录音, 放弃录音, 我的录音草稿 } from "@/lib/enterprise/recording/rec-db";
import { 设沟通录音开关 } from "@/lib/enterprise/recording/rec-asr-settings";
import { 清理一轮, 清没存成的内容, 清内容每批 } from "@/lib/enterprise/recording/rec-housekeep";
import { 还原收着的录音 } from "@/lib/enterprise/recording/rec-restore";
import { 超时回收录音通知 } from "@/lib/enterprise/recording/rec-notice";
import { 通知录音不能填话, 读沟通录音入口 } from "@/lib/enterprise/follow-rec-entry";
import { 注入开关读取 } from "@/lib/capability";
import { 将收起的录音数, 删客户录音数 } from "@/lib/enterprise/recording/rec-count";
import { 丢掉这段 } from "@/lib/enterprise/recording/rec-db";
import { 录音根, 录音目录 } from "@/lib/enterprise/recording/rec-store";
import { 进公海关主题, 放弃没发出的录音 } from "@/lib/biz-core/pool-owner";
import { 删项目 } from "@/lib/flows/delete-project-flow";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 删除录音话 } from "@/lib/enterprise/rec-pending-words";
import ProjectProposalFields from "@/components/ProjectProposalFields";

const 人 = { 老板: "rx_boss", 甲: "rx_a" } as const;
const 天 = 24 * 60 * 60 * 1000;
const 起 = 20_800 * 天 + 4 * 3_600_000;
const 沟通键 = "enterprise.followRec.on";
let 项目: string;
let 客户: string;
let 号 = 0;

async function 建() {
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = OFF");
  for (const t of ["EntCoachRecording", "EntCoachReply", "EntCoachTopic", "EntNotice", "AuditLog", "ProjectMember", "FollowUpProject", "FollowUp", "Project", "Setting", "EntMember", "EntDept", "Contact", "Lead", "CustomerPool", "CustomerClaim", "CustomerCreator", "Task", "FollowPlan", "Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`).catch(() => {});
  await raw.$executeRawUnsafe("PRAGMA foreign_keys = ON");
  for (const [名, id] of Object.entries(人)) await raw.user.create({ data: { id, email: `${id}@x.com`, name: 名, password: "x", role: "SALES", active: true } });
  await raw.entMember.createMany({ data: [{ userId: 人.老板, bizRole: "director" }, { userId: 人.甲, bizRole: "sales" }] });
  客户 = (await raw.customer.create({ data: { name: "编造客户", phone: "13800001111", salesOwnerId: 人.甲 } })).id;
  // 记沟通须有联系人（T-0727）：只一位时服务端自己选上
  await raw.contact.create({ data: { name: "编造联系人", phone: "13800001111", customerId: 客户, isPrimary: true } });
  项目 = (await raw.project.create({ data: { name: "编造项目", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } })).id;
  for (const [key, v] of [[规则.按组织看客户.key, "true"], [录音点评开关键, "true"], [沟通键, "true"]]) await raw.setting.create({ data: { key, value: v } });
  fs.rmSync(录音根(), { recursive: true, force: true });
  invalidateSettingsCache();
  忘掉企业版范围();
}
const 当 = (id: string) => { 登录.user = { id, name: id, email: `${id}@x.com`, role: "SALES", title: "", avatar: null }; 忘掉企业版范围(); };

const 内容 = () => { const n = ++号; return { transcript: `编造的转写${n}`, segments: "[]", speakers: 2, draftTitle: `编造的主题${n}`, draftBody: `编造的要点${n}`, fileName: `编造${n}.m4a`, interrupts: "[]", asrTaskId: `任务${n}` }; };
/** 可见范围按登录凭证认人（visibility.ts 是谁），这里没有真凭证：要读写业务数据的动作都套 以谁的身份 */
/** 直接建一条录音行 + 一个声音文件；默认是一条待确认的沟通录音 */
async function 一条(x: Record<string, unknown> = {}, 时刻 = Date.now()) {
  const r = await raw.entCoachRecording.create({ data: { projectId: 项目, authorId: 人.甲, purpose: "沟通", status: "待确认", sourceKind: "网页录", format: "m4a", segCount: 1, createdAt: new Date(时刻), startedAt: new Date(时刻), endedAt: new Date(时刻), ...内容(), ...x } });
  const dir = 录音目录(r);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "seg-01.m4a"), "声音");
  await raw.entCoachRecording.update({ where: { id: r.id }, data: { audioPath: path.relative(录音根(), path.join(dir, "seg-01.m4a")) } });
  return { id: r.id, dir };
}
const 行 = (id: string) => raw.entCoachRecording.findUniqueOrThrow({ where: { id } });
const 内容列 = ["transcript", "segments", "speakers", "draftTitle", "draftBody", "fileName", "interrupts", "asrTaskId"] as const;
const 空了 = (r: Record<string, unknown>) => 内容列.every((k) => r[k] === null) && r.audioPath === null;
const 还在 = (r: Record<string, unknown>) => !!r.transcript && !!r.draftBody && !!r.fileName;
const 放弃了的 = (x: Record<string, unknown> = {}) => ({ status: "已放弃", deletedAt: new Date(起 - 9 * 天), audioPurgedAt: new Date(起 - 9 * 天), ...x });
const 存 = (录音id: string) => { 当(人.甲); return 以谁的身份(人.甲, () => 记项目沟通Action(项目, { type: "PHONE", content: `编造：电话里聊了报价和交期第 ${++号} 次，对方要样品`, occurredAt: dayjs(Date.now() - 天).format("YYYY-MM-DD HH:mm"), 阶段: "线索", 明确回复: true, 下一步: "把样品寄过去", 录音id } as never)) as Promise<{ ok: boolean; error?: string }>; };
const 回收 = async (t: number) => {
  await raw.$transaction(async (tx) => { await tx.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(t) } }); await 进公海关主题(tx, [项目], 人.老板, new Date(t)); });
};
const 撤回收 = async (收于: number, t: number) => {
  await raw.project.update({ where: { id: 项目 }, data: { pooledAt: null } });
  return 还原收着的录音({ 项目们: async () => [{ id: 项目, 收于: new Date(收于) }] }, t);
};

beforeAll(() => {
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = 临时.dir;
  delete process.env.DESKTOP_LOCAL;
});
beforeEach(async () => { vi.useFakeTimers({ toFake: ["Date"], now: 起 }); 钩.删文件前 = null; await 建(); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });
afterAll(async () => {
  delete process.env.CRM_ENTERPRISE;
  delete process.env.CRM_DATA_DIR;
  忘掉企业版范围();
  await raw.$disconnect();
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

describe("没存成的满 7 天整条清掉", () => {
  it("提醒过、放满 7 天的草稿：同一轮删声音、清文字和点评草稿；行只留时刻和状态；通知链接照旧说得清", async () => {
    const x = await 一条({ remindedAt: new Date(起 - 天 - 60_000) }, 起 - 7 * 天 - 60_000);
    const 果 = await 清理一轮({ 现在: 起 });
    expect(果).toMatchObject({ 到期: 1, 删文件: 1, 清内容: 1 });
    const r = await 行(x.id);
    expect(空了(r)).toBe(true);
    expect(r).toMatchObject({ status: "已放弃", purpose: "沟通" });
    expect(r.deletedAt).not.toBeNull();
    expect(fs.existsSync(x.dir)).toBe(false);
    当(人.甲);
    expect(await 我的录音草稿({ id: 人.甲 }, 项目, "沟通")).toEqual([]);
    expect(await 通知录音不能填话({ id: 人.甲 } as never, 项目, x.id)).toContain("放满 7 天没保存，已经自动删了");
  });

  it("本人删掉的、系统收起过期的：录的那天起满 7 天才清；差 1 毫秒不清。存成沟通的、发出点评的一个字不动", async () => {
    const 到 = await 一条(放弃了的(), 起 - 7 * 天);
    const 差 = await 一条(放弃了的(), 起 - 7 * 天 + 1);
    const 存成 = await 一条({ status: "已发出", followUpId: "f_x", deletedAt: null, audioPurgedAt: new Date(起) }, 起 - 400 * 天);
    const 删过的存成 = await 一条(放弃了的({ followUpId: "f_y" }), 起 - 400 * 天);
    const 点评 = await 一条({ purpose: "点评", status: "已发出", topicId: "t_x", audioPurgedAt: new Date(起) }, 起 - 400 * 天);
    const 收着 = await 一条(放弃了的({ heldStatus: "待确认", deletedAt: new Date(起 - 1), audioPurgedAt: null }), 起 - 30 * 天);
    expect(await 清没存成的内容(起)).toBe(1);
    expect(空了(await 行(到.id))).toBe(true);
    for (const x of [差, 存成, 删过的存成, 点评, 收着]) expect(还在(await 行(x.id))).toBe(true);
  });

  it("挑完到改之间存成了的不动（改的那一句里再核状态）", async () => {
    const x = await 一条(放弃了的(), 起 - 8 * 天);
    expect(await 清没存成的内容(起, async () => { await raw.entCoachRecording.update({ where: { id: x.id }, data: { status: "已发出", followUpId: "f_z", deletedAt: null } }); })).toBe(0);
    expect(还在(await 行(x.id))).toBe(true);
  });

  it("每轮有上限，剩下的下一轮清", async () => {
    await raw.entCoachRecording.createMany({ data: Array.from({ length: 清内容每批 + 2 }, () => ({ projectId: 项目, authorId: 人.甲, sourceKind: "上传", ...放弃了的({ transcript: "编造" }), createdAt: new Date(起 - 8 * 天) })) });
    expect(await 清没存成的内容(起)).toBe(清内容每批);
    expect(await 清没存成的内容(起)).toBe(2);
    expect(await 清没存成的内容(起)).toBe(0);
  });
});

describe("停用清理开着时的说法", () => {
  const 键 = "enterprise.coachRec.keepOld";
  afterEach(async () => { await raw.setting.deleteMany({ where: { key: { startsWith: 键 } } }); await raw.setting.update({ where: { key: 沟通键 }, data: { value: "true" } }); invalidateSettingsCache(); });

  it("沟通开关关着的入口带上 留旧；本人放弃的老草稿，通知不说「自动删了」", async () => {
    await 一条();
    const 弃 = await 一条(放弃了的(), 起 - 8 * 天);
    await raw.setting.update({ where: { key: 沟通键 }, data: { value: "false" } }); invalidateSettingsCache();
    当(人.甲);
    expect((await 读沟通录音入口({ id: 人.甲 } as never, 项目))!.留旧).toBeUndefined();
    await raw.setting.create({ data: { key: 键, value: "1" } });
    expect((await 读沟通录音入口({ id: 人.甲 } as never, 项目))!.留旧).toBe(true);
    await raw.setting.update({ where: { key: 沟通键 }, data: { value: "true" } }); invalidateSettingsCache();
    const 话 = await 通知录音不能填话({ id: 人.甲 } as never, 项目, 弃.id);
    expect(话).toContain("已经放弃了");
    expect(话).not.toContain("自动删");
  });
});

describe("终审：模块关着、沟通开关关着、清理留痕", () => {
  let 还原开关: (() => void) | null = null;
  afterEach(() => { 还原开关?.(); 还原开关 = null; });
  const 关模块 = () => { 还原开关 = 注入开关读取((k) => (k === "coach-recording" ? false : undefined)); };
  const 关沟通 = async () => { await raw.setting.update({ where: { key: 沟通键 }, data: { value: "false" } }); invalidateSettingsCache(); };
  const 清理条 = () => raw.auditLog.findMany({ where: { entity: "EntCoachRecording", entityId: "cleanup" } });

  it("模块关着：两种草稿仍列出、本人能删，确认框仍报条数", async () => {
    const 评 = await 一条({ purpose: "点评" });
    const 通 = await 一条();
    关模块();
    当(人.甲);
    expect((await 我的录音草稿({ id: 人.甲 }, 项目, "点评")).map((x) => x.id)).toEqual([评.id]);
    expect((await 我的录音草稿({ id: 人.甲 }, 项目, "沟通")).map((x) => x.id)).toEqual([通.id]);
    expect(await 将收起的录音数([项目])).toBe(2);
    expect(await 删客户录音数([客户])).toBe(2);
    expect(await 放弃录音({ id: 人.甲 } as never, 评.id)).toEqual({ ok: true });
    expect((await 行(评.id)).status).toBe("已放弃");
  });

  it("沟通开关关着：本人看得见、能删；别人、没草稿的项目什么都不给", async () => {
    const x = await 一条();
    const 败 = await 一条({ status: "整理失败" });
    await 关沟通();
    当(人.甲);
    const 口 = await 读沟通录音入口({ id: 人.甲 } as never, 项目);
    expect(口).toMatchObject({ 已关: true });
    expect(口!.草稿们.map((d) => d.id).sort()).toEqual([x.id, 败.id].sort());
    expect(await 读沟通录音入口({ id: 人.甲 } as never, null)).toBeNull();
    expect(await 放弃录音({ id: 人.甲 } as never, x.id, true)).toEqual({ ok: true });
    expect(fs.existsSync(x.dir)).toBe(false);
    当(人.老板);
    expect(await 读沟通录音入口({ id: 人.老板 } as never, 项目)).toBeNull();
  });

  it("沟通开关关着：满 6 天照样提醒（不叫人去保存），满 7 天整条删", async () => {
    const x = await 一条({}, 起 - 6 * 天 - 60_000);
    await 关沟通();
    expect((await 清理一轮({ 现在: 起 })).提醒).toBe(1);
    const 知 = await raw.entNotice.findFirstOrThrow({ where: { userId: 人.甲 } });
    expect(知.body).toContain("沟通录音现在没开放");
    expect(知.body).not.toContain("草稿保存");
    expect(知.link).toBe(`/projects/${项目}`);
    expect(await 清理一轮({ 现在: 起 + 天 })).toMatchObject({ 到期: 1, 删文件: 1, 清内容: 1 });
    expect(空了(await 行(x.id))).toBe(true);
    expect(fs.existsSync(x.dir)).toBe(false);
  });

  it("沟通关着：停在转写中 / 整理中满 1 天的改成整理失败，本人看得见、能删，先提醒再到期删；不到 1 天的、点评的不动", async () => {
    const 老 = { updatedAt: new Date(起 - 天 - 1), endedAt: new Date(起 - 天 - 1) };
    const 转 = await 一条({ status: "转写中", ...老 }, 起 - 2 * 天);
    const 整 = await 一条({ status: "整理中", ...老 }, 起 - 2 * 天);
    const 刚 = await 一条({ status: "转写中", endedAt: new Date(起 - 天) }, 起 - 2 * 天);
    const 评 = await 一条({ purpose: "点评", status: "转写中", ...老 }, 起 - 2 * 天);
    for (const [x, 时] of [[转, 起 - 天 - 1], [整, 起 - 天 - 1], [刚, 起 - 天], [评, 起 - 天 - 1]] as const) await raw.entCoachRecording.update({ where: { id: x.id }, data: { updatedAt: new Date(时) } });
    await 清理一轮({ 现在: 起 });
    expect((await 行(转.id)).status).toBe("转写中"); // 开着的不动
    for (const [x, 时] of [[转, 起 - 天 - 1], [整, 起 - 天 - 1], [刚, 起 - 天], [评, 起 - 天 - 1]] as const) await raw.entCoachRecording.update({ where: { id: x.id }, data: { updatedAt: new Date(时) } });
    await 关沟通();
    await 清理一轮({ 现在: 起 });
    expect((await 行(转.id)).status).toBe("整理失败");
    expect((await 行(整.id)).status).toBe("整理失败");
    expect((await 行(刚.id)).status).toBe("转写中");
    expect((await 行(评.id)).status).toBe("转写中");
    当(人.甲);
    expect((await 读沟通录音入口({ id: 人.甲 } as never, 项目))!.草稿们.map((d) => d.id).sort()).toEqual([转.id, 整.id].sort());
    expect(await 放弃录音({ id: 人.甲 } as never, 整.id, true)).toEqual({ ok: true });
    const 满 = 起 - 天 - 1 + 7 * 天;
    expect((await 清理一轮({ 现在: 满 })).到期).toBe(0); // 没提醒过的先提醒
    await 清理一轮({ 现在: 满 + 天 });
    expect((await 行(转.id)).status).toBe("已放弃");
  });

  it("模块关着：点「开」照实说先开模块、不落库；库里开着的点「关」落库", async () => {
    关模块();
    const 我 = { id: 人.老板, name: "老板", role: "SALES" } as never;
    expect(await 设沟通录音开关(我, true)).toEqual({ ok: false, error: "录音功能模块关着，先打开模块" });
    expect(await 设沟通录音开关(我, false)).toMatchObject({ ok: true });
    expect((await raw.setting.findUniqueOrThrow({ where: { key: 沟通键 } })).value).toBe("false");
  });

  it("直接删项目：录音只收这一次、时刻同项目的删除时刻，恢复时放得回来", async () => {
    const x = await 一条();
    当(人.甲);
    // 客户名下最后一个项目不能单删，另放一个
    await raw.project.create({ data: { name: "编造项目二", customerId: 客户, ownerId: 人.甲, creatorId: 人.甲, phase: "线索", node: "线索验证" } });
    expect(await 以谁的身份(人.甲, () => 删项目({ id: 人.甲, role: "SALES" } as never, 项目))).toMatchObject({ ok: true });
    const 删于 = (await raw.$queryRawUnsafe<{ deletedAt: number | bigint }[]>(`SELECT "deletedAt" FROM "Project" WHERE "id" = '${项目}'`))[0].deletedAt;
    expect((await 行(x.id)).deletedAt!.getTime()).toBe(new Date(Number(删于)).getTime());
  });

  it("有动作的一轮记一条只带条数的操作日志，没动作不记", async () => {
    await 一条({ remindedAt: new Date(起 - 天 - 60_000) }, 起 - 7 * 天 - 60_000);
    await 清理一轮({ 现在: 起 });
    const 们 = await 清理条();
    expect(们.map((a) => a.summary)).toEqual(["录音清理：清内容 1 条、删声音文件 1 条"]);
    await 清理一轮({ 现在: 起 + 1000 });
    expect(await 清理条()).toHaveLength(1);
  });

  it("兜底放弃时刚被动过的（退回又撤销）不按旧快照收起", async () => {
    const x = await 一条({}, 起 - 1000);
    await raw.project.update({ where: { id: 项目 }, data: { pooledAt: new Date(起) } });
    const 原 = raw.project.findMany;
    (raw.project as unknown as { findMany: unknown }).findMany = async (a: never) => {
      const 果 = await (原 as (a: never) => Promise<unknown>).call(raw.project, a);
      await raw.entCoachRecording.update({ where: { id: x.id }, data: { updatedAt: new Date(起 + 5000) } });
      return 果;
    };
    try { await 清理一轮({ 现在: 起 }); } finally { (raw.project as unknown as { findMany: unknown }).findMany = 原; }
    expect((await 行(x.id)).status).toBe("待确认");
  });

  it("本人点删撞上收起：收着的记号一起清掉，撤销不再回来，留一条删除记录", async () => {
    const x = await 一条();
    const 旧 = await 行(x.id);
    await 回收(起);
    vi.spyOn(raw.entCoachRecording, "findUnique").mockResolvedValueOnce(旧 as never);
    当(人.甲);
    expect(await 放弃录音({ id: 人.甲, name: "甲" } as never, x.id)).toEqual({ ok: true });
    expect((await 行(x.id)).heldStatus).toBeNull();
    expect(await raw.auditLog.count({ where: { entityId: x.id, action: "delete", userId: 人.甲 } })).toBe(1);
  });

  it("丢掉这段遇到收着的、前面一段都没有的：按本人删掉记", async () => {
    const x = await 一条({ status: "上传中", segCount: 0 });
    await 回收(起);
    当(人.甲);
    expect(await 丢掉这段({ id: 人.甲, name: "甲" } as never, x.id)).toMatchObject({ ok: true });
    expect((await 行(x.id)).heldStatus).toBeNull();
  });
});

describe("复核建议", () => {
  it("a 清理和放回撞上：清理认下了的放不回来，不会放回一条没声音的", async () => {
    const x = await 一条();
    await 回收(起);
    钩.删文件前 = async () => { await 撤回收(起, 起 + 天 - 1); };
    await 清理一轮({ 现在: 起 + 天 });
    const r = await 行(x.id);
    expect(r.status === "已放弃" || fs.existsSync(x.dir)).toBe(true);
  });

  it("b 兜底时刚放回的录音目录不会当没主的删掉", async () => {
    const x = await 一条();
    await 回收(起);
    await raw.entCoachRecording.update({ where: { id: x.id }, data: { deletedAt: new Date(起 + 3 * 天 - 1000) } });
    fs.utimesSync(x.dir, new Date(起 - 2 * 天), new Date(起 - 2 * 天));
    const 原 = raw.entCoachRecording.findMany.bind(raw.entCoachRecording);
    let 放了 = false;
    const 表 = raw.entCoachRecording as unknown as { findMany: (a: { select?: Record<string, boolean> }) => Promise<unknown> };
    表.findMany = async (a) => {
      const 果 = await 原(a as never);
      if (!放了 && a.select?.createdAt && a.select?.transcript && !a.select?.projectId) { 放了 = true; await 撤回收(起 + 3 * 天 - 1000, 起 + 3 * 天); }
      return 果;
    };
    try { await 清理一轮({ 现在: 起 + 3 * 天 }); } finally { 表.findMany = 原 as never; }
    expect(放了).toBe(true);
    expect((await 行(x.id)).status).toBe("待确认");
    expect(fs.existsSync(x.dir)).toBe(true);
  });

  it("超时回收通知：查连带项目出错不外抛，这个项目的照发", async () => {
    await 一条();
    await 回收(起);
    vi.spyOn(console, "error").mockImplementation(() => {});
    const 原 = raw.project.findMany;
    (raw.project as unknown as { findMany: unknown }).findMany = async () => { throw new Error("库忙"); };
    try { await 超时回收录音通知({ id: 项目, customerId: 客户 }, true, new Date(起)); } finally { (raw.project as unknown as { findMany: unknown }).findMany = 原; }
    expect(await raw.entNotice.count({ where: { userId: 人.甲 } })).toBe(1);
  });

  it("c 收着的录音，本人点删掉：撤销后不再回来，声音当场删，也不发「已自动删除」", async () => {
    const x = await 一条();
    await 回收(起);
    当(人.甲);
    expect(await 放弃录音({ id: 人.甲, name: "甲" } as never, x.id)).toEqual({ ok: true });
    expect(fs.existsSync(x.dir)).toBe(false);
    await 撤回收(起, 起 + 1000);
    expect((await 行(x.id)).status).toBe("已放弃");
    await 清理一轮({ 现在: 起 + 2 * 天 });
    expect(await raw.entNotice.count({ where: { userId: 人.甲 } })).toBe(0);
  });
});

describe("X³ 删客户卡", () => {
  it("带着录音条数就把后果写在卡上", () => {
    const 卡 = (录音?: number) => renderToStaticMarkup(React.createElement(ProjectProposalFields, { draft: { kind: "customer_delete", id: "p", customerId: "c", customerName: "编造客户", reason: "x", targetId: "c", targetName: "编造客户", ...(录音 ? { 录音 } : {}) } as never, setDraft: () => {} }));
    expect(卡(2)).toContain(删除录音话(2));
    expect(卡()).not.toContain("录音");
  });
});

/** 固定种子的随机数（mulberry32） */
const 随机 = (种子: number) => () => {
  let t = (种子 += 0x6d2b79f5);
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

describe("随机次序：存成了的绝不丢", () => {
  it("存 / 撤 / 回收 / 删项目 / 恢复 / 停用 / 启用 / 本人删 / 到期清理任意次序", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    let 总存 = 0, 总清 = 0;
    for (let 种子 = 1; 种子 <= 40; 种子++) {
      vi.setSystemTime(起);
      await 建();
      const 骰 = 随机(种子);
      const 录音们: string[] = [];
      const 已存 = new Map<string, Record<string, unknown>>();
      const 本人删了 = new Set<string>();
      let t = 起, 进海: number | null = null, 删于: number | null = null, 停了 = false;
      const 轨: string[] = [];
      const 走到 = (x: number) => { t = x; vi.setSystemTime(t); };
      const 挑 = () => 录音们[Math.floor(骰() * 录音们.length)];
      const 拍下 = async (id: string) => {
        const r = await 行(id);
        const f = await raw.followUp.findUniqueOrThrow({ where: { id: r.followUpId! }, select: { content: true } });
        return { ...Object.fromEntries(内容列.map((k) => [k, r[k]])), status: r.status, followUpId: r.followUpId, deletedAt: r.deletedAt, 正文: f.content };
      };
      const 试存 = async (id: string) => {
        const x = await 存(id);
        const r = await 行(id);
        if (!已存.has(id)) {
          expect(x.ok, `存的回话和库里对不上：${x.error}`).toBe(r.status === "已发出");
          if (x.ok) { 已存.set(id, await 拍下(id)); 总存++; }
        }
      };
      const 清 = async () => {
        总清 += (await 清理一轮({ 现在: t })).清内容;
        for (const r of await raw.entCoachRecording.findMany({ where: { status: "已放弃", heldStatus: null, audioPurgedAt: { not: null }, createdAt: { lte: new Date(t - 7 * 天) } } })) expect(空了(r), `到期没清：${r.id}`).toBe(true);
      };
      try {
        for (let 步 = 0; 步 < 45; 步++) {
          const n = Math.floor(骰() * 13);
          走到(t + Math.floor(骰() * 5 * 3_600_000));
          轨.push(`${n}@${((t - 起) / 天).toFixed(1)}`);
          if (n === 0 || !录音们.length) 录音们.push((await 一条({}, t)).id);
          else if (n <= 2 && !停了) await 试存(挑());
          else if (n === 3 && 进海 === null && 删于 === null) { 进海 = t; await 回收(t); }
          else if (n === 4 && 进海 !== null) { await 撤回收(进海, t); 进海 = null; }
          else if (n === 5 && 进海 === null && 删于 === null) { 删于 = t; await raw.$transaction(async (tx) => { await tx.project.update({ where: { id: 项目 }, data: { deletedAt: new Date(t) } }); await 放弃没发出的录音(tx, [项目], new Date(t)); }); }
          else if (n === 6 && 删于 !== null) { const 收于 = 删于; 删于 = null; await raw.project.update({ where: { id: 项目 }, data: { deletedAt: null } }); await 还原收着的录音({ 项目们: async () => [{ id: 项目, 收于: new Date(收于) }] }, t); }
          else if (n === 7 && !停了) { 停了 = true; await raw.user.update({ where: { id: 人.甲 }, data: { active: false } }); await 停用成员录音(人.甲, new Date(t)); }
          else if (n === 8 && 停了) { 停了 = false; await raw.user.update({ where: { id: 人.甲 }, data: { active: true } }); await 还原收着的录音({ 停用人: 人.甲 }, t); }
          else if (n === 9 && !停了) { const id = 挑(); if (!已存.has(id)) { 当(人.甲); if ((await 放弃录音({ id: 人.甲, name: "甲" } as never, id)).ok) 本人删了.add(id); } }
          else if (n === 10) { 走到(t + Math.floor(骰() * 3 * 天)); await 清(); }
          else if (n === 11 && !停了) { 走到(t + Math.floor(骰() * 9 * 天)); await Promise.all(骰() < 0.5 ? [试存(挑()), 清理一轮({ 现在: t })] : [清理一轮({ 现在: t }), 试存(挑())]); }
          else await 清();
          for (const [id, 原] of 已存) expect(await 拍下(id), `存成了的变了：${id}`).toEqual(原);
          for (const id of 本人删了) expect((await 行(id)).status, `本人删了的回来了：${id}`).toBe("已放弃");
        }
        // 收尾：提醒、到期、清，几轮以后没存成的一个字不剩
        for (const d of [8, 2, 2, 8]) { 走到(t + d * 天); await 清(); }
        for (const r of await raw.entCoachRecording.findMany()) {
          if (已存.has(r.id)) expect(await 拍下(r.id)).toEqual(已存.get(r.id));
          else expect(空了(r), `没存成的还有内容：${r.id} ${r.status}`).toBe(true);
        }
      } catch (e) {
        throw new Error(`种子 ${种子} 出错（操作@天：${轨.join(" ")}）：${e instanceof Error ? e.message : e}`);
      }
    }
    expect(总存).toBeGreaterThan(20);
    expect(总清).toBeGreaterThan(20);
  }, 240_000);
});
