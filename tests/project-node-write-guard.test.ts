/**
 * 守门（2C，2026-11-29）：Project 的 phase / node / result 只能经收口函数写（src/lib/biz-core/node-write.ts 的 改项目节点），
 * 联动（提成、撤培育计划、作废补位、节点变更留痕、客户状态）才不会在新入口漏掉（E-396 漏撤培育计划那类）。
 *
 * src 里凡是 project update / updateMany / upsert / create / createMany 的 data 里写到 node / result / phase（或 data 是变量、摊开变量看不出写没写）的地方，
 * 要么在收口本体里，要么在下面的白名单里（文件 + 所在顶层函数 + 理由）。白名单只减不增：条数上限写死，迁完一条删一条、把上限改小。
 * 另：不许用原生 SQL 改 Project。不连库、不 import 业务代码。写法同 customer-owner-write-guard.test.ts。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { 源文件们, 找写处, 找写处于源码, type 写处 } from "./helpers/source-scan";

const 文件们 = 源文件们();
/** 含 updateManyAndReturn / createManyAndReturn */
const 写法 = () => /\.project\.(update|updateMany|updateManyAndReturn|upsert|create|createMany|createManyAndReturn)\(/g;
/** 经关系嵌套写（customer.update({ data: { projects: { update: … } } }) 之类）：绕开 .project. 的写法 */
const 嵌套写法 = () => /\bprojects?\s*:\s*\{(?=(?:[^{}]|\{[^{}]*\})*?\b(?:update|updateMany|upsert|create|createMany|connectOrCreate)\s*:)/g;
const 写处们 = 找写处(文件们, 写法());
const 嵌套写处们 = 找写处(文件们, 嵌套写法());

const 收口文件 = "lib/biz-core/node-write.ts";
/** 收口里只有这两个函数可以写节点（豁免按函数，不按整文件） */
const 收口函数们 = ["改项目节点", "批量改项目节点"];
/** 收口函数的名字（在别的函数里调它 = 走收口） */
const 收口调用 = /(?<![\p{L}\p{N}_$])(批量)?改项目节点\(/u;

const 白名单: { 文件: string; 函数: string; 类: "建档" | "撤销" | "待迁" | "不写节点"; 为什么: string }[] = [
  { 文件: "app/(app)/customers/[id]/project-actions.ts", 函数: "建给客户", 类: "建档", 为什么: "新建行，没有「从」；起点留痕自己写" },
  { 文件: "lib/enterprise/dedupe-claim.ts", 函数: "查重领取建线索项目", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/enterprise-import/project-target.ts", 函数: "建项目", 类: "建档", 为什么: "导入新建行，可带结局，批尾统一重算客户状态" },
  { 文件: "lib/enterprise-import/project-target.ts", 函数: "建回项目", 类: "建档", 为什么: "撤回导入时把删掉的项目建回，按原样还原" },
  { 文件: "lib/project/from-lead.ts", 函数: "线索建项目", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/biz-core/nurture.ts", 函数: "补潜客培育", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/project/wizard.ts", 函数: "向导接着建", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/biz-core/market-assign-node.ts", 函数: "推回潜客培育", 类: "撤销", 为什么: "撤销分配：还原已记的留痕，联动刻意不对称（计划硬删不重建）" },
  { 文件: "lib/enterprise/project-merge.ts", 函数: "在事务里撤回项目合并", 类: "撤销", 为什么: "撤回合并：结局清回原值，联动刻意不对称" },
  { 文件: "app/(app)/leads/schedule-actions.ts", 函数: "取消定时分配", 类: "不写节点", 为什么: "data 是变量（清定时那几列）" },
  { 文件: "lib/enterprise/carry-over-db.ts", 函数: "还项目", 类: "不写节点", 为什么: "data 是变量（还负责人那几列）" },
  { 文件: "lib/enterprise/scheduled-assign.ts", 函数: "作废失效定时", 类: "不写节点", 为什么: "data 是变量（清定时那几列）" },
  { 文件: "lib/enterprise/scheduled-assign.ts", 函数: "执行一条定时", 类: "不写节点", 为什么: "data 是变量（清定时那几列）" },
  { 文件: "lib/enterprise/soft-delete.ts", 函数: "只恢复", 类: "不写节点", 为什么: "data 是变量（换负责人那几列）" },
  { 文件: "lib/project/db.ts", 函数: "勾交付", 类: "不写节点", 为什么: "data 只有尾款结清 / 验收通过那几列；推进走 按必填推进（收口）" },
  { 文件: "lib/flows/edit-project.ts", 函数: "备改项目", 类: "不写节点", 为什么: "改项目拆出来的写库那半（T-1777）；data 是项目字段（名称、预计签约日、画像…），节点不在里面" },
  { 文件: "lib/project/profile.ts", 函数: "改项目画像", 类: "不写节点", 为什么: "data 按画像字段名摊开，不含节点" },
];
/** 棘轮：只减不增（迁完一条删一条，同时把这个数改小） */
const 白名单上限 = 17;

/**
 * 凡 `...` 后面不是 `{` 都算看不出（`...x`、`...f(x)`、`...(c ? v : {})`）。只放行两种看得全的：
 * `...换负责人(` / `...还负责人(`（只写负责人那几列，owner-write-guard 管）、`...(c ? { 字面量 } : { 字面量 })`（两边都是字面量或上面那两个助手，写没写节点一眼扫得到）
 */
const 支 = String.raw`(?:\{(?:(?!\.\.\.)[^])*?\}|(?:换负责人|还负责人)\([^()]*\))`;
const 放行摊开 = new RegExp(String.raw`\.\.\.\s*(?:(?:换负责人|还负责人)\(|\((?:[^?()]|\([^()]*\))*\?\s*${支}\s*:\s*${支}\s*\))`, "gu");
const 看不出 = (w: 写处) => !!w.data && (!w.data.startsWith("{") || /\.\.\.\s*(?!\{)/.test(w.data.replace(放行摊开, "")));
const 写节点 = (w: 写处) => !!w.data && /(^|[\s{,])(node|result|phase)\s*[:,}]/.test(w.data);
const 要管 = (w: 写处) => 写节点(w) || 看不出(w);
const 白 = (w: 写处) => 白名单.find((x) => x.文件 === w.文件 && x.函数 === w.函数);
const 走收口 = (w: 写处) => w.文件 === 收口文件 && 收口函数们.includes(w.函数);

/** 原生 SQL 写 Project：UPDATE / INSERT [OR x] INTO / REPLACE INTO，表名可带引号、可带 "main". 前缀（不要求紧挨 SET，写法同 owner-write-guard） */
const SQL写Project = /(?:\bUPDATE\b|\bINSERT\s+(?:OR\s+\w+\s+)?INTO\b|\bREPLACE\s+INTO\b)\s+(?:["`]?main["`]?\s*\.\s*)?["`]?Project["`]?(?![\p{L}\p{N}_$])/iu;

const 摘 = (w: 写处) => `${w.位置}（${w.函数}）  ${(w.data ?? w.参数).replace(/\s+/g, " ").slice(0, 80)}`;
/** 要管、又不是收口本体、又不在白名单里的写处 */
/** 包写口（T-1799）：data 是变量，但只放行 能写的格 里列的格（运行时 准写 拦），表里没有节点 / 结局 / 阶段由下面单独一条用例钉住 */
const 走包写口 = (w: 写处) => w.文件 === "lib/pack-write/project.ts" && ["改项目", "改项目们"].includes(w.函数) && w.data === "data";
const 违规们 = (ws: 写处[]) => ws.filter((w) => 要管(w) && !走收口(w) && !走包写口(w) && !白(w)).map(摘);
/** 「不写节点」类白名单条目：对应函数里不许有写节点的写处 */
const 不写节点类违规 = (名单: typeof 白名单, ws: 写处[]) => 名单.filter((x) => x.类 === "不写节点").flatMap((x) => ws.filter((w) => w.文件 === x.文件 && w.函数 === x.函数 && 写节点(w)).map(摘));
/** 嵌套写：一律算违规（现在没有）；参数是整个关系块 */
const 嵌套违规们 = (ws: 写处[]) => ws.map((w) => `${w.位置}（${w.函数}）  ${w.参数.replace(/\s+/g, " ").slice(0, 80)}`);

describe("Project 的节点 / 结局只经收口函数写（2C）", () => {
  it("扫得到：写处够多，收口本体和它的调用方都在（防扫描本身坏了白过）", () => {
    expect(写处们.length).toBeGreaterThan(40);
    expect(写处们.filter(走收口).length).toBeGreaterThanOrEqual(1);
    const 调 = 文件们.filter((f) => !f.endsWith("node-write.ts") && 收口调用.test(fs.readFileSync(f, "utf8")));
    expect(调.length).toBeGreaterThanOrEqual(1);
    expect(写处们.filter((w) => w.data === null)).toEqual([]);
  });

  it("写 node / result / phase（或看不出写没写）的地方，要么是收口本体，要么在白名单里", () => {
    expect(违规们(写处们)).toEqual([]);
  });

  it("不经 .project. 的写法也要管：经关系嵌套写 projects: { update | create … } 一处都没有", () => {
    expect(嵌套违规们(嵌套写处们)).toEqual([]);
  });

  it("「不写节点」类白名单：对应函数里确实没有写节点", () => {
    expect(不写节点类违规(白名单, 写处们)).toEqual([]);
  });

  it("收口豁免按函数：node-write.ts 里写项目的只有 改项目节点 / 批量改项目节点", () => {
    expect(写处们.filter((w) => w.文件 === 收口文件 && !收口函数们.includes(w.函数)).map(摘)).toEqual([]);
  });

  it("改节点、按必填推进详 不再自己写节点，走收口", () => {
    const db = 写处们.filter((w) => w.文件 === "lib/project/db.ts" && ["改节点", "按必填推进详"].includes(w.函数));
    expect(db.map((w) => w.位置)).toEqual([]);
    const s = fs.readFileSync(文件们.find((f) => f.endsWith("lib/project/db.ts"))!, "utf8");
    for (const 名 of ["改节点", "按必填推进详"]) {
      const i = s.indexOf(`export async function ${名}(`);
      expect([名, 收口调用.test(s.slice(i, i + 12000))]).toEqual([名, true]);
    }
  });

  it("判死、挪、市场分配进线索验证（2C 批 2）不再自己写节点 / 结局，走收口", () => {
    for (const [文件, 函数] of [["lib/project/lead-verify.ts", "判死"], ["lib/enterprise/project-merge.ts", "挪"], ["lib/biz-core/market-assign-node.ts", "市场分配进线索验证"]]) {
      expect([函数, 写处们.filter((w) => w.文件 === 文件 && w.函数 === 函数 && 写节点(w)).map((w) => w.位置)]).toEqual([函数, []]);
      const s = fs.readFileSync(文件们.find((f) => f.endsWith(文件))!, "utf8");
      const i = s.search(new RegExp(`function ${函数}\\(`));
      expect([函数, 收口调用.test(s.slice(i, i + 6000))]).toEqual([函数, true]);
    }
  });

  it("白名单每条都还用得上（代码改了就删掉），写节点类的确实写了节点", () => {
    for (const x of 白名单) expect([x.文件, x.函数, 写处们.some((w) => w.文件 === x.文件 && w.函数 === x.函数 && 要管(w))]).toEqual([x.文件, x.函数, true]);
    for (const x of 白名单.filter((y) => y.类 === "撤销" || (y.类 === "待迁" && y.函数 !== "改项目"))) expect([x.文件, x.函数, 写处们.some((w) => w.文件 === x.文件 && w.函数 === x.函数 && 写节点(w))]).toEqual([x.文件, x.函数, true]);
  });

  it("包写口：可写格里没有 node / result / phase，两个写函数写之前都过 准写", () => {
    const s = fs.readFileSync(文件们.find((f) => f.endsWith("lib/pack-write/project.ts"))!, "utf8");
    const 表 = /const 能写的格 = \{[^]*?\} as const/.exec(s)![0];
    expect(表).not.toMatch(/["'`](node|result|phase)["'`]|\.\.\./);
    expect(s.match(/准写\(包, data\);\s*return db\.project\.update(Many)?\(/g)).toHaveLength(2);
    expect(写处们.filter(走包写口)).toHaveLength(2);
  });

  it("白名单只减不增", () => {
    expect(白名单.length).toBeLessThanOrEqual(白名单上限);
  });

  it("不用原生 SQL 改 Project（UPDATE / INSERT INTO / REPLACE INTO，含 \"main\".\"Project\"）", () => {
    const 坏 = 文件们.filter((f) => SQL写Project.test(fs.readFileSync(f, "utf8")));
    // 唯一例外：字典项改名要连回收站里的项目一起改、又不刷新 updatedAt，只好直接写；只许写合同状态 / 备货状态这两列
    const 例外 = 坏.filter((f) => f.endsWith("lib/biz-core/status-dict-write.ts"));
    expect(坏.filter((f) => !例外.includes(f))).toEqual([]);
    expect(例外.length).toBe(1);
    const 句们 = fs.readFileSync(例外[0], "utf8").match(/(UPDATE|INSERT INTO|REPLACE INTO)\s+"Project"[^`]*/gi) ?? [];
    expect(句们.length).toBe(2);
    for (const 句 of 句们) expect(句).toMatch(/^UPDATE "Project" SET "(contractStatus|stockStatus)" = \$\{新值\} WHERE "\1" = \$\{旧值\}$/);
  });
});

/**
 * 守卫自己能变红：下面每条样例是一段「坏代码」的字符串，用同一套判断去扫，必须报出来（样例不在 src 里，src 不塞坏代码）。
 * 已知边界（不修）：本地另定义 / import 改名成 换负责人 / 还负责人 的函数会被放行；带引号键 "node": 和计算键 [k]: 扫不到；别名写法 `const P = tx.project; P.update(...)` 扫不到。
 */
describe("守卫能变红（样例是字符串源码）", () => {
  const 扫 = (源: string, 文件 = "lib/x/bad.ts") => 违规们(找写处于源码(源, 文件, 写法()));
  const 函数壳 = (体: string) => `export async function 坏函数(tx: any) {\n  ${体}\n}\n`;

  it("看不出：`...(c ? v : {})` 和 `...f(x)` 摊开后看不出有没有写节点", () => {
    expect(扫(函数壳('await tx.project.update({ where: { id: "a" }, data: { name: "x", ...(c ? v : {}) } });'))).toHaveLength(1);
    expect(扫(函数壳('await tx.project.update({ where: { id: "a" }, data: { name: "x", ...f(x) } });'))).toHaveLength(1);
    // 三元字面量分支里再摊开变量：不能被当成看得全
    for (const 摊 of ["...(c ? { ...v } : {})", "...(c ? { a: 1, ...v } : { b: 2 })", "...(c ? {} : { ...v })"]) expect([摊, 扫(函数壳(`await tx.project.update({ where: { id: "a" }, data: { name: "x", ${摊} } });`)).length]).toEqual([摊, 1]);
    // 对照：两边都是字面量、没有摊开，仍放行
    expect(扫(函数壳('await tx.project.update({ where: { id: "a" }, data: { name: "x", ...(c ? { remark: "y" } : {}) } });'))).toEqual([]);
    // 对照：摊开的是对象字面量、没有节点，不算
    expect(扫(函数壳('await tx.project.update({ where: { id: "a" }, data: { name: "x", ...{ remark: "y" } } });'))).toEqual([]);
  });

  it("AndReturn：updateManyAndReturn / createManyAndReturn 写节点也报", () => {
    expect(扫(函数壳('await tx.project.updateManyAndReturn({ where: {}, data: { node: "x" } });'))).toHaveLength(1);
    expect(扫(函数壳('await tx.project.createManyAndReturn({ data: [{ result: "丢单" }] });'))).toHaveLength(1);
  });

  it("经关系嵌套写：customer.update({ data: { projects: { update: … node … } } }) 报", () => {
    const 源 = 函数壳('await tx.customer.update({ where: { id: "c" }, data: { projects: { update: { where: { id: "p" }, data: { node: "x" } } } } });');
    expect(嵌套违规们(找写处于源码(源, "lib/x/bad.ts", 嵌套写法()))).toHaveLength(1);
    const 非紧跟 = 函数壳('await tx.customer.update({ where: { id: "c" }, data: { projects: { connect: { id: "p" }, update: { where: { id: "p" }, data: { node: "x" } } } } });');
    expect(嵌套违规们(找写处于源码(非紧跟, "lib/x/bad.ts", 嵌套写法()))).toHaveLength(1);
    expect(嵌套违规们(找写处于源码(函数壳('await tx.customer.update({ where: { id: "c" }, data: { name: "x" } });'), "lib/x/ok.ts", 嵌套写法()))).toEqual([]);
  });

  it("原生 SQL：INSERT INTO / REPLACE INTO / 带 main 前缀 / SET 不紧挨都报；改别的表不报", () => {
    for (const 句 of ['INSERT INTO "Project" (id) VALUES (1)', 'REPLACE INTO Project (id) VALUES (1)', 'INSERT OR REPLACE INTO "main"."Project" (id) VALUES (1)', 'UPDATE "main"."Project"\n  SET node = 1', 'UPDATE Project\nSET node = 1']) expect([句, SQL写Project.test(句)]).toEqual([句, true]);
    for (const 句 of ['UPDATE "ProjectNodeLog" SET reason = 1', 'INSERT INTO "ProjectMember" (id) VALUES (1)']) expect([句, SQL写Project.test(句)]).toEqual([句, false]);
  });

  it("收口豁免按函数：node-write.ts 里别的函数写节点照样报，两个收口函数不报", () => {
    expect(扫(函数壳('await tx.project.update({ where: { id: "a" }, data: { node: "x" } });'), 收口文件)).toHaveLength(1);
    const 收口内 = 'export async function 改项目节点(tx: any) {\n  await tx.project.update({ where: { id: "a" }, data: { node: "x" } });\n}\n';
    expect(扫(收口内, 收口文件)).toEqual([]);
  });

  it("「不写节点」类白名单：函数其实写了节点就报", () => {
    const 名单 = [{ 文件: "lib/x/bad.ts", 函数: "坏函数", 类: "不写节点" as const, 为什么: "样例" }];
    expect(不写节点类违规(名单, 找写处于源码(函数壳('await tx.project.update({ where: { id: "a" }, data: { node: "x" } });'), "lib/x/bad.ts", 写法()))).toHaveLength(1);
    expect(不写节点类违规(名单, 找写处于源码(函数壳('await tx.project.update({ where: { id: "a" }, data: { remark: "x" } });'), "lib/x/bad.ts", 写法()))).toEqual([]);
  });
});
