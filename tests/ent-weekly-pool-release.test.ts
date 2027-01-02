/** T-1914：每周放回名单。时钟注入，上一周按固定时刻往回推，不写死日期 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { setSetting } from "@/lib/settings";
import { 小标上线key } from "@/lib/pending-claim-start";
import { 钟上每周放回名单, 算每周名单, 本周一, 名单接收人key, 名单水位key } from "@/lib/enterprise/weekly-pool-release";

const 天 = 86400e3, 时 = 3600e3;
const 周一 = 本周一(new Date(1_700_000_000_000)).getTime();
/** 本周第 k 天（0 = 周一）北京 h 点 */
const 刻 = (k: number, h: number) => new Date(周一 + k * 天 + h * 时);

const 建人 = async (name: string) => (await prisma.user.create({ data: { email: `w-${name}@x.test`, name, password: "x", role: "SALES" } })).id;
let 序 = 0;
/** 造 n 条放回：操作 = 谁点的；带标 = 现在还带小标（false = 已被领走）；跟过 = 放回前记过有效沟通 */
async function 放(人: string, n: number, { 操作 = 人, 带标 = true, 跟过 = false, at = 周一 - 4 * 天 } = {}) {
  for (let i = 0; i < n; i++) {
    const k = ++序, t = new Date(at + k * 1000), 早 = new Date(at - 30 * 天);
    const c = await prisma.customer.create({ data: { name: `样例客户${k}`, phone: "13800000001", salesOwnerId: 人 } });
    const p = await prisma.project.create({ data: { name: `样例项目${k}`, customerId: c.id, ownerId: 人, creatorId: 人, phase: "线索", importedAt: 早, createdAt: 早, pooledAt: 带标 ? t : null, poolTagAt: 带标 ? t : null } });
    await prisma.projectNodeLog.create({ data: { projectId: p.id, userId: 操作, fromOwnerId: 人, kind: "pool-release", toPhase: "线索", toNode: "新线索", at: t } });
    if (跟过) await prisma.followUp.create({ data: { customerId: c.id, ownerId: 人, type: "电话", title: "回访", content: "和对方通了电话，确认了下一步报价和时间安排，对方同意下周再谈", createdAt: new Date(t.getTime() - 天) } });
  }
}
const 条 = () => prisma.entNotice.findMany({ where: { kind: "放回名单" } });

let 原企业版: string | undefined;
let 收件人 = "";
beforeEach(async () => {
  await resetDb();
  原企业版 = process.env.CRM_ENTERPRISE; process.env.CRM_ENTERPRISE = "1";
  await setSetting(小标上线key, new Date(周一 - 60 * 天).toISOString());
  收件人 = await 建人("收件人");
  await setSetting(名单接收人key, [收件人]);
});
afterEach(() => { if (原企业版 === undefined) delete process.env.CRM_ENTERPRISE; else process.env.CRM_ENTERPRISE = 原企业版; });

describe("每周放回名单", () => {
  it("只列超过 20 条的；系统收回的不算个人头上；被领走的重算进来，记过沟通的不算", async () => {
    const 甲 = await 建人("甲"), 乙 = await 建人("乙"), 丙 = await 建人("丙"), 丁 = await 建人("丁"), 戊 = await 建人("戊");
    await 放(甲, 21);
    await 放(乙, 20);
    await 放(丙, 21, { 操作: "system" });
    await 放(丁, 21, { 带标: false });
    await 放(戊, 21, { 带标: false, 跟过: true });
    const 行 = await 算每周名单(刻(0, 8));
    expect(行.sort((a, b) => a.现 - b.现)).toEqual([{ 人: 丁, 现: 0, 重: 21 }, { 人: 甲, 现: 21, 重: 21 }]);
    expect(await 钟上每周放回名单(刻(0, 8))).toBe(1);
    const [n] = await 条();
    expect(n.userId).toBe(收件人);
    expect(n.body.split("\n").sort()).toEqual(["丁：21 条", "甲：21 条"].sort());
  });
  it("只算上一个整周", async () => {
    const 甲 = await 建人("甲");
    await 放(甲, 15, { at: 周一 - 8 * 天 });
    await 放(甲, 15);
    await 放(甲, 25, { at: 周一 + 时 });
    expect(await 算每周名单(刻(0, 8))).toEqual([]);
  });
  it("周一 08:00 前不推；起晚了当天补一次；过了周一不补", async () => {
    await 放(await 建人("甲"), 21);
    expect(await 钟上每周放回名单(刻(0, 7))).toBe(0);
    expect(await 钟上每周放回名单(刻(1, 10))).toBe(0);
    expect(await 钟上每周放回名单(刻(0, 10))).toBe(1);
  });
  it("一周一次：两个进程同时、重启、水位丢了补跑都只记一条", async () => {
    await 放(await 建人("甲"), 21);
    await Promise.all([钟上每周放回名单(刻(0, 9)), 钟上每周放回名单(刻(0, 9))]);
    await 钟上每周放回名单(刻(0, 11));
    await prisma.setting.delete({ where: { key: 名单水位key } });
    await setSetting(名单接收人key, [收件人]);
    await 钟上每周放回名单(刻(0, 12));
    expect(await 条()).toHaveLength(1);
  });
  it("有一位没写成通知：不算推过，下一分钟补上那位，另一位不重复", async () => {
    await 放(await 建人("甲"), 21);
    const 另一位 = await 建人("另一位");
    await setSetting(名单接收人key, [收件人, 另一位]);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1914_fail BEFORE INSERT ON EntNotice WHEN NEW.userId = '${另一位}' BEGIN SELECT RAISE(FAIL, 'database is locked'); END`);
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    try { await expect(钟上每周放回名单(刻(0, 9))).rejects.toThrow("有人没收到"); }
    finally { 静.mockRestore(); await prisma.$executeRawUnsafe("DROP TRIGGER t1914_fail"); }
    await 钟上每周放回名单(刻(0, 10));
    expect((await 条()).map((n) => n.userId).sort()).toEqual([收件人, 另一位].sort());
  });
  it("没人超不推", async () => {
    await 放(await 建人("甲"), 20);
    expect(await 钟上每周放回名单(刻(0, 9))).toBe(0);
    expect(await 条()).toHaveLength(0);
  });
  it("没设接收人不推", async () => {
    await setSetting(名单接收人key, []);
    await 放(await 建人("甲"), 21);
    expect(await 钟上每周放回名单(刻(0, 9))).toBe(0);
    expect(await 条()).toHaveLength(0);
  });
});
