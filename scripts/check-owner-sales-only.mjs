/**
 * 已分出的客户 / 项目，负责人不是销售（T-0226，E-1107 第 19、20 题）。**只读**：只读模式打开库，再开 query_only，一个字都不改。
 *
 *   node --no-warnings scripts/check-owner-sales-only.mjs <crm.db> [--json] [--ids]
 *
 * 规则（同 src/lib/enterprise/owner-sales-only.ts）：已分出的项目 = 没删、不在公海、不是待分配、没结局、且不是停在 线索 · 潜客培育；
 * 已分出的客户 = 名下有至少一个已分出的项目。它们的负责人只能是销售角色（sales、sales_mgr，同 permissions.ts 销售角色）。
 * 「不是销售」= 负责人在 EntMember 里没有 sales / sales_mgr 角色（含没有 EntMember 行）。
 *
 * 只数、只列，不改库：库里已经存在的违规行不自动改，要改另单先报再写。
 * 退出码：0 一条都没有；1 有；2 用法错 / 打不开库。--ids 列全部 id（默认只列前 20 个）。
 * 只用 node 自带的 node:sqlite，scp 这一个文件去服务器上跑，跑完删掉。
 */
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 潜客培育的新旧节点名，同 stage-dict.ts 同名们("潜客培育")；tests/owner-sales-only.test.ts 核两边一样 */
export const 潜客培育们 = ["潜客培育"];

const 字面们 = (们) => 们.map((x) => `'${x.replaceAll("'", "''")}'`).join(", ");
const 有角色 = (列, 角色) => `(',' || replace(coalesce(${列}, ''), ' ', '') || ',') LIKE '%,${角色},%'`;
/** 负责人是销售：EntMember 有 sales 或 sales_mgr */
const 是销售 = (列) => `(${有角色(列, "sales")} OR ${有角色(列, "sales_mgr")})`;

const 已分出项目条件 = (p) => `${p}.deletedAt IS NULL AND ${p}.pooledAt IS NULL AND ${p}.awaitAssignAt IS NULL AND ${p}.result IS NULL AND NOT (${p}.phase = '线索' AND ${p}.node IN (${字面们(潜客培育们)}))`;

export const 核查们 = [
  {
    键: "已分出项目负责人不是销售",
    项: "已分出的项目，负责人不是销售",
    sql: `SELECT p.id FROM "Project" p LEFT JOIN "EntMember" m ON m.userId = p.ownerId
          WHERE ${已分出项目条件("p")} AND NOT ${是销售("m.bizRole")}`,
  },
  {
    键: "已分出客户负责人不是销售",
    项: "名下有已分出项目的客户，负责人不是销售",
    sql: `SELECT c.id FROM "Customer" c LEFT JOIN "EntMember" m ON m.userId = c.salesOwnerId
          WHERE c.deletedAt IS NULL AND c.id NOT IN (SELECT customerId FROM "CustomerPool")
            AND NOT ${是销售("m.bizRole")}
            AND EXISTS (SELECT 1 FROM "Project" p WHERE p.customerId = c.id AND ${已分出项目条件("p")})`,
  },
];

/** 返回 [{ 键, 项, 违反数, ids }]；某张表 / 某列没有（老库）→ 违反数 null（跳过） */
export function 跑核查(db) {
  return 核查们.map((r) => {
    try {
      const ids = [...new Set(db.prepare(r.sql).all().map((x) => String(x.id)))];
      return { 键: r.键, 项: r.项, 违反数: ids.length, ids };
    } catch (e) {
      if (/no such (table|column)/i.test(String(e.message))) return { 键: r.键, 项: r.项, 违反数: null, ids: [] };
      throw e;
    }
  });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const 参数 = process.argv.slice(2);
  const 库 = 参数.find((a) => !a.startsWith("--"));
  if (!库) {
    console.error("用法：node --no-warnings scripts/check-owner-sales-only.mjs <crm.db> [--json] [--ids]");
    process.exit(2);
  }
  const { DatabaseSync } = await import("node:sqlite");
  let db;
  try {
    db = new DatabaseSync(库, { readOnly: true });
    db.exec("PRAGMA query_only = ON");
  } catch (e) {
    console.error(`打不开库 ${库}：${e.message}`);
    process.exit(2);
  }
  try {
    const 结果 = 跑核查(db);
    const 全 = 参数.includes("--ids");
    if (参数.includes("--json")) console.log(JSON.stringify(结果, null, 2));
    else {
      for (const r of 结果) console.log(`${r.违反数 ? "✗" : r.违反数 === null ? "-" : "✓"} ${r.项} | ${r.违反数 === null ? "跳过" : r.违反数} | ${(全 ? r.ids : r.ids.slice(0, 20)).join(", ") || "—"}`);
    }
    const 有 = 结果.some((r) => (r.违反数 ?? 0) > 0);
    if (!参数.includes("--json")) console.log(有 ? "结论：有违规行（只列出，不自动改）" : "结论：没有");
    process.exitCode = 有 ? 1 : 0;
  } finally {
    db.close();
  }
}
