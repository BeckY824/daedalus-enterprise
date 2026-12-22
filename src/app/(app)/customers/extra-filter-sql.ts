/**
 * 客户列表「更多筛选」里要查库的四项：邮箱、微信、联系电话、地址（1216A-82）。
 * 口径 = 列上显示的样子（query.ts 成客户行 / customer-v2 拼地址）：列上是「—」就是无，横线占位、旧占位词算没填（empty-value.ts 是空值）。
 *  - 联系人取「排第一的」：没删的联系人里主联系人优先、再按建的先后、再按编号（同 primary-contact-phone.ts 主联系人号码选）；
 *  - 邮箱、微信：排第一的联系人名下第一个非空的号，没有退回外贸档案那一格（同列上「主联系人联系方式 || 档案」）；
 *  - 联系电话：排第一的联系人的主表电话格，没有取他号码几行里第一个号码类（手机、座机、WhatsApp、传真）；
 *  - 地址：国内 = 省 市 区，国外 = 国家 市（国内别名的国家单写一个国家，列上是空）。
 * 做法（1216A-93 提速）：条件整段写成 Prisma 对客户行的关系条件（近似：任一没删的联系人名下有号 / 档案有值 / 地址格有字），走索引、与翻页和计数同一句出；
 * 近似与列口径只在少数行上不同（多位联系人、横线占位、空白、国内别名写法），这些「近似算有、列上是无」的例外客户另用一句 SQL 只在候选客户上按列口径算出名单，
 * 有 = 近似 且 不在例外名单；无 = 相反。翻页、计数、导出、批量共用同一份条件。不加冗余列。
 * 本文件只在服务端用（连库）；条目名单在 extra-filters.ts。
 */
import { prisma } from "@/lib/prisma";
import { 客户id集合 } from "@/lib/search-keyword";
import type { Prisma } from "@/generated/prisma";
import { 旧占位词 } from "@/lib/empty-value";
import type { 查库的项 } from "./extra-filters";

/** JS trim 会去掉的空白（SQLite 的 trim 默认只去空格） */
// 写成字面量（char() 每行都要重算）
const 空白 = `'${[" ", "\t", "\n", "\v", "\f", "\r", "\u00a0", "\u3000", "\ufeff"].join("")}'`;
const 横线们 = `'-－—–―‐‑‒⁃'`;
/** 单个值「没填」：同 lib/empty-value.ts 是空值（null、空白、只有横线、旧占位词） */
const 没填 = (x: string) => `(${x} IS NULL OR trim(trim(${x}, ${空白}), ${横线们}) = '' OR trim(${x}, ${空白}) IN (${旧占位词.map((词) => `'${词}'`).join(", ")}))`;
const 非空白 = (x: string) => `COALESCE(trim(${x}, ${空白}), '') <> ''`;

const 联系人没删 = `k."deletedAt" IS NULL`;
/** 某位客户排第一的联系人编号：主优先、再按建的先后、再按编号（同 primary-contact-phone.ts 主联系人号码选） */
const 第一联系人 = `(SELECT k.id FROM "Contact" k WHERE k."customerId" = c.id AND ${联系人没删} ORDER BY k."isPrimary" DESC, k."createdAt" ASC, k.id ASC LIMIT 1)`;
/** 号码几行里按建的先后第一个非空的（同 主联系人号码选 的 contactMethods 顺序）；联系人编号写成 fid 列 */
const 第一个方式 = (种类们: string) => `(SELECT trim(m.value, ${空白}) FROM "ContactMethod" m WHERE m."contactId" = t.fid AND m.kind IN (${种类们}) AND ${非空白("m.value")} ORDER BY m."createdAt" ASC, m.id ASC LIMIT 1)`;
/** 候选：近似和列口径可能不同的客户 = 有两位以上没删的联系人 ∪ 号上有横线 / 空白 / 旧占位词的 ∪ 档案那一格有横线 / 空白 / 旧占位词的（别的客户两边必同） */
const 多位联系人 = `SELECT "customerId" AS id FROM "Contact" WHERE "deletedAt" IS NULL GROUP BY "customerId" HAVING COUNT(*) > 1`;
const 怪号 = (种类们: string) => `SELECT k."customerId" AS id FROM "ContactMethod" m JOIN "Contact" k ON k.id = m."contactId" WHERE m.kind IN (${种类们}) AND m.value <> '' AND ${联系人没删} AND ${没填("m.value")}`;

/** 近似条件（Prisma；列上可能是 NULL 的都先写 IS NOT NULL，「无」取反时不被三值逻辑吞掉）与它在 SQL 里的同一句话：没删的联系人名下有一行这类号 / 档案有值 */
const 方式近似 = (种类们: string[]): Prisma.CustomerWhereInput => ({ contacts: { some: { deletedAt: null, contactMethods: { some: { kind: { in: 种类们 }, value: { not: "" } } } } } });
const 方式近似SQL = (种类们: string) => `EXISTS (SELECT 1 FROM "Contact" k WHERE k."customerId" = c.id AND ${联系人没删} AND EXISTS (SELECT 1 FROM "ContactMethod" m WHERE m."contactId" = k.id AND m.kind IN (${种类们}) AND m.value <> ''))`;
const 档案近似 = (字段: "email" | "wechat"): Prisma.CustomerWhereInput => ({ extra: { is: { AND: [{ [字段]: { not: null } }, { [字段]: { not: "" } }] } } });
const 档案近似SQL = (字段: string) => `EXISTS (SELECT 1 FROM "CustomerExtra" e WHERE e."customerId" = c.id AND e."${字段}" IS NOT NULL AND e."${字段}" <> '')`;

/** 国内的叫法（同 customer-v2 是国内：别名表 + 繁体 / 全称 / 英文全称，空白折成一个、不分大小写） */
const 国家折 = `lower(trim(replace(replace(replace(replace(replace(addrCountry, char(9), ' '), char(160), ' '), '  ', ' '), '  ', ' '), '  ', ' '), ${空白}))`;
const 国内们 = ["中国", "中国大陆", "china", "cn", "prc", "中國", "中國大陸", "中国大陆地区", "中華人民共和國", "中华人民共和国", "大陆", "大陸",
  "people's republic of china", "peoples republic of china", "the people's republic of china", "the peoples republic of china", "mainland china"];
const 三格们 = ["addrProvince", "addrCity", "addrDistrict"] as const;

/** 每项：近似条件（Prisma）+ 例外客户（近似算有、列口径是无）的 SQL 与参数 */
function 取做法(项: 查库的项): { 近似: Prisma.CustomerWhereInput; 例外sql: string; 参数: string[] } {
  switch (项) {
    case "email":
    case "wechat": {
      const 种 = `'${项}'`;
      const 近似: Prisma.CustomerWhereInput = { OR: [方式近似([项]), 档案近似(项)] };
      const v = `COALESCE(${第一个方式(种)}, (SELECT e."${项}" FROM "CustomerExtra" e WHERE e."customerId" = t.id))`;
      const 候选 = `${多位联系人} UNION ${怪号(种)} UNION SELECT "customerId" FROM "CustomerExtra" WHERE "${项}" <> '' AND ${没填(`"${项}"`)}`;
      return { 近似, 参数: [], 例外sql: `SELECT t.id FROM (SELECT c.id AS id, ${第一联系人} AS fid FROM "Customer" c WHERE c."deletedAt" IS NULL AND c.id IN (${候选})) t JOIN "Customer" c ON c.id = t.id WHERE (${方式近似SQL(种)} OR ${档案近似SQL(项)}) AND ${没填(v)}` };
    }
    case "phone": {
      const 种 = `'phone', 'landline', 'whatsapp', 'fax'`;
      const 近似: Prisma.CustomerWhereInput = { contacts: { some: { deletedAt: null, OR: [{ phone: { not: "" } }, { contactMethods: { some: { kind: { in: ["phone", "landline", "whatsapp", "fax"] }, value: { not: "" } } } }] } } };
      const v = `COALESCE(NULLIF(trim((SELECT k.phone FROM "Contact" k WHERE k.id = t.fid), ${空白}), ''), ${第一个方式(种)})`;
      const 候选 = `${多位联系人} UNION SELECT "customerId" FROM "Contact" WHERE "deletedAt" IS NULL AND phone <> '' AND ${没填('phone')} UNION ${怪号(种)}`;
      const 近 = `EXISTS (SELECT 1 FROM "Contact" k WHERE k."customerId" = c.id AND ${联系人没删} AND ((k.phone IS NOT NULL AND k.phone <> '') OR EXISTS (SELECT 1 FROM "ContactMethod" m WHERE m."contactId" = k.id AND m.kind IN (${种}) AND m.value <> '')))`;
      return { 近似, 参数: [], 例外sql: `SELECT t.id FROM (SELECT c.id AS id, ${第一联系人} AS fid FROM "Customer" c WHERE c."deletedAt" IS NULL AND c.id IN (${候选})) t JOIN "Customer" c ON c.id = t.id WHERE ${近} AND ${没填(v)}` };
    }
    case "address": {
      // 省、市、区任一有字 = 有；只有国家：国内别名列上不显示（算无），别的国家列上显示国家（算有）
      const 近似: Prisma.CustomerWhereInput = { OR: [...三格们.map((x) => ({ AND: [{ [x]: { not: null } }, { [x]: { not: "" } }] })), { AND: [{ addrCountry: { not: null } }, { addrCountry: { not: "" } }, { addrCountry: { notIn: 国内们 } }] }] };
      const 近 = `(${三格们.map((x) => `(c."${x}" IS NOT NULL AND c."${x}" <> '')`).join(" OR ")} OR (c."addrCountry" IS NOT NULL AND c."addrCountry" <> '' AND c."addrCountry" NOT IN (${国内们.map(() => "?").join(", ")})))`;
      const 三格有字 = 三格们.map((x) => 非空白(`c."${x}"`)).join(" OR ");
      const 只国家 = `(${非空白('c."addrCountry"')} AND ${国家折.replace(/addrCountry/g, 'c."addrCountry"')} NOT IN (${国内们.map(() => "?").join(", ")}))`;
      return { 近似, 参数: [...国内们, ...国内们], 例外sql: `SELECT c.id FROM "Customer" c WHERE c."deletedAt" IS NULL AND ${近} AND NOT (${三格有字} OR ${只国家})` };
    }
  }
}

/** 「有」或「无」写成一句 Prisma 条件：近似条件（走索引、与翻页计数同一句出）再扣掉例外名单 */
export async function 取编号条件(项: 查库的项, 有: boolean): Promise<Prisma.CustomerWhereInput> {
  const { 近似, 例外sql, 参数 } = 取做法(项);
  const 例外 = (await prisma.$queryRawUnsafe<{ id: string }[]>(例外sql, ...参数)).map((r) => r.id);
  const 有条件: Prisma.CustomerWhereInput = { AND: [近似, { NOT: 客户id集合(例外) }] };
  return 有 ? 有条件 : { NOT: 有条件 };
}
