/**
 * 核对表导入的批次账（T-0576）：财务的业务角色是只读管理员，写 EntImportBatch / EntImportRow 会被写库守卫（team-scope.ts 只读拦）挡下。
 * 这一段里只放这两张表，包在里面写别的表照样拦；身份已在 recon-batch.ts 里按 导入拒 判过；切换视图照样拦（视图拦 在前、不看这里）。
 */
import { 全进程上下文 } from "@/lib/process-als";

const 核对写这段 = 全进程上下文<true>("核对写");
const 账表 = new Set(["EntImportBatch", "EntImportRow"]);
export const 核对写 = <T>(fn: () => Promise<T>): Promise<T> => 核对写这段.run(true, async () => await fn());
export const 核对账放行 = (model?: string): boolean => !!model && 账表.has(model) && 核对写这段.getStore() === true;
