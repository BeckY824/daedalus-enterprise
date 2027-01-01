import { 名字打码页 } from "@/lib/enterprise/name-mask";
import { requireUser } from "@/lib/auth";
import { 读开票页, 读页码, 开票状态们 } from "@/packs/finance/lib/invoice-list";
import { 能导核对表 } from "@/packs/finance/lib/recon-export";
import NoAccessPage from "@/components/NoAccessPage";
import { PageHead } from "@/components/ui";
import { 权限组织 } from "@/lib/enterprise/org";
import { 导入拒 } from "@/packs/finance/lib/recon-import";
import { 列核对批次, 还有更早写完的 } from "@/packs/finance/lib/recon-page";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 读待开申请们 } from "@/packs/finance/lib/board/invoice-ask-db";
import { 读财务待办 } from "@/packs/finance/lib/board/board-todo";
import { 读财务总览 } from "@/packs/finance/lib/board/board-sum";
import InvoicingView, { FinanceTabs } from "@/packs/finance/ui/invoicing/InvoicingView";
import Todo from "@/packs/finance/ui/invoicing/board/Todo";
import Overview from "@/packs/finance/ui/invoicing/board/Overview";
import Batches from "@/packs/finance/ui/invoicing/board/Batches";
import InvoiceAskList from "@/packs/finance/ui/invoicing/InvoiceAskList";
import ReconImport from "@/packs/finance/ui/invoicing/ReconImport";
import "@/packs/finance/ui/invoicing/invoicing-page.css";
import "@/packs/finance/ui/invoicing/board/todo.css";
import "@/packs/finance/ui/invoicing/board/drawer.css";
import TodoFocus from "@/packs/finance/ui/invoicing/board/TodoFocus";
import { 认待办目标, 说办不了 } from "@/packs/finance/lib/board/todo-target";
import "@/packs/finance/ui/invoicing/board/overview.css";
import "@/packs/finance/ui/invoicing/board/batches.css";
import "../projects/[id]/contract-card.css"; // 待办面板里那张参考底价卡的排版
import "@/packs/finance/ui/projects/id/finance/finance.css";

export const dynamic = "force-dynamic";

/**
 * 财务「开票」（E-593 一）：全部订单只出 客户、订单号、金额、开票状态，能勾、能取消。
 * 财务板块开着时页名叫「财务」，分页签 ?tab=待办（默认）/ 总览 / 批次 / 开票；「开票」就是原来整页。
 * 不是财务 / 系统管理员的人打开这个地址给一页「没有权限」的说明（左栏也没有这一项）。读法和范围在 packs/finance/lib/invoice-list.ts
 */
async function InvoicingPage({ searchParams }: { searchParams: Promise<{ status?: string; keyword?: string; createdFrom?: string; createdTo?: string; page?: string; pageSize?: string; tab?: string; todo?: string }> }) {
  const me = await requireUser();
  const sp = await searchParams;
  const r = await 读开票页(me, { 状态: sp.status, 关键词: sp.keyword, from: sp.createdFrom, to: sp.createdTo, page: 读页码(sp.page, 1), pageSize: sp.pageSize });
  if (!r.ok) return <NoAccessPage 类型={(await 权限组织()) ? "无权限" : "未打开"} 找谁="系统管理员或财务负责人" />;
  const 板块 = 财务板块开着();
  const 页 = !板块 ? null : sp.tab === "总览" || sp.tab === "批次" || sp.tab === "开票" ? sp.tab : "待办";
  if (页 && 页 !== "开票") {
    const 待办 = 页 === "待办" ? await 读财务待办(me) : null;
    const 目标 = 认待办目标(待办, sp.todo);
    return (
      <div className="wmod-page wmod-ctl">
        <PageHead title="财务" titleAside={<FinanceTabs 当前={页} />} />
        {页 === "待办" && sp.todo && <TodoFocus key={sp.todo} {...(目标?.在 ? 目标 : { 类: 目标?.类, 在: false, ...(await 说办不了(me, 待办, sp.todo)) })} />}
        {页 === "待办" ? <Todo 数据={待办} /> : 页 === "总览" ? <Overview 数据={await 读财务总览(me)} /> : <Batches />}
      </div>
    );
  }
  const 能导入 = (await 导入拒(me)) === null;
  const 申请们 = await 读待开申请们(me);
  return (
    <InvoicingView
      页名={板块 ? "财务" : "开票"}
      页签={页 ? <FinanceTabs 当前="开票" /> : undefined}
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

export default 名字打码页(InvoicingPage);
