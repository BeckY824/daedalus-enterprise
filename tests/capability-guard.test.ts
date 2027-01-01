/**
 * 静态守门（不连库）。
 * 1. 认「这家是不是企业版」全站只有一处：src/lib/house-rules.ts（解耦，T-1705，12-29 从 1,176 处归到 1 处），不许再散出去。
 * 2. 有规矩("哪一组") 的处数只降不升：新功能走 src/lib/capability.ts 的 能力()；确属「企业版才有的规则、无对应能力 key」要新增的，提交里写理由再抬基线。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
const 根 = path.resolve(__dirname, "..");

const 基线 = 1055;
const 定义文件 = new Set(["src/lib/enterprise/switch.ts", "src/lib/house-rules.ts"]);

function 源文件(目录: string): string[] {
  const 出: string[] = [];
  for (const e of fs.readdirSync(path.join(根, 目录), { withFileTypes: true })) {
    const p = `${目录}/${e.name}`;
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      出.push(...源文件(p));
    } else if (/\.(ts|tsx)$/.test(e.name)) 出.push(p);
  }
  return 出;
}

function 处们(字: string): string[] {
  const 出: string[] = [];
  for (const f of 源文件("src")) {
    if (定义文件.has(f)) continue;
    fs.readFileSync(path.join(根, f), "utf8").split("\n").forEach((行, i) => {
      if (/^\s*(\/\/|\*|\/\*)/.test(行)) return;
      for (let n = 行.split(字).length - 1; n > 0; n--) 出.push(`${f}:${i + 1}`);
    });
  }
  return 出;
}

describe("规矩插口守卫", () => {
  it("企业版() 只在规矩插口里问，别处 0 处；也不许绕开插口直接引开关", () => {
    expect(处们("企业版()")).toEqual([]);
const 绕 = 源文件("src").filter((f) => !定义文件.has(f) && /import[^;]*[{,\s]企业版[\s,}][^;]*from "[^"]*switch"/.test(fs.readFileSync(path.join(根, f), "utf8")));
    expect(绕, "换个名字引也算").toEqual([]);
  });
  it("读 CRM_ENTERPRISE 只有开关那一处（T-1809），别处经规矩插口问", () => {
    const 读法 = /\.CRM_ENTERPRISE\b|\[\s*["'`]CRM_ENTERPRISE["'`]\s*\]|\{[^}]*\bCRM_ENTERPRISE\b[^}]*\}\s*=/;
    const 处 = 源文件("src")
      .filter((f) => f !== "src/lib/enterprise/switch.ts")
      .flatMap((f) => fs.readFileSync(path.join(根, f), "utf8").split("\n").flatMap((行, i) => (!/^\s*(\/\/|\*|\/\*)/.test(行) && 读法.test(行) ? [`${f}:${i + 1}`] : [])));
    expect(处).toEqual([]);
  });
  it(`有规矩( 不超过基线 ${基线}（新功能走 能力()）`, () => {
    const n = 处们('有规矩("').length;
    expect(n, `有规矩( 现有 ${n} 处，超过基线 ${基线}：新功能请用 src/lib/capability.ts 的 能力()`).toBeLessThanOrEqual(基线);
  });
});

describe("企业版且授权有效() 调用数守卫", () => {
  // 这个助手只为 ai-rate-limit（无能力 key、授权清单签发不出）而设，不是新功能绕开 企业版() 基线的通道。
  // 在 capability.ts 以外目前只许 1 处调用（src/lib/ai-quota-db.ts）；要新增，先在提交里写理由，再抬这个数。
  const 上限 = 1;
  it(`capability.ts 以外不超过 ${上限} 处`, () => {
    const 处: string[] = [];
    for (const f of 源文件("src")) {
      if (f === "src/lib/capability.ts") continue;
      fs.readFileSync(path.join(根, f), "utf8").split("\n").forEach((行, i) => {
        if (/^\s*(\/\/|\*|\/\*)/.test(行)) return;
        if (行.includes("企业版且授权有效(")) 处.push(`${f}:${i + 1}`);
      });
    }
    expect(处.length, `企业版且授权有效( 在 capability.ts 以外有 ${处.length} 处（${处.join("、")}），上限 ${上限}：新功能请走 能力()`).toBeLessThanOrEqual(上限);
  });
});
