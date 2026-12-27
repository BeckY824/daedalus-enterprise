import type { ReactNode } from "react";
import { DatabaseOutlined, ProjectOutlined, RobotOutlined, ShareAltOutlined, SwapOutlined, TeamOutlined, UserOutlined } from "@/components/icons";

/** 设置左栏 7 组的图标（T-1106） */
export const 组图标: Record<string, ReactNode> = {
  people: <TeamOutlined aria-hidden />,
  switches: <SwapOutlined aria-hidden />,
  lead: <ShareAltOutlined aria-hidden />,
  project: <ProjectOutlined aria-hidden />,
  biz: <RobotOutlined aria-hidden />,
  data: <DatabaseOutlined aria-hidden />,
  me: <UserOutlined aria-hidden />,
};
