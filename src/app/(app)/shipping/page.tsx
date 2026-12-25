import { notFound } from "next/navigation";
import { requireUser, 岗位登录人 } from "@/lib/auth";
import { 权限组织 } from "@/lib/enterprise/org";
import { 名字打码器 } from "@/lib/enterprise/name-mask";
import { 能办, 能看发货待办 } from "@/lib/enterprise/finance-people";
import { 财务板块开着 } from "@/lib/project/finance-board/switch";
import { 岗位发货单们 } from "@/lib/project/finance-board/shipment-read";
import ShipList, { type 待办行 } from "./ShipList";
import "./ship-list.css";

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
  // 市场身份的人同时在名单里时客户名要打码（T-1099）；客户编号只在这里用，不下发
  const 打 = await 名字打码器(me.id);
  // 两个岗位读到的是同一批单、同一组列；点名挑给页面的格子
  const 行们: 待办行[] = (await 岗位发货单们(备 ? "生产" : "发运", me, org)).map((x) => ({
    id: x.id, 版本: x.版本, status: x.status, 客户: 打.名(x.客户, x.客户id), content: x.content, 期望日: 北京(x.expectedAt, 10), method: x.method,
    address: x.address, receiverName: x.receiverName, receiverPhone: x.receiverPhone, 到车: 北京(x.pickupAt, 16), trackingNo: x.trackingNo, arrangeNote: x.arrangeNote,
  }));
  return (
    <div className="wmod-page">
      <h1>发货待办</h1>
      <ShipList 行们={行们} 备={备} 运={运} />
    </div>
  );
}
