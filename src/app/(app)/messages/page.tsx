import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 有规矩 } from "@/lib/house-rules";
import { 名字打码页 } from "@/lib/enterprise/name-mask";
import { 读消息页 } from "@/actions/notice-actions";
import MessagesView from "./MessagesView";

export const dynamic = "force-dynamic";

/** 消息中心（企业版，12-26）：原来左栏「消息」的右侧抽屉改成整页。只读自己的通知；看哪一类写在网址 ?c= 上 */
async function MessagesPage({ searchParams }: { searchParams: Promise<{ c?: string }> }) {
  await requireUser();
  if (!有规矩("通知")) notFound();
  const { c } = await searchParams;
  return <MessagesView 首={await 读消息页({ 看: c })} />;
}

export default 名字打码页(MessagesPage);
