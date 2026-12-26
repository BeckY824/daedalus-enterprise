"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Modal } from "antd";
import dynamic from "next/dynamic";
import { useBusiness } from "@/lib/business-client";
import { 取建档数据 } from "./new/wizard-actions";
import type { 建档数据, 项目开关 } from "./new/ProjectWizard";
import { 动作出错话 } from "@/lib/stale-deploy";
import { 新建项目开关 } from "@/lib/enterprise/project-view";
import { useCloseFocus } from "@/lib/close-focus";

/** 「新建」的建档向导框：点了才加载，不压首屏 JS（同客户页「新增客户」） */
const 建档弹窗 = dynamic(() => import("./new/ProjectWizard").then((m) => m.建档弹窗), { ssr: false });

/** 建档向导框的标题：企业版全站叫「新建」；后两个是团队版的项目页、新线索页 */
type 建档标题 = "新建" | "新增项目" | "新线索";

/**
 * 项目页 / 项目视图 / 市场角色「我分出去的」/ 团队版新线索页的「新建」：直接开建档向导，一张表单（T-1214，
 * 原来先问新客户还是老客户）。项目开关：不给 = 按角色（市场角色默认开并锁住，其他人默认关、可开）
 */
export function useNewProjectFlow(): { 开建档: (标题: 建档标题, 项目?: 项目开关) => Promise<void>; 弹框: ReactNode; 取档中: boolean } {
  /* 焦点从哪来就回哪去：点「新建」时焦点在那颗按钮上（NewMenuButton 点菜单项前先放回它），框关掉动画走完还给它 */
  const 起点 = useRef<HTMLElement | null>(null);
  const 回起点 = () => { const el = 起点.current; if (焦.可还 && el?.isConnected) el.focus({ preventScroll: true }); };
  const b = useBusiness();
  const [建档, set建档] = useState<建档数据 | null>(null);
  const [建档开着, set建档开着] = useState(false);
  const [标题, set标题] = useState<建档标题>("新建");
  const [开关, set开关] = useState<项目开关 | undefined>(undefined);
  const [取档中, set取档中] = useState(false);
  /** 没开成（项目模式没开、没取到）：照样打开那个框、框里只写为什么（role=alert），不弹顶部提示、报错也不吞 */
  const [直开错, set直开错] = useState<{ 标题: 建档标题; 话: string } | null>(null);
  const 焦 = useCloseFocus(建档开着 || !!直开错);
  const 取过 = useRef<建档数据 | null>(null);
  useEffect(() => { 取过.current = 建档; }, [建档]);
  const 开建档 = async (t: 建档标题, 项目?: 项目开关) => {
    起点.current = document.activeElement as HTMLElement | null;
    set取档中(true);
    try {
      const d = 取过.current ?? (await 取建档数据());
      if (!d) return void set直开错({ 标题: t, 话: `项目模式没开，不能新建${b.customer}和项目` });
      set建档(d);
      set标题(t);
      set开关(项目 ?? 新建项目开关(d));
      set建档开着(true);
    } catch (出错) {
      set直开错({ 标题: t, 话: 动作出错话(出错, "没打开，请重试") });
    } finally {
      set取档中(false);
    }
  };
  const 弹框 = (
    <>
      {建档 && <建档弹窗 open={建档开着} 标题={标题} 项目={开关} 数据={建档} onClose={() => set建档开着(false)} afterClose={回起点} 焦={焦} />}
      <Modal open={!!直开错} title={直开错?.标题} footer={null} width={420} onCancel={() => set直开错(null)} afterClose={回起点} rootClassName={焦.类} focusable={{ focusTriggerAfterClose: 焦.可还 }} destroyOnHidden>
        <div role="alert" className="csq-err">{直开错?.话}</div>
      </Modal>
    </>
  );
  return { 开建档, 弹框, 取档中 };
}
