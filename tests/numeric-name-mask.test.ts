import { describe, expect, it } from "vitest";
import { DatabaseSync } from "node:sqlite";
import { 号码型名打码, 详情展示名, 抬头里的号码型名, 引号里的号码型名, 公海打码号, 受限页头名, 名字数字串, 名数字SQL, 名整号SQL, 是号码名SQL, 公海名中词, 名分隔字符 } from "@/lib/pool-phone-mask";
import { 公海名打码 } from "@/lib/enterprise/phone-mask";
import { 客户抬头 } from "@/lib/enterprise/customer-title";

const 原 = "10000000001";
const 码 = "****01";
const 露出 = (s: string) => (s.match(/\d/g) ?? []).length;

describe("号码型名打码", () => {
  it("空格、横杠、括号、加号去掉后整串是数字才打，交给联系方式那套", () => {
    expect(号码型名打码(原)).toBe(码);
    expect(号码型名打码(原)).toBe(公海打码号(原));
    expect(号码型名打码("100 0000 0001")).toBe(码);
    expect(号码型名打码("(100) 0000-0001")).toBe(码);
    expect(号码型名打码("+86 100 0000 0001")).toBe(公海打码号("+86 100 0000 0001"));
    expect(号码型名打码("１０００００００００１")).toBe(码);
  });
  it("不足 7 位、混了字母或汉字、空值，都原样", () => {
    expect(号码型名打码("100000")).toBe("100000");
    expect(号码型名打码("A10000000001")).toBe("A10000000001");
    expect(号码型名打码("张三 10000000001")).toBe("张三 10000000001");
    expect(号码型名打码("海客甲")).toBe("海客甲");
    expect(号码型名打码("")).toBe("");
    expect(号码型名打码(null)).toBeNull();
    expect(号码型名打码(undefined)).toBeUndefined();
  });
  it("7 位也打，和联系方式一样只留后 2 位", () => {
    expect(号码型名打码("1000001")).toBe("****01");
    expect(号码型名打码("1000001")).toBe(公海打码号("1000001"));
  });
  it("规定样例和同号联系方式露出的数字位数一样", () => {
    for (const s of ["1234567", "88888888", "0571-88886666", "+8613812345678", "138 1234 5678"]) {
      const 名 = 号码型名打码(s);
      const 号 = 公海打码号(s);
      expect(名).toBe(号);
      expect(露出(名)).toBe(露出(号));
    }
    expect(号码型名打码("13812345678")).toBe("138****5678");
  });
  it("受限页头：在公海才打，不在公海原样", () => {
    expect(受限页头名(原, true)).toBe(码);
    expect(受限页头名(原, false)).toBe(原);
    expect(受限页头名("海客甲", true)).toBe("海客甲");
  });
  it("不在公海原样，在公海才打", () => {
    expect(公海名打码(原, false)).toBe(原);
    expect(公海名打码(原, true)).toBe(码);
    expect(公海名打码("海客甲", true)).toBe("海客甲");
  });
  it("详情标题：公海打码，不在公海原样；抬头里的一段号码也打", () => {
    const c = { id: "c1", name: 原, shortName: null as string | null, customerNo: 12 };
    expect(客户抬头(详情展示名(c, true), null)).toBe(码);
    expect(客户抬头(详情展示名(c, false), null)).toBe(原);
    expect(详情展示名(c, true).name).toBe(码);
    expect(详情展示名(c, false)).toBe(c);
    expect(抬头里的号码型名(`浙江|${原}`)).toBe(`浙江|${码}`);
    expect(抬头里的号码型名("浙江|海客甲")).toBe("浙江|海客甲");
  });
  it("夹了罕见空白也认成整号，SQL 用同一张字符表", () => {
    const 名 = "138\u20031234\u20095678";
    expect(名字数字串(名)).toBe("13812345678");
    expect(号码型名打码(名)).toBe("138****5678");
    expect(名字数字串("138\ufeff12345678")).toBe("13812345678");
    const sql = 名数字SQL("t.name");
    for (const ch of 名分隔字符) expect(sql).toContain(ch);
    expect(sql).not.toContain("\u0085");
    expect(名字数字串("138\u008512345678")).toBe("");
    const 整 = 名整号SQL("t.name", "13812345678");
    expect(整.sql).toContain("IN (?, ?)");
    expect(整.sql).not.toContain("CASE");
    expect(整.values).toEqual(["13812345678", "8613812345678"]);
    expect((整.sql.match(/replace\(/g) ?? []).length).toBe((sql.match(/replace\(/g) ?? []).length);
    expect(名整号SQL("t.name", "1234567").values[1]).toBe("1234567");
    expect((是号码名SQL("t.name").match(/replace\(/g) ?? []).length).toBe((sql.match(/replace\(/g) ?? []).length);
  });
  it("点号、斜杠、下划线也算分隔：号码型名打码、整号搜索、SQL 同一张表", () => {
    for (const 名 of ["138.1234.5678", "138/1234/5678", "138_1234_5678", "0571.8888.6666"]) {
      expect(名字数字串(名), 名).toMatch(/^\d{11,12}$/);
      expect(号码型名打码(名), 名).not.toBe(名);
    }
    expect(号码型名打码("138.1234.5678")).toBe("138****5678");
    expect(号码型名打码("138/1234/5678")).toBe("138****5678");
    expect(号码型名打码("138_1234_5678")).toBe("138****5678");
    expect(公海名中词("138.1234.5678", "13812345678")).toBe(true);
    expect(公海名中词("138.1234.5678", "1381")).toBe(false);
    // 带字母的不算号码：v1.2.3、A/B 原样
    expect(号码型名打码("v1.2.3")).toBe("v1.2.3");
    expect(号码型名打码("A/B_1234567")).toBe("A/B_1234567");
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE t (name TEXT)`);
    const 插 = db.prepare(`INSERT INTO t (name) VALUES (?)`);
    for (const 名 of ["138.1234.5678", "138/1234/5678", "138_1234_5678", "v1.2.3"]) 插.run(名);
    const 号名 = (db.prepare(`SELECT name FROM t WHERE ${是号码名SQL("t.name")}`).all() as { name: string }[]).map((r) => r.name);
    expect(号名).toEqual(["138.1234.5678", "138/1234/5678", "138_1234_5678"]);
    const 整 = 名整号SQL("t.name", "13812345678");
    expect((db.prepare(`SELECT name FROM t WHERE ${整.sql}`).all(...整.values) as unknown[]).length).toBe(3);
  });
  it("整号 SQL 和公海名中词同一句，片段排除号码名", () => {
    const db = new DatabaseSync(":memory:");
    db.exec(`CREATE TABLE t (name TEXT)`);
    const 行 = ["13812345678", "+86 138 1234 5678", "8613812345678", "13812345678901", "海客甲", "海客甲1381", "1234567", "123456", "138\u20031234\u20095678"];
    const 插 = db.prepare(`INSERT INTO t (name) VALUES (?)`);
    for (const 名 of 行) 插.run(名);
    const 问 = (词: string) => {
      const 数字 = 名字数字串(词);
      const 片 = `(t.name GLOB ? AND NOT ${是号码名SQL("t.name")})`;
      const 整 = 数字 ? 名整号SQL("t.name", 数字) : null;
      const sql = `SELECT name FROM t WHERE ${片}${整 ? ` OR ${整.sql}` : ""}`;
      const 值 = 整 ? [`*${词}*`, ...整.values] : [`*${词}*`];
      return new Set((db.prepare(sql).all(...值) as { name: string }[]).map((r) => r.name));
    };
    for (const 词 of ["1381", "13812345678", "8613812345678", "1234567", "海客", "13812345678901"]) {
      const 中 = 问(词);
      for (const 名 of 行) expect(中.has(名), `${词} → ${名}`).toBe(公海名中词(名, 词));
    }
  });
  it("开头 86 的 13 位两边去掉再比，片段仍不中", () => {
    expect(名字数字串("+86 138 1234 5678")).toBe("13812345678");
    expect(名字数字串("8613812345678")).toBe("13812345678");
    expect(名字数字串("13812345678")).toBe("13812345678");
    expect(公海名中词("+86 138 1234 5678", "13812345678")).toBe(true);
    expect(公海名中词("+86 138 1234 5678", "8613812345678")).toBe(true);
    expect(公海名中词("+86 138 1234 5678", "1381")).toBe(false);
    expect(公海名中词("138\u20031234\u20035678", "13812345678")).toBe(true);
  });
  it("引号里整段是号码才打，外面的字不动", () => {
    expect(引号里的号码型名(`把「${原}」并入「海客甲」`, true)).toBe(`把「${码}」并入「海客甲」`);
    expect(引号里的号码型名(`把「${原}」并入「海客甲」`, false)).toBe(`把「${原}」并入「海客甲」`);
  });
});
