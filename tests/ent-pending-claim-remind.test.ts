/**
 * 待认领提醒（E-885，pending-claim-remind*.ts）：开关默认关；打开记打开时刻；满 14 天提醒本人、之后每 7 天再提、满 28 天抄直属上级；
 * 渠道运营名下的发市场管理；销售管理名下写「请跟进或分下去」；项目页「待认领」筛选（pc=1 / pc=14）。
 * 时钟：基 = 真实 Date.now()，期望值按「基 + N 个北京日」推，不写死日历日期。
 */
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache, getSetting } from "@/lib/settings";
import { beijingDay } from "@/lib/business-clock";
import { 注入待认领起点 } from "./helpers/pending-claim-start";
import { 补建批次 } from "@/lib/project-core/system-created";
import { 读组织 } from "@/lib/biz-core/org";
import { 读项目列表 } from "@/lib/project/list";
import { 钟上待认领提醒 } from "@/lib/enterprise/pending-claim-remind";
import { 写待认领提醒开关, 待认领提醒开着, 待认领筛条件 } from "@/lib/biz-core/pending-claim-remind-db";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 待认领提醒开关key, 待认领提醒起点key, 满几天, 今天命中, 隔几天, 补扫间隔, 待认领间隔封顶, 满N天的界, 起算时刻, 谁收, 认待认领筛, 待认领筛选项of } from "@/lib/biz-core/pending-claim-remind-core";

const 基 = new Date(Date.now()); // 冻结在测试开始时刻，下面一律按它加偏移
const 日 = 86_400_000;
/** 基所在北京日 + n 天的北京正午（过了 08:00 的钟点） */
const 京午 = (n: number) => new Date(`${beijingDay(new Date(基.getTime() + n * 日))}T12:00:00+08:00`);

let 序 = 0;
const 人 = async (name: string, bizRole: string) => {
  const u = await prisma.user.create({ data: { email: `${name}@t`, password: "x", name, role: "SALES" } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole } });
  return u.id;
};
const 带上级 = (id: string, managerId: string) => prisma.entMember.update({ where: { userId: id }, data: { managerId } });
const 补建 = async (ownerId: string, 建于?: Date) => {
  const c = await prisma.customer.create({ data: { name: `客${++序}`, phone: `139${String(序).padStart(8, "0")}`, salesOwnerId: ownerId } });
  return prisma.project.create({
    data: { customerId: c.id, name: `项${序}`, phase: "线索", node: "潜客培育", ownerId, creatorId: "system", importBatch: 补建批次, ...(建于 ? { createdAt: 建于 } : {}) },
  });
};
const 通知 = (userId: string) => prisma.entNotice.findMany({ where: { userId, kind: "待认领" }, orderBy: { createdAt: "asc" } });

let 销售: string, 管: string, 渠运: string, 市管: string;

beforeEach(async () => {
  vi.stubEnv("CRM_ENTERPRISE", "1");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(基);
  await resetDb();
  invalidateSettingsCache();
  注入待认领起点();
  管 = await 人("管", "sales_mgr");
  销售 = await 人("销", "sales");
  渠运 = await 人("渠", "channel_ops");
  市管 = await 人("市", "marketing_mgr");
  await 带上级(销售, 管);
});
afterAll(async () => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  await prisma.$disconnect();
});

describe("纯函数", () => {
  it("满几天按北京日；14、21、28 当天命中，其余不命中", () => {
    expect(满几天(基, 京午(14))).toBe(14);
    expect([13, 14, 15, 20, 21, 22, 28, 35].map((n) => 今天命中(n))).toEqual([false, true, false, false, true, false, true, true]);
  });
  it("补扫：隔了几天就看 (水位日, 今天] 之间跨没跨过 14 + 7k；没水位只算今天", () => {
    expect(今天命中(15, 2)).toBe(true); // 14 那天没扫，15 天补
    expect(今天命中(15, 1)).toBe(false);
    expect(今天命中(22, 2)).toBe(true); // 21 跨过
    expect(今天命中(20, 3)).toBe(false); // (17, 20] 没有坎
    expect(今天命中(13, 5)).toBe(false);
    const d0 = beijingDay(基), d2 = beijingDay(new Date(基.getTime() + 2 * 日));
    expect([隔几天(null, d2), 隔几天(d0, d2), 隔几天(d2, d2)]).toEqual([1, 2, 1]);
  });
  it("水位落后很久：一次运行最多补一周内的坎，不是全量；被跳过的 7 天内再命中；间隔 1 和缺水位与改前一致", () => {
    const 日0 = beijingDay(基), 偏日 = (n: number) => beijingDay(new Date(基.getTime() + n * 日)); // 偏移全从基派生
    const 全 = Array.from({ length: 21 }, (_, i) => 14 + i); // 每天各有一条存量（天数 14 + i）
    const 间隔 = 补扫间隔(日0, 日0, 偏日(30)); // 水位落后 30 天
    expect(间隔).toBe(待认领间隔封顶);
    const 落后 = 全.filter((d) => 今天命中(d, 间隔));
    expect(落后).toEqual(全.filter((d) => (d - 14) % 7 < 待认领间隔封顶));
    expect(落后.length).toBeLessThan(全.length);
    for (const d of 全.filter((x) => !落后.includes(x))) {
      const 再 = Array.from({ length: 7 }, (_, k) => d + 1 + k).find((x) => 今天命中(x, 1));
      expect(再).toBeDefined();
    }
    // 水位正常：间隔 1..6 原样；缺水位：按打开日不封顶
    for (let 隔 = 1; 隔 <= 6; 隔++) expect(补扫间隔(偏日(9), 日0, 偏日(9 + 隔))).toBe(隔);
    expect(补扫间隔(null, 日0, 偏日(20))).toBe(20);
    for (let d = 10; d <= 60; d++) expect(今天命中(d, 补扫间隔(偏日(8), 日0, 偏日(9)))).toBe(今天命中(d, 1));
  });
  it("起算时刻取晚的；满 N 天的界：恰好满 N 天那个北京日的项目在界内、少一天的在界外", () => {
    expect(起算时刻(new Date(基.getTime() + 日), 基).getTime()).toBe(基.getTime() + 日);
    expect(起算时刻(new Date(基.getTime() - 日), 基).getTime()).toBe(基.getTime());
    const 界 = 满N天的界(14, 京午(14));
    expect(基.getTime() < 界.getTime()).toBe(true);
    expect(京午(1).getTime() < 界.getTime()).toBe(false);
  });
  it("地址栏参数只认 1 / 14", () => {
    expect([认待认领筛("1", true), 认待认领筛("14", true), 认待认领筛("7", true), 认待认领筛(undefined, true)]).toEqual(["1", "14", "", ""]);
    // 开关关着：pc=14 当没填，pc=1 照常
    expect([认待认领筛("14", false), 认待认领筛("1", false)]).toEqual(["", "1"]);
    expect(待认领筛选项of(false).map((o) => o.value)).toEqual(["", "1"]);
    expect(待认领筛选项of(true).map((o) => o.value)).toEqual(["", "1", "14"]);
  });
  it("谁收：渠运发市场管理（本人不收）；销售发本人、满 28 天抄直属上级", async () => {
    const org = await 读组织();
    expect(谁收(org, 渠运)).toEqual({ 给: [市管], 抄: [], 渠运: true });
    expect(谁收(org, 销售)).toEqual({ 给: [销售], 抄: [管], 渠运: false });
  });
});

describe("开关", () => {
  it("默认关；打开记打开时刻（运行时取此刻）；关掉不动起点", async () => {
    expect(await 待认领提醒开着()).toBe(false);
    expect(await getSetting(待认领提醒起点key)).toBeNull();
    await 写待认领提醒开关(true);
    invalidateSettingsCache();
    expect(await 待认领提醒开着()).toBe(true);
    expect(new Date((await getSetting<string>(待认领提醒起点key))!).getTime()).toBe(基.getTime());
    await 写待认领提醒开关(false);
    invalidateSettingsCache();
    expect(await getSetting(待认领提醒开关key)).toBe(false);
  });
});

describe("钟上扫", () => {
  it("开关关着：满多久都不发、不写水位", async () => {
    await 补建(销售);
    expect((await 钟上待认领提醒(京午(14))).通知).toBe(0);
    expect(await prisma.entNotice.count({ where: { kind: "待认领" } })).toBe(0);
  });

  it("14 天提醒本人（数是所有满 14 天的）、同一天不重发、第 21 天再提、第 28 天抄直属上级；不改项目", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    const a = await 补建(销售);
    await 补建(销售);
    expect((await 钟上待认领提醒(京午(13))).通知).toBe(0);
    expect((await 钟上待认领提醒(京午(14))).通知).toBe(1);
    const n = await 通知(销售);
    expect(n).toHaveLength(1);
    expect(n[0].title).toBe("你有 2 个待认领超过 14 天");
    expect(n[0].link).toBe(`/projects?pc=14&ownerId=${销售}`);
    expect(await 通知(管)).toHaveLength(0);
    expect((await 钟上待认领提醒(京午(14))).通知).toBe(0); // 同一天
    expect((await 钟上待认领提醒(京午(15))).通知).toBe(0);
    expect((await 钟上待认领提醒(京午(21))).通知).toBe(1);
    expect((await 钟上待认领提醒(京午(28))).通知).toBe(2);
    const 上 = await 通知(管);
    expect(上).toHaveLength(1);
    expect(上[0].body).toContain("销 名下有 2 个待认领超过 28 天仍没动（抄送你）");
    expect(上[0].link).toBe(`/projects?pc=14&ownerId=${销售}`); // 被抄的人
    expect(await 通知(销售)).toHaveLength(3);
    const 后 = await prisma.project.findUnique({ where: { id: a.id } });
    expect(后).toMatchObject({ ownerId: 销售, pooledAt: null, result: null });
  });

  it("边界：13 天不发、14 发、20 不发、21 发、28 抄上级（每天都扫，水位逐日前进）", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售);
    const 发 = [] as number[];
    for (let n = 13; n <= 28; n++) if ((await 钟上待认领提醒(京午(n))).通知 > 0) 发.push(n);
    expect(发).toEqual([14, 21, 28]);
    expect(await 通知(管)).toHaveLength(1);
  });

  it("补扫：14 天那晚没跑，次日补发一次，再往后不重复", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售);
    expect((await 钟上待认领提醒(京午(13))).通知).toBe(0); // 水位 = 13 天
    expect((await 钟上待认领提醒(京午(15))).通知).toBe(1); // 14 那天没扫：15 天补发
    expect((await 钟上待认领提醒(京午(16))).通知).toBe(0);
    expect((await 钟上待认领提醒(京午(21))).通知).toBe(1);
    expect(await 通知(销售)).toHaveLength(2);
  });

  it("水位落后 8 天以上：封顶 6，当天命中的发、相位恰在 6 天前的当天不发次日发；同一人同一天只有一条", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售);
    await 补建(销售); // 同一人两条同相位：只合成一条汇总
    await 补建(管, 京午(1)); // 打开后第 1 天建档：起算晚一天，坎在第 15 / 22 天
    expect((await 钟上待认领提醒(京午(13))).通知).toBe(0); // 水位 = 13 天
    // 停摆到第 21 天：间隔 8，封顶 6 → 只补 (15, 21]；销售的坎在 21 命中；管的坎在 15，落在窗外
    expect((await 钟上待认领提醒(京午(21))).通知).toBe(1);
    const 销 = await 通知(销售);
    expect(销).toHaveLength(1);
    expect(销[0].body).toContain("你有 2 个待认领超过 14 天");
    expect(await 通知(管)).toHaveLength(0);
    // 次日：间隔回到 1，管的第 21 天满 → 提；销售同一个坎不重复
    expect((await 钟上待认领提醒(京午(22))).通知).toBe(1);
    expect(await 通知(管)).toHaveLength(1);
    expect(await 通知(销售)).toHaveLength(1);
  });

  it("渠运兼市场管理：自己那行用本人写法，另一位市场管理照常收「渠道运营 兼」", async () => {
    const 兼 = await 人("兼", "channel_ops");
    await prisma.entMember.update({ where: { userId: 兼 }, data: { bizRole: "channel_ops,marketing_mgr" } });
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(兼);
    await 钟上待认领提醒(京午(14));
    const 自 = await 通知(兼);
    expect(自).toHaveLength(1);
    expect(自[0].body).toContain("你有 1 个待认领超过 14 天");
    expect(自[0].body).not.toContain("渠道运营 兼");
    const 市 = await 通知(市管);
    expect(市).toHaveLength(1);
    expect(市[0].body).toContain("渠道运营 兼 名下有 1 个待认领超过 14 天");
  });

  it("从没有水位：补扫间隔按「今天 − 打开日」算，打开后头几天没扫到也不漏第 14 天", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售);
    expect((await 钟上待认领提醒(京午(15))).通知).toBe(1); // 第一次扫就在第 15 天：14 天那坎补发
    expect(await 通知(销售)).toHaveLength(1);
  });

  it("打开之后才建的从建档那天起算；存量不被它带着提前", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售, new Date(基.getTime() - 100 * 日)); // 存量：从打开起算
    await 补建(销售, new Date(基.getTime() + 5 * 日)); // 打开后新建：第 19 天才满 14
    expect((await 钟上待认领提醒(京午(14))).通知).toBe(1);
    expect((await 通知(销售))[0].title).toBe("你有 1 个待认领超过 14 天");
    expect((await 钟上待认领提醒(京午(19))).通知).toBe(1); // 命中：第二个满 14 天，数 = 2
    expect((await 通知(销售))[1].title).toBe("你有 2 个待认领超过 14 天");
  });

  it("渠道运营名下的发给市场管理，本人不收；销售管理名下提醒本人并写「请跟进或分下去」", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(渠运);
    await 补建(管);
    await 钟上待认领提醒(京午(14));
    expect(await 通知(渠运)).toHaveLength(0);
    const 市 = await 通知(市管);
    expect(市).toHaveLength(1);
    expect(市[0].body).toContain("渠道运营 渠 名下有 1 个待认领超过 14 天");
    expect(市[0].link).toBe(`/projects?pc=14&ownerId=${渠运}`);
    const 销管 = await 通知(管);
    expect(销管[0].body).toContain("请跟进或分下去");
  });

  it("负责人已停用：直属上级代收，14 天档写超过 14 天、28 天档写超过 28 天，句末都注明账号已停用", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售);
    await prisma.user.update({ where: { id: 销售 }, data: { active: false } });
    await 钟上待认领提醒(京午(14));
    const 十四 = await 通知(管);
    expect(十四).toHaveLength(1);
    expect(十四[0].body).toBe("销 名下有 1 个待认领超过 14 天（账号已停用，需你代为安排）");
    // E-945 二：只代收一位已停用同事的，点进去去离职交接看板并定位到那位（不再是项目页待认领筛选）
    expect(十四[0].link).toBe(`/projects/handover?focus=${销售}`);
    for (const d of [15, 21, 22, 27]) await 钟上待认领提醒(京午(d));
    await 钟上待认领提醒(京午(28));
    const 全 = await 通知(管);
    expect(全[全.length - 1].body).toBe("销 名下有 1 个待认领超过 28 天仍没动（账号已停用，需你代为安排）");
  });

  it("负责人已停用：一条超 28 天、一条在 14–28 天之间，代收两档条数都写，标题和总数算 2 个", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    await 补建(销售);
    await 补建(销售, new Date(基.getTime() + 10 * 日));
    await prisma.user.update({ where: { id: 销售 }, data: { active: false } });
    for (let d = 14; d <= 28; d++) await 钟上待认领提醒(京午(d));
    const 全 = await 通知(管);
    const 末 = 全[全.length - 1];
    expect(末.body).toBe("销 名下有 2 个待认领超过 14 天，其中 1 个超过 28 天仍没动（账号已停用，需你代为安排）");
    expect(末.title).toBe("待认领提醒：2 个超过 14 天");
  });

  it("有人记了沟通就掉出待认领：不再提醒", async () => {
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    const p = await 补建(销售);
    await prisma.followUp.create({ data: { customerId: p.customerId, ownerId: 销售, content: "x", type: "PHONE", title: "新沟通" } });
    expect((await 钟上待认领提醒(京午(14))).通知).toBe(0);
  });
});

describe("项目页「待认领」筛选", () => {
  it("pc=1 列待认领；pc=14 只列满 14 天的（开关开着）；开关关着 pc=14 一条不列", async () => {
    const 旧 = await 补建(销售);
    const 非 = await prisma.project.create({ data: { customerId: 旧.customerId, name: "普通", phase: "线索", node: "潜客培育", ownerId: 销售, creatorId: 销售 } });
    const 数 = async (pc: "1" | "14", 现在: Date) => (await prisma.project.findMany({ where: await 待认领筛条件(pc, 现在), select: { id: true } })).map((x) => x.id);
    expect(await 数("1", 京午(0))).toEqual([旧.id]);
    expect(await 数("1", 京午(0))).not.toContain(非.id);
    expect(await 数("14", 京午(14))).toEqual([]); // 开关关着
    await 写待认领提醒开关(true, 基);
    invalidateSettingsCache();
    expect(await 数("14", 京午(13))).toEqual([]);
    expect(await 数("14", 京午(14))).toEqual([旧.id]);
  });

  it("读项目列表：开关关着 pc=14 当没填（filters.pc 回空、不出空列表），pc=1 照常；开着 pc=14 有效", async () => {
    const 总 = await prisma.user.create({ data: { email: "boss@t", password: "x", name: "总", role: "ADMIN" } });
    await prisma.entMember.create({ data: { userId: 总.id, bizRole: "director" } });
    const 旧 = await 补建(销售, new Date(基.getTime() - 100 * 日));
    const 读 = (pc: string) => 读项目列表({ id: 总.id, name: "总", role: "ADMIN" }, { pc }, 公海超时收回);
    expect((await 读("1")).filters.pc).toBe("1");
    expect((await 读("1")).行.map((r) => r.id)).toContain(旧.id);
    const 关 = await 读("14");
    expect(关.filters.pc).toBe("");
    expect(关.行.map((r) => r.id)).toContain(旧.id);
    expect(关.待认领提醒开).toBe(false);
    await 写待认领提醒开关(true, new Date(基.getTime() - 30 * 日));
    invalidateSettingsCache();
    const 开 = await 读("14");
    expect(开.filters.pc).toBe("14");
    expect(开.待认领提醒开).toBe(true);
    expect(开.行.map((r) => r.id)).toContain(旧.id);
  });
});
