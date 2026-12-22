/**
 * 开通脚本的第三方账号检查（T-0230，E-1107 第 26 题）：对外售卖的新实例只能用新客户自己的腾讯云 / 钉钉 / 飞书账号，不能沿用别的客户那套。
 *
 * - 查哪里：本进程环境变量（.secret-env 导进来的）+ 要开通的库里的连接配置（entConn.feishu / entConn.dingtalk，拿模板库开通时可能带着旧的）
 * - 没提供 = 留空、不报错，对应功能在设置页显示未配置
 * - 提供了就必须给「已用账号指纹清单」比对：撞上 = 停；没给清单、清单读不了、密文解不开 = 没法证明不是别人那套，也停
 * - 只比指纹（加前缀的 sha256），不看变量名：同一个值换个格子填也认得出。原值不打印、不落盘、不进报错
 * - 操作人 userId、地域、引擎名这类不是账号，也短到能从指纹猜回来，不取指纹
 * 新增第三方账号变量时在 环境账号 里加一行。
 */
import { createHash } from "node:crypto";
import fs from "node:fs";

type 环境 = Record<string, string | undefined>;
type 类 = "腾讯云" | "钉钉" | "飞书";
/** 值 = null：有配置但密文解不开 */
type 账号项 = { 类: 类; 名: string; 值: string | null };

const 环境账号: readonly { 类: 类; 变量: string }[] = [
  { 类: "腾讯云", 变量: "ENT_TENCENT_ASR_SECRET_ID" },
  { 类: "腾讯云", 变量: "ENT_TENCENT_ASR_SECRET_KEY" },
  { 类: "钉钉", 变量: "ENT_DINGTALK_APP_KEY" },
  { 类: "钉钉", 变量: "ENT_DINGTALK_APP_SECRET" },
  { 类: "飞书", 变量: "ENT_FEISHU_APP_ID" },
  { 类: "飞书", 变量: "ENT_FEISHU_APP_SECRET" },
  { 类: "飞书", 变量: "ENT_FEISHU_BOT_APP_ID" },
  { 类: "飞书", 变量: "ENT_FEISHU_BOT_APP_SECRET" },
  { 类: "飞书", 变量: "ENT_FEISHU_BOT_ENCRYPT_KEY" },
  { 类: "飞书", 变量: "ENT_FEISHU_BOT_VERIFICATION_TOKEN" },
];
const 库里字段 = ["appId", "appKey", "appSecret", "encryptKey", "verificationToken"];
const 密文头 = "enc:v1:";

export const 账号指纹 = (值: string): string => createHash("sha256").update(`ent-account:v1:${值.trim()}`, "utf8").digest("hex");

async function 收账号(env: 环境): Promise<账号项[]> {
  const { prisma } = await import("@/lib/prisma");
  const { decryptSecret } = await import("@/lib/settings");
  const 明 = (v: string) => (v.startsWith(密文头) ? decryptSecret(v)?.trim() || null : v);
  const 出: 账号项[] = [];
  for (const { 类, 变量 } of 环境账号) {
    for (const 名 of [`${变量}_ENC`, 变量]) {
      const v = env[名]?.trim();
      if (v) 出.push({ 类, 名: `${类} 环境变量 ${名}`, 值: 名.endsWith("_ENC") && !v.startsWith(密文头) ? null : 明(v) });
    }
  }
  for (const [源, 类] of [["dingtalk", "钉钉"], ["feishu", "飞书"]] as const) {
    const 行 = await prisma.setting.findUnique({ where: { key: `entConn.${源}` } });
    if (!行) continue;
    let c: Record<string, unknown> = {};
    try {
      c = (JSON.parse(行.value) as Record<string, unknown> | null) ?? {};
    } catch {
      出.push({ 类, 名: `${类} 库里连接配置`, 值: null });
    }
    for (const k of 库里字段) {
      const v = c[k];
      if (typeof v === "string" && v.trim()) 出.push({ 类, 名: `${类} 库里连接配置 ${k}`, 值: 明(v.trim()) });
    }
  }
  return 出;
}

/** 清单一行一条：64 位指纹，后面可跟说明；空行和 # 开头的不算。有一行不像指纹就整份不认 */
function 读清单(文件: string): Set<string> | null {
  let 文: string;
  try {
    文 = fs.readFileSync(文件, "utf8");
  } catch {
    return null;
  }
  const 指纹们 = 文.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(/\s+/)[0].toLowerCase());
  return 指纹们.length && 指纹们.every((f) => /^[0-9a-f]{64}$/.test(f)) ? new Set(指纹们) : null;
}

/** 过 = 可以接着开通；话里只有项名，没有值也没有指纹 */
export async function 查第三方账号(清单路径: string | undefined, env: 环境 = process.env): Promise<{ 过: boolean; 话: string[] }> {
  const 项们 = await 收账号(env);
  const 名们 = (x: 账号项[]) => x.map((i) => i.名).join("、");
  if (项们.length) {
    const 解不开 = 项们.filter((i) => i.值 === null);
    if (解不开.length) return { 过: false, 话: [`第三方账号解不开，没法核对是不是新客户自己的：${名们(解不开)}。清掉或用本实例的 auth-secret 重新写，再开通`] };
    if (!清单路径) return { 过: false, 话: [`已填第三方账号（${名们(项们)}），要带 --used-fingerprints <已用账号指纹清单> 核对不是别的客户那套；新客户还没提供就清空这些项再开通`] };
    const 已用 = 读清单(清单路径);
    if (!已用) return { 过: false, 话: ["已用账号指纹清单读不了、是空的或格式不对（一行一条 64 位指纹），不开通"] };
    const 撞 = 项们.filter((i) => 已用.has(账号指纹(i.值!)));
    if (撞.length) return { 过: false, 话: [`第三方账号和已有客户的相同：${名们(撞)}。新实例必须用新客户自己的账号，换掉或清空后再开通`] };
  }
  const 没填 = (["腾讯云", "钉钉", "飞书"] as const).filter((l) => !项们.some((i) => i.类 === l));
  return { 过: true, 话: [...(项们.length ? [`第三方账号已核对，和清单里的都不同（${项们.length} 项）`] : []), ...(没填.length ? [`没提供、留空的第三方账号：${没填.join("、")}（对应功能显示未配置，等新客户自己提供）`] : [])] };
}

/** 在已有客户的实例上出清单用：只读，每行「指纹 项名」，没有原值 */
export async function 出指纹清单(env: 环境 = process.env): Promise<{ 行: string[]; 解不开: string[] }> {
  const 项们 = await 收账号(env);
  return { 行: 项们.filter((i) => i.值 !== null).map((i) => `${账号指纹(i.值!)} ${i.名}`), 解不开: 项们.filter((i) => i.值 === null).map((i) => i.名) };
}
