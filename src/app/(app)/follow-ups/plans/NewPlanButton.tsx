"use client";
import { Button } from "antd";
import { PlusOutlined } from "@/components/icons";
import { WhyOff } from "@/components/SchemeC";

/** 跟进计划页的「新建计划」：页头和嵌入抽屉共用；有挡话（只看某人，T-0920）就灰着、写原因 */
export default function NewPlanButton({ 挡话, 小 = false, onClick }: { 挡话?: string; 小?: boolean; onClick: () => void }) {
  return (
    <WhyOff why={挡话}>
      <Button type="primary" size={小 ? "small" : undefined} icon={<PlusOutlined />} disabled={!!挡话} onClick={onClick}>新建计划</Button>
    </WhyOff>
  );
}
