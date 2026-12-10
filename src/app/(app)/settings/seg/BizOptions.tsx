"use client";

import { Form, Select } from "antd";

export default function BizOptions({ examples }: { examples: { grades: string[]; sources: string[]; industries: string[] } }) {
  const tags = (id: string, placeholder: string) => (
    <Select data-set-id={id} mode="tags" tokenSeparators={[",", "，", "\n"]} placeholder={placeholder} open={false} suffixIcon={null} />
  );
  return (
    <>
        <Form.Item name="grades" label="档案字段 2 的选项" extra="回车或逗号分隔。删掉某项不会影响已存了该值的记录，只是新录入时选不到。" rules={[{ required: true, message: "至少一项" }]}>
          {tags("business.grades", `${examples.grades.slice(0, 3).join("、")}…`)}
        </Form.Item>
        <Form.Item name="sources" label="线索来源选项" extra="录入时的候选；不在这里的也能直接填。" rules={[{ required: true, message: "至少一项" }]}>
          {tags("business.sources", `${examples.sources.slice(0, 3).join("、")}…`)}
        </Form.Item>
        <Form.Item name="industries" label="行业选项" extra="线索和客户的「行业」都用这份当候选，也能直接填。" rules={[{ required: true, message: "至少一项" }]}>
          {tags("business.industries", `${examples.industries.slice(0, 3).join("、")}…`)}
        </Form.Item>
    </>
  );
}
