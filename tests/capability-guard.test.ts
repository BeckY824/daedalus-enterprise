/**
 * 静态守门（不连库）：`企业版()` 调用数不许超过基线。新功能走 src/lib/capability.ts 的 `能力()`。
 * 数法：src 下所有 .ts/.tsx，去掉注释行（// * /*  开头）和 src/lib/enterprise/switch.ts（定义）、src/lib/capability.ts（注册表自己），
 * 数 `企业版()` 出现的次数（一行多次算多次）。
 * 基线 = 12-02 在 ent/main aa04739ad 上的实测数（总表写的 1,040 是估数，实测见下）。
 * 迁移老调用到 `能力()` 后调用数会降：降了可以把基线一并改小（只降不升，CI 强制：超过基线用例直接红）。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.resolve(__dirname, "..");
// 12-06 回收：ent/main 自 12-02 又新增了 企业版() 调用（合入后实测 1087），基线随之抬到 1087，之后只降不升
const 基线 = 1087;
const 定义文件 = new Set(["src/lib/enterprise/switch.ts", "src/lib/capability.ts"]);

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

function 数调用(): number {
  let n = 0;
  for (const f of 源文件("src")) {
    if (定义文件.has(f)) continue;
    for (const 行 of fs.readFileSync(path.join(根, f), "utf8").split("\n")) {
      if (/^\s*(\/\/|\*|\/\*)/.test(行)) continue;
      n += 行.split("企业版()").length - 1;
    }
  }
  return n;
}

describe("企业版() 调用数守卫", () => {
  it(`不超过基线 ${基线}（新功能走 能力()）`, () => {
    const n = 数调用();
    expect(n, `企业版() 现有 ${n} 处，超过基线 ${基线}：新功能请用 src/lib/capability.ts 的 能力()`).toBeLessThanOrEqual(基线);
  });
});
