"use client";

/** AI 提议卡（首页、X³ 代记）上的一行（T-0727）：确认前写明会记成哪种；认不出联系人的就地点一个，或记为项目进程 */
import { useEffect, useState } from "react";
import FollowContactAsk, { useContactAsk } from "./FollowContactAsk";
import { 进程记法话, 请设主联系人话, 选不了联系人话, type 进程附带 } from "@/lib/enterprise/follow-contact-gate-words";
import { 读联系人闸 } from "@/lib/enterprise/follow-contact-actions";
import { 不算提交 } from "@/lib/stale-submit";

export default function FollowCardContact({ customerId, type, contactId, projectId, content, occurredAt, onPick, onNoted, 记中, 按项目, 附, 卡号, 段, 没存上 }: {
  /** 确认被拦的话：有了就重取一次（出卡后联系人被删，当场换成清单让人选，不用刷新丢卡，T-1583） */
  没存上?: string;
  /** AI 卡编号（T-1361）：记成进程也认同一张卡 */
  卡号?: string;
  段?: { 段号?: string; 行纹?: string[]; 段批?: string };
  /** 按项目 时给空串，客户由服务端按项目查 */
  customerId: string;
  按项目?: boolean;
  type: string;
  contactId?: string;
  projectId?: string;
  content: string;
  occurredAt?: string;
  onPick: (contactId: string) => void;
  onNoted: () => void;
  /** 记进程在途 / 回来了：卡片据此整张锁住 */
  记中?: (忙: boolean) => void;
  /** 项目卡上填好的下一步、卡点 */
  附?: 进程附带;
}) {
  const [判, set判] = useState<Awaited<ReturnType<typeof 读联系人闸>>>(null);
  const 键 = `${按项目 ?? false}|${customerId}|${type}|${contactId ?? ""}|${projectId ?? ""}`;
  const [判的键, set键] = useState("");
  const [重取, set重取] = useState(0);
  const 问 = useContactAsk({ projectId, 忙了: (忙, 哪样) => { if (哪样 === "进程") 记中?.(忙); } });
  const { 收 } = 问;
  useEffect(() => {
    let 活 = true;
    // 取不到就不摆：保存时总闸照样拦、照样回清单
    // 只读、切回窗口还自动再问：撞上旧版本不当成人点的提交
    不算提交(读联系人闸, customerId, type, contactId, projectId, 按项目).then((r) => { if (活) { set判(r); set键(键); 收(r ?? { ok: true }); } }, () => {});
    return () => { 活 = false; };
  }, [键, customerId, type, contactId, projectId, 按项目, 收, 重取]);
  // 去别的页签加完联系人切回来：按最新的再问一次
  const 缺着 = !!判 && !判.ok;
  useEffect(() => {
    if (!缺着) return;
    const 再取 = () => set重取((n) => n + 1);
    window.addEventListener("focus", 再取);
    return () => window.removeEventListener("focus", 再取);
  }, [缺着]);
  useEffect(() => {
    if (!没存上) return;
    const t = setTimeout(() => set重取((n) => n + 1), 0);
    return () => clearTimeout(t);
  }, [没存上]);
  if (!判 || 判的键 !== 键) return null;
  // 项目卡、客户一位联系人都没有：不用人选，确认就记进程（apply-project.ts）
  if (!判.ok && 按项目 && !判.缺联系人.联系人们.length && 判.缺联系人.项目们.length) return (
    <div className="prop-f-block">
      <div role="note">{判.缺联系人.看不到 ? 选不了联系人话 : "这位客户还没有联系人"}：确认后记成项目进程，{附?.卡点 ? "卡点不会发" : "不重算跟进时间"}{判.缺联系人.看不到 && `。${请设主联系人话}`}</div>
      {!判.缺联系人.看不到 && <a href={`/customers/${判.customerId}`} target="_blank" rel="noreferrer">去客户页加联系人</a>}
      {进程记法话(附) && <div className="fm-help">{进程记法话(附)}</div>}
    </div>
  );
  if (判.ok) return <div role="note" className="prop-f-block">会记成沟通 · 联系人：{判.联系人名 || "（没写姓名）"}</div>;
  return (
    <div className="prop-f-block">
      <div role="note">{判.error}</div>
      <FollowContactAsk 问={问} customerId={判.customerId} content={content} occurredAt={occurredAt} 附={附} 卡号={卡号} 段={段} onPick={onPick} onNoted={onNoted} />
    </div>
  );
}
