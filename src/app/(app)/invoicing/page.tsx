import { requireUser } from "@/lib/auth";
import { 读开票页, 读页码, 开票状态们 } from "@/lib/project/invoice-list";
import { 能导核对表 } from "@/lib/project/recon-export";
import NoAccessPage from "@/components/NoAccessPage";
import { 权限组织 } from "@/lib/enterprise/org";
import { 导入拒 } from "@/lib/project/recon-import";
import { 列核对批次, 还有更早写完的 } from "@/lib/project/recon-page";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 读待开申请们 } from "@/lib/project/finance-board/invoice-ask-db";
import InvoicingView from "./InvoicingView";
import InvoiceAskList from "./InvoiceAskList";
import ReconImport from "./ReconImport";
import "./invoicing-page.css";
import "../projects/[id]/finance/finance.css";

export const dynamic = "force-dynamic";

/**
 * 财务「开票」（E-593 一）：全部订单只出 客户、订单号、金额、开票状态，能勾、能取消。
 * 不是财务 / 系统管理员的人打开这个地址给一页「没有权限」的说明（左栏也没有这一项）。读法和范围在 lib/project/invoice-list.ts
 */
export default async function InvoicingPage({ searchParams }: { searchParams: Promise<{ status?: string; keyword?: string; createdFrom?: string; createdTo?: string; page?: string; pageSize?: string }> }) {
  const me = await requireUser();
  const sp = await searchParams;
  const r = await 读开票页(me, { 状态: sp.status, 关键词: sp.keyword, from: sp.createdFrom, to: sp.createdTo, page: 读页码(sp.page, 1), pageSize: sp.pageSize });
  if (!r.ok) return <NoAccessPage 类型={(await 权限组织()) ? "无权限" : "未打开"} 找谁="系统管理员或财务负责人" />;
  const 能导入 = (await 导入拒(me)) === null;
  const 申请们 = await 读待开申请们(me);
  return (
    <InvoicingView
      页名={财务板块开着() ? "财务" : "开票"}
      行={r.行}
      开票申请={申请们 ? <InvoiceAskList 行={申请们} /> : undefined}
      总数={r.总数}
      页={r.页}
      每页={r.每页}
      能勾={r.能勾}
      有开票金额列={r.有开票金额列}
      去勾选={r.去勾选}
      费用显={r.费用显}
      算式={r.算式}
      能导核对表={await 能导核对表(me)}
      导入核对表={能导入 ? <ReconImport 批次们={await 列核对批次(me)} 还有更早={await 还有更早写完的(me)} /> : undefined}
      条件={{ keyword: (sp.keyword ?? "").slice(0, 100), status: (开票状态们 as readonly string[]).includes(sp.status ?? "") ? (sp.status ?? "") : "", createdFrom: sp.createdFrom ?? "", createdTo: sp.createdTo ?? "" }}
    />
  );
}
