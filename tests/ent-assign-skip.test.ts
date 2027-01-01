/**
 * T-1814 停接照记（lib/enterprise/assign-skip.ts + leads/assign-actions 自动分给）：
 * 本人关了「接收新线索」的人轮到时照记一条、给下一位；打开后和大家接着轮，不连着补派。
 */
import { describe, it, expect, beforeEach, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  user: { id: "", name: "市场", email: "a@x", role: "SALES", title: "", avatar: null },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => {} }));
vi.mock("@/lib/auth", () => ({ requireUser: async () => mocks.user }));
vi.mock("@/lib/enterprise/switch", () => ({ 企业版: () => true }));

import { prisma } from "@/lib/prisma";
import { setSetting } from "@/lib/settings";
import { resetDb } from "./reset";
import { 自动分配线索, 撤销自动分配, 设自动分配参与 } from "@/app/(app)/leads/assign-actions";
import { 挑接手人, 起算补, 月份, 自动分配不参与key, 不设配额key, 企划线索计数key, 起算时刻key, type 候选人 } from "@/lib/enterprise/lead-assign";
import { 读挑人底子 } from "@/lib/enterprise/assign-eta";
import { 挑并照记, 加照记, 读照记, 写照记, 退照记, 清照记日常, 照记key } from "@/lib/enterprise/assign-skip";
import { 存本人接收 } from "@/lib/enterprise/receive-self";
import { 规则 } from "@/lib/enterprise/rules";

const 固定 = new Date(1_700_020_000_000); // 注入的固定时钟
const 刻 = 固定.getTime();
const 无 = new Set<string>();
const 人 = (userId: string, 已分 = 0, 别的: Partial<候选人> = {}): 候选人 => ({ userId, 已分, 配额: null, 进池: new Date(刻 + userId.charCodeAt(0)), ...别的 });

describe("挑并照记（纯函数）", () => {
  it("轮到停接的人：照记一条、给下一位；原数组不动", () => {
    const 候选 = [人("A"), 人("B"), 人("C")];
    expect(挑并照记(候选, 无, new Set(["A"]), true, true, 刻)).toEqual({ 谁: "B", 照记: { A: { 日常: 1 } } });
    expect(候选.map((c) => c.已分)).toEqual([0, 0, 0]);
  });
  it("没轮到停接的人：不照记", () => {
    expect(挑并照记([人("A", 1), 人("B"), 人("C")], 无, new Set(["A"]), true, true, 刻)).toEqual({ 谁: "B", 照记: {} });
  });
  it("停接的人有待补：不拿待补插队、待补留着；打开后照旧先补 TA", () => {
    const 候选 = [人("A", 5, { 待补: [固定] }), 人("B")];
    expect(挑并照记(候选, 无, new Set(["A"]), true, true, 刻)).toEqual({ 谁: "B", 照记: {} });
    expect(候选[0].待补).toEqual([固定]);
    expect(挑并照记(候选, 无, 无, true, true, 刻).谁).toBe("A");
  });
  it("都停接了、或只剩管理员暂停的：没人可分，不照记", () => {
    const 候选 = [人("A"), 人("B")];
    expect(挑并照记(候选, 无, new Set(["A", "B"]), true, true, 刻)).toEqual({ 谁: null, 照记: {} });
    expect(挑并照记(候选, new Set(["B"]), new Set(["A"]), true, true, 刻)).toEqual({ 谁: null, 照记: {} });
  });
  it("管理员暂停的人不照记", () => {
    expect(挑并照记([人("A"), 人("B")], new Set(["A"]), 无, true, true, 刻)).toEqual({ 谁: "B", 照记: {} });
  });
  it("按配额分：照记不占配额；真分到的满了就不再照记", () => {
    const [甲] = 加照记([人("A", 1, { 配额: 2 })], { A: { 日常: 5 } });
    expect(挑接手人([甲], 无, true)).toBe("A"); // 真分到 1 条、配额 2，照记 5 条也没满
    expect(挑并照记([人("A", 2, { 配额: 2 }), 人("B", 3, { 配额: 4 })], 无, new Set(["A"]), true, false, 刻)).toEqual({ 谁: "B", 照记: {} });
  });
  it("夜间 / 休息日：照记这一刻，几位停接的各记一次、先后分得开；时钟比已有记录早也停得下来", () => {
    const 夜 = (id: string, 末?: number) => 人(id, 0, { 本次非日常: true, ...(末 !== undefined ? { 非日常末: 末 } : {}) });
    const r = 挑并照记([夜("A"), 夜("B", 刻 - 9), 夜("C", 刻 - 5)], 无, new Set(["A", "B"]), true, true, 刻);
    expect(r).toEqual({ 谁: "C", 照记: { A: { 日常: 0, 非日常末: 刻 }, B: { 日常: 0, 非日常末: 刻 + 1 } } });
    expect(挑并照记([夜("A", 刻), 夜("C", 刻)], 无, new Set(["A"]), true, true, 0).谁).toBe("C");
  });
  it("别人停接过，中途加入的人起算时连照记一起比，不从 0 连拿", () => {
    const 月初 = new Date(刻 - 1000);
    const 候选 = [人("A", 0, { 进池: new Date(0) }), 人("B", 2, { 进池: new Date(0) }), 人("C", 0, { 进池: 固定 })];
    const 行 = [1, 2].map((i) => ({ toUserId: "B", at: new Date(刻 - i) }));
    expect(起算补(候选, new Map(), 行, 无, 月初, { A: { 日常: 2, 时刻: [刻 - 2, 刻 - 1] } }).find((c) => c.userId === "C")!.已分).toBe(2);
  });
  it("随机停接 / 打开 / 来线索：给谁和直接去掉停接的人一样；连照记算，任何两人相差不超过 1 条", () => {
    for (let 种子 = 1; 种子 <= 40; 种子++) {
      let x = 种子;
      const 随机 = (n: number) => (x = (x * 48271) % 2147483647) % n;
      const 名 = ["A", "B", "C", "D"];
      const 真: Record<string, number> = { A: 0, B: 0, C: 0, D: 0 };
      const 记: Record<string, { 日常: number }> = {};
      const 停 = new Set<string>();
      const 序: string[] = [];
      for (let i = 0; i < 60; i++) {
        const 谁动 = 名[随机(4)];
        if (随机(4) === 0) {
          if (!停.delete(谁动)) 停.add(谁动);
          序.push(`切${谁动}`);
          continue;
        }
        const 候选 = 加照记(名.map((n) => 人(n, 真[n])), 记);
        const r = 挑并照记(候选, 无, 停, true, true, 刻);
        序.push(`分${r.谁}`);
        const 话 = `种子 ${种子}：${序.join(" ")}`;
        expect(r.谁, 话).toBe(挑接手人(候选, 停, true, true));
        if (!r.谁) continue;
        真[r.谁]++;
        for (const [id, v] of Object.entries(r.照记)) 记[id] = { 日常: (记[id]?.日常 ?? 0) + v.日常 };
        const 数 = 名.map((n) => 真[n] + (记[n]?.日常 ?? 0));
        expect(Math.max(...数) - Math.min(...数), 话).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe("连库", () => {
  let 甲: string, 乙: string, 丙: string, 老板: string, 市场: string;
  let 号 = 0;
  const 当 = (id: string) => { mocks.user = { ...mocks.user, id }; };
  const 建项目 = async () => {
    const c = await prisma.customer.create({ data: { name: `客户${++号}`, phone: `1390000${String(号).padStart(4, "0")}`, salesOwnerId: 市场, addrCountry: "中国", addrProvince: "浙江省" } });
    return (await prisma.project.create({ data: { name: `线索${号}`, customerId: c.id, ownerId: 市场, creatorId: 市场, bizLine: "内贸" } })).id;
  };
  const 分 = async (id?: string) => 自动分配线索(id ?? (await 建项目()), { 项目: true });
  const 分几条 = async (n: number) => {
    const 出: string[] = [];
    for (let i = 0; i < n; i++) {
      const r = await 分();
      if (!r.ok) throw new Error(r.error);
      出.push(r.toUserId === 甲 ? "甲" : r.toUserId === 乙 ? "乙" : "丙");
    }
    return 出;
  };
  const 存着 = () => prisma.setting.findUnique({ where: { key: 照记key } });

  beforeEach(async () => {
    await resetDb();
    号 = 0;
    const 部 = (await prisma.entDept.create({ data: { name: "内贸部" } })).id;
    let 第几 = 0;
    const 建 = async (name: string, bizRole: string, deptId: string | null, line: string | null) => {
      const id = (await prisma.user.create({ data: { email: `s${++第几}@x`, name, title: "", role: "SALES", password: "x", createdAt: new Date(刻 + 第几) } })).id;
      await prisma.entMember.create({ data: { userId: id, bizRole, deptId, line } });
      return id;
    };
    老板 = await 建("老板", "director", null, null);
    await prisma.user.update({ where: { id: 老板 }, data: { role: "ADMIN" } });
    市场 = await 建("市场", "marketing_mgr", null, "内贸");
    甲 = await 建("甲", "sales", 部, "内贸");
    乙 = await 建("乙", "sales", 部, "内贸");
    丙 = await 建("丙", "sales", 部, "内贸");
    for (const k of [规则.按组织看客户.key, 规则.线索分配.key]) await setSetting(k, true);
    await setSetting(不设配额key, true);
    当(市场);
  });

  it("三人轮流，甲停接来 6 条：另两人各 3 条；打开后甲不连拿，接着轮", async () => {
    await 存本人接收(甲, { 接收: false });
    expect((await 分几条(6)).sort()).toEqual(["丙", "丙", "丙", "乙", "乙", "乙"]);
    await 存本人接收(甲, { 接收: true });
    const 后 = await 分几条(6);
    expect(后.slice(0, 3).sort()).toEqual(["丙", "乙", "甲"]);
    expect(后.slice(3).sort()).toEqual(["丙", "乙", "甲"]);
  });
  it("都停接了：没人可分，不写照记", async () => {
    for (const id of [甲, 乙, 丙]) await 存本人接收(id, { 接收: false });
    expect((await 分()).ok).toBe(false);
    expect(await 存着()).toBeNull();
  });
  it("管理员暂停的人（本人也关了）不照记；没人停接时不写这一格", async () => {
    await setSetting(自动分配不参与key, { [甲]: "暂停" });
    await 分几条(2);
    await 存本人接收(甲, { 接收: false });
    await 分几条(2);
    expect(await 存着()).toBeNull();
  });
  it("停接照记过、又被管理员暂停再拨回：照记的日常条数清掉，不和起算补重复加", async () => {
    await 存本人接收(甲, { 接收: false });
    await 分几条(4);
    expect((await 读照记(月份()))[甲].日常).toBe(2);
    当(老板);
    expect((await 设自动分配参与(甲, "暂停")).ok).toBe(true);
    expect((await 设自动分配参与(甲, "允许")).ok).toBe(true);
    expect((await 读照记(月份()))[甲]?.日常 ?? 0).toBe(0);
  });
  it("这条不算数（营销企划设成不算数）：轮次没动，照记也不写", async () => {
    await setSetting(企划线索计数key, false);
    await 存本人接收(甲, { 接收: false });
    const r = await 自动分配线索(await 建项目(), { 项目: true, kind: "营销企划" });
    expect(r.ok).toBe(true);
    expect(await 存着()).toBeNull();
  });
  it("同一刻两条：都分出去，照记和一条条分一样", async () => {
    await 存本人接收(甲, { 接收: false });
    const [p, q] = [await 建项目(), await 建项目()];
    const 们 = await Promise.all([分(p), 分(q)]);
    expect(们.map((r) => (r.ok ? r.toUserId : r.error)).sort()).toEqual([乙, 丙].sort());
    expect((await 读照记(月份()))[甲].日常).toBe(1);
  });
  it("照记和分配同一个事务：照记写不进，分配也退回；事务退回，照记也不在", async () => {
    await 存本人接收(甲, { 接收: false });
    const p = await 建项目();
    await prisma.$executeRawUnsafe(`CREATE TRIGGER t1814_skip BEFORE INSERT ON "Setting" WHEN NEW.key = '${照记key}' BEGIN SELECT RAISE(ABORT, 't1814'); END`);
    try {
      expect(await 分(p).then((r) => r.ok, () => false)).toBe(false);
    } finally {
      await prisma.$executeRawUnsafe("DROP TRIGGER t1814_skip");
    }
    expect((await prisma.project.findUniqueOrThrow({ where: { id: p } })).ownerId).toBe(市场);
    expect(await prisma.entLeadAssign.count()).toBe(0);
    await expect(prisma.$transaction(async (tx) => {
      await 写照记(tx, { [甲]: { 日常: 1 } }, 月份(), "行");
      throw new Error("退回");
    })).rejects.toThrow("退回");
    expect(await 存着()).toBeNull();
  });
  it("跨月：日常条数从 0 起，夜间 / 休息日的先后留着；上个月的晚到一步不冲掉这个月的", async () => {
    const 月 = 月份(固定);
    const 下月 = 月份(new Date(刻 + 32 * 86_400_000));
    await 写照记(prisma, { [甲]: { 日常: 3, 非日常末: 刻 } }, 月, "行", 刻);
    expect(await 读照记(月)).toEqual({ [甲]: { 日常: 3, 时刻: [刻, 刻, 刻], 非日常末: 刻 } });
    expect(await 读照记(下月)).toEqual({ [甲]: { 日常: 0, 非日常末: 刻 } });
    await 写照记(prisma, { [甲]: { 日常: 1 } }, 下月, "行", 刻 + 1);
    await 写照记(prisma, { [甲]: { 日常: 1 } }, 月, "行", 刻 + 2);
    expect(await 读照记(下月)).toEqual({ [甲]: { 日常: 1, 时刻: [刻 + 1], 非日常末: 刻 } });
  });

  const 撤 = async (p: string, r: Awaited<ReturnType<typeof 分>>) => {
    if (!r.ok) throw new Error(r.error);
    return 撤销自动分配(p, r.还原);
  };
  const 甲日常 = async () => (await 读照记(月份()))[甲]?.日常 ?? 0;
  it("撤销自动分配再重分：停接的人只记一条；连着撤两次只退一次", async () => {
    await 存本人接收(甲, { 接收: false });
    await 分几条(2);
    expect(await 甲日常()).toBe(1);
    const p = await 建项目();
    const 前 = await 甲日常();
    const r = await 分(p);
    const 后 = await 甲日常();
    expect(后).toBe(前 + 1);
    expect(await 撤(p, r)).toEqual({ ok: true });
    expect(await 甲日常()).toBe(前);
    expect((await 撤(p, r)).ok).toBe(false);
    expect(await 甲日常()).toBe(前);
    expect((await 分(p)).ok).toBe(true);
    expect(await 甲日常()).toBe(后);
  });
  it("头一条就轮到停接的人：分、撤、重分 3 遍，照记始终只有 1 条", async () => {
    await 存本人接收(甲, { 接收: false });
    const p = await 建项目();
    for (let i = 0; i < 3; i++) {
      const r = await 分(p);
      expect(await 甲日常()).toBe(1);
      expect(await 撤(p, r)).toEqual({ ok: true });
      expect(await 甲日常()).toBe(0);
    }
    await 分(p);
    expect(await 甲日常()).toBe(1);
  });
  it("撤销时已经跨月：照记不减，撤销照成、不报错", async () => {
    await 存本人接收(甲, { 接收: false });
    const p = await 建项目();
    const r = await 分(p);
    const 存的 = JSON.parse((await 存着())!.value);
    const 上月的 = JSON.stringify({ ...存的, 月: 月份(固定) });
    await prisma.setting.update({ where: { key: 照记key }, data: { value: 上月的 } });
    expect(await 撤(p, r)).toEqual({ ok: true });
    expect((await 存着())!.value).toBe(上月的);
  });
  it("没人停接：撤销不写照记这一格", async () => {
    const p = await 建项目();
    expect(await 撤(p, await 分(p))).toEqual({ ok: true });
    expect(await 存着()).toBeNull();
  });
  it("夜间 / 休息日的时刻：撤最后一次退回上一次的；先撤前一次再撤后一次，退到头", async () => {
    const 月 = 月份(固定);
    const 末 = async () => (await 读照记(月))[甲]?.非日常末;
    const 记两次 = async () => {
      await 写照记(prisma, { [甲]: { 日常: 0, 非日常末: 刻 } }, 月, "一");
      await 写照记(prisma, { [甲]: { 日常: 0, 非日常末: 刻 + 5 } }, 月, "二");
    };
    await 记两次();
    await 退照记(prisma, "二", 月);
    expect(await 末()).toBe(刻);
    await 退照记(prisma, "一", 月);
    expect(await 末()).toBeUndefined();
    await 记两次();
    await 退照记(prisma, "一", 月);
    expect(await 末()).toBe(刻 + 5);
    await 退照记(prisma, "二", 月);
    expect(await 末()).toBeUndefined();
  });
  it("管理员拨回清掉日常以后，再撤之前那次不从新记的里减；只留最近 200 次", async () => {
    const 月 = 月份(固定);
    await 写照记(prisma, { [甲]: { 日常: 2 } }, 月, "旧");
    await 清照记日常(prisma, 甲);
    await 写照记(prisma, { [甲]: { 日常: 1 } }, 月, "新");
    await 退照记(prisma, "旧", 月);
    expect((await 读照记(月))[甲].日常).toBe(1);
    for (let i = 0; i < 200; i++) await 写照记(prisma, { [甲]: { 日常: 1 } }, 月, `次${i}`);
    expect(JSON.parse((await 存着())!.value).次).toHaveLength(200);
    await 退照记(prisma, "新", 月); // 挤出去了，不动
    expect((await 读照记(月))[甲].日常).toBe(201);
    await 退照记(prisma, "次0", 月);
    expect((await 读照记(月))[甲].日常).toBe(200);
  });
  it("随机写 / 撤（含重复撤）：条数永远等于没撤的那几次之和", async () => {
    const 月 = 月份(固定);
    for (let 种 = 1; 种 <= 8; 种++) {
      await prisma.setting.deleteMany({ where: { key: 照记key } });
      let x = 种;
      const 随 = (n: number) => (x = (x * 48271) % 2147483647) % n;
      const 账 = new Map<string, number>();
      const 做过: string[] = [];
      for (let i = 0; i < 25; i++) {
        if (随(2) || !i) {
          const 条 = 1 + 随(3);
          await 写照记(prisma, { [甲]: { 日常: 条 } }, 月, `r${i}`);
          账.set(`r${i}`, 条);
          做过.push(`写 r${i} ${条}`);
        } else {
          const 行 = `r${随(i)}`;
          await 退照记(prisma, 行, 月);
          账.delete(行);
          做过.push(`撤 ${行}`);
        }
        const 该 = [...账.values()].reduce((a, b) => a + b, 0);
        expect((await 读照记(月))[甲]?.日常 ?? 0, `种子 ${种}：${做过.join("，")}`).toBe(该);
      }
    }
  });

  /**
   * 经 读挑人底子 的 排位 走（停接、暂停、起算时刻都从库里读）；分配行自己记，时钟从固定时刻起每步加 1 秒。
   * 建号时间挪到很早：只有「回来」的人才补
   */
  async function 排位台() {
    const 月 = 月份(固定);
    let 钟 = 刻;
    let 第 = 0;
    const 行: { toUserId: string; at: Date }[] = [];
    await prisma.user.updateMany({ data: { createdAt: new Date(0) } });
    const 名 = new Map([[甲, "甲"], [乙, "乙"], [丙, "丙"]]);
    const 记几条 = (u: string, n: number) => { for (let i = 0; i < n; i++) 行.push({ toUserId: u, at: new Date((钟 += 1000)) }); };
    const 排好 = async (在: string[]) => {
      const 底 = await 读挑人底子(在, 月);
      return { 候选: 底.排位(undefined, 行), 停接: 底.停接 };
    };
    const 分一条 = async (在: string[]) => {
      const { 候选, 停接 } = await 排好(在);
      const r = 挑并照记(候选, 无, 停接, true, true, 钟 + 1);
      if (r.谁) 记几条(r.谁, 1);
      else 钟 += 1000;
      await 写照记(prisma, r.照记, 月, `行${++第}`, 钟);
      return r.谁 ? 名.get(r.谁)! : "无";
    };
    const 段 = async (在: string[], n: number) => {
      let 串 = "";
      for (let i = 0; i < n; i++) 串 += await 分一条(在);
      return 串;
    };
    const 回来 = (u: string) => setSetting(起算时刻key, { [u]: new Date((钟 += 1000)).toISOString() });
    const 接收 = (u: string, 开: boolean) => 存本人接收(u, { 接收: 开 });
    return { 记几条, 排好, 分一条, 段, 回来, 接收 };
  }
  const 连拿三条 = /(甲甲甲|乙乙乙|丙丙丙)/;

  it("甲：三人池起始 10 条和 20 条，回来一人后另一人停再开，没人连拿超过 2 条", async () => {
    const 台 = await 排位台();
    const 在 = [甲, 乙, 丙];
    台.记几条(甲, 10);
    台.记几条(乙, 20);
    await 台.回来(丙);
    expect(await 台.段(在, 4)).not.toMatch(连拿三条);
    await 台.接收(甲, false);
    await 台.段(在, 10); // 停着的时候只剩条数少的丙能补上，乙本来就多
    await 台.接收(甲, true);
    expect(await 台.段(在, 20)).not.toMatch(连拿三条);
  });

  it("乙：两人池，一人停时没别人，再开没人连拿超过 2 条", async () => {
    const 台 = await 排位台();
    const 在 = [甲, 丙];
    台.记几条(甲, 20);
    await 台.回来(丙);
    expect(await 台.段(在, 4)).not.toMatch(连拿三条);
    await 台.接收(甲, false);
    expect(await 台.段(在, 10)).toBe("丙".repeat(10));
    await 台.接收(甲, true);
    expect(await 台.段(在, 20)).not.toMatch(连拿三条);
  });

  it("两人同时停又先后开，没人连拿超过 2 条", async () => {
    const 台 = await 排位台();
    const 在 = [甲, 乙, 丙];
    台.记几条(甲, 10);
    台.记几条(乙, 20);
    await 台.回来(丙);
    await 台.段(在, 4);
    await 台.接收(甲, false);
    await 台.接收(乙, false);
    await 台.段(在, 10);
    await 台.接收(甲, true);
    expect(await 台.段(在, 12)).not.toMatch(连拿三条);
    await 台.接收(乙, true);
    expect(await 台.段(在, 20)).not.toMatch(连拿三条);
  });

  it("管理员暂停的人不进基数", async () => {
    const 台 = await 排位台();
    台.记几条(甲, 10);
    台.记几条(乙, 20);
    await setSetting(自动分配不参与key, { [甲]: "暂停" });
    await 台.回来(丙);
    expect((await 台.排好([甲, 乙, 丙])).候选.find((c) => c.userId === 丙)!.补).toBe(20);
  });

  it("随机停接 / 打开 / 来线索（起始条数有齐有不齐），中途有人回来：排序条数的最大差不超过起始差（至少 1）", async () => {
    for (let 种子 = 1; 种子 <= 16; 种子++) {
      await prisma.setting.deleteMany({ where: { key: { in: [照记key, 起算时刻key] } } });
      for (const u of [甲, 乙, 丙]) await 存本人接收(u, { 接收: true });
      let x = 种子;
      const 随机 = (n: number) => (x = (x * 48271) % 2147483647) % n;
      const 台 = await 排位台();
      const 起始 = 种子 <= 8 ? [0, 0] : [随机(8), 随机(8)];
      台.记几条(甲, 起始[0]);
      台.记几条(乙, 起始[1]);
      const 限 = Math.max(1, Math.abs(起始[0] - 起始[1]));
      const 在 = [甲, 乙];
      const 停 = new Set<string>();
      const 序: string[] = [`起始 ${起始.join("/")}`];
      const 回来步 = 5 + 随机(20);
      for (let i = 0; i < 40; i++) {
        if (i === 回来步) { await 台.回来(丙); 在.push(丙); 序.push("丙回来"); }
        if (随机(4) === 0) {
          const n = 随机(在.length);
          const 开 = 停.delete(在[n]);
          if (!开) 停.add(在[n]);
          await 台.接收(在[n], 开);
          序.push(`${开 ? "开" : "停"}${"甲乙丙"[n]}`);
          continue;
        }
        序.push(`分${await 台.分一条(在)}`);
        const 数 = (await 台.排好(在)).候选.map((c) => c.已分);
        expect(Math.max(...数) - Math.min(...数), `种子 ${种子}：${序.join(" ")}`).toBeLessThanOrEqual(限);
      }
    }
  }, 60_000);
});

describe("起算补只认起算那一刻以前的照记", () => {
  const 月 = 月份(固定);
  const 月初 = new Date(刻 - 86_400_000);
  const ids = ["A", "B", "C"];
  beforeEach(async () => { await resetDb(); });

  /** 按真分配的顺序走一遍：起算补 → 加照记 → 挑并照记 → 写照记；钟每走一步加 1 秒 */
  function 台子() {
    let 钟 = 刻;
    let 第 = 0;
    const 行: { toUserId: string; at: Date }[] = [];
    const 起 = new Map<string, Date>();
    const 走 = () => new Date((钟 += 1000));
    const 记一条 = (u: string) => { 行.push({ toUserId: u, at: 走() }); };
    const 排好 = async (在: readonly string[], 停: ReadonlySet<string>) => {
      const 候 = 在.map((u) => 人(u, 行.filter((r) => r.toUserId === u).length, { 进池: new Date(ids.indexOf(u)) }));
      const 记 = await 读照记(月);
      return 加照记(起算补(候, 起, 行, 停, 月初, 记), 记);
    };
    const 分一条 = async (在: readonly string[], 停: ReadonlySet<string>) => {
      const r = 挑并照记(await 排好(在, 停), 无, 停, true, true, 钟 + 1);
      if (!r.谁) return null;
      记一条(r.谁);
      await 写照记(prisma, r.照记, 月, `行${++第}`, 钟);
      return r.谁;
    };
    return { 记一条, 分一条, 排好, 回来: (u: string) => 起.set(u, 走()) };
  }

  it("停接照记后打开、另一人停接、还有人中途回来：两人轮流，不连拿", async () => {
    const 台 = 台子();
    for (let i = 0; i < 20; i++) { 台.记一条("A"); 台.记一条("B"); }
    台.回来("C");
    const 段 = async (n: number, 停: string[]) => {
      let 串 = "";
      for (let i = 0; i < n; i++) 串 += await 台.分一条(ids, new Set(停));
      return 串;
    };
    await 段(6, []);
    await 段(20, ["A"]);
    const 后 = await 段(20, ["B"]);
    expect(后).toMatch(/^(?!.*(AA|CC))[AC]{20}$/);
  });

  it("起算以前就有的照记算进基数，以后记的不算", async () => {
    await 写照记(prisma, { A: { 日常: 2 } }, 月, "早", 刻 - 10);
    await 写照记(prisma, { A: { 日常: 3 } }, 月, "晚", 刻 + 10);
    const 候选 = [人("A", 0, { 进池: new Date(0) }), 人("C", 0, { 进池: 固定 })];
    expect(起算补(候选, new Map(), [], 无, 月初, await 读照记(月))[1].补).toBe(2);
  });

  it("没有时刻的照记当 0 条早于起算，不报错；撤销时条数和时刻一起退最后一条", async () => {
    await prisma.setting.create({ data: { key: 照记key, value: JSON.stringify({ 月, 人: { A: { 日常: 2 } }, 次: [] }) } });
    const 候选 = [人("A", 0, { 进池: new Date(0) }), 人("C", 0, { 进池: 固定 })];
    expect(起算补(候选, new Map(), [], 无, 月初, await 读照记(月))[1].补).toBeUndefined();
    await 写照记(prisma, { A: { 日常: 1 } }, 月, "一", 刻 - 20);
    await 写照记(prisma, { A: { 日常: 1 } }, 月, "二", 刻 - 10);
    expect((await 读照记(月)).A).toEqual({ 日常: 4, 时刻: [刻 - 20, 刻 - 10] });
    await 退照记(prisma, "二", 月);
    expect((await 读照记(月)).A).toEqual({ 日常: 3, 时刻: [刻 - 20] });
    await 清照记日常(prisma, "A");
    expect((await 读照记(月)).A).toBeUndefined();
  });

});
