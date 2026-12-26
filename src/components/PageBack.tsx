"use client";

/**
 * 二级子页的「← 返回 X」（UI-12b）：长相和公用页头自带的返回一样（.back-to-list），传给 <PageHead 返回={…}>，摆在标题上面。
 * 回哪一页由调用方定，不记列表地址（那是详情页 BackToList 的事）。
 */
import Link from "next/link";
import { ArrowLeftOutlined } from "@ant-design/icons";
import { LinkPending } from "@/components/NavProgress";

export default function PageBack({ href, 文字, testid }: { href: string; 文字: string; testid: string }) {
  return (
    <Link href={href} className="back-to-list" data-testid={testid}>
      <ArrowLeftOutlined aria-hidden />
      <span className="back-to-list-t">{文字}</span>
      <LinkPending />
    </Link>
  );
}
