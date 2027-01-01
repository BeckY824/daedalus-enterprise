/** 装机清单（T-1704）：能力键、页面前缀分别归哪个包。没列的键和页面算底座，装机清单关不掉 */
import type { 能力key } from "@/lib/capability-data";
import type { 包名 } from "@/lib/pack-slots";
import { 没装的, 停着的 } from "@/lib/packs-off";

const 包的键: Record<包名, readonly 能力key[]> = {
  财务: ["commission", "finance-mgmt", "invoice-ocr", "multi-contract", "settle-pick", "settle-base-off", "payment-fx", "invoice-by-amount", "receipt-ocr", "finance-board", "contract-ocr", "finance-proof"],
  教练: ["coach-recording", "coach-topic", "recording-star", "script-library", "coach-desk", "skill-score", "playbook"],
  飞书: ["feishu-inbound", "feishu-notice-card"],
  渠道: ["channel"],
  看板: ["review-card"],
};

const 包的页面: Record<包名, readonly string[]> = {
  财务: ["/invoicing", "/shipping"],
  教练: ["/coach-desk", "/coach-preview", "/script-library", "/skill-score"],
  飞书: ["/feishu-inbox"],
  渠道: ["/channels"],
  看板: ["/overview"],
};

export const 键的包: Partial<Record<能力key, 包名>> = Object.fromEntries(
  Object.entries(包的键).flatMap(([包, 键们]) => 键们.map((键) => [键, 包])),
);

/** 这个能力键属于没装的包 */
export function 键没装(key: 能力key): boolean {
  const 包 = 键的包[key];
  return !!包 && 没装的().has(包);
}

/** 这个页面地址属于没装的包。前缀按整段比：/channels/1 算，/channels-x 不算 */
export function 页面没装(pathname: string): boolean {
  return [...没装的()].some((包) => 页面归(包, pathname));
}

const 页面归 = (包: 包名, pathname: string): boolean => 包的页面[包].some((前) => pathname === 前 || pathname.startsWith(前 + "/"));

/** 这一页归哪个停着的包（T-1813）。看板包没有自己的表、停用对它不起作用，不算 */
export function 页面停着(pathname: string): 包名 | undefined {
  return [...停着的()].find((包) => 包 !== "看板" && 页面归(包, pathname));
}
