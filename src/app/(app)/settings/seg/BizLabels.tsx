"use client";

import { Alert, Col, Form, Input, Row, Typography } from "antd";
import { 阶段名上限 } from "@/lib/business-config";
import { FOLLOW_STATUSES, DECISION_STATUSES, OPP_STAGES } from "@/lib/constants";

export default function BizLabels({ 企业版, 旧状态有冲突 }: { 企业版: boolean; 旧状态有冲突: boolean }) {
  return (
    <>
        {!企业版 && <>
        <Typography.Title level={5} style={{ marginTop: 8 }}>状态显示名</Typography.Title>
        {旧状态有冲突 && <Alert type="warning" showIcon title="已有状态显示名冲突" description="页面会附上原状态以便区分。请在下面修正重复或借用其他状态的名称后保存。" style={{ marginBottom: 12 }} />}
        <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
          留空即用原名。各状态名称不能重复，也不能借用其他状态或预设的名称；改名不会改变状态对应的统计和流程。
        </Typography.Paragraph>
        <Row gutter={[12, 0]}>
          {[...FOLLOW_STATUSES, ...DECISION_STATUSES].map((v) => (
            <Col xs={12} sm={8} md={6} key={v}>
              <Form.Item name={["statusLabels", v]} label={v} rules={[{ max: 8, message: "8 字以内" }]}>
                <Input data-set-id="business.status_labels" placeholder={v} allowClear />
              </Form.Item>
            </Col>
          ))}
        </Row>

        {/*
          商机阶段名（2026-10-21 用户放行：企业版团队内贸、外贸一起用，外贸那套「询盘 / 寄样」内贸的人不对口）。
          只改显示，存的值不动；全队一份，随团队同步
        */}
        <Typography.Title level={5} style={{ marginTop: 8 }}>商机阶段名</Typography.Title>
        <Typography.Paragraph type="secondary" style={{ fontSize: 13, marginBottom: 12 }}>
          商机从左到右走这五步，最后一步是成交。留空即用原名；改名只改叫法，商机停在哪一步、看板漏斗、赢单和转订单都不受影响。团队里全员一起换。
        </Typography.Paragraph>
        <Row gutter={[12, 0]} data-testid="stage-labels">
          {OPP_STAGES.map((v, i) => (
            <Col xs={12} sm={8} md={6} lg={{ flex: "20%" }} key={v}>
              <Form.Item name={["stageLabels", v]} label={`第 ${i + 1} 步 · ${v}`} rules={[{ max: 阶段名上限, message: `${阶段名上限} 字以内` }]}>
                <Input data-set-id="business.stage_labels" placeholder={v} allowClear maxLength={阶段名上限 * 2} />
              </Form.Item>
            </Col>
          ))}
        </Row>
        </>}
    </>
  );
}
