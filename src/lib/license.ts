/**
 * 企业版授权文件：读取 + Ed25519 验签。
 *
 * 文件是一个 JSON：{ "授权": "<授权内容的 JSON 字符串>", "签名": "<base64>" }。
 * 签的是「授权」这个字符串经 JSON 解析后的值按 UTF-8 编码的字节；验签用同一个解析出来的字符串，
 * 内层 JSON 不会重新序列化，所以不存在键序 / 空白导致验不过的问题。
 * 外层 JSON 若有重复键，JSON.parse 取最后一个，验签验的也是这个最后一个，二者一致；篡改后签名对不上。
 * 公钥内置在这里（正式公钥），私钥不进仓库（正式私钥 ~/CRM/.license-private-prod.pem，开发私钥 ~/CRM/.license-private-dev.pem）。
 *
 * 只做读取和验签，不碰数据库、不接任何业务入口。
 * 缺失、读不了、签名不对、格式坏都返回明确状态，由调用方（能力注册表）决定怎么降级。
 * 「到期」字段只用于设置页显示，不参与任何判定（L1j：不做到期自动失效）。
 * 除「有效」外一律按现状能力处理，绝不全开；只有签名有效且 试验田 === true 才全开。
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

/** 授权内容。null 一律表示「不限」。 */
export type 授权 = {
  版本: 1;
  /** 授权给谁，只做显示，不进逻辑 */
  客户: string;
  /** 席位上限，null 不限 */
  席位: number | null;
  /** 到期时刻（ISO 字符串），null 不到期 */
  到期: string | null;
  /** 每月点数额度，null 不限 */
  点数月额: number | null;
  /** true 只记账不拦截（试验田）；false 余额不足就拦 */
  点数只记账: boolean;
  /** 单人单日点数上限（北京日界，已冻结 + 已结算）；不写或 null 不限。只在计量模式下生效 */
  单人单日点数上限?: number | null;
  /** 启用的功能名；含 "*" 表示全开 */
  启用功能: string[];
  /** 签发时刻（ISO 字符串） */
  签发时间: string;
  /** 试验田授权：全开、不限席位和到期。必须严格是布尔值，字符串 "false" 之类按格式错误 */
  试验田?: boolean;
};

export type 授权状态 =
  | { 状态: "有效"; 授权: 授权 }
  | { 状态: "缺失"; 原因: string }
  | { 状态: "读不了"; 原因: string }
  | { 状态: "签名不对"; 原因: string }
  | { 状态: "格式错误"; 原因: string };

/** 内置公钥（SPKI PEM）：正式公钥，对应私钥只在我方本机（~/CRM/.license-private-prod.pem），不进仓库。 */
export const 内置公钥 = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAKz1O+kHEy1KZMij9t9HHa56/4HLoQDN8sjrx07sONc8=
-----END PUBLIC KEY-----`;

/** 开发公钥（对应私钥 ~/CRM/.license-private-dev.pem）：不再是默认，只供测试显式注入；生产验签不认它签的文件。 */
export const 开发公钥 = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAUcMDN4nmmu/QuaUbHXPeFUqInuILVoCCZ4bmxSUfygQ=
-----END PUBLIC KEY-----`;

/** 加载时断言内置公钥是 ed25519，否则直接抛错（不会静默验成别的算法） */
function 断言公钥是ed25519(pem: string): void {
  const 类型 = crypto.createPublicKey(pem).asymmetricKeyType;
  if (类型 !== "ed25519") throw new Error(`内置授权公钥必须是 ed25519，实际是 ${类型 ?? "未知"}`);
}
断言公钥是ed25519(内置公钥);
断言公钥是ed25519(开发公钥);

/**
 * 授权文件位置：ENT_LICENSE_PATH → CRM_DATA_DIR/license.json → DATABASE_URL 所在目录/license.json。
 * 都没有就返回 null（不再退到当前目录，避免读到工作目录里别的文件）。写法参照 附件目录()。
 */
export function 授权文件路径(): string | null {
  const 指定 = process.env.ENT_LICENSE_PATH;
  if (指定) return 指定;
  const 数据 = process.env.CRM_DATA_DIR;
  if (数据) return path.join(数据, "license.json");
  const url = process.env.DATABASE_URL ?? "";
  const 库 = url.startsWith("file:") ? url.slice(5).split("?")[0] : "";
  return 库 ? path.join(path.dirname(path.resolve(库)), "license.json") : null;
}

/** 签发（只给脚本和测试用；私钥由调用方传入，运行时代码不会调它） */
export function 签发授权(内容: 授权, 私钥pem: string): string {
  const 授权串 = JSON.stringify(内容);
  const 签名 = crypto.sign(null, Buffer.from(授权串, "utf8"), 私钥pem).toString("base64");
  return JSON.stringify({ 授权: 授权串, 签名 });
}

function 是授权(x: unknown): x is 授权 {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  const 数或空 = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0);
  const 时刻或空 = (v: unknown) => v === null || (typeof v === "string" && !Number.isNaN(Date.parse(v)));
  return (
    o.版本 === 1 &&
    typeof o.客户 === "string" &&
    数或空(o.席位) &&
    时刻或空(o.到期) &&
    数或空(o.点数月额) &&
    typeof o.点数只记账 === "boolean" &&
    (o.单人单日点数上限 === undefined || o.单人单日点数上限 === null || (typeof o.单人单日点数上限 === "number" && Number.isSafeInteger(o.单人单日点数上限) && o.单人单日点数上限 > 0)) &&
    (o.试验田 === undefined || typeof o.试验田 === "boolean") &&
    Array.isArray(o.启用功能) &&
    o.启用功能.every((f) => typeof f === "string") &&
    typeof o.签发时间 === "string" &&
    !Number.isNaN(Date.parse(o.签发时间))
  );
}

/** 验一段文件文本。不读盘，测试和读授权共用。公钥参数只供测试使用，运行时代码一律用内置公钥。 */
export function 验授权文本(文本: string, 公钥pem: string = 内置公钥): 授权状态 {
  let 外: unknown;
  try {
    外 = JSON.parse(文本);
  } catch {
    return { 状态: "格式错误", 原因: "授权文件不是合法 JSON" };
  }
  const o = 外 as { 授权?: unknown; 签名?: unknown } | null;
  if (!o || typeof o.授权 !== "string" || typeof o.签名 !== "string") {
    return { 状态: "格式错误", 原因: "授权文件缺少「授权」或「签名」字段" };
  }
  let 签名对 = false;
  try {
    const 签名字节 = Buffer.from(o.签名, "base64");
    // ed25519 签名固定 64 字节，长度不对直接判不对
    签名对 = 签名字节.length === 64 && crypto.verify(null, Buffer.from(o.授权, "utf8"), 公钥pem, 签名字节);
  } catch {
    签名对 = false;
  }
  if (!签名对) return { 状态: "签名不对", 原因: "授权文件签名验证失败（被改动或不是本产品签发）" };
  let 内: unknown;
  try {
    内 = JSON.parse(o.授权);
  } catch {
    return { 状态: "格式错误", 原因: "授权内容不是合法 JSON" };
  }
  if (!是授权(内)) return { 状态: "格式错误", 原因: "授权内容字段不全或类型不对" };
  return { 状态: "有效", 授权: 内 };
}

/** 读授权文件并验签。文件不在 → 缺失；在但读不了（权限、是目录以外的 IO 错误等）→ 读不了；不抛错。公钥参数只供测试使用。 */
export function 读授权(选项: { 路径?: string; 公钥?: string } = {}): 授权状态 {
  const 路径 = 选项.路径 ?? 授权文件路径();
  if (!路径) {
    return { 状态: "缺失", 原因: "没有找到授权文件位置：未设置 ENT_LICENSE_PATH、CRM_DATA_DIR，DATABASE_URL 也不是 file: 路径" };
  }
  let 文本: string;
  try {
    文本 = fs.readFileSync(路径, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return { 状态: "缺失", 原因: `没有授权文件：${路径}` };
    return { 状态: "读不了", 原因: `授权文件读不了（${code ?? "未知错误"}）：${路径}` };
  }
  return 验授权文本(文本, 选项.公钥 ?? 内置公钥);
}

/** 试验田授权内容：全开、不限席位和到期、点数只记账 */
export function 试验田授权(客户: string, 签发时间: string): 授权 {
  return { 版本: 1, 客户, 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间, 试验田: true };
}
