/**
 * T-0759 甲单（含 T-0766、T-0783 项目详情两格）：别线公海里自己的项目打得开，沟通按记录人给。
 * 项目不在公海、客户在别线公海：负责人和上级四路都停在项目页；本人写的沟通给正文、号码打码，别人写的只给条数和最近时间；联系人、别人的附件不给。
 * 项目自己在别线公海、客户不在：只给项目名、客户名。90 天回避优先于「自己写的」。判定表见 src/lib/biz-core/pool-line-scope.ts
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0759-"));
  fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db"), path.join(dir, "A.db"));
  if (fs.existsSync(path.resolve(__dirname, "../prisma/test.db-wal"))) fs.copyFileSync(path.resolve(__dirname, "../prisma/test.db-wal"), path.join(dir, "A.db-wal"));
  return { dir };
});
const 登录 = vi.hoisted(() => ({ user: { id: "", name: "", email: "", role: "SALES", title: "", avatar: null } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("next/navigation", () => ({
  notFound: () => { throw new Error("NOT_FOUND"); },
  redirect: (url: string) => { throw new Error(`REDIRECT:${url}`); },
}));
vi.mock("@/lib/business", async (原) => {
  const m = await 原<typeof import("@/lib/business")>();
  return { ...m, getBusiness: async () => ({ ...(await m.getBusiness()), projectMode: true }) };
});
vi.mock("@/lib/auth", async (原) => ({ ...(await 原<object>()), getCurrentUser: async () => 登录.user, requireUser: async () => 登录.user }));
vi.mock("@/lib/prisma", async () => {
  const { PrismaClient } = await import("@/generated/prisma");
  const { 加上限定 } = await import("@/lib/team-scope");
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1`, log: [{ emit: "event", level: "query" }] });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 项目页去向 } from "@/lib/biz-core/project-page-where";
import ProjectPage from "@/app/(app)/projects/[id]/page";
import CustomerDetailPage from "@/app/(app)/customers/[id]/page";
import PoolLineReadonly from "@/components/customer/PoolLineReadonly";
import { 项目链接们 } from "@/lib/biz-core/project-links";
import { 改项目节点 } from "@/app/(app)/projects/actions";
import { 看板补必填料 } from "@/app/(app)/projects/board-fill-action";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 记项目沟通Action } from "@/actions/project-followup-actions";
import { 搜项目联系人 } from "@/app/(app)/projects/relate-actions";
import { 认父记录 } from "@/app/api/attachments/access";
import { 认附件父记录 } from "@/app/api/attachments/access";
import { loadCustomerFeed, loadFollowHistory, readCustomerFeedRow } from "@/actions/follow-history-actions";
import { 判沟通档, 沟通给看档, 项目给看档 } from "@/lib/biz-core/pool-line-scope";
import { 我写的沟通 } from "@/lib/enterprise/pool-line-own-talk";
import { 项目行地址 } from "@/lib/project/customer-detail-href";
import { 客户页项目列表 } from "@/app/(app)/customers/[id]/project-zone";
import { 全局搜索 } from "@/actions/global-search";
import { 读客户历史, 读项目历史, 读项目历史们 } from "@/app/(app)/customers/[id]/history-actions";
import { 历史入口摘要 } from "@/app/(app)/customers/[id]/history-pool-line";
import { 给明细的项目 } from "@/lib/enterprise/history-detail-projects";
import { 列表最近一句们, 客户页沟通两样, 跟进去处们 } from "@/lib/enterprise/customer-follow-feed";
import { 客户名单数据 } from "@/app/(app)/@pane/roster-data";
import { 项目合并单们 } from "@/actions/merge-actions";
import { 项目单 } from "@/lib/biz-core/project-merge-guard";
import { 复盘沟通of } from "@/packs/board/lib/review-tabs-db";
import { 看全部 } from "@/lib/team-scope";
import { 有效沟通钻取of } from "@/packs/board/lib/eff-talk-db";
import { 最近几周 } from "@/packs/board/lib/eff-talk";
import { 读项目列表, 读名单项目 } from "@/lib/project/list";
import { 公海超时收回 } from "@/lib/flows/timeout-reclaim";
import { 附件文件 } from "@/lib/biz-core/attachments";
import { GET as 取附件, HEAD as 探附件, DELETE as 删附件口 } from "@/app/api/attachments/[id]/route";
import { GET as 列附件口 } from "@/app/api/attachments/route";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";
import { dayjs } from "@/lib/utils";
import { 项目菜单项们 } from "@/app/(app)/projects/[id]/project-menu";
import { 客户在公海项目不单领提示, 无效客户项目不能转提示 } from "@/lib/project-core/pool-rules";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 老板 = "t0759_boss", 内管 = "t0759_mgr_in", 内销 = "t0759_in", 旁人 = "t0759_in2", 组员 = "t0759_member", 大管 = "t0759_mgr_top", 外管 = "t0759_mgr_out", 外销 = "t0759_out";
const 登 = (id: string) => { 登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" }; };
const 以 = <T,>(id: string, f: () => Promise<T>) => { 登(id); return 以谁的身份(id, f); };
const 我 = () => 登录.user as never;
const 设开关 = async (on: boolean) => {
  const { setSetting, invalidateSettingsCache } = await import("@/lib/settings");
  await setSetting("enterprise.pool_by_line.on", on);
  await setSetting("enterprise.rule.org_scope", true);
  invalidateSettingsCache(); 忘掉企业版范围();
};
let 客别: string, 客本: string, 联系人: string, 沟通: string, 管写: string, 图自: string, 图他: string, 图管: string;
const 项: Record<"别" | "本" | "商" | "外池" | "本池", string> = { 别: "", 本: "", 商: "", 外池: "", 本池: "" };

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 大管, 内管, 内销, 旁人, 组员, 外管, 外销]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" },
    { userId: 大管, bizRole: "sales_mgr", line: "内贸" }, { userId: 内管, bizRole: "sales_mgr", line: "内贸", managerId: 大管 }, { userId: 外管, bizRole: "sales_mgr", line: "外贸" },
    { userId: 内销, bizRole: "sales", line: "内贸", managerId: 内管 }, { userId: 旁人, bizRole: "sales", line: "内贸" },
    { userId: 组员, bizRole: "sales", line: "内贸" }, { userId: 外销, bizRole: "sales", line: "外贸", managerId: 外管 },
  ] });
  const 建客 = async (name: string, bizLine: string, phone: string) => {
    const c = await raw.customer.create({ data: { name, bizLine, phone, school: "某某学校", remark: "客户备注YYY", salesOwnerId: 老板 } });
    await raw.customerPool.create({ data: { customerId: c.id } });
    return c.id;
  };
  客别 = await 建客("探-别线客", "外贸", "13000000101");
  客本 = await 建客("探-本线客", "内贸", "13000000102");
  联系人 = (await raw.contact.create({ data: { customerId: 客别, name: "联系人ZZZ", position: "采购总监", phone: "021-67890123", wechat: "wx_0123", isPrimary: true } })).id;
  await raw.contactCustomer.create({ data: { contactId: 联系人, customerId: 客别 } });
  const 线索 = await raw.lead.create({ data: { name: "来源线索QQQ", contact: "联系人ZZZ", phone: "13500007777", ownerId: 内销, status: "已转化", customerId: 客别 } as never });
  const 建项 = async (name: string, customerId: string, ownerId: string, amount: number, bizLine: string, x: object = {}) => {
    const p = await raw.project.create({ data: { name, customerId, ownerId, creatorId: ownerId, phase: "订单", node: "备货", amount, bizLine, ...x } });
    if (p.phase === "订单") await raw.projectNodeLog.create({ data: { projectId: p.id, userId: ownerId, fromPhase: "商机", toPhase: "订单", toNode: "备货", at: 此刻 } });
    return p.id;
  };
  项.别 = await 建项("探-别线客的项目", 客别, 内销, 50000, "内贸", { contactId: 联系人, location: "某街88号", addrProvince: "某省", sourceLeadId: 线索.id, demandStatus: "需求值WWW" });
  项.本 = await 建项("探-本线客的项目", 客本, 内销, 7000, "内贸");
  项.商 = await 建项("探-别线客的商机", 客别, 内销, 8000, "内贸", { phase: "商机", node: "需求确认" });
  项.外池 = await 建项("探-公海外贸项目", 客别, 老板, 90000, "外贸", { pooledAt: 此刻, nextStepText: "下一步VVV" });
  项.本池 = await 建项("探-公海内贸项目", 客本, 老板, 3000, "内贸", { pooledAt: 此刻 });
  await raw.projectMember.create({ data: { projectId: 项.别, userId: 组员, inviteStatus: "JOINED" } });
  沟通 = (await raw.followUp.create({ data: { customerId: 客别, ownerId: 内销, type: "PHONE", title: "跟进", content: "沟通正文XYZ 打13911112222", occurredAt: 此刻 } })).id;
  await raw.followUpProject.create({ data: { followUpId: 沟通, projectId: 项.别, node: "备货" } });
  await raw.attachment.create({ data: { projectId: 项.别, name: "附件UUU.png", mime: "image/png", size: 1, sha256: "x" } as never });
  管写 = (await raw.followUp.create({ data: { customerId: 客别, ownerId: 内管, type: "PHONE", title: "跟进", content: "上级写的MMM 打13722223333", occurredAt: new Date(此刻.getTime() - 60_000) } })).id;
  await raw.followUpProject.create({ data: { followUpId: 管写, projectId: 项.别, node: "备货" } });
  const 传 = async (followUpId: string, userId: string, name: string) => (await raw.attachment.create({ data: { followUpId, userId, name, mime: "image/png", size: 1, sha256: name } as never })).id;
  图自 = await 传(沟通, 内销, "自己传的图AAA.png"); 图他 = await 传(沟通, 内管, "别人传到我那条BBB.png"); 图管 = await 传(管写, 内管, "上级的图CCC.png");
  await 设开关(true);
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => { vi.useRealTimers(); await raw.$disconnect(); fs.rmSync(临时.dir, { recursive: true, force: true }); });

/** 客户那边的内容：联系人名、职位、号码、微信、学校、备注、沟通正文、附件名、来源线索、所在地、画像 */
const 漏 = /联系人ZZZ|采购总监|67890123|wx_0123|13000000101|13500007777|某某学校|客户备注YYY|13911112222|13722223333|附件UUU|别人传到我那条BBB|来源线索QQQ|某街88号|某省|需求值WWW/;

type 落 = { 跳: string[]; 停: "项目页" | "客户只读页" | "完整客户页" | "404" };
/** 从一个地址开始，照页面真抛出的跳转一路走到停；超过 4 跳 = 来回跳 */
const 走 = async (id: string, 起: string): Promise<落> => {
  const 跳: string[] = [];
  let 到 = 起;
  for (let i = 0; i < 5; i++) {
    const u = new URL(到, "http://x"), [, 类, 号] = u.pathname.split("/");
    const 参 = { params: Promise.resolve({ id: decodeURIComponent(号) }), searchParams: Promise.resolve(Object.fromEntries(u.searchParams)) } as never;
    try {
      const el = await 以(id, () => (类 === "projects" ? ProjectPage(参) : CustomerDetailPage(参))) as { type: unknown };
      return { 跳, 停: 类 === "projects" ? "项目页" : el.type === PoolLineReadonly ? "客户只读页" : "完整客户页" };
    } catch (e) {
      const 话 = (e as Error).message, m = /^REDIRECT:(.*)$/.exec(话);
      if (m) { 到 = m[1]; 跳.push(到); continue; }
      if (话 === "NOT_FOUND") return { 跳, 停: "404" };
      throw e;
    }
  }
  throw new Error(`来回跳：${跳.join(" → ")}`);
};
const 三路 = async (id: string, 项目: string, 客: string) => {
  const 链 = (await 以(id, () => 项目链接们(我(), [项目]))).get(项目)!;
  return { 链, 列表: await 走(id, 链), 直链: await 走(id, `/projects/${项目}`), 客户页: await 走(id, `/customers/${客}?project=${项目}`) };
};

describe("一、别线公海客户名下、不在公海的项目", () => {
  it.each([["负责人本人", 内销], ["他的销售管理", 内管]])("%s：三路都停在项目页，不来回跳", async (_n, id) => {
    const r = await 三路(id, 项.别, 客别);
    expect(r.链).toBe(`/projects/${项.别}`);
    expect(r.列表).toEqual({ 跳: [], 停: "项目页" });
    expect(r.直链).toEqual({ 跳: [], 停: "项目页" });
    expect(r.客户页).toEqual({ 跳: [`/projects/${项.别}`], 停: "项目页" });
  });
  it.each([["负责人本人", 内销], ["他的销售管理", 内管]])("%s：下发的整份数据有金额、进度，本人写的沟通有正文、别人写的只有条数，没有联系人、整号、别人的附件、来源线索、所在地；画像只给负责人", async (_n, id) => {
    const r = await 以(id, () => 读项目详情(我(), 项.别));
    if (r.种 !== "有") throw new Error("该看得到");
    expect(r.props.p).toMatchObject({ amount: 50000, phase: "订单", node: "备货", contact: null, 客户资料不给: true, 沟通收起: { 条数: 1 } });
    const 我的 = id === 内销 ? "沟通正文XYZ 打139****2222" : "上级写的MMM 打137****3333", 他的 = id === 内销 ? "上级写的MMM" : "沟通正文XYZ";
    expect(r.props.p.followUps.map((f) => f.content)).toEqual([我的]);
    expect(r.props.p.followUps[0].附件?.map((a) => a.name)).toEqual([id === 内销 ? "自己传的图AAA.png" : "上级的图CCC.png"]);
    expect(r.props.p.followUps[0].本人可改到).toBeUndefined();
    expect(JSON.stringify(r)).not.toContain(他的);
    expect(r.props.p.customer).toMatchObject({ name: "探-别线客", school: null });
    expect(r.props.联系人们).toEqual([]);
    // 画像：负责人本人要靠它推节点，给（T-0759 乙）；上级照旧不给
    if (id === 内销) expect(r.props.p.画像?.值.demandStatus).toBe("需求值WWW"); else expect(r.props.p.画像).toBeUndefined();
    for (const x of [r, await 以(id, () => 看板补必填料(项.别))]) expect(id === 内销 ? JSON.stringify(x).replaceAll("需求值WWW", "") : JSON.stringify(x)).not.toMatch(漏);
  });
  it("隔级上级：三路停在项目页，下属和直属上级写的都收起，只有条数", async () => {
    const r = await 三路(大管, 项.别, 客别);
    expect([r.列表.停, r.直链.停, r.客户页.停]).toEqual(["项目页", "项目页", "项目页"]);
    const x = await 以(大管, () => 读项目详情(我(), 项.别));
    if (x.种 !== "有") throw new Error("该看得到");
    expect(x.props.p).toMatchObject({ followUps: [], 沟通收起: { 条数: 2 } });
    expect(JSON.stringify(x)).not.toMatch(/沟通正文XYZ|上级写的MMM/);
  });
  it("客户页不带 ?project=、带的不是这位客户的项目、带的是公海里的项目：照旧只读页", async () => {
    expect(await 走(内销, `/customers/${客别}`)).toEqual({ 跳: [], 停: "客户只读页" });
    expect(await 走(内销, `/customers/${客别}?project=${项.本}`)).toEqual({ 跳: [], 停: "客户只读页" });
    expect(await 走(内销, `/customers/${客别}?project=没有这个`)).toEqual({ 跳: [], 停: "客户只读页" });
  });
  it("同线无关的销售：三路都打不开", async () => {
    const r = await 三路(旁人, 项.别, 客别);
    expect(r.列表.停).toBe("404");
    expect(r.直链.停).toBe("404");
    expect(r.客户页).toEqual({ 跳: [], 停: "客户只读页" });
  });
  it.each([["负责人本人", 内销], ["他的销售管理", 内管], ["同线无关的销售", 旁人]])("项目自己也在别线公海：%s三路都是客户只读页", async (_n, id) => {
    const r = await 三路(id, 项.外池, 客别);
    expect([r.列表.停, r.直链.停, r.客户页.停]).toEqual(["客户只读页", "客户只读页", "客户只读页"]);
  });
  it("项目组员、系统管理员、别线（客户本线）销售：和现在一样，不停在项目页 / 只读页", async () => {
    for (const id of [组员, 老板]) {
      expect(await 以(id, () => 项目页去向(我(), 项.别))).toEqual({ 种: "客户页", 到: `/customers/${客别}?project=${项.别}` });
      expect((await 以(id, () => 项目链接们(我(), [项.别]))).get(项.别)).toBe(`/customers/${客别}?project=${项.别}`);
    }
    expect((await 以(外销, () => 项目页去向(我(), 项.别))).种).toBe("无");
    expect(await 以(外销, () => 项目页去向(我(), 项.外池))).toEqual({ 种: "客户页", 到: `/customers/${客别}?project=${项.外池}` });
    expect(await 以(内销, () => 项目页去向(我(), 项.本))).toEqual({ 种: "客户页", 到: `/customers/${客本}?project=${项.本}` });
  });
  it("「公海按业务线」关着：负责人照旧去客户页，内容照给", async () => {
    await 设开关(false);
    try {
      expect(await 以(内销, () => 项目页去向(我(), 项.别))).toEqual({ 种: "客户页", 到: `/customers/${客别}?project=${项.别}` });
      const r = await 以(内销, () => 读项目详情(我(), 项.别));
      expect(JSON.stringify(r)).toMatch(/联系人ZZZ/);
      expect(JSON.stringify(r)).toMatch(/沟通正文XYZ/);
    } finally { await 设开关(true); }
  });
});
describe("一之二、节点必填含主联系人、挂着的联系人没有任何联系方式", () => {
  let 缺号项 = "", 缺号人 = "";
  beforeAll(async () => {
    const 节点 = 字典of(true).节点们.商机[0];
    缺号人 = (await raw.contact.create({ data: { customerId: 客别, name: "缺号联系人EEE" } })).id;
    缺号项 = (await raw.project.create({ data: { name: "探-缺号项目", customerId: 客别, ownerId: 内销, creatorId: 内销, phase: "商机", node: 节点, bizLine: "内贸", contactId: 缺号人 } })).id;
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { [节点]: ["主联系人"] } } });
    invalidateSettingsCache();
  });
  afterAll(async () => {
    await raw.project.delete({ where: { id: 缺号项 } });
    await raw.contact.delete({ where: { id: 缺号人 } });
    await raw.setting.deleteMany({ where: { key: "orgRules" } });
    invalidateSettingsCache();
  });
  it.each([["负责人本人", 内销], ["他的销售管理", 内管]])("%s：照说还差所属联系人，整份数据不带是哪一位；开关关着照旧带名字", async (_n, id) => {
    const 读 = async () => {
      const r = await 以(id, () => 读项目详情(我(), 缺号项));
      if (r.种 !== "有") throw new Error("该看得到");
      return r;
    };
    const 开 = await 读();
    expect(开.props.p.必填?.还差).toContain("主联系人");
    expect(JSON.stringify(开)).not.toContain("缺号联系人EEE");
    expect(JSON.stringify(开)).not.toContain(缺号人);
    expect(JSON.stringify(await 以(id, () => 看板补必填料(缺号项)))).not.toContain("缺号联系人EEE");
    await 设开关(false);
    try { expect((await 读()).props.p.必填?.缺联系方式).toEqual({ id: 缺号人, name: "缺号联系人EEE" }); } finally { await 设开关(true); }
  });
});


describe("二、沟通按记录人给", () => {
  it("判定表：回避优先，再别线，再记录人", () => {
    for (const 别线 of [true, false]) for (const 本人 of [true, false]) expect(判沟通档({ 回避: true, 别线, 本人 })).toBe("收起·回避");
    expect(判沟通档({ 回避: false, 别线: true, 本人: true })).toBe("本人正文");
    expect(判沟通档({ 回避: false, 别线: true, 本人: false })).toBe("收起·别线");
    for (const 本人 of [true, false]) expect(判沟通档({ 回避: false, 别线: false, 本人 })).toBe("照现状");
  });
  it("客户只读页、看全部沟通、重读一条：只回本人写的，打码，别人的只有条数", async () => {
    const r = await 以(内销, () => 我写的沟通(我(), { customerId: 客别 }));
    expect(r.rows.map((x) => x.content)).toEqual(["沟通正文XYZ 打139****2222"]);
    expect(r.别人).toEqual({ 条数: 1, 最近: new Date(此刻.getTime() - 60_000).toISOString() });
    for (const f of [loadCustomerFeed, loadFollowHistory]) {
      const x = await 以(内销, () => f(客别));
      expect(x).toMatchObject({ ok: true, hasMore: false });
      expect(JSON.stringify(x)).toContain("沟通正文XYZ 打139****2222");
      expect(JSON.stringify(x)).not.toMatch(漏);
      expect(JSON.stringify(x)).not.toContain("上级写的MMM");
    }
    expect(await 以(内销, () => readCustomerFeedRow(客别, 管写))).toMatchObject({ ok: false });
    expect((await 以(旁人, () => 我写的沟通(我(), { customerId: 客别 }))).rows).toEqual([]);
  });
  it("附件：本人记且本人传的能看；别人传到我那条的、别人记的不给；自己项目上自己传的能传能删（T-0759 乙），上级在别人的项目上不放开", async () => {
    const 看 = async (id: string, 图: string, 改: boolean | "删" = false) => { const a = (await raw.attachment.findUnique({ where: { id: 图 } }))!; return !("错" in (await 以(id, () => 认附件父记录(a, 改)))); };
    expect([await 看(内销, 图自), await 看(内销, 图他), await 看(内销, 图管)]).toEqual([true, false, false]);
    expect([await 看(内管, 图管), await 看(内管, 图他), await 看(内管, 图自)]).toEqual([true, false, false]);
    expect([await 看(内销, 图自, true), await 看(内销, 图自, "删"), await 看(内销, 图他, true), await 看(内销, 图他, "删")]).toEqual([true, true, false, false]);
    expect([await 看(内管, 图管, true), await 看(内管, 图管, "删")]).toEqual([false, false]);
  });
  it("本人放走客户：第 89 天项目打不开、自己写的也收起（包在 看全部 里判也一样）；满 90 天恢复", async () => {
    const 原 = await raw.customerPool.findUnique({ where: { customerId: 客别 } });
    const 设 = async (天: number) => {
      const at = new Date(此刻.getTime() - 天 * 86_400_000);
      await raw.customerPool.update({ where: { customerId: 客别 }, data: { at } });
      await raw.customer.update({ where: { id: 客别 }, data: { poolPrevOwnerId: 内销 } });
      await raw.customerOwnerLog.deleteMany({ where: { customerId: 客别 } });
      await raw.customerOwnerLog.create({ data: { customerId: 客别, fromOwnerId: 内销, toOwnerId: null, userId: 内销, kind: "pool-release", at } as never });
      忘掉企业版范围();
    };
    const 行 = [{ id: 沟通, ownerId: 内销, customerId: 客别 }];
    try {
      await 设(89);
      expect((await 走(内销, `/projects/${项.别}`)).停).toBe("404");
      expect((await 以(内销, () => 看全部(() => 沟通给看档(我(), 行, 此刻)))).get(沟通)?.档).toBe("收起·回避");
      expect((await 以(内销, () => 项目给看档(我(), [项.别]))).get(项.别)).toBe("回避");
      expect((await 走(内管, `/projects/${项.别}`)).停).toBe("项目页");
      await 设(90);
      expect((await 走(内销, `/projects/${项.别}`)).停).toBe("项目页");
      expect((await 以(内销, () => 看全部(() => 沟通给看档(我(), 行, 此刻)))).get(沟通)?.档).toBe("本人正文");
    } finally {
      await raw.customer.update({ where: { id: 客别 }, data: { poolPrevOwnerId: null } });
      await raw.customerPool.update({ where: { customerId: 客别 }, data: { at: 原!.at } });
      await raw.customerOwnerLog.deleteMany({ where: { customerId: 客别 } });
      忘掉企业版范围();
    }
  });
  it("全局搜索：客户在别线公海、自己没进公海的项目照给阶段", async () => {
    expect(JSON.stringify(await 以(内销, () => 全局搜索("探-别线客的项目")))).toMatch(/备货/);
  });
  it("列表、看板点项目名：标了进不了客户详情的给项目页地址", () => {
    expect(项目行地址({ id: "p", customerId: "c", customerName: "x", 进不了客户详情: true }, true)).toBe("/projects/p");
  });
});

describe("二之二、客户是自己的、项目自己在别线公海", () => {
  let 客 = "", 池 = "", 我记 = "", 他记 = "";
  beforeAll(async () => {
    客 = (await raw.customer.create({ data: { name: "探-自己的客", bizLine: "内贸", phone: "13000000109", school: "自己客学校", salesOwnerId: 内销 } })).id;
    池 = (await raw.project.create({ data: { name: "探-别线池项目", customerId: 客, ownerId: 外销, creatorId: 外销, phase: "商机", node: "需求确认", amount: 66600, bizLine: "外贸", pooledAt: 此刻, nextStepText: "下一步PPP" } })).id;
    const 记 = async (ownerId: string, content: string) => { const f = await raw.followUp.create({ data: { customerId: 客, ownerId, type: "PHONE", title: "跟进", content, occurredAt: 此刻 } }); await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 池, node: "需求确认" } }); return f.id; };
    我记 = await 记(内销, "我记的RRR 13511112222"); 他记 = await 记(外销, "同事记的SSS");
  });
  it("项目页只给名，客户页带 ?project= 转过来，不来回跳；阶段、金额、下一步都不出", async () => {
    const r = await 三路(内销, 池, 客);
    expect([r.列表, r.直链]).toEqual([{ 跳: [], 停: "项目页" }, { 跳: [], 停: "项目页" }]);
    expect(r.客户页).toEqual({ 跳: [`/projects/${池}`], 停: "项目页" });
    const x = await 以(内销, () => 读项目详情(我(), 池));
    expect(x).toMatchObject({ 种: "只给名", 项目名: "探-别线池项目", 客户名: "探-自己的客" });
    expect(JSON.stringify(x)).not.toMatch(/\b66600\b|需求确认|下一步PPP|同事记的SSS|13511112222/);
    expect(JSON.stringify(await 以(内销, () => 客户页项目列表(我(), 客)))).not.toMatch(/\b66600\b|需求确认/);
    expect((await 以(内销, () => 项目给看档(我(), [池, 项.别]))).get(池)).toBe("只给名");
    expect(JSON.stringify(await 以(内销, () => 全局搜索("探-别线池项目")))).not.toMatch(/需求确认/);
  });
  it("客户页沟通：自己写的给、打码（总控 12-22 定），同事写的收起、行还在", async () => {
    const x = await 以(内销, () => loadCustomerFeed(客));
    if (!x.ok) throw new Error(x.error);
    expect(x.rows.find((f) => f.id === 我记)?.content).toBe("我记的RRR 135****2222");
    expect(x.rows.find((f) => f.id === 他记)?.content).toBe("别业务线的公海客户，内容不显示");
    expect(JSON.stringify(x)).not.toContain("同事记的SSS");
  });
  it("客户页沟通的附件：别线公海项目上只给本人传的、名字打码、不给删；不挂别线的照旧；上传人编号都不下发", async () => {
    const 普项 = (await raw.project.create({ data: { name: "探-自己客的普通项目", customerId: 客, ownerId: 内销, creatorId: 内销, phase: "商机", node: "需求确认", bizLine: "内贸" } })).id;
    const 普记 = (await raw.followUp.create({ data: { customerId: 客, ownerId: 内销, type: "PHONE", title: "跟进", content: "普通沟通", occurredAt: 此刻 } })).id;
    await raw.followUpProject.create({ data: { followUpId: 普记, projectId: 普项, node: "需求确认" } });
    const 传 = (followUpId: string, userId: string, name: string) => raw.attachment.create({ data: { followUpId, userId, name, mime: "image/png", size: 1, sha256: "ab12", createdAt: 此刻 } as never });
    await 传(我记, 内销, "我传的13511112222.png"); await 传(我记, 外销, "同事传到我那条DDD.png"); await 传(他记, 外销, "同事的图EEE.png");
    await 传(普记, 内销, "普通我传.png"); await 传(普记, 外销, "普通同事传.png");
    try {
      const x = await 以(内销, () => loadCustomerFeed(客));
      if (!x.ok) throw new Error(x.error);
      const 附 = (id: string) => x.rows.find((f) => f.id === id)?.附件 ?? [];
      expect(附(我记)).toHaveLength(1);
      expect(附(我记)[0].name).toMatch(/^我传的.*\*.*\.png$/);
      expect(附(我记)[0].可删).toBeUndefined();
      expect(附(他记)).toEqual([]);
      expect(附(普记).map((a) => [a.name, a.可删]).sort()).toEqual([["普通同事传.png", undefined], ["普通我传.png", "限时"]].sort());
      expect(JSON.stringify(x)).not.toMatch(/传的人|同事传到我那条DDD|同事的图EEE|我传的13511112222/);
    } finally {
      await raw.attachment.deleteMany({ where: { followUpId: { in: [我记, 他记, 普记] } } });
      await raw.followUp.delete({ where: { id: 普记 } });
      await raw.project.delete({ where: { id: 普项 } });
    }
  });
  it("复盘「沟通」：项目在别线公海也判，自己写的打码、同事写的收起，条数不变", async () => {
    const x = await 以(内销, () => 看全部(() => 复盘沟通of(undefined, { 段: "custom", 区间: { from: dayjs(此刻).format("YYYY-MM-DD"), to: dayjs(此刻).format("YYYY-MM-DD") }, now: dayjs(此刻), 我: 我() } as never)));
    const 在 = x.行.filter((f) => f.projectId === 池);
    expect(在.map((f) => f.内容).sort()).toEqual(["别业务线的公海客户，内容不显示", "我记的RRR 135****2222"].sort());
  });
  it("开关关着：阶段、同事写的照给", async () => {
    await 设开关(false);
    try {
      expect((await 以(内销, () => 读项目详情(我(), 池))).种).toBe("有");
      expect(JSON.stringify(await 以(内销, () => loadCustomerFeed(客)))).toContain("同事记的SSS");
    } finally { await 设开关(true); }
  });
});

describe("二之三、附件接口真取一遍（GET /api/attachments/<编号>）", () => {
  const 原目录 = process.env.CRM_DATA_DIR;
  let 普客 = "", 普图 = "", 自录 = "", 池录 = "";
  beforeAll(async () => {
    process.env.CRM_DATA_DIR = path.join(临时.dir, "data");
    fs.mkdirSync(path.dirname(附件文件("cabc12345678")), { recursive: true });
    普客 = (await raw.customer.create({ data: { name: "探-普通客", bizLine: "内贸", phone: "", salesOwnerId: 内销 } })).id;
    const 普项 = (await raw.project.create({ data: { name: "探-普通项目", customerId: 普客, ownerId: 内销, creatorId: 内销, phase: "商机", node: "需求确认", bizLine: "内贸" } })).id;
    // 客户是自己的、不在公海，项目自己在别线公海：文件名打不打码只能靠「只本人传的」这一格
    const 池项 = (await raw.project.create({ data: { name: "探-普客的别线池项目", customerId: 普客, ownerId: 外销, creatorId: 外销, phase: "商机", node: "需求确认", bizLine: "外贸", pooledAt: 此刻 } })).id;
    const 记 = async (projectId: string) => { const f = await raw.followUp.create({ data: { customerId: 普客, ownerId: 内销, type: "PHONE", title: "跟进", content: "普通", occurredAt: 此刻 } }); await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "需求确认" } }); return f.id; };
    const 传 = async (followUpId: string, name: string, mime: string) => (await raw.attachment.create({ data: { followUpId, userId: 内销, name, mime, size: 10, sha256: "ab12" } as never })).id;
    普图 = await 传(await 记(普项), "普通图13911112222.png", "image/png");
    自录 = await 传(沟通, "录音13911112222.mp3", "audio/mpeg");
    池录 = await 传(await 记(池项), "池里录音13911112222.mp3", "audio/mpeg");
    await raw.attachment.updateMany({ where: { id: { in: [图自, 图他, 图管] } }, data: { sha256: "ab12" } }); // ETag 只能是 ASCII
    for (const id of [图自, 图他, 图管, 普图, 自录, 池录]) fs.writeFileSync(附件文件(id), "0123456789");
  });
  afterAll(async () => {
    await raw.attachment.delete({ where: { id: 自录 } });
    if (原目录 === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 原目录;
  });
  const 取 = (id: string, 图: string, headers: Record<string, string> = {}) => 以(id, () => 取附件(new Request(`http://x/api/attachments/${图}`, { headers }), { params: Promise.resolve({ id: 图 }) }));
  const 名 = (r: Response) => decodeURIComponent(r.headers.get("content-disposition")!.split("filename*=UTF-8''")[1]);

  it("别线公海：自己记、自己传的 200；别人传到我那条的、别人记的 404，上级取下属的也 404", async () => {
    const r = await 取(内销, 图自);
    expect(r.status).toBe(200);
    expect(await r.text()).toBe("0123456789");
    for (const [谁, 图] of [[内销, 图他], [内销, 图管], [内管, 图自], [旁人, 图自]]) expect((await 取(谁, 图)).status).toBe(404);
    expect((await 取(内管, 图管)).status).toBe(200);
  });
  it("录音：整取、分段取都行，文件名里的号码打码；客户不在公海、项目在别线公海的也打码", async () => {
    for (const 录 of [自录, 池录]) {
      const 整 = await 取(内销, 录), 段 = await 取(内销, 录, { range: "bytes=2-5" });
      expect([整.status, 段.status]).toEqual([200, 206]);
      expect(await 段.text()).toBe("2345");
      expect(段.headers.get("content-range")).toBe("bytes 2-5/10");
      for (const x of [整, 段]) { expect(名(x)).toMatch(/录音.*\*.*\.mp3$/); expect(名(x)).not.toContain("13911112222"); }
    }
  });
  it("沟通记在看得到的客户名下、却挂在客户在别线公海的自己项目上（老数据）：只认本人记、本人传的，列、看、下载、探、删都一样", async () => {
    const 项 = (await raw.project.create({ data: { name: "探-客户不一致的项目", customerId: 客别, ownerId: 内销, creatorId: 内销, phase: "商机", node: "需求确认", bizLine: "内贸" } })).id;
    const 记 = async (ownerId: string) => { const f = await raw.followUp.create({ data: { customerId: 普客, ownerId, type: "PHONE", title: "跟进", content: "老数据", occurredAt: 此刻 } }); await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 项, node: "需求确认" } }); return f.id; };
    const 传 = async (followUpId: string, userId: string, name: string) => { const id = (await raw.attachment.create({ data: { followUpId, userId, name, mime: "image/png", size: 10, sha256: "ab12", createdAt: 此刻 } as never })).id; fs.writeFileSync(附件文件(id), "0123456789"); return id; };
    const 我条 = await 记(内销), 他条 = await 记(内管);
    const 我我 = await 传(我条, 内销, "我传13911112222.png"), 我他 = await 传(我条, 内管, "别人传到我这条.png"), 他他 = await 传(他条, 内管, "别人的.png"), 他我 = await 传(他条, 内销, "我传到别人那条.png");
    const 参 = (图: string) => ({ params: Promise.resolve({ id: 图 }) });
    const 列 = (f: string) => 以(内销, () => 列附件口(new Request(`http://x/api/attachments?followUpId=${f}`)));
    const 四样 = async (图: string) => [
      (await 取(内销, 图)).status,
      (await 以(内销, () => 取附件(new Request(`http://x/api/attachments/${图}?download`), 参(图)))).status,
      (await 以(内销, () => 探附件(new Request(`http://x/api/attachments/${图}`, { method: "HEAD" }), 参(图)))).status,
    ];
    try {
      for (const 图 of [我他, 他他, 他我]) {
        expect.soft(await 四样(图)).toEqual([404, 404, 404]);
        expect.soft((await 以(内销, () => 删附件口(new Request("http://x", { method: "DELETE" }), 参(图)))).status).toBe(404);
        expect(await raw.attachment.count({ where: { id: 图 } })).toBe(1);
      }
      expect.soft((await 列(他条)).status).toBe(404);
      const 我列 = await 列(我条);
      expect(我列.status).toBe(200);
      const { 附件 } = await 我列.json() as { 附件: { id: string; name: string }[] };
      expect.soft(附件.map((a) => a.id)).toEqual([我我]);
      expect.soft(JSON.stringify(附件)).not.toContain("13911112222");
      expect(await 四样(我我)).toEqual([200, 200, 200]);
      expect(名(await 取(内销, 我我))).not.toContain("13911112222");
      expect("错" in (await 以(内销, () => 认父记录({ followUpId: 他条 }, true)))).toBe(true);
      expect(await 以(内销, () => 认父记录({ followUpId: 我条 }, true))).toMatchObject({ 只本人传的: 内销 });
      expect((await 以(内销, () => 删附件口(new Request("http://x", { method: "DELETE" }), 参(我我)))).status).toBe(200);
    } finally {
      await raw.attachment.deleteMany({ where: { followUpId: { in: [我条, 他条] } } });
      await raw.followUp.deleteMany({ where: { id: { in: [我条, 他条] } } });
      await raw.project.delete({ where: { id: 项 } });
    }
  });
  it("普通客户的附件照常 200，文件名原样", async () => {
    const r = await 取(内销, 普图);
    expect(r.status).toBe(200);
    expect(名(r)).toBe("普通图13911112222.png");
  });
});

describe("二之四、列表、有效沟通明细、兼角色、教练、只读创建人", () => {
  const 兼管 = "t0759_dual", 教练 = "t0759_coach", 市场 = "t0759_market";
  let 只读项 = "", 市场写 = "";
  beforeAll(async () => {
    for (const id of [兼管, 教练, 市场]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: "SALES" } });
    await raw.entMember.createMany({ data: [
      { userId: 兼管, bizRole: "sales,sales_mgr", line: "内贸" }, { userId: 教练, bizRole: "coach", line: "内贸" }, { userId: 市场, bizRole: "marketing_mgr", line: "内贸" },
    ] });
    忘掉企业版范围();
    const 客 = (await raw.customer.create({ data: { name: "探-市场建的客", bizLine: "外贸", phone: "", salesOwnerId: 老板 } })).id;
    await raw.customerPool.create({ data: { customerId: 客 } });
    const 人 = (await raw.contact.create({ data: { name: "联系人KKK", position: "校长", customerId: 客 } })).id;
    只读项 = (await raw.project.create({ data: { name: "探-市场建的项目", customerId: 客, ownerId: 内销, creatorId: 市场, contactId: 人, phase: "商机", node: "需求确认", bizLine: "内贸" } })).id;
    const 记 = async (ownerId: string, content: string) => { const f = await raw.followUp.create({ data: { customerId: 客, ownerId, type: "PHONE", title: "跟进", content, occurredAt: 此刻 } }); await raw.followUpProject.create({ data: { followUpId: f.id, projectId: 只读项, node: "需求确认" } }); return f.id; };
    市场写 = await 记(市场, "市场写的HHH 13511113333"); await 记(内销, "销售写的GGG");
  });
  it("项目列表真取数：这种项目标了进不了客户详情，点名字去项目页；开关关着照旧去客户页", async () => {
    const 行 = async () => (await 以(内销, () => 读项目列表(我(), {}, 公海超时收回))).行.find((r) => r.id === 项.别)!;
    const r = await 行();
    expect(项目行地址(r, true)).toBe(`/projects/${项.别}`);
    expect(JSON.stringify(r)).not.toMatch(漏);
    await 设开关(false);
    try { expect(项目行地址(await 行(), true)).toBe(`/customers/${客别}?project=${项.别}`); } finally { await 设开关(true); }
  });
  it("名单「最近一句」：最近那条是自己写的给、打码；是别人写的不给，标沟通被遮", async () => {
    const 行 = async (id: string) => (await 以(id, () => 读名单项目(我(), 字典of(true)))).rows.find((r) => r.id === 项.别)!;
    expect((await 行(内销)).lastNote).toBe("沟通正文XYZ 打139****2222");
    expect(await 行(内管)).toMatchObject({ lastNote: null, 沟通被遮: true });
  });
  it("有效沟通明细：自己看自己的给、打码；上级看下属的收起，条数不变", async () => {
    const 看 = (id: string) => 以(id, () => 有效沟通钻取of([内销], { 人: 内销, 周们: 最近几周(此刻, 4), 我: 我(), now: 此刻 }));
    const 自 = await 看(内销), 上 = await 看(内管);
    expect(自.行.find((x) => x.id === 沟通)?.内容).toBe("跟进：沟通正文XYZ 打139****2222");
    expect(上.行.find((x) => x.id === 沟通)?.内容).toBe("别业务线的公海客户，内容不显示");
    expect(上.总数).toBe(自.总数);
  });
  it("销售兼销售管理：自己的项目停在项目页，自己写的给、打码，直属下级写的收起", async () => {
    const 原 = await raw.entMember.findUnique({ where: { userId: 内管 } });
    await raw.entMember.update({ where: { userId: 内管 }, data: { bizRole: "sales,sales_mgr" } });
    忘掉企业版范围();
    try {
      expect((await 走(内管, `/projects/${项.别}`)).停).toBe("项目页");
      const r = await 以(内管, () => 读项目详情(我(), 项.别));
      if (r.种 !== "有") throw new Error("该看得到");
      expect(r.props.p.followUps.map((f) => f.content)).toEqual(["上级写的MMM 打137****3333"]);
      expect(r.props.p).toMatchObject({ 沟通收起: { 条数: 1 } });
    } finally { await raw.entMember.update({ where: { userId: 内管 }, data: { bizRole: 原!.bizRole } }); 忘掉企业版范围(); }
    // 不是他团队的：兼角色也不多放
    expect((await 走(兼管, `/projects/${项.别}`)).停).toBe("404");
  });
  it("教练：设了业务线的，别线公海上别人写的一样收起，附件不给；没设线的照旧", async () => {
    const 行 = [{ id: 沟通, ownerId: 内销, customerId: 客别 }];
    const 档 = async () => (await 以(教练, () => 沟通给看档(我(), 行, 此刻))).get(沟通)?.档;
    expect(await 档()).toBe("收起·别线");
    const r = await 以(教练, () => 读项目详情(我(), 项.别));
    if (r.种 !== "有") throw new Error("该看得到");
    expect(r.props.p).toMatchObject({ followUps: [], 沟通收起: { 条数: 2 } });
    expect(JSON.stringify(r)).not.toMatch(/沟通正文XYZ|上级写的MMM|联系人ZZZ/);
    await raw.entMember.update({ where: { userId: 教练 }, data: { line: null } }); 忘掉企业版范围();
    try { expect(await 档()).toBe("照现状"); } finally { await raw.entMember.update({ where: { userId: 教练 }, data: { line: "内贸" } }); 忘掉企业版范围(); }
  });
  it("只靠创建人看得到的只读视图：别人写的正文、联系人不给，自己写的给、打码；开关关着照旧", async () => {
    const 读 = async () => { const r = await 以(市场, () => 读项目详情(我(), 只读项)); if (r.种 !== "有") throw new Error("该看得到"); return r; };
    const r = await 读();
    expect(r.props.p.followUps.map((f) => [f.id, f.content])).toEqual([[市场写, "市场写的HHH 135****3333"]]);
    expect(r.props.p).toMatchObject({ contact: null, 沟通收起: { 条数: 1 } });
    expect(JSON.stringify(r)).not.toMatch(/销售写的GGG|联系人KKK|13511113333/);
    await 设开关(false);
    try { expect(JSON.stringify(await 读())).toMatch(/销售写的GGG/); } finally { await 设开关(true); }
  });
  it("自己写的因回避收起：不算进「别人写的 N 条」", async () => {
    // 市场自己把客户放走：客户那一层回避，自己写的也收起
    const 客 = (await raw.project.findUnique({ where: { id: 只读项 }, select: { customerId: true } }))!.customerId;
    await raw.customerOwnerLog.create({ data: { customerId: 客, fromOwnerId: 市场, toOwnerId: null, userId: 市场, kind: "pool-release", at: 此刻 } as never });
    忘掉企业版范围();
    try {
      const r = await 以(市场, () => 读项目详情(我(), 只读项));
      if (r.种 !== "有") throw new Error("该看得到");
      expect(r.props.p).toMatchObject({ followUps: [], 沟通收起: { 条数: 1 } });
    } finally { await raw.customerOwnerLog.deleteMany({ where: { customerId: 客 } }); 忘掉企业版范围(); }
  });
});

describe("二之五、T-0762 三处小口", () => {
  const 市创 = "t0762_market";
  let 客 = "", 池 = "", 推 = "", 池记 = "", 推记 = "", 自记 = "";
  beforeAll(async () => {
    await raw.user.create({ data: { id: 市创, email: `${市创}@x.com`, name: 市创, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 市创, bizRole: "channel_ops", line: "内贸" } });
    忘掉企业版范围();
    客 = (await raw.customer.create({ data: { name: "探-市场建的客", bizLine: "内贸", phone: "", salesOwnerId: 内销 } })).id;
    await raw.customerCreator.create({ data: { customerId: 客, userId: 市创 } });
    const 建 = async (name: string, ownerId: string, bizLine: string, pooledAt: Date | null) => (await raw.project.create({ data: { name, customerId: 客, ownerId, creatorId: ownerId, phase: "商机", node: "需求确认", bizLine, pooledAt } })).id;
    池 = await 建("探-市场客的别线池项目", 外销, "外贸", 此刻); 推 = await 建("探-市场客的在推项目", 内销, "内贸", null);
    const 记 = async (projectId: string, ownerId: string) => { const f = await raw.followUp.create({ data: { customerId: 客, ownerId, type: "PHONE", title: "跟进", content: "TTT", occurredAt: 此刻 } }); await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: "需求确认" } }); return f.id; };
    池记 = await 记(池, 外销); 推记 = await 记(推, 内销); 自记 = await 记(池, 市创);
  });
  const 看 = async (id: string, followUpId: string, 传的人 = 外销) => !("错" in (await 以(id, () => 认附件父记录({ opportunityId: null, leadId: null, contactId: null, projectId: null, followUpId, userId: 传的人 }, false))));

  it("附件：市场创建人的客户不在公海、项目在别线公海，别人记的不给；自己记自己传的、在推项目上的照给", async () => {
    expect(await 看(市创, 池记)).toBe(false);
    expect(await 看(市创, 自记, 市创)).toBe(true);
    expect(await 看(市创, 推记)).toBe(true);
  });
  it("附件：在推项目的负责人（也是客户负责人）、直属上级、系统管理员照给；别线公海项目上系统管理员照给", async () => {
    for (const id of [内销, 内管, 老板]) expect([id, await 看(id, 推记)]).toEqual([id, true]);
    expect(await 看(老板, 池记)).toBe(true);
  });
  it("附件：「公海按业务线」关着，市场创建人照旧能看", async () => {
    await 设开关(false);
    try { expect(await 看(市创, 池记)).toBe(true); } finally { await 设开关(true); }
  });

  it("项目转让：客户在客户公海里，谁点都会被拒的灰着，写的就是服务端拒绝那句；页头和「更多操作」同一处判", async () => {
    const 灰 = async (id: string, 项目: string) => {
      const r = await 以(id, () => 读项目详情(我(), 项目));
      if (r.种 !== "有") throw new Error("该看得到");
      const 项 = 项目菜单项们(r.props).find((x) => x.key === "transfer");
      return { 能: r.props.p.能转让, 灰: 项?.灰 };
    };
    // 服务端 改项目 拒绝用的是同一个 客户在公海项目不能转话，两句拒绝在 ent-owner-carry.test.ts 验
    for (const id of [内销, 内管, 老板]) {
      expect(await 灰(id, 项.别)).toEqual({ 能: false, 灰: 客户在公海项目不单领提示 });
    }
    await raw.customer.update({ where: { id: 客别 }, data: { poolInvalidAt: 此刻 } });
    try {
      expect(await 灰(内销, 项.别)).toEqual({ 能: false, 灰: 无效客户项目不能转提示 });
    } finally { await raw.customer.update({ where: { id: 客别 }, data: { poolInvalidAt: null } }); }
    expect(await 灰(内销, 推)).toEqual({ 能: true, 灰: undefined });
  });

  it("旧通知（客户页地址）转到项目页：giveup=1、crec 都带过去，别的参数、不像样的录音编号不带", async () => {
    const 起 = `/customers/${客别}?project=${项.别}`;
    expect(await 走(内销, `${起}&giveup=1&crec=rec_1`)).toEqual({ 跳: [`/projects/${项.别}?giveup=1&crec=rec_1`], 停: "项目页" });
    expect((await 走(内销, `${起}&crec=rec_1`)).跳).toEqual([`/projects/${项.别}?crec=rec_1`]);
    expect((await 走(内销, `${起}&giveup=2&crec=a%2Fb&focus=x`)).跳).toEqual([`/projects/${项.别}`]);
  });
});

describe("二之六、客户是自己的、项目在公海：历史变更、最近一句、下一步、项目附件（T-0766 旁路）", () => {
  const 晚 = (分: number) => new Date(此刻.getTime() + 分 * 60_000 - 3_600_000);
  const 客: Record<"外" | "内" | "我", string> = { 外: "", 内: "", 我: "" }, 池: typeof 客 = { 外: "", 内: "", 我: "" };
  const 行 = () => Object.values(客).map((id) => ({ id, lastFollowAt: 此刻 }));
  beforeAll(async () => {
    for (const k of ["外", "内", "我"] as const) {
      客[k] = (await raw.customer.create({ data: { name: `探-旁路客${k}`, bizLine: "内贸", phone: "", salesOwnerId: 内销, lastFollowAt: 此刻 } })).id;
      const p = await raw.project.create({ data: { name: `探-旁路项目${k}`, customerId: 客[k], ownerId: 外销, creatorId: 外销, phase: "商机", node: "需求确认", bizLine: k === "内" ? "内贸" : "外贸", pooledAt: 此刻, nextStepAt: 此刻, nextStepText: "旁路下一步" } });
      池[k] = p.id;
      await raw.projectNodeLog.create({ data: { projectId: p.id, userId: 外销, fromPhase: "商机", fromNode: "需求确认", toPhase: "商机", toNode: "方案报价", reason: "旁路原因 13900001111", at: 此刻 } });
      await raw.entLeadVerifyLog.create({ data: { projectId: p.id, step: "核实", verdict: "有效", note: "旁路说明", userId: 外销, at: 此刻 } });
      const b = await raw.entBlocker.create({ data: { code: `T0766-${k}`, title: "旁路卡点", projectId: p.id, customerId: 客[k], phase: "商机", type: "其它", impact: "高", obstacle: "x", description: "x", dueDays: 3, dueAt: 此刻, creatorId: 外销 } });
      await raw.entBlockerLog.create({ data: { blockerId: b.id, userId: 外销, action: "create", note: "旁路卡点备注", at: 此刻 } });
      const 记 = async (ownerId: string, title: string, content: string, 分: number) => { const f = await raw.followUp.create({ data: { customerId: 客[k], ownerId, type: "PHONE", title, content, occurredAt: 晚(分) } }); await raw.followUpProject.create({ data: { followUpId: f.id, projectId: p.id, node: "需求确认" } }); };
      await 记(外销, "同号再次录入", "旁路同号", 1);
      await 记(外销, "跟进", "旁路同事写的", 2);
      if (k === "我") await 记(内销, "跟进", "旁路我写的 13911112222", 3);
    }
  });
  const 历史 = async (id: string, k: "外" | "内") => {
    const 节 = await 以(id, () => 读项目历史们(客[k], 池[k])), 页 = await 以(id, () => 读项目历史(客[k], 池[k])), 客页 = await 以(id, () => 读客户历史(客[k], "全部"));
    if (!节.ok || !页.ok || !客页.ok) throw new Error("该看得到");
    return { 头: 节.项目们, 页, 全: JSON.stringify([节, 页, 客页]) };
  };
  const 细 = /旁路原因|旁路说明|旁路卡点|旁路同号|需求确认|方案报价|13900001111/;
  it("历史变更：别线公海项目只剩名字，节点、原因、卡点、线索验证、同号录入都不出", async () => {
    const r = await 历史(内销, "外");
    expect(r.头).toEqual([{ id: 池.外, 名: "探-旁路项目外", 阶段: "别业务线公海", 条数: 0, 只给名: true }]);
    expect(r.页).toMatchObject({ 建档: null, 行们: [], 更早: null });
    expect(r.全).not.toMatch(细);
    expect(await 以(内销, () => 给明细的项目(我(), [池.外, 池.内]))).toEqual([池.内]);
    // 入口小方框：条数不算它，个数照数
    expect(await 以(内销, () => 历史入口摘要(我(), 客.外, [池.外], [池.外]))).toMatchObject({ 项目: 0, 项目数: 1 });
    expect(await 以(老板, () => 历史入口摘要(我(), 客.外, [池.外], [池.外]))).toMatchObject({ 项目: 3, 项目数: 1 });
  });
  it("历史变更：本线公海项目、系统管理员、开关关着，明细一样不少", async () => {
    const 全有 = (x: string) => { for (const w of ["旁路原因", "旁路说明", "旁路卡点", "旁路同号"]) expect(x).toContain(w); };
    全有((await 历史(内销, "内")).全);
    全有((await 历史(老板, "外")).全);
    await 设开关(false);
    try { 全有((await 历史(内销, "外")).全); } finally { await 设开关(true); }
  });
  it("客户列表「最近一句」：同事写的不给，自己写的给、打码；本线的、系统管理员、开关关着照给", async () => {
    const 句 = (id: string) => 以(id, () => 列表最近一句们(我(), 行(), true));
    expect(await 句(内销)).toEqual({ [客.内]: "旁路同事写的", [客.我]: "旁路我写的 139****2222" });
    const 全 = { [客.外]: "旁路同事写的", [客.内]: "旁路同事写的", [客.我]: "旁路我写的 13911112222" };
    expect(await 句(老板)).toEqual(全);
    await 设开关(false);
    try { expect(await 句(内销)).toEqual(全); } finally { await 设开关(true); }
  });
  it("展开别线公海项目：项目合并单（对方项目名、合并人、时间）不给；本线的、系统管理员、开关关着照给", async () => {
    for (const k of ["外", "内"] as const) await raw.entCustomerMerge.create({ data: { kind: 项目单, fromId: `t0766_并掉${k}`, intoId: 池[k], byUserId: 外销, fromName: "旁路并掉的项目", detail: "{}", at: 此刻 } });
    const 单 = async (id: string, k: "外" | "内") => (await 以(id, () => 项目合并单们(池[k]))).map((m) => m.从);
    expect(await 单(内销, "外")).toEqual([]);
    expect(await 单(内销, "内")).toEqual(["旁路并掉的项目"]);
    expect(await 单(老板, "外")).toEqual(["旁路并掉的项目"]);
    await 设开关(false);
    try { expect(await 单(内销, "外")).toEqual(["旁路并掉的项目"]); } finally { await 设开关(true); }
  });
  it("90 天内放回、已被下属领走，没有别线项目：列表、名单不给自己写的那句（T-0804，同复盘、客户页），同一页有别线的也不连累；开关开关都一样", async () => {
    const 回 = (await raw.customer.create({ data: { name: "探-放回又领走", bizLine: "内贸", phone: "", salesOwnerId: 内销, lastFollowAt: 此刻 } })).id;
    await raw.followUp.create({ data: { customerId: 回, ownerId: 内管, type: "PHONE", title: "跟进", content: "放回前写的 13911114444", occurredAt: 晚(4), createdAt: 晚(4) } });
    await raw.customerOwnerLog.create({ data: { customerId: 回, fromOwnerId: 内管, toOwnerId: null, userId: 内管, kind: "pool-release", at: 晚(5) } as never });
    忘掉企业版范围();
    const 看 = async () => {
      const 表 = await 以(内管, () => 列表最近一句们(我(), [...行(), { id: 回, lastFollowAt: 此刻 }], true));
      const { rows } = (await 以(内管, () => 客户名单数据())).data;
      return [表[回], rows.find((r) => r.id === 回)?.lastNote, 表[客.外]];
    };
    try {
      expect(await 看()).toEqual([undefined, null, undefined]);
      await 设开关(false);
      try { expect(await 看()).toEqual([undefined, null, "旁路同事写的"]); } finally { await 设开关(true); }
    } finally { await raw.customerOwnerLog.deleteMany({ where: { customerId: 回 } }); 忘掉企业版范围(); }
  });
  it("查询条数：开关开着关着一样多；判回避、别线合成一句（T-0804），列表用它顶掉查公海那句，名单固定一句，不查留痕明细", async () => {
    const 净 = "t0766_clean";
    await raw.user.create({ data: { id: 净, email: `${净}@x.com`, name: 净, password: "x", role: "SALES" } });
    await raw.entMember.create({ data: { userId: 净, bizRole: "sales", line: "内贸" } });
    const c = (await raw.customer.create({ data: { name: "探-净客", bizLine: "内贸", phone: "", salesOwnerId: 净, lastFollowAt: 此刻 } })).id;
    const p = (await raw.project.create({ data: { name: "探-净项目", customerId: c, ownerId: 净, creatorId: 净, phase: "商机", node: "需求确认", bizLine: "内贸" } })).id;
    const f = (await raw.followUp.create({ data: { customerId: c, ownerId: 净, type: "PHONE", title: "跟进", content: "净的", occurredAt: 晚(1) } })).id;
    await raw.followUpProject.create({ data: { followUpId: f, projectId: p, node: "需求确认" } });
    // 设置、字典、组织、登录人有进程内短缓存，读不读看缓存到没到期，不算进来
    const 缓存表 = new Set(["Setting", "EntDictItem", "User", "EntMember", "EntDept"]);
    let 表们: string[] = [];
    (raw as unknown as { $on: (e: "query", f: (e: { query: string }) => void) => void }).$on("query", (e) => { const t = e.query.includes("SELECT '挂' AS t") ? "沟通底" : /FROM\s+`main`\.`(\w+)`/.exec(e.query)?.[1]; if (t && !缓存表.has(t)) 表们.push(t); });
    const 等 = () => new Promise((r) => setTimeout(r, 30)); // 查询事件是异步送到的
    const 数 = async (f: () => Promise<unknown>) => { await 以(净, f); await 等(); 表们 = []; await 以(净, f); await 等(); return [...表们].sort(); };
    const 列表 = () => 数(() => 列表最近一句们(我(), [{ id: c, lastFollowAt: 此刻 }], true)), 名单 = () => 数(() => 客户名单数据());
    const 开 = { 列表: await 列表(), 名单: await 名单() };
    await 设开关(false);
    try {
      const 关 = { 列表: await 列表(), 名单: await 名单() };
      expect(关.列表).toContain("FollowUp");
      expect([...关.列表, ...关.名单]).not.toContain("CustomerOwnerLog");
      expect(开.列表).toEqual(关.列表);
      expect(开.名单).toEqual(关.名单);
      for (const 们 of [关.列表, 关.名单]) expect(们.filter((t) => t === "沟通底")).toHaveLength(1);
      expect(关.列表).not.toContain("CustomerPool");
    } finally { await 设开关(true); }
  });
  it("客户详情中栏名单「最近一句」：同一把尺", async () => {
    const 句 = async (id: string) => { const { rows } = (await 以(id, () => 客户名单数据())).data; return Object.values(客).map((c) => rows.find((r) => r.id === c)?.lastNote); };
    expect(await 句(内销)).toEqual([null, "旁路同事写的", "旁路我写的 139****2222"]);
    expect(await 句(老板)).toEqual(["旁路同事写的", "旁路同事写的", "旁路我写的 13911112222"]);
  });
  it("项目「下一步」：别线公海的时间、文字都不下发；本线的、系统管理员照给", async () => {
    const 取 = async (id: string, k: "外" | "内") => {
      const [, 去处] = await 以(id, () => 客户页沟通两样(我(), 客[k]));
      expect(await 以(id, () => 跟进去处们(我(), 客[k]))).toEqual(去处);
      return 去处.find((x) => x.id === 池[k])!;
    };
    expect(await 取(内销, "外")).toMatchObject({ 名: "探-旁路项目外", 下一步: null, 下一步墙钟: null, 下一步文字: null });
    expect((await 取(内销, "内")).下一步文字).toBe("旁路下一步");
    expect((await 取(老板, "外")).下一步文字).toBe("旁路下一步");
  });
  it("项目附件：别线公海项目按编号也取不到；本线的、系统管理员、开关关着照给", async () => {
    const 图 = async (k: "外" | "内") => (await raw.attachment.create({ data: { projectId: 池[k], userId: 外销, name: "旁路合同.png", mime: "image/png", size: 1, sha256: "ab" } as never }));
    const 外图 = await 图("外"), 内图 = await 图("内");
    const 能 = async (id: string, a: typeof 外图) => !("错" in (await 以(id, () => 认附件父记录(a, false))));
    expect([await 能(内销, 外图), await 能(内销, 内图), await 能(老板, 外图)]).toEqual([false, true, true]);
    expect("错" in (await 以(内销, () => 认父记录({ projectId: 池.外 }, false)))).toBe(true);
    await 设开关(false);
    try { expect(await 能(内销, 外图)).toBe(true); } finally { await 设开关(true); }
  });
});

describe("三、这种项目上的写操作（放最后：会改数据）", () => {
  it("改金额：成功；界面拿不到联系人、交上来的是空，原来挂的联系人不许被清掉", async () => {
    const r = await 以(内销, () => 编辑项目(项.别, { amount: 51000, contactId: null }));
    expect(r).toMatchObject({ ok: true });
    expect(await raw.project.findUnique({ where: { id: 项.别 }, select: { amount: true, contactId: true } })).toEqual({ amount: 51000, contactId: 联系人 });
    expect(JSON.stringify(r)).not.toMatch(漏);
  });
  it("记沟通：记得上；回的话不带联系人；之后项目页上本人看得到自己这条", async () => {
    const r = await 以(内销, () => 记项目沟通Action(项.商, { type: "PHONE", content: "电话里谈了报价，对方要补充资料", occurredAt: dayjs(此刻).subtract(1, "day").format("YYYY-MM-DD HH:mm"), 阶段: "商机", 明确回复: true, 下一步: "发报价单", 下一步时间: null } as never));
    expect(r).toMatchObject({ ok: true });
    expect(JSON.stringify(r)).not.toMatch(漏);
    expect(JSON.stringify(await 以(内销, () => 读项目详情(我(), 项.商)))).toContain("电话里谈了报价");
  });
  it("痛点、需求描述、项目名、备注：下发打码；原样交回不写回打码样子；改了还带码的拒存", async () => {
    const 原 = { name: "13812345678", painPoints: "找13633334444问", dealDemand: "要的量问13633335555", remark: "备注13633336666" };
    await raw.project.update({ where: { id: 项.别 }, data: 原 });
    const 读 = await 以(内销, () => 读项目详情(我(), 项.别));
    if (读.种 !== "有") throw new Error("该看得到");
    expect(JSON.stringify(读)).not.toMatch(/13812345678|13633334444|13633335555|13633336666/);
    const 码 = { name: 读.props.p.name, painPoints: 读.props.p.项目新字段!.painPoints!, dealDemand: 读.props.p.成交钱!.dealDemand!, remark: 读.props.p.remark! };
    expect(await 以(内销, () => 编辑项目(项.别, 码))).toMatchObject({ ok: true });
    expect(await raw.project.findUnique({ where: { id: 项.别 }, select: { name: true, painPoints: true, dealDemand: true, remark: true } })).toEqual(原);
    for (const 格 of ["painPoints", "dealDemand"] as const) expect(await 以(内销, () => 编辑项目(项.别, { [格]: `${码[格]}，再补一句` }))).toMatchObject({ ok: false });
    expect(await 以(内销, () => 编辑项目(项.别, { painPoints: "没有号码的新痛点" }))).toMatchObject({ ok: true });
  });
  it("改进程：往后推一格推得动，回话不带联系人", async () => {
    const [起, 到] = 字典of(true).节点们.商机;
    await raw.project.update({ where: { id: 项.商 }, data: { node: 起 } });
    const r = await 以(内销, () => 改项目节点(项.商, { phase: "商机", node: 到, result: null } as never));
    expect(r).toEqual(expect.objectContaining({ ok: true }));
    expect(JSON.stringify(r)).not.toMatch(漏);
    expect((await raw.project.findUnique({ where: { id: 项.商 }, select: { node: true } }))!.node).toBe(到);
  });
  it("附件只认自己传的；搜联系人给空，不带出内容", async () => {
    for (const 改 of [false, true]) expect(await 以(内销, () => 认父记录({ projectId: 项.别 }, 改))).toMatchObject({ 只本人传的: 内销 });
    for (const 改 of [false, true]) expect("错" in (await 以(内管, () => 认父记录({ projectId: 项.别 }, 改)))).toBe(true);
    expect(await 以(内销, () => 认父记录({ followUpId: 沟通 }, false))).toMatchObject({ 只本人传的: 内销 });
    expect(await 以(内销, () => 认父记录({ followUpId: 沟通 }, true))).toMatchObject({ 只本人传的: 内销 });
    expect(await 以(内销, () => 搜项目联系人(项.别, ""))).toEqual([]);
  });
});
