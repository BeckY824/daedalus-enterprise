"use client";

import { createContext, useContext } from "react";

/**
 * 公司关掉了「自动分配」（付费开关 auto-assign，T-0811）：外壳按服务端结论放进来，查重撞公海那个键据此写「领取并指定分配」。
 * 只管字面：领取框打开时、真领那一刻服务端都另判。没放 = 开着（改前的样子）
 */
const Ctx = createContext(false);
export const 自动分配关Provider = Ctx.Provider;
export const useAutoAssignOff = (): boolean => useContext(Ctx);
