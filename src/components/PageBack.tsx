"use client";

/**
 * 二级子页的「← 返回 X」（UI-12b）：长相和公用页头自带的返回一样（.back-to-list），传给 <PageHead 返回={…}>，摆在标题上面。
 * 从哪一页点进来就回哪一页（UI-1229，lib/record-from.ts）；没有来处（收藏、别人发的链接）才回调用方给的那一页。
 */
import Link from "next/link";
import { ArrowLeftOutlined } from "@/components/icons";
import { LinkPending } from "@/components/NavProgress";
import { useBackFrom } from "@/components/BackToList";

export default function PageBack({ href: 默认去, 文字: 默认字, testid }: { href: string; 文字: string; testid: string }) {
  const 来 = useBackFrom();
  const href = 来?.href ?? 默认去, 文字 = 来 ? `返回${来.名}` : 默认字;
  return (
    <Link href={href} className="back-to-list" data-testid={testid}>
      <ArrowLeftOutlined aria-hidden />
      <span className="back-to-list-t">{文字}</span>
      <LinkPending />
    </Link>
  );
}
