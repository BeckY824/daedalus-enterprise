/**
 * T-0926：导入和待确认的移交碰上。现负责人自己发起了移交、还没了结时：
 *   - 撤回导入换的负责人：这一行不撤，原因进「留下」明细
 *   - 恢复已撤回的导入：这一行不恢复，原因进「留下」明细
 *   - 再导入 / 定冲突采用原系统要把负责人换走：负责人这一格不写、原因进「没写进去的」，其余格照写；移交了结后再导能换
 *   - 客户名下、和客户同一个负责人的项目跟着客户走：负责人同样不换；本来就归别人的项目照旧换
 * 人名、客户名都是编造的。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));

import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { invalidateSettingsCache } from "@/lib/settings";
import { 忘掉企业版范围 } from "@/lib/enterprise/visibility";
import { 写一批, 定这批业务线 } from "@/lib/enterprise-import/apply";
import { 恢复一批, 撤回一批 } from "@/lib/enterprise-import/revert";
import { 定冲突 } from "@/lib/enterprise-import/resolve";
import { 换适配器, 现成适配器 } from "@/lib/enterprise-import/adapter";
import { 同步一次, 拉全量试跑 } from "@/lib/enterprise-import/sync";
import { 试跑 } from "@/lib/enterprise-import/report";
import type { 读出的表 } from "@/lib/enterprise-import/excel";
import type { 实体, 原始记录 } from "@/lib/enterprise-import/types";

const 固定此刻 = 1_700_013_600_000; // 注入的时钟，服务端代码读的也是它
const 我 = { id: "tester-id", name: "测试员" };
const 客户 = (id: string, 名称: string, 电话: string, 负责人: string, 备注 = ""): 原始记录 => ({ 实体: "customer", 外部ID: id, 字段: { 客户名称: 名称, 手机号码: 电话, 客户负责人: 负责人, 备注 } });
const 一号 = (负责人: string, 备注 = "") => 客户("fs-1", "杭州云帆科技有限公司", "13800000001", 负责人, 备注);
const 二号 = (负责人: string, 备注 = "") => 客户("fs-2", "宁波海川贸易", "13800000002", 负责人, 备注);
let 飞书: 原始记录[] = [], 起 = 0, 次 = 0;

const 人 = async (名: string) => (await prisma.user.findFirstOrThrow({ where: { name: 名 } })).id;
const 查 = (名: string) => prisma.customer.findFirstOrThrow({ where: { name: 名 } });
const 云帆 = () => 查("杭州云帆科技有限公司"), 海川 = () => 查("宁波海川贸易");
const 挂移交 = async (from: string, to: string, 客 = "杭州云帆科技有限公司") => prisma.entHandover.create({
  data: { kind: "转让", fromUserId: await 人(from), toUserId: await 人(to), byUserId: await 人(from), customerIds: JSON.stringify([(await 查(客)).id]), counts: JSON.stringify({ 客户: 1 }) },
});
/** 每次往后推一小时：同步间隔够，时钟由起跑那刻推出来 */
const 同步 = async () => {
  const r = await 同步一次("feishu", { 用户: 我, 现在: new Date(起 + ++次 * 3_600_000) });
  expect(r.结果).toBe("成功");
  return prisma.entImportBatch.findUniqueOrThrow({ where: { id: r.批次Id! } });
};

beforeEach(async () => {
  await resetDb();
  invalidateSettingsCache();
  vi.useFakeTimers({ toFake: ["Date"], now: 固定此刻 });
  起 = 固定此刻;
  次 = 0;
  await prisma.user.create({ data: { id: 我.id, email: "t@x", name: 我.name, title: "管理员", role: "ADMIN", password: "x" } });
  for (const [email, name] of [["zw@x", "张伟"], ["ln@x", "李娜"], ["wq@x", "王强"]]) {
    const u = await prisma.user.create({ data: { email, name, title: "销售", role: "SALES", password: "x" } });
    await prisma.entMember.create({ data: { userId: u.id, bizRole: "sales", line: "内贸" } });
  }
  飞书 = [一号("张伟"), 二号("张伟")];
  换适配器("feishu", new 现成适配器("feishu", () => 飞书.map((r) => ({ ...r, 字段: { ...r.字段 } }))));
  const { 批次Id } = await 拉全量试跑("feishu", 我.id);
  expect((await 写一批(批次Id, 我)).完了).toBe(true);
  vi.stubEnv("CRM_ENTERPRISE", "1");
});
afterEach(() => { 换适配器("feishu", null); vi.unstubAllEnvs(); vi.useRealTimers(); });
afterAll(async () => { await prisma.$disconnect(); });

describe("撤回导入换的负责人", () => {
  it("导入换上的负责人已发起移交：这一行不撤、写原因，别的行照撤", async () => {
    飞书 = [一号("李娜"), 二号("李娜")];
    const 批 = await 同步();
    expect((await 云帆()).salesOwnerId).toBe(await 人("李娜"));
    const h = await 挂移交("李娜", "王强");
    const r = await 撤回一批(批.id, 我);
    expect(r.留下).toHaveLength(1);
    expect(r.留下[0]).toMatchObject({ 实体: "customer", 外部ID: "fs-1", 原因: "现负责人已经发起移交，还没了结，这一行没撤；请先让现负责人（或总管理）撤回移交，再直接把客户转回原负责人" });
    expect([(await 云帆()).salesOwnerId, (await 海川()).salesOwnerId]).toEqual([await 人("李娜"), await 人("张伟")]);
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
  });
});

const 不恢复话 = "现负责人已经发起移交，还没了结，这一行没恢复；要换负责人请等移交了结后直接转";
describe("恢复已撤回的导入", () => {
  it("现负责人已发起移交：这一行不恢复、写原因，别的行照恢复", async () => {
    飞书 = [一号("李娜"), 二号("李娜")];
    const 批 = await 同步();
    expect((await 撤回一批(批.id, 我)).留下).toEqual([]);
    const h = await 挂移交("张伟", "王强");
    const r = await 恢复一批(批.id, 我);
    expect(r.留下).toHaveLength(1);
    expect(r.留下[0]).toMatchObject({ 实体: "customer", 外部ID: "fs-1", 原因: 不恢复话 });
    expect([(await 云帆()).salesOwnerId, (await 海川()).salesOwnerId]).toEqual([await 人("张伟"), await 人("李娜")]);
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
  });
});

describe("客户和项目在同一张表", () => {
  const 表 = (名: string, 实体: 实体, 表头: string[], 行: string[][]): 读出的表 => ({ 名, 实体, 表头, 行, 行号: 行.map((_, i) => i + 2), 提醒: [] });
  /** 项目一和客户同一个负责人；项目二本来就归另一个人 */
  const 导 = async (客名: string, 负责人: string, 项目名: string, 项目一归: string, 项目二归: string) => {
    const { 批次Id } = await 试跑({ 来源: "excel", 用户Id: 我.id, 建议器: null, 表: [
      表("客户.xlsx", "customer", ["记录ID", "客户名称", "手机号码", "客户负责人"], [["C1", 客名, "13800000009", 负责人]]),
      表("商机.xlsx", "opportunity", ["商机ID", "客户ID", "商机名称", "商机阶段", "负责人"], [["O1", "C1", `${项目名}一`, "需求确认", 项目一归], ["O2", "C1", `${项目名}二`, "需求确认", 项目二归]]),
    ] });
    await 定这批业务线(批次Id, "内贸");
    expect(await 写一批(批次Id, 我)).toMatchObject({ 失败: 0 });
    return 批次Id;
  };
  const 归 = async (客名: string, 项目名: string) => {
    const 名 = new Map((await prisma.user.findMany()).map((u) => [u.id, u.name]));
    const 项 = async (n: string) => 名.get((await prisma.project.findFirstOrThrow({ where: { name: n } })).ownerId!);
    return [名.get((await 查(客名)).salesOwnerId), await 项(`${项目名}一`), await 项(`${项目名}二`)];
  };
  const 没写 = async (id: string) => JSON.parse((await prisma.entImportBatch.findUniqueOrThrow({ where: { id } })).note ?? "[]") as { 外部ID: string; 原因: string }[];

  it("再导入：客户负责人没换，同一负责人的项目也不换、别的格照写；归别人的项目照旧换；移交撤回后再导都能换", async () => {
    await 导("编造客户", "张伟", "编造项目", "张伟", "王强");
    const h = await 挂移交("张伟", "王强", "编造客户");
    const 批 = await 导("编造客户", "李娜", "改名项目", "李娜", "李娜");
    expect(await 归("编造客户", "改名项目")).toEqual(["张伟", "张伟", "李娜"]);
    const 明细 = (await 没写(批)).filter((x) => x.原因.startsWith("负责人没改"));
    expect(明细.map((x) => x.外部ID).sort()).toEqual(["C1", "O1"]);
    expect(new Set(明细.map((x) => x.原因))).toEqual(new Set(["负责人没改：现负责人已经发起移交，还没了结；请先让现负责人（或总管理）撤回移交，或让接手人拒收，再导一次。这一行其余的格照写"]));
    await prisma.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    await 导("编造客户", "李娜", "改名项目", "李娜", "李娜");
    expect(await 归("编造客户", "改名项目")).toEqual(["李娜", "李娜", "李娜"]);
  });

  it("定冲突采用原系统：客户和同一负责人的项目都不换负责人，名称照写", async () => {
    await 导("编造客户", "张伟", "编造项目", "张伟", "张伟");
    const 王强 = await 人("王强"), c = await 查("编造客户");
    await prisma.customer.update({ where: { id: c.id }, data: { salesOwnerId: 王强, name: "我们改的客户" } });
    for (const p of await prisma.project.findMany({ where: { customerId: c.id } })) await prisma.project.update({ where: { id: p.id }, data: { ownerId: 王强, name: `我们${p.name}` } });
    await 导("原系统客户", "李娜", "原系统项目", "李娜", "李娜");
    await 挂移交("王强", "张伟", "我们改的客户");
    const 冲 = await prisma.entConflict.findMany({ where: { status: "待定" } });
    expect(冲).toHaveLength(3);
    const r = await 定冲突(冲.map((x) => x.id), "采用原系统", 我);
    expect(r.定了).toBe(3);
    expect(await 归("原系统客户", "原系统项目")).toEqual(["王强", "王强", "王强"]);
    expect((await 没写(r.批次Id!)).filter((x) => x.原因.startsWith("负责人没改")).map((x) => x.外部ID).sort()).toEqual(["C1", "O1", "O2"]);
  });

  it("撤回导入：客户没撤，同一负责人的项目也不撤、写原因，不拆成两个人；归别人的项目照旧撤（T-0933）", async () => {
    // 两个项目原来都归王强；这一批项目一和客户一起换给李娜，项目二换给张伟
    await 导("编造客户", "张伟", "编造项目", "王强", "王强");
    const 批 = await 导("编造客户", "李娜", "编造项目", "李娜", "张伟");
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "李娜", "张伟"]);
    const h = await 挂移交("李娜", "王强", "编造客户");
    const r = await 撤回一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "李娜", "王强"]);
    expect(r.留下.map((x) => x.外部ID).sort()).toEqual(["C1", "O1"]);
    expect(r.留下.find((x) => x.外部ID === "O1")!.原因).toBe("所属客户的现负责人已经发起移交，还没了结，客户没撤，这个项目也跟着没撤；请先让现负责人（或总管理）撤回移交，再直接把客户和项目转回原负责人");
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
  });

  it("撤回导入：没有挂着的移交，客户和项目照旧一起撤回去（T-0933）", async () => {
    await 导("编造客户", "张伟", "编造项目", "王强", "王强");
    const 批 = await 导("编造客户", "李娜", "编造项目", "李娜", "张伟");
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "王强", "王强"]);
  });

  it("撤回导入：客户的负责人这批没换过，项目照旧撤回原负责人，不因客户挂着移交留下（T-0933）", async () => {
    // 客户一直归李娜，这批只改了客户名称；项目一从王强改成李娜
    await 导("编造客户", "李娜", "编造项目", "王强", "王强");
    const 批 = await 导("改名客户", "李娜", "编造项目", "李娜", "王强");
    expect(await 归("改名客户", "编造项目")).toEqual(["李娜", "李娜", "王强"]);
    expect(await prisma.entImportRow.count({ where: { batchId: 批, entity: "customer", kind: "update" } })).toBe(1);
    const h = await 挂移交("李娜", "王强", "改名客户");
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "王强", "王强"]);
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
  });

  it("撤回导入：这批里没有客户的行，项目照旧撤回原负责人（T-0933）", async () => {
    await 导("编造客户", "李娜", "编造项目", "王强", "王强");
    const 批 = await 导("编造客户", "李娜", "编造项目", "李娜", "王强");
    expect(await prisma.entImportRow.count({ where: { batchId: 批, entity: "customer" } })).toBe(0);
    await 挂移交("李娜", "王强", "编造客户");
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "王强", "王强"]);
  });

  it("恢复已撤回的导入：客户和同一负责人的项目都不恢复，不拆成两个人", async () => {
    await 导("编造客户", "张伟", "编造项目", "张伟", "张伟");
    const 批 = await 导("编造客户", "李娜", "编造项目", "李娜", "李娜");
    await 撤回一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "张伟", "张伟"]);
    await 挂移交("张伟", "王强", "编造客户");
    const r = await 恢复一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "张伟", "张伟"]);
    expect(r.留下.length).toBeGreaterThan(0);
    expect(new Set(r.留下.map((x) => x.原因))).toEqual(new Set([不恢复话]));
  });

  const 项目不恢复话 = "所属客户的现负责人已经发起移交，还没了结，客户没恢复，这个项目也跟着没恢复；要换负责人请等移交了结后直接转";
  const 留下的 = (r: { 留下: { 外部ID: string }[] }) => r.留下.map((x) => x.外部ID).sort();
  /** 客户张伟→李娜，项目一王强→李娜（跟着客户），项目二王强→张伟（归别人） */
  const 换过的批 = async () => {
    await 导("编造客户", "张伟", "编造项目", "王强", "王强");
    return 导("编造客户", "李娜", "编造项目", "李娜", "张伟");
  };
  const 收回移交 = (id: string) => prisma.entHandover.update({ where: { id }, data: { status: "已撤回" } });

  it("恢复已撤回的导入：客户没恢复，这批里要跟着客户换过去的项目也不恢复、写原因；归别人的项目照旧恢复（T-0935）", async () => {
    const 批 = await 换过的批();
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    await 挂移交("张伟", "王强", "编造客户");
    const r = await 恢复一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "王强", "张伟"]);
    expect(留下的(r)).toEqual(["C1", "O1"]);
    expect(r.留下.find((x) => x.外部ID === "O1")!.原因).toBe(项目不恢复话);
  });

  it("恢复已撤回的导入：客户负责人这批没换过、只换项目的照旧恢复（T-0935）", async () => {
    await 导("编造客户", "张伟", "编造项目", "张伟", "王强");
    const 批 = await 导("改名客户", "张伟", "编造项目", "李娜", "王强");
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    await 挂移交("张伟", "王强", "编造客户");
    expect((await 恢复一批(批, 我)).留下).toEqual([]);
    expect(await 归("改名客户", "编造项目")).toEqual(["张伟", "李娜", "王强"]);
  });

  // 段长毫秒 0：跑完一趟就停，正好停在项目、客户两笔事务中间
  it("撤回到一半（项目撤了、客户还没撤）有人发起移交：项目改回来跟客户一起留下；了结后再恢复，这批照旧完整（T-0935）", async () => {
    const 批 = await 换过的批();
    expect(await 撤回一批(批, 我, { 段长毫秒: 0 })).toMatchObject({ 完了: false, 还原: 2 });
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "王强", "王强"]);
    const h = await 挂移交("李娜", "王强", "编造客户");
    const r = await 撤回一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "李娜", "王强"]);
    expect(留下的(r)).toEqual(["C1", "O1"]);
    expect(r).toMatchObject({ 完了: true, 还原: 1, 留下数: 2 });
    await 收回移交(h.id);
    expect((await 恢复一批(批, 我)).留下).toEqual([]);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "李娜", "张伟"]);
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "王强", "王强"]);
  });

  it("撤回到一半（项目因移交留下、客户还没撤）移交收回了：客户跟着项目留下，不拆成两个人（T-0935）", async () => {
    const 批 = await 换过的批();
    const h = await 挂移交("李娜", "王强", "编造客户");
    expect((await 撤回一批(批, 我, { 段长毫秒: 0 })).完了).toBe(false);
    await 收回移交(h.id);
    const r = await 撤回一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "李娜", "王强"]);
    expect(留下的(r)).toEqual(["C1", "O1"]);
    expect(r.留下.find((x) => x.外部ID === "C1")!.原因).toBe("撤回到一半时现负责人的移交还没了结，同一负责人的项目已经留下，客户也跟着没撤；请直接把客户和项目转回原负责人");
  });

  for (const [说, 改成] of [["调到了别的业务线", { line: "外贸" }], ["不再是销售", { bizRole: "marketing_mgr" }]] as const) it(`撤回到一半新负责人发起移交、而 TA 已经${说}：项目照样改回来跟客户一起留下，不拆开（T-0935）`, async () => {
    const 批 = await 换过的批();
    expect((await 撤回一批(批, 我, { 段长毫秒: 0 })).完了).toBe(false);
    await prisma.entMember.update({ where: { userId: await 人("李娜") }, data: 改成 });
    忘掉企业版范围();
    await 挂移交("李娜", "王强", "编造客户");
    const r = await 撤回一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "李娜", "王强"]);
    expect(留下的(r)).toEqual(["C1", "O1"]);
    expect(r).toMatchObject({ 完了: true, 还原: 1 });
    expect(r.留下.map((x) => x.原因).join()).not.toContain("出错");
  });

  it("没跟上的那个项目名字清空了：写「没名字的那条」，不出内部编号", async () => {
    const 批 = await 换过的批();
    await 撤回一批(批, 我, { 段长毫秒: 0 });
    const p = await prisma.project.findFirstOrThrow({ where: { name: "编造项目一" } });
    await prisma.project.update({ where: { id: p.id }, data: { name: "", ownerId: await 人("张伟") } });
    await 挂移交("李娜", "王强", "编造客户");
    const 因 = (await 撤回一批(批, 我)).留下[0].原因;
    expect(因).toContain("项目「没名字的那条」");
    expect(因).not.toContain(p.id);
  });

  it("撤回到一半项目又被人改过、客户才碰上移交：项目不硬改回，客户那条写明哪个项目没跟上、为什么（T-0935）", async () => {
    const 批 = await 换过的批();
    await 撤回一批(批, 我, { 段长毫秒: 0 });
    const p = await prisma.project.findFirstOrThrow({ where: { name: "编造项目一" } });
    await prisma.project.update({ where: { id: p.id }, data: { ownerId: await 人("张伟") } });
    await 挂移交("李娜", "王强", "编造客户");
    const r = await 撤回一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "张伟", "王强"]);
    expect(留下的(r)).toEqual(["C1"]);
    expect(r.留下[0].原因).toMatch(/^现负责人已经发起移交.*；项目「编造项目一」前面已经撤回，没能改回来跟客户一起留下：撤回之后又改过$/);
  });

  it("恢复已撤回的导入：项目和客户现在同一个人、这批要各换给不同的人，客户没恢复，项目也随客户留下（T-0935 总控定）", async () => {
    await 导("编造客户", "张伟", "编造项目", "张伟", "王强");
    // 项目一是别的业务线的：客户换给李娜时不带它走，这批另外换给王强（同线的会先被客户带走，走不到这种情形）
    await prisma.project.updateMany({ where: { name: "编造项目一" }, data: { bizLine: "外贸" } });
    await prisma.entMember.update({ where: { userId: await 人("王强") }, data: { line: "外贸" } });
    忘掉企业版范围();
    const 批 = await 导("编造客户", "李娜", "编造项目", "王强", "王强");
    expect(await 归("编造客户", "编造项目")).toEqual(["李娜", "王强", "王强"]);
    expect((await 撤回一批(批, 我)).留下).toEqual([]);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "张伟", "王强"]);
    await 挂移交("张伟", "王强", "编造客户");
    const r = await 恢复一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "张伟", "王强"]);
    expect(留下的(r)).toEqual(["C1", "O1"]);
  });

  it("恢复到一半（客户因移交没恢复、项目还没恢复）移交收回了：项目也不恢复（T-0935）", async () => {
    const 批 = await 换过的批();
    await 撤回一批(批, 我);
    const h = await 挂移交("张伟", "王强", "编造客户");
    expect((await 恢复一批(批, 我, { 段长毫秒: 0 })).完了).toBe(false);
    await 收回移交(h.id);
    const r = await 恢复一批(批, 我);
    expect(await 归("编造客户", "编造项目")).toEqual(["张伟", "王强", "张伟"]);
    expect(留下的(r)).toEqual(["C1", "O1"]);
  });
});

describe("导入把负责人换走", () => {
  it("[P-转-67] 现负责人已发起移交：负责人不换、写原因，备注照写；别的行照换；移交撤回后同一份再导能换", async () => {
    const h = await 挂移交("张伟", "王强");
    飞书 = [一号("李娜", "新备注"), 二号("李娜")];
    const 批 = await 同步();
    expect(await 云帆()).toMatchObject({ salesOwnerId: await 人("张伟"), remark: "新备注" });
    expect((await 海川()).salesOwnerId).toBe(await 人("李娜"));
    const 明细 = JSON.parse(批.note!) as { 外部ID: string; 原因: string }[];
    expect(明细).toHaveLength(1);
    expect(明细[0]).toMatchObject({ 外部ID: "fs-1", 原因: expect.stringMatching(/^负责人没改：.*已经发起移交，还没了结.*其余的格照写/) });
    expect((await prisma.entHandover.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("待确认");
    await prisma.entHandover.update({ where: { id: h.id }, data: { status: "已撤回" } });
    await 同步();
    expect((await 云帆()).salesOwnerId).toBe(await 人("李娜"));
  });

  it("定冲突采用原系统也一样：负责人不换、备注照写", async () => {
    await prisma.customer.update({ where: { id: (await 云帆()).id }, data: { salesOwnerId: await 人("王强"), remark: "我们改的" } });
    飞书 = [一号("李娜", "原系统改的"), 二号("张伟")];
    await 同步();
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    await 挂移交("王强", "张伟");
    const r = await 定冲突([冲.id], "采用原系统", 我);
    expect(await 云帆()).toMatchObject({ salesOwnerId: await 人("王强"), remark: "原系统改的" });
    expect((await prisma.entImportBatch.findUniqueOrThrow({ where: { id: r.批次Id! } })).note).toContain("已经发起移交，还没了结");
  });

  it("定冲突换了负责人后有移交，再整批撤回那一批：客户没撤，冲突也不回待定（T-0935）", async () => {
    await prisma.customer.update({ where: { id: (await 云帆()).id }, data: { salesOwnerId: await 人("王强"), remark: "我们改的" } });
    飞书 = [一号("李娜", "原系统改的"), 二号("张伟")];
    await 同步();
    const 冲 = await prisma.entConflict.findFirstOrThrow({ where: { status: "待定" } });
    const { 批次Id } = await 定冲突([冲.id], "采用原系统", 我);
    expect((await 云帆()).salesOwnerId).toBe(await 人("李娜"));
    await 挂移交("李娜", "张伟");
    expect((await 撤回一批(批次Id!, 我)).留下.map((x) => x.外部ID)).toEqual(["fs-1"]);
    expect((await 云帆()).salesOwnerId).toBe(await 人("李娜"));
    expect((await prisma.entConflict.findUniqueOrThrow({ where: { id: 冲.id } })).status).toBe("采用原系统");
  });
});
