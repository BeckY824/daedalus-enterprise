import Link from "next/link";
import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { 企业版 } from "@/lib/enterprise/switch";
import { 名字打码页 } from "@/lib/enterprise/name-mask";
import { 通知里的客户名 } from "@/lib/enterprise/notice-mask";
import { 过生日的 } from "@/lib/enterprise/important-days";
import { 是日期 } from "@/lib/enterprise/important-days-core";
import { LinkPending } from "@/components/NavProgress";

export const dynamic = "force-dynamic";

const 列 = (v: string | string[] | undefined) => (v === undefined ? [] : [v].flat()).slice(0, 40);

/** 重要日子提醒点进来的页（T-0754）：联系人按看的人现在名下的客户现查，转走的、进公海的不露名 */
async function ImportantDaysPage({ searchParams }: { searchParams: Promise<{ e?: string | string[]; b?: string | string[] }> }) {
  const me = await requireUser();
  if (!企业版()) notFound();
  const q = await searchParams;
  const 事们 = 列(q.e).flatMap((x) => (是日期(x.slice(0, 10)) && x[10] === "_" ? [{ 日: x.slice(0, 10), 名: x.slice(11, 41) }] : []));
  const 日们 = 列(q.b).filter(是日期);
  const 生 = await 过生日的(日们, me.id);
  return (
    <div className="imp-page wmod-page">
      <div className="wmod imp-block">
      <h2>重要日子提醒</h2>
      {事们.map((e) => (
        <div key={`${e.日}${e.名}`}>{e.日} {e.名} · <Link href="/customers">打开客户列表<LinkPending /></Link></div>
      ))}
      {生.map((c) => (
        <div key={c.id}>
          {c.日} 生日 · <Link href={`/customers/${c.customerId}`}>{c.name}（{通知里的客户名(c.customer)}）<LinkPending /></Link>
        </div>
      ))}
      {日们.length > 0 && !生.length && <div className="imp-muted">这几位联系人现在不在你名下的客户里了</div>}
      </div>
    </div>
  );
}

export default 名字打码页(ImportantDaysPage);
