/**
 * 企业版授权文件：读取 + Ed25519 验签。
 *
 * 文件是一个 JSON：{ "授权": "<授权内容的 JSON 字符串>", "签名": "<base64>" }。
 * 签的是「授权」那个字符串的原样字节，不做重新序列化，所以不存在键序 / 空白导致验不过的问题。
 * 公钥内置在这里，私钥不进仓库（开发用私钥在 ~/CRM/.license-private-dev.pem，正式签发另行保管）。
 *
 * 只做读取和验签，不碰数据库、不接任何业务入口。
 * 缺失、签名不对、过期、格式坏都返回明确状态，由调用方（能力注册表）决定怎么降级。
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
  /** true 只记账不拦截（CGM 试验田）；false 余额不足就拦 */
  点数只记账: boolean;
  /** 启用的功能名；含 "*" 表示全开 */
  启用功能: string[];
  /** 签发时刻（ISO 字符串） */
  签发时间: string;
  /** 试验田授权（CGM）：全开、不限席位和到期 */
  试验田?: boolean;
};

export type 授权状态 =
  | { 状态: "有效"; 授权: 授权 }
  | { 状态: "缺失"; 原因: string }
  | { 状态: "签名不对"; 原因: string }
  | { 状态: "过期"; 原因: string; 授权: 授权 }
  | { 状态: "格式错误"; 原因: string };

/** 内置公钥（SPKI PEM）。开发钥对；正式签发前由 L0 换成正式公钥。 */
export const 内置公钥 = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAUcMDN4nmmu/QuaUbHXPeFUqInuILVoCCZ4bmxSUfygQ=
-----END PUBLIC KEY-----`;

/** 授权文件位置：ENT_LICENSE_PATH 优先，否则 CRM_DATA_DIR/license.json，再否则当前目录 license.json */
export function 授权文件路径(): string {
  const 指定 = process.env.ENT_LICENSE_PATH;
  if (指定) return 指定;
  return path.join(process.env.CRM_DATA_DIR || process.cwd(), "license.json");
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
    Array.isArray(o.启用功能) &&
    o.启用功能.every((f) => typeof f === "string") &&
    typeof o.签发时间 === "string" &&
    !Number.isNaN(Date.parse(o.签发时间))
  );
}

/** 验一段文件文本。不读盘，测试和读授权共用。 */
export function 验授权文本(文本: string, 公钥pem: string = 内置公钥, 现在: number = Date.now()): 授权状态 {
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
    签名对 = crypto.verify(null, Buffer.from(o.授权, "utf8"), 公钥pem, Buffer.from(o.签名, "base64"));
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
  // 试验田授权：不看到期
  if (!内.试验田 && 内.到期 !== null && Date.parse(内.到期) <= 现在) {
    return { 状态: "过期", 原因: `授权已于 ${内.到期} 到期`, 授权: 内 };
  }
  return { 状态: "有效", 授权: 内 };
}

/** 读授权文件并验签。文件不在 → 缺失；不抛错。 */
export function 读授权(选项: { 路径?: string; 公钥?: string; 现在?: number } = {}): 授权状态 {
  const 路径 = 选项.路径 ?? 授权文件路径();
  let 文本: string;
  try {
    文本 = fs.readFileSync(路径, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return { 状态: "缺失", 原因: `没有授权文件：${路径}` };
    return { 状态: "缺失", 原因: `授权文件读不了（${code ?? "未知错误"}）：${路径}` };
  }
  return 验授权文本(文本, 选项.公钥 ?? 内置公钥, 选项.现在);
}

/** CGM 试验田授权内容：全开、不限席位和到期、点数只记账 */
export function 试验田授权(客户: string, 签发时间: string): 授权 {
  return { 版本: 1, 客户, 席位: null, 到期: null, 点数月额: null, 点数只记账: true, 启用功能: ["*"], 签发时间, 试验田: true };
}
