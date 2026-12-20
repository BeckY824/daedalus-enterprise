"use client";

import { createContext, useContext } from "react";

/**
 * 条线总管理页头的只读徽章「当前范围：某业务线」（1214A-ui25 T-0275）要的那个业务线名。
 * 布局（app/(app)/layout.tsx）按业务角色算好放进来：只有业务角色是条线总管理、又挂了业务线的人有值，别人 null。
 * 用的是布局本来就读的组织（权限组织），不加查询；没被 Provider 包住（单测渲染、别的壳）= null = 不摆。
 */
const Ctx = createContext<string | null>(null);
export const 条线范围Provider = Ctx.Provider;
export function useLineScope(): string | null {
  return useContext(Ctx);
}
