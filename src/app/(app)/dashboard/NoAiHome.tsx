"use client";

import { 看别人时收 } from "@/components/ViewAsContext";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { useNavGo } from "@/lib/nav-pending";
import { Button } from "antd";
import { useBusiness } from "@/lib/business-client";
import { 项目视图地址 } from "@/lib/enterprise/project-view";
import { ApiOutlined } from "@/components/icons";
import type { 待分配数 } from "@/lib/enterprise/await-assign-core";
import HomeTodoGroup from "./HomeTodoGroup";
import HomeSummary from "./HomeSummary";
import type { 待回复主题数 } from "@/lib/enterprise/coach-todo-type";
// 只有名下有人超上限的管理角色才画：Modal 那一串（antd）不进每个首页的首屏 JS（速度闸门 A，PR #596）
const CapOverMark = dynamic(() => import("./CapOverMark").catch(() => ({ default: () => null })));
import type { 超上限的人 } from "@/lib/enterprise/cap-over-mark";
import type { ReactNode } from "react";
import AssignEtaLine from "./AssignEtaLine";
import RecyclePauseLine from "./RecyclePauseLine";
import ReceiveStatusLine from "./ReceiveStatusLine";
import type { 接收状态 as 接收状态型 } from "@/lib/enterprise/receive-calendar";
import type { 回收暂停提示 } from "@/lib/enterprise/recycle-cap";
import type { 轮到 } from "@/lib/enterprise/assign-eta";
import type { 待回复客户数 } from "@/lib/enterprise/reply-notice";
import { AI页签名 } from "@/lib/ai-tab-name";

/**
 * 企业版项目、但还没配 AI 时的首页（2026-10-26 用户定：首页改成对话框，和桌面端首页一样）。
 *
 * 原来没配 AI 时首页是老数据看板（Board，10-28 删了）：它和「数据」页是同一份东西，
 * 用户说过两处重复。首页的位置留给对话，
 * 这里只说一句「AI 还没配，配好就能问」，再给三个最常去的入口。
 * 左栏没有「新线索」这一项（10-29 左栏定稿），所以文案指到项目页右上角，并直接放一个「新线索」按钮进向导（10-30 交互审核）。
 */
/**
 * 找谁：企业版能配 AI 的是总管理（能改后台设置），业务角色「管理员」是只读的、配不了（11-03 C5-2）。
 * 原来一律写「请找管理员」，只读管理员自己打开首页看到「请找管理员」，不知道该找谁
 */
export default 看别人时收(function NoAiHome({ 管理员, 企业版 = false, 能新建 = true, 找谁 = "管理员", 待分配 = null, 待回复主题 = null, 待回复客户 = null, 轮到 = null, 待复核, 放弃条, 超上限们, 回收暂停 = null, 接收状态 = null, 提醒话们 }: { 管理员: boolean; 企业版?: boolean; /** 摆不摆「新线索」（服务端 能新建，1212A-71） */ 能新建?: boolean; 找谁?: string; /** 首页待办「待分配新线索 N 条」（11-21） */ 待分配?: 待分配数 | null; 待回复主题?: 待回复主题数 | null; 待回复客户?: 待回复客户数 | null; 轮到?: 轮到 | null; /** 待我复核（审核 11-18 节点 P2-3）：页面画好 <VerifyInbox> 递进来，这里不引 projects/actions */ 待复核?: ReactNode; /** 置顶「新分到你的线索，可以放弃（豁免）」（11-21）：页面画好 <GiveUpHomeTodo> 递进来 */ 放弃条?: ReactNode; /** 首页一行「名下 N 人超持有上限」（客户 11-29） */ 超上限们?: readonly 超上限的人[]; /** 被回收次数暂停的本人才有（E-926） */ 回收暂停?: 回收暂停提示 | null; 接收状态?: 接收状态型 | null; 提醒话们?: readonly string[] }) {
  const router = useRouter();
  const 去 = useNavGo();
  const 项目模式 = useBusiness().projectMode === true;
  return (
    <>
      <HomeSummary 话们={提醒话们}>
        {放弃条}
        <HomeTodoGroup 待分配={待分配} 待回复主题={待回复主题} 待回复客户={待回复客户} />
        {待复核}
        {超上限们?.length ? <CapOverMark 们={超上限们} /> : null}
      </HomeSummary>
      <RecyclePauseLine 提示={回收暂停} />
      <ReceiveStatusLine 状态={接收状态} />
      <AssignEtaLine 轮到={轮到} />
      <h1 className="start-h">首页</h1>
      <div className="start">
        <span className="start-badge">AI 未配置</span>
        <div className="start-t">配好 AI，这里就能直接问项目进展</div>
        <p className="start-s">
          {管理员
            ? `在 设置 → ${AI页签名} 填好模型，首页就是对话框：问哪些项目卡住了、让它记一条沟通。新客户从客户页右上角的「新建」建。`
            : `请找${找谁}在 设置 → ${AI页签名} 填好模型。配好之前，新客户从客户页右上角的「新建」建，项目、客户照常在左栏里用。`}
        </p>
        <div className="start-a">
          <Button onClick={() => router.push("/customers")}>客户</Button>
          {能新建 && <Button onClick={() => router.push("/customers?new=1")}>新建</Button>}
          {/* 项目模式关着没有项目页；企业版直接去客户页「项目」视图，团队版照旧 /projects */}
          {项目模式 && (
            <Button type={管理员 ? "default" : "primary"} onClick={() => 去.push(企业版 ? 项目视图地址 : "/projects")}>
              看项目
            </Button>
          )}
          {管理员 && (
            <Button type="primary" icon={<ApiOutlined />} onClick={() => router.push("/settings?tab=ai")}>
              去配置 AI
            </Button>
          )}
        </div>
      </div>
    </>
  );
}, { 能新建: false, 管理员: false });
