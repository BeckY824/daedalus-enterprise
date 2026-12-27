/**
 * 企业版 AI 建档按全部联系方式查重（10-27 会议 agent 提示词，lib/enterprise/ai-lead-dedupe.ts）。
 *
 *   认出备注里的号码：「邮箱：」「微信：」「旺旺：」行验得过才认、整行拿掉；每种只认第一个；正文夹着的邮箱只认不删
 *   撞手机 / 撞邮箱 / 撞微信（后两样从备注认出来）：不建，回「〈原负责人〉已有该客户信息，请及时核对」；
 *     原负责人收到一条待办「〈触发人〉疑似与您负责的〈客户名〉重复，请及时核对」，挂在原客户上；同一张卡点两次只建一条
 *   公海待捞：照原提示拦，不给谁加待办
 *   不撞：创建人 = 负责人 = 录入人；邮箱、微信进联系人原有两格，备注里那几行拿掉；旺旺（11-17 起）也记进联系人的联系方式、不再写回备注；没电话时按邮箱 → 微信 → 旺旺取第一个当企业号码
 *   开关关：不查、不加待办，照旧写线索表
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({ user: { id: "", name: "", email: "t", role: "SALES", title: "" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/sync/dedupe-client", async (原) => ({ ...(await 原<object>()), 问同事: async () => null }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围, 以谁的身份 } from "@/lib/enterprise/visibility";
import { 规则 } from "@/lib/enterprise/rules";
import { 带走一位 } from "@/lib/carry-over-db";
import { calendarDay } from "@/lib/schedule-date";
import { 认出备注里的号码, AI建档查重详 } from "@/lib/enterprise/ai-lead-dedupe";
import { 客户编号文字 } from "@/lib/customer-no";
import { 查重提示 } from "@/lib/enterprise/contact-format";
import { 同事撞号说法 } from "@/lib/sync/dedupe";
import { applyProposal } from "@/app/(app)/dashboard/apply";
import { 确认重复咨询 } from "@/app/(app)/customers/number-actions";
import { 新建客户并存背调 } from "@/lib/research/actions";
import { 设客户背调 } from "@/lib/research/ent-switch";
import { 初始状态 } from "@/lib/research/state";

type 人 = { id: string; name: string };
let 甲: 人, 乙: 人;
const 造人 = async (email: string, name: string, role = "SALES"): Promise<人> => {
  const u = await prisma.user.create({ data: { email, name, title: "", role, password: "x" } });
  return { id: u.id, name: u.name };
};
const 当 = (u: 人) => { mocks.user = { ...mocks.user, id: u.id, name: u.name }; };
let 序 = 0;
const 卡 = (补: Record<string, unknown> = {}) => ({
  id: `p${++序}`, kind: "add_lead" as const, customerId: "", customerName: "", reason: "测试",
  name: "星河电子", contact: "周经理", phone: "", source: "展会", status: "待跟进", remark: "",
  // 11-04 起和新建项目同一套必填：销售默认个人自持
  分配方式: 4, 业务线: "内贸", 节点: "潜客培育", 明确回复: false, ...补,
});
/** 甲建一位老客户：先走同一条 AI 建档，联系方式就和真实录入一样进了子表 */
async function 甲先建(补: Record<string, unknown>) {
  当(甲);
  const r = await applyProposal(卡({ name: "老客户", ...补 }) as never);
  expect(r).toMatchObject({ ok: true });
  return prisma.customer.findFirstOrThrow({ where: { name: "老客户" } });
}

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  忘掉企业版范围();
  vi.stubEnv("CRM_ENTERPRISE", "1");
  await setSetting("business", { projectMode: true });
  甲 = await 造人("jia", "小甲");
  乙 = await 造人("yi", "小乙");
  const 老板 = await 造人("boss", "老板", "ADMIN");
  await prisma.channel.create({ data: { name: "展会", channelOwnerId: 老板.id } });
  // 11-01 权限只认业务角色：业务员要有销售、老板要有总管理，不然什么都不能做
  await prisma.entMember.createMany({ data: [{ userId: 甲.id, bizRole: "sales" }, { userId: 乙.id, bizRole: "sales" }, { userId: 老板.id, bizRole: "director" }] });
});

describe("认出备注里的号码", () => {
  it("按行认，验得过才认、整行拿掉；认不出的留着", () => {
    const r = 认出备注里的号码("要样品\n邮箱：Zhou@Star.com \n微信: zhou_jl88\n旺旺：xinghe_shop\n地址：深圳");
    expect(r.号们.map((h) => [h.类型, h.值])).toEqual([["邮箱", "Zhou@Star.com"], ["微信", "zhou_jl88"], ["旺旺ID", "xinghe_shop"]]);
    expect(r.剩).toBe("要样品\n地址：深圳");
  });
  it("阿里国际站ID（10-29 新叫法）和旧说法、简称都认成同一种；大小写、中间空格不挑", () => {
    for (const 头 of ["阿里国际站ID", "阿里国际站 id", "阿里国际站", "阿里ID", "国际站 ID", "旺旺ID", "旺旺 ID", "旺旺"]) {
      const r = 认出备注里的号码(`要样品\n${头}：xinghe_shop`);
      expect(r.号们.map((h) => [h.类型, h.值]), 头).toEqual([["旺旺ID", "xinghe_shop"]]);
      expect(r.剩, 头).toBe("要样品");
    }
    // 只认第一个：新旧叫法各写一行算同一种，第二行留下
    expect(认出备注里的号码("阿里国际站ID：shop_a1\n旺旺：shop_b2").剩).toBe("旺旺：shop_b2");
  });
  it("格式不对的不认、原样留下；同一种只认第一个", () => {
    const r = 认出备注里的号码("邮箱：不是邮箱\n邮箱：a@b.com\n邮箱：c@d.com");
    expect(r.号们.map((h) => h.值)).toEqual(["a@b.com"]);
    expect(r.剩).toBe("邮箱：不是邮箱\n邮箱：c@d.com");
  });
  it("没有邮箱行时，正文夹着的邮箱也认，只认不删", () => {
    const r = 认出备注里的号码("名片背面写着 x@y.cn 请发报价");
    expect(r.号们.map((h) => [h.类型, h.值])).toEqual([["邮箱", "x@y.cn"]]);
    expect(r.剩).toBe("名片背面写着 x@y.cn 请发报价");
  });
  it("空备注", () => {
    expect(认出备注里的号码("")).toEqual({ 号们: [], 剩: "" });
  });
});

/* T-0757：草稿卡上没有撞号确认卡，撞同名时不能叫人去确认卡里选 */
describe("撞同事名下的同名客户：卡上的话不指向确认卡", () => {
  const 建 = (name: string, 补: Record<string, unknown> = {}) => prisma.customer.create({ data: { name, phone: "", salesOwnerId: 甲.id, bizLine: "内贸", ...补 } });
  it("同名：说客户名重复、请找负责人协同，没有「确认卡」「重复咨询」；没建", async () => {
    await 建("星河电子");
    当(乙);
    const r = await applyProposal(卡({ phone: "13700005678" }) as never);
    if (r.ok) throw new Error("应该被拦");
    expect(r.error).toContain("客户名重复");
    expect(r.error).toMatch(/请找负责人协同$/);
    expect(r.error).not.toMatch(/确认卡|重复咨询/);
    expect(r.挂靠).toBeUndefined(); // T-0758：撞同名不带，卡上不摆确认卡
    expect(await prisma.customer.count()).toBe(1);
  });
  it("撞手机号（只在客户电话格上，走到建档那一步才拦）：还是建档回的手机号那句，不改成客户名重复", async () => {
    await setSetting(规则.按组织看客户.key, true); // 看不到同事的客户：建档那边回的话带 撞号 { 撞 }，和同名同一个形状
    忘掉企业版范围();
    await 建("老客户", { phone: "13700005678" });
    当(乙);
    const r = await 以谁的身份(乙.id, () => applyProposal(卡({ phone: "13700005678" }) as never));
    if (r.ok) throw new Error("应该被拦");
    expect(r.error).toBe(同事撞号说法("手机号 13700005678", "小甲 · 销售成员 · 在职", "客户", true));
    expect(r.error).not.toContain("客户名重复");
    // T-0758：话里叫人「在确认卡里选」，就得把 挂靠 带回去，卡上才摆得出确认卡
    expect(r.挂靠).toMatchObject({ 键类型: "手机号", 客户id: null, 客户名: null, 负责人: { 姓名: "小甲", 级别: "销售成员", 状态: "在职" }, 客户状态: "活跃" });
    expect(r.挂靠!.撞号id).toBeTruthy();
    expect(await prisma.customer.count()).toBe(1);
    // 点「是，重复咨询」（材料同 ProposalCard 交的）：服务端走得通，台账记上选择
    const 是 = await 以谁的身份(乙.id, () => 确认重复咨询(r.挂靠!.撞号id!, true, "", { 渠道: "展会", 联系人: "周经理", 原文: "" }));
    expect(是, JSON.stringify(是)).toMatchObject({ ok: true });
    expect(await prisma.entDupeHit.findUniqueOrThrow({ where: { id: r.挂靠!.撞号id! } })).toMatchObject({ userId: 乙.id, repeatChoice: "确认重复咨询" });
    expect(await prisma.customer.count()).toBe(1);
  });
  it("撞手机号（只在客户电话格上）点「不是」写了理由：再确认一次就建成", async () => {
    await setSetting(规则.按组织看客户.key, true);
    忘掉企业版范围();
    await 建("老客户", { phone: "13700005678" });
    当(乙);
    const 交 = () => 以谁的身份(乙.id, () => applyProposal(卡({ phone: "13700005678" }) as never));
    const r = await 交();
    if (r.ok) throw new Error("应该被拦");
    expect(await 以谁的身份(乙.id, () => 确认重复咨询(r.挂靠!.撞号id!, false, "两家不同的公司"))).toMatchObject({ ok: true, 可新建: true });
    expect(await 交()).toMatchObject({ ok: true });
    expect(await prisma.customer.count()).toBe(2);
  });
  it("公海同名：话术照旧", async () => {
    const c = await 建("星河电子");
    await prisma.customerPool.create({ data: { customerId: c.id, reason: "手动" } });
    当(乙);
    expect(await applyProposal(卡({ phone: "13700005678" }) as never)).toMatchObject({ ok: false, error: expect.stringMatching(/^公海里已有同名的客户「星河电子」，不能新建/) });
  });
});

/* T-0758：背调「新建客户并存入」那里只显示一行红字、没有确认卡，话里不能叫人去确认卡里选 */
describe("AI 背调新建客户撞了：话不指向确认卡", () => {
  const 存 = (phone: string) => 以谁的身份(乙.id, () => 新建客户并存背调({ name: "星河电子", phone }, { ...初始状态({ name: "星河电子" }), done: true }));
  beforeEach(async () => {
    await 设客户背调(true);
    await setSetting(规则.按组织看客户.key, true);
    忘掉企业版范围();
    当(乙);
  });
  it("撞同名：说客户名重复、请找负责人协同；没建", async () => {
    await prisma.customer.create({ data: { name: "星河电子", phone: "", salesOwnerId: 甲.id, bizLine: "内贸" } });
    const r = await 存("13700005678");
    if (r.ok) throw new Error("应该被拦");
    expect(r.error).toMatch(/^客户名重复：.*请找负责人协同$/);
    expect(r.error).not.toMatch(/确认卡|重复咨询/);
    expect(await prisma.customer.count()).toBe(1);
  });
  it("撞手机号：说号码已是同事名下的、请找负责人；没建", async () => {
    await prisma.customer.create({ data: { name: "老客户", phone: "13700005678", salesOwnerId: 甲.id, bizLine: "内贸" } });
    const r = await 存("13700005678");
    if (r.ok) throw new Error("应该被拦");
    expect(r.error).toBe(同事撞号说法("手机号 13700005678", "小甲 · 销售成员 · 在职", "客户", false));
    expect(r.error).not.toMatch(/确认卡|重复咨询/);
    expect(await prisma.customer.count()).toBe(1);
  });
});

describe("撞了：不建、提醒原负责人", () => {
  it.each([
    ["手机", { phone: "13700001234" }, { phone: "137 0000-1234" }],
    ["邮箱（备注里认出）", { remark: "邮箱：zhou@star.com" }, { remark: "邮箱：ZHOU@star.com" }],
    ["微信（备注里认出）", { remark: "微信：zhou_jl88" }, { remark: "要样品\n微信：zhou_jl88" }],
  ])("撞%s：回纪要原句，客户数不变，原负责人收到一条待办", async (_名, 老, 新) => {
    const 老客户 = await 甲先建(老);
    当(乙);
    const r = await applyProposal(卡({ name: "星河电子", ...新 }) as never);
    expect(r).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小甲 · 销售成员 · 在职") });
    expect(查重提示.AI建档重复("小甲")).toBe("小甲已有该客户信息，请及时核对");
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.project.count()).toBe(1);
    const 待办 = await prisma.task.findMany();
    expect(待办).toHaveLength(1);
    expect(待办[0]).toMatchObject({ title: "小乙疑似与您负责的老客户重复，请及时核对", ownerId: 甲.id, customerId: 老客户.id, done: false });
  });

  it("市场成员撞上同事名下的客户（负责人能接指定分配）：照旧拦、提醒原负责人，另带 同事号（卡片给「在 X 名下新建线索」，出口 C）；销售撞上不带", async () => {
    await 甲先建({ phone: "13700001234" });
    const 市场 = await 造人("mkt", "小渠");
    await prisma.entMember.create({ data: { userId: 市场.id, bizRole: "channel_ops" } });
    当(市场);
    const r = await applyProposal(卡({ phone: "13700001234" }) as never);
    // 撞号面板只露在推项目个数（只给市场成员）：甲建的那条线索在推，1 个
    expect(r).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小甲 · 销售成员 · 在职"), 同事号: { 类型: "手机号", 负责人名: "小甲" }, 在推个数: 1 });
    expect(await prisma.task.count()).toBe(1);
    当(乙);
    const 乙的 = await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(乙的).not.toHaveProperty("同事号");
    expect(乙的).not.toHaveProperty("在推个数");
  });

  it("市场成员撞上的客户名下有交付结清的项目（11-25，P-界面-63）：带 后售（卡上当前进程写后售培育）；没有、软删了的不带；不建项目", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    const 市场 = await 造人("mkt", "小渠");
    await prisma.entMember.create({ data: { userId: 市场.id, bizRole: "channel_ops" } });
    当(市场);
    expect(await applyProposal(卡({ phone: "13700001234" }) as never)).not.toHaveProperty("后售");
    await prisma.project.updateMany({ where: { customerId: 老客户.id }, data: { phase: "交付", node: "交付结清", result: "交付结清", closedAt: new Date() } });
    expect(await applyProposal(卡({ phone: "13700001234" }) as never)).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小甲 · 销售成员 · 在职"), 在推个数: 0, 后售: true });
    expect(await prisma.project.count()).toBe(1);
    await prisma.project.updateMany({ where: { customerId: 老客户.id }, data: { deletedAt: new Date() } });
    expect(await applyProposal(卡({ phone: "13700001234" }) as never)).not.toHaveProperty("后售");
  });

  it("T-0570 市场成员撞上的客户名下只有订单阶段在途的项目：也带 后售；订单撤成异常状态不带", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    const 市场 = await 造人("mkt", "小渠");
    await prisma.entMember.create({ data: { userId: 市场.id, bizRole: "channel_ops" } });
    当(市场);
    await prisma.project.updateMany({ where: { customerId: 老客户.id }, data: { phase: "订单", node: "生产备货", result: null } });
    expect(await applyProposal(卡({ phone: "13700001234" }) as never), "订单在途，期望 后售: true").toMatchObject({ ok: false, 后售: true });
    await prisma.project.updateMany({ where: { customerId: 老客户.id }, data: { result: "异常状态" } });
    expect(await applyProposal(卡({ phone: "13700001234" }) as never)).not.toHaveProperty("后售");
  });

  it("非市场成员（销售）撞上有交付结清项目的同事客户：不带 后售（同 在推个数 一道，不间接露同事客户有过交付结清），卡上照旧潜客培育", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    await prisma.project.updateMany({ where: { customerId: 老客户.id }, data: { phase: "交付", node: "交付结清", result: "交付结清", closedAt: new Date() } });
    当(乙);
    const r = await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(r).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小甲 · 销售成员 · 在职") });
    expect(r).not.toHaveProperty("在推个数");
    expect(r).not.toHaveProperty("后售");
  });

  it("同一张卡点两次：只建一条待办", async () => {
    await 甲先建({ phone: "13700001234" });
    当(乙);
    await applyProposal(卡({ phone: "13700001234" }) as never);
    await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(await prisma.task.count()).toBe(1);
  });

  it("按真实可见范围跑（触发人看不到原负责人的待办）：点五次也只一条；待办只记今天、不带时刻，不会一建就逾期", async () => {
    await setSetting(规则.按组织看客户.key, true);
    const 老客户 = await 甲先建({ phone: "13700001234" });
    当(乙);
    for (let i = 0; i < 5; i++) {
      忘掉企业版范围();
      const r = await 以谁的身份(乙.id, () => applyProposal(卡({ id: "same-card", phone: "13700001234" }) as never));
      expect(r).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小甲 · 销售成员 · 在职") });
    }
    const 待办 = await prisma.task.findMany();
    expect(待办).toHaveLength(1);
    expect(待办[0]).toMatchObject({ ownerId: 甲.id, customerId: 老客户.id, dueOn: calendarDay(new Date()), dueHasTime: false });
  });

  it("原负责人把客户转给别人：撞号提醒留在原负责人名下，不跟着转", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    当(乙);
    await applyProposal(卡({ phone: "13700001234" }) as never);
    await prisma.$transaction((tx) => 带走一位(tx, 老客户.id, 甲.id, 乙.id, 甲.id, "assign"));
    expect(await prisma.task.findFirstOrThrow()).toMatchObject({ ownerId: 甲.id, done: false });
  });

  it("原负责人离职交接：撞号提醒跟着交给接手人（还得有人核对）", async () => {
    const 老客户 = await 甲先建({ phone: "13700001235" });
    当(乙);
    await applyProposal(卡({ phone: "13700001235" }) as never);
    const 丙 = await 造人("bing", "小丙");
    await prisma.$transaction((tx) => 带走一位(tx, 老客户.id, 甲.id, 丙.id, 甲.id, "deactivate"));
    expect(await prisma.task.findFirstOrThrow()).toMatchObject({ ownerId: 丙.id, done: false });
  });

  it("公海待捞：照原提示拦，不加待办，带公海直达搜索链接（优先客户编号，无编号兜底姓名）", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    await prisma.customerPool.create({ data: { customerId: 老客户.id, userId: 甲.id } });
    // F-061 r2：销售撞公海出「领取该线索」卡（带客户 id），不再给直达搜索链接
    当(乙);
    const r销售 = await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(r销售.ok).toBe(false);
    expect((r销售 as { 公海销售号?: { 客户id: string } }).公海销售号?.客户id).toBe(老客户.id);
    expect((r销售 as { 公海去?: string }).公海去).toBeUndefined();
    // 没有领取卡的角色（教练）照旧：直达搜索链接
    const 教练 = await 造人("coach2", "教练丁");
    await prisma.entMember.create({ data: { userId: 教练.id, bizRole: "coach" } });
    忘掉企业版范围();
    当(教练);
    const r = await applyProposal(卡({ phone: "13700001234", 分配方式: 0, ownerId: 甲.id }) as never);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).not.toContain("已有该客户信息");
    expect((r as { 公海去?: string }).公海去).toBe(`/pool?keyword=${encodeURIComponent(客户编号文字(老客户.customerNo)!)}&hist=1`);
    await prisma.customer.update({ where: { id: 老客户.id }, data: { customerNo: null } });
    const r无号 = await applyProposal(卡({ phone: "13700001234", 分配方式: 0, ownerId: 甲.id }) as never);
    expect((r无号 as { 公海去?: string }).公海去).toBe(`/pool?keyword=${encodeURIComponent("老客户")}&hist=1`);
    expect(await prisma.customer.count()).toBe(1);
    expect(await prisma.task.count()).toBe(0);
  });
});

describe("不撞：建成", () => {
  it("负责人都是我；邮箱、微信进联系人，备注里那几行拿掉；有电话时阿里国际站ID记进联系人的联系方式（11-17 起不写回备注）", async () => {
    当(乙);
    const r = await applyProposal(卡({ phone: "13700001234", remark: "要样品\n邮箱：zhou@star.com\n微信：zhou_jl88\n旺旺：xinghe_shop" }) as never);
    expect(r).toMatchObject({ ok: true });
    const p = await prisma.project.findFirstOrThrow({ include: { customer: true } });
    expect(p.ownerId).toBe(乙.id);
    expect(p.customer).toMatchObject({ salesOwnerId: 乙.id, remark: "要样品" });
    expect(await prisma.contactMethod.findFirst({ where: { kind: "wangwang" }, select: { value: true, contactId: true } })).toMatchObject({ value: "xinghe_shop", contactId: expect.any(String) });
    expect(await prisma.contact.findFirstOrThrow({ where: { customerId: p.customerId } })).toMatchObject({
      name: "周经理", phone: "13700001234", email: "zhou@star.com", wechat: "zhou_jl88",
    });
    expect(await prisma.task.count()).toBe(0);
  });

  it("没电话、有旺旺：旺旺当企业号码，再来一张同旺旺的卡被拦", async () => {
    当(甲);
    expect(await applyProposal(卡({ name: "老客户", remark: "旺旺：xinghe_shop" }) as never)).toMatchObject({ ok: true });
    expect((await prisma.customer.findFirstOrThrow()).remark).toBeNull();
    当(乙);
    expect(await applyProposal(卡({ remark: "旺旺：xinghe_shop" }) as never)).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小甲 · 销售成员 · 在职") });
    expect(await prisma.customer.count()).toBe(1);
  });
});

describe("客户名撞上自己名下的客户：「记到这位客户上」（12-15 第三批 E 件）", () => {
  it("第一次确认：不建，回 我名下客户；带着这位再确认：不新建客户，项目和首条沟通挂到这位名下，卡上的号不记", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    const 联系人数 = await prisma.contact.count();
    const 卡面 = 卡({ name: "老客户", phone: "13700005678" });
    const r = await applyProposal(卡面 as never);
    expect(r).toMatchObject({ ok: false, 我名下客户: { id: 老客户.id, 名: "老客户" } });
    expect(await prisma.customer.count()).toBe(1);
    const 记 = await applyProposal(卡面 as never, { 记到客户: 老客户.id });
    expect(记).toMatchObject({ ok: true, 项目: expect.any(String) });
    expect(记.ok && 记.message).toContain("记到了已有客户上");
    expect(await prisma.customer.count()).toBe(1);
    const 新项目 = await prisma.project.findUniqueOrThrow({ where: { id: (记 as { 项目: string }).项目 } });
    expect(新项目).toMatchObject({ customerId: 老客户.id, ownerId: 甲.id, phase: "线索", name: "老客户" });
    expect(await prisma.project.count({ where: { customerId: 老客户.id } })).toBe(2);
    expect(await prisma.contact.count()).toBe(联系人数);
    expect(await prisma.contactMethod.count({ where: { value: { contains: "5678" } } })).toBe(0);
    expect(await prisma.followUp.count({ where: { customerId: 老客户.id } })).toBe(2);
  });

  it("同事拿别人名下客户的 id 硬交 记到客户（按真实可见范围跑）：服务端拦下，不建项目；销售教练（只读、不是负责人）同样拦", async () => {
    await setSetting(规则.按组织看客户.key, true);
    const 老客户 = await 甲先建({ phone: "13700001234" });
    const 项目数 = await prisma.project.count();
    当(乙);
    忘掉企业版范围();
    const 拦 = await 以谁的身份(乙.id, () => applyProposal(卡({ name: "随便一家", phone: "13700002222" }) as never, { 记到客户: 老客户.id }));
    expect(拦).toEqual({ ok: false, error: "这位客户已经不在了（或你看不到），刷新看看" });
    const 教练 = await 造人("coach", "教练丙");
    await prisma.entMember.create({ data: { userId: 教练.id, bizRole: "coach" } });
    忘掉企业版范围();
    当(教练);
    const 拦2 = await 以谁的身份(教练.id, () => applyProposal(卡({ name: "随便二家", phone: "13700003333", 分配方式: 0, ownerId: 甲.id }) as never, { 记到客户: 老客户.id }));
    // 审查 3 起服务端先核「自己负责、同名」：教练不是这位的负责人，先在这道拦下（卡上名字和这位不同，回对不上那句）
    expect(拦2).toEqual({ ok: false, error: "卡上的客户名对不上你名下的这位客户，没记上：请在卡上重新确认" });
    expect(await prisma.project.count()).toBe(项目数);
    expect(await prisma.customer.count()).toBe(1);
  });

  it("自己名下同名的有两位：不指到最早那位，话里写几位、请去客户页记；带着其中一位再确认照旧记得上", async () => {
    const 早 = await 甲先建({ phone: "13700001234" });
    const 晚 = await prisma.customer.create({ data: { name: "老客户", phone: "", salesOwnerId: 甲.id } });
    const 卡面 = 卡({ name: "老客户", phone: "13700005678" });
    const r = await applyProposal(卡面 as never);
    expect(r).toMatchObject({ ok: false, error: expect.stringMatching(/2 位同名.*请打开那位客户的页面记/) });
    expect(r).not.toHaveProperty("我名下客户");
    const 记 = await applyProposal(卡面 as never, { 记到客户: 晚.id });
    expect(记).toMatchObject({ ok: true });
    const 新 = await prisma.project.findUniqueOrThrow({ where: { id: (记 as { 项目: string }).项目 } });
    expect(新.customerId).toBe(晚.id);
    expect(早.id).not.toBe(晚.id);
  });

  it("服务端核「自己负责、同名」（审查 3）：销售管理交下属的同名客户被拦、卡上名字和这位不同被拦，自己同名（大小写、空格不同）放行", async () => {
    await setSetting(规则.按组织看客户.key, true);
    const 老客户 = await 甲先建({ phone: "13700001234" });
    const 管 = await 造人("mgr", "小管");
    await prisma.entMember.create({ data: { userId: 管.id, bizRole: "sales_mgr" } });
    await prisma.entMember.update({ where: { userId: 甲.id }, data: { managerId: 管.id } });
    const 项目数 = await prisma.project.count();
    忘掉企业版范围();
    当(管);
    const 管拦 = await 以谁的身份(管.id, () => applyProposal(卡({ name: "老客户", phone: "13700002244" }) as never, { 记到客户: 老客户.id }));
    expect(管拦).toMatchObject({ ok: false, error: expect.stringContaining("老客户") });
    expect(管拦).not.toHaveProperty("我名下客户");
    expect(await prisma.project.count()).toBe(项目数);
    忘掉企业版范围();
    当(甲);
    const 名不同 = await applyProposal(卡({ name: "别的一家", phone: "13700002255" }) as never, { 记到客户: 老客户.id });
    expect(名不同).toEqual({ ok: false, error: "卡上的客户名对不上你名下的这位客户，没记上：请在卡上重新确认" });
    expect(await prisma.project.count()).toBe(项目数);
    expect(await prisma.customer.count()).toBe(1);
    const 自己 = await applyProposal(卡({ name: " 老 客户 ", phone: "13700002266" }) as never, { 记到客户: 老客户.id });
    expect(自己).toMatchObject({ ok: true, 项目: expect.any(String) });
    expect(await prisma.project.count({ where: { customerId: 老客户.id } })).toBe(2);
    expect(await prisma.customer.count()).toBe(1);
  });
});

describe("认图出的卡：微信、邮箱、国家有自己的格（2026-11-01）", () => {
  it("微信、邮箱格进联系人和查重，国家城市进客户地址，WhatsApp 号当手机记进联系人的联系方式（11-17 起不写进备注；T-0221 起类型里没有 WhatsApp）", async () => {
    当(乙);
    const r = await applyProposal(卡({ id: "card-t1", wechat: "Zhou_JL88", email: "zhou@star.com", whatsapp: "+1 416 555 0100", country: "加拿大", city: "多伦多", 区域去处: ["客户"], remark: "职位：采购" }) as never);
    expect(r).toMatchObject({ ok: true });
    const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true } });
    expect(c).toMatchObject({ addrCountry: "加拿大", addrCity: "多伦多", remark: "职位：采购" });
    expect(await prisma.contactMethod.findFirst({ where: { kind: "phone" }, select: { value: true, contactId: true } })).toEqual({ value: "+14165550100", contactId: c.contacts[0].id });
    expect(c.contacts[0]).toMatchObject({ email: "zhou@star.com", wechat: "Zhou_JL88" });
    当(甲);
    expect(await applyProposal(卡({ id: "card-t2", name: "别家", wechat: "zhou_jl88" }) as never)).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小乙 · 销售成员 · 在职") });
    expect(await applyProposal(卡({ id: "card-t3", name: "别家", remark: "邮箱：ZHOU@star.com" }) as never)).toMatchObject({ ok: false, error: 查重提示.AI建档重复("小乙 · 销售成员 · 在职") });
  });

  it("只有城市没国家：不写地址（不然被当成国内）；卡上格和备注都有微信，用卡上的", async () => {
    当(乙);
    expect(await applyProposal(卡({ id: "card-t4", city: "多伦多", 区域去处: ["客户"], wechat: "card_wx01", remark: "微信：remark_wx01" }) as never)).toMatchObject({ ok: true });
    const c = await prisma.customer.findFirstOrThrow({ include: { contacts: true } });
    expect(c).toMatchObject({ addrCountry: null, addrCity: null });
    expect(c.contacts[0].wechat).toBe("card_wx01");
  });

  it("还有待确认的格：不建", async () => {
    当(乙);
    const r = await applyProposal(卡({ id: "card-t5", country: "", 待确认: ["country"] }) as never);
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain("确认「国家」");
    expect(await prisma.customer.count()).toBe(0);
  });
});

describe("开关关", () => {
  it("不查、不加待办，照旧写线索表", async () => {
    vi.stubEnv("CRM_ENTERPRISE", "");
    当(甲);
    await applyProposal(卡({ phone: "13700001234" }) as never);
    当(乙);
    await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(await prisma.task.count()).toBe(0);
    expect(await prisma.project.count()).toBe(0);
    expect(await prisma.lead.count()).toBeGreaterThanOrEqual(1);
  });

  // F-060：和撞号面板对齐（P-挂靠-01）：露「姓名 · 级别 · 状态」＋「申请挂靠」入口；看不到的不露客户名；公海 / 回避不露负责人
  // 同号协同已把这次录的写进现有项目（卡上带录入信息的真实路径）时不再给挂靠（审后改 3）；挂靠入口只在没走协同时给，下面两条不带录入信息直接查
  const 号手机 = { 类型: "手机号" as const, 值: "13700001234", 键: "13700001234" };
  it("撞同事客户（没走协同）：话里写「姓名 · 级别 · 状态」，卡上带申请挂靠入口（撞号台账 id、负责人）", async () => {
    await 甲先建({ phone: "13700001234" });
    当(乙);
    const r = await AI建档查重详([号手机 as never], 乙);
    expect(r).toMatchObject({ 话: "小甲 · 销售成员 · 在职已有该客户信息，请及时核对", 挂靠: { 键类型: "手机号", 负责人: { 姓名: "小甲", 级别: "销售成员", 状态: "在职" } } });
    expect(r!.挂靠!.撞号id).toBeTruthy();
    expect(await prisma.entDupeHit.count({ where: { userId: 乙.id, customerId: (await prisma.customer.findFirstOrThrow()).id } })).toBe(1);
  });

  it("同号协同已写进现有项目：话照旧、卡上不给挂靠，撞号台账照记（结果 = 写进现有项目）", async () => {
    await 甲先建({ phone: "13700001234" });
    当(乙);
    const r = await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain("小甲");
    expect(r).not.toHaveProperty("挂靠");
    expect(await prisma.entDupeHit.count({ where: { userId: 乙.id, result: "写进现有项目" } })).toBe(1);
  });

  it("看不到的客户不露客户名、不露客户 id（按组织看客户）；挂靠入口照给", async () => {
    await setSetting(规则.按组织看客户.key, true);
    await 甲先建({ phone: "13700001234" });
    忘掉企业版范围();
    当(乙);
    const r = await 以谁的身份(乙.id, () => AI建档查重详([号手机 as never], 乙));
    const 挂 = r?.挂靠;
    expect(挂).toBeTruthy();
    expect(挂!.客户名).toBeNull();
    expect(挂!.客户id).toBeNull();
    expect(挂!.撞号id).toBeTruthy();
    expect(JSON.stringify(r)).not.toContain("老客户");
    expect(r!.话).toContain("小甲 · 销售成员 · 在职");
  });

  it("公海 / 回收站：不露负责人、不给挂靠", async () => {
    const 老客户 = await 甲先建({ phone: "13700001234" });
    await prisma.customerPool.create({ data: { customerId: 老客户.id, userId: 甲.id } });
    当(乙);
    const 公海 = await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(公海).not.toHaveProperty("挂靠");
    expect((公海 as { error: string }).error).not.toContain("小甲");
    当(甲);
    const 回避 = await applyProposal(卡({ phone: "13700001234" }) as never);
    expect(回避).not.toHaveProperty("挂靠");
    expect((回避 as { error: string }).error).not.toContain("小甲 ·");
    expect(await prisma.entDupeHit.count()).toBe(0);
  });
});
