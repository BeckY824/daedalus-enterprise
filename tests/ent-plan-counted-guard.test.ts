/**
 * 静态守门（不连库）：企划线索计数（enterprise.lead_assign.plan_counted）目前「只读、没有界面入口、没有写入点」。
 * 它的说明注释在 lead-assign.ts 的 企划线索计数key 上。守住：
 *   1. key 的字符串只在 lead-assign.ts 定义一次，别处（src / scripts）不得直接写字面量绕过常量；
 *   2. 引用 企划线索计数key 的文件 = 注释里列的读取清单，且每处都只 getSetting，不 setSetting / upsert；
 *   3. 新增引用（读或写）、或读取清单变了，必须同步更新注释，否则这里红。
 * 以后要加界面入口：改这里的「读取清单」并另列写入清单，同时更新注释。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");
const 读 = (相对: string) => fs.readFileSync(path.join(根, 相对), "utf8");

function 全部源文件(目录: string): string[] {
  const 出: string[] = [];
  for (const e of fs.readdirSync(path.join(根, 目录), { withFileTypes: true })) {
    const p = path.join(目录, e.name);
    if (e.isDirectory()) {
      if (e.name === "generated" || e.name === "node_modules") continue;
      出.push(...全部源文件(p));
    } else if (/\.(ts|tsx|js|cjs|mjs)$/.test(e.name)) 出.push(p);
  }
  return 出;
}
const 文件们 = [...全部源文件("src"), ...全部源文件("scripts")].map((f) => ({ f: f.split(path.sep).join("/"), s: 读(f) }));

const 定义处 = "src/lib/enterprise/lead-assign.ts";
/** 读取清单（与注释一致） */
const 读取清单 = [
  "src/app/(app)/leads/assign-actions.ts",
  "src/app/(app)/customers/repeat-inquiry-actions.ts",
  "src/lib/enterprise/assign-eta.ts",
  "src/lib/enterprise/direct-assign.ts",
  "src/lib/enterprise/repeat-unbuilt.ts",
];
const 字面量 = "enterprise.lead_assign.plan_counted";
const 写它 = /(setSetting|upsert)\s*(<[^>]*>)?\(\s*(企划线索计数key|["'`]enterprise\.lead_assign\.plan_counted)/;

describe("企划线索计数：只读、无写入点、注释与代码一致", () => {
  it("key 字面量只在 lead-assign.ts 出现", () => {
    expect(文件们.filter((x) => x.s.includes(字面量)).map((x) => x.f)).toEqual([定义处]);
  });

  it("引用 企划线索计数key 的文件（定义处除外）= 注释里的读取清单", () => {
    const 引用 = 文件们.filter((x) => x.f !== 定义处 && x.s.includes("企划线索计数key")).map((x) => x.f).sort();
    expect(引用).toEqual([...读取清单].sort());
  });

  it("每个读取处只 getSetting 读，全库没有写它的地方", () => {
    for (const f of 读取清单) {
      const s = 读(f);
      expect(s, f).toMatch(/getSetting<boolean>\(\s*企划线索计数key\s*\)/);
      expect(写它.test(s), `${f} 不该写 企划线索计数key`).toBe(false);
    }
    expect(文件们.filter((x) => 写它.test(x.s)).map((x) => x.f)).toEqual([]);
  });

  it("注释存在，并逐个写明读取文件和「没有写入点」", () => {
    const s = 读(定义处);
    const 注释 = s.slice(0, s.indexOf("export const 企划线索计数key"));
    expect(注释).toContain("tests/ent-plan-counted-guard.test.ts");
    expect(注释).toMatch(/写入：代码里没有任何写入点/);
    for (const f of 读取清单) {
      const 短 = f.replace(/^src\/(app\/\(app\)\/|lib\/enterprise\/)?/, "");
      expect(注释, `注释缺读取处 ${短}`).toContain(短);
    }
  });
});
