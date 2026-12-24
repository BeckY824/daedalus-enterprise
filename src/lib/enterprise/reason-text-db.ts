/** 手填原因的门槛和开关（T-1041）：只在服务端用，算好传给组件（客户端里 新功能开着 恒为假）。在事务外读 */
import { prisma } from "@/lib/prisma";
import { 能力表, 新功能开着 } from "@/lib/capability";
import { 读占位词 } from "./tri-state-db";
import { 原因门槛of, type 原因门槛 } from "./reason-text";

export const 原因填写开着 = (): boolean => 新功能开着(能力表.原因填写);
export const 读原因门槛 = async (): Promise<原因门槛> => 原因门槛of((await 读占位词(prisma)).首条);
