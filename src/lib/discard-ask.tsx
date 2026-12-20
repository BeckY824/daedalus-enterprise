"use client";

/**
 * 「放弃填的内容？」那一问（放弃 / 留着草稿，先关掉 / 继续填）：form-guard（antd 表单弹窗）和项目页记沟通框（useFormDraft）共用一份，
 * 文案和按钮不另写一套。焦点落在「继续填」，顺手按回车不会把填的扔掉。
 */
import { Button, Space } from "antd";
import type { HookAPI } from "antd/es/modal/useModal";

export function 问放弃({ modal, 留草稿, 放弃, 留着, 结束 }: {
  modal: HookAPI;
  /** 有草稿可留（有存草稿的键）才摆「留着草稿，先关掉」 */
  留草稿: boolean;
  /** 选「放弃」：删草稿 + 关框 */
  放弃: () => void;
  /** 选「留着草稿，先关掉」：存好草稿 + 关框 */
  留着: () => void;
  /** 问框关掉之后（不管选了哪个） */
  结束?: () => void;
}) {
  const 框 = modal.confirm({
    title: "放弃填的内容？",
    content: 留草稿 ? "还没保存。留着草稿的话，下次在这台电脑上打开同一个弹窗能接着填。" : "改的还没保存。",
    okText: "继续填",
    focusable: { autoFocusButton: "ok" },
    // 盖在所有录入弹窗上面（就地建渠道那个小框是 1100）
    zIndex: 1200,
    afterClose: () => 结束?.(),
    footer: (_, { OkBtn }) => (
      <Space style={{ display: "flex", justifyContent: "flex-end", marginTop: 16 }}>
        <Button danger onClick={() => { 放弃(); 框.destroy(); }}>放弃</Button>
        {留草稿 && <Button onClick={() => { 留着(); 框.destroy(); }}>留着草稿，先关掉</Button>}
        <OkBtn />
      </Space>
    ),
  });
}
