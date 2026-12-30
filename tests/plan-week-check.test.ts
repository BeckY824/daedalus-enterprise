/** T-1378 拟计划卡时服务端按原话核「周几」。时钟固定注入（那一刻是北京周五），日子全从它推；数据全是编造的。 */
import { describe, it, expect, vi, beforeAll, afterAll } from "vitest";
import { prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { TOOLS, type ToolContext } from "@/lib/agent/tools";
import { 按旧聊天拟 } from "@/lib/agent/past-day";
import { 约了就拟 } from "@/packs/feishu/lib/feishu-card-prompt";
import { 北京日 } from "./helpers/beijing-date";

const 此刻 = 1_800_000_000_000;
const 天 = (n: number) => 北京日(此刻 + n * 86_400_000);
// 周五说话：本周二 = -3，下周二 = +4，下下周二 = +11，下周三 = +5
let 我 = "";
let 客 = "";

beforeAll(async () => {
  await resetDb();
  我 = (await prisma.user.create({ data: { email: "me@example.invalid", name: "编造销售", password: "x", role: "SALES" } })).id;
  客 = (await prisma.customer.create({ data: { name: "编造贸易", phone: "", salesOwnerId: 我 } })).id;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(此刻);
});
afterAll(() => { vi.useRealTimers(); });

async function 拟(原话: string | undefined, plannedAt: string) {
  const ctx = { userId: 我, userName: "编造销售", b: { projectMode: false, customer: "客户" }, recordOffset: 0, proposals: [], 问题: 原话 } as unknown as ToolContext;
  await TOOLS.find((t) => t.name === "propose_plan")!.run({ id: 客, subject: "寄样", plannedAt, method: "微信沟通", reason: "约定" }, ctx);
  return (ctx.proposals as { plannedAt: string }[])[0].plannedAt;
}

describe("按原话核周几", () => {
  it("说下周二、给了本周二：换成下周二", async () => {
    expect(await 拟("约了下周二寄样", 天(-3))).toBe(天(4));
  });
  it("早了七天的才换，带钟点的钟点留着；下个星期、下下周也认；给晚了的不动", async () => {
    expect(await 拟("约了下个星期二寄样", `${天(-3)} 14:00`)).toBe(`${天(4)}T06:00:00.000Z`);
    expect(await 拟("约了下周二寄样", 天(11))).toBe(天(11));
    expect(await 拟("下下周二寄样", 天(4)), "还没到的日子不动").toBe(天(4));
  });
  it("一样的、差的不是整周的不动", async () => {
    expect(await 拟("下周二寄样", 天(4))).toBe(天(4));
    expect(await 拟("下周二寄样", 天(6))).toBe(天(6));
  });
  it("两个相对日子：等于其中一个不动；都不等且只和一个差整周才换", async () => {
    expect(await 拟("从本周二改到下周二", 天(4))).toBe(天(4));
    expect(await 拟("今天聊完，下周二寄样", 天(0))).toBe(天(0));
    expect(await 拟("明天打电话，下周三寄样", 天(-2))).toBe(天(5));
    expect(await 拟("下周二打样，下下周二寄样", 天(18))).toBe(天(18));
  });
  it("模型给对了的一个都不许改（周一说话，审出来的说法）", async () => {
    vi.setSystemTime(此刻 + 3 * 86_400_000); // 下面的数都离这个周一算
    const 后 = (n: number) => 天(3 + n);
    try {
      for (const [话, n] of [["下周四开会，三天后先寄资料", 3], ["下周四开会三天后先寄资料", 3], ["下周三来访，过两天先把报价发他", 2], ["下周五验厂，月底前先付定金", 4], ["下周二、周四各去一次", 10], ["下周一或周三去拜访", 9], ["下周的周三去拜访", 9], ["下周周三去拜访", 9], ["下周找一天，周三吧", 9], ["把周三的拜访推到下周", 9],
        ["两周后的周三去拜访", 16], ["下周三没空，再往后推一周", 16], ["今天拜访了，一周后回访", 7], ["今天打了电话，两周后再联系", 14], ["明天寄样，寄出一周后问反馈", 8],
        ["下周三开始，连着三周每周去一次", 9], ["下周三开始，连着三周每周去一次", 16], ["下周三开始，连着三周每周去一次", 23]] as const) expect(await 拟(话, 后(n)), `${话} +${n}`).toBe(后(n));
      expect(await 拟("下周一来开会下午先把报价发给他", 后(0)), "没标点的两件事").toBe(后(0));
      // 同一句里还说了今晚、这周这类日子，给的就是那天：不动（这天是周一，正好和「下周一」差七天）
      for (const 话 of ["下周一来开会，今晚先把报价发给他", "下周一开会，待会发资料", "下周一见，今日先寄样", "下周一到货，这周先付定金", "现在发报价，下周一回访", "下周一来开会，下午先把报价发给他", "下周一来，下班前发资料", "下周一来开会、尽快先寄样"]) expect(await 拟(话, 后(0)), 话).toBe(后(0));
    } finally { vi.setSystemTime(此刻); }
  });
  it("两件都只说了周、日期空着：事不同各留一张，同一件只一张", async () => {
    const ctx = { userId: 我, userName: "编造销售", b: { projectMode: false, customer: "客户" }, recordOffset: 0, proposals: [], 问题: "下周去工厂看看，对方下周给图纸" } as unknown as ToolContext;
    for (const subject of ["去工厂看看", "等对方给图纸", "等对方给图纸"]) await TOOLS.find((t) => t.name === "propose_plan")!.run({ id: 客, subject, plannedAt: "", method: "微信沟通", reason: "约定" }, ctx);
    expect((ctx.proposals as { subject: string }[]).map((x) => x.subject)).toEqual(["去工厂看看", "等对方给图纸"]);
  });
  it("原话写了具体日期、上周几、每周几：不动", async () => {
    for (const 话 of ["下下周二也就是 1 月 19 日寄样", "下下周二（1/19）寄样", "下下周二，19号寄样", "每周二例会，下下周二开始"]) {
      expect(await 拟(话, 天(4)), 话).toBe(天(4));
    }
  });
  it("旧聊天不核：压缩包、粘进来的多行聊天、带日期分隔行的；没有原话不核", async () => {
    expect(await 按旧聊天拟(() => 拟("下下周二寄样", 天(4)))).toBe(天(4));
    expect(await 拟("张某：样品什么时候能寄过来看一下，我们这边赶着定\n我：可以的，下下周二给您安排寄出，到时候发单号\n张某：好的，那就这么说定了，麻烦您了", 天(4))).toBe(天(4));
    expect(await 拟(`—— ${天(-20)} ——\n下下周二寄样`, 天(4))).toBe(天(4));
    expect(await 拟(undefined, 天(4))).toBe(天(4));
  });
  it("只说下周、没说哪天：卡照出，日期空着", async () => {
    expect(await 拟("下周去工厂看看", "")).toBe("");
  });
  it("出卡指令：对方要做的事也拟；只说了周的照常出卡、日期空着", () => {
    expect(约了就拟).toContain("对方要做的事也拟，事项写「等对方……」");
    expect(约了就拟).toContain("只说了哪一周、没说哪天的");
  });
});
