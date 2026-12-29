/**
 * 能力注册表的授权读取（P2 生产启动接线）：把 license.ts 的 读授权（读文件 + 验签）包一层缓存，
 * 在 instrumentation.ts 启动时注入给 capability.ts 的 注入授权读取。
 *
 * 缓存：按请求时比授权文件的 mtime + inode + 大小 + 路径，没变就用上次的结果（不轮询、不起钟）；变了 / 文件出现 / 消失 立刻重读验签。
 * 读失败、验签失败一律返回「缺失」或 读授权 自己给的无效状态，不抛（能力() 本身也兜了一层）。
 * c2 现无授权文件 → 缺失 → 现状能力，新增 key 仍关。
 */
import fs from "node:fs";
import { 读授权, 授权文件路径 } from "@/lib/license";
import type { 授权状态 } from "@/lib/license";

type 缓存项 = { 路径: string | null; 戳: string; 状态: 授权状态 };
let 缓存: 缓存项 | null = null;
let 已打过有效日志 = false;

export function 清能力授权缓存() {
  缓存 = null;
  已打过有效日志 = false;
}

/** 当前文件指纹：mtime + inode + 大小；文件不在 / stat 不了 = "无" */
function 指纹(路径: string | null): string {
  if (!路径) return "无路径";
  try {
    const s = fs.statSync(路径);
    return `${s.mtimeMs}:${s.ino}:${s.size}`;
  } catch {
    return "无";
  }
}

/** 授权读取（同步）：mtime 没变走缓存，变了重读验签。绝不抛。 */
export function 带缓存读授权(选项: { 公钥?: string } = {}): 授权状态 {
  try {
    const 路径 = 授权文件路径();
    const 戳 = 指纹(路径);
    if (缓存 && 缓存.路径 === 路径 && 缓存.戳 === 戳) return 缓存.状态;
    const 状态 = 读授权({ 路径: 路径 ?? undefined, 公钥: 选项.公钥 });
    缓存 = { 路径, 戳, 状态 };
    if (状态.状态 === "有效" && !已打过有效日志) {
      已打过有效日志 = true;
      const 模式 = 状态.授权.试验田 === true ? "试验田" : "按授权";
      console.info(`[授权] 读到有效授权：模式 ${模式}，启用 ${状态.授权.启用功能.length} 项`);
    }
    return 状态;
  } catch (e) {
    return { 状态: "缺失", 原因: `读授权出错：${e instanceof Error ? e.message : String(e)}` };
  }
}

/** 启动时调一次：把带缓存的读取注入能力注册表。返回还原函数（测试用）。公钥参数只供测试使用，启动处不传（用内置公钥）。 */
export async function 接上能力授权(选项: { 公钥?: string } = {}): Promise<() => void> {
  const { 注入授权读取 } = await import("@/lib/capability");
  // 一口气连着判很多次（同一段同步代码里）只看一次盘，这段跑完就作废，下次照旧现看（T-1575：渠道页一次判几十万回，全花在 stat 上）
  let 本拍: 授权状态 | null = null;
  return 注入授权读取(() => {
    if (!本拍) {
      本拍 = 带缓存读授权(选项);
      queueMicrotask(() => { 本拍 = null; });
    }
    return 本拍;
  });
}
