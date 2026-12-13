/** T-0282 首页快捷提问：完整的直接发，带空的填进输入框，正在回答时不重复发；角色过滤那份名单（page.tsx）不动。 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { 还要补字, 点快捷提问 } from "@/lib/home-suggest";

describe("首页快捷提问", () => {
  it("完整句子不用补字；末尾冒号 / 省略号 / 下划线是待填的空", () => {
    for (const q of ["今天该跟谁", "我手上哪些项目 3 天内回公海", "这个月各渠道新增多少", "哪些渠道转化率最高"]) expect(还要补字(q)).toBe(false);
    for (const q of ["帮我记一条：", "帮我记一条:", "给他发一句…", "给他发一句...", "客户名____", ""]) expect(还要补字(q)).toBe(true);
  });
  it("点的结果：完整 → 发（在回答则不动）；带空 → 填", () => {
    expect(点快捷提问("今天该跟谁", false)).toBe("发");
    expect(点快捷提问("今天该跟谁", true)).toBe("不动");
    expect(点快捷提问("帮我记一条：", false)).toBe("填");
    expect(点快捷提问("帮我记一条：", true)).toBe("填");
  });
  it("页面名单里：除「帮我记一条：」外的示例都是完整句；Composer 的点击走这条判断；按角色三份名单还在", () => {
    const src = readFileSync("src/app/(app)/dashboard/page.tsx", "utf8");
    const 问们 = [...src.matchAll(/question: "([^"]*)", kind: "fill"/g)].map((m) => m[1]);
    expect(问们.length).toBeGreaterThanOrEqual(9);
    expect(问们.filter(还要补字)).toEqual(["帮我记一条："]);
    for (const 名 of ["业务员示例", "渠运示例", "管理员示例"]) expect(src).toContain(`const ${名}: Suggestion[]`);
    const c = readFileSync("src/app/(app)/dashboard/Composer.tsx", "utf8");
    expect(c).toContain("点快捷提问(x.question");
    expect(c).toContain('=== "发") submit(x.question)');
  });
});
