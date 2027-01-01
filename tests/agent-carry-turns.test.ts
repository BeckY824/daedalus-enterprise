/** 长对话带上文（T-1829）：浏览器挑轮、服务端重收、拼进提示词的写法 */
import { describe, it, expect } from "vitest";
import { 带法, 挑带上文, 收带上文, 留头尾 } from "@/lib/agent/carry-turns";
import { 写满话, 停下话 } from "@/lib/agent/answer-cap";
import { 拼上下文 } from "@/lib/agent/material";

const 轮们 = (n: number, 答 = "好的", 问 = (i: number) => `第${i}句`) => Array.from({ length: n }, (_, i) => ({ q: 问(i + 1), a: `${答}${i + 1}` }));
const 走一遍 = (轮: { q: string; a: string }[], 问 = "那接下来呢") => 收带上文(挑带上文(轮, 问), 问);
const 总长 = (出: { q: string; a: string }[]) => 出.reduce((n, x) => n + x.q.length + x.a.length, 0);

describe("浏览器挑轮", () => {
  it("最近 8 轮每问 1000、每答 1200；更早的每问 600、每答 120；长问留头留尾", () => {
    const 长问 = `开头要求${"记录".repeat(2000)}末尾要求`;
    const 带 = 挑带上文(Array.from({ length: 10 }, () => ({ q: 长问, a: "答".repeat(3000) })), "然后呢");
    expect(带.map((x) => x.q.length)).toEqual([600, 600, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1000]);
    expect(带.map((x) => x.a.length)).toEqual([120, 120, ...Array(8).fill(1200)]);
    expect(带[0].q.startsWith("开头要求") && 带[0].q.endsWith("末尾要求")).toBe(true);
    expect(留头尾("一二三", 3)).toBe("一二三");
    expect(留头尾("一二三四", 3)).toBe("一…四");
  });
  it("最多 8 + 60 轮，轮号照原来的数", () => {
    expect(挑带上文(轮们(68), "呢").map((x) => x.序)).toEqual(Array.from({ length: 68 }, (_, i) => i + 1));
    const 带 = 挑带上文(轮们(70), "呢");
    expect([带.length, 带[0].序, 带.at(-1)!.序]).toEqual([68, 3, 70]);
  });
});

describe("服务端重收", () => {
  it("不超过 8 轮：只有问和答，拼出的字和原来一样", () => {
    const 出 = 走一遍(轮们(8));
    expect(出).toEqual(轮们(8));
    expect(拼上下文(出, "问")).toBe(拼上下文(轮们(8), "问"));
    expect(拼上下文(出, "问")).toContain("[8] 我问：第8句\n    你答：好的8");
    expect(拼上下文(出, "问")).not.toContain("早先说过的");
  });
  it("第 9 轮起分两段写，开头定的事带得到", () => {
    const 出 = 走一遍(轮们(20, "好的", (i) => (i === 1 ? "以后邮件一律不提价格" : `第${i}句`)));
    expect(出).toHaveLength(20);
    expect(出.filter((x) => x.早)).toHaveLength(12);
    const 字 = 拼上下文(出, "写封邮件");
    expect(字).toContain("早先说过的（第几轮）：\n[第1轮] 我问：以后邮件一律不提价格\n    你答（只留开头）：好的1");
    expect(字).toContain("最近的对话：\n[第13轮] 我问：第13句");
    expect(字).toContain("以后说的为准");
    expect(字).toContain("一律重新查");
    expect(字).not.toContain("没带");
  });
  it("伪造超长：条数、每条、总长都卡住，不报错", () => {
    const 假 = Array.from({ length: 500 }, () => ({ q: "问".repeat(100_000), a: "答".repeat(100_000), 序: -1, 早: true, 断: true, 长: "x" }));
    const 出 = 收带上文([null, 3, "x", ...假], "呢");
    expect(总长(出)).toBeLessThanOrEqual(带法.总);
    expect(出.filter((x) => !x.早)).toHaveLength(8);
    expect(出.some((x) => x.断 || x.长)).toBe(false);
    expect(出.every((x) => x.q.length <= 带法.近问 && x.a.length <= 带法.近答)).toBe(true);
  });
  it("刚好到总长上限不减，超一个字先减早先最早那一答", () => {
    const 造 = (多: number) => [...Array.from({ length: 8 }, () => ({ q: "问".repeat(600), a: "答".repeat(120) })), ...Array.from({ length: 8 }, (_, i) => ({ q: "问".repeat(100), a: "答".repeat(i ? 1200 : 带法.总 - 8 * 720 - 7 * 1300 - 100 + 多) }))];
    const 满 = 收带上文(造(0), "呢");
    expect([总长(满), 满.every((x) => x.a)]).toEqual([带法.总, true]);
    const 超 = 收带上文(造(1), "呢");
    expect([超[0].a, 超[1].a.length, 超.length]).toEqual(["", 120, 16]);
  });
  it("还超就丢最早的闲问，本人定的话留着，并写明没带几轮", () => {
    const 轮 = 轮们(68, "答".repeat(200), (i) => (i % 2 ? `以后第${i}条照这个办${"。".repeat(500)}` : `现在有多少个${"呀".repeat(500)}？`));
    const 出 = 走一遍(轮);
    expect(总长(出)).toBeLessThanOrEqual(带法.总);
    const 早 = 出.filter((x) => x.早);
    expect(早.every((x) => x.q.startsWith("以后"))).toBe(true);
    expect(早.length).toBeGreaterThan(0);
    expect(拼上下文(出, "问")).toContain(`（中间还有 ${68 - 出.length} 轮没带）`);
  });
  it("超过 10 轮再说接着写：断掉的长稿全文放最后，最早那句要求给全", () => {
    const 正文 = "稿".repeat(5000);
    const 要求 = `写一份两万字的方案${"要点".repeat(400)}`;
    const 轮 = [...轮们(10), { q: 要求, a: `${正文}\n\n${写满话}` }];
    const 出 = 走一遍(轮, "接着写");
    expect(出.at(-1)).toMatchObject({ a: 正文, 断: true, 长: 要求, 序: 11 });
    const 字 = 拼上下文(出, "接着写");
    expect(字).toContain("第 11 轮你答的没有写完");
    expect(总长(出)).toBeLessThanOrEqual(带法.总);
    // 中间夹了别的问题、那句要求落到早先那段：照样接得上，问句不截短
    const 隔 = 走一遍([{ q: 要求, a: `${正文}\n\n${写满话}` }, ...轮们(9)], "接着写");
    expect(隔.at(-1)).toMatchObject({ a: 正文, 断: true, q: 要求 });
  });
  it("早先的全丢了也写明漏了几轮；接着写那条链里的原要求不当闲问丢", () => {
    const 要求 = "给这批客户逐个写跟进建议，看看哪些要先联系，统一用英文";
    const 长答 = (n: number) => `${"稿".repeat(n)}\n\n${写满话}`;
    const 出 = 走一遍([{ q: 要求, a: 长答(10_000) }, { q: "接着写", a: 长答(10_000) }, ...轮们(7, "答".repeat(1200))], "接着写");
    expect(出.some((x) => x.q === 要求)).toBe(true);
    // 早先那轮闲问被挤掉：第 1 轮闲问，后面 8 轮每问 1000 字，末轮写满再说接着写
    const 全丢 = 走一遍([{ q: "今天几号", a: "好的" }, ...轮们(7, "答".repeat(1200), () => "问".repeat(1000)), { q: "问".repeat(1000), a: 长答(12_000) }], "接着写");
    expect(全丢.some((x) => x.q === "今天几号")).toBe(false);
    expect(拼上下文(全丢, "接着写")).toContain("没带");
  });
  it("改口、定规矩的问句不当闲问丢：超长时旧决定和改口都在", () => {
    const 句: Record<number, string> = { 2: "报价按第一套方案报", 6: "还是换成另一套方案，行吗？", 9: "统一用英文，好吗？", 12: "报价走第二套方案，成吗？", 15: "邮件全部写英文，懂吗？" };
    const 出 = 走一遍(轮们(60, "答".repeat(900), (i) => `${句[i] ?? "现在有多少个在跟"}${"，顺带说一句".repeat(30)}${i === 6 ? "行吗？" : "？"}`));
    const 问们 = 出.map((x) => x.q).join("\n");
    for (const q of Object.values(句)) expect(问们, q).toContain(q);
    expect(总长(出)).toBeLessThanOrEqual(带法.总);
  });
  it("停掉的半截答照旧带着开头的说明", () => {
    const 半 = `（这一答被中途停掉了，下面只是半截，不是完整回答）${"半".repeat(500)}`;
    expect(走一遍([{ q: "甲", a: 半 }, ...轮们(9)])[0].a.startsWith("（这一答被中途停掉了")).toBe(true);
  });
});

it("长稿写完了还说接着写：浏览器到服务端一路带全、标已完；别的问句照旧只带开头", () => {
  const 稿 = `第一节${"写".repeat(6000)}第十五节收尾。`;
  const 走 = (问: string) => 收带上文(挑带上文([{ q: "写十五节", a: 稿 }], 问), 问).at(-1)!;
  expect(走("接着写")).toMatchObject({ a: 稿, 已完: true });
  expect(走("公海多少位")).toMatchObject({ a: 稿.slice(0, 带法.近答) });
  expect(走("公海多少位").已完).toBeUndefined();
  // 人中途停掉的长稿不算写完：从停的地方接
  const 半 = 收带上文(挑带上文([{ q: "写十五节", a: `${停下话}${稿.slice(0, 3000)}` }], "接着写"), "接着写");
  expect(半.at(-1)).toMatchObject({ a: 稿.slice(0, 3000), 断: true });
  expect(拼上下文(半, "接着写")).not.toContain("写完整了");
  expect(拼上下文(半, "接着写")).toContain("从断的地方接着往下写");
});
