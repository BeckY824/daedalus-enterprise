import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 有规矩 } from "@/lib/house-rules";
import { type 公海页地址 } from "@/lib/enterprise/pool-page-filters";
import { 公海页主体 } from "./pool-body";
import { 名字打码页 } from "@/lib/biz-core/name-mask";
import "./pool-page.css";

export const dynamic = "force-dynamic";

/**
 * 企业版统一公海（2026-10-29，P7）：客户公海 + 项目公海一页看，按「公海属性」分开（11-11 起四池：线索池 / 商机池 / 订单池 / 客户池）。
 * 只在企业版、项目模式开着时有，别的版本 404（侧栏也没有入口）。规矩见 lib/enterprise/unified-pool.ts
 */
async function PoolPage({
  searchParams,
}: {
  /** 地址栏各项见 filters.ts 公海页地址（attr 公海属性、quick 快捷按钮、sort 排序……） */
  searchParams: Promise<公海页地址>;
}) {
  const me = await requireUser();
  if (!有规矩("公海") || (await getBusiness()).projectMode !== true) notFound();
  return 公海页主体(me, await searchParams);
}

/** 名字里的手机号按看的人打码（T-1099） */
export default 名字打码页(PoolPage);
