/**
 * 生成企业版授权的 ed25519 正式钥对（只在我方本机跑一次）。
 *
 *   node scripts/license-keygen.mjs [--out <私钥路径，默认 ~/CRM/.license-private-prod.pem>]
 *
 * - 私钥写到仓库外（权限 0600），已存在就拒绝覆盖；私钥内容绝不打印、不进仓库
 * - 只打印公钥（SPKI PEM）和指纹（SPKI DER 的 sha256 前 16 位十六进制），公钥换进 src/lib/license.ts 的 内置公钥
 * 退出码：0 成功；1 私钥文件已存在或写失败；2 用法不对
 */
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const 正式私钥默认路径 = path.join(os.homedir(), "CRM", ".license-private-prod.pem");

export function 公钥指纹(公钥pem) {
  const der = crypto.createPublicKey(公钥pem).export({ type: "spki", format: "der" });
  return crypto.createHash("sha256").update(der).digest("hex").slice(0, 16);
}

/** 生成并落盘；返回公钥 PEM 和指纹，不返回私钥 */
export function 生成钥对(私钥路径) {
  if (fs.existsSync(私钥路径)) throw new Error(`私钥文件已存在，拒绝覆盖：${私钥路径}`);
  const { publicKey, privateKey } = crypto.generateKeyPairSync("ed25519");
  const 私 = privateKey.export({ type: "pkcs8", format: "pem" });
  // wx：已存在则失败（防竞态覆盖）；0600 只有本人可读写
  fs.writeFileSync(私钥路径, 私, { flag: "wx", mode: 0o600 });
  const 公 = publicKey.export({ type: "spki", format: "pem" }).toString().trim();
  return { 公钥: 公, 指纹: 公钥指纹(公) };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const a = process.argv.slice(2);
  let 路径 = 正式私钥默认路径;
  if (a.length === 2 && a[0] === "--out") 路径 = path.resolve(a[1]);
  else if (a.length) {
    console.error("用法：node scripts/license-keygen.mjs [--out <私钥路径>]");
    process.exit(2);
  }
  try {
    const r = 生成钥对(路径);
    console.log(`私钥已写入：${路径}（0600，内容不打印，不要提交）`);
    console.log(`公钥指纹（前 16 位）：${r.指纹}`);
    console.log(r.公钥);
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e));
    process.exit(1);
  }
}
