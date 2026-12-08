/** 测试专用开发公钥（不进生产包）：对应私钥 ~/CRM/.license-private-dev.pem，只供测试显式注入验签。 */
import crypto from "node:crypto";

export const 开发公钥 = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEAUcMDN4nmmu/QuaUbHXPeFUqInuILVoCCZ4bmxSUfygQ=
-----END PUBLIC KEY-----`;

// 加载时断言是 ed25519
if (crypto.createPublicKey(开发公钥).asymmetricKeyType !== "ed25519") throw new Error("开发公钥必须是 ed25519");
