/**
 * 停付费（T-1813 丁）：财务停着时项目详情的几张卡只能看。这里把各卡收的「能写」旗一律改成不能，
 * 卡本身照原样画；查看、展开、下载的旗不动。装配口 packs/project-cards.tsx 套用。
 */
import type { ComponentProps } from "react";
import type { ProjectContractsCard } from "@/app/(app)/projects/[id]/ProjectContractsCard";
import type { ProjectPaymentsCard } from "@/packs/finance/ui/projects/id/finance/PaymentsCard";
import type { ProjectCommissionCard } from "@/packs/finance/ui/projects/id/ProjectCommission";
import type { ProjectInvoiceCard } from "@/packs/finance/ui/projects/id/ProjectInvoiceCard";

export function 收款只读(p: ComponentProps<typeof ProjectPaymentsCard>): ComponentProps<typeof ProjectPaymentsCard> {
  return {
    ...p,
    能改: false,
    汇率能改: false,
    撤销入口: undefined,
    凭证: p.凭证 && { ...p.凭证, 能确认: false, 能撤销: false, 能传: false, 能管回款: false, 到账截图: undefined },
    归份: p.归份 && { ...p.归份, 可改: [] },
  };
}

export function 发票只读(p: ComponentProps<typeof ProjectInvoiceCard>): ComponentProps<typeof ProjectInvoiceCard> {
  return {
    ...p,
    数据: { ...p.数据, 能写: false, 锁话: null },
    开票: p.开票 && { ...p.开票, 能改意向: false, 能提: false, 能撤: false, 能退: false },
  };
}

export function 提成只读(p: ComponentProps<typeof ProjectCommissionCard>): ComponentProps<typeof ProjectCommissionCard> {
  /* 换过负责人 只用来摆「分配请总管理改」，停着时谁都改不了 */
  return { ...p, t: { ...p.t, 能改: false, 能填底价: false, 能标线下结清: false, 能判待判定: false, 能更正: false, 换过负责人: undefined } };
}

export function 合同只读(p: ComponentProps<typeof ProjectContractsCard>): ComponentProps<typeof ProjectContractsCard> {
  const { 变更 } = p.数据;
  return { ...p, 数据: { ...p.数据, 能写: false, 识别: undefined, 变更: 变更 && { ...变更, 可发起: false } } };
}
