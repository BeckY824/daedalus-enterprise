/**
 * 装机清单（T-1704）：包里每个服务端动作，第一句就是「没装就拒」。
 * pack-off-rejects 用假 id 真调，证明不了真 id 也拒（「找不到」也算拒）；这里按源文本逐个查，漏一个就红。
 */
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import 归属表 from "./pack-map.json";

const 根 = path.resolve(__dirname, "../src");
const 表 = 归属表.包 as Record<string, { 匹配: string[]; 除外: string[] }>;
const 在 = (q: string, 包: string) => 表[包].匹配.some((x) => q.startsWith(x)) && !表[包].除外.some((x) => q.startsWith(x));
const 文件们 = (readdirSync(根, { recursive: true }) as string[]).map((p) => p.replaceAll("\\", "/")).filter((p) => /\.tsx?$/.test(p) && !p.startsWith("generated/"));
const 是动作文件 = (s: string) => /^\s*(?:(?:\/\*[\s\S]*?\*\/|\/\/[^\n]*\n)\s*)*["']use server["']/.test(s);

/** 函数体开头那一段：从参数表收口后的「{」起取 260 字 */
function 体头(s: string, 起: number): string {
  let i = s.indexOf("(", 起), 深 = 0;
  for (; i < s.length; i++) { if (s[i] === "(") 深++; else if (s[i] === ")" && --深 === 0) break; }
  const 余 = s.slice(i + 1);
  // 返回类型里也可能有大括号：函数体的「{」后面跟换行或空格＋语句
  const m = /\{\s*(?=(?:\/\/|\/\*|if|return|const|let|await|void|try|throw)\b|\/\/|\/\*)/.exec(余);
  return m ? 余.slice(m.index, m.index + 260) : "";
}

export function 漏们(包: string): string[] {
  const 出: string[] = [];
  for (const q of 文件们.filter((x) => 在(x, 包))) {
    const s = readFileSync(path.join(根, q), "utf8");
    if (!是动作文件(s)) continue;
    const 挡 = `包没装("${包}")`;
    const 头有 = (起: number) => 体头(s, 起).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "").trimStart().startsWith("{") && 体头(s, 起).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, "").replace(/^\{\s*/, "").startsWith(`if (${挡})`);
    // 本文件里自己带挡的帮手（如 做()）
    const 帮手 = [...s.matchAll(/^(?:async )?function ([\w\u4e00-\u9fff]+)/gm)].filter((m) => 头有(m.index!)).map((m) => m[1]);
    for (const m of s.matchAll(/^export async function ([\w\u4e00-\u9fff]+)/gm)) {
      const 头 = 体头(s, m.index!).replace(/^\{\s*/, "");
      if (!头有(m.index!) && !帮手.some((n) => 头.startsWith(`return ${n}(`))) 出.push(`${q}#${m[1]}`);
    }
  }
  return 出;
}

describe("没装的包：动作第一句就拒", () => {
  it.each(["财务", "教练", "飞书", "渠道"])("%s", (包) => {
    expect(漏们(包), `这些动作开头补 if (包没装("${包}")) return …`).toEqual([]);
  });
  it("动作只许写成 export async function：别的写法上面扫不到", () => {
    const 出: string[] = [];
    for (const q of 文件们.filter((x) => Object.keys(表).some((包) => 在(x, 包)))) {
      const s = readFileSync(path.join(根, q), "utf8");
      if (是动作文件(s) && /^export (?:const|let|default|\{)/m.test(s)) 出.push(q);
      if (!是动作文件(s) && /^[ \t]+["']use server["']/m.test(s)) 出.push(`${q}（函数里写 use server）`);
    }
    expect(出).toEqual([]);
  });
});
