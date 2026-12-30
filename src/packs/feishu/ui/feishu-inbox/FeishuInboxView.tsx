"use client";

import BackToList from "@/components/BackToList";
import { useViewAs } from "@/components/ViewAsContext";
import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { App, Button, Select, Tag, Tooltip } from "antd";
import EmptyBlock from "@/components/EmptyBlock";
import { PageHead } from "@/components/ui";
import { LinkPending } from "@/components/NavProgress";
import { 入站状态名, type 入站状态 } from "@/lib/enterprise/inbound-constants";
import type { 入站行 } from "@/packs/feishu/lib/feishu-inbox";
import { 提醒未计入 } from "@/components/NotCountedTag";
import { 记未计入条 } from "@/lib/not-counted-dialog";
import { 处理飞书入站, 挑客户写入飞书入站, 搜飞书挑客户, 再总结飞书入站, 撤销飞书入站, 飞书入站记进程 } from "@/packs/feishu/ui/feishu-inbox/actions";
import FollowContactAsk, { useContactAsk } from "@/components/FollowContactAsk"; import { 读联系人闸 } from "@/lib/enterprise/follow-contact-actions"; import { 动作出错话 } from "@/lib/stale-deploy";
import type { 选联系人 } from "@/packs/feishu/lib/feishu-contact-pick";
import { WhyOff } from "@/components/SchemeC";
import InlineConfirm from "@/components/InlineConfirm";

/** 一行一条：单元格一行省略号，悬停看全；空值「—」；窄屏横向滚动不撑破页面 */
const 省略 = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } as const;
const 滚动 = { overflowX: "auto" } as const;
const 表样式 = { width: "100%", tableLayout: "fixed", minWidth: "var(--fi-table-min, 900px)" } as const;
const 附名列 = { maxWidth: 240 } as const;
const 全宽 = { width: "100%" } as const;
const 列宽 = (w: number) => ({ width: w }) as const;
const 时间文 = (iso: string) =>
  new Intl.DateTimeFormat("zh-CN", { timeZone: "Asia/Shanghai", dateStyle: "short", timeStyle: "short", hour12: false }).format(new Date(iso));

/** 一行的「选联系人 / 记为项目进程」：清单是服务端写入时回的；换客户 / 项目由 useContactAsk 撤掉重取 */
function RowAsk({ 出, 客户, 项目, 忙, 忙了, onPick, 记进程 }: {
  出?: 选联系人;
  客户?: string;
  项目?: string;
  忙: boolean;
  忙了: (忙: boolean) => void;
  onPick: (联系人: string) => void;
  记进程: (客户: string, 项目: string) => Promise<{ ok: boolean; error?: string }>;
}) {
  const 问 = useContactAsk({ customerId: 客户, projectId: 项目, 取: 读联系人闸, 忙了 });
  const { 收 } = 问;
  useEffect(() => {
    收(出 ? { ok: false, 缺联系人: { 联系人们: 出.项们, 项目们: 出.进程项目们 } } : { ok: true });
  }, [出, 收]);
  if (!客户) return null;
  return <FollowContactAsk 问={问} customerId={客户} content="" disabled={忙} onPick={onPick} onNoted={() => {}} 记进程={(项) => 记进程(客户, 项)} />;
}

export default function FeishuInboxView({ 行们 }: { 行们: 入站行[] }) {
  const 视图中 = useViewAs();
  const 挑得了 = (r: 入站行) => !视图中 && r.能挑;
  const { message, modal } = App.useApp();
  const [忙, 开始] = useTransition();
  const [本地, 设本地] = useState(行们);
  // 撤销钮的截止时刻（客户端时钟 = 拿到行的那一刻 + 服务器算好的剩余毫秒，不比对两边时钟）；到点页面不刷新也把钮收起来
  const [截止, 设截止] = useState<Record<string, number>>({});
  const [现, 设现] = useState(0);
  useEffect(() => {
    const t = Date.now();
    设截止((旧) => ({ ...旧, ...Object.fromEntries(行们.filter((r) => r.剩毫秒 !== null).map((r) => [r.id, t + (r.剩毫秒 as number)])) }));
  }, [行们]);
  useEffect(() => {
    const 之后 = Object.values(截止).filter((d) => d > (现 || Date.now()));
    if (!之后.length) return;
    const 钟 = setTimeout(() => 设现(Date.now()), Math.max(0, Math.min(...之后) - Date.now()) + 30);
    return () => clearTimeout(钟);
  }, [截止, 现]);
  const 能撤 = (r: 入站行) => r.状态 === "confirmed" && r.剩毫秒 !== null && (截止[r.id] === undefined ? r.剩毫秒 > 0 : (现 || Date.now()) < 截止[r.id]);
  const 撤 = async (id: string) => {
    const r = await 撤销飞书入站(id);
    if (r.ok) {
      message.success(r.message);
      设本地((旧) => 旧.filter((x) => x.id !== id));
      return r;
    }
    message.error(r.error);
    if (r.不可再撤) 设截止((旧) => ({ ...旧, [id]: 0 }));
    return r;
  };
  const 点 = (id: string, 动作: "忽略" | "已看") =>
    开始(async () => {
      const r = await 处理飞书入站(id, 动作);
      if (!r.ok) return void message.error(r.error);
      设本地((旧) => (动作 === "忽略" ? 旧.filter((x) => x.id !== id) : 旧.map((x) => (x.id === id ? { ...x, 状态: "seen" } : x))));
    });
  const 再总结 = (id: string) =>
    开始(async () => {
      const r = await 再总结飞书入站(id);
      if (!r.ok) return void message.error(r.error);
      message.success(r.message);
      设本地((旧) => 旧.map((x) => (x.id === id ? { ...x, 能再总结: false, 总结首行: r.总结.split("\n")[0]?.slice(0, 60) ?? "" } : x)));
    });
  const [选, 设选] = useState<Record<string, string>>({});
  const [搜到, 设搜到] = useState<Record<string, { id: string; name: string; 编号?: string; 归属?: string }[]>>({});
  const 搜 = (id: string, q: string) =>
    void 搜飞书挑客户(q).then((r) => 设搜到((旧) => ({ ...旧, [id]: r })));
  // 这位客户有几个在推项目：写入被拒时带回项目们，行里多出一个项目下拉，选了再点写入（换客户后作废）
  const [项目们, 设项目们] = useState<Record<string, { 客户: string; 项们: { id: string; name: string; 阶段?: string }[] }>>({});
  const [选项目, 设选项目] = useState<Record<string, string>>({});
  // 认不出联系人（T-0727）：行里摆联系人和「记为项目进程」；点过的联系人留着（接着还要选项目时不再问）
  const [问人, 设问人] = useState<Record<string, 选联系人>>({});
  const [定人, 设定人] = useState<Record<string, { 客户: string; 人: string }>>({});
  const [记中, 设记中] = useState("");
  // 点过「再记一次」的行和客户：接着选项目 / 联系人再写，不问第二遍
  const [定再记, 设定再记] = useState<Record<string, string>>({});
  // 只有已交付项目的客户（T-1381）：行里列「记售后回访：项目」；定售后 = 点过的那个（接着选联系人还是它）
  const [售后们, 设售后们] = useState<Record<string, { 客户: string; 项们: { id: string; 字: string }[] }>>({});
  const [定售后, 设定售后] = useState<Record<string, { 客户: string; 项目: string }>>({});
  const [去建, 设去建] = useState<Record<string, { 客户: string; 话: string }>>({});
  const 去掉 = <T,>(旧: Record<string, T>, id: string) => { const { [id]: _w, ...余 } = 旧; void _w; return 余; };
  const 收问 = (id: string) => 设问人((旧) => { const { [id]: _z, ...余 } = 旧; void _z; return 余; });
  // 刚记过一样的一条：只问一句，不硬拦
  const 问再记 = (标题: string) => new Promise<boolean>((定) => void modal.confirm({
    title: 标题, content: "10 分钟内记过内容一样的一条。还要再记一次吗？", okText: "再记一次", cancelText: "不记了", onOk: () => 定(true), onCancel: () => 定(false),
  }));
  const 记进程 = async (id: string, 客户: string, 项目: string) => {
    let r = 定再记[id] === 客户 ? await 飞书入站记进程(id, 客户, 项目, true) : await 飞书入站记进程(id, 客户, 项目);
    if (!r.ok && r.重复) {
      if (!(await 问再记(r.error))) return { ok: false, error: "这次没有再记" };
      设定再记((旧) => ({ ...旧, [id]: 客户 }));
      r = await 飞书入站记进程(id, 客户, 项目, true);
    }
    if (!r.ok) return r;
    message.success(r.message);
    收问(id);
    const 新行 = r.行;
    设本地((旧) => 旧.map((x) => (x.id === id ? (新行 ?? { ...x, 状态: "seen", 能挑: false }) : x)));
    return r;
  };
  const 写 = (id: string, 点的人?: string, 再记?: boolean, 点的售后?: string): void =>
    开始(async () => {
      const 客户 = 选[id] ?? "";
      const 要选 = 项目们[id]?.客户 === 客户 ? 项目们[id] : undefined;
      const 售后项 = 点的售后 ?? (定售后[id]?.客户 === 客户 ? 定售后[id].项目 : undefined);
      if (点的售后) 设定售后((旧) => ({ ...旧, [id]: { 客户, 项目: 点的售后 } }));
      const 人 = 点的人 ?? (定人[id]?.客户 === 客户 ? 定人[id].人 : undefined);
      const 要再记 = 再记 || 定再记[id] === 客户 || undefined;
      if (再记) 设定再记((旧) => ({ ...旧, [id]: 客户 }));
      if (点的人) 设定人((旧) => ({ ...旧, [id]: { 客户, 人: 点的人 } }));
      const 项 = 售后项 ?? (要选 ? 选项目[id] : undefined);
      const r = await (售后项 ? 挑客户写入飞书入站(id, 客户, 项, 人, 要再记, true) : 挑客户写入飞书入站(id, 客户, 项, 人, 要再记)).catch((e) => { message.error(动作出错话(e, "没写入，请稍后重试")); return null; });
      if (!r) return;
      if (!r.ok && r.重复) return void 问再记(r.error).then((要) => { if (要) 写(id, 点的人, true, 售后项); });
      if (!r.ok && r.联系人) return void 设问人((旧) => ({ ...旧, [id]: r.联系人! }));
      // 点了联系人、别的原因没写进去：清单留着能再点
      if (!点的人 || r.ok || r.项目们 || r.项目已变 || r.售后) 收问(id);
      if (!r.ok) 设去建((旧) => (r.建项目 ? { ...旧, [id]: { 客户, 话: r.error } } : 去掉(旧, id)));
      if (!r.ok && (r.售后 || r.项目已变)) {
        // 换一份清单：原来点过的、下拉里选的都作废
        设定售后((旧) => 去掉(旧, id));
        设售后们((旧) => (r.售后 ? { ...旧, [id]: { 客户, 项们: r.售后.项们 } } : 去掉(旧, id)));
      }
      if (!r.ok && r.售后) {
        设项目们((旧) => 去掉(旧, id));
        设选项目((旧) => 去掉(旧, id));
        return void message.warning(r.error);
      }
      if (!r.ok && r.项目已变) {
        // 选的项目已经结束：这一次不写，下拉换成现在在推的（空了就去掉下拉，提示先建项目）
        设项目们((旧) => {
          const { [id]: _y, ...余 } = 旧;
          void _y;
          return r.项目们?.length ? { ...余, [id]: { 客户, 项们: r.项目们 } } : 余;
        });
        设选项目((旧) => { const { [id]: _x, ...余 } = 旧; void _x; return 余; });
        return void message.warning(r.项目们?.length ? r.error : `${r.error}${r.空话 ? `；${r.空话}` : ""}`);
      }
      if (!r.ok && r.项目们?.length) {
        设项目们((旧) => ({ ...旧, [id]: { 客户, 项们: r.项目们! } }));
        设选项目((旧) => { const { [id]: _x, ...余 } = 旧; void _x; return 余; });
        return void message.warning("这位客户有几个在推项目，请先选一个项目再写入");
      }
      if (!r.ok) return void message.error(r.error);
      message.success(r.message);
      if (r.原文不足 !== undefined) 记未计入条({ 原因: "太短", 原因话: `聊天原文不足 ${r.原文不足} 个字` });
      else if (r.原因话) 记未计入条({ 原因: "空", 原因话: r.原因话 });
      else 提醒未计入(r);
      // 服务端带回这一行（客户 / 项目真名和链接、撤销钮剩余时间）：整行换掉，不用刷新
      const 新行 = r.行;
      if (新行) 设截止((旧) => ({ ...旧, ...(新行.剩毫秒 !== null ? { [id]: Date.now() + 新行.剩毫秒 } : {}) }));
      设本地((旧) => 旧.map((x) => (x.id === id ? (新行 ?? { ...x, 状态: "confirmed", 能挑: false }) : x)));
    });
  return (
    <div className="wmod-page wmod-ctl">
      <PageHead 返回={<BackToList 不看最近 />} title="飞书消息" subtitle="机器人收到的消息。认出唯一客户的已直接记成跟进；认不出或有多位候选的留在这里，只有发送人本人能挑客户写入。" />
      {本地.length === 0 ? (
        <div className="wmod wmod-pad"><EmptyBlock title="没有待确认的飞书消息" hint="机器人认不出客户的消息会留在这里" /></div>
      ) : (
        <div className="fi-block wmod wmod-pad"><div style={滚动}>
          <table className="org-field-perm fi-table" style={表样式}>
            <thead>
              <tr>
                <th style={列宽(140)}>发送人</th>
                <th style={列宽(130)}>时间</th>
                <th>内容摘要</th>
                <th style={列宽(200)}>客户 / 项目</th>
                <th style={列宽(90)}>状态</th>
                <th style={列宽(230)}>操作</th>
              </tr>
            </thead>
            <tbody>
              {本地.map((r) => (
                <tr key={r.id}>
                  <td style={省略}><Tooltip title={r.发送人}><span>{r.发送人}</span></Tooltip></td>
                  <td style={省略}>{时间文(r.时间)}</td>
                  <td style={省略}>
                    {r.附件数 > 0 ? (
                      <Tooltip title={<div style={附名列}>{r.附名们.map((n, i) => <div key={i} style={省略}>{n}</div>)}{r.附件数 > r.附名们.length ? <div>…共 {r.附件数} 个</div> : null}</div>}>
                        <Tag className="fi-attach-tag">附件 {r.附件数}</Tag>
                      </Tooltip>
                    ) : null}
                    <Tooltip title={r.原因 ? `${r.摘要}（${r.原因}）` : r.摘要}><span>{r.昵称 ? `${r.昵称}：` : ""}{r.总结首行 || (r.原因 ? `${r.原因}：` : "") + r.摘要}{r.文字条数 > 0 || r.附件数 > 0 ? `（${r.文字条数} 条文字 ${r.附件数} 个附件）` : ""}</span></Tooltip>
                  </td>
                  <td style={省略}>
                    {挑得了(r) ? (
                      <Select
                        size="small"
                        showSearch
                        filterOption={false}
                        placeholder="挑客户"
                        style={全宽}
                        value={选[r.id]} disabled={忙 || 记中 === r.id}
                        onSearch={(q) => 搜(r.id, q)}
                        onChange={(v) => 设选((旧) => ({ ...旧, [r.id]: v }))}
                        options={[...new Map([...(r.候选 as { id: string; name: string; 编号?: string; 归属?: string }[]), ...(搜到[r.id] ?? [])].map((c) => [c.id, c])).values()].map((c) => ({ value: c.id, label: [c.name, c.编号, c.归属, c.id === r.上次选的 ? "上次选的" : ""].filter(Boolean).join(" · ") }))}
                      />
                    ) : null}
                    {挑得了(r) && 项目们[r.id] && 项目们[r.id].客户 === 选[r.id] ? (
                      <Select
                        size="small"
                        placeholder="选项目"
                        style={全宽}
                        value={选项目[r.id]} disabled={忙 || 记中 === r.id}
                        onChange={(v) => 设选项目((旧) => ({ ...旧, [r.id]: v }))}
                        options={项目们[r.id].项们.map((p) => ({ value: p.id, label: p.阶段 ? `${p.name} · ${p.阶段}` : p.name }))}
                      />
                    ) : null}
                    {挑得了(r) && 售后们[r.id] && 售后们[r.id].客户 === 选[r.id] ? (
                      <div className="fi-ask fi-after">
                        <div>这位客户只有已交付的项目</div>
                        {售后们[r.id].项们.map((p) => <Button key={p.id} size="small" disabled={忙 || 记中 === r.id} onClick={() => 写(r.id, undefined, undefined, p.id)}>记售后回访：{p.字}</Button>)}
                      </div>
                    ) : null}
                    {挑得了(r) && 去建[r.id] && 去建[r.id].客户 === 选[r.id] ? (
                      <div className="fi-ask fi-after">
                        <div>{去建[r.id].话}</div>
                        <Link href={`/customers/${去建[r.id].客户}?建项目=1`}><Button size="small">去建项目</Button><LinkPending /></Link>
                      </div>
                    ) : null}
                    {挑得了(r) ? <div className="fi-ask"><RowAsk 出={问人[r.id]} 客户={选[r.id]} 项目={定售后[r.id]?.客户 === 选[r.id] ? 定售后[r.id]?.项目 : 选项目[r.id]} 忙={忙} 忙了={(v) => 设记中(v ? r.id : "")} onPick={(人) => 写(r.id, 人)} 记进程={(客户, 项目) => 记进程(r.id, 客户, 项目)} /></div> : null}
                    {挑得了(r) ? null : r.客户 ? <Link href={`/customers/${r.客户.id}`}>{r.客户.name}<LinkPending /></Link> : "—"}
                    {r.项目 ? <> / <Link href={`/projects/${r.项目.id}`}>{r.项目.name}<LinkPending /></Link></> : null}
                  </td>
                  <td><Tag>{入站状态名[r.状态 as 入站状态] ?? r.状态}</Tag></td>
                  <td>
                    {视图中 ? null : <>
                    {能撤(r) ? <><InlineConfirm 问="撤掉这条跟进？要重记请重新转发" 是="撤销" 做={() => 撤(r.id)}><Button size="small" danger disabled={忙}>撤销</Button></InlineConfirm>{" "}</> : null}
                    {r.能再总结 ? <><Button size="small" disabled={忙} onClick={() => 再总结(r.id)}>再总结一次</Button>{" "}</> : null}{" "}
                    <WhyOff why={r.状态 === "seen" ? "已经标过已看了" : r.状态 === "confirmed" && "已确认写入，不用再标"}><Button size="small" disabled={忙 || 记中 === r.id || r.状态 === "seen" || r.状态 === "confirmed"} onClick={() => 点(r.id, "已看")}>标为已看</Button></WhyOff>
                    <WhyOff why={r.状态 === "confirmed" && "已确认写入，不能忽略"}><Button size="small" disabled={忙 || 记中 === r.id || r.状态 === "confirmed"} onClick={() => 点(r.id, "忽略")}>忽略</Button></WhyOff>{" "}
                    {挑得了(r) ? <WhyOff why={!选[r.id] ? "先挑客户" : 售后们[r.id]?.客户 === 选[r.id] ? "请点「记售后回访」按钮" : 项目们[r.id]?.客户 === 选[r.id] && !选项目[r.id] && "先选项目"}><Button size="small" type="primary" disabled={忙 || 记中 === r.id || !选[r.id] || 售后们[r.id]?.客户 === 选[r.id] || (项目们[r.id]?.客户 === 选[r.id] && !选项目[r.id])} onClick={() => 写(r.id)}>写入</Button></WhyOff> : null}
                    </>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div></div>
      )}
    </div>
  );
}
