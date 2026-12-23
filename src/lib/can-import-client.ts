"use client";

import { createContext, useContext } from "react";

/**
 * 本人能不能导入客户（T-0944）：外壳按服务端 能导入（enterprise/import-perm.ts，和导入最后一步同一处）的结论放进来。
 * 不能导入的人往 X³ 框里粘名单，不问「要切成客户吗」，照普通文字发。只管摆不摆，真导入时服务端另判。没放 = 能（改前的样子）
 */
const Ctx = createContext(true);
export const 能导入Provider = Ctx.Provider;
export const useCanImport = (): boolean => useContext(Ctx);
