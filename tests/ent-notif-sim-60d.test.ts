/**
 * 通知确定性仿真（T-0086 / 确定性 T3，第一段）：编造种子库（5 个角色、24 个客户，不读正式库）+ 拨钟按天推 60 天，
 * 每天用真钟的一遍（启动夜扫 → 夜扫在跑：夜扫 00:10 一遍、早上 09:10 一遍）跑遍钟上所有按天提醒 / 通知生成入口，
 * 把每天各账号「新进的通知」（去 id / 日期 / 时间戳噪声）写成 golden 快照比对；整套再跑第二遍，两遍文本必须一致。
 * 时间：基 = 固定 epoch 毫秒常量推出的北京零点，之后一律「基 + 天数」；不写日历日期、不依赖真实今天；通知行 createdAt 是库里的真时刻，只用来排除、不进快照。
 * golden 在 tests/golden/notif-sim-60d.txt：业务行为有意改了就删掉它重生成（缺文件时本用例红并把全文打在日志里），评审时看 diff。
 * 本仿真只观察不修：重复发 / 漏发 / 跨点异常见用例末尾「异常扫描」打印，不在这里断言业务正确。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 默认组织规则, 默认三态规则 } from "@/lib/project/org-rules";
import { 启动夜扫, 停夜扫, 夜扫在跑 } from "@/lib/project/nightly";
import { 忘掉到期提醒节流 } from "@/lib/enterprise/due-notice";
import { 北京日 } from "./helpers/beijing-date";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 时刻 = (n: number, 时 = 0, 分 = 0) => new Date(北京零点 + n * 天 + 时 * 3600_000 + 分 * 60_000);
const 日串 = (n: number) => 北京日(时刻(n, 12));
const 总天数 = 60;

type 名册 = Record<"乙" | "丙" | "甲" | "总" | "系", string>;
let 人: 名册;
let 名字: Map<string, string>;

async function 种子() {
  人 = {} as 名册;
  名字 = new Map();
  const 建 = async (名: keyof 名册, role: string) => {
    const id = (await prisma.user.create({ data: { email: `${名}@sim`, name: 名, title: "", role, password: "x" } })).id;
    人[名] = id;
    名字.set(id, `用户${名}`);
  };
  await 建("乙", "SALES"); await 建("丙", "SALES"); await 建("甲", "SALES"); await 建("总", "SALES"); await 建("系", "ADMIN");
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.甲 },
      { userId: 人.丙, bizRole: "sales", line: "内贸", managerId: 人.甲 },
      { userId: 人.甲, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总, bizRole: "director", line: "内贸" },
      { userId: 人.系, bizRole: "admin" },
    ],
  });
  await setSetting("business", { projectMode: true });
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: 日串(-1) }, 三态: { ...默认三态规则, 开: true } });
  // 24 个客户：各带 1 个项目，创建时间错开（有新有老，老的会进冷项目 / 回收 / 三态档），一部分有沟通记录、一部分一直没有
  for (let i = 0; i < 24; i++) {
    const 归 = i % 2 === 0 ? 人.乙 : 人.丙;
    const 老 = -(1 + ((i * 17) % 200));
    const c = await prisma.customer.create({ data: { name: `客户${String(i).padStart(2, "0")}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: 归, createdAt: 时刻(老) } });
    名字.set(c.id, `客户${String(i).padStart(2, "0")}`);
    const p = await prisma.project.create({
      data: {
        name: `项目${String(i).padStart(2, "0")}`, customerId: c.id, ownerId: 归, creatorId: 归, createdAt: 时刻(老),
        ...(i % 3 === 0 ? { nextStepAt: 时刻(3 + i, 15), nextStepText: `下一步${i}` } : {}),
      },
    });
    名字.set(p.id, `项目${String(i).padStart(2, "0")}`);
    if (i % 4 !== 3) await prisma.followUp.create({ data: { customerId: c.id, ownerId: 归, type: "PHONE", title: "", content: "沟通", status: "已完成", occurredAt: 时刻(老 + 5), createdAt: 时刻(老 + 5) } });
    if (i % 2 === 0) {
      const 日 = 2 + i * 2; // 分散在 60 天里
      await prisma.followPlan.create({ data: { subject: `回访${i}`, plannedAt: 时刻(日, 10), plannedOn: 日串(日), customerId: c.id, ownerId: 归, done: i % 6 === 0 } });
    }
  }
  // 一个离职账号手上的超期待确认交接（推系统管理员裁决那条）
  const 离 = (await prisma.user.create({ data: { email: "离职@sim", name: "离职", title: "", role: "SALES", password: "x", active: false } })).id;
  名字.set(离, "用户离");
  await prisma.entMember.create({ data: { userId: 离, bizRole: "sales" } });
  const hc = await prisma.customer.create({ data: { name: "客户交接", phone: "13900000000", salesOwnerId: 离, createdAt: 时刻(-60) } });
  名字.set(hc.id, "客户交接");
  await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 离, toUserId: 人.乙, byUserId: 人.系, status: "待确认", customerIds: JSON.stringify([hc.id]), createdAt: 时刻(-40) } });
}

const 去噪 = (s: string | null) =>
  (s ?? "")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => { const n = Math.round((Date.parse(`${d}T12:00:00+08:00`) - 时刻(0, 12).getTime()) / 天); return `D${n >= 0 ? "+" : ""}${n}`; })
    .replace(/c[a-z0-9]{24}/g, (id) => 名字.get(id) ?? "<id>");

async function 仿真(): Promise<{ 文: string; 行们: { 日: number; 用户: string; 种类: string; 标题: string; 正文: string; 键: string }[] }> {
  const 见过 = new Set<string>();
  const 出: string[] = [];
  const 行们: { 日: number; 用户: string; 种类: string; 标题: string; 正文: string; 键: string }[] = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  for (let d = 0; d < 总天数; d++) {
    for (const [时, 分] of [[0, 10], [9, 10]] as const) {
      vi.setSystemTime(时刻(d, 时, 分));
      忘掉到期提醒节流();
      启动夜扫(3_600_000);
      await 夜扫在跑();
      停夜扫();
      await 等通知推完();
    }
    const 新 = (await prisma.entNotice.findMany()).filter((n) => !见过.has(n.id));
    for (const n of 新) 见过.add(n.id);
    const 按人 = new Map<string, typeof 新>();
    for (const n of 新) (按人.get(n.userId) ?? 按人.set(n.userId, []).get(n.userId)!).push(n);
    const 段: string[] = [];
    for (const [uid, 们] of [...按人].sort((a, b) => (名字.get(a[0]) ?? a[0]).localeCompare(名字.get(b[0]) ?? b[0]))) {
      const 行 = 们.map((n) => ({ 种类: n.kind, 标题: 去噪(n.title), 正文: 去噪(n.body).replaceAll("\n", " / "), 链: 去噪(n.link), 键: 去噪(n.dedupeKey) }))
        .sort((a, b) => (a.种类 + a.标题 + a.正文).localeCompare(b.种类 + b.标题 + b.正文));
      for (const r of 行) {
        段.push(`  [${名字.get(uid) ?? "<人>"}] ${r.种类} | ${r.标题} | ${r.正文} | ${r.链}`);
        行们.push({ 日: d, 用户: 名字.get(uid) ?? "<人>", 种类: r.种类, 标题: r.标题, 正文: r.正文, 键: r.键 });
      }
    }
    出.push(`== D+${d} ==`, ...(段.length ? 段 : ["  (无新通知)"]));
  }
  vi.useRealTimers();
  return { 文: 出.join("\n") + "\n", 行们 };
}

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await resetDb();
  invalidateSettingsCache();
});
afterEach(async () => {
  停夜扫();
  await 夜扫在跑();
  await 等通知推完();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("通知确定性仿真：60 天", () => {
  it("两遍文本一致，且和 golden 一致", async () => {
    const t0 = Date.now();
    const 控台: string[] = [];
    for (const k of ["error", "warn", "log"] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { 控台.push(`${k}:${a.map((x) => (x instanceof Error ? x.message : String(x))).join(" ").slice(0, 160)}`); });
    await 种子();
    const 一 = await 仿真();
    await resetDb();
    invalidateSettingsCache();
    await 种子();
    const 二 = await 仿真();
    expect(二.文).toBe(一.文);

    // 异常扫描（只打印不断言）：同一人同一标题 + 正文在不同天重复出现 = 疑似重复发
    const 计 = new Map<string, number[]>();
    for (const r of 一.行们) (计.get(`${r.用户}|${r.种类}|${r.标题}|${r.正文}`) ?? 计.set(`${r.用户}|${r.种类}|${r.标题}|${r.正文}`, []).get(`${r.用户}|${r.种类}|${r.标题}|${r.正文}`)!).push(r.日);
    const 重 = [...计].filter(([, 日们]) => 日们.length > 1).map(([k, 日们]) => `${k} 出现在 D+${日们.join(",D+")}`);
    const 种类们 = [...new Set(一.行们.map((r) => r.种类))].sort();
    console.log(`[通知仿真] 耗时 ${Math.round((Date.now() - t0) / 1000)} 秒；通知 ${一.行们.length} 条；覆盖种类：${种类们.join("、")}；疑似重复 ${重.length} 组\n${重.join("\n")}`);

    const 文件 = path.resolve(__dirname, "golden/notif-sim-60d.txt");
    if (!fs.existsSync(文件)) {
      const 暂存 = path.join(os.tmpdir(), "notif-sim-golden.txt");
      fs.writeFileSync(暂存, 一.文);
      throw new Error(`golden 文件不存在：新文本已写到 ${暂存}，拷成 tests/golden/notif-sim-60d.txt。摘要：通知 ${一.行们.length} 条；种类 ${种类们.join("、")}；疑似重复 ${重.length} 组：${重.slice(0, 12).join("；")}。控制台 ${控台.length} 条，去重后前 12：${[...new Set(控台)].slice(0, 12).join("；")}`);
    }
    expect(一.文).toBe(fs.readFileSync(文件, "utf8"));
  }, 280_000);
});
