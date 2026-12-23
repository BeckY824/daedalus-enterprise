import { 按市管仅, 池内SQL, 池外SQL } from "./search-pool-sql";
import { 分片 } from "@/lib/sql-chunk";
import { 并入id们, 排除id们, type 公海名例外 } from "@/lib/pool-name-exception";
/**
 * 列表页搜索框的关键词怎么用（2026-10-04 J-008）。
 *
 * 原来关键词原样丢给 Prisma 的 contains，三处对不上人的直觉：
 * 1. 不 trim：从微信里复制来的「张三 」带个空格，一个都搜不到，人以为客户不在，转头再建一份——造出重复档案；
 * 2. 号码带空格：人照名片念着敲「138 0000」，库里存的是规整过的「13800001111」（lib/phone.ts），对不上；
 * 3. SQLite 的 LIKE 里 % 和 _ 是通配符，Prisma 不转义：搜「100%」把「100分客户」也搜出来，搜「a_b」连「axb」也算。
 */
import { 企业版 } from "./enterprise/switch";
import { 号键SQL } from "./phone-dedupe";
import { prisma } from "./prisma";
import type { Prisma } from "@/generated/prisma";
import { 看成客户编号 } from "./customer-no";
import { 搜索词, 拆搜索词, 号码片段, 整号键们, 网址域名 } from "./search-terms";
import { WA用户名种类 } from "./enterprise/wa-username";
import { 名字数字串, 名整号SQL, 是号码名SQL } from "./pool-phone-mask";

// 纯文本那几样挪到了 search-terms.ts（23D：统一公海的 筛排 在浏览器里也要拆词），这里原样再导出，老的 import 不用改
export { 搜索词, 规整搜索词, 拆搜索词, 最多几个词, 号码片段, 整号键们, 网址域名, 含词, 全半角写法 } from "./search-terms";

// SQLite GLOB 按Unicode码点匹配，但不折叠大小写。字符组补齐单码点大小写等价类；
// 不把ß改成SS等多字符展开，不改变原文，也不要求旧库重新写入搜索索引。
let 大小写组: Map<string, Set<string>> | undefined;
function 大小写等价组() {
  if (大小写组) return 大小写组;
  const groups = new Map<string, Set<string>>();
  const connect = (a: string, b: string) => {
    if (a === b || [...b].length !== 1) return;
    const left = groups.get(a) ?? new Set([a]);
    const right = groups.get(b) ?? new Set([b]);
    for (const c of right) left.add(c);
    for (const c of left) groups.set(c, left);
  };
  for (let n = 0; n <= 0x10ffff; n++) {
    const c = String.fromCodePoint(n);
    connect(c, c.toLowerCase()); connect(c, c.toUpperCase());
  }
  大小写组 = groups;
  return groups;
}

/** ASCII 字母 → 它的全角写法（ａ-ｚ、Ａ-Ｚ） */
const 全角了 = (c: string) => String.fromCharCode(c.charCodeAt(0) + 0xfee0);

/**
 * 认全角字母 = 字母那一组再带上全角写法（客户搜索 2F：输入已转半角，库里的「ＡＢＣ」也要中）。
 * 只动字母：字母本来就有大小写组、从不走三字索引，多几个字不改走哪条路；数字、标点照旧原样比（数字要走三字索引）
 */
export function 包含模式(k: string, 认全角字母 = false): string {
  const groups = 大小写等价组();
  return "*" + [...k].map(c => {
    const variants = groups.get(c);
    if (variants && 认全角字母 && /^[A-Za-z]$/.test(c)) return `[${[...variants].join("")}${[...variants].filter((v) => /^[A-Za-z]$/.test(v)).map(全角了).join("")}]`;
    if (variants) return `[${[...variants].join("")}]`;
    return c === "[" ? "[[]" : c === "]" ? "[]]" : c === "*" ? "[*]" : c === "?" ? "[?]" : c;
  }).join("") + "*";
}

/* ---------------- 三字索引（迁移 141，2026-11-14） ----------------
  8.6 万客户的库，原来每次搜索都对客户表、扩展资料表整表 GLOB '*词*'（号码搜索单句 60+ ms，名字 35 ms，是 SQL 耗时第 1 名）。
  迁移 141 建了两张 FTS5 trigram 表（区分大小写），各列原样存一份，外加号键：CustomerSearch（客户本表那几列）、CustomerExtraSearch（扩展资料那几列）。
  trigram 的短语查询 "abc…" = 同一列里连续出现这一串，和 GLOB '*abc…*' 是同一个意思，但走索引。只在结果一定一样时才换过去：
    - 词（以及拿去比电话、官网的那一串）每串至少 3 个字：trigram 比不了 1、2 个字（两个字的中文名照旧整表 GLOB）；
    - 每个字都没有大小写变体（汉字、数字、标点这类）：GLOB 那边是按 包含模式 的大小写等价类比的，区分大小写的索引替不了；
    - 字符串是合法的 Unicode（没有落单的代理项）。
  其余照旧走 GLOB。联系人、联系人号码子表两句不在索引里，原样不动。索引表不在（没跑迁移的库）也照旧走 GLOB
*/

/* ---------------- 简称、客户编号（11-17 客户抬头 PR-0） ----------------
  简称（Customer.shortName）原来不在任何搜索里：三字索引（141）建表时没带这一列，FTS5 表也加不了列。
  不另建一张 FTS 表（那要再登记一条迁移例外、再挂一组触发器、每次启动回填），改用迁移 145 的部分索引：只收有简称的行。
  简称几乎都空（正式库 11-17：8.6 万位里 0 位有值），按这条索引逐个 GLOB 只扫有简称的那几位，两个字的简称也一样走它；
  比法和名字那几列一样（包含模式：包含即中、单个字符大小写等价、通配符转义）。全称就是 name，原来就在搜。
  客户编号（NO. + 5 位，迁移 146 的 customerNo）：关键词像编号时按唯一索引精确比（客户编号SQL），不进三字索引。
*/

/**
 * 简称按迁移 145 的部分索引扫。号码型名字在公海里只认整号，所以包含那一半先排除号码型；
 * 整号那一半由调用方另接（带分隔的整号对不上这句 GLOB）。
 */
const 简称包含SQL = () => `c.rowid IN (SELECT x.rowid FROM "Customer" x WHERE x."shortName" IS NOT NULL AND x."shortName" GLOB ? AND (${池外SQL("x.id")} OR NOT ${是号码名SQL('x."shortName"')}))`;

/** 客户编号精确比的那一段（客户表别名 c，走 Customer_customerNo_key 唯一索引）；关键词不像编号返回 null（不比） */
export function 客户编号SQL(k: string): { sql: string; values: string[] } | null {
  const n = 看成客户编号(k);
  return n === null ? null : { sql: `c."customerNo" = CAST(? AS INTEGER)`, values: [String(n)] };
}

/** 两张索引表都在。在了就记住（表只加不删）；不在每次再看一眼，迁移跑完不用重启就用上。托管版各库不同，不记 */
let 三字索引在过 = false;
/** 用例用：强制走 / 不走三字索引（undefined = 按库里有没有） */
let 三字索引强制: boolean | undefined;
export function 设三字索引(v: boolean | undefined) { 三字索引强制 = v; }

async function 三字索引可用(): Promise<boolean> {
  if (三字索引强制 !== undefined) return 三字索引强制;
  if (三字索引在过) return true;
  const rows = await prisma.$queryRawUnsafe<{ n: number | bigint }[]>(
    `SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('CustomerSearch', 'CustomerExtraSearch')`,
  );
  const 在 = Number(rows[0]?.n ?? 0) === 2;
  if (在 && process.env.MULTI_TENANT !== "1") 三字索引在过 = true;
  return 在;
}

/** 这一串能交给三字索引：≥3 个字、没有一个字有大小写变体、合法 Unicode */
export function 三字可比(s: string): boolean {
  const 字 = [...s];
  if (字.length < 3 || !s.isWellFormed()) return false;
  const groups = 大小写等价组();
  return 字.every((c) => !groups.has(c));
}

/** 别的字小写后会变出来的字（「İ」小写是 i + U+0307 这类）。名键必含字 排掉它们 */
let 小写产物: Set<string> | undefined;
function 小写变出来的字() {
  if (小写产物) return 小写产物;
  const s = new Set<string>();
  for (let n = 0; n <= 0x10ffff; n++) {
    const c = String.fromCodePoint(n);
    const l = c.toLowerCase();
    if (l !== c) for (const x of l) s.add(x);
  }
  小写产物 = s;
  return s;
}

/**
 * 客户名查重（名键 = 全角转半角 → 去空白 → 小写，enterprise-import/clean.ts）的必要条件：名键里这些字，原名里一定原样有。
 * 只挑「稳定」的字：不是 ASCII（全角转半角只变出 ASCII）、不是空白、没有大小写变体、也不是别的字小写后变出来的——汉字基本都是。
 * 名键等于 k 的原名，每个这种字都只能来自原名里的它自己，所以拿 instr 在库里先筛，不漏人。最多给 3 个；一个都没有返回空数组（调用方别筛）
 */
export function 名键必含字(k: string): string[] {
  const groups = 大小写等价组(), 产物 = 小写变出来的字();
  const 出: string[] = [];
  for (const c of k) {
    if (出.length >= 3) break;
    if (c.codePointAt(0)! < 0x80 || /\s/.test(c) || !c.isWellFormed() || groups.has(c) || 产物.has(c) || 出.includes(c)) continue;
    出.push(c);
  }
  return 出;
}

/** FTS5 短语：整串加双引号，里面的双引号写两个 */
const 短语 = (s: string) => `"${s.replace(/"/g, '""')}"`;
/** {列 列 …} : "串"，几段 OR 起来 */
const 匹配式 = (段: [readonly string[], string][]) => 段.map(([列, s]) => `{${列.join(" ")}} : ${短语(s)}`).join(" OR ");

/**
 * 客户名在三字索引里比的条件（公海搜索用；词已是调用方规整过的，比法同 包含模式(词) 的 GLOB）。用不上返回 null，调用方照旧 GLOB
 */
export async function 客户名索引式(词: string): Promise<string | null> {
  if (!三字可比(词) || !(await 三字索引可用())) return null;
  return 匹配式([[["name"], 词]]);
}

/**
 * 企业版字段权限把电话设成「藏」的人，搜索也不按号码匹配（2026-10-26 Y27）。
 * 列表上号码打了码，可拿完整号码、前 7 位、后 4 位一搜还是能把人搜出来——等于从搜索框试出号码。
 * 客户 / 联系人 / 线索的电话、外贸档案的 WhatsApp 都算「电话」。姓名、邮箱等照常能搜。
 * 开关关着不读库，个人版、团队版（含共享区）照旧按号码搜。
 * userId 不给 = 当前登录的人；不走 cookie 的入口（AI 助手经 MCP 调）必须传
 */
export async function 号码藏着(userId?: string): Promise<boolean> {
  if (!企业版()) return false;
  const { 字段权限of } = await import("./enterprise/field-perm");
  if ((await 字段权限of(userId))("电话") === "藏") return true;
  // 兼教练（E-821）：号码只对别的角色给得到的客户放开，按号码搜会试出别的客户的号码，所以不按号码搜。
  // 只看角色组合，不跑全量号码集合；认人失败照 phone-mask.ts 把 Next 的动态信号抛回去
  let id = userId;
  if (id === undefined) {
    try { id = (await (await import("./auth")).getCurrentUser())?.id; } catch (e) { if (e && typeof e === "object" && "digest" in e) throw e; return false; }
  }
  if (!id) return false;
  // 「按组织看客户」关着时兼教练不受限（号码不会按组织收窄，没有试出别人号码的口子）
  if (!(await (await import("./enterprise/rules")).规则开着("按组织看客户"))) return false;
  const 们 = (await (await import("./enterprise/org")).读组织()).成员.get(id)?.角色们;
  return !!们 && (await import("./sync/dept-policy")).是兼教练们(们);
}

/** 小in组成一个OR，整条查询保留一次全局orderBy/skip/take。 */
export function 客户id集合(ids: readonly string[]): Prisma.CustomerWhereInput {
  const chunks: Prisma.CustomerWhereInput[] = [];
  for (let i=0;i<ids.length;i+=500) chunks.push({id:{in:ids.slice(i,i+500)}});
  return chunks.length ? {OR:chunks} : {id:{in:[]}};
}

/**
 * 客户电话按号键比（像号码的关键词、手机号筛选）。不写成 号键SQL(c.phone) GLOB ?：外层按 deletedAt 一行行扫时，每行都要现算 20 层 replace
 * （8.5 万客户号码搜索 337 ms 里占 ~100 ms，11-14）；写成按 rowid 的子查询，子查询只读号键表达式索引（迁移 021 Customer_phoneKey2_idx）里存好的值，
 * 对上的才回表。同一张表同一行，rowid 对 rowid，结果一样；索引没建上（没跑迁移的库）退回现算，也照样对
 */
const 客户号键SQL = () => `c.rowid IN (SELECT x.rowid FROM "Customer" x WHERE ${号键SQL('x."phone"')} GLOB ?)`;

/** 联系人电话按号键比：同 客户号键SQL，按 rowid 子查询只读号键表达式索引（迁移 142 Contact_phoneKey2_idx）的存值，不逐行现算（11-14）。用在 t = Contact 的子查询里 */
const 联系人号键SQL = () => `t.rowid IN (SELECT x.rowid FROM "Contact" x WHERE ${号键SQL('x."phone"')} GLOB ?)`;
/*
  公海客户的号码只认整号（防止拿片段试探打码号）：
  每个电话 / 微信 / 邮箱条件拆成两句——不在公海的客户照旧片段包含；在公海的客户只认整号（号键整串相等）或整串相等（微信、邮箱等）。
  两句都写成各自子查询里的相关子查询 [NOT] EXISTS (SELECT 1 FROM CustomerPool pp WHERE pp.customerId = …)（主键索引逐行点查，不物化 7 万行；IN 子查询在 7 万行库上会物化），外层仍是 c.id IN (…)，走索引的判断不变。
  整号 = 搜的号码片段（去空格横杠、+86 / 0086）≥ 7 位（手机 11 位、座机含区号 ≥ 7 位）时，库里那一侧号键 = 它（手机另认库里带 86 / 0086 的老写法）；
  不到 7 位的片段对公海客户不命中任何号码。
*/
type 条 = { sql: string; values: string[] };
const 占位们 = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/** 整串相等的 GLOB 模式（同 包含模式 的单字符大小写等价、通配符转义，只是不带前后 *） */
const 整串模式 = (s: string, 认全角 = false) => 包含模式(s, 认全角).slice(1, -1);

/** 客户号键整SQL：同 客户号键SQL，但是整串相等（走同一个号键表达式索引） */
const 客户号键整SQL = (n: number) => `c.rowid IN (SELECT x.rowid FROM "Customer" x WHERE ${号键SQL('x."phone"')} IN (${占位们(n)}))`;
/** 联系人号键整SQL：同 联系人号键SQL，整串相等 */
const 联系人号键整SQL = (n: number) => `t.rowid IN (SELECT x.rowid FROM "Contact" x WHERE ${号键SQL('x."phone"')} IN (${占位们(n)}))`;

/**
 * 联系人号码子表里能按号码搜的那几类（11-11）：手机号、WhatsApp。只算挂在联系人身上、联系人没删进回收站的（客户页上看得到的那些；
 * 客户本身挂在子表上、contactId 空的号页面上不显示，同退回公海查联系方式 return-contact-check.ts，不算）。值按号键比
 */
export const 子表可搜号类 = ["phone", "whatsapp"] as const;
/** 搜索框 / 全局搜索 / 选客户弹窗再多认座机（12-01）；「手机号」筛选仍只比 子表可搜号类（座机不算手机号） */
export const 子表搜索号类 = [...子表可搜号类, "landline"] as const;
// 用时再拼（号键SQL 在别的用例里会被 mock 掉，模块加载时就调会让整个导入失败）。
// 式子是 号键SQL("m.value")：迁移 137 的表达式索引（ContactMethod_kind_valueKey2_idx，带 customerId、contactId）。
// 12-03 号键加了「.」之后老名字 ContactMethod_kind_valueKey_idx 已删（migrations/20261203200000），查询认的是带 2 的这一条。
// 7.4 万行不再每行现算 20 层 replace（137 ms → 5 ms，11-14）。不换成 numberKey：那是查重的键，规则和号键不一样（WhatsApp 的键小写了等），换过去搜出来的会变
// CROSS JOIN 只是钉连接顺序：有 sqlite_stat1 的真库上规划器会把 Contact 放外层、走 ContactMethod_contactId_idx（号码搜索 200–270ms）；钉成子表在外层才走上面的表达式索引（20–74ms）。不用 INDEXED BY，索引缺了照样能跑
const 号类列表 = (含座机: boolean) => (含座机 ? 子表搜索号类 : 子表可搜号类).map((k) => `'${k}'`).join(", ");
/** 子表按号键取一列。比 已写好「号键 GLOB ?」或「号键 IN (?,…)」。池 不传 = 不看在不在公海 */
function 子表号取(取: "customerId" | "contactId", 含座机: boolean, 比: string, 池?: "池外" | "池内"): string {
  // 取联系人时按联系人所属客户判公海（号码行上的 customerId 靠应用层同步，一旦不一致会漏出公海联系人）；取客户时按号码行的客户，和返回的 id 一致
  const 池列 = 取 === "contactId" ? 'mt."customerId"' : 'm."customerId"';
  const 池句 = 池 === "池外" ? ` AND ${池外SQL(池列)}` : 池 === "池内" ? ` AND ${池内SQL(池列)}` : "";
  return `SELECT m."${取}" FROM "ContactMethod" m CROSS JOIN "Contact" mt ON mt.id = m."contactId" WHERE mt."deletedAt" IS NULL AND m.kind IN (${号类列表(含座机)}) AND ${比}${池句}`;
}
const 联系人子表号SQL = (含座机 = false, 池外 = false) => `c.id IN (${子表号取("customerId", 含座机, `${号键SQL("m.value")} GLOB ?`, 池外 ? "池外" : undefined)})`;
/** 公海客户那一句：号键整串相等（n 个键），且客户在公海 */
const 联系人子表整号SQL = (含座机: boolean, n: number) => `c.id IN (${子表号取("customerId", 含座机, `${号键SQL("m.value")} IN (${占位们(n)})`, "池内")})`;
/**
 * 全局搜索「联系人」组、联系人页、AI 按号码找联系人共用（12-02 1.1）：子表手机 / WhatsApp / 座机按号键取联系人 id。
 * 池外一个 ?（GLOB 包含）；池内 n 个 ?（整号 IN）。走 ContactMethod_kind_valueKey2_idx，写法同 联系人子表号SQL
 */
export function 子表号码联系人SQL(公海: "池外" | "池内", n = 1): string {
  const 比 = 公海 === "池外" ? `${号键SQL("m.value")} GLOB ?` : `${号键SQL("m.value")} IN (${占位们(n)})`;
  return 子表号取("contactId", true, 比, 公海);
}

/**
 * 联系人号码子表里的微信号（12-02）：老 Contact.wechat 只存一个，子表里多出来的微信号搜索框原来比不到。按文字比 value（不是号码，不过号键），
 * 只算联系人没删的；微信行很少（c2 28 行），走 kind 索引前缀，不另建索引。只给搜索框（客户列表关键词）用，微信不是电话，电话「藏」着也照搜
 */
const 联系人子表微信子查询 = (取: "customerId" | "contactId", 公海: "池外" | "池内" | null = null) => {
  const 池列 = 取 === "contactId" ? 'mt."customerId"' : 'm."customerId"'; // 取联系人（全局搜索联系人组、联系人页）：只比挂在联系人身上的微信，按联系人所属客户判公海（同 子表号取）
  const 池句 = 公海 === "池外" ? ` AND ${池外SQL(池列)}` : 公海 === "池内" ? ` AND ${池内SQL(池列)}` : "";
  if (取 === "contactId") return `SELECT m."contactId" FROM "ContactMethod" m CROSS JOIN "Contact" mt ON mt.id = m."contactId" WHERE mt."deletedAt" IS NULL AND m.kind = 'wechat' AND m.value GLOB ?${池句}`;
  // 取客户（客户列表搜索框，F-058 补全 1213A）：文字类号再认邮箱、旺旺，并认「客户本身的号」（contactId 空，系统一直算活的行，见 primary-contact-number 活的行）；
  // 联系人删进回收站的不算。LEFT JOIN 仍以子表在外层，走 (kind, numberKey) 索引按 kind 取
  return `SELECT m."customerId" FROM "ContactMethod" m LEFT JOIN "Contact" mt ON mt.id = m."contactId" WHERE m.kind IN ('wechat', 'email', 'wangwang') AND (m."contactId" IS NULL OR mt."deletedAt" IS NULL) AND m.value GLOB ?${池句}`;
};

/**
 * 号码子表里的 WhatsApp 用户名（T-0918）：带不带 @、大小写都搜得到。照电话 / WhatsApp 的规矩：电话「藏」着的人不比（调用方判），公海客户名下只认整串。
 * 行很少，走 kind 索引前缀
 */
const 子表用户名子查询 = (取: "customerId" | "contactId", 公海: "池外" | "池内") =>
  `SELECT m."${取}" FROM "ContactMethod" m CROSS JOIN "Contact" mt ON mt.id = m."contactId" WHERE mt."deletedAt" IS NULL AND m.kind = '${WA用户名种类}' AND ltrim(m.value, '@') GLOB ? AND ${(公海 === "池外" ? 池外SQL : 池内SQL)(取 === "contactId" ? 'mt."customerId"' : 'm."customerId"')}`;
const 去艾特 = (词: string) => 词.trim().replace(/^[@＠]+/, "");

/** 子表 WhatsApp 用户名对上这个词的联系人 id。电话「藏」着的人不要调 */
export async function 子表用户名联系人ids(词: string): Promise<string[]> {
  const k = 去艾特(词);
  if (!k) return [];
  const [外, 内] = await Promise.all([
    prisma.$queryRawUnsafe<{ contactId: string }[]>(子表用户名子查询("contactId", "池外"), 包含模式(k, true)),
    prisma.$queryRawUnsafe<{ contactId: string }[]>(子表用户名子查询("contactId", "池内"), 整串模式(k, true)),
  ]);
  return [...外, ...内].map((r) => r.contactId);
}

/** 全局搜索「联系人」组、联系人页用（同一句子表微信 SQL，取联系人 id）：子表里有这个微信的联系人，联系人没删的才算。公海客户名下只认整串相等（防片段试探，E-628 三），不在公海包含 */
export async function 子表微信联系人ids(词: string): Promise<string[]> {
  const [外, 内] = await Promise.all([
    prisma.$queryRawUnsafe<{ contactId: string }[]>(联系人子表微信子查询("contactId", "池外"), 包含模式(词)),
    prisma.$queryRawUnsafe<{ contactId: string }[]>(联系人子表微信子查询("contactId", "池内"), 整串模式(词, true)),
  ]);
  return [...外, ...内].map((r) => r.contactId);
}

/**
 * 子表里的手机 / WhatsApp / 座机对上这个词的联系人 id（12-02 1.1）。不在公海的包含，公海只认整号（同微信那句，E-628 三）。
 * 不像号码（号码片段 为空）返回空：调用方照旧只比联系人电话格。电话「藏」着的人不要调
 */
export async function 子表号码联系人ids(词: string): Promise<string[]> {
  const phone = 号码片段(词);
  if (!phone) return [];
  const 键们 = 整号键们(phone);
  const 外 = await prisma.$queryRawUnsafe<{ contactId: string | null }[]>(子表号码联系人SQL("池外"), 包含模式(phone));
  const 内 = 键们.length
    ? await prisma.$queryRawUnsafe<{ contactId: string | null }[]>(子表号码联系人SQL("池内", 键们.length), ...键们)
    : [];
  return [...外, ...内].flatMap((r) => (r.contactId ? [r.contactId] : []));
}

/**
 * 「手机号」筛选（11-11 客户列表、项目列表的更多筛选）：只比号码，和搜索框里像号码的那一半同一套——
 * 输入先去空格、横杠、括号、明写的 +86 / 0086（号码片段），库里那一侧按号键比；包含就算（输后几位、中间一段都行），至少 3 位数字。
 * 比哪些：客户电话、外贸档案 WhatsApp、没删的联系人的电话、联系人号码子表里的手机号 / WhatsApp（联系人没删的）。
 * 含座机 = true 时子表再认座机（AI 按号码找人：座机只在子表里）。「手机号」筛选不传，座机仍不算手机号。
 * 电话「藏」着的人（字段权限，Y27，同 号码藏着）不按号码比：返回 null，调用方当没筛（页面上也不摆这一项）；
 * 不像号码的（带字母、不到 3 位数字）返回一个谁都不中的条件。只给客户 id，行照旧经限定层取，可见范围不放宽
 */
export const 客户号码SQL = (raw: unknown, userId?: string, 含座机 = false): Promise<{ sql: string; values: string[] } | null> => 按市管仅(() => 客户号码SQL本体(raw, userId, 含座机));
async function 客户号码SQL本体(raw: unknown, userId?: string, 含座机 = false): Promise<{ sql: string; values: string[] } | null> {
  const k = 搜索词(raw);
  if (!k || (await 号码藏着(userId))) return null;
  const phone = 号码片段(k);
  if (!phone) return { sql: "(0)", values: [] };
  const p = 包含模式(phone);
  // 企业版客户没有电话（E-260）：客户电话那一句不比，号码都在联系人上（下面联系人两句）
  const 比客户电话 = !企业版();
  const 键们 = 整号键们(phone);
  // 号码片段是 ≥3 位的纯数字，三字索引一定比得了（迁移 141）；客户电话、WhatsApp 两句换成索引里的号键列，联系人两句照旧
  // 公海客户只认整号（见 整号键们）：每句拆成「不在公海：片段」「在公海：整号」两句
  const parts: string[] = [];
  const values: string[] = [];
  const 加 = (sql: string, ...v: string[]) => { parts.push(sql); values.push(...v); };
  if (三字可比(phone) && (await 三字索引可用())) {
    const m = 匹配式([[["phoneKey"], phone]]);
    if (比客户电话) {
      加(`c.id IN (SELECT s.cid FROM "CustomerSearch" s WHERE "CustomerSearch" MATCH ? AND ${池外SQL("s.cid")})`, m);
      if (键们.length) 加(`c.id IN (SELECT s.cid FROM "CustomerSearch" s WHERE "CustomerSearch" MATCH ? AND s."phoneKey" IN (${占位们(键们.length)}) AND ${池内SQL("s.cid")})`, m, ...键们);
    }
    加(`c.id IN (SELECT s.cid FROM "CustomerExtraSearch" s WHERE "CustomerExtraSearch" MATCH ? AND ${池外SQL("s.cid")})`, m);
    if (键们.length) 加(`c.id IN (SELECT s.cid FROM "CustomerExtraSearch" s WHERE "CustomerExtraSearch" MATCH ? AND s."phoneKey" IN (${占位们(键们.length)}) AND ${池内SQL("s.cid")})`, m, ...键们);
  } else {
    if (比客户电话) {
      加(`(${客户号键SQL()} AND ${池外SQL("c.id")})`, p);
      if (键们.length) 加(`(${客户号键整SQL(键们.length)} AND ${池内SQL("c.id")})`, ...键们);
    }
    加(`c.id IN (SELECT e."customerId" FROM "CustomerExtra" e WHERE ${号键SQL("e.whatsapp")} GLOB ? AND ${池外SQL('e."customerId"')})`, p);
    if (键们.length) 加(`c.id IN (SELECT e."customerId" FROM "CustomerExtra" e WHERE ${号键SQL("e.whatsapp")} IN (${占位们(键们.length)}) AND ${池内SQL('e."customerId"')})`, ...键们);
  }
  加(`c.id IN (SELECT t."customerId" FROM "Contact" t WHERE t."deletedAt" IS NULL AND ${联系人号键SQL()} AND ${池外SQL('t."customerId"')})`, p);
  if (键们.length) 加(`c.id IN (SELECT t."customerId" FROM "Contact" t WHERE t."deletedAt" IS NULL AND ${联系人号键整SQL(键们.length)} AND ${池内SQL('t."customerId"')})`, ...键们);
  加(联系人子表号SQL(含座机, true), p);
  if (键们.length) 加(联系人子表整号SQL(含座机, 键们.length), ...键们);
  return { sql: `(${parts.join(" OR ")})`, values };
}

/** 客户号码SQL 换成客户 id 条件（客户列表、导出用）；null = 不筛 */
export async function 客户号码条件(raw: unknown, userId?: string, 含座机 = false): Promise<Prisma.CustomerWhereInput | null> {
  const w = await 客户号码SQL(raw, userId, 含座机);
  if (!w) return null;
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT c.id FROM "Customer" c WHERE ${w.sql}`, ...w.values);
  return 客户id集合(rows.map((r) => r.id));
}

/**
 * 关键词拼成一段 WHERE（客户表别名 c），只有内置列名进 SQL，值全部参数绑定；没关键词返回 null。
 * 客户关键词条件和列表页的 关键词分页（customers/query.ts）共用这一份，号码藏着（Y27）、Unicode 大小写规则都在这里。
 * 走索引 = 这一段全是能按索引取的 c.id IN (…) / c.rowid IN (…)（三字索引、简称的部分索引；PR-1 起还有编号唯一索引）：调用方另带的 deletedAt IS NULL 要写成 +c."deletedAt"，不然 SQLite 顺 deletedAt 索引扫 8.6 万位、逐位查名单，
 * 写成 + 才会从名单出发逐个按主键取（MULTI-INDEX OR，名字 11 → 1 ms）
 * 关键词先规整、拆词（拆搜索词，2F）：每个词各拼一段、AND 起来；一个词时和原来同一段 SQL。
 */
export const 客户关键词SQL = (raw: unknown, onlyPicker = false, userId?: string, 另比?: 另比一词): Promise<关键词段 | null> => 按市管仅(() => 客户关键词SQL本体(raw, onlyPicker, userId, 另比));
async function 客户关键词SQL本体(raw: unknown, onlyPicker = false, userId?: string, 另比?: 另比一词): Promise<关键词段 | null> {
  const 词们 = 拆搜索词(raw);
  if (!词们.length) return null;
  const 藏号 = await 号码藏着(userId);
  const 段们: 关键词段[] = [];
  for (const k of 词们) {
    const w = await 一个词SQL(k, onlyPicker, 藏号);
    const 另 = 另比 ? await 另比(k) : null;
    // 另比的那一段也是 c.id IN (…)，接在 OR 里不改走不走索引
    段们.push(另 ? { sql: `(${w.sql} OR ${另.sql})`, values: [...w.values, ...另.values], ...(w.走索引 ? { 走索引: true as const } : {}) } : w);
  }
  if (段们.length === 1) return 段们[0];
  // 每个词都要中。都走索引才算走索引（调用方据此写 +deletedAt）
  return { sql: `(${段们.map((s) => s.sql).join(" AND ")})`, values: 段们.flatMap((s) => s.values), ...(段们.every((s) => s.走索引) ? { 走索引: true as const } : {}) };
}

/** 关键词拼出来的一段 WHERE（客户表别名 c）和它的绑定值；走索引 见 客户关键词SQL */
export type 关键词段 = { sql: string; values: string[]; 走索引?: true };
/**
 * 每个词另外再比的一段（客户列表比项目名，lib/project/customer-list-projects.ts 项目名另比）：给一段 c.id IN (…)，这个词在客户本身那几列没中、这段中了也算；null = 不另比
 */
export type 另比一词 = (词: string) => Promise<{ sql: string; values: string[] } | null>;

/**
 * 联系人那几句（客户表别名 c）。全 = false：只比联系人的电话（选客户弹窗、全局搜索，企业版 E-260）：电话格（原样 / 号键）+ 号码子表里的手机号 / WhatsApp / 座机；
 * 全 = true：再比姓名、邮箱、微信（搜索框）。联系人没删的。
 * 公海客户（见 整号键们）：号码按号键整串相等、邮箱、微信按整串相等，姓名照旧包含；不在公海的客户照旧片段包含
 */
function 联系人句们(o: { k: string; phone: string | null; pattern: string; phonePattern: string; 比号: boolean; 全: boolean }): 条[] {
  const { k, phone, pattern, phonePattern, 比号, 全 } = o;
  const 键们 = 整号键们(phone);
  const 出: 条[] = [];
  const 活 = `t."deletedAt" IS NULL`;
  const 片: 条[] = [];
  if (比号) {
    片.push({ sql: "t.phone GLOB ?", values: [pattern] }, { sql: "t.phone GLOB ?", values: [phonePattern] });
    if (phone) 片.push({ sql: 联系人号键SQL(), values: [phonePattern] });
  }
  if (全) 片.push({ sql: "t.email GLOB ?", values: [pattern] }, { sql: "t.wechat GLOB ?", values: [pattern] });
  const 整: 条[] = [];
  if (比号 && 键们.length) 整.push({ sql: 联系人号键整SQL(键们.length), values: 键们 });
  if (全) { const e = 整串模式(k, true); 整.push({ sql: "t.email GLOB ?", values: [e] }, { sql: "t.wechat GLOB ?", values: [e] }); }
  // 池外片段包含、池内整串相等合成一次 Contact 扫描：GLOB 写在前，池判断只对 GLOB 中了的行点查
  const 两路: 条[] = [];
  // 姓名不分公海，也并进同一次扫描
  if (全) 两路.push({ sql: "t.name GLOB ?", values: [pattern] });
  if (片.length) 两路.push({ sql: `((${片.map((x) => x.sql).join(" OR ")}) AND ${池外SQL('t."customerId"')})`, values: 片.flatMap((x) => x.values) });
  if (整.length) 两路.push({ sql: `((${整.map((x) => x.sql).join(" OR ")}) AND ${池内SQL('t."customerId"')})`, values: 整.flatMap((x) => x.values) });
  if (两路.length) 出.push({ sql: `c.id IN (SELECT t."customerId" FROM "Contact" t WHERE ${活} AND (${两路.map((x) => x.sql).join(" OR ")}))`, values: 两路.flatMap((x) => x.values) });
  // 联系人号码子表里的微信号（12-02）：微信不是电话，电话「藏」着也照搜；公海客户名下整串相等，其余包含
  if (全) {
    出.push({ sql: `c.id IN (${联系人子表微信子查询("customerId", "池外")})`, values: [pattern] });
    出.push({ sql: `c.id IN (${联系人子表微信子查询("customerId", "池内")})`, values: [整串模式(k, true)] });
  }
  // WhatsApp 用户名（T-0918）：同电话，选客户弹窗、全局搜索也比，藏着不比
  const 名 = 去艾特(k);
  if (比号 && 名) {
    出.push({ sql: `c.id IN (${子表用户名子查询("customerId", "池外")})`, values: [包含模式(名, true)] });
    出.push({ sql: `c.id IN (${子表用户名子查询("customerId", "池内")})`, values: [整串模式(名, true)] });
  }
  if (比号 && phone) {
    出.push({ sql: 联系人子表号SQL(true, true), values: [phonePattern] });
    if (键们.length) 出.push({ sql: 联系人子表整号SQL(true, 键们.length), values: 键们 });
  }
  return 出;
}

/** 客户名 / 简称：不在公海、或不是号码型，照旧包含；在公海且是号码型，只认去分隔后的数字串相等。GLOB 写在前，号码判断只对命中的行做。 */
function 名字两路(列引: string, id列: string, pattern: string, 词: string): 条 {
  const 数字 = 名字数字串(词);
  const parts = [`(${列引} GLOB ? AND (${池外SQL(id列)} OR NOT ${是号码名SQL(列引)}))`];
  const values = [pattern];
  if (数字) {
    const 整 = 名整号SQL(列引, 数字);
    parts.push(`(${池内SQL(id列)} AND ${整.sql})`);
    values.push(...整.values);
  }
  return { sql: `(${parts.join(" OR ")})`, values };
}

/** 一个已规整、不再拆的词 */
async function 一个词SQL(k: string, onlyPicker: boolean, 藏号: boolean): Promise<关键词段> {
  const phone = 号码片段(k);
  const 站 = 网址域名(k) ?? k;
  const pattern = 包含模式(k, true), phonePattern = 包含模式(phone ?? k), sitePattern = 包含模式(站, true);
  /*
    企业版客户没有电话（E-260，客户「客户没有电话这一说法」）：客户电话那几句不比，号码都在联系人上。
    选客户弹窗、全局搜索（onlyPicker）原来只比客户电话、不比联系人：企业版改比联系人的电话（电话格 + 号码子表），按号码照样搜得到
  */
  const 比客户电话 = !藏号 && !企业版();
  const 比联系人电话 = !藏号 && 企业版();
  const 键们 = 整号键们(phone);
  // 三字索引里的列；简称不在索引里，两条路各自另比（简称SQL / 本行那一格），选客户弹窗、全局搜索（onlyPicker）也比
  // 名字、简称从「一律包含」里拆出来：公海里号码型名字只认整号（E-772）。学校等列照旧包含。
  const fields = onlyPicker ? ["school"] : ["school", "major", "grade", "remark"];
  const 编号 = 客户编号SQL(k);
  const 名数字 = 名字数字串(k);
  // 三字索引（迁移 141）：用到的每一串都比得了才换，客户本表、扩展资料两句换成索引，联系人两句照旧；逐列和下面的 GLOB 一一对应
  if (三字可比(k) && 三字可比(phone ?? k) && (onlyPicker || 三字可比(站)) && (await 三字索引可用())) {
    const parts: string[] = [];
    const values: string[] = [];
    if (fields.length) {
      parts.push(`c.id IN (SELECT s.cid FROM "CustomerSearch" s WHERE "CustomerSearch" MATCH ?)`);
      values.push(匹配式([[fields, k]]));
    }
    // 名字的包含走三字索引，再用源表判断是不是号码型（不单信索引列）。整号另比数字串：库里带空格、横杠时三字索引对不上整段。
    parts.push(`c.id IN (SELECT s.cid FROM "CustomerSearch" s JOIN "Customer" x ON x.id = s.cid WHERE "CustomerSearch" MATCH ? AND (${池外SQL("s.cid")} OR NOT ${是号码名SQL('x."name"')}))`);
    values.push(匹配式([[["name"], k]]));
    if (名数字) {
      const 整 = 名整号SQL('x."name"', 名数字);
      parts.push(`c.id IN (SELECT x.id FROM "Customer" x WHERE ${池内SQL("x.id")} AND ${整.sql})`);
      values.push(...整.values);
    }
    parts.push(简称包含SQL());
    values.push(pattern);
    if (名数字) {
      const 整 = 名整号SQL('x."shortName"', 名数字);
      parts.push(`c.rowid IN (SELECT x.rowid FROM "Customer" x WHERE x."shortName" IS NOT NULL AND ${池内SQL("x.id")} AND ${整.sql})`);
      values.push(...整.values);
    }
    if (比客户电话) {
      // 客户电话：不在公海片段包含；在公海只认整号（phoneKey 是号键列）
      const 本表: [readonly string[], string][] = [[["phone"], phone ?? k]];
      if (phone) 本表.push([["phoneKey"], phone]);
      parts.push(`c.id IN (SELECT s.cid FROM "CustomerSearch" s WHERE "CustomerSearch" MATCH ? AND ${池外SQL("s.cid")})`); values.push(匹配式(本表));
      if (键们.length) { parts.push(`c.id IN (SELECT s.cid FROM "CustomerSearch" s WHERE "CustomerSearch" MATCH ? AND s."phoneKey" IN (${占位们(键们.length)}) AND ${池内SQL("s.cid")})`); values.push(匹配式([[["phoneKey"], phone!]]), ...键们); }
    }
    if (编号) { parts.push(编号.sql); values.push(...编号.values); }
    if (onlyPicker && 比联系人电话) for (const w of 联系人句们({ k, phone, pattern, phonePattern, 比号: true, 全: false })) { parts.push(w.sql); values.push(...w.values); }
    if (!onlyPicker) {
      // 扩展资料：国家、阿里号、官网照旧；WhatsApp、邮箱、微信按公海拆开
      parts.push(`c.id IN (SELECT s.cid FROM "CustomerExtraSearch" s WHERE "CustomerExtraSearch" MATCH ?)`);
      values.push(匹配式([[["country", "alibabaId"], k], [["website"], 站]]));
      const 片: [readonly string[], string][] = [[["email", "wechat"], k]];
      if (!藏号) { 片.push([["whatsapp"], k], [["whatsapp"], phone ?? k]); if (phone) 片.push([["phoneKey"], phone]); }
      parts.push(`c.id IN (SELECT s.cid FROM "CustomerExtraSearch" s WHERE "CustomerExtraSearch" MATCH ? AND ${池外SQL("s.cid")})`); values.push(匹配式(片));
      // 公海：整串相等。MATCH 先按包含筛出候选，再逐列整串比（trigram 是包含，相等一定包含，不漏）
      const e = 整串模式(k, true);
      const 整比 = [`s.email GLOB ?`, `s.wechat GLOB ?`, ...(藏号 ? [] : [`s.whatsapp GLOB ?`, ...(键们.length ? [`s."phoneKey" IN (${占位们(键们.length)})`] : [])])];
      const 整值 = [e, e, ...(藏号 ? [] : [e, ...键们])];
      const 整匹: [readonly string[], string][] = [[["email", "wechat", ...(藏号 ? [] : ["whatsapp"])], k]];
      if (!藏号 && 键们.length) 整匹.push([["phoneKey"], phone!]);
      parts.push(`c.id IN (SELECT s.cid FROM "CustomerExtraSearch" s WHERE "CustomerExtraSearch" MATCH ? AND (${整比.join(" OR ")}) AND ${池内SQL("s.cid")})`);
      values.push(匹配式(整匹), ...整值);
      if (!藏号) for (const w of 联系人句们({ k, phone, pattern, phonePattern, 比号: true, 全: true })) { parts.push(w.sql); values.push(...w.values); }
      else for (const w of 联系人句们({ k, phone, pattern, phonePattern, 比号: false, 全: true })) { parts.push(w.sql); values.push(...w.values); }
    }
    return { sql: `(${parts.join(" OR ")})`, values, 走索引: true };
  }
  // 简称在 GLOB 这条路上直接比本行那一格：反正整表在扫，多比一格几乎不花时间（简称多半是空的）
  const parts = fields.map(c => `c."${c}" GLOB ?`);
  const values = parts.map(() => pattern);
  for (const 列 of ["name", "shortName"] as const) {
    const 名 = 名字两路(`c."${列}"`, "c.id", pattern, k);
    parts.push(名.sql);
    values.push(...名.values);
  }
  if (编号) { parts.push(编号.sql); values.push(...编号.values); }
  if (比客户电话) {
    parts.push(`(c."phone" GLOB ? AND ${池外SQL("c.id")})`); values.push(phonePattern);
    if (phone) { parts.push(`(${客户号键SQL()} AND ${池外SQL("c.id")})`); values.push(phonePattern); }
    if (键们.length) { parts.push(`(${客户号键整SQL(键们.length)} AND ${池内SQL("c.id")})`); values.push(...键们); }
  }
  if (onlyPicker && 比联系人电话) for (const w of 联系人句们({ k, phone, pattern, phonePattern, 比号: true, 全: false })) { parts.push(w.sql); values.push(...w.values); }
  if (!onlyPicker) {
    // 电话藏着时 WhatsApp、联系人电话两列不进条件（Y27）
    // 像号码的（11-11）：WhatsApp、联系人电话也按号键（去空格、横杠、括号、+）比，库里带格式存的老号照样搜得到
    // 两张子表（原来还有订单号，订单表 2026-10-29 删了）用不相关的 IN 子查询：SQLite 各扫一遍、记成一张表，每个客户只查表。
    // 原来写 EXISTS（按 customerId 相关），没被本表列命中的每个客户都要回子表各查一次；
    // 10 万客户一次搜索 ~50 ms → ~26 ms，带扩展资料/联系人的库 ~140 → ~60 ms。customerId 两张表都非空，结果和 EXISTS 一样（2026-10-26）
    parts.push(`c.id IN (SELECT e."customerId" FROM "CustomerExtra" e WHERE e.country GLOB ? OR e.website GLOB ? OR e."alibabaId" GLOB ?)`);
    values.push(pattern, sitePattern, pattern);
    const 片 = ["e.email GLOB ?", "e.wechat GLOB ?", ...(藏号 ? [] : ["e.whatsapp GLOB ?", "e.whatsapp GLOB ?", ...(phone ? [`${号键SQL("e.whatsapp")} GLOB ?`] : [])])];
    const 片值 = [pattern, pattern, ...(藏号 ? [] : [pattern, phonePattern, ...(phone ? [phonePattern] : [])])];
    parts.push(`c.id IN (SELECT e."customerId" FROM "CustomerExtra" e WHERE ${池外SQL('e."customerId"')} AND (${片.join(" OR ")}))`); values.push(...片值);
    const e = 整串模式(k, true);
    const 整 = ["e.email GLOB ?", "e.wechat GLOB ?", ...(藏号 ? [] : ["e.whatsapp GLOB ?", ...(键们.length ? [`${号键SQL("e.whatsapp")} IN (${占位们(键们.length)})`] : [])])];
    const 整值 = [e, e, ...(藏号 ? [] : [e, ...键们])];
    parts.push(`c.id IN (SELECT e."customerId" FROM "CustomerExtra" e WHERE ${池内SQL('e."customerId"')} AND (${整.join(" OR ")}))`); values.push(...整值);
    // 回收站里的联系人（企业版软删，P9）不算命中；不是企业版 deletedAt 一直是空
    for (const w of 联系人句们({ k, phone, pattern, phonePattern, 比号: !藏号, 全: true })) { parts.push(w.sql); values.push(...w.values); }
  }
  return { sql: `(${parts.join(" OR ")})`, values };
}

/** 仅内置列名参与SQL；值全部参数绑定。最终模型查询继续经过租户/业务员限定。 */
export async function 客户关键词条件(raw: unknown, onlyPicker = false, userId?: string, 另比?: 另比一词): Promise<Prisma.CustomerWhereInput> {
  const w = await 客户关键词SQL(raw, onlyPicker, userId, 另比);
  if (!w) return {};
  const rows = await prisma.$queryRawUnsafe<{id:string}[]>(`SELECT c.id FROM "Customer" c WHERE ${w.sql}`, ...w.values);
  // 避免Prisma把一个超长in拆成多条各自skip的查询，导致后页静默变空。
  return 客户id集合(rows.map(r=>r.id));
}

/**
 * 公海里、这一列是号码型名字的例外 id（E-772）。号码型只认数字串相等；正常名字不取（交给 contains），
 * 所以搜常见词、单字时返回的 id 只和「号码型名字」的个数有关，不随公海里普通名客户的个数增长。
 * 客户按客户 id，项目按项目 id（认的是客户在不在客户公海，不是项目自己在不在项目公海）。
 */
export async function 公海名字例外(表: "客户" | "项目", 列: "name" | "shortName", 词: string): Promise<公海名例外> {
  if (表 === "项目" && 列 !== "name") return { 排除: [], 并入: [] };
  const 数字 = 名字数字串(词);
  const 模式 = 包含模式(词, true);
  const 列引 = 表 === "客户" ? `c."${列}"` : `p."name"`;
  const 整段 = 数字 ? 名整号SQL(列引, 数字) : null;
  // 排除：先 GLOB 命中片段，号码判断只对命中的行做；并入：整号相等
  const 排除句 = `(${列引} GLOB ? AND ${是号码名SQL(列引)})`;
  const 头 = 表 === "客户"
    ? `SELECT c.id AS id FROM "Customer" c WHERE c."deletedAt" IS NULL AND ${池内SQL("c.id")} AND `
    : `SELECT p.id AS id FROM "Project" p WHERE p."deletedAt" IS NULL AND ${池内SQL('p."customerId"')} AND `;
  const [排除, 并入] = await Promise.all([
    prisma.$queryRawUnsafe<{ id: string }[]>(`${头}${排除句}`, 模式),
    整段 ? prisma.$queryRawUnsafe<{ id: string }[]>(`${头}${整段.sql}`, ...整段.values) : Promise.resolve([] as { id: string }[]),
  ]);
  return { 排除: 排除.map((r) => r.id), 并入: 并入.map((r) => r.id) };
}

/**
 * 按客户名找：正常名字（不在公海的、在公海但不是号码型的）全称、简称照旧 contains，客户编号照旧对上。
 * 在公海、号码型名字的：片段命中的排除，整号相等的并进来（`公海名字例外`）。
 */
export async function 客户名或整号(词: string): Promise<Prisma.CustomerWhereInput> {
  const t = 词.trim();
  if (!t) return { id: { in: [] } };
  const 号 = /^(?:no\.?\s*)?0*(\d{1,9})$/i.exec(t);
  const [全, 简] = await Promise.all([公海名字例外("客户", "name", t), 公海名字例外("客户", "shortName", t)]);
  const 编号: Prisma.CustomerWhereInput[] = 号 ? [{ customerNo: Number(号[1]) }] : [];
  return {
    OR: [
      { name: { contains: t }, ...排除id们(全.排除) },
      { shortName: { contains: t }, ...排除id们(简.排除) },
      ...编号,
      ...并入id们([...new Set([...全.并入, ...简.并入])]),
    ],
  };
}

/**
 * 项目关键词：项目名、客户名、简称照旧 contains；客户在公海、对应那一列是号码型名字的，片段命中排除，整号相等并进来。
 * 全局搜索的项目组和 list_projects 共用。
 */
export async function 项目关键词条件(词: string): Promise<Prisma.ProjectWhereInput> {
  // 客户名、简称的例外按客户 id 取（只扫客户表和公海表，不 JOIN 项目表）；项目名的例外按项目 id 取
  const [项目名, 客户名, 简称] = await Promise.all([公海名字例外("项目", "name", 词), 公海名字例外("客户", "name", 词), 公海名字例外("客户", "shortName", 词)]);
  const 客户并入 = [...new Set([...客户名.并入, ...简称.并入])];
  return {
    OR: [
      { name: { contains: 词 }, ...排除id们(项目名.排除) },
      { customer: { name: { contains: 词 } }, ...排除id们(客户名.排除, "customerId") },
      { customer: { shortName: { contains: 词 } }, ...排除id们(简称.排除, "customerId") },
      ...并入id们(项目名.并入),
      ...并入id们(客户并入, "customerId"),
    ],
  };
}

/**
 * 联系人列表 / 全局搜索（Prisma 写法）里联系人电话、微信、号码子表怎么比：所属客户不在公海 = 包含；在公海 = 整号 / 整串相等（见 整号键们）。
 * 比号 = true 时再比子表手机 / WhatsApp / 座机（子表号码联系人ids，走号键表达式索引）。比号 = false（电话藏着的人）只比微信。返回的是 OR 的几项，调用方并进自己的 OR
 */
export const 联系人号码微信条件 = (w: string, 比号: boolean): Promise<Prisma.ContactWhereInput[]> => 按市管仅(() => 联系人号码微信条件本体(w, 比号));
async function 联系人号码微信条件本体(w: string, 比号: boolean): Promise<Prisma.ContactWhereInput[]> {
  const phone = 号码片段(w);
  // 公海那一半不能用 Prisma 的 in / equals：库里存 +86 / +1 带格式的老号要按号键比，微信大小写不同也要整串认；先 raw SQL 取联系人 id 再 id in 交回
  const [ids0, 子表微, 子表号, 主电话, 用户名] = await Promise.all([
    公海联系人整号命中(w, 比号 ? ["phone", "wechat"] : ["wechat"]),
    子表微信联系人ids(w),
    // 子表手机 / WhatsApp / 座机（12-02 1.1）。电话藏着不比号。公海整号、其余包含，都在 子表号码联系人ids 里
    比号 ? 子表号码联系人ids(w) : Promise.resolve([] as string[]),
    // 主电话格按号键比（12-06 B1-4 实操）：库里存「021-5550-0001」带横线，搜框的号码片段是纯数字，Prisma contains 比不上。电话藏着不比
    比号 ? 联系人主电话号键ids(w) : Promise.resolve([] as string[]),
    比号 ? 子表用户名联系人ids(w) : Promise.resolve([] as string[]),
  ]);
  const ids = [...new Set([...ids0, ...子表微, ...子表号, ...主电话, ...用户名])];
  const 段们: Prisma.ContactWhereInput[] = [];
  for (const 段 of 分片(ids)) 段们.push({ id: { in: 段 } });
  return [
    // 像号码的词主电话走上面的号键 id；不像号码的（带字母等）仍按原文包含
    { customer: { pool: null }, OR: [...(比号 && !phone ? [{ phone: { contains: w } }] : []), { wechat: { contains: w } }] },
    ...段们,
  ];
}

/**
 * 联系人主电话（Contact.phone）按号键包含：不在公海的联系人，号码片段对 号键(phone) GLOB（走 Contact_phoneKey2_idx 的 rowid 子查询，同 找人 / 全局搜索）。
 * 公海那一半只认整号，见 公海联系人整号命中。不像号码返回空（调用方照旧按原文比）
 */
export async function 联系人主电话号键ids(词: string): Promise<string[]> {
  const phone = 号码片段(词);
  if (!phone) return [];
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(
    `SELECT t.id FROM "Contact" t WHERE t."deletedAt" IS NULL AND ${池外SQL('t."customerId"')} AND ${联系人号键SQL()}`,
    包含模式(phone),
  );
  return rows.map((r) => r.id);
}

const 散联系人上限 = 2000;
/**
 * 联系人页「未归属联系人」那段的号码条件：电话按号键包含（库里带横线 / 空格也中）；不像号码返回按原文包含。电话藏着的人不要调
 */
export async function 散联系人号码条件(词: string): Promise<Prisma.UnassignedContactWhereInput[]> {
  const phone = 号码片段(词);
  if (!phone) return [{ phone: { contains: 词 } }];
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT id FROM "UnassignedContact" WHERE ${号键SQL('"phone"')} GLOB ? LIMIT ${散联系人上限}`, 包含模式(phone));
  // 先截再经限定层按 ownerId 过滤：命中超过上限时别人名下的行可能挤掉本人的，打一条服务端日志（不带号码）留证
  if (rows.length >= 散联系人上限) console.warn(`[search] 散联系人号码命中达到上限 ${散联系人上限}，结果可能被截断`);
  const 条件: Prisma.UnassignedContactWhereInput[] = [];
  for (const 段 of 分片(rows.map((r) => r.id))) 条件.push({ id: { in: 段 } });
  return 条件;
}

/**
 * 公海客户名下的联系人里，电话（号键整号相等，库里带 +86 / +1 / 空格横杠的老写法照样认）、微信、邮箱（整串相等、不分大小写）命中这个词的联系人 id。
 * 没删的联系人；整号不足 7 位时电话不命中任何行（整号键们 为空）
 */
export async function 公海联系人整号命中(w: string, 列们: readonly ("phone" | "wechat" | "email")[]): Promise<string[]> {
  const 键们 = 列们.includes("phone") ? 整号键们(号码片段(w)) : [];
  const e = 整串模式(w, true);
  const 句: string[] = [], 值: string[] = [];
  if (键们.length) { 句.push(`${号键SQL('t."phone"')} IN (${占位们(键们.length)})`); 值.push(...键们); }
  if (列们.includes("wechat")) { 句.push("t.wechat GLOB ?"); 值.push(e); }
  if (列们.includes("email")) { 句.push("t.email GLOB ?"); 值.push(e); }
  if (!句.length) return [];
  const rows = await prisma.$queryRawUnsafe<{ id: string }[]>(`SELECT t.id FROM "Contact" t WHERE t."deletedAt" IS NULL AND (${句.join(" OR ")}) AND ${池内SQL('t."customerId"')}`, ...值);
  return rows.map((r) => r.id);
}

/** 线索与客户共用号码片段/Unicode字面规则；裸查询仅取ID，最终列表仍走权限限定。 */
export async function 线索关键词条件(raw: unknown, userId?: string): Promise<Prisma.LeadWhereInput> {
  const k = 搜索词(raw);
  if (!k) return {};
  const 藏号 = await 号码藏着(userId);
  const phone = 号码片段(k);
  const pattern = 包含模式(k);
  const parts = ["name", "contact", "email", "industry", "remark"].map(c => `l."${c}" GLOB ?`);
  const values = parts.map(() => pattern);
  if (!藏号) {
    parts.push('l."phone" GLOB ?'); values.push(包含模式(phone ?? k));
    if (phone) { parts.push(`${号键SQL('l."phone"')} GLOB ?`); values.push(包含模式(phone)); }
  }
  const rows = await prisma.$queryRawUnsafe<{id:string}[]>(`SELECT l.id FROM "Lead" l WHERE ${parts.join(" OR ")}`, ...values);
  const chunks: Prisma.LeadWhereInput[] = [];
  for (let i=0;i<rows.length;i+=500) chunks.push({id:{in:rows.slice(i,i+500).map(r=>r.id)}});
  return chunks.length ? {OR:chunks} : {id:{in:[]}};
}
