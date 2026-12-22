/**
 * 系统自检看板（11.6 F）：纯整理函数（注入固定时钟）+ 服务端动作的身份判断（只给系统管理员，别的 403，不写库）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 整理夜扫, 整理报错, 整理通知, 读近期记录 } from "@/lib/enterprise/health-board";
import { 读系统自检 } from "@/app/(app)/settings/health-actions";
import { 系统自检取数 } from "@/lib/enterprise/health-run";
import type { 一行 } from "@/lib/telemetry/fields";

const 现在 = 4_000_000_000_000; // 固定注入的时钟（毫秒数），文件名里的日期从它算
const 前 = (ms: number) => new Date(现在 - ms).toISOString();
const H = 3_600_000;
const 日 = (ms: number) => new Date(ms).toISOString().replace(/T.*/, "");
const 完成 = (ms前: number, items: { 项: string; ms: number; 出错?: boolean }[]): 一行 => ({ t: 前(ms前), k: "info", src: "server", type: "夜扫完成", route: "夜扫/完成", role: "系统", ms: 1500, items });
const 出错 = (ms前: number, 项: string, n: number): 一行 => ({ t: 前(ms前), k: "err", src: "server", type: "夜扫任务出错", route: `夜扫/${项}`, role: "系统", ms: 30, n });
const 服务端 = (ms前: number, type = "服务端出错"): 一行 => ({ t: 前(ms前), k: "err", src: "server", type, route: "/x", role: "销售" });

describe("整理夜扫", () => {
  it("没记录：最近一遍 null、项为空（界面写暂无记录）", () => {
    expect(整理夜扫([], 现在)).toMatchObject({ 最近一遍: null, 项们: [] });
  });
  it("取最近一遍与各项最近结果；出错项排前；窗口外的不算", () => {
    const r = 整理夜扫(
      [完成(40 * 24 * H, [{ 项: "老项", ms: 1 }]), 完成(5 * H, [{ 项: "甲", ms: 800 }, { 项: "乙", ms: 20 }]), 完成(1 * H, [{ 项: "甲", ms: 900, 出错: true }]), 出错(1 * H, "甲", 2)],
      现在,
    );
    expect(r.最近一遍).toBe(前(1 * H));
    expect(r.最近一遍有出错).toBe(true);
    expect(r.项们.map((x) => x.项)).toEqual(["甲", "乙"]);
    expect(r.项们[0]).toMatchObject({ 最近结果: "出错", 出错次数: 1, 连败: 2 });
    expect(r.项们[1]).toMatchObject({ 最近结果: "成功", 最近耗时毫秒: 20 });
  });
});

describe("整理通知", () => {
  it("失败率 = 失败/(已推+失败)，没推不算；没记录为 null", () => {
    const r = 整理通知([{ feishuStatus: "已推", _count: { _all: 9 } }, { feishuStatus: "失败", _count: { _all: 1 } }, { feishuStatus: "没推", _count: { _all: 50 } }], ["code 1", "code 1", null], 7);
    expect(r.失败率).toBeCloseTo(0.1);
    expect(r.没推).toBe(50);
    expect(r.原因们[0]).toEqual({ 原因: "code 1", 次数: 2 });
    expect(整理通知([], [], 7).失败率).toBeNull();
  });
});

describe("整理报错", () => {
  it("只数服务端 err；24 小时和 7 天分开；浏览器行和 info 不算", () => {
    const r = 整理报错([服务端(1 * H), 服务端(30 * H), 出错(2 * H, "甲", 1), { ...服务端(1 * H), src: "browser" }, 完成(1 * H, [])], 现在);
    expect(r).toMatchObject({ 近24小时: 2, 近7天: 3, 夜扫出错近7天: 1 });
  });
});

describe("读近期记录", () => {
  it("目录不在 = null；只读窗口内文件，坏行跳过", async () => {
    expect(await 读近期记录("/no/such/dir-x", 现在)).toBeNull();
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "crm-health-"));
    try {
      fs.writeFileSync(path.join(d, `tel-${日(现在)}.p1.jsonl`), JSON.stringify(服务端(H)) + "\n{坏\n");
      fs.writeFileSync(path.join(d, `tel-${日(现在 - 40 * 86_400_000)}.p1.jsonl`), JSON.stringify(服务端(H)) + "\n");
      expect(await 读近期记录(d, 现在)).toHaveLength(1);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});

describe("读近期记录：流式只留目标行", () => {
  it("大量无关行（info、浏览器报错）不进结果，目标行全在", async () => {
    const d = fs.mkdtempSync(path.join(os.tmpdir(), "crm-health-"));
    try {
      const 行: string[] = [];
      for (let i = 0; i < 5000; i++) 行.push(JSON.stringify({ t: 前(H), k: "info", src: "server", type: "页面访问", route: `/p/${i}`, role: "销售" }));
      for (let i = 0; i < 200; i++) 行.push(JSON.stringify({ ...服务端(H), src: "browser", route: `/b/${i}` }));
      行.push(JSON.stringify(完成(H, [{ 项: "甲", ms: 5 }])), JSON.stringify(出错(H, "甲", 1)), JSON.stringify(服务端(H)));
      fs.writeFileSync(path.join(d, `tel-${日(现在)}.p1.jsonl`), 行.join("\n") + "\n");
      const r = await 读近期记录(d, 现在);
      expect(r).toHaveLength(3);
      expect(r!.map((x) => x.type).sort()).toEqual(["夜扫任务出错", "夜扫完成", "服务端出错"]);
    } finally { fs.rmSync(d, { recursive: true, force: true }); }
  });
});

describe("动作：只给系统管理员", () => {
  let 系统: string, 条线: string, 销管: string, 只读: string, 销售: string;
  beforeEach(async () => {
    vi.stubEnv("CRM_ENTERPRISE", "1");
    vi.stubEnv("CRM_TELEMETRY", "0");
    await resetDb();
    invalidateSettingsCache();
    const 建 = async (email: string, bizRole: string, line: string | null = null) => {
      const id = (await prisma.user.create({ data: { email, name: email, title: "", role: "SALES", password: "x" } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole, line } });
      return id;
    };
    系统 = await 建("sys", "director"); 条线 = await 建("line", "director", "外贸"); 销管 = await 建("smgr", "sales_mgr"); 只读 = await 建("adm", "admin"); 销售 = await 建("s", "sales");
  });
  afterEach(() => { vi.unstubAllEnvs(); });

  it("导出动作不接受外部时间参数", () => {
    expect(读系统自检.length).toBe(0);
  });

  it("条线总管理、销售管理、只读管理员、销售：403；系统管理员读到通知计数，记录关着时夜扫 / 报错为 null", async () => {
    for (const id of [条线, 销管, 只读, 销售]) {
      mocks.user = { ...mocks.user, id };
      expect(await 系统自检取数(现在)).toMatchObject({ ok: false, status: 403 });
    }
    await prisma.entNotice.createMany({ data: [
      { userId: 销售, kind: "分配", title: "t", dedupeKey: "a", feishuStatus: "已推", createdAt: new Date(现在 - H) },
      { userId: 销售, kind: "分配", title: "t", dedupeKey: "b", feishuStatus: "失败", feishuError: "code 9", createdAt: new Date(现在 - H) },
    ] });
    mocks.user = { ...mocks.user, id: 系统 };
    const r = await 系统自检取数(现在);
    expect(r).toMatchObject({ ok: true, 夜扫: null, 报错: null });
    if (r.ok) expect(r.通知).toMatchObject({ 已推: 1, 失败: 1, 失败率: 0.5 });
  });

  it("铃铛合并行（due-merged:）不计入「没推」数：它不走飞书，每人每天一条会把数字顶高", async () => {
    await prisma.entNotice.createMany({ data: [
      { userId: 销售, kind: "分配", title: "t", dedupeKey: "np1", feishuStatus: "没推", createdAt: new Date(现在 - H) },
      { userId: 销售, kind: "跟进到期", title: "t", dedupeKey: "due-merged:x", feishuStatus: "没推", createdAt: new Date(现在 - H) },
    ] });
    mocks.user = { ...mocks.user, id: 系统 };
    const r = await 系统自检取数(现在);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.通知.没推).toBe(1);
  });
});
