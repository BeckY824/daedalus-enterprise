/**
 * 客户关键词搜索：子表的 EXISTS 改成不相关的 IN 子查询（2026-10-26）。订单表 2026-10-29 删了（迁移 066），剩扩展资料、联系人两张。
 * 对拍：同一个关键词，抓下新写法真发出去的 SQL 和参数，把三段子查询换回原来的 EXISTS 原文、参数原样再跑一遍，
 * 两边命中的客户 id 逐个一致。数据里每张子表都有命中、有不命中、有一位客户多条联系人、有完全没有子表行的客户。
 */
import "./helpers/ent-off"; // 照没开企业版写的
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { defaultClient as db, prisma } from "@/lib/prisma";
import { resetDb } from "./reset";
import { 客户关键词条件, 设三字索引, 拆搜索词 } from "@/lib/biz-core/search-keyword";

/*
  公海客户号码只认整号（2026-12-01）后，扩展资料、联系人两张子表的那句拆成了几句（不在公海：片段 / 在公海：整号），
  每句仍是 c.id IN (SELECT x."customerId" FROM "表" x WHERE …)。对拍时把每一句的开头换回 EXISTS（相关写法），其余原样；
  这批数据里没有公海客户，新旧两种写法命中应一致
*/
const 子表句开头 = /c\.id IN \(SELECT (e|t)\."customerId" FROM "(CustomerExtra|Contact)" \1 WHERE /g;

let owner = "";
beforeAll(async () => {
  // 这里对拍的是 GLOB 那条老路的 IN / EXISTS；三字索引那条路另有 search-trigram.test.ts 拿老路对拍
  设三字索引(false);
  await resetDb();
  owner = (await db.user.create({ data: { email: "kw-in@qa.local", name: "QA", password: "qa", role: "ADMIN" } })).id;
  const 国家 = ["美国", "德国", "日本", null];
  await db.customer.createMany({
    data: Array.from({ length: 60 }, (_, i) => ({
      id: `kw-${String(i).padStart(2, "0")}`,
      name: i % 7 === 0 ? `Acme Trading ${i}` : `客户${i}`,
      phone: i % 5 === 0 ? "" : `1381234${String(i).padStart(4, "0")}`,
      school: i % 4 === 0 ? `华东大学${i}` : null,
      remark: i % 9 === 0 ? "关注价格 100%[A]*?" : null,
      salesOwnerId: owner,
    })),
  });
  // 扩展资料：前 40 位有，后 20 位没有
  await db.customerExtra.createMany({
    data: Array.from({ length: 40 }, (_, i) => ({
      customerId: `kw-${String(i).padStart(2, "0")}`,
      country: 国家[i % 4],
      whatsapp: i % 3 === 0 ? `+44 7700 9${String(i).padStart(5, "0")}` : null,
      email: i % 2 === 0 ? `buyer${i}@acme-mail.com` : null,
      wechat: i % 6 === 0 ? `wx_buyer${i}` : null,
      website: i % 5 === 0 ? `www.shop${i}.co.uk` : null,
      alibabaId: i % 8 === 0 ? `ALI-${i}` : null,
    })),
  });
  // 联系人：偶数位客户 1–3 条，奇数位没有
  const 联系人 = [];
  for (let i = 0; i < 60; i += 2) for (let j = 0; j <= i % 3; j++) {
    联系人.push({
      customerId: `kw-${String(i).padStart(2, "0")}`,
      name: j === 0 ? `采购经理${i}` : `Assistant ${i}-${j}`,
      phone: j === 1 ? `1399876${String(i).padStart(4, "0")}` : null,
      email: j === 2 ? `asst${i}@acme-mail.com` : null,
      wechat: j === 0 && i % 4 === 0 ? `wx_contact${i}` : null,
      isPrimary: j === 0,
    });
  }
  await db.contact.createMany({ data: 联系人 });
  // 一部分客户在公海（每 3 位一个）：池内 / 池外两路都要有命中
  await db.customerPool.createMany({ data: Array.from({ length: 20 }, (_, i) => ({ customerId: `kw-${String(i * 3).padStart(2, "0")}`, reason: "手动", at: new Date(Date.UTC(2026, 9, 1)) })) });
});
afterAll(async () => { 设三字索引(undefined); await db.$disconnect(); });

/** 新写法命中的 id，和把同一条 SQL 换回 EXISTS 后命中的 id */
async function 两边(k: string) {
  const spy = vi.spyOn(prisma, "$queryRawUnsafe");
  try {
    const where = await 客户关键词条件(k);
    const 新 = (await db.customer.findMany({ where, select: { id: true }, orderBy: { id: "asc" } })).map((r) => r.id);
    expect(spy).toHaveBeenCalledTimes(1);
    const [sql, ...values] = spy.mock.calls[0] as [string, ...unknown[]];
    const 句数 = [...sql.matchAll(子表句开头)].length;
    // 关键词拆成几个词（2F）就有几段，每段都有这些子表句
    expect(句数).toBeGreaterThanOrEqual(拆搜索词(k).length * 2);
    // 逐句换：开头换成相关的 EXISTS，条件整体加括号（原来 IN 子查询里可能是几个 OR）
    let 旧sql = "";
    let 位 = 0;
    for (const m of sql.matchAll(子表句开头)) {
      const 始 = m.index!, 条件始 = 始 + m[0].length;
      let 深 = 1, i = 条件始;
      for (; i < sql.length && 深 > 0; i++) { if (sql[i] === "(") 深++; else if (sql[i] === ")") 深--; }
      const 条件 = sql.slice(条件始, i - 1); // 不含收尾的 )
      旧sql += sql.slice(位, 始) + `EXISTS (SELECT 1 FROM "${m[2]}" ${m[1]} WHERE ${m[1]}."customerId"=c.id AND (${条件}))`;
      位 = i;
    }
    旧sql += sql.slice(位);
    const 旧 = (await db.$queryRawUnsafe<{ id: string }[]>(旧sql, ...values)).map((r) => r.id).sort();
    // 公海判断：相关的 [NOT] EXISTS（新）和原来的 x [NOT] IN (SELECT customerId FROM CustomerPool) 命中同一批
    const 池旧sql = sql.replace(/(NOT )?EXISTS \(SELECT 1 FROM "CustomerPool" pp WHERE pp\."customerId" = (\w+\.(?:"\w+"|\w+))\)/g, (_m, 非, id) => `${id} ${非 ? "NOT IN" : "IN"} (SELECT "customerId" FROM "CustomerPool")`);
    expect(池旧sql).not.toBe(sql);
    const 池旧 = (await db.$queryRawUnsafe<{ id: string }[]>(池旧sql, ...values)).map((r) => r.id).sort();
    return { 新, 旧, 池旧 };
  } finally { spy.mockRestore(); }
}

const 关键词 = [
  // 客户本表
  "客户1", "acme", "ACME TRADING", "华东大学", "100%[A]*?", "1381234",
  // 扩展资料各列
  "美国", "德国", "acme-mail", "buyer12@", "wx_buyer", "www.shop10.co.uk", "https://www.shop15.co.uk/contact", "ali-", "+44 7700", "7700 900003",
  // 联系人各列
  "采购经理", "assistant", "1399876", "139 9876 0002", "asst", "wx_contact",
  // 多处同时命中、谁也不命中
  "buyer", "2", "0", "没有这个人",
];

it.each(关键词)("「%s」：IN 子查询和原来的 EXISTS 命中同一批客户", async (k) => {
  const { 新, 旧, 池旧 } = await 两边(k);
  expect(新).toEqual(旧);
  expect(新).toEqual(池旧);
});

it("对拍不是空对空：子表各自真有命中，且有只靠子表才命中的客户", async () => {
  const 只看子表 = async (k: string) => (await 两边(k)).新;
  expect((await 只看子表("美国")).length).toBeGreaterThan(0);
  expect((await 只看子表("采购经理")).length).toBe(30);
  expect(await 只看子表("没有这个人")).toEqual([]);
});
