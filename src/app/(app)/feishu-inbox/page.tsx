import "@/packs/feishu/ui/feishu-inbox/feishu-inbox.css";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 飞书直写开着 } from "@/packs/feishu/lib/feishu-events";
import { 待确认列表, 行拷平 } from "@/packs/feishu/lib/feishu-inbox";
import FeishuInboxView from "@/packs/feishu/ui/feishu-inbox/FeishuInboxView"; import { 名字打过码 } from "@/lib/enterprise/name-mask";

export const dynamic = "force-dynamic";

/** 飞书消息「待确认」列表（5.1 首通）：只看、只能「忽略 / 标为已看」，不写跟进。能力 feishu-inbound 关着 = 404 */
export default async function FeishuInboxPage() {
  const me = await requireUser();
  if (!飞书直写开着()) notFound();
  const 行们 = await 名字打过码(await 待确认列表(me)); // T-1099
  return <FeishuInboxView 行们={行们.map(行拷平)} />;
}
