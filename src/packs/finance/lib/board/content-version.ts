/** 只在服务端用：states.ts 界面也引，node:crypto 不能放那里 */
import { createHmac } from "node:crypto";
import { readSecretStrict } from "@/lib/secret";

/**
 * 财务放行、生产备好时比对「页面上看到的那一版」（T-1056）：发货单内容的摘要，服务端重算比对。
 * 浏览器只拿摘要，收货人、电话、地址原文不跟着发；带钥匙，拿摘要也试不出号码
 */
export const 内容版本 = (单: { content: string | null; method: string | null; address: string | null; receiverName: string | null; receiverPhone: string | null; expectedAt: Date | null; requestedAt: Date | null }): string =>
  createHmac("sha256", `ship-version:${readSecretStrict()}`)
    .update(JSON.stringify([单.content, 单.method, 单.address, 单.receiverName, 单.receiverPhone, 单.expectedAt?.getTime() ?? null, 单.requestedAt?.getTime() ?? null]))
    .digest("hex");
