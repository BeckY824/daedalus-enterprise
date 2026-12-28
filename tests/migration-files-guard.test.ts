/**
 * R2 · 迁移文件守卫：migrations/ 里每个文件都要经得起「每次启动按文件名顺序全部重跑一遍」（docker-entrypoint.sh）。
 *
 * 老版本桌面库被桌面入口（desktop/server-entry.js）升级上来那一整套（拉老 tag 建库、故障注入）属于桌面壳，
 * 在桌面端仓库里钉；企业库不带壳，这里只留跑之前就能拦住的文件规矩。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { 许可删除的表, 许可删除的文件, 许可重建的文件, 许可重建的语句, 切句, 许可搜索索引的文件, 许可搜索索引的表, 许可搜索索引的源表, 许可清理号键的文件, 许可清理号键的语句, 许可写设置的文件们, 许可写设置的语句, 拦写触发器, 许可拦写触发器, 去拦写触发器 } from "./migration-allowed-drops";

const ROOT = path.resolve(__dirname, "..");

describe("迁移文件守卫（README 的规矩，跑之前就拦住）", () => {
  const 迁移 = fs.readdirSync(path.join(ROOT, "migrations")).filter((f) => f.endsWith(".sql")).sort();
  const 读 = (f: string) => fs.readFileSync(path.join(ROOT, "migrations", f), "utf8").replace(/--[^\n]*/g, "");
  const 切 = (f: string, sql: string) =>
    去拦写触发器(f, sql)
      .split(";")
      .map((s) => s.trim())
      .filter(Boolean);
  const 语句 = (f: string) => 切(f, 读(f));

  /** 唯一许可的删除：066 删外贸订单 / 供应商整套 7 张表（2026-10-29）。名单见 migration-allowed-drops.ts */
  const 许可删除 = new RegExp(`^DROP TABLE IF EXISTS "(${许可删除的表.join("|")})"$`, "i");

  /** 发货单「一个项目一张在走的单」放宽成第一批发出后能提第二批（T-1387）：老的唯一索引删掉，新名字的在 20261224103100；只许这一句 */
  const 许可删旧索引的文件 = "20261228090000-ent-shipment-open-uq-drop.sql", 许可删旧索引的语句 = 'DROP INDEX IF EXISTS "EntShipment_project_open_uq"';

  const 违规句 = (f: string, 句: string[]) => 句.filter((s) => !/^CREATE (UNIQUE )?(TABLE|INDEX) IF NOT EXISTS/i.test(s) && !/^ALTER TABLE \S+ ADD COLUMN/i.test(s) && !(f === 许可删除的文件 && 许可删除.test(s)) && !(f === 许可删旧索引的文件 && s === 许可删旧索引的语句)).map((s) => `${f}: ${s.slice(0, 60)}`);

  it("拦写触发器只放点名的文件和名字：名单和文件里的正好相等，体里只有一句 RAISE；别的文件、别的名字、多一句都照旧红", () => {
    const 带触发器 = 迁移.filter((f) => f !== 许可搜索索引的文件 && /\bCREATE\s+(TEMP\s+|TEMPORARY\s+)?TRIGGER\b/i.test(读(f)));
    expect(带触发器).toEqual(Object.keys(许可拦写触发器).sort());
    for (const [f, 名单] of Object.entries(许可拦写触发器)) {
      expect([...读(f).matchAll(/CREATE\s+TRIGGER\s+(?:IF\s+NOT\s+EXISTS\s+)?"?(\w+)/gi)].map((m) => m[1]), f).toEqual(名单);
      expect([...读(f).matchAll(拦写触发器)].map((m) => m[1]), f).toEqual(名单);
    }
    const [f, [名]] = Object.entries(许可拦写触发器)[0];
    const 造 = (n: string, 体 = "") => `CREATE TRIGGER IF NOT EXISTS "${n}" BEFORE INSERT ON "Customer" WHEN 1\nBEGIN\n  SELECT RAISE(ABORT, 'x');${体}\nEND;`;
    expect(违规句(f, 切(f, 造(名)))).toEqual([]);
    expect(违规句("999-other.sql", 切("999-other.sql", 造(名)))).not.toEqual([]);
    expect(违规句(f, 切(f, 造("Other_trigger")))).not.toEqual([]);
    expect(违规句(f, 切(f, 造(名, '\n  DELETE FROM "Customer";')))).not.toEqual([]);
  });

  it("每一句都是 CREATE … IF NOT EXISTS 或 ALTER TABLE … ADD COLUMN（只增不改；只放过 066 那 7 张表的 DROP TABLE IF EXISTS，107 的重建另一条钉死）", () => {
    const 违规 = 迁移.filter((f) => f !== 许可重建的文件 && f !== 许可搜索索引的文件 && f !== 许可清理号键的文件 && !许可写设置的文件们.includes(f)).flatMap((f) => 违规句(f, 语句(f)));
    expect(违规).toEqual([]);
  });

  it("141 三字索引只许这几种句子：建 FTS5 索引表、在源表上建触发器（体里只写索引表）、补 / 删索引表的行，都带 IF NOT EXISTS", () => {
    expect(迁移).toContain(许可搜索索引的文件);
    const 表 = `"(?:${许可搜索索引的表.join("|")})"`, 源 = `"(?:${许可搜索索引的源表.join("|")})"`;
    const 写 = `(?:INSERT INTO ${表}\\([^;]*\\) (?:VALUES \\([^;]*\\)|SELECT [^;]*)|DELETE FROM ${表} WHERE [^;]*)`;
    const 许可 = [
      new RegExp(`^CREATE VIRTUAL TABLE IF NOT EXISTS ${表} USING fts5\\([^;]*tokenize = 'trigram case_sensitive 1'\\);$`),
      new RegExp(`^CREATE TRIGGER IF NOT EXISTS "\\w+" AFTER (?:INSERT|DELETE|UPDATE OF [^;]*) ON ${源} BEGIN (?:${写}; )+END;$`),
      new RegExp(`^${写};$`),
    ];
    // 生成的文件一句一行（触发器体里有分号，不能按分号切）
    const 行 = fs.readFileSync(path.join(ROOT, "migrations", 许可搜索索引的文件), "utf8").split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("--"));
    const 违规 = 行.filter((l) => !许可.some((re) => re.test(l))).map((l) => l.slice(0, 80));
    expect(违规).toEqual([]);
    expect(行.filter((l) => l.startsWith("CREATE TRIGGER")).length).toBe(6);
  });

  it("号键清理那份（20261203200000）每一句都在 DROP INDEX / TRIGGER IF EXISTS 名单里", () => {
    expect(迁移).toContain(许可清理号键的文件);
    const 违规 = 语句(许可清理号键的文件).filter((s) => !许可清理号键的语句.test(s));
    expect(违规).toEqual([]);
  });

  it("补 Setting 现值那几份只许 INSERT OR IGNORE INTO Setting（名单里的键、只补不覆盖）", () => {
    for (const f of 许可写设置的文件们) {
      expect(迁移).toContain(f);
      expect(语句(f).filter((s) => !许可写设置的语句.test(s.replace(/\s+/g, " ")))).toEqual([]);
    }
    expect(许可写设置的语句.test(`INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES ('别的键', '1', CAST(strftime('%s', 'now') AS INTEGER) * 1000)`)).toBe(false);
  });

  it("066 正好删那 7 张表、先子表后父表（外键开着时父表先删会被子表挡住）", () => {
    const 删 = 语句(许可删除的文件).map((s) => s.match(许可删除)?.[1]);
    expect(删).toEqual(许可删除的表);
    expect(删.indexOf("TradeOrder")).toBeGreaterThan(Math.max(删.indexOf("FollowUpOrder"), 删.indexOf("TradeOrderNode"), 删.indexOf("TradeOrderDoc"), 删.indexOf("TradeOrderPurchase")));
    expect(删.indexOf("Supplier")).toBeGreaterThan(Math.max(删.indexOf("SupplierQuote"), 删.indexOf("TradeOrderPurchase")));
  });

  it("107 只许是那一套重建：记号索引 → 关外键 → 事务里建新表 / 拷 / 删旧 / 改名 / 补索引 → 开外键，一句不多一句不少", () => {
    expect(迁移).toContain(许可重建的文件);
    const 句 = 切句(fs.readFileSync(path.join(ROOT, "migrations", 许可重建的文件), "utf8"));
    expect(句.length).toBe(许可重建的语句.length);
    句.forEach((s, i) => expect(s, `107 第 ${i + 1} 句不对`).toMatch(许可重建的语句[i]));
    // 拷数据两边列名一致、一列不少（标题列老库没有，不拷，新表默认 ''）
    const m = 句[4].match(/^INSERT INTO "EntBlocker_107" \(([^)]*)\) SELECT (.*) FROM "EntBlocker"$/);
    expect(m).not.toBeNull();
    expect(m![1]).toBe(m![2]);
    const 拷的列 = m![1].split(",").map((c) => c.trim().replace(/"/g, ""));
    const 新表的列 = [...句[3].matchAll(/"(\w+)" (TEXT|INTEGER|DATETIME)/g)].map((x) => x[1]);
    expect(新表的列.filter((c) => c !== "title")).toEqual(拷的列);
  });

  it("带 ADD COLUMN 的文件里不夹建表（第二遍那句一抛，同文件后面的全被跳过）", () => {
    const 违规 = 迁移.filter((f) => {
      const ss = 语句(f);
      return ss.some((s) => /ADD COLUMN/i.test(s)) && ss.some((s) => /^CREATE TABLE/i.test(s));
    });
    expect(违规).toEqual([]);
  });

  it("编号不重复（docker-entrypoint.sh 按文件名排序跑，同号谁先谁后靠运气）", () => {
    const 号 = 迁移.map((f) => f.split("-")[0]); // 三位编号或 14 位时间戳，整段不重复
    expect(new Set(号).size).toBe(号.length);
  });
});
