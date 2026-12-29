/**
 * 消息中心的服务端（notice-actions.ts 读消息页、notice-category.ts 分类表）：
 * 只读自己的、默认停在哪、各类数、翻页不重不漏；代码里发得出的 kind 都在分类表里。
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";

const 现人 = vi.hoisted(() => ({ user: { id: "msg_me", name: "示例甲", role: "SALES" } }));
vi.mock("next/cache", () => ({ revalidatePath: () => {}, revalidateTag: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => 现人.user }));
// 现况和打码套一层：记下喂给现判的行、让它抛错、给打码过的字加个记号
const 探 = vi.hoisted(() => ({ 喂: [] as { id: string; title: string; link: string | null }[], 抛: false, 码: "" }));
vi.mock("@/lib/enterprise/notice-live", async (orig) => {
  const 真 = await orig<typeof import("@/lib/enterprise/notice-live")>();
  return { ...真, 消息现况们: (...a: Parameters<typeof 真.消息现况们>) => {
    探.喂.push(...(a[1] as unknown as typeof 探.喂));
    return 探.抛 ? Promise.reject(new Error("测试：现况判不出")) : 真.消息现况们(...a);
  } };
});
vi.mock("@/lib/enterprise/name-mask", async (orig) => {
  const 真 = await orig<typeof import("@/lib/enterprise/name-mask")>();
  return { ...真, 认不出也打: (...a: Parameters<typeof 真.认不出也打>) => 真.认不出也打(...a) + (a[1] ? 探.码 : "") };
});

import { prisma } from "@/lib/prisma";
import { 读消息页 } from "@/app/(app)/notice-actions";
import { 类别表, 通知类别 } from "@/lib/enterprise/notice-category";

const 我 = "msg_me", 别人 = "msg_other";
vi.useFakeTimers({ toFake: ["Date"] });
vi.setSystemTime(Date.UTC(2000, 4, 15));
const 起 = Date.now();
const 记 = (userId: string, id: string, kind: string, 序: number, 读 = false) =>
  prisma.entNotice.create({ data: { id, userId, kind, title: id, dedupeKey: id, createdAt: new Date(起 - 序 * 1000), readAt: 读 ? new Date(起) : null } });
const 清 = () => prisma.entNotice.deleteMany({ where: { userId: { in: [我, 别人] } } });

beforeEach(async () => {
  process.env.CRM_ENTERPRISE = "1";
  delete process.env.DESKTOP_LOCAL;
  for (const [id, name] of [[我, "示例甲"], [别人, "示例乙"]] as const)
    await prisma.user.upsert({ where: { id }, update: {}, create: { id, email: `${id}@x.com`, name, password: "x", role: "SALES", active: true } });
  await 清();
});
afterAll(async () => {
  await 清();
  await prisma.user.deleteMany({ where: { id: { in: [我, 别人] } } });
  delete process.env.CRM_ENTERPRISE;
});

describe("读消息页", () => {
  it("翻页不重不漏（同一时刻的行也不丢），只有自己的；没有要处理的停在「全部」", async () => {
    // 两两同一时刻：游标要靠 id 分先后
    for (let i = 0; i < 70; i++) await 记(我, `m${String(i).padStart(2, "0")}`, i % 2 ? "回收" : "跟进到期", Math.floor(i / 2), i % 5 === 0);
    await 记(别人, "x1", "回收", 0);
    const 首 = await 读消息页();
    expect(首.看).toBe("全部");
    const ids = 首.行们.map((r) => r.id);
    let 页 = 首;
    while (页.还有) {
      页 = await 读消息页({ 看: "全部", 之后: ids.at(-1) });
      ids.push(...页.行们.map((r) => r.id));
    }
    expect(ids).toHaveLength(70);
    expect(new Set(ids).size).toBe(70);
    expect(ids).not.toContain("x1");
    expect((await 读消息页({ 看: "全部", 页数: 2 })).行们.map((r) => r.id)).toEqual(ids.slice(0, 60));
    // 别人那条当游标不认
    expect((await 读消息页({ 看: "全部", 之后: "x1" })).行们[0].id).toBe(ids[0]);
  });

  it("带着记着的行来问：收回了的、别人的说「没了」，还在的不说；没带不回这一项（T-1621）", async () => {
    await 记(我, "在1", "回收", 1);
    await 记(别人, "外1", "回收", 1);
    expect((await 读消息页({ 看: "全部", 记着: ["在1", "收回了", "外1", "收回了"] })).没了?.sort()).toEqual(["外1", "收回了"].sort());
    expect((await 读消息页({ 看: "全部", 记着: ["在1"] })).没了).toBeUndefined();
    expect((await 读消息页({ 看: "全部" })).没了).toBeUndefined();
  });

  it("按类别、只看未读、各 kind 的总数和未读数", async () => {
    await 记(我, "a", "回收", 1);
    await 记(我, "b", "跟进逾期", 2, true);
    await 记(我, "c", "从没见过的种类", 3);
    const 看 = async (x: string) => (await 读消息页({ 看: x })).行们.map((r) => r.id);
    expect(await 看("回公海")).toEqual(["a"]);
    expect(await 看("跟进提醒")).toEqual(["b"]);
    expect(await 看("系统")).toEqual(["c"]);
    expect(await 看("未读")).toEqual(["a", "c"]);
    expect((await 读消息页()).数).toEqual(expect.arrayContaining([{ kind: "回收", 总: 1, 未读: 1 }, { kind: "跟进逾期", 总: 1, 未读: 0 }]));
  });

  it("[12-06] 读出来的行过通知显示映射：旧「挂靠」文案不带出去，库里不改", async () => {
    await prisma.entNotice.create({ data: { id: "g", userId: 我, kind: "挂靠", title: "挂靠申请已批准：客户「甲」", body: "李四 申请挂靠 张三 负责的这位客户", dedupeKey: "g", createdAt: new Date(起) } });
    const [行] = (await 读消息页({ 看: "全部" })).行们;
    expect([行.title, 行.body]).toEqual(["查看申请已批准：客户「甲」", "李四 申请查看 张三 负责的这位客户"]);
    expect((await prisma.entNotice.findUniqueOrThrow({ where: { id: "g" } })).title).toContain("挂靠");
  });
});

describe("读消息页的现况与补标", () => {
  // 异议单查不到 = 已办；认不出的键 = 只看
  const 建 = (userId: string, id: string, dedupeKey: string, 序: number) =>
    prisma.entNotice.create({ data: { id, userId, dedupeKey, kind: "放回审批", title: `题${id}`, link: "/pool/approvals", createdAt: new Date(起 - 序 * 1000) } });
  const 已读了 = async (id: string) => (await prisma.entNotice.findUniqueOrThrow({ where: { id } })).readAt !== null;
  beforeEach(() => { 探.喂 = []; 探.抛 = false; 探.码 = ""; 现人.user = { id: 我, name: "示例甲", role: "SALES" }; });

  it("已办还没读的补标已读，各类未读数按补标后算", async () => {
    await 建(我, "done", "objection:gone", 1);
    await 建(我, "keep", "auto:unknown:1", 2);
    await 建(别人, "other", "objection:gone", 3);
    const r = await 读消息页({ 看: "全部" });
    expect(r.现况.done).toEqual({ 态: "已办", 话: "已处理" });
    expect(r.行们.map((x) => [x.id, x.read])).toEqual([["done", true], ["keep", false]]);
    expect(r.数).toEqual([{ kind: "放回审批", 总: 2, 未读: 1 }]);
    expect([await 已读了("done"), await 已读了("keep"), await 已读了("other")]).toEqual([true, false, false]);
    expect((await 读消息页({ 看: "未读" })).行们.map((x) => x.id)).toEqual(["keep"]);
  });

  it("看别人时照样带现况，但不写库", async () => {
    await 建(我, "done", "objection:gone", 1);
    现人.user = { ...现人.user, 视图由: "msg_other" } as typeof 现人.user;
    const r = await 读消息页({ 看: "全部" });
    expect(r.现况.done?.态).toBe("已办");
    expect(r.行们[0].read).toBe(false);
    expect(r.数).toEqual([{ kind: "放回审批", 总: 1, 未读: 1 }]);
    expect(await 已读了("done")).toBe(false);
  });

  it("判现况喂的是库里原样的行，不是打过码的", async () => {
    await 建(我, "keep", "auto:unknown:1", 1);
    探.码 = "[码]";
    const r = await 读消息页({ 看: "全部" });
    expect(r.行们[0].title).toBe("题keep[码]");
    expect(探.喂.map((x) => [x.title, x.link])).toEqual([["题keep", "/pool/approvals"]]);
  });

  it("判现况抛错：列表照出，一条不标", async () => {
    await 建(我, "done", "objection:gone", 1);
    探.抛 = true;
    const 静 = vi.spyOn(console, "error").mockImplementation(() => {});
    const r = await 读消息页({ 看: "全部" });
    静.mockRestore();
    expect(r.行们.map((x) => [x.id, x.read])).toEqual([["done", false]]);
    expect(r.现况).toEqual({});
    expect(await 已读了("done")).toBe(false);
  });
});

/** 源码里长得像 kind、其实不是通知的（回收站的表名、导入撤回的原因） */
const 不是通知 = new Set(["联系人", "同步", "冲突处理", "导入"]);

it("代码里发得出的通知 kind 都在分类表里", () => {
  const 表 = new Set(Object.values(类别表).flat());
  const 漏: string[] = [];
  let 扫到 = 0;
  const 走 = (dir: string) => {
    for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, f.name);
      if (f.isDirectory()) { if (f.name !== "generated") 走(p); continue; }
      if (!/\.tsx?$/.test(f.name) || f.name === "notice-category.ts") continue;
      const s = fs.readFileSync(p, "utf8");
      if (!/notify|entNotice|通知种类/.test(s)) continue;
      for (const m of s.matchAll(/(?:\bkind:\s*|通知种类\s*=\s*)([^,\n}]*)/g))
        for (const v of m[1].matchAll(/"([^"]*[\u4e00-\u9fff][^"]*)"/g)) {
          扫到++;
          if (!表.has(v[1]) && !不是通知.has(v[1])) 漏.push(`${v[1]}（${path.relative(process.cwd(), p)}）`);
        }
    }
  };
  走(path.resolve(__dirname, "../src"));
  expect(扫到).toBeGreaterThan(50);
  expect(漏).toEqual([]);
  expect(通知类别("从没见过的种类")).toBe("系统");
});
