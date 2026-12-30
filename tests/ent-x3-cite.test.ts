/** T-1225：答话带出处记号。素材全编造。 */
import { describe, expect, it } from "vitest";
import { 新引, 记只给名 } from "@/lib/agent/x3-cite";

const 挂 = <T extends object>(o: T, id: string): T => Object.defineProperty(o, "customerId", { value: id });
type 带号 = { 记号?: string };

function 答(引: ReturnType<typeof 新引>, 段: string[]) {
  let 出 = "";
  const 滤 = 引.滤((t) => (出 += t));
  for (const t of 段) 滤.推入(t);
  return { 正文: 滤.收尾(段.join("")), 流: () => 出 };
}

describe("记号表和加记号", () => {
  it("搜索、找人、项目、沟通行各带一类记号，原结果不动", () => {
    const 引 = 新引();
    const 原 = { customers: [{ id: "c1", name: "样例甲" }] };
    expect((引.标(原, "search_customers", {}) as { customers: 带号[] }).customers[0].记号).toBe("客1");
    expect(原.customers[0]).not.toHaveProperty("记号");
    const 找 = 引.标({ 结果: [{ 表: "客户", 记录: [{ id: "c2", 姓名: "样例乙", 负责人: "某人" }] }, { 表: "联系人", 记录: [{ 姓名: "联系人丙" }] }] }, "find_person", {}) as { 结果: { 记录: 带号[] }[] };
    expect(找.结果.map((g) => g.记录[0].记号)).toEqual(["客2", undefined]);
    expect((引.标({ 项目: [挂({ 客户: "样例甲", 项目: "项目一" }, "c1")] }, "list_projects", {}) as { 项目: 带号[] }).项目[0].记号).toBe("项1");
    expect((引.标([挂({ 客户: "样例甲", 内容: "聊了" }, "c1")], "search_followups", {}) as 带号[])[0].记号).toBe("沟1");
    expect((引.标({ 结果: [挂({ 所属客户: "样例丁", 金额: 1 }, "c4")] }, "query_records", { 表: "回款" }) as { 结果: 带号[] }).结果[0].记号).toBe("客3");
  });
  it("我的小结里「跟过的人」「新建的客户」：姓名就是客户名，给记号（问最近跟过哪些客户才链得过去）", () => {
    const 出 = 新引().标({ 跟过的人: [挂({ 姓名: "样例甲", 次数: 1 }, "c1")], 新建的客户: [挂({ 姓名: "样例乙" }, "c2")] }, "my_recap", {}) as { 跟过的人: 带号[]; 新建的客户: 带号[] };
    expect([出.跟过的人[0].记号, 出.新建的客户[0].记号]).toEqual(["客1", "客2"]);
  });
  it("打码、别线只给名、看不到客户、别的人的姓名：不给记号", () => {
    const 引 = 新引();
    const 行 = [
      挂({ 客户: "样**" }, "c1"),
      挂({ 客户: "样例甲", 说明: "别线" }, "c2"),
      { 客户: "样例乙" },
      挂({ 所属客户: "（客户对你不可见）" }, "c3"),
      挂({ 姓名: "某联系人" }, "c4"),
    ];
    expect(JSON.stringify(引.标({ 结果: 行 }, "query_records", { 表: "联系人" }))).not.toContain("记号");
  });
});

describe("流里抠记号", () => {
  it("截成几段也不露；编的号抠掉、不算数；跟进引用 [1] 原样", () => {
    const 引 = 新引();
    引.标({ customers: [{ id: "c1", name: "样例甲" }] }, "search_customers", {});
    const r = 答(引, ["样例甲[", "[客", "1]", "]在跟进[1]，另有[[客9]]一家[[沟", "2]]。"]);
    expect(r.流()).toBe("样例甲在跟进[1]，另有一家。");
    expect(r.正文).toBe("样例甲在跟进[1]，另有一家。");
    expect(引.用到().map((c) => c.id)).toEqual(["c1"]);
  });
  it("写到一半断了的半截记号丢掉；单个方括号照放", () => {
    const a = 答(新引(), ["样例甲[[客"]);
    expect([a.流(), a.正文]).toEqual(["样例甲", "样例甲"]);
    const b = 答(新引(), ["见下 ["]);
    expect(b.流()).toBe("见下 [");
  });
});

describe("收「涉及客户」", () => {
  const 备 = () => {
    const 引 = 新引();
    引.标({ customers: [{ id: "a", name: "重名样例" }, { id: "b", name: "重名样例" }] }, "search_customers", {});
    const 候选 = new Map(["a", "b"].map((id) => [id, { id, name: "重名样例", followStatus: "" }]));
    return { 引, 候选 };
  };
  const 收 = (回答: string) => {
    const { 引, 候选 } = 备();
    const { 正文 } = 答(引, [回答]);
    const m = new Map();
    引.收(m, 候选, 正文);
    return [...m.keys()];
  };
  it("只写第 2 位、没写名字：按记号收", () => expect(收("第 2 位[[客2]]没人跟")).toEqual(["b"]));
  it("同名两位只写名字、带记号：只出对的那一位", () => expect(收("重名样例[[客2]]没人跟")).toEqual(["b"]));
  it("没带记号：照旧按名字找", () => expect(收("重名样例没人跟")).toEqual(["a", "b"]));
});

describe("审查第二轮（T-1225）", () => {
  it("放不下就不给后面的行加记号，不把行挤掉", () => {
    const 行们 = Array.from({ length: 40 }, (_, i) => 挂({ 所属客户: `样例户${i}`, 金额: i }, `c${i}`));
    const 原长 = JSON.stringify(行们).length;
    const 出 = 新引().标(行们, "query_records", { 表: "回款" }, 原长 + 60) as 带号[];
    expect(JSON.stringify(出).length).toBeLessThanOrEqual(原长 + 60);
    expect(出.filter((r) => r.记号).length).toBeGreaterThan(0);
    expect(出).toHaveLength(40);
  });
  it("登记成只给名字的行不给记号", () => {
    expect(新引().标([记只给名(挂({ 编号: "c1", 姓名: "别线户" }, "c1"), true), 挂({ 编号: "c2", 姓名: "本人户" }, "c2")], "query_records", { 表: "客户" })).toMatchObject([{ 姓名: "别线户" }, { 记号: "客1" }]);
  });
  it.each(["［［客1］］", "[客1]", "（客1）", "[[客户1]]", "[[客1][客2]]", "[[客1-客3]]", "[[客1, 2]]", "【客1】"])("写走样的 %s：整段和逐字流都不露", (记) => {
    const 全 = `样例甲${记}说好了（重点）`;
    const r = 答(新引(), [...全]);
    expect(r.正文).toBe("样例甲说好了（重点）");
    expect(r.流()).toBe("样例甲说好了（重点）");
  });
  it.each(["名下（客户3）", "合计（客户 12）和（项目 5）", "还有(项目 3)", "各阶段（项目2、3）", "名单（客户 1-3）", "（项目3个、客户2位）"])("正文里正常的括号「%s」原样留着", (话) => {
    const 引 = 新引();
    引.标({ customers: [..."甲乙丙"].map((x, i) => ({ id: `c${i}`, name: `样例${x}` })) }, "search_customers", {});
    const r = 答(引, [...`${话}，就这些`]);
    expect([r.正文, r.流()]).toEqual([`${话}，就这些`, `${话}，就这些`]);
    expect(引.用到()).toHaveLength(0);
    expect(引.去({ 内容: 话 })).toEqual({ 内容: 话 });
  });
  it.each(["样例甲（客户1）", "样例甲 (客户 1)", "样例甲[[记号客1]]", "样例甲【记号：客1】"])("紧跟在那位名字后面的「%s」是记号，去掉", (话) => {
    const 引 = 新引();
    引.标({ customers: [{ id: "c1", name: "样例甲" }, { id: "c2", name: "样例乙" }] }, "search_customers", {});
    const r = 答(引, [...`${话}没人跟`]);
    expect(r.正文.replace(" ", "")).toBe("样例甲没人跟");
    expect(r.流()).toBe(r.正文);
    expect(引.用到().map((x) => x.id)).toContain("c1");
  });
  it("参数和打算里的记号去掉；固定话清掉用号", () => {
    const 引 = 新引();
    expect(引.去({ 客户: "样例甲[[客1]]", 项: [{ 内容: "聊了[[沟2]]" }], n: 1 })).toEqual({ 客户: "样例甲", 项: [{ 内容: "聊了" }], n: 1 });
    引.标({ customers: [{ id: "c1", name: "样例甲" }] }, "search_customers", {});
    答(引, ["样例甲[[客1]]"]);
    expect(引.用到()).toHaveLength(1);
    引.清();
    expect(引.用到()).toHaveLength(0);
  });
});
