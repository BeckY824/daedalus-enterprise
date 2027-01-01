import { notFound } from "next/navigation";
import { requireUser, 岗位登录人 } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 能办, 能看发货待办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project-core/finance-board/switch";
import { 岗位发货单们 } from "@/packs/finance/lib/board/shipment-read";
import { 我的停下通知 } from "@/packs/finance/lib/board/stop-notice";
import { 页面状态选项 } from "@/lib/enterprise/status-dict-read";
import { S左栏返回 } from "@/components/BackToList";
import ShipList, { type 待办行 } from "@/packs/finance/ui/shipping/ShipList";
import StopNotices from "@/packs/finance/ui/shipping/StopNotices";
import "@/packs/finance/ui/shipping/ship-list.css";

export const dynamic = "force-dynamic";

const 北京 = (d: Date | null, 长: number) => (d ? new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 长) : null);

/** 发货待办（T-1056）：生产、发运名单里的人和系统管理员各看各的按钮 */
export default async function ShippingPage() {
  if (!财务板块开着()) notFound();
  const 岗 = await 岗位登录人();
  const me = 岗 ?? (await requireUser());
  // 从名单里拿掉的岗位账号：立即看不到内容，也没有别的页可去
  const org = await 权限组织();
  if (!能看发货待办(me, org)) {
    if (!岗) notFound();
    return <p data-testid="shipping-removed">你已经不在生产或发运名单里，请找系统管理员。</p>;
  }
  const 备 = 能办("生产", me, org), 运 = 能办("发运", me, org);
  // 两个岗位读到的是同一批单、同一组列；点名挑给页面的格子
  const 行们: 待办行[] = (await 岗位发货单们(备 ? "生产" : "发运", me, org)).map((x) => ({
    id: x.id, 批: x.seq > 1 ? x.seq : null, 版本: x.版本, status: x.status, 客户: x.客户, 负责人: x.负责人, content: x.content, 期望日: 北京(x.expectedAt, 10), method: x.method,
    address: x.address, receiverName: x.receiverName, receiverPhone: x.receiverPhone, 到车: 北京(x.pickupAt, 16), trackingNo: x.trackingNo, arrangeNote: x.arrangeNote, 可撤: x.可撤, 备货: x.备货,
  }));
  const 备货项 = (await 页面状态选项("stockStatus")).filter((o) => o.值 === "未生产" || o.值 === "生产中").map((o) => ({ value: o.值, label: o.名 }));
  return (
    <div className="wmod-page">
      <S左栏返回 />
      <h1>发货待办</h1>
      <StopNotices 行们={await 我的停下通知(me)} />
      <ShipList 行们={行们} 备={备} 运={运} 备货项={备货项} />
    </div>
  );
}
