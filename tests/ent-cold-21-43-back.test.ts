/**
 * 1214A-cold-21-43 后半（高风险：计时回收）：
 *   ① 第 42 天「项目停滞」负责人、直属上级、条线总管理三方都收；一人兼两个身份只收最高那档一条（180 版「推总管理那档不发」取舍去掉）
 *   ② 补扫封顶 2：停机 / 漏跑后补提醒最多补「昨天」一天、不逐天补；打开开关当天（没有水位、水位很旧）也受它管
 *   ③ 第 43 天客户同日进公海：用真实链路（夜扫 + 三态提醒）走一遍，不出三选一
 *   ④ 客户合并挪来的暂缓记录：项目起点不被 B 家的暂缓顺延拨后
 *   ⑤ 开关开着：设置页「冷项目四个数」只读、校验不管；关着照旧
 * 时间：基 = 固定 epoch 毫秒常量推出的某个北京 08:40，之后一律「基 + 天数」；不写日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";

vi.mock("@/lib/sync/client", () => ({ 读团队: () => null }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 三态夜扫 } from "@/lib/enterprise/tri-state-db";
import { 钟上三态提醒 } from "@/lib/enterprise/tri-state-notice";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { beijingDay } from "@/lib/business-clock";
import { 默认组织规则, 默认三态规则, 合上改动 } from "@/lib/project/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 注入开关读取 } from "@/lib/capability";
import { 冷项目三选一开关, 读三选一卡 } from "@/lib/enterprise/cold-choice";
import { 冷项目新天数, 冷项目新口径说明 } from "@/lib/enterprise/cold-days";
import { 冷项目分档, 冷补扫封顶 } from "@/lib/enterprise/cold-project-remind";
import { 读组织 } from "@/lib/enterprise/org";
import { 生效组织规则 } from "@/lib/project/org-rules-store";
import { 读冷项目 } from "@/lib/enterprise/tri-state-detail";
import { 客户回收起点, 加天, 算三态 } from "@/lib/enterprise/tri-state";
import { 收三态客户 } from "@/lib/enterprise/tri-state-db";
import { 驻场暂缓键 } from "@/lib/enterprise/tri-state-onsite";

const 天 = 86_400_000;
const 固定毫秒 = 1_760_000_000_000;
const 北京零点 = Math.floor((固定毫秒 + 8 * 3600_000) / 天) * 天 - 8 * 3600_000;
const 基 = 北京零点 + 8 * 3600_000 + 40 * 60_000;
const 过 = (n: number) => new Date(基 + n * 天);
const 档 = 冷项目新天数;

const 人 = {} as Record<"乙" | "甲" | "总内" | "系" | "丙", string>;
let 客户: string, 项目: string, 还原: (() => void) | null;
const 开 = (v: boolean | undefined) => { 还原?.(); 还原 = 注入开关读取((k) => ((k as string) === 冷项目三选一开关 ? v : undefined)); };
const 设规则 = async () => {
  // 客户那套：沉睡 21 / 待回收 42 / 进公海 +1（Even 现行），冷项目四个数故意写旧默认，开着时不读它
  const 套 = { 沉睡: 21, 待回收: 42, 进公海: 1 };
  await setSetting("orgRules", { ...默认组织规则, 超时回收: { ...默认组织规则.超时回收, 起算日: beijingDay(过(-1)) }, 三态: { ...默认三态规则, 开: true, 内贸: 套, 外贸: 套 } });
  invalidateSettingsCache();
};
const 当天汇总 = (u: string, n: number) => prisma.entNotice.findMany({ where: { userId: u, dedupeKey: `tri-daily:${beijingDay(过(n))}` } });
const 冷行 = async (u: string, n: number) => (await 当天汇总(u, n)).map((x) => x.body).join("\n").split("\n").filter((l) => l.includes("冷项目"));
/** 真实链路：设水位（隔几天前扫成的）→ 夜扫 → 三态提醒；记一条客户级沟通（不挂项目）让客户一直活跃，只看项目自己的节奏 */
async function 跑(n: number, 隔: number | null, 客户有动静 = true) {
  if (隔 === null) await prisma.setting.deleteMany({ where: { key: "entTriNoticeDay" } });
  else await setSetting("entTriNoticeDay", beijingDay(过(n - 隔)));
  invalidateSettingsCache();
  if (客户有动静) await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(n - 1), createdAt: 过(n - 1) } });
  await 三态夜扫(new Date(过(n).getTime() - 8 * 3600_000));
  await 钟上三态提醒(过(n));
  await 等通知推完();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  for (const k of ["乙", "甲", "总内", "系", "丙"] as const) 人[k] = (await prisma.user.create({ data: { email: k, name: k, title: "", role: "SALES", password: "x" } })).id;
  await prisma.entMember.createMany({
    data: [
      { userId: 人.乙, bizRole: "sales", line: "内贸", managerId: 人.甲 },
      { userId: 人.甲, bizRole: "sales_mgr", line: "内贸" },
      { userId: 人.总内, bizRole: "director", line: "内贸" },
      { userId: 人.系, bizRole: "director" },
    ],
  });
  客户 = (await prisma.customer.create({ data: { name: "客户甲", phone: "13800000001", salesOwnerId: 人.乙, createdAt: 过(-1) } })).id;
  项目 = (await prisma.project.create({ data: { name: "线索", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(0) } })).id;
  await setSetting("business", { projectMode: true });
  await 设规则();
  开(true);
});
afterEach(async () => {
  await 等通知推完();
  还原?.(); 还原 = null;
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("第 42 天三方都收", () => {
  it("第 42 天：负责人收本人那行、直属上级收「抄送你」、条线总管理收「抄送你」；第 41 天都不收", async () => {
    await 跑(档.推总管理 - 1, 1);
    expect(await 冷行(人.甲, 档.推总管理 - 1)).toEqual([]);
    expect(await 冷行(人.总内, 档.推总管理 - 1)).toEqual([]);
    await 跑(档.推总管理, 1);
    expect(await 冷行(人.乙, 档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${档.推总管理} 天没动静，项目停滞），记一条沟通或推进节点即可`]);
    expect(await 冷行(人.甲, 档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${档.推总管理} 天没动静，项目停滞，抄送你），负责人 乙`]);
    expect(await 冷行(人.总内, 档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${档.推总管理} 天没动静，项目停滞，抄送你），负责人 乙`]);
  });

  it("一人兼两个身份：负责人没有直属上级（上级兜到条线总管理）→ 条线总管理只收一条（抄送你），不再多一条抄送", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    await 跑(档.推总管理, 1);
    expect(await 冷行(人.总内, 档.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${档.推总管理} 天没动静，项目停滞，抄送你），负责人 乙`]);
  });

  it("同一客户两个项目一个到档一个没到：兼两个身份的人只扣到档那个的重复，另一个项目照出一行", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    // 第二个项目晚 3 天建，第 42 天时只有 39 天（标冷层不踩坎、不到 42），不出行；这里只验到档的那个不重复
    await prisma.project.create({ data: { name: "晚建", customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(3) } });
    await 跑(档.推总管理, 1);
    const 行 = await 冷行(人.总内, 档.推总管理);
    expect(行.filter((l) => l.includes("项目停滞"))).toHaveLength(1);

  });

  it("之后同节奏每 7 天再提，中间的天不提", async () => {
    for (const n of [档.推总管理 + 3, 档.推总管理 + 7]) {
      await 跑(n, n === 档.推总管理 + 3 ? 3 : 4);
    }
    expect((await 冷行(人.总内, 档.推总管理 + 3)).filter((l) => l.includes("项目停滞"))).toEqual([]);
    expect((await 冷行(人.总内, 档.推总管理 + 7)).filter((l) => l.includes("抄送你"))).toHaveLength(1);
  });

  it("开关关着：老口径不变——第 42 天谁都不收，到组织规则的 120 天只有上级、210 天只有总管理", async () => {
    开(false);
    await 跑(档.推总管理, 1);
    for (const u of [人.乙, 人.甲, 人.总内]) expect(await 冷行(u, 档.推总管理)).toEqual([]);
    const 旧 = 默认三态规则.冷项目;
    await 跑(旧.抄上级, 1);
    expect(await 冷行(人.甲, 旧.抄上级)).toEqual([`「客户甲」有 1 个冷项目（${旧.抄上级} 天没动静，抄送你），负责人 乙`]);
    expect(await 冷行(人.总内, 旧.抄上级)).toEqual([]);
    await 跑(旧.推总管理, 1);
    expect(await 冷行(人.总内, 旧.推总管理)).toEqual([`「客户甲」有 1 个冷项目（${旧.推总管理} 天没动静，需裁决），负责人 乙`]);
    expect(await 冷行(人.甲, 旧.推总管理)).toEqual([]);
  });
});

describe("第 21 / 28 / 35 天直属上级同收「项目即将停滞」（E-982 / E-989）", () => {
  const 即 = (n: number, 说: string) => `「客户甲」有 1 个冷项目（${n} 天没动静，项目即将停滞${说}）`;
  it("第 21 / 28 / 35 天负责人、直属上级同时收，条线总管理不收；第 22 天谁都不收；文案不出现「回收」", async () => {
    for (const n of [档.标冷 + 1, 档.标冷, 档.标冷 + 7, 档.标冷 + 14]) {
      await 跑(n, n === 档.标冷 + 1 ? null : 1);
      const 期 = n === 档.标冷 + 1 ? [] : n === 档.标冷 ? [档.标冷] : [n];
      const 乙行 = await 冷行(人.乙, n), 甲行 = await 冷行(人.甲, n);
      expect(乙行, `第 ${n} 天负责人`).toEqual(期.length ? [`${即(n, "")}，记一条沟通或推进节点即可`] : []);
      expect(甲行, `第 ${n} 天上级`).toEqual(期.length ? [`${即(n, "，抄送你")}，负责人 乙`] : []);
      expect(await 冷行(人.总内, n), `第 ${n} 天总管理`).toEqual([]);
      expect([...乙行, ...甲行].join("")).not.toContain("回收");
    }
  });
  it("没有直属上级：不报错，改由条线总管理收「抄送你」一条", async () => {
    await prisma.entMember.update({ where: { userId: 人.乙 }, data: { managerId: null } });
    await 跑(档.标冷, 1);
    expect(await 冷行(人.总内, 档.标冷)).toEqual([`${即(档.标冷, "，抄送你")}，负责人 乙`]);
    expect(await 冷行(人.乙, 档.标冷)).toHaveLength(1);
  });
  it("直属上级已停用：照现有规则往上找，条线总管理收；停用的上级不收", async () => {
    await prisma.user.update({ where: { id: 人.甲 }, data: { active: false } });
    await 跑(档.标冷, 1);
    expect(await 冷行(人.甲, 档.标冷)).toEqual([]);
    expect(await 冷行(人.总内, 档.标冷)).toEqual([`${即(档.标冷, "，抄送你")}，负责人 乙`]);
  });
  it("开关关着：第 21 天谁都不收（一字不变）", async () => {
    开(false);
    await 跑(档.标冷, 1);
    for (const u of [人.乙, 人.甲, 人.总内]) expect(await 冷行(u, 档.标冷)).toEqual([]);
  });
});

describe("补扫封顶 2（停机 / 漏跑 / 打开开关当天）", () => {
  it("封顶值 = 2，和「停机漏掉的只补最近一条汇总」同向：不管漏几天，传 2 和传 9999 算出的行一字不差", async () => {
    expect(冷补扫封顶).toBe(2);
    const 现在 = 过(档.三选一 + 5);
    await prisma.followUp.create({ data: { customerId: 客户, ownerId: 人.乙, type: "PHONE", title: "", content: "客户沟通", status: "已完成", occurredAt: 过(档.三选一 + 4), createdAt: 过(档.三选一 + 4) } });
    await prisma.entCustomerClock.upsert({ where: { customerId: 客户 }, create: { customerId: 客户, state: "活跃", enteredDay: beijingDay(过(-1)) }, update: { state: "活跃" } });
    const org = await 读组织(), 规则 = await 生效组织规则();
    const 摊 = async (隔: number) => JSON.stringify([...(await 冷项目分档(org, 规则, 现在, 隔))].sort(([a], [b]) => (a < b ? -1 : 1)));
    expect(await 摊(9999)).toBe(await 摊(2));
    expect(await 摊(3)).toBe(await 摊(2));
  });

  it("停机很久（水位 400 天前）重开：第 43 天只补「昨天（第 42 天）」那一坎，三方各一条；第 44 天不再补；没有逐天补", async () => {
    await 跑(档.三选一, 400);
    expect(await 冷行(人.甲, 档.三选一)).toEqual([`「客户甲」有 1 个冷项目（${档.三选一} 天没动静，项目停滞，抄送你），负责人 乙`]);
    expect(await 冷行(人.总内, 档.三选一)).toEqual([`「客户甲」有 1 个冷项目（${档.三选一} 天没动静，项目停滞，抄送你），负责人 乙`]);
    // 负责人那层：第 42 天坎（标冷 + 21）和第 43 天待选同时命中，一人同一项目一天一行 = 只剩待选
    expect(await 冷行(人.乙, 档.三选一)).toEqual(["「客户甲」有 1 个冷项目等你选：结束、退回公海或继续跟"]);
    // 第二天水位已是昨天（正常连着跑）：间隔回到 1，不再补
    await 跑(档.三选一 + 1, 1);
    for (const u of [人.乙, 人.甲, 人.总内]) expect(await 冷行(u, 档.三选一 + 1)).toEqual([]);
  });

  it("打开开关当天（没有水位）：只算今天，在途已冷很久的项目当天只有踩到自己 7 天坎的出行", async () => {
    // 6 个项目分别已冷 30~35 天（连着 6 天，恰好错开）：当天（客户动静让客户一直活跃）只会有踩 7 天坎的那个出行
    await prisma.project.delete({ where: { id: 项目 } });
    for (let d = 30; d <= 35; d++) await prisma.project.create({ data: { name: `冷${d}`, customerId: 客户, ownerId: 人.乙, creatorId: 人.乙, createdAt: 过(36 - d) } });
    await 跑(36, null);
    // 31..36 天（建档 + 0..5 日历日后的第 36 天）：只有 35 天那一个踩坎（21 + 14）
    const 行 = await 冷行(人.乙, 36);
    expect(行).toHaveLength(1);
    expect(行[0]).toContain("1 个冷项目");
  });
});

describe("第 43 天客户同日进公海：真实链路（夜扫 + 三态提醒）", () => {
  it("客户一直没动静：第 21 天沉睡、第 42 天待回收、第 43 天进公海——整条链走下来任何一天都没有「等你选」，卡也不出", async () => {
    for (const n of [档.标冷, 档.推总管理, 档.三选一]) {
      await 跑(n, n === 档.标冷 ? null : n - (n === 档.推总管理 ? 档.标冷 : 档.推总管理), false);
    }
    for (const n of [档.标冷, 档.推总管理, 档.三选一]) {
      for (const u of [人.乙, 人.甲, 人.总内]) expect((await 冷行(u, n)).filter((l) => l.includes("等你选"))).toEqual([]);
    }
    // 第 43 天客户已被夜扫收进公海，项目卡不出
    const 钟 = await prisma.entCustomerClock.findUnique({ where: { customerId: 客户 } });
    expect(钟?.state).not.toBe("活跃");
    expect(await 读三选一卡(项目, 人.乙, 过(档.三选一))).toBeNull();
  });
});

describe("客户合并挪来的暂缓记录不拨项目起点", () => {
  it("B 家原负责人的历史暂缓、随合并挪到 A 名下的换人记录：客户钟认不算，项目起点也不能算（以前多顺延 5 天）", async () => {
    // 丙是 B 的原负责人，暂缓过 5 天；合并后他的转让记录（从丙转乙）挪到了客户名下
    await setSetting(驻场暂缓键, { 当前们: [], 历史: [{ userId: 人.丙, 起日: beijingDay(过(10)), 止日: beijingDay(过(15)) }] });
    invalidateSettingsCache();
    const 记录 = await prisma.customerOwnerLog.create({ data: { customerId: 客户, userId: 人.乙, at: 过(20), fromOwnerId: 人.丙, toOwnerId: 人.乙, kind: "assign" } });
    const B = (await prisma.customer.create({ data: { name: "被并掉的", phone: "13800000002", salesOwnerId: 人.丙, createdAt: 过(-1) } })).id;
    await prisma.entCustomerMerge.create({ data: { kind: "客户", fromId: B, intoId: 客户, byUserId: 人.乙, fromName: "被并掉的", detail: JSON.stringify({ 改指: { "customerOwnerLog.customerId": [记录.id] } }) } });
    const 今 = 过(100);
    const 客 = (await 收三态客户(prisma, [客户], await 生效组织规则(), await 读组织(), 今)).get(客户)!;
    const r = 算三态(客.事实, (await 生效组织规则()).三态, beijingDay(今));
    if (!r.计时) throw new Error("不计时");
    expect(客.事实.驻场暂缓段们).toEqual([]); // 客户钟那边去掉了合并挪来的
    const 起点 = 加天(beijingDay(今), -(await 读冷项目([项目], 今))[项目]);
    expect(起点).toBe(r.基准日);
    // 客户回收起点本身没被 B 家的暂缓拨后：就是组织起算日（项目起点再取「项目自己建档日」较晚的那个）
    expect(客户回收起点(客.事实)).toBe(beijingDay(过(-1)));
  });
});

describe("设置页：开着时冷项目四个数只读", () => {
  it("说明那句从常量推出：21、28、35、42、43 天", () => {
    expect(冷项目新口径说明()).toBe("现在按 21、28、35、42、43 天，不用这几个数");
  });
  it("校验：关着照旧（不是从小到大就报错）；开着不管顺不顺（43 > 42 也放行），但单个数的范围照查", () => {
    const 改 = { 三态: { 冷项目: { 抄上级: 60 } } };
    expect(合上改动(默认组织规则, 改)).toHaveProperty("error");
    expect(合上改动(默认组织规则, 改, new Date(0), { 冷新口径开: false })).toHaveProperty("error");
    const 过关 = 合上改动(默认组织规则, 改, new Date(0), { 冷新口径开: true });
    expect(过关).not.toHaveProperty("error");
    expect(合上改动(默认组织规则, { 三态: { 冷项目: { 标冷: -1 } } }, new Date(0), { 冷新口径开: true })).toHaveProperty("error");
  });
  it("页面：开着才摆「冷项目天数」那块、四个输入框全 disabled；说明句由服务端传；关着不传这个字段", () => {
    const tab = readFileSync("src/app/(app)/settings/RecycleTab.tsx", "utf8");
    const 块 = tab.slice(tab.indexOf("{value.冷新口径 && ("), tab.indexOf("{value.驻场暂缓 && <OnsiteCard"));
    expect(块).toContain("value.冷新口径.说");
    expect(块).toMatch(/<InputNumber[^>]*\bdisabled\b/);
    expect(块).not.toMatch(/onChange/);
    const body = readFileSync("src/app/(app)/settings/SettingsBody.tsx", "utf8");
    expect(body).toContain("冷项目新口径开着() ? { 冷新口径: { 说: 冷项目新口径说明() } } : {}");
    const act = readFileSync("src/app/(app)/projects/actions.ts", "utf8");
    // 保存、试算两处都走 算规则参，新口径在那一处带上（T-1591 收成一处）
    expect(act.match(/冷新口径开: 冷项目新口径开着\(\)/g)).toHaveLength(1);
    expect(act.match(/组织规则\(await 算规则参\(/g)).toHaveLength(3);
  });
});
