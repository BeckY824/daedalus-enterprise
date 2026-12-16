"use client";

/**
 * 二级子页页头上面那一行「← 返回 X」（UI-12b）：写法和疑似重复、离职交接、跟进计划页已有的一样（.plans-back，左上、灰字小号），
 * 没有返回的子页（合并申请、放回审批、重复客户处理、冷项目）统一用它。回哪一页由调用方定，不记列表地址（那是详情页 BackToList 的事）。
 */
import Link from "next/link";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { LinkPending } from "@/components/NavProgress";

export default function PageBack({ href, 文字, testid }: { href: string; 文字: string; testid: string }) {
  return (
    <Link href={href} className="plans-back" data-testid={testid}>
      <ArrowLeftOutlined aria-hidden />
      {文字}
      <LinkPending />
    </Link>
  );
}
