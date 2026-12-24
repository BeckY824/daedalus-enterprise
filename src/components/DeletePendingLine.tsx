"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { App, Button, Flex } from "antd";
import { LinkPending } from "@/components/NavProgress";

/** 在途删除申请（T-1025）：撤回 只有提交的本人拿得到，随服务端传进来 */
export type 在途删除 = { id: string; /** 不是申请人也管不了处理，只是本来有删除入口：只给一行字 */ 旁人?: boolean; 撤回?: (id: string) => Promise<{ ok: true } | { ok: false; error: string }> };

/** 客户页、项目页头上那一行；处理了、撤回了、作废了服务端就不给 待，不画 */
export default function DeletePendingLine({ 待 }: { 待?: 在途删除 }) {
  const router = useRouter();
  const { message } = App.useApp();
  const [忙, 开始] = useTransition();
  if (!待) return null;
  const { id, 撤回, 旁人 } = 待;
  const 撤 = () => 开始(async () => {
    try {
      const r = await 撤回!(id);
      if (!r.ok) message.error(r.error);
      else message.success("已撤回");
    } catch {
      message.error("没撤回成功，请刷新后再试");
    }
    router.refresh();
  });
  if (旁人) return <span data-testid="delete-pending">已申请删除，等管理员处理</span>;
  return (
    <Flex wrap gap="small" align="center" data-testid="delete-pending">
      <Link className="link-strong" href="/delete-requests">已申请删除，等系统管理员处理<LinkPending /></Link>
      {撤回 && <Button size="small" loading={忙} onClick={撤}>撤回</Button>}
    </Flex>
  );
}
