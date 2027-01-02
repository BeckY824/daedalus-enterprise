/**
 * T-0886 审后返修：线索验证时限的提醒，话和链接要和收件人自己的页面对得上。
 * 每条都用收件人的身份真读一遍页面再比：
 *   - 链到项目页的：打得开（不是 404）；正文引的按钮 = 页面给他的那几个（load.ts 我能 / 线索验证代判），页面没给的不写；
 *   - 打不开项目的复核人（按客户创建人找到的市场成员和他的直属市场管理、无主线索复核人）：链到 /projects，「待复核的线索」里真有这一条、真能判。
 * 时刻都是注入的钟，按「基准周三」算，不写死日历日期。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "a@x", role: "SALES", title: "", avatar: null as string | null } }));
vi.mock("next/headers", async (原) => ({ ...(await 原<object>()), cookies: async () => { throw new Error("不在请求里"); } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), requireUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
vi.mock("@/lib/llm", () => ({ llmEnabled: async () => false }));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/app/(app)/projects/[id]/ProjectDetail", () => ({ default: () => null }));
vi.mock("@/components/project/SameNumberBanner", () => ({ default: () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 北京日, 北京日期 } from "./helpers/beijing-date";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 规则 } from "@/lib/biz-core/rules";
import { 是工作日 } from "@/lib/biz-core/cn-workday";
import { 无主线索复核人键 } from "@/lib/project-core/org-core";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 超时转生效key } from "@/lib/enterprise/reply-overdue";
import { 销售初判, 市场复核, 读线索验证 } from "@/lib/project/lead-verify";
import { 创建人代判 } from "@/lib/project/lead-verify-creator";
import { 痕一行 } from "@/lib/project/list";
import { 验证待办通知 } from "@/lib/enterprise/notice-sources";
import { 验证时限扫一遍, 验证时限通知种类, 补发生效key } from "@/lib/flows/lead-verify-timeout";
import { 验证时限生效key, 初判计时生效key, 九十拍生效key } from "@/lib/project-core/lead-verify-timeout";
import ProjectPage from "@/app/(app)/projects/[id]/page";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 读项目列表 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";

const 日加 = (日: string, n: number) => 北京日(new Date(Date.parse(`${日}T12:00:00+08:00`) + n * 86400e3));
/** 从北京今天往后第一个周三，前后几天都没有法定假日 / 调休 */
const 基准周三 = (() => {
  for (let 日 = 北京日期(0), i = 0; i < 400; i++, 日 = 日加(日, 1)) {
    if (new Date(`${日}T00:00:00Z`).getUTCDay() !== 3) continue;
    if ([-2, -1, 0, 1, 2].every((n) => 是工作日(日加(日, n)))) return 日;
  }
  throw new Error("找不到符合条件的基准周三");
})();
const 点 = (hm: string) => new Date(`${基准周三}T${hm}:00+08:00`);
const 建于 = 点("10:00");
const 旧步名 = /初判|终验|终判|市场复核|落定/;

let 序 = 0;
let 系统管: string, 市管: string, 市场: string, 销管: string, 销售: string, 别的销售: string;
async function 人(name: string, bizRole: string, managerId: string | null = null, active = true) {
  const id = (await prisma.user.create({ data: { email: `${name}@t`, name, title: "", role: bizRole === "director" ? "ADMIN" : "SALES", password: "x", active } })).id;
  await prisma.entMember.create({ data: { userId: id, bizRole, managerId } });
  return id;
}
async function 线索(creatorId: string, 补: Record<string, unknown> = {}, 客户创建人: string = creatorId) {
  序++;
  const c = (await prisma.customer.create({ data: { name: `客户${序}`, phone: `1390000${String(序).padStart(4, "0")}`, salesOwnerId: 销售, creator: { create: { userId: 客户创建人 } } } })).id;
  return (await prisma.project.create({ data: { name: `线索${序}`, customerId: c, ownerId: 销售, creatorId, phase: "线索", node: "线索验证", source: "repeat-inquiry", createdAt: 建于, ...补 } })).id;
}
/** 停在某一步、那一步从 10:00 起算 */
async function 等(id: string, 步: "市场复核" | "销售终验" | "总管理终判") {
  await prisma.entLeadVerify.create({ data: {
    projectId: id, pending: 步, verdict: "初验无效", invalidReason: "联系方式无效", verifiedById: 销售, verifiedAt: 建于,
    ...(步 === "销售终验" ? { reviewResult: "有效", reviewedAt: 建于 } : {}), ...(步 === "总管理终判" ? { salesAck: "提交异议", ackedAt: 建于 } : {}),
  } });
}
/** 走到那一刻：系统钟也拨过去（页面判 90 分钟用的是当下），新记的通知时刻改成那一刻 */
async function 扫到(hm: string) {
  for (const t of ["10:30", "11:00", "11:30", "11:31"]) {
    if (t > hm) break;
    vi.setSystemTime(点(t));
    const 旧 = (await prisma.entNotice.findMany({ select: { id: true } })).map((n) => n.id);
    await 验证时限扫一遍(点(t));
    await prisma.entNotice.updateMany({ where: { id: { notIn: 旧 } }, data: { createdAt: 点(t) } });
  }
}
const 收到 = (谁: string) => prisma.entNotice.findMany({ where: { userId: 谁, kind: 验证时限通知种类 }, orderBy: { createdAt: "asc" } });
const 当 = <T,>(谁: string, fn: () => Promise<T>) => { mocks.user = { ...mocks.user, id: 谁, name: 谁 }; 忘掉企业版范围(); return 以谁的身份(谁, fn); };
async function 打开(谁: string, id: string): Promise<string> {
  try { await 当(谁, () => ProjectPage({ params: Promise.resolve({ id }) } as never)); return "OK"; } catch (e) { return (e as Error).message; }
}
const 全部按钮 = ["有效", "无效", "还需培育", "接受复核", "提交异议", "判有效", "判无效", "代判有效", "代判无效", "代判接受复核"];
/** 页面此刻给他哪几颗判定按钮（照 LeadVerifyPanel 的摆法） */
async function 页上按钮(谁: string, id: string): Promise<string[]> {
  const d = await 当(谁, () => 读项目详情(mocks.user as never, id));
  if (d.种 !== "有") throw new Error(`读不到项目页：${d.种}`);
  const { 线索验证: v, 线索验证代判: 代 } = d.props.p as { 线索验证?: { 我能: string | null } | null; 线索验证代判?: { 选项: string[] } | null };
  expect(v, "页面有「线索验证」那一行").toBeTruthy();
  if (v!.我能 === "初判") return ["有效", "无效", "还需培育"];
  if (v!.我能 === "销售终验") return ["接受复核", "提交异议"];
  if (v!.我能) return ["判有效", "判无效"];
  return (代?.选项 ?? []).map((x) => `代判${x}`);
}
/** 正文「选……」那一段引的按钮 */
const 话里按钮 = (话: string) => 全部按钮.filter((b) => (/选(?:「[^」]+」(?:或|、)?)+/.exec(话)?.[0] ?? "").includes(`「${b}」`));
/** 90 分钟代判通知：链到「待复核的线索」那一块，正文引的按钮和那一行给的一字不差 */
async function 对得上代判行(谁: string, id: string) {
  const n = (await 收到(谁)).at(-1)!;
  expect(n.link).toBe("/projects#verify-inbox");
  expect(n.body).toContain("点开后在「待复核的线索」里找到这一条");
  const { 待复核们 } = await 当(谁, () => 读项目列表(mocks.user as never, {}, 公海超时收回));
  const 行 = 待复核们.filter((r) => r.projectId === id) as { 代判?: { 选项: string[] } }[];
  expect(行).toHaveLength(1);
  expect(话里按钮(n.body).sort()).toEqual((行[0].代判?.选项 ?? []).map((x) => `代判${x}`).sort());
  expect(n.body).not.toMatch(旧步名);
  return n.body;
}
/** 最后一条提醒：链到项目页的打得开、按钮和页面一字不差 */
async function 对得上项目页(谁: string, id: string) {
  const n = (await 收到(谁)).at(-1)!;
  expect(n.link).toBe(`/projects/${id}?card=lead-verify#lead-verify`);
  expect(await 打开(谁, id)).toMatch(/^(OK|REDIRECT:\/customers\/)/);
  const 按钮 = await 页上按钮(谁, id);
  expect(按钮.length).toBeGreaterThan(0);
  expect(话里按钮(n.body).sort()).toEqual([...按钮].sort());
  expect(n.body).not.toMatch(旧步名);
  return n.body;
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(建于);
  await resetDb();
  invalidateSettingsCache();
  序 = 0;
  vi.stubEnv("CRM_ENTERPRISE", "1");
  const 早 = new Date(建于.getTime() - 400 * 86400e3).toISOString();
  for (const k of [超时转生效key, 验证时限生效key, 初判计时生效key, 九十拍生效key, 补发生效key]) await setSetting(k, 早);
  await setSetting(规则.按组织看客户.key, true);
  系统管 = await 人("sys", "director");
  市管 = await 人("mm", "marketing_mgr");
  市场 = await 人("mk", "channel_ops", 市管);
  销管 = await 人("sm", "sales_mgr");
  销售 = await 人("sa", "sales", 销管);
  别的销售 = await 人("sb", "sales");
  invalidateSettingsCache();
  忘掉企业版范围();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); invalidateSettingsCache(); 忘掉企业版范围(); });

describe("必改 1：能自己拍板的人，正文按他页面上的按钮写", () => {
  it("等负责人判定 90 分钟：建线索的是系统管理员 → 写「有效 / 无效 / 还需培育」，不写代判按钮", async () => {
    const id = await 线索(系统管, { demandStatus: null });
    await 扫到("11:30");
    const 话 = await 对得上项目页(系统管, id);
    expect(话).toContain("在等负责人判定");
    expect(话).toContain("「打开线索验证」");
    expect(话).toContain("判「有效」还差 1 项");
    expect(话).not.toContain("「代判");
  });
  it("等负责人判定 90 分钟：建线索的是市场成员 → 链到「待复核的线索」，在那一行代判", async () => {
    const id = await 线索(市场, { demandStatus: null });
    await 扫到("11:30");
    expect(await 对得上代判行(市场, id)).toContain("现在可以先代判无效");
  });
  it("等负责人判定 90 分钟：负责人自己建的 → 直属上级（销售管理）代判，也链到「待复核的线索」", async () => {
    const id = await 线索(销售);
    await 扫到("11:30");
    expect(await 对得上代判行(销管, id)).toContain("请你（直属上级）代判");
  });
  it("打不开项目的代判人点旧通知（链项目页）：轮到他判时去「待复核的线索」；判完以后，原来转到客户页的照旧转过去、原来 404 的仍去「待复核的线索」；没收过的人照旧 404", async () => {
    const id = await 线索(市场);
    await prisma.user.update({ where: { id: 市场 }, data: { active: false } });
    invalidateSettingsCache(); 忘掉企业版范围();
    await 扫到("11:30");
    await 对得上代判行(市管, id);
    expect(await 打开(市管, id)).toBe("REDIRECT:/projects#verify-inbox");
    expect(await 打开(别的销售, id)).toBe("NOT_FOUND");
    expect(await 当(市管, () => 创建人代判({ id: 市管, role: "SALES" }, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" }))).toMatchObject({ ok: true });
    expect(await 打开(市管, id)).toMatch(/^REDIRECT:\/customers/);
    expect(await 打开(别的销售, id)).toBe("NOT_FOUND");
    // 完全打不开的（线索转走后的建线索的销售）：没有别处可去，判完仍去列表那一块
    const 转走 = await 线索(别的销售, { createdAt: new Date() });
    await prisma.entNotice.create({ data: { userId: 别的销售, kind: 验证时限通知种类, title: "代判", body: "", link: "/projects", dedupeKey: `verify-timeout:${转走}:${new Date().toISOString()}:90` } });
    expect(await 打开(别的销售, 转走)).toBe("REDIRECT:/projects#verify-inbox");
  });
  it("等负责人确认 90 分钟：建线索的是系统管理员 → 写「接受复核 / 提交异议」，不写代判", async () => {
    const id = await 线索(系统管, { demandStatus: null });
    await 等(id, "销售终验");
    await 扫到("11:30");
    const 话 = await 对得上项目页(系统管, id);
    expect(话).toContain("在等负责人确认");
    expect(话).not.toContain("「代判");
  });
  it("等负责人确认、有缺项：直属上级是系统管理员 → 说清他自己也能判；是销售管理 → 只能提醒负责人", async () => {
    const id = await 线索(市场, { demandStatus: null });
    await 等(id, "销售终验");
    await 扫到("10:30");
    const 销管话 = (await 收到(销管)).at(-1)!.body;
    expect(await 页上按钮(销管, id)).toEqual([]);
    expect(销管话).toContain("只有负责人本人能确认");
    expect(话里按钮(销管话)).toEqual([]);

    await prisma.entMember.update({ where: { userId: 销售 }, data: { managerId: 系统管 } });
    await prisma.entNotice.deleteMany({});
    invalidateSettingsCache(); 忘掉企业版范围();
    await 扫到("11:31");
    const 话 = await 对得上项目页(系统管, id);
    expect(话).not.toContain("只有负责人本人能确认");
    expect(话).toContain("最后一次提醒");
    for (const n of [...(await 收到(系统管)), ...(await 收到(销售))]) expect(n.body).not.toContain("只能等你处理");
  });
});

describe("必改 2：等复核、等最终确认，链到收件人打得开、判得了的那一页", () => {
  async function 待复核里能判(谁: string, id: string) {
    const n = (await 收到(谁)).at(-1)!;
    expect(await 打开(谁, id)).toBe("NOT_FOUND"); // 可见范围没放宽
    expect(n.link).toBe("/projects");
    expect(n.body).toContain("「待复核的线索」");
    expect(n.body).not.toContain("打开线索验证");
    expect(话里按钮(n.body)).toEqual(["判有效", "判无效"]);
    const { 待复核们 } = await 当(谁, () => 读项目列表(mocks.user as never, {}, 公海超时收回));
    expect(待复核们.map((r) => [r.projectId, r.步])).toEqual([[id, "市场复核"]]);
    expect(await 当(谁, () => 市场复核({ id: 谁, role: "SALES" }, id, true))).toMatchObject({ ok: true });
  }
  for (const 谁名 of ["市场成员", "直属市场管理"] as const)
    it(`项目不是市场建的，按客户创建人找到的${谁名}：链到 /projects，那里看得到、判得了`, async () => {
      const id = await 线索(系统管, {}, 市场);
      await 等(id, "市场复核");
      await 扫到("10:30");
      await 待复核里能判(谁名 === "市场成员" ? 市场 : 市管, id);
    });
  it("无主线索复核人：同上", async () => {
    await setSetting(无主线索复核人键, 别的销售);
    invalidateSettingsCache(); 忘掉企业版范围();
    const id = await 线索(系统管);
    await 等(id, "市场复核");
    await 扫到("10:30");
    await 待复核里能判(别的销售, id);
  });
  it("打得开的照旧链到这条线索：建线索的市场成员、他的直属市场管理、落到系统管理员", async () => {
    const id = await 线索(市场);
    await 等(id, "市场复核");
    const 无主 = await 线索(系统管);
    await 等(无主, "市场复核");
    await 扫到("10:30");
    await 对得上项目页(市场, id);
    await 对得上项目页(市管, id);
    await 对得上项目页(系统管, 无主);
  });
  it("等最终确认：系统管理员打得开，按「判有效 / 判无效」写", async () => {
    const id = await 线索(市场);
    await 等(id, "总管理终判");
    await 扫到("10:30");
    await 对得上项目页(系统管, id);
  });
});

describe("必改 3：员工看得到的地方不露旧步名", () => {
  it("代判完发给负责人和上级的通知", async () => {
    const id = await 线索(市场);
    await 扫到("11:30");
    expect(await 创建人代判({ id: 市场, role: "SALES" }, id, "销售初判", { 有效: false, invalidReason: "联系方式无效" }, 点("11:30"))).toMatchObject({ ok: true });
    for (const 谁 of [销售, 销管]) {
      const n = (await prisma.entNotice.findFirstOrThrow({ where: { userId: 谁, title: { startsWith: "线索验证已由" } } }));
      expect(n.body).toContain("在等负责人判定");
      expect(n.body).not.toMatch(旧步名);
      expect(n.link).toBe(`/projects/${id}?card=lead-verify#lead-verify`); // 转到客户页也弹得出面板
    }
  });
  it("代判完的通知：打不开项目的复核人不带链接、写找谁（判完的已不在「待复核的线索」里）", async () => {
    const id = await 线索(系统管, {}, 市场);
    await 等(id, "市场复核");
    await 扫到("11:30");
    expect(await 创建人代判({ id: 系统管, role: "ADMIN" }, id, "市场复核", { 有效: true }, 点("11:30"))).toMatchObject({ ok: true });
    for (const 谁 of [市场, 市管]) {
      expect(await 打开(谁, id)).toBe("NOT_FOUND");
      const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 谁, title: { startsWith: "线索验证已由" } } });
      expect(n.link || "").toBe("");
      expect(n.body).toContain("你打不开这条记录的话，请找");
    }
  });
  it("复核判无效发给负责人的结果标题", async () => {
    const id = await 线索(市场);
    expect(await 销售初判({ id: 销售, role: "SALES" }, id, "无效", { invalidReason: "联系方式无效" }, 建于)).toMatchObject({ ok: true });
    expect(await 市场复核({ id: 市场, role: "SALES" }, id, false, "号码是空号")).toMatchObject({ ok: true });
    await 验证待办通知({ id: 市场, name: "市场同事" } as never, id);
    const n = await prisma.entNotice.findFirstOrThrow({ where: { userId: 销售, title: { contains: "最终判了无效" } } });
    expect(n.title).toBe("线索「线索1」管理员最终判了无效");
  });
  it("撤回验证那一行：库里存的字不动，时间线和列表悬停显示现在的叫法", async () => {
    const id = await 线索(市场);
    await prisma.entLeadVerifyLog.create({ data: { projectId: id, step: "撤回验证", verdict: "撤回", note: "撤回前等市场复核", userId: 销售 } });
    const p = await prisma.project.findUniqueOrThrow({ where: { id } });
    expect((await 读线索验证({ id: 销售, role: "SALES" }, p))!.痕[0].note).toBe("撤回前等管理员复核");
    expect(痕一行({ step: "撤回验证", verdict: "撤回", reason: null, note: "撤回前等总管理终判", 谁: "某人", at: 建于 })).toContain("撤回前等管理员最终确认");
    expect((await prisma.entLeadVerifyLog.findFirstOrThrow({ where: { projectId: id } })).note).toBe("撤回前等市场复核");
  });
});
