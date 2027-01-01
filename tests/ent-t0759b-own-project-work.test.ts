/**
 * T-0759 乙：客户在别线公海时，负责人在自己的项目上要能把活干完——给自己记的沟通传截图 / 录音、传项目方案、填画像推节点。
 * 只放负责人本人：附件只给自己传的，客户资料仍只有名字；直属上级、别线的人、无关的人照旧（判定见 src/lib/enterprise/pool-line-own-project.ts）
 */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 临时 = vi.hoisted(() => {
  const fs = process.getBuiltinModule("node:fs") as typeof import("node:fs");
  const os = process.getBuiltinModule("node:os") as typeof import("node:os");
  const path = process.getBuiltinModule("node:path") as typeof import("node:path");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "crm-t0759b-"));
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
  const raw = new PrismaClient<import("@/generated/prisma").Prisma.PrismaClientOptions>({ datasourceUrl: `file:${path.join(临时.dir, "A.db")}?connection_limit=1` });
  return { prisma: 加上限定(raw), defaultClient: raw };
});

import { defaultClient as raw } from "@/lib/prisma";
import { 以谁的身份, 忘掉企业版范围 } from "@/lib/biz-core/visibility";
import { 读项目详情 } from "@/app/(app)/projects/[id]/load";
import { 看板推进预检, 改项目节点 } from "@/app/(app)/projects/actions";
import { 看板补必填料 } from "@/app/(app)/projects/board-fill-action";
import { 编辑项目 } from "@/actions/project-edit-actions";
import { 改项目画像Action } from "@/actions/project-profile-actions";
import { 归类 } from "@/lib/project/required-fill";
import { GET as 列, POST as 传 } from "@/app/api/attachments/route";
import { GET as 取, DELETE as 删 } from "@/app/api/attachments/[id]/route";
import { 做项目卡 } from "@/lib/agent/apply-project";
import { getBusiness } from "@/lib/business";
import { 附件文件 } from "@/lib/biz-core/attachments";
import { 字典of } from "@/lib/project-core/stage-dict";
import { 默认组织规则 } from "@/lib/project-core/org-rules";
import { setSetting, invalidateSettingsCache } from "@/lib/settings";

const 此刻 = new Date(1_700_000_000_000); // 注入的固定时钟
const 老板 = "t0759b_boss", 内管 = "t0759b_mgr", 内销 = "t0759b_in", 旁人 = "t0759b_in2", 外销 = "t0759b_out";
const 以 = <T,>(id: string, f: () => Promise<T>) => {
  登录.user = { ...登录.user, id, name: id, email: `${id}@x.com`, role: id === 老板 ? "ADMIN" : "SALES" };
  return 以谁的身份(id, f);
};
const 我 = () => 登录.user as never;
const [起, 到] = 字典of(true).节点们.商机;
const 漏 = /联系人ZZZ|采购总监|67890123|13000000101|某某学校|客户备注YYY|上级写的MMM|上级的图CCC|上级的方案DDD|某街88号|某省/;
let 客 = "", 项 = "", 池项 = "", 沟通 = "", 管写 = "", 池沟通 = "", 图管 = "", 方案管 = "", 图他 = "";
const 原目录 = process.env.CRM_DATA_DIR;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"], now: 此刻 });
  process.env.CRM_ENTERPRISE = "1";
  process.env.CRM_DATA_DIR = path.join(临时.dir, "data");
  delete process.env.DESKTOP_LOCAL;
  fs.mkdirSync(path.dirname(附件文件("cabc12345678")), { recursive: true });
  for (const t of ["ContactCustomer", "ContactMethod", "Attachment", "ProjectNodeLog", "ProjectMember", "Project", "AiConversation", "AiProject", "Setting", "AuditLog", "ImportBatch", "Task", "FollowPlan", "FollowUpSource", "FollowUp", "ContractOwner", "Contract", "Opportunity", "Contact", "UnassignedContact", "Lead", "CustomerPool", "CustomerClaim", "EntMember", "EntDept"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  await raw.$executeRawUnsafe('UPDATE "Customer" SET referrerCustomerId = NULL, attributionCustomerId = NULL');
  for (const t of ["Customer", "Channel", "User"]) await raw.$executeRawUnsafe(`DELETE FROM "${t}"`);
  for (const id of [老板, 内管, 内销, 旁人, 外销]) await raw.user.create({ data: { id, email: `${id}@x.com`, name: id, password: "x", role: id === 老板 ? "ADMIN" : "SALES" } });
  await raw.entMember.createMany({ data: [
    { userId: 老板, bizRole: "director" }, { userId: 内管, bizRole: "sales_mgr", line: "内贸" },
    { userId: 内销, bizRole: "sales", line: "内贸", managerId: 内管 }, { userId: 旁人, bizRole: "sales", line: "内贸" }, { userId: 外销, bizRole: "sales", line: "外贸" },
  ] });
  客 = (await raw.customer.create({ data: { name: "探-别线客", bizLine: "外贸", phone: "13000000101", school: "某某学校", remark: "客户备注YYY", salesOwnerId: 老板 } })).id;
  await raw.customerPool.create({ data: { customerId: 客 } });
  const 人 = (await raw.contact.create({ data: { customerId: 客, name: "联系人ZZZ", position: "采购总监", phone: "021-67890123", isPrimary: true } })).id;
  await raw.contactCustomer.create({ data: { contactId: 人, customerId: 客 } });
  const 建项 = async (name: string, x: object = {}) => (await raw.project.create({ data: { name, customerId: 客, ownerId: 内销, creatorId: 内销, phase: "商机", node: 起, bizLine: "内贸", contactId: 人, ...x } })).id;
  项 = await 建项("探-自己的项目", { addrProvince: "某省", location: "某街88号" });
  池项 = await 建项("探-进了公海的项目", { pooledAt: 此刻, bizLine: "外贸", ownerId: 老板 });
  const 记 = async (ownerId: string, content: string, projectId: string) => {
    const f = await raw.followUp.create({ data: { customerId: 客, ownerId, type: "PHONE", title: "跟进", content, occurredAt: 此刻 } });
    await raw.followUpProject.create({ data: { followUpId: f.id, projectId, node: 起 } });
    return f.id;
  };
  沟通 = await 记(内销, "自己写的", 项); 管写 = await 记(内管, "上级写的MMM", 项); 池沟通 = await 记(内销, "公海项目上写的", 池项);
  const 存 = async (x: object, name: string) => { const a = await raw.attachment.create({ data: { userId: 内管, name, mime: "image/png", size: 10, sha256: "ab12", ...x } as never }); fs.writeFileSync(附件文件(a.id), "0123456789"); return a.id; };
  图管 = await 存({ followUpId: 管写 }, "上级的图CCC.png"); 图他 = await 存({ followUpId: 沟通 }, "上级的图CCC2.png"); 方案管 = await 存({ projectId: 项, tag: "合同" }, "上级的方案DDD.png");
  await setSetting("enterprise.pool_by_line.on", true);
  await setSetting("enterprise.rule.org_scope", true);
  await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { [起]: ["价格感知", "需求类型", "项目方案"] } } });
  invalidateSettingsCache(); 忘掉企业版范围();
});
beforeEach(() => { process.env.CRM_ENTERPRISE = "1"; 忘掉企业版范围(); });
afterAll(async () => {
  vi.useRealTimers(); await raw.$disconnect();
  if (原目录 === undefined) delete process.env.CRM_DATA_DIR; else process.env.CRM_DATA_DIR = 原目录;
  fs.rmSync(临时.dir, { recursive: true, force: true });
});

const 发 = async (id: string, q: string, 类型 = "image/png", 名 = "我的图13911112222.png") => {
  const r = await 以(id, () => 传(new Request(`http://x/api/attachments?${q}&name=${encodeURIComponent(名)}`, { method: "POST", body: "0123456789", headers: { "content-type": 类型 } })));
  return { status: r.status, j: (await r.json()) as { error?: string; 附件?: { id: string } } };
};
const 开 = async (id: string, 图: string) => (await 以(id, () => 取(new Request(`http://x/api/attachments/${图}`), { params: Promise.resolve({ id: 图 }) }))).status;
const 列名 = async (id: string, q: string) => { const r = await 以(id, () => 列(new Request(`http://x/api/attachments?${q}`))); return { status: r.status, 名: ((await r.json()) as { 附件?: { name: string }[] }).附件?.map((a) => a.name) }; };
const 读 = async (id: string) => { const r = await 以(id, () => 读项目详情(我(), 项)); if (r.种 !== "有") throw new Error("该看得到"); return r.props; };

describe("一、附件", () => {
  let 我的图 = "", 我的方案 = "";
  it("负责人给自己记的沟通传截图、录音：传得上、自己打得开，页面和列表都有，文件名里的号码打码", async () => {
    const 图 = await 发(内销, `followUpId=${沟通}`), 音 = await 发(内销, `followUpId=${沟通}`, "audio/mpeg", "录音.mp3");
    expect([图.status, 音.status], JSON.stringify([图.j, 音.j])).toEqual([200, 200]);
    我的图 = 图.j.附件!.id;
    expect(await 开(内销, 我的图)).toBe(200);
    const 列的 = await 列名(内销, `followUpId=${沟通}`);
    expect(列的.名).toHaveLength(2);
    expect(JSON.stringify(列的)).not.toMatch(/13911112222|CCC/);
    expect((await 读(内销)).p.followUps.find((f) => f.id === 沟通)!.附件).toHaveLength(2);
  });
  it("别人记的沟通、进了公海的项目上的沟通：传不上", async () => {
    expect((await 发(内销, `followUpId=${管写}`)).status).toBe(404);
    expect((await 发(内销, `followUpId=${池沟通}`)).status).toBe(404);
  });
  it("负责人传项目方案：传得上；附件区只列、只数自己传的", async () => {
    const r = await 发(内销, `projectId=${项}&tag=方案`, "application/pdf", "方案.pdf");
    expect(r.status, JSON.stringify(r.j)).toBe(200);
    我的方案 = r.j.附件!.id;
    expect(await 开(内销, 我的方案)).toBe(200);
    expect(await 列名(内销, `projectId=${项}&tag=方案`)).toEqual({ status: 200, 名: ["方案.pdf"] });
    expect(await 列名(内销, `projectId=${项}&tag=合同`)).toEqual({ status: 200, 名: [] });
    expect((await 读(内销)).p.项目附件).toEqual({ 合同: 0, 方案: 1, 验收报告: 0, 其它: 0, 只读: false });
  });
  it("别人传的，负责人按网址打不开、删不掉；直属上级、无关的人、别线的人打不开负责人传的，也传不进来", async () => {
    for (const 图 of [图管, 图他, 方案管]) {
      expect(await 开(内销, 图)).toBe(404);
      expect((await 以(内销, () => 删(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: 图 }) }))).status).toBe(404);
    }
    for (const id of [内管, 旁人, 外销]) {
      for (const 图 of [我的图, 我的方案]) expect(await 开(id, 图), `${id} 打开了`).not.toBe(200);
      expect((await 发(id, `projectId=${项}&tag=方案`)).status).not.toBe(200);
      expect((await 发(id, `followUpId=${沟通}`)).status).not.toBe(200);
    }
    for (const id of [内管, 旁人]) for (const 图 of [我的图, 我的方案]) expect(await 开(id, 图)).toBe(404);
  });
  it("自己刚传的删得掉（沟通附件 30 分钟内，同原规矩），过了 30 分钟不行", async () => {
    const 新 = (await 发(内销, `followUpId=${沟通}`)).j.附件!.id;
    await raw.attachment.update({ where: { id: 新 }, data: { createdAt: 此刻 } }); // 库默认时刻是真钟，对到注入的钟上
    const 删它 = () => 以(内销, () => 删(new Request("http://x", { method: "DELETE" }), { params: Promise.resolve({ id: 新 }) }));
    vi.setSystemTime(此刻.getTime() + 31 * 60_000);
    try { expect((await 删它()).status).toBe(403); } finally { vi.setSystemTime(此刻); }
    expect((await 删它()).status).toBe(200);
  });
});

describe("二、推节点", () => {
  const 环of = (p: { 所在地?: unknown; 画像?: unknown }) => ({ 能就地改: true, 改不了话: "", 有所在地: !!p.所在地, 有画像: !!p.画像, 联系人数: 0 });
  it("画像格给负责人，项目页和看板补填框都填得了；整份数据不带客户资料、别人的内容和补画像记录", async () => {
    const { p } = await 读(内销);
    expect(p.画像?.项们.length).toBeGreaterThan(0);
    expect(p.画像).not.toHaveProperty("补记录们");
    expect(归类("价格感知", 环of(p)).类).toBe("填");
    const 料 = await 以(内销, () => 看板补必填料(项));
    if (!料.ok) throw new Error(料.error);
    expect([料.能就地改, 归类("需求类型", 环of(料.p)).类, !!料.p.项目附件]).toEqual([true, "填", true]);
    for (const x of [p, 料]) expect(JSON.stringify(x)).not.toMatch(漏);
  });
  it("直属上级：看得到项目，画像、附件仍不给", async () => {
    const { p } = await 读(内管);
    expect(p).toMatchObject({ 客户资料不给: true });
    expect(p.画像).toBeUndefined();
    expect(p.项目附件).toBeUndefined();
  });
  it("所在地：全空又是必填才给空格子填；填过一部分的不给看，也不会被空格子盖掉", async () => {
    expect((await 读(内销)).p.所在地).toBeNull();
    const 另 = (await raw.project.create({ data: { name: "探-没地址", customerId: 客, ownerId: 内销, creatorId: 内销, phase: "商机", node: 到, bizLine: "内贸" } })).id;
    await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { [到]: ["项目所在地"] } } });
    invalidateSettingsCache();
    try {
      const 读另 = async (id: string) => { const r = await 以(id, () => 读项目详情(我(), 另)); if (r.种 !== "有") throw new Error("该看得到"); return r.props.p; };
      expect((await 读另(内销)).必填?.还差).toEqual(["项目所在地"]);
      expect((await 读另(内销)).所在地).toEqual({ addrCountry: null, addrProvince: null, addrCity: null, addrDistrict: null, location: null });
      expect((await 读另(内管)).所在地).toBeNull();
      await raw.project.update({ where: { id: 另 }, data: { location: "某街88号" } });
      expect((await 读另(内销)).所在地).toBeNull();
    } finally {
      await raw.project.delete({ where: { id: 另 } });
      await setSetting("orgRules", { ...默认组织规则, 节点推进: { 开: true, 必填: { [起]: ["价格感知", "需求类型", "项目方案"] } } });
      invalidateSettingsCache();
    }
  });
  it("三路：没填齐时完成节点 / 进度条、看板、AI 卡都拦并列出差什么；填了画像、传了方案后都放行", async () => {
    await raw.attachment.deleteMany({ where: { projectId: 项, tag: "方案" } });
    const 预 = (入口: string) => 以(内销, () => 看板推进预检(项, { phase: "商机", node: 到, result: null }, 入口));
    const 卡 = { id: "t", kind: "project_node", customerId: 客, customerName: "探-别线客", reason: "人说的", targetId: 项, targetName: "探-自己的项目", 目标: 到, 原因: "", 异常类别: "", 到: { phase: "商机", node: 到 }, 从阶段: "商机" };
    const 走卡 = async () => { const b = await getBusiness(); return 以(内销, () => 做项目卡(卡 as never, 我(), b)); };
    for (const 口 of ["改进程", "看板拖动"]) expect(await 预(口)).toMatchObject({ ok: true, 还差: expect.arrayContaining(["价格感知", "项目方案"]) });
    expect(await 走卡()).toMatchObject({ ok: false, error: expect.stringContaining("价格感知") });
    const { p } = await 读(内销);
    const 选 = (键: string) => p.画像!.项们.find((x) => x.键 === 键)!.选项[0];
    // 先留方案不传：三路各自能停在「只差方案」，不会被自动推走
    expect(await 以(内销, () => 改项目画像Action(项, { priceSense: 选("priceSense"), productNeeds: [选("productNeeds")] }))).toMatchObject({ ok: true });
    expect((await 读(内销)).p.画像!.值).toMatchObject({ priceSense: 选("priceSense"), productNeeds: [选("productNeeds")] });
    expect(await 预("看板拖动")).toEqual({ ok: true, 还差: ["项目方案"] });
    // 直接落库一份方案（不走上传，免得按必填自动推），分别验三路
    await raw.attachment.create({ data: { projectId: 项, tag: "方案", userId: 内销, name: "方案.pdf", mime: "application/pdf", size: 1, sha256: "cd34" } as never });
    for (const 口 of ["改进程", "看板拖动"]) expect(await 预(口)).toEqual({ ok: true, 还差: [] });
    const 改 = await 以(内销, () => 改项目节点(项, { phase: "商机", node: 到, result: null } as never));
    expect(改, JSON.stringify(改)).toMatchObject({ ok: true });
    await raw.project.update({ where: { id: 项 }, data: { node: 起 } });
    const 卡回 = await 走卡();
    expect(卡回, JSON.stringify(卡回)).toMatchObject({ ok: true });
    expect(JSON.stringify([改, 卡回])).not.toMatch(漏);
    expect((await raw.project.findUnique({ where: { id: 项 }, select: { node: true } }))!.node).toBe(到);
  });
  it("编辑别的格：看不到的所在地、联系人不被清掉", async () => {
    expect(await 以(内销, () => 编辑项目(项, { amount: 123, contactId: null }))).toMatchObject({ ok: true });
    expect(await raw.project.findUnique({ where: { id: 项 }, select: { addrProvince: true, location: true } })).toEqual({ addrProvince: "某省", location: "某街88号" });
  });
});

describe("组员记沟通框：加不加得了这位客户的联系人", () => {
  it("只因进组看得到客户的组员：加不了；客户负责人本人是组员：照旧能加", async () => {
    const c = (await raw.customer.create({ data: { name: "探-组员客", bizLine: "内贸", phone: "", salesOwnerId: 老板 } })).id;
    const p = (await raw.project.create({ data: { name: "探-组员项目", customerId: c, ownerId: 内销, creatorId: 内销, phase: "商机", node: 起, bizLine: "内贸" } })).id;
    await raw.projectMember.create({ data: { projectId: p, userId: 旁人 } });
    const 读它 = async () => { const r = await 以(旁人, () => 读项目详情(我(), p)); if (r.种 !== "有") throw new Error("该看得到"); return r.props.p; };
    expect(await 读它()).toMatchObject({ 能记沟通: true, 组员记沟通: true, 联系人加不了: true });
    await raw.customer.update({ where: { id: c }, data: { salesOwnerId: 旁人 } });
    忘掉企业版范围();
    const 后 = await 读它();
    expect(后).toMatchObject({ 能记沟通: true, 组员记沟通: true });
    expect(后.联系人加不了).toBeUndefined();
  });
});
