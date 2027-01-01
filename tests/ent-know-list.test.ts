import { describe, it, expect, vi, beforeAll, afterAll, beforeEach } from "vitest";

/** 抽屉「知晓」的取数和标已读（T-1690 四）：只看才进、14 天、最多 20 条、看别人不取不标。素材编造，固定时钟 */
const 身份 = vi.hoisted(() => ({ me: { id: "kn_u1", name: "甲", role: "MEMBER" } as { id: string; name: string; role: string; 视图由?: string } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 身份.me }));

import { prisma } from "@/lib/prisma";
import { 读知晓, 标已读 } from "@/app/(app)/notice-actions";
import { 按原样标已读 } from "@/lib/enterprise/notify";

const 旧 = process.env.CRM_ENTERPRISE;
const 人 = ["kn_u1", "kn_u2"];
const 此刻 = 1_700_020_000_000, 天 = 86_400_000;
// 查不到单子的删除申请键 = 已办；认不出的键 = 只看；放回审批有待审批行 = 要办
const 建 = (id: string, 早 = 0, userId = "kn_u1", dedupeKey = `kn-plain:${id}`) =>
  prisma.entNotice.create({ data: { id, userId, dedupeKey, kind: "设置", title: `题 ${id}`, body: "", feishuStatus: "没配", createdAt: new Date(此刻 - 早) } });
const 清 = async () => {
  await prisma.entReleaseCap.deleteMany({ where: { userId: { in: 人 } } });
  await prisma.entNotice.deleteMany({ where: { userId: { in: 人 } } });
  await prisma.user.deleteMany({ where: { id: { in: 人 } } });
};
const 未读 = async () => (await prisma.entNotice.findMany({ where: { userId: { in: 人 }, readAt: null }, select: { id: true } })).map((r) => r.id).sort();

beforeAll(async () => {
  process.env.CRM_ENTERPRISE = "1";
  await 清();
  for (const id of 人) await prisma.user.create({ data: { id, name: id, email: `${id}@t.local`, password: "x" } });
});
afterAll(async () => { await 清(); process.env.CRM_ENTERPRISE = 旧; });
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
  身份.me = { id: "kn_u1", name: "甲", role: "MEMBER" };
  await prisma.entReleaseCap.deleteMany({ where: { userId: { in: 人 } } });
  await prisma.entNotice.deleteMany({ where: { userId: { in: 人 } } });
  return () => { vi.useRealTimers(); };
});

describe("读知晓", () => {
  it("2 条只看 + 1 条要办：只出 2 条只看；别人的、超过 14 天的、读过的不出", async () => {
    await 建("kn_a", 1000); await 建("kn_b", 2000);
    const 批 = await prisma.entReleaseCap.create({ data: { userId: "kn_u2", kind: "放回公海", status: "待审批", day: "d", targetId: "t" } });
    await 建("kn_todo", 0, "kn_u1", `release-cap:${批.id}`);
    await 建("kn_old", 15 * 天); await 建("kn_other", 0, "kn_u2");
    await 建("kn_read", 0); await 标已读("kn_read");
    const r = await 读知晓();
    expect(r.项.map((x) => x.id)).toEqual(["kn_a", "kn_b"]);
    expect(r.项[0]).toMatchObject({ 标题: "题 kn_a", 链接: null, 时: new Date(此刻 - 1000).toISOString() });
    expect(r.还有).toBe(0);
  });
  it("超过 20 条：画 20 条、还有几条；按编号标只标这些，别人的编号标不动", async () => {
    for (let i = 10; i < 33; i++) await 建(`kn_n${i}`, i * 1000);
    await 建("kn_other", 0, "kn_u2");
    const r = await 读知晓();
    expect([r.项.length, r.还有]).toEqual([20, 3]);
    const 剩 = await 标已读([...r.项.map((x) => x.id)]);
    expect(剩).toBe(3);
    await 标已读(["kn_other"]);
    expect(await 未读()).toEqual(["kn_n30", "kn_n31", "kn_n32", "kn_other"]);
    expect((await 读知晓()).项.map((x) => x.id)).toEqual(["kn_n30", "kn_n31", "kn_n32"]);
  });
  it("看别人时不取", async () => {
    await 建("kn_a");
    身份.me = { ...身份.me, 视图由: "kn_u2" };
    expect(await 读知晓()).toEqual({ 项: [], 还有: 0 });
    expect(await 未读()).toEqual(["kn_a"]);
  });
});

/** 关抽屉交回「编号 + 版本」：抽屉开着时同一条被就地换过的，关了仍未读（T-1690 六） */
const 打开 = async () => (await 读知晓()).项.map(({ id, 版 }) => ({ id, 版 }));
const 改 = (id: string, data: { title?: string; body?: string; createdAt?: Date; dedupeKey?: string }) => prisma.entNotice.update({ where: { id }, data });

describe("关抽屉只标看过的那个版本", () => {
  // kn_keep 没动过，同一次关抽屉里照样标掉
  it.each([
    ["换了标题正文、createdAt 也变了", { title: "新题", body: "新文", createdAt: new Date(此刻 + 5000) }],
    ["只换标题、createdAt 没变", { title: "新题" }],
    ["只换正文、createdAt 没变", { body: "新文" }],
    ["内容没变、createdAt 顶新了", { createdAt: new Date(此刻 + 5000) }],
  ])("%s：仍未读", async (_名, 换) => {
    await 建("kn_a", 1000); await 建("kn_keep", 2000);
    const 看过 = await 打开();
    await 改("kn_a", 换);
    expect(await 标已读(看过)).toBe(1);
    expect(await 未读()).toEqual(["kn_a"]);
  });
  it("变成要办的（行上内容和时间都没动过版本）：仍未读", async () => {
    await 建("kn_a", 1000); await 建("kn_keep", 2000);
    const 看过 = await 打开();
    const 批 = await prisma.entReleaseCap.create({ data: { userId: "kn_u2", kind: "放回公海", status: "待审批", day: "d", targetId: "t" } });
    await 改("kn_a", { dedupeKey: `release-cap:${批.id}` });
    expect(await 标已读(看过)).toBe(1);
    expect(await 未读()).toEqual(["kn_a"]);
  });
  it("什么都没变：标已读；别人的编号带版本也标不动", async () => {
    await 建("kn_a", 1000); await 建("kn_other", 0, "kn_u2");
    const 看过 = await 打开();
    expect(看过).toHaveLength(1);
    expect(await 标已读([...看过, { id: "kn_other", 版: 看过[0].版 }])).toBe(0);
    expect(await 未读()).toEqual(["kn_other"]);
  });
  it("判完到写之间又换了内容：条件在更新语句里，不盖", async () => {
    await 建("kn_a");
    const 行 = { id: "kn_a", createdAt: new Date(此刻).toISOString(), title: "题 kn_a", body: "" };
    await 改("kn_a", { body: "新文" });
    expect(await 按原样标已读("kn_u1", [行])).toBe(0);
    expect(await 按原样标已读("kn_u1", [{ ...行, body: "新文" }])).toBe(1);
  });
  it("随机顺序：关抽屉后已读的，内容一定是这次打开时看到的那份；没被换过的一定已读", async () => {
    const 种子 = 20260917;
    let x = 种子;
    const 掷 = (n: number) => (x = (x * 48271) % 2147483647) % n;
    const ids = ["kn_r0", "kn_r1", "kn_r2"];
    for (let 轮 = 0; 轮 < 8; 轮++) {
      await prisma.entNotice.deleteMany({ where: { userId: { in: 人 } } });
      for (const [i, id] of ids.entries()) await 建(id, i * 1000);
      const 看过 = await 打开(), 动作: string[] = [], 换过 = new Set<string>();
      for (let k = 掷(4); k > 0; k--) {
        const id = ids[掷(3)], 哪 = ["title", "body", "createdAt"][掷(3)];
        动作.push(`${id}:${哪}`); 换过.add(id);
        await 改(id, 哪 === "createdAt" ? { createdAt: new Date(此刻 + 轮 * 100 + k) } : { [哪]: `换 ${轮}-${k}` });
      }
      await 标已读(看过);
      expect(await 未读(), `种子 ${种子} 第 ${轮} 轮 ${动作.join(",")}`).toEqual([...换过].sort());
    }
  });
});
