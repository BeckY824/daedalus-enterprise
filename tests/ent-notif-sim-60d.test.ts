/**
 * 通知确定性仿真（T-0086 / 确定性 T3，第一、二段）：编造种子库（5 个角色、24 个老客户 + 6 个超时回收客户 + 4 个冷项目客户 + 2 个进公海客户，不读正式库）+ 拨钟按天推 40 天
 * （第一段 60 天、两个点；第二段加 15:10 一个点，单文件要在 5 分钟内，天数缩到 40），
 * 每天用真钟的一遍（启动夜扫 → 夜扫在跑：夜扫 00:10 一遍、早上 09:10 一遍、下午 15:10 一遍）跑遍钟上所有按天提醒 / 通知生成入口，
 * 第二段补的触发：前 18 天三态关、超时回收开（将回收预告 / 回收）；第 18 天起三态开（沉睡 / 待回收 / 回收 / 冷项目 / 交接兜底）；
 * 审批类靠按天插入的固定动作（第 8 天 12:00 挂靠申请、第 10 天 12:00 合并申请，都是造一行库记录，不走页面），
 * 把每天各账号「新进的通知」（去 id / 日期 / 时间戳噪声）写成 golden 快照比对；整套再跑第二遍，两遍文本必须一致。
 * 时间：基 = 固定 epoch 毫秒常量推出的北京零点，之后一律「基 + 天数」；不写日历日期、不依赖真实今天；通知行 createdAt 是库里的真时刻，只用来排除、不进快照。
 * golden 在 tests/golden/notif-sim-60d.txt：业务行为有意改了就删掉它重生成（缺文件时本用例红并把全文打在日志里），评审时看 diff。
 * 本仿真只观察不修：重复发 / 漏发 / 跨点异常见用例末尾「异常扫描」打印，不在这里断言业务正确。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";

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
import { 仅记录用来源 } from "@/lib/project/system-created";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 时刻 = (n: number, 时 = 0, 分 = 0) => new Date(北京零点 + n * 天 + 时 * 3600_000 + 分 * 60_000);
const 日串 = (n: number) => 北京日(时刻(n, 12));
const 总天数 = 40;
const 三态开始日 = 18; // 前面是超时回收阶段（三态开着时项目超时回收不跑），这天起三态开
const 拨钟点 = [[0, 10], [9, 10], [15, 10]] as const;

type 名册 = Record<"乙" | "丙" | "甲" | "总" | "系", string>;
let 人: 名册;
let 名字: Map<string, string>;
let 客户号: Map<string, string>;
const 控台: string[] = [];
/** 有效沟通至少 4 个字（tri-state-quota 有效沟通最少字数）：第一段写的「沟通」两个字是无效沟通，三态钟不认，所有客户的钟都是从建档日起算 */
const 有效沟通文 = "电话沟通了报价和交货周期";

/** 起算日放到很早（-400）：不挡三态 / 冷项目的天数（第一段起算日 = -1，把所有客户的钟压成「从昨天起」，60 天里一个都走不到 90 天，所以三态一条通知都没有） */
async function 设规则(三态开: boolean) {
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 开: true, 起算日: 日串(-400) }, 三态: { ...默认三态规则, 开: 三态开 } });
  invalidateSettingsCache();
}

async function 种子() {
  人 = {} as 名册;
  名字 = new Map();
  客户号 = new Map();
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
      { userId: 人.系, bizRole: "director" }, // 系统管理员 = 总管理且不挂条线（org-core 是系统管理员of）；第一段写的 admin 不算系统管理员，交接兜底发给空名单
    ],
  });
  await setSetting("business", { projectMode: true });
  await 设规则(false);
  // 24 个客户：各带 1 个项目，创建时间错开（有新有老，老的会进冷项目 / 回收 / 三态档），一部分有沟通记录、一部分一直没有
  for (let i = 0; i < 24; i++) {
    const 归 = i % 2 === 0 ? 人.乙 : 人.丙;
    const 老 = -(1 + ((i * 17) % 200));
    const c = await prisma.customer.create({ data: { name: `客户${String(i).padStart(2, "0")}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: 归, createdAt: 时刻(老) } });
    名字.set(c.id, `客户${String(i).padStart(2, "0")}`);
    const p = await prisma.project.create({
      data: {
        name: `项目${String(i).padStart(2, "0")}`, customerId: c.id, ownerId: 归, creatorId: 归, createdAt: 时刻(老),
        source: 仅记录用来源, // 仅记录用：默认不进项目超时回收，老项目才不会第 0 天一次全收走
        ...(i % 3 === 0 ? { nextStepAt: 时刻(3 + i, 15), nextStepText: `下一步${i}` } : {}),
      },
    });
    名字.set(p.id, `项目${String(i).padStart(2, "0")}`);
    if (i % 4 !== 3) await prisma.followUp.create({ data: { customerId: c.id, ownerId: 归, type: "PHONE", title: "", content: 有效沟通文, status: "已完成", occurredAt: 时刻(老 + 5), createdAt: 时刻(老 + 5) } });
    if (i % 2 === 0) {
      const 日 = 2 + i * 2; // 分散在 60 天里
      await prisma.followPlan.create({ data: { subject: `回访${i}`, plannedAt: 时刻(日, 10), plannedOn: 日串(日), customerId: c.id, ownerId: 归, done: i % 6 === 0 } });
    }
  }
  // 超时回收组：6 个新项目（不带仅记录用），创建日 = 想要「将回收」预告那天 - 6（企业版默认 7 天）；预告日 D+2、5、8、11、14、16，回收日各 +1，都在三态开始前
  for (const [k, 预告日] of [2, 5, 8, 11, 14, 16].entries()) {
    const i = 24 + k;
    const 归 = k % 2 === 0 ? 人.乙 : 人.丙;
    const c = await prisma.customer.create({ data: { name: `客户${i}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: 归, createdAt: 时刻(预告日 - 6) } });
    名字.set(c.id, `客户${i}`);
    const p = await prisma.project.create({ data: { name: `项目${i}`, customerId: c.id, ownerId: 归, creatorId: 归, createdAt: 时刻(预告日 - 6) } });
    名字.set(p.id, `项目${i}`);
  }
  // 冷项目组：客户自己近期有沟通（客户钟一直活跃），项目挂着没记项目沟通：项目 -95 / -100 / -190 / -50 天前建
  for (const [k, 老] of [-95, -100, -190, -50].entries()) {
    const i = 30 + k;
    const 归 = k % 2 === 0 ? 人.乙 : 人.丙;
    const c = await prisma.customer.create({ data: { name: `客户${i}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: 归, createdAt: 时刻(老) } });
    名字.set(c.id, `客户${i}`);
    const p = await prisma.project.create({ data: { name: `项目${i}`, customerId: c.id, ownerId: 归, creatorId: 归, createdAt: 时刻(老), source: 仅记录用来源 } });
    名字.set(p.id, `项目${i}`);
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 归, type: "PHONE", title: "", content: 有效沟通文, status: "已完成", occurredAt: 时刻(-10), createdAt: 时刻(-10) } });
  }
  // 进公海组（补 T-0086 第三段覆盖缺口）：2 个更老的客户，最后一次有效沟通在第 -200 天（待回收节点 = 第 -20 天、进公海节点 = 第 +10 天），
  // 钟是「三态上线前就已经在跑」的旧钟：待回收、第 3 次提醒已发（最近一次第 -12 天），所以第 18 天三态开后第一遍夜扫就该自动进公海（走仿真入口，不直接调进公海）
  for (const [k, 归] of [人.乙, 人.丙].entries()) {
    const i = 34 + k;
    const c = await prisma.customer.create({ data: { name: `客户${i}`, phone: `1380000${String(i).padStart(4, "0")}`, salesOwnerId: 归, createdAt: 时刻(-260) } });
    名字.set(c.id, `客户${i}`);
    await prisma.followUp.create({ data: { customerId: c.id, ownerId: 归, type: "PHONE", title: "", content: 有效沟通文, status: "已完成", occurredAt: 时刻(-200), createdAt: 时刻(-200) } });
    await prisma.entCustomerClock.create({ data: { customerId: c.id, state: "待回收", enteredDay: 日串(-20), noticeCount: 3, lastNoticeDay: 日串(-12) } });
  }
  // 一个离职账号手上的超期待确认交接（推系统管理员裁决那条）
  const 离 = (await prisma.user.create({ data: { email: "离职@sim", name: "离职", title: "", role: "SALES", password: "x", active: false } })).id;
  名字.set(离, "用户离");
  await prisma.entMember.create({ data: { userId: 离, bizRole: "sales" } });
  const hc = await prisma.customer.create({ data: { name: "客户交接", phone: "13900000000", salesOwnerId: 离, createdAt: 时刻(-60) } });
  名字.set(hc.id, "客户交接");
  await prisma.entHandover.create({ data: { kind: "离职", way: "客户", fromUserId: 离, toUserId: 人.乙, byUserId: 人.系, status: "待确认", customerIds: JSON.stringify([hc.id]), createdAt: 时刻(-40) } });
  for (const c of await prisma.customer.findMany({ select: { id: true, name: true } })) 客户号.set(c.name, c.id);
}

/** 按天插入的固定动作（拨钟走到这个时刻前先做）：审批类靠它造一行库记录；规则切换也在这里 */
async function 当天动作(d: number) {
  if (d === 8) {
    // 挂靠申请：乙申请看丙名下「客户07」，没人审；下一遍夜扫（15:10）把没审完的挂靠关掉并通知申请人
    await prisma.entDupeHit.create({ data: { userId: 人.乙, keyType: "客户名", keyValue: "客户07", customerId: 客户号.get("客户07")!, ownerId: 人.丙, action: "申请挂靠", actionAt: 时刻(d, 12), status: "待处理", approverId: 人.丙, result: "拦截" } });
  }
  if (d === 10) {
    // 合并申请：乙要把「客户05」并进「客户09」，丙是要同意的人；到期时刻 = D+12 12:00，15:10 那遍记已失效、通知发起人和同意人
    const r = await prisma.entMergeRequest.create({ data: { fromId: 客户号.get("客户05")!, intoId: 客户号.get("客户09")!, byUserId: 人.乙, snapshot: "{}", at: 时刻(d, 12), expiresAt: 时刻(12, 12) } });
    await prisma.entMergeApprover.create({ data: { requestId: r.id, userId: 人.丙, why: JSON.stringify(["留下客户负责人"]) } });
  }
}

const 去噪 = (s: string | null) =>
  (s ?? "")
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, (d) => { const n = Math.round((Date.parse(`${d}T12:00:00+08:00`) - 时刻(0, 12).getTime()) / 天); return `D${n >= 0 ? "+" : ""}${n}`; })
    .replace(/c[a-z0-9]{24}/g, (id) => 名字.get(id) ?? "<id>");

async function 仿真(): Promise<{ 文: string; 行们: { 日: number; 用户: string; 种类: string; 标题: string; 正文: string; 键: string }[] }> {
  const 见过 = new Set<string>();
  let 上钟行 = "";
  控台.length = 0;
  const 出: string[] = [];
  const 行们: { 日: number; 用户: string; 种类: string; 标题: string; 正文: string; 键: string }[] = [];
  vi.useFakeTimers({ toFake: ["Date"] });
  for (let d = 0; d < 总天数; d++) {
    for (const [时, 分] of 拨钟点) {
      if (时 === 15) { vi.setSystemTime(时刻(d, 12)); await 当天动作(d); } // 动作放在 09:10 和 15:10 之间
      vi.setSystemTime(时刻(d, 时, 分));
      忘掉到期提醒节流();
      启动夜扫(3_600_000);
      await 夜扫在跑();
      停夜扫();
      await 等通知推完();
    }
    if (d === 三态开始日 - 1) await 设规则(true); // 当天最后一个点之后切：次日 00:10 第一遍就是三态开着
    // T-0667：到期 / 逾期的记号行（dueitem:）不进铃铛，仿真只看铃铛上有的（合并行照常在内）
    const 新 = (await prisma.entNotice.findMany({ where: { NOT: { dedupeKey: { startsWith: "dueitem:" } } } })).filter((n) => !见过.has(n.id));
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
    const 钟们 = await prisma.entCustomerClock.groupBy({ by: ["state"], _count: { _all: true } });
    const 钟行 = 钟们.length ? `  [三态钟] ${钟们.sort((a, b) => a.state.localeCompare(b.state)).map((x) => `${x.state} ${x._count._all}`).join(" / ")}` : "";
    if (钟行 && 钟行 !== 上钟行) 段.push(钟行);
    上钟行 = 钟行;
    出.push(`== D+${d} ==`, ...(段.length ? 段 : ["  (无新通知)"]));
  }
  vi.useRealTimers();
  // 页脚：各种类条数、三态里带「冷项目」的条数、交接 / 审批两张表的终态、控制台吞下的报错 / 警告（去重）；都是确定的，两遍必须一致
  const 数 = new Map<string, number>();
  for (const r of 行们) 数.set(r.种类, (数.get(r.种类) ?? 0) + 1);
  // 补跑日志「客户三态算了 N 位（换状态 M、自动进公海 K）」：每遍起钟都写一条，取最大「算了」、累加「换状态」「自动进公海」
  const 三态们 = 控台.map((x) => /客户三态算了 (\d+) 位（换状态 (\d+)、自动进公海 (\d+)）/.exec(x)).filter((m): m is RegExpExecArray => !!m);
  const 三态日志 = 三态们.length ? `写了 ${三态们.length} 条；算了最大 ${Math.max(...三态们.map((m) => +m[1]))} 位；换状态累计 ${三态们.reduce((a, m) => a + +m[2], 0)}；自动进公海累计 ${三态们.reduce((a, m) => a + +m[3], 0)}` : "无";
  const 交接 = await prisma.entHandover.findMany({ select: { status: true } });
  const 挂靠 = await prisma.entDupeHit.findMany({ select: { status: true } });
  const 合并 = await prisma.entMergeRequest.findMany({ select: { status: true } });
  const 汇 = (们: { status: string }[]) => (们.map((x) => x.status).sort().join("、") || "无");
  出.push(
    "== 页脚 ==",
    `  各种类条数：${[...数].sort((a, b) => a[0].localeCompare(b[0])).map(([k, n]) => `${k} ${n}`).join("；")}`,
    `  三态类里带「冷项目」：${行们.filter((r) => r.种类 === "三态" && (r.标题 + r.正文).includes("冷项目")).length} 条`,
    `  交接终态：${汇(交接)}；挂靠终态：${汇(挂靠)}；合并申请终态：${汇(合并)}`,
    `  三态夜扫（读补跑日志）：${三态日志}`,
  );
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

describe("通知确定性仿真：40 天、三个拨钟点", () => {
  it("两遍文本一致，且和 golden 一致", async () => {
    const t0 = Date.now();
    for (const k of ["error", "warn", "log"] as const) vi.spyOn(console, k).mockImplementation((...a: unknown[]) => { 控台.push(`${k}:${a.map((x) => (x instanceof Error ? x.message : String(x))).join(" ").slice(0, 400)}`); });
    await 种子();
    const 一 = await 仿真();
    const 一控台 = [...控台];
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
      throw new Error(`golden 文件不存在：新文本已写到 ${暂存}，拷成 tests/golden/notif-sim-60d.txt。\n==全文 gzip+base64（mini 日志每例只留 30 行，所以压成几行；解码：base64 -d | gunzip）==\n${(zlib.gzipSync(一.文).toString("base64").match(/.{1,1500}/g) ?? []).join("\n")}\n==结束==\n控制台（去重，不含补跑日志；一次性警告两遍里只第一遍有，所以不进 golden）：${[...new Set(一控台.filter((x) => !x.startsWith("log:[定时补跑]")).map((x) => 去噪(x)))].slice(0, 20).join(" ‖ ") || "无"}\n摘要：通知 ${一.行们.length} 条；种类 ${种类们.join("、")}；疑似重复 ${重.length} 组：${重.slice(0, 12).join("；")}。`);
    }
    expect(一.文).toBe(fs.readFileSync(文件, "utf8"));
  }, 280_000);
});
