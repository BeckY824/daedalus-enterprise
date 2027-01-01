/**
 * 守门（P-转-21、X-68，11-10）：src 里凡是改 Project.ownerId 的 update / updateMany / upsert，data 要经
 * lib/project-core/owner-write.ts 的 换负责人（顺手清待分配）或 还负责人（撤销回滚）。
 * 直接写 ownerId 就报错；data 是变量、或摊开一个变量（...x）看不出有没有 ownerId 的，要在下面白名单里说清楚为什么不碰负责人。
 * 也不许用原生 SQL 改 Project。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";

const 根 = path.join(__dirname, "..", "src");
const 文件们: string[] = [];
const 走 = (d: string) => {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const f = path.join(d, e.name);
    if (e.isDirectory()) { if (e.name !== "generated") 走(f); } else if (/\.tsx?$/.test(e.name)) 文件们.push(f);
  }
};
走(根);

/** 跳过字符串字面量，返回结尾引号的位置 */
const 跳串 = (s: string, j: number) => { const q = s[j]; j++; while (j < s.length && s[j] !== q) { if (s[j] === "\\") j++; j++; } return j; };
/** s[i] 是开括号，返回配对的闭括号位置 */
const 配对 = (s: string, i: number) => {
  let d = 0;
  for (let j = i; j < s.length; j++) {
    const c = s[j];
    if (c === '"' || c === "'" || c === "`") { j = 跳串(s, j); continue; }
    if ("([{".includes(c)) d++;
    else if (")]}".includes(c) && --d === 0) return j;
  }
  return -1;
};
/** 参数对象最外层的 data 值（简写 data 回 "data"）；参数不是对象字面量回整段 */
const data值 = (参: string): string | null => {
  const t = 参.trim();
  if (!t.startsWith("{")) return t;
  let d = 0;
  for (let j = 0; j < t.length; j++) {
    const c = t[j];
    if (c === '"' || c === "'" || c === "`") { j = 跳串(t, j); continue; }
    if ("([{".includes(c)) d++;
    else if (")]}".includes(c)) d--;
    if (d !== 1 || !/[{,\s]/.test(t[j - 1] ?? "")) continue;
    const m = /^data\b\s*(:)?/.exec(t.slice(j));
    if (!m) continue;
    if (!m[1]) return "data";
    let e = j + m[0].length;
    for (let dd = 0; e < t.length; e++) {
      const ch = t[e];
      if (ch === '"' || ch === "'" || ch === "`") { e = 跳串(t, e); continue; }
      if ("([{".includes(ch)) dd++;
      else if (")]}".includes(ch)) { if (dd === 0) break; dd--; }
      else if (ch === "," && dd === 0) break;
    }
    return t.slice(j + m[0].length, e).trim();
  }
  return null;
};

type 写处 = { 位置: string; 文件: string; data: string | null };
const 写处们: 写处[] = [];
for (const f of 文件们) {
  const s = fs.readFileSync(f, "utf8");
  const re = /\.project\.(update|updateMany|upsert)\(/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const 开 = m.index + m[0].length - 1;
    const 文件 = path.relative(根, f).split(path.sep).join("/");
    写处们.push({ 文件, 位置: `${文件}:${s.slice(0, m.index).split("\n").length}`, data: data值(s.slice(开 + 1, 配对(s, 开))) });
  }
}

/** 看不出内容的 data / 摊开的变量：逐条说明为什么不碰负责人（文件 + 片段） */
const 白名单: { 文件: string; 片段: string; 为什么: string }[] = [
  { 文件: "lib/pack-write/project.ts", 片段: "data", 为什么: "包改项目的写口：写之前按 能写的格 逐格核，表里没有 ownerId，多一格就抛错（T-1799）" },
  { 文件: "lib/project/profile.ts", 片段: "Object.fromEntries(变了", 为什么: "只写画像字段（画像字段表里没有 ownerId）" },
  { 文件: "lib/project/db.ts", 片段: "...谁勾", 为什么: "勾交付：只写交付项和勾的人、时间" },
  { 文件: "lib/biz-core/node-write.ts", 片段: "...另写", 为什么: "节点写入收口（2C）：只写阶段、节点，加调用方给的结局 / 异常 / 下一步那几列（改节点、按必填推进详），负责人不动" },
  { 文件: "lib/flows/edit-project.ts", 片段: "...新, ...(日变了", 为什么: "改项目：新 是 规整项目 的出参，自带 ownerId（取自传入值）；没换人时它等于原负责人（写回原值），换人时摊开顺序在前、被最后一项 ...(换人 ? 换负责人(新.ownerId) : {}) 覆盖并顺手清待分配。这一处摊开变量里有 ownerId 是已知的，别处不许照抄" },
  { 文件: "lib/enterprise/scheduled-assign.ts", 片段: "清定时", 为什么: "清定时分配两列（scheduledAssignAt、scheduledAssignTo，常量在同文件），负责人到点由 分给 / 自动分给 经 换负责人 改" },
  { 文件: "app/(app)/leads/schedule-actions.ts", 片段: "清定时", 为什么: "取消定时：只清定时分配两列（scheduled-assign.ts 的常量），负责人不动、留在待分配" },
];
const 经助手 = (d: string) => /(换负责人|还负责人)\(/.test(d);
/** 先按括号配对把 换负责人(...) / 还负责人(...) 整段挖掉，只检查剩下的 data（助手的参数里写 ownerId 是正常的，助手旁边另写才是问题） */
const 挖掉助手 = (d: string): string => {
  let 出 = d;
  for (let m = /(换负责人|还负责人)\(/.exec(出); m; m = /(换负责人|还负责人)\(/.exec(出)) {
    const 开 = m.index + m[0].length - 1;
    const 闭 = 配对(出, 开);
    出 = 出.slice(0, m.index) + (闭 < 0 ? "" : 出.slice(闭 + 1));
  }
  return 出;
};
/** 把字符串字面量的内容和 // 注释清掉（条件里的 有("ownerId")、注释里提到 ownerId 不算写）；带引号的键 "ownerId": 另外认 */
const 去串和注释 = (d: string): string => {
  let 出 = "";
  for (let j = 0; j < d.length; j++) {
    const c = d[j];
    if (c === '"' || c === "'" || c === "`") { const 末 = 跳串(d, j); 出 += c + c; j = 末; continue; }
    if (c === "/" && d[j + 1] === "/") { while (j < d.length && d[j] !== "\n") j++; 出 += "\n"; continue; }
    出 += c;
  }
  return 出;
};
/** 挖掉助手后还直接写 ownerId */
const 直写 = (d: string) => {
  const 剩 = 挖掉助手(d);
  return /\bownerId\b/.test(去串和注释(剩)) || /["'`]ownerId["'`]\s*:/.test(剩);
};
/** 挖掉助手后，data 是变量、或摊开一个变量（看不出有没有 ownerId）；整段就是助手调用的不算 */
const 看不出 = (d: string) => {
  const 剩 = 挖掉助手(d);
  if (!剩.trim()) return false;
  return !剩.trim().startsWith("{") || /\.\.\.\s*[\p{L}_$][\p{L}\p{N}_$.]*\s*[,}]/u.test(剩);
};
const 白 = (w: 写处) => 白名单.find((x) => x.文件 === w.文件 && w.data !== null && w.data.includes(x.片段));

describe("Project.ownerId 只经 换负责人 / 还负责人 写（P-转-21）", () => {
  it("扫得到：写处够多，助手确实在用（防扫描本身坏了白过）", () => {
    expect(写处们.length).toBeGreaterThan(30);
    expect(写处们.filter((w) => w.data && 经助手(w.data)).length).toBeGreaterThanOrEqual(12);
    expect(写处们.filter((w) => w.data === null)).toEqual([]);
  });

  it("直接写 ownerId 的一处都没有", () => {
    const 坏 = 写处们.filter((w) => w.data && 直写(w.data)).map((w) => `${w.位置}  ${w.data}`);
    expect(坏).toEqual([]);
  });

  it("看不出内容的 data（变量、摊开变量）都在白名单里", () => {
    const 坏 = 写处们.filter((w) => w.data && 看不出(w.data) && !白(w)).map((w) => `${w.位置}  ${w.data}`);
    expect(坏).toEqual([]);
  });

  it("白名单每条都还用得上（代码改了就删掉）", () => {
    for (const x of 白名单) expect([x.文件, 写处们.some((w) => w.文件 === x.文件 && w.data?.includes(x.片段))]).toEqual([x.文件, true]);
  });

  it("守卫自己会变红：助手旁边另写 ownerId、摊开变量、嵌套摊开，都要被挡住；只有助手、助手参数里带 ownerId 不红", () => {
    const 红 = (d: string) => 直写(d) || 看不出(d);
    expect(红("{ ...换负责人(新负责人), ownerId: x }")).toBe(true);
    expect(红("{ name: 1, ...还负责人(旧), ownerId }")).toBe(true);
    expect(红("{ ...换负责人(新负责人), ...某变量 }")).toBe(true);
    expect(红("{ ...换负责人(新负责人), ...(有 ? { ownerId: z } : {}) }")).toBe(true);
    expect(红("{ ...(有 ? 换负责人(新负责人) : {}), ...另写 }")).toBe(true);
    expect(红("{ 换了: 换负责人(a), ownerId: b }")).toBe(true);
    expect(红("{ ownerId: x }")).toBe(true);
    expect(红('{ ...换负责人(x), "ownerId": y }')).toBe(true);
    expect(红("data")).toBe(true);
    // 不红
    expect(红("{ ...换负责人(p.ownerId), name: 1 }")).toBe(false);
    expect(红("{ ...(有 ? 换负责人(新负责人) : {}), name: 1 }")).toBe(false);
    expect(红("换负责人(新负责人)")).toBe(false);
    expect(红('{ ...(有("ownerId") ? 换负责人(新负责人) : {}), name: 1 } // ownerId 在注释里')).toBe(false);
    expect(挖掉助手("{ ...换负责人(f(a, \")\")), x: 1 }")).toBe("{ ..., x: 1 }");
  });

  it("不用原生 SQL 改 Project", () => {
    // 唯一放行：字典改名只改合同状态 / 备货状态这一列（整句逐字对，多写一列就红）。别的写法一律不许
    const 放行 = /UPDATE "Project" SET "(contractStatus|stockStatus)" = \$\{新值\} WHERE "\1" = \$\{旧值\}`/g;
    const 放行文件 = path.join("lib", "biz-core", "status-dict-write.ts");
    const 坏 = 文件们.filter((f) => {
      const 文 = fs.readFileSync(f, "utf8");
      return /UPDATE\s+["`]?Project["`]?\s/i.test(f.endsWith(放行文件) ? 文.replace(放行, "") : 文);
    }).map((f) => path.relative(根, f));
    expect(坏).toEqual([]);
  });
});
