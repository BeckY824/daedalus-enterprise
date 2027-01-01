/**
 * 客户列表「更多筛选」里要查库的五项：邮箱、微信、联系电话、地址、官网（1216A-82、T-0171）。
 * 口径 = 列上显示的样子（query.ts 成客户行 / customer-v2 拼地址）：列上是「—」就是无，横线占位、旧占位词算没填（empty-value.ts 是空值）。
 *  - 联系人取「排第一的」：没删的联系人里主联系人优先、再按建的先后、再按编号（同 primary-contact-phone.ts 主联系人号码选）；
 *  - 邮箱、微信：排第一的联系人名下第一个非空的号，没有退回外贸档案那一格（同列上「主联系人联系方式 || 档案」）；
 *  - 联系电话：排第一的联系人的主表电话格，没有取他号码几行里第一个号码类（手机、座机、WhatsApp、传真）；
 *  - 地址：国内 = 省 市 区，国外 = 国家 市（国内别名的国家单写一个国家，列上是空）。
 *  - 官网：列上给得出网址（customer-extra.ts 官网网址）才算有，「-」和格式不对的算无。
 * 做法（1216A-93、T-0171 提速）：条件整段写成 Prisma 对客户行的关系条件（近似：任一没删的联系人名下有号 / 档案有值 / 地址格有字），走索引、与翻页和计数同一句出；
 * 近似与列口径只在少数行上不同，这些「近似算有、列上是无」的例外客户另用一句 SQL 算出名单：只从「号挂在不是排第一的联系人身上」的行、
 * 横线 / 空白 / 旧占位词的行出发，不把所有多位联系人的客户都查一遍（那样名单为空也要花一百多毫秒）。
 * 有 = 近似 且 不在例外名单；无 = 不近似 或 在例外名单。翻页、计数、导出、批量共用同一份条件。不加冗余列。
 * 本文件只在服务端用（连库）；条目名单在 extra-filters.ts。
 */
import { prisma } from "@/lib/prisma";
import { 客户id集合 } from "@/lib/biz-core/search-keyword";
import type { Prisma } from "@/generated/prisma";
import { 分片 } from "@/lib/sql-chunk";
import { 旧占位词 } from "@/lib/empty-value";
import { 官网网址 } from "@/lib/customer-extra";
import type { 查库的项 } from "@/lib/enterprise/customer-extra-filters";

/** JS trim 会去掉的空白（SQLite 的 trim 默认只去空格） */
// 写成字面量（char() 每行都要重算）
const 空白 = `'${[" ", "\t", "\n", "\v", "\f", "\r", "\u00a0", "\u3000", "\ufeff"].join("")}'`;
const 横线们 = `'-－—–―‐‑‒⁃'`;
/** 单个值「没填」：同 lib/empty-value.ts 是空值（null、空白、只有横线、旧占位词） */
const 没填 = (x: string) => `(${x} IS NULL OR trim(trim(${x}, ${空白}), ${横线们}) = '' OR trim(${x}, ${空白}) IN (${旧占位词.map((词) => `'${词}'`).join(", ")}))`;
/** 没填的值头一个字必是空白、横线或占位词的头一个字：先比这一个字（便宜），对得上的才整串修剪，几万行里只剩几行要修 */
const 头字码 = [...new Set([...空白.slice(1, -1), ...横线们.slice(1, -1), ...旧占位词.map((词) => [...词][0])].map((x) => x.codePointAt(0)))].join(", ");
const 有字却没填 = (x: string) => `(unicode(${x}) IN (${头字码}) AND ${没填(x)})`;
const 非空白 = (x: string) => `COALESCE(trim(${x}, ${空白}), '') <> ''`;

const 联系人没删 = `k."deletedAt" IS NULL`;
/** 某位客户排第一的联系人编号：主优先、再按建的先后、再按编号（同 primary-contact-phone.ts 主联系人号码选） */
const 第一联系人 = `(SELECT k.id FROM "Contact" k WHERE k."customerId" = c.id AND ${联系人没删} ORDER BY k."isPrimary" DESC, k."createdAt" ASC, k.id ASC LIMIT 1)`;
// +m.kind：不许走种类索引。统计信息缺着或过时（分析时还没有这一类号）SQLite 会挑种类打头的索引，每位联系人都把整类号码读一遍，8.6 万客户一句能到十几秒
/** 号码几行里按建的先后第一个非空的（同 主联系人号码选 的 contactMethods 顺序）；联系人编号写成 fid 列 */
const 第一个方式 = (种类们: string) => `(SELECT trim(m.value, ${空白}) FROM "ContactMethod" m WHERE m."contactId" = t.fid AND +m.kind IN (${种类们}) AND ${非空白("m.value")} ORDER BY m."createdAt" ASC, m.id ASC LIMIT 1)`;
/** 联系人 k 前面还排着别人（同 第一联系人 的先后）= 他不是排第一的，他的号列上不显示。先用客户号索引圈出有两位以上联系人的客户（只读索引），再逐位比先后 */
const 前面有人 = `k."customerId" IN (SELECT "customerId" FROM "Contact" GROUP BY "customerId" HAVING COUNT(*) > 1) AND EXISTS (SELECT 1 FROM "Contact" o WHERE o."customerId" = k."customerId" AND o.id <> k.id AND o."deletedAt" IS NULL AND (o."isPrimary" > k."isPrimary" OR (o."isPrimary" = k."isPrimary" AND (o."createdAt" < k."createdAt" OR (o."createdAt" = k."createdAt" AND o.id < k.id)))))`;
const 名下有号 = (种类们: string) => `EXISTS (SELECT 1 FROM "ContactMethod" m WHERE m."contactId" = k.id AND +m.kind IN (${种类们}) AND m.value <> '')`;
/** 例外候选（近似都算有）= 这类号挂在不是排第一的联系人身上的 ∪ 号上有横线 / 空白 / 旧占位词的 ∪ 档案那一格同样的。别的客户：号都在第一位身上且是正常值，两边必同 */
const 非首位有号 = (种类们: string) => `SELECT k."customerId" AS id FROM "Contact" k WHERE ${联系人没删} AND ${前面有人} AND ${名下有号(种类们)}`;
/** 联系电话两处都算：主表电话格、号码几行 */
const 非首位有电话 = (种类们: string) => `SELECT k."customerId" AS id FROM "Contact" k WHERE ${联系人没删} AND ${前面有人} AND (k.phone <> '' OR ${名下有号(种类们)})`;
// NOT INDEXED + CROSS JOIN = 把号码行顺着读一遍、挑出怪值再查联系人；走种类索引要一行行跳着回表，7 万行时慢好几倍
const 怪号 = (种类们: string) => `SELECT k."customerId" AS id FROM "ContactMethod" m NOT INDEXED CROSS JOIN "Contact" k ON k.id = m."contactId" WHERE m.kind IN (${种类们}) AND ${有字却没填("m.value")} AND ${联系人没删}`;

/** 近似条件（Prisma；列上可能是 NULL 的都先写 IS NOT NULL，「无」取反时不被三值逻辑吞掉）：没删的联系人名下有一行这类号 / 档案有值 */
const 方式近似 = (种类: "email" | "wechat"): Prisma.CustomerWhereInput => ({ contacts: { some: { deletedAt: null, contactMethods: { some: { kind: 种类, value: { not: "" } } } } } });
const 档案近似 = (字段: "email" | "wechat" | "website"): Prisma.CustomerWhereInput => ({ extra: { is: { AND: [{ [字段]: { not: null } }, { [字段]: { not: "" } }] } } });

/** 国内的叫法（同 customer-v2 是国内：别名表 + 繁体 / 全称 / 英文全称，空白折成一个、不分大小写） */
const 国家折 = `lower(trim(replace(replace(replace(replace(replace(addrCountry, char(9), ' '), char(160), ' '), '  ', ' '), '  ', ' '), '  ', ' '), ${空白}))`;
const 国内们 = ["中国", "中国大陆", "china", "cn", "prc", "中國", "中國大陸", "中国大陆地区", "中華人民共和國", "中华人民共和国", "大陆", "大陸",
  "people's republic of china", "peoples republic of china", "the people's republic of china", "the peoples republic of china", "mainland china"];
const 三格们 = ["addrProvince", "addrCity", "addrDistrict"] as const;

/** 候选（一段 JSON 编号）里按列口径是空的：只对候选客户查第一联系人，v 里用 t.id（客户）、t.fid（第一联系人） */
const 列上空的 = (v: string) => `SELECT t.id FROM (SELECT c.id AS id, ${第一联系人} AS fid FROM "Customer" c WHERE c."deletedAt" IS NULL AND c.id IN (SELECT value FROM json_each(?))) t WHERE ${没填(v)}`;

type 编号行 = { id: string };
const 查编号 = async (sql: string, ...参数: string[]) => (await prisma.$queryRawUnsafe<编号行[]>(sql, ...参数)).map((r) => r.id);
/** 几句候选一起查（企业版读走只读通道，能并着跑），再在候选里按列口径核 */
const 核候选 = (候选们: string[], v: string) => async (): Promise<string[]> => {
  const 候选 = [...new Set((await Promise.all(候选们.map((sql) => 查编号(sql)))).flat())];
  return 候选.length ? 查编号(列上空的(v), JSON.stringify(候选)) : [];
};

/** 每项：近似条件（Prisma）+ 怎么取例外客户（近似算有、列口径是无） */
function 取做法(项: 查库的项): { 近似: Prisma.CustomerWhereInput; 取例外: () => Promise<string[]> } {
  switch (项) {
    case "email":
    case "wechat": {
      const 种 = `'${项}'`;
      const 近似: Prisma.CustomerWhereInput = { OR: [方式近似(项), 档案近似(项)] };
      const v = `COALESCE(${第一个方式(种)}, (SELECT e."${项}" FROM "CustomerExtra" e WHERE e."customerId" = t.id))`;
      return { 近似, 取例外: 核候选([非首位有号(种), 怪号(种), `SELECT "customerId" AS id FROM "CustomerExtra" WHERE ${有字却没填(`"${项}"`)}`], v) };
    }
    case "phone": {
      const 种 = `'phone', 'landline', 'whatsapp', 'fax'`;
      const 近似: Prisma.CustomerWhereInput = { contacts: { some: { deletedAt: null, OR: [{ phone: { not: "" } }, { contactMethods: { some: { kind: { in: ["phone", "landline", "whatsapp", "fax"] }, value: { not: "" } } } }] } } };
      const v = `COALESCE(NULLIF(trim((SELECT k.phone FROM "Contact" k WHERE k.id = t.fid), ${空白}), ''), ${第一个方式(种)})`;
      return { 近似, 取例外: 核候选([非首位有电话(种), 怪号(种), `SELECT "customerId" AS id FROM "Contact" WHERE "deletedAt" IS NULL AND ${有字却没填("phone")}`], v) };
    }
    case "website":
      // 认网址的规矩不在 SQL 里另写一份：有字的取出来，逐个过列上那个函数
      return { 近似: 档案近似("website"), 取例外: async () =>
        (await prisma.$queryRawUnsafe<{ id: string; website: string }[]>(`SELECT "customerId" AS id, website FROM "CustomerExtra" WHERE website <> ''`)).filter((r) => !官网网址(r.website)).map((r) => r.id) };
    case "address": {
      // 省、市、区任一有字 = 有；只有国家：国内别名列上不显示（算无），别的国家列上显示国家（算有）
      const 近似: Prisma.CustomerWhereInput = { OR: [...三格们.map((x) => ({ AND: [{ [x]: { not: null } }, { [x]: { not: "" } }] })), { AND: [{ addrCountry: { not: null } }, { addrCountry: { not: "" } }, ...国内们.map((x) => ({ addrCountry: { not: x } }))] }] };
      const 近 = `(${三格们.map((x) => `(c."${x}" IS NOT NULL AND c."${x}" <> '')`).join(" OR ")} OR (c."addrCountry" IS NOT NULL AND c."addrCountry" <> '' AND c."addrCountry" NOT IN (${国内们.map(() => "?").join(", ")})))`;
      const 三格有字 = 三格们.map((x) => 非空白(`c."${x}"`)).join(" OR ");
      const 只国家 = `(${非空白('c."addrCountry"')} AND ${国家折.replace(/addrCountry/g, 'c."addrCountry"')} NOT IN (${国内们.map(() => "?").join(", ")}))`;
      return { 近似, 取例外: () => 查编号(`SELECT c.id FROM "Customer" c WHERE c."deletedAt" IS NULL AND ${近} AND NOT (${三格有字} OR ${只国家})`, ...国内们, ...国内们) };
    }
  }
}

/** 「有」或「无」写成一句 Prisma 条件：近似条件（走索引、与翻页计数同一句出）再扣掉例外名单 */
export async function 取编号条件(项: 查库的项, 有: boolean): Promise<Prisma.CustomerWhereInput> {
  const { 近似, 取例外 } = 取做法(项);
  const 例外 = await 取例外();
  // 名单每 500 个一段：在「无」里走肯定条件，在「有」里写成几段 notIn，不把长名单整个套进否定里（同 lib/sql-chunk.ts 的先例）
  if (!有) return 例外.length ? { OR: [{ NOT: 近似 }, 客户id集合(例外)] } : { NOT: 近似 };
  const 且: Prisma.CustomerWhereInput[] = [近似];
  for (const 段 of 分片(例外)) 且.push({ id: { notIn: 段 } });
  return { AND: 且 };
}
