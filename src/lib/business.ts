/**
 * 业务配置的服务端读写。类型、默认值与合并逻辑在 business-config.ts（不依赖数据库，客户端也能引）。
 */
import { getSetting, setSetting } from "./settings";
import { 合着存设置 } from "./settings-merge-save";
import { BUSINESS_KEY, mergeBusiness, 企业版锁定, 企业版默认业务, type BusinessConfig } from "./business-config";
import { 有规矩 } from "@/lib/house-rules";

export * from "./business-config";

/** 企业版读出来先换默认职位 / 简介、再锁住模版和项目模式（business-config.ts 企业版锁定） */
export async function getBusiness(): Promise<BusinessConfig> {
  return 读成业务(await getSetting<Partial<BusinessConfig>>(BUSINESS_KEY));
}
function 读成业务(原: Partial<BusinessConfig> | null): BusinessConfig {
  const b = mergeBusiness(原);
  return 有规矩("部署") ? 企业版锁定(企业版默认业务(b)) : b;
}
/** 设置页那张表单存：和打开时看到的、库里最新的三方合（T-1594） */
export const 合着存业务 = (我: BusinessConfig, 看到的: BusinessConfig | undefined, 叫: (路: string[]) => string, 验: (新: BusinessConfig) => string | null) =>
  合着存设置<BusinessConfig>(BUSINESS_KEY, 我, 看到的, {
    读: (x) => 读成业务(x as Partial<BusinessConfig> | null), 摊: (v) => ({ ...v }), 叫, 验,
    收: (合) => { const b = mergeBusiness(合 as Partial<BusinessConfig>); return 有规矩("部署") ? 企业版锁定(b) : b; },
  });

export async function saveBusiness(cfg: BusinessConfig): Promise<void> {
  const b = mergeBusiness(cfg);
  await setSetting(BUSINESS_KEY, 有规矩("部署") ? 企业版锁定(b) : b);
}
