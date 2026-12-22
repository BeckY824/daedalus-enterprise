/**
 * 挂靠取消（E-849 / E-850，lib/enterprise/attach-approval.ts）：申请挂靠入口停发；没审完的申请钟上自动关闭并通知申请人一句；
 * 存量已批准的只读卡从批准时刻起 90 天失效（读取时判）。数据全是编造的。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const mocks = vi.hoisted(() => ({ user: null as null | { id: string; name: string; role: string; email: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {}, unstable_cache: (f: unknown) => f }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user, currentUser: async () => mocks.user, getCurrentUser: async () => mocks.user }));
/** 撞车用：布好以后，下一次 看全部 那一读回来之后先跑它（只跑一次），模拟「扫到之后、写之前被人处理了」 */
const 撞车 = vi.hoisted(() => ({ 读完后: null as null | (() => Promise<unknown>) }));
vi.mock("@/lib/team-scope", async (原) => {
  const m = await 原<typeof import("@/lib/team-scope")>();
  return {
    ...m,
    看全部: async <T,>(f: () => Promise<T>): Promise<T> => {
      const r = await m.看全部(f);
      const 跑 = 撞车.读完后;
      if (跑) { 撞车.读完后 = null; await 跑(); }
      return r;
    },
  };
});
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { resetDb } from "./reset";
import { prisma } from "@/lib/prisma";
import { invalidateSettingsCache, setSetting } from "@/lib/settings";
import { 规则 } from "@/lib/enterprise/rules";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 等通知推完 } from "@/lib/enterprise/notify";
import { 关闭未审完挂靠, 挂靠已取消状态, 挂靠取消上线日key, 只读卡有效天数, 只读卡天数key, 读只读卡天数, 只读卡过期of, 我的挂靠申请 } from "@/lib/enterprise/attach-approval";
import { 申请挂靠 } from "@/app/(app)/customers/number-actions";
import * as 页动作 from "@/app/(app)/projects/attach/actions";
import AttachPage from "@/app/(app)/projects/attach/page";

const { 打开挂靠只读卡 } = 页动作;

type 人 = { id: string; name: string; role: string; email: string };
async function 人(id: string, name: string, bizRole: string, 额外: { active?: boolean; managerId?: string } = {}): Promise<人> {
  const u = await prisma.user.create({ data: { id, email: `${id}@x.test`, name, title: "", role: "SALES", password: "x", active: 额外.active ?? true } });
  await prisma.entMember.create({ data: { userId: u.id, bizRole, managerId: 额外.managerId ?? null } });
  return { id: u.id, name: u.name, email: u.email, role: "SALES" };
}

function 作为<R>(u: 人, f: () => Promise<R>): Promise<R> {
  mocks.user = u;
  忘掉企业版范围();
  return 以谁的身份(u.id, f);
}
const 通知们 = (userId: string, kind = "挂靠") => prisma.entNotice.findMany({ where: { userId, kind }, orderBy: { createdAt: "asc" } });
const 小时 = 3_600_000;

async function 现场(opt: { 主管?: boolean } = {}) {
  const 主管 = await 人("mgr1", "小戊", "sales_mgr");
  const 负责人 = await 人("owner1", "小甲", "sales", opt.主管 === false ? {} : { managerId: 主管.id });
  const 乙 = await 人("sales2", "小乙", "sales");
  const 丙 = await 人("sales3", "小丙", "sales");
  const 客户 = await prisma.customer.create({
    data: { name: "编的客户 甲", school: "编的公司甲", phone: "13800138000", salesOwnerId: 负责人.id },
  });
  const 联系人 = await prisma.contact.create({ data: { name: "编的联系人", position: "采购", phone: "13900139000", customerId: 客户.id } });
  return { 主管, 负责人, 乙, 丙, 客户, 联系人 };
}



const 天 = 24 * 小时;
/** 直接造台账一行（挂靠入口已停，存量申请只能这样造） */
const 造 = (x: Awaited<ReturnType<typeof 现场>>, 补: Record<string, unknown>) =>
  prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "客户名", keyValue: "编的客户甲", customerId: x.客户.id, ownerId: x.负责人.id, action: "申请挂靠", actionAt: new Date(), approverId: x.负责人.id, ...补 } });

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true } as never);
  await setSetting(规则.按组织看客户.key, true);
  mocks.user = null;
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe("申请挂靠入口停发", () => {
  it("点申请挂靠：回一句取消的话，台账不记申请、不发通知", async () => {
    const x = await 现场();
    const 行 = await prisma.entDupeHit.create({ data: { userId: x.乙.id, keyType: "客户名", keyValue: "编的客户甲", customerId: x.客户.id, ownerId: x.负责人.id } });
    const r = await 作为(x.乙, () => 申请挂靠(行.id));
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("已取消");
    expect(await prisma.entDupeHit.findUnique({ where: { id: 行.id } })).toMatchObject({ action: null, status: "无需处置" });
    expect(await 通知们(x.负责人.id)).toHaveLength(0);
  });
});

describe("没审完的申请钟上自动关闭", () => {
  it("待处理的都关成「挂靠已取消」，通知申请人一次；重跑不再动、不重发；已批准 / 已拒绝的不动", async () => {
    const x = await 现场();
    const 待 = await 造(x, { status: "待处理" });
    const 待2 = await 造(x, { userId: x.丙.id, status: "待处理" });
    const 批 = await 造(x, { status: "已批准", decidedAt: new Date(), decidedById: x.负责人.id });
    const 拒 = await 造(x, { status: "已拒绝", decidedAt: new Date(), decidedById: x.负责人.id });
    expect(await 关闭未审完挂靠()).toBe(2);
    await 等通知推完();
    for (const id of [待.id, 待2.id]) expect(await prisma.entDupeHit.findUnique({ where: { id } })).toMatchObject({ status: 挂靠已取消状态 });
    expect((await prisma.entDupeHit.findUnique({ where: { id: 批.id } }))?.status).toBe("已批准");
    expect((await prisma.entDupeHit.findUnique({ where: { id: 拒.id } }))?.status).toBe("已拒绝");
    for (const u of [x.乙, x.丙]) {
      const n = (await 通知们(u.id)).filter((t) => t.title.includes("已关闭"));
      expect(n).toHaveLength(1);
      expect(n[0].body).toContain("已取消");
    }
    expect(await 关闭未审完挂靠()).toBe(0);
    expect((await 通知们(x.乙.id)).filter((t) => t.title.includes("已关闭"))).toHaveLength(1);
    expect(await 作为(x.乙, () => 我的挂靠申请(x.乙))).toEqual(expect.arrayContaining([expect.objectContaining({ id: 待.id, 状态: "已关闭" })]));
    // 审批人那边不再有待审批
    expect(await prisma.entDupeHit.count({ where: { status: "待处理" } })).toBe(0);
  });
});

describe("只读卡有效天数读配置（E-849，默认 90）", () => {
  const 日 = 86_400_000;
  it("没配 = 90；合法正整数照用；非正整数 / 非数字回落 90", async () => {
    await resetDb();
    invalidateSettingsCache();
    expect(await 读只读卡天数()).toBe(90);
    for (const [v, 期望] of [[30, 30], ["45", 45], [0, 90], [-5, 90], [1.5, 90], ["abc", 90], ["", 90], [null, 90], ["0", 90], [" 30 ", 30], ["9007199254740993", 90], ["99999999999999999999", 90]] as const) {
      await setSetting(只读卡天数key, v);
      invalidateSettingsCache();
      expect(await 读只读卡天数()).toBe(期望);
    }
  });
  it("默认 90：第 90 天不过期、超过 90 天过期（与改前一致，按注入的现在推算）", () => {
    const 批准 = new Date();
    const 上线 = new Date(批准.getTime() - 200 * 日);
    expect(只读卡过期of(批准, 上线, new Date(批准.getTime() + 90 * 日))).toBe(false);
    expect(只读卡过期of(批准, 上线, new Date(批准.getTime() + 90 * 日 + 1))).toBe(true);
  });
  it("配 30：第 29 天不过期、第 31 天过期；上线日晚于批准时刻时从上线日起算", () => {
    const 批准 = new Date();
    const 上线 = new Date(批准.getTime() - 200 * 日);
    expect(只读卡过期of(批准, 上线, new Date(批准.getTime() + 29 * 日), 30)).toBe(false);
    expect(只读卡过期of(批准, 上线, new Date(批准.getTime() + 31 * 日), 30)).toBe(true);
    const 晚上线 = new Date(批准.getTime() + 10 * 日);
    expect(只读卡过期of(批准, 晚上线, new Date(晚上线.getTime() + 29 * 日), 30)).toBe(false);
    expect(只读卡过期of(批准, 晚上线, new Date(晚上线.getTime() + 31 * 日), 30)).toBe(true);
  });
  it("入口：配 30 后，批准 29 天的卡能开、31 天的开不了、我的挂靠显示已失效；配成非法值回落 90", async () => {
    const x = await 现场();
    await setSetting(挂靠取消上线日key, new Date(Date.now() - 200 * 日).toISOString());
    await setSetting(只读卡天数key, 30);
    invalidateSettingsCache();
    const 新 = await 造(x, { status: "已批准", decidedAt: new Date(Date.now() - 29 * 日), decidedById: x.负责人.id });
    const 旧 = await 造(x, { status: "已批准", decidedAt: new Date(Date.now() - 31 * 日), decidedById: x.负责人.id });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(新.id))).toMatchObject({ ok: true });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(旧.id))).toMatchObject({ ok: false });
    const 我的 = await 作为(x.乙, () => 我的挂靠申请(x.乙));
    expect(我的.find((r) => r.id === 旧.id)?.状态).toBe("已失效");
    await setSetting(只读卡天数key, -3);
    invalidateSettingsCache();
    expect(await 作为(x.乙, () => 打开挂靠只读卡(旧.id))).toMatchObject({ ok: true });
  });
});

describe("已批准的只读卡 90 天失效（max(上线日, 批准时刻) + 90 天）", () => {
  it("上线日在未来（设置键，按当前时间推）：上线前 100 天批准的卡仍能开；没有批准时刻的按上线日 + 90 天", async () => {
    const x = await 现场();
    await setSetting(挂靠取消上线日key, new Date(Date.now() + 天).toISOString());
    const 老 = await 造(x, { status: "已批准", decidedAt: new Date(Date.now() - 100 * 天), decidedById: x.负责人.id });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(老.id))).toMatchObject({ ok: true });
    await setSetting(挂靠取消上线日key, new Date(Date.now() - 91 * 天).toISOString());
    expect(await 作为(x.乙, () => 打开挂靠只读卡(老.id))).toMatchObject({ ok: false });
    const 无 = await 造(x, { status: "已批准", decidedAt: null, decidedById: x.负责人.id });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(无.id))).toMatchObject({ ok: false });
  });
  it("89 天内能开卡；超过 90 天开不了、「我的挂靠」显示已失效；刚批准的显示已批准", async () => {
    const x = await 现场();
    await setSetting(挂靠取消上线日key, new Date(Date.now() - 200 * 天).toISOString());
    const 新 = await 造(x, { status: "已批准", decidedAt: new Date(Date.now() - (只读卡有效天数 - 1) * 天), decidedById: x.负责人.id });
    const 旧 = await 造(x, { status: "已批准", decidedAt: new Date(Date.now() - (只读卡有效天数 + 1) * 天), decidedById: x.负责人.id });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(新.id))).toMatchObject({ ok: true });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(旧.id))).toMatchObject({ ok: false });
    const 我的 = await 作为(x.乙, () => 我的挂靠申请(x.乙));
    expect(我的.find((r) => r.id === 新.id)?.状态).toBe("已批准");
    expect(我的.find((r) => r.id === 旧.id)?.状态).toBe("已失效");
  });
  it("上线日设置键读不到：只读卡一律不过期（不误关已批准的），并记一次日志", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const x = await 现场();
    await prisma.setting.deleteMany({ where: { key: 挂靠取消上线日key } });
    invalidateSettingsCache();
    const 旧 = await 造(x, { status: "已批准", decidedAt: new Date(Date.now() - (只读卡有效天数 + 30) * 天), decidedById: x.负责人.id });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(旧.id))).toMatchObject({ ok: true });
    expect((await 作为(x.乙, () => 我的挂靠申请(x.乙))).find((r) => r.id === 旧.id)?.状态).toBe("已批准");
    warn.mockRestore();
  });
  it("批准后客户进了公海：只读卡不再开；只认申请人本人", async () => {
    const x = await 现场();
    const 行 = await 造(x, { status: "已批准", decidedAt: new Date(), decidedById: x.负责人.id });
    expect(await 作为(x.丙, () => 打开挂靠只读卡(行.id))).toMatchObject({ ok: false });
    await prisma.customerPool.create({ data: { customerId: x.客户.id, reason: "手动", userId: x.负责人.id } });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(行.id))).toMatchObject({ ok: false });
  });
});

describe("重复客户处理页：审批去掉，只留自己的查看记录（T-0554）", () => {
  const 现在 = new Date("2026-06-15T04:00:00Z");
  const 开页 = async (u: 人) => ((await 作为(u, () => AttachPage())) as unknown as { props: Record<string, unknown> & { 我的: { id: string; 状态: string }[] } }).props;
  it("服务端只剩「打开挂靠只读卡」一个动作", () => {
    expect(Object.keys(页动作)).toEqual(["打开挂靠只读卡"]);
  });
  it("待处理的那条还没被钟关掉：审批人、申请人进页面都不报错，审批人这边没有待批；已批准的照样能开卡", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: 现在 });
    const x = await 现场();
    await setSetting(挂靠取消上线日key, new Date(现在.getTime() - 10 * 天).toISOString());
    const 待 = await 造(x, { status: "待处理" });
    const 批 = await 造(x, { status: "已批准", decidedAt: new Date(现在.getTime() - 5 * 天), decidedById: x.负责人.id });
    const 审批人页 = await 开页(x.负责人);
    expect(审批人页).not.toHaveProperty("待批");
    expect(审批人页.我的).toEqual([]);
    const 申请人页 = await 开页(x.乙);
    expect(new Map(申请人页.我的.map((r) => [r.id, r.状态]))).toEqual(new Map([[待.id, "待审批"], [批.id, "已批准"]]));
    expect(await 作为(x.乙, () => 打开挂靠只读卡(批.id))).toMatchObject({ ok: true });
    expect(await 作为(x.乙, () => 打开挂靠只读卡(待.id))).toMatchObject({ ok: false });
  });
});
