"use client";

/**
 * 沟通没带联系人时就地让人定（T-0727）：点一位联系人记成沟通，或点「记为项目进程」。
 * 闸在服务端（lib/enterprise/follow-contact-gate.ts），这里只摆它回的清单；正文由各入口拿着，这里不清。
 */
import ChatSeenAsk from "@/components/ChatSeenAsk";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button, Select, Space } from "antd";
import { useViewAs } from "@/components/ViewAsContext";
import { KindPick } from "@/app/(app)/projects/[id]/Timeline";
import { 记项目进程Action } from "@/app/(app)/projects/process-actions";
import { 默认进程类型, 记为进程钮, type 进程类型 } from "@/lib/project-core/process-note-words";
import { 缺联系人of, 进程正文, 进程记法话, type 缺联系人, type 进程附带 } from "@/lib/enterprise/follow-contact-gate-words";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 是缺手机号 } from "@/lib/enterprise/wa-need-phone-text";
import { 是没填好话 } from "@/lib/form-validation";

type 哪样 = "人" | "进程";

/**
 * 全站「被拦下之后怎么续」就这一份（T-0727），各入口不另存清单、不另管在途：
 * - 清单记着是给哪位客户 / 项目 / 类型出的；一变旧清单当场不摆，给了 取 的按眼前的重取（没给的等下一次保存）；选了项目的只能记到这一个
 * - 忙 有值 = 点联系人 / 记进程还没回来：连点不算，入口拿它锁住输入框（忙了 同步给入口自己的转圈）
 * - 每次保存的回话交给 收（发出去之前调 起，回话慢时人已换了客户也不会挂错）。带了人再存还是没成（又不是缺人）= 清单留着，原因摆在下面
 */
export function useContactAsk(a: {
  customerId?: string;
  projectId?: string | null;
  type?: string;
  取?: (customerId: string, type: string, contactId?: string, projectId?: string) => Promise<{ ok: boolean; 缺联系人?: 缺联系人 } | null>;
  忙了?: (忙: boolean, 哪样: 哪样) => void;
} = {}) {
  const 现键 = `${a.customerId ?? ""}|${a.projectId ?? ""}|${a.type ?? ""}`;
  const 现 = useRef(现键);
  useLayoutEffect(() => { 现.current = 现键; });
  const 发键 = useRef<string | null>(null);
  const [存, set存] = useState<{ 缺: 缺联系人; 键: string } | null>(null);
  const [忙, set忙] = useState<"" | 哪样>("");
  const [错, set错] = useState("");
  /** 连点两下等不到重画，在途用 ref 挡 */
  const 在途 = useRef(false);
  const 过时 = !!存 && 存.键 !== 现键;
  const { 取 } = a;
  useEffect(() => {
    if (!过时) return;
    const [客, 项, 类] = 现键.split("|");
    if (!取 || !客) return;
    let 活 = true;
    取(客, 类 || "PHONE", undefined, 项 || undefined).then(
      (判) => { if (活) { set错(""); set存(判 && !判.ok && 判.缺联系人 ? { 缺: 判.缺联系人, 键: 现键 } : null); } },
      () => { if (活) set存(null); }, // 取不到就不摆：再点保存，总闸照样回清单
    );
    return () => { 活 = false; };
  }, [过时, 现键, 取]);

  const 起 = useCallback(() => { 发键.current = 现.current; }, []);
  const 收 = useCallback((r: { ok?: boolean; 缺联系人?: unknown }, 带了人?: unknown) => {
    const 新 = 缺联系人of(r);
    const 键 = 发键.current ?? 现.current;
    发键.current = null;
    if (新 || r.ok || !带了人) { set存(新 ? { 缺: 新, 键 } : null); set错(""); }
  }, []);
  const 清 = useCallback(() => { set存(null); set错(""); }, []);

  async function 续(哪: 哪样, 做: () => unknown) {
    if (在途.current) return;
    在途.current = true;
    set忙(哪);
    set错("");
    a.忙了?.(true, 哪);
    try {
      const r = (await 做()) as { ok?: boolean; error?: string } | undefined;
      // 缺手机号、没填好格子：入口自己就地标着，这里不重复
      if (r?.ok === false && !是缺手机号(r.error ?? null) && !是没填好话(r.error ?? "")) set错(r.error ?? "没保存上，请稍后重试");
    } catch (e) {
      set错(动作出错话(e, "没保存上，请稍后重试"));
    } finally {
      在途.current = false;
      set忙("");
      a.忙了?.(false, 哪);
    }
  }

  const 缺 = !存 || 过时 ? null : a.projectId ? { ...存.缺, 项目们: 存.缺.项目们.filter((p) => p.id === a.projectId) } : 存.缺;
  return { 缺, 忙, 错, 起, 收, 清, 续 };
}

export default function FollowContactAsk({ 问, customerId, 提交号, content, occurredAt, disabled, onPick, onNoted, 记进程: 另记, 建时记进程, 拦进程, 附, 记法, 卡号, 段 }: {
  /** AI 卡编号（T-1361） */
  卡号?: string;
  段?: { 段号?: string; 行纹?: string[]; 段批?: string };
  问: ReturnType<typeof useContactAsk>;
  customerId: string;
  /** 给函数 = 点的那一下才取（大表单边改边存） */
  content: string | (() => string);
  occurredAt?: string | (() => string | undefined);
  disabled?: boolean;
  /** 回 { ok:false, error } = 没存上，原因摆在下面；回的 Promise 没完之前钮都不能点、问.忙 一直有值 */
  onPick: (contactId: string) => unknown;
  onNoted: () => unknown;
  /** 记为项目进程带的提交号（T-1218）：同一内容再点认回上次那条 */
  提交号?: (内容: unknown) => string;
  /** 正文在服务端的入口（飞书消息页）：记进程走它自己的动作，类型固定（同转发卡），不摆类型 */
  记进程?: (项目id: string) => Promise<{ ok: boolean; error?: string }>;
  /** 项目还没建（建项目、转项目带的首条）：点了交给调用方带着再交一次，这里不选项目和类型 */
  建时记进程?: () => unknown;
  /** 有值 = 这一条记不成项目进程（带着录音），点了只说这句 */
  拦进程?: string;
  /** 表单里填好的下一步、卡点：记进程时一起写进正文，并在点之前说清 */
  附?: 进程附带;
  /** 这个入口记进程时另有要说的一句（盖过按 附 拼的那句） */
  记法?: string;
}) {
  const [类型, set类型] = useState<进程类型>(默认进程类型);
  const [选的项目, set项目] = useState<string | null>(null);
  /** 拦进程 那一句（不走在途） */
  const [挡话, set挡话] = useState("");
  const { 缺, 忙, 续 } = 问;
  const [记过, set记过] = useState("");
  const 视图中 = useViewAs();
  if (!缺 || 视图中) return null;
  const 错 = 挡话 || 问.错;
  const 项目id = 缺.项目们.some((p) => p.id === 选的项目) ? 选的项目! : 缺.项目们[0]?.id;
  const 说 = 记法 ?? 进程记法话(附);

  function 记进程(再记?: boolean) {
    if (!项目id) return;
    if (拦进程) return void set挡话(拦进程);
    set记过("");
    void 续("进程", async () => {
      const 正文 = 进程正文((typeof content === "function" ? content() : content).trim(), 附);
      const 时 = typeof occurredAt === "function" ? occurredAt() : occurredAt;
      const r: { ok: boolean; error?: string; 记过?: boolean } = await (另记 ? 另记(项目id) : 记项目进程Action(项目id, { kind: 类型, content: 正文, ...(卡号 ? { 卡号 } : {}), ...(段?.段号 ? 段 : {}), ...(再记 ? { 再记 } : {}), ...(时 ? { occurredAt: 时 } : {}), ...(提交号 ? { 提交号: 提交号([项目id, 类型, 正文, 时?.slice(0, 16)]) } : {}) }));
      if (r.记过) return void set记过(r.error ?? "");
      if (!r.ok) return { ok: false, error: r.error ?? "没记上，请稍后重试" };
      await onNoted();
    });
  }

  return (
    <div data-testid="follow-contact-ask" className="fca">
      {缺.联系人们.length ? (
        <Space wrap size={6}>
          <span>记成沟通，联系人：</span>
          {缺.联系人们.map((c) => <Button key={c.id} size="small" disabled={disabled || !!忙} onClick={() => void 续("人", () => onPick(c.id))}>{c.name || "（没写姓名）"}</Button>)}
        </Space>
      ) : customerId && !缺.看不到 && (
        <a href={`/customers/${customerId}`} target="_blank" rel="noreferrer">去客户页加联系人</a>
      )}
      {建时记进程 && <div className="fca-row"><Button size="small" disabled={disabled || !!忙} onClick={() => void 续("进程", 建时记进程)}>{记为进程钮}</Button></div>}
      {缺.项目们.length > 0 && (
        <div className="fca-row">
          <Space wrap size={6}>
            {缺.项目们.length === 1 && <span>记到项目「{缺.项目们[0].name}」</span>}
            {缺.项目们.length > 1 && <Select size="small" aria-label="记到哪个项目" className="fca-pick" value={项目id} onChange={set项目} options={缺.项目们.map((p) => ({ value: p.id, label: p.name }))} />}
            <KindPick 值={类型} 改={set类型} />
            <Button size="small" loading={忙 === "进程"} disabled={disabled || !!忙} onClick={() => 记进程()}>{记为进程钮}</Button>
          </Space>
          {说 && <div className="fm-help">{说}</div>}
        </div>
      )}
      {记过 && <ChatSeenAsk 话={记过} disabled={disabled || !!忙} 不用={() => set记过("")} 再记={() => 记进程(true)} />}
      {错 && <div role="alert" className="cd-task-err">{错}</div>}
    </div>
  );
}
