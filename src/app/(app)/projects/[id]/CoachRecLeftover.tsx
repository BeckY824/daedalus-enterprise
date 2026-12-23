"use client";
/**
 * 沟通记录最上面 · 这台设备上没传上去的录音（T-0871）：录着时这条在别处已经结束（项目进了公海、另一台设备点了保存或删掉），
 * 服务端不再收片、草稿条里也没有「接着传」了，本机留着的这一段在这里另存成文件；不要了自己点丢掉（先确认），别处都不自动清。
 * 还在上传中的不归这里（草稿条那一行有接着传 / 另存 / 丢掉）。和草稿条分开：项目进了公海时草稿条整块不给，这几行还要在。
 */
import { useCallback, useEffect, useState } from "react";
import { Button } from "antd";
import { 建浏览器片存储, 按录音分组, 清存不下记号, 暂存变了事件 } from "@/components/CoachRecorder/chunk-store";
import { 能另存的段, 另存一段 } from "@/components/CoachRecorder/panel-util";
import { 查服务端状态 } from "@/components/CoachRecorder/stash-sweep";

type 组 = ReturnType<typeof 按录音分组>[number];

/** 在传 = 草稿条里已经有那一行的（上传中），逗号连起来的编号；已暂停 = 开关关着，草稿条没有本机那一行，都在这里给 */
export function CoachRecLeftover({ projectId, 账号, 在传, 已暂停 }: { projectId: string; 账号: string; 在传: string; 已暂停: boolean }) {
  const [组们, set组们] = useState<组[]>([]);
  const [问丢, set问丢] = useState<string | null>(null);
  const 读 = useCallback(async (): Promise<组[]> => {
    const 草稿里 = new Set(已暂停 ? [] : 在传.split(","));
    const 们 = 按录音分组((await 建浏览器片存储()?.列(账号)) ?? []).filter((g) => g.待另存 && g.项目 === projectId && !草稿里.has(g.录音));
    if (已暂停) return 们;
    const 状 = await Promise.all(们.map((g) => 查服务端状态(g.录音)));
    return 们.filter((_, i) => 状[i] !== "上传中"); // 还在上传中的：草稿条刷新出来就有那一行
  }, [projectId, 账号, 在传, 已暂停]);
  useEffect(() => {
    let 作废 = false;
    const 重读 = () => { void 读().then((x) => { if (!作废) set组们(x); }, () => {}); };
    重读();
    window.addEventListener(暂存变了事件, 重读);
    return () => { 作废 = true; window.removeEventListener(暂存变了事件, 重读); };
  }, [读]);
  const 丢 = async (录音: string) => {
    set问丢(null);
    await 建浏览器片存储()?.清录音(账号, 录音);
    清存不下记号(账号, 录音);
    set组们(await 读());
  };
  if (!组们.length) return null;
  return (
    <div className="crec-drafts" aria-label="这台设备上没传上去的录音">
      {组们.map((g) => {
        const 能存 = 能另存的段(g.片们);
        return (
          <div key={g.录音} className="crec-draft" data-testid="crec-leftover">
            <div className="crec-draft-row">
              <span className="crec-draft-t">有 {g.段数} 段录音没传上去，只在这台设备上{能存.length ? "：先另存成文件，不要了再丢掉" : "；缺了开头，单独放不出来"}</span>
              <span className="crec-acts">
                {能存.map((x) => <Button key={x.段} size="small" type="primary" onClick={() => void 另存一段(x)} data-testid="crec-leftover-save">{能存.length > 1 ? `另存第 ${x.段} 段` : "另存这段录音"}</Button>)}
                <Button size="small" danger type="text" onClick={() => set问丢(g.录音)} data-testid="crec-leftover-drop">丢掉</Button>
              </span>
            </div>
            {问丢 === g.录音 && (
              <div className="pd-del-band" role="group" aria-label="确认丢掉这台设备上没传的录音" onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); set问丢(null); } }}>
                <span className="pd-del-band-t">丢掉后这台设备上没传的录音就没了，不能恢复</span>
                <span className="pd-del-band-a">
                  <Button size="small" onClick={() => set问丢(null)}>取消</Button>
                  <Button size="small" type="primary" danger autoFocus onClick={() => void 丢(g.录音)} data-testid="crec-leftover-drop-ok">确认丢掉</Button>
                </span>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
