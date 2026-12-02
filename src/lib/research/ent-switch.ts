/**
 * 企业版组织级开关「客户背调」：默认关（没存过 = 关），系统管理员在「设置 → AI 接入」里打开。
 * 关着时：客户详情背调卡、首页背调入口都不摆，服务端发起（stream.ts）直接挡「背调未开启」。
 * 只管企业版；桌面端不受它影响（调用方先判 企业版()）。
 */
import { getSetting, setSetting } from "../settings";

const KEY = "entResearchOn";

import { 背调未开话 } from "./stream-texts";
export { 背调未开话 };

export async function 客户背调开着(): Promise<boolean> {
  const s = await getSetting<{ 开?: boolean }>(KEY);
  return s?.开 === true;
}

export async function 设客户背调(开: boolean): Promise<void> {
  await setSetting(KEY, { 开 });
}
