#!/usr/bin/env node
/**
 * 生成「真名 / 真号码名单」给 tests/no-real-names.test.ts 用（公开仓库里不许出现真实员工姓名、真实号码）。
 * 名单只在本机，放仓库外，权限 600，不提交、不打印内容：
 *   node scripts/real-names-export.mjs <正式库副本 work.db> [输出文件]
 * 输出文件默认 ~/.crm-real-names.txt（守门读 CRM_REAL_NAMES_FILE，没设就读这个默认路径）；
 * 号码另存同名 .phones 文件。库只读打开；不存在名单（如 CI）时守门跳过并打印一句。
 */
import { DatabaseSync } from "node:sqlite";
import { writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const 库 = process.argv[2];
if (!库) { console.error("用法：node scripts/real-names-export.mjs <work.db> [输出文件]"); process.exit(2); }
const 输出 = process.argv[3] ?? join(homedir(), ".crm-real-names.txt");
const db = new DatabaseSync(库, { readOnly: true });
const 名 = new Set(db.prepare("SELECT name FROM User").all().map((r) => String(r.name ?? "").trim()).filter((n) => n.length >= 2));
const 号 = new Set();
for (const { name: 表 } of db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()) {
  const 列 = db.prepare(`PRAGMA table_info("${表}")`).all().filter((c) => /^(TEXT|VARCHAR)/i.test(String(c.type))).map((c) => c.name);
  for (const 列名 of 列) {
    for (const r of db.prepare(`SELECT "${列名}" AS v FROM "${表}" WHERE "${列名}" GLOB '*[0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9][0-9]*'`).all()) {
      for (const m of String(r.v).replace(/[ -]/g, "").match(/1[3-9]\d{9}/g) ?? []) 号.add(m);
    }
  }
}
writeFileSync(输出, [...名].join("\n") + "\n", { mode: 0o600 }); chmodSync(输出, 0o600);
writeFileSync(`${输出}.phones`, [...号].join("\n") + "\n", { mode: 0o600 }); chmodSync(`${输出}.phones`, 0o600);
console.log(`已写 ${名.size} 个姓名、${号.size} 个号码到仓库外的名单文件（权限 600，不提交）`);
