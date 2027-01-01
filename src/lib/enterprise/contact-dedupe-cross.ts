/** 跨类型查重的比法（从 contact-dedupe.ts 挪出，给文件行数让路）：跨类比的键、几句裸 SQL；跨类查 本身留在那边 */
import { 号键SQL } from "@/lib/biz-core/phone-dedupe";
import { 全角转半角 } from "@/lib/fullwidth";
import { 有邮箱SQL } from "./contact-dedupe-contact";
import { 通号键 } from "@/lib/biz-core/customer-v2";

/** 像电话的：只有数字和 + - ( ) . 这些分隔符，数字 5–20 位（同座机、WhatsApp 的位数） */
function 像电话(s: string): boolean {
  if (!/^\+?[\d\-()（）.－—–]+$/.test(s)) return false;
  const n = s.replace(/\D/g, "").length;
  return n >= 5 && n <= 20;
}

/**
 * 跨类型比的键（11-20）：全角转半角（数字、字母、＋、．、＠）、去掉所有空白、转小写、去掉开头的 @（Telegram 用户名的写法）；
 * 像电话的再按 通号键 规整（+86 / 0086 去掉、+86 区号座机换回 0 开头、国外号去掉 +），和手机号的键（验号码 的 键）同一个空间；别的就是这一串。
 * 两边都只拿原值算这一个键（不用各类型自己的键：自定类型的键去了分隔符，拿它比会一头查得到一头查不到）。
 * 电话 = 是不是按电话规整的（电话那一路还要认库里带 86 的老写法，见 号键变体）
 */
export function 跨类键(原: string): { 键: string; 电话: boolean } {
  const s = 全角转半角(原).replace(/\s+/g, "").toLowerCase().replace(/^@+/, "");
  if (!s) return { 键: "", 电话: false };
  return 像电话(s) ? { 键: 通号键(s), 电话: true } : { 键: s, 电话: false };
}

/** 号码子表里 numberKey 不等于 跨类键 的几类（Telegram 键去了 @、自定类型键去了分隔符）：跨类型比的时候按 value 现算 */
export const 按原值比的种类SQL = `("kind" = 'telegram' OR ("kind" >= 'custom:' AND "kind" < 'custom;'))`;

export const 占位 = (n: number) => Array.from({ length: n }, () => "?").join(", ");

/**
 * 跨类型查重的几句裸 SQL（导出给用例看查询计划，tests/ent-contact-dedupe.test.ts）。客户、档案那几句不带回收站条件：
 * 「deletedAt IS NULL」、「customerId IN (没删的客户)」一加，SQLite 就改走 deletedAt 索引、表达式索引不用了（审查实测 85–165ms），
 * 查出来以后再按客户删没删滤（滤回收站）
 */
export const 跨类SQL = {
  /**
   * 客户档案邮箱 / 微信 / 阿里国际站ID 原样比：走 048 的三个表达式索引。拆成三句 UNION（写成一句 OR，SQLite 整表扫，13ms）；
   * 阿里国际站ID 在 c2 上全空，ANALYZE 的统计让它那句走整表（约 4ms），不强指索引（老库没有 048 时 INDEXED BY 会报错）
   */
  档案原样: (n: number) =>
    (["email", "wechat", "alibabaId"] as const).map((列) => `SELECT "customerId" AS id FROM "CustomerExtra" WHERE lower(trim("${列}")) IN (${占位(n)})`).join(" UNION "),
  /** 客户档案微信格、WhatsApp 格按号键比（只有像电话的号查；带分隔符的老写法也认）：走 156 的号键索引 */
  档案号键: (n: number) =>
    (["wechat", "whatsapp"] as const).map((列) => `SELECT "customerId" AS id FROM "CustomerExtra" WHERE ${号键SQL(`"${列}"`)} IN (${占位(n)})`).join(" UNION "),
  /**
   * 联系人电话、微信格（像电话的号）：电话按号键走 142 的 Contact_phoneKey2_idx；微信格先原样比、带分隔符的老写法再按号键比
   * （两半各走 20261223165100 的一条索引，少一条就整表扫）。也不带回收站条件（带上就改走 deletedAt 索引），查出来再滤
   */
  联系人号键: (号键n: number, 原样n: number) =>
    `SELECT "id", "customerId", "deletedAt" FROM "Contact" WHERE ${号键SQL('"phone"')} IN (${占位(号键n)}) UNION ` +
    `SELECT "id", "customerId", "deletedAt" FROM "Contact" WHERE lower(trim("wechat")) IN (${占位(原样n)}) OR ("wechat" GLOB '*[^0-9a-zA-Z_@.]*' AND ${号键SQL('"wechat"')} IN (${占位(号键n)}))`,
  /**
   * 联系人老三格比文字号（微信号、邮箱；4 个参数都是同一个键）：四半各走一条索引，少一条就整表扫。
   * 电话格不分大小写分两半：键本来就是小写，没有大写字母的行直接按号键比（142），有大写字母的才转小写比（20261223173000）
   */
  联系人文字号: `SELECT "id", "customerId", "deletedAt" FROM "Contact" WHERE (${有邮箱SQL}lower(trim("email")) = ?) OR lower(trim("wechat")) = ?` +
    ` OR ${号键SQL('"phone"')} = ? OR ("phone" GLOB '*[A-Z]*' AND lower(${号键SQL('"phone"')}) = ?)`,
} as const;
