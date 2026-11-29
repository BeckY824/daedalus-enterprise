/**
 * 守门（2C，2026-11-29）：Project 的 phase / node / result 只能经收口函数写（src/lib/project/node-write.ts 的 改项目节点），
 * 联动（提成、撤培育计划、作废补位、节点变更留痕、客户状态）才不会在新入口漏掉（E-396 漏撤培育计划那类）。
 *
 * src 里凡是 project update / updateMany / upsert / create / createMany 的 data 里写到 node / result / phase（或 data 是变量、摊开变量看不出写没写）的地方，
 * 要么在收口本体里，要么在下面的白名单里（文件 + 所在顶层函数 + 理由）。白名单只减不增：条数上限写死，迁完一条删一条、把上限改小。
 * 另：不许用原生 SQL 改 Project。不连库、不 import 业务代码。写法同 customer-owner-write-guard.test.ts。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import { 源文件们, 找写处, type 写处 } from "./helpers/source-scan";

const 文件们 = 源文件们();
const 写处们 = 找写处(文件们, /\.project\.(update|updateMany|upsert|create|createMany)\(/g);

const 收口文件 = "lib/project/node-write.ts";
/** 收口函数的名字（在别的函数里调它 = 走收口） */
const 收口调用 = /(?<![\p{L}\p{N}_$])(批量)?改项目节点\(/u;

const 白名单: { 文件: string; 函数: string; 类: "建档" | "撤销" | "待迁" | "不写节点"; 为什么: string }[] = [
  { 文件: "app/(app)/customers/[id]/project-actions.ts", 函数: "给客户建项目", 类: "建档", 为什么: "新建行，没有「从」；起点留痕自己写" },
  { 文件: "lib/enterprise/dedupe-claim.ts", 函数: "查重领取建线索项目", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/enterprise-import/project-target.ts", 函数: "建项目", 类: "建档", 为什么: "导入新建行，可带结局，批尾统一重算客户状态" },
  { 文件: "lib/enterprise-import/project-target.ts", 函数: "建回项目", 类: "建档", 为什么: "撤回导入时把删掉的项目建回，按原样还原" },
  { 文件: "lib/project/from-lead.ts", 函数: "线索建项目", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/project/nurture.ts", 函数: "补潜客培育", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/project/wizard.ts", 函数: "向导接着建", 类: "建档", 为什么: "新建行，没有「从」" },
  { 文件: "lib/enterprise/market-assign-node.ts", 函数: "推回潜客培育", 类: "撤销", 为什么: "撤销分配：还原已记的留痕，联动刻意不对称（计划硬删不重建）" },
  { 文件: "lib/enterprise/project-merge.ts", 函数: "在事务里撤回项目合并", 类: "撤销", 为什么: "撤回合并：结局清回原值，联动刻意不对称" },
  { 文件: "lib/enterprise-import/project-target.ts", 函数: "改项目", 类: "待迁", 为什么: "第 3 批：导入改项目，先问业务口径（提成 / 补位）" },
  { 文件: "app/(app)/leads/schedule-actions.ts", 函数: "取消定时分配", 类: "不写节点", 为什么: "data 是变量（清定时那几列）" },
  { 文件: "lib/carry-over-db.ts", 函数: "还项目", 类: "不写节点", 为什么: "data 是变量（还负责人那几列）" },
  { 文件: "lib/enterprise/scheduled-assign.ts", 函数: "作废失效定时", 类: "不写节点", 为什么: "data 是变量（清定时那几列）" },
  { 文件: "lib/enterprise/scheduled-assign.ts", 函数: "执行一条定时", 类: "不写节点", 为什么: "data 是变量（清定时那几列）" },
  { 文件: "lib/enterprise/soft-delete.ts", 函数: "只恢复", 类: "不写节点", 为什么: "data 是变量（换负责人那几列）" },
  { 文件: "lib/project/db.ts", 函数: "勾交付", 类: "不写节点", 为什么: "data 只有尾款结清 / 验收通过那几列；推进走 按必填推进（收口）" },
  { 文件: "lib/project/db.ts", 函数: "改项目", 类: "不写节点", 为什么: "data 是项目字段（名称、预计签约日、画像…），节点不在里面" },
  { 文件: "lib/project/profile.ts", 函数: "改项目画像", 类: "不写节点", 为什么: "data 按画像字段名摊开，不含节点" },
];
/** 棘轮：只减不增（迁完一条删一条，同时把这个数改小） */
const 白名单上限 = 18;

const 看不出 = (w: 写处) => !!w.data && (!w.data.startsWith("{") || /\.\.\.\s*[\p{L}_$][\p{L}\p{N}_$.]*\s*[,}]/u.test(w.data));
const 写节点 = (w: 写处) => !!w.data && /(^|[\s{,])(node|result|phase)\s*[:,}]/.test(w.data);
const 要管 = (w: 写处) => 写节点(w) || 看不出(w);
const 白 = (w: 写处) => 白名单.find((x) => x.文件 === w.文件 && x.函数 === w.函数);
const 走收口 = (w: 写处) => w.文件 === 收口文件;

describe("Project 的节点 / 结局只经收口函数写（2C）", () => {
  it("扫得到：写处够多，收口本体和它的调用方都在（防扫描本身坏了白过）", () => {
    expect(写处们.length).toBeGreaterThan(40);
    expect(写处们.filter(走收口).length).toBeGreaterThanOrEqual(1);
    const 调 = 文件们.filter((f) => !f.endsWith("node-write.ts") && 收口调用.test(fs.readFileSync(f, "utf8")));
    expect(调.length).toBeGreaterThanOrEqual(1);
    expect(写处们.filter((w) => w.data === null)).toEqual([]);
  });

  it("写 node / result / phase（或看不出写没写）的地方，要么是收口本体，要么在白名单里", () => {
    const 坏 = 写处们.filter((w) => 要管(w) && !走收口(w) && !白(w)).map((w) => `${w.位置}（${w.函数}）  ${w.data!.replace(/\s+/g, " ").slice(0, 80)}`);
    expect(坏).toEqual([]);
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
    for (const [文件, 函数] of [["lib/project/lead-verify.ts", "判死"], ["lib/enterprise/project-merge.ts", "挪"], ["lib/enterprise/market-assign-node.ts", "市场分配进线索验证"]]) {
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

  it("白名单只减不增", () => {
    expect(白名单.length).toBeLessThanOrEqual(白名单上限);
  });

  it("不用原生 SQL 改 Project", () => {
    const 坏 = 文件们.filter((f) => /UPDATE\s+["`]?Project["`]?\s+SET/i.test(fs.readFileSync(f, "utf8")));
    expect(坏).toEqual([]);
  });
});
