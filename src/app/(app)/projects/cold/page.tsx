import { 名字打码页 } from "@/lib/enterprise/name-mask";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getBusiness } from "@/lib/business";
import { 新功能开着 } from "@/lib/capability";
import { 冷项目三选一开关 } from "@/lib/enterprise/cold-choice";
import { 读冷项目列表 } from "@/lib/enterprise/cold-choice-list";
import ColdListView from "./ColdListView";

export const dynamic = "force-dynamic";

/** 每页默认几条、最多几条（算完全部再切页，页码只管显示） */
const 默认每页 = 50;
const 最多每页 = 200;
const 取数 = (v: string | string[] | undefined, 缺: number, 上: number) => { const n = Number(Array.isArray(v) ? v[0] : v); return Number.isInteger(n) && n >= 1 ? Math.min(n, 上) : 缺; };

/**
 * 冷项目列表（1213A-cold180，E-990 三）：全部冷项目（从标冷那档起），按冷了多少天从多到少，每行写现在在哪个节点；到「三选一」的在项目页里选。
 * 每日汇总里冷项目那几行的链接直达这里。负责人看自己的、上级看下属、条线总管理看本线（范围见 lib/enterprise/cold-choice-list.ts，沿用现有可见口径）。
 * 候选先全部取完、算完天数再分页显示（?page=&size=），不先截断。
 * 开关（冷项目三选一开关）没开、项目模式没开、不是企业版（开关判断里已含企业版）：这一页不存在（404）。
 */
async function ColdProjectsPage({ searchParams }: { searchParams?: Promise<{ page?: string | string[]; size?: string | string[] }> }) {
  const me = await requireUser();
  if (!新功能开着(冷项目三选一开关) || (await getBusiness()).projectMode !== true) notFound();
  const sp = (await searchParams) ?? {};
  const 全部 = await 读冷项目列表(me);
  const 每页 = 取数(sp.size, 默认每页, 最多每页);
  const 页 = Math.min(取数(sp.page, 1, 1_000_000), Math.max(1, Math.ceil(全部.length / 每页)));
  return <ColdListView 行们={全部.slice((页 - 1) * 每页, 页 * 每页)} 总数={全部.length} 当前页={页} 每页={每页} />;
}

export default 名字打码页(ColdProjectsPage);
