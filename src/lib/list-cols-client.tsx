"use client";

import { createContext, useContext } from "react";

/**
 * 管理员给各列表设的默认显示列（1214A，lib/enterprise/list-cols.ts 算好）：{ DataList 的 页: 列键清单 }。
 * 布局（app/(app)/layout.tsx）按当前人算好放进来，已按角色挑好、已去掉字段权限看不到的列；DataList 在「没自己调过列」时用它当默认。
 * 没被 Provider 包住（单测渲染、别的壳）或这个页没设 = undefined = 列表照旧。
 */
const Ctx = createContext<Record<string, string[]>>({});
export const 列表默认列Provider = Ctx.Provider;
export function useAdminDefaultCols(页: string): string[] | undefined {
  return useContext(Ctx)[页];
}
