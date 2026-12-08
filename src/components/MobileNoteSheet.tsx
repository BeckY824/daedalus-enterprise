"use client";

import { useEffect, useRef, useState } from "react";
import { Modal, Select } from "antd";
import { 搜客户, type 可挑客户 } from "@/app/(app)/customers/[id]/pick";
import { useBusiness } from "@/lib/business-client";

/**
 * 手机底栏「速记」（二阶段 10.3 小单 B）：挑一位客户，去他的页——客户页顶部本来就有速记框（RecordView），
 * 粘一段 / 写几句、AI 解析或直接记，权限、查重、必须挂项目这些规矩全在那条路上，这里不开新的写库路径。
 * 挑人走现成的 搜客户（服务端按可见范围搜，没输字给最近跟进的几位）；没权限看的客户搜不到，也进不去。
 * 语音这一版不做（语音识别账号还没开，见 M-版本-10）。
 */
export default function MobileNoteSheet({ open, onClose, 去 }: { open: boolean; onClose: () => void; 去: (href: string) => void }) {
  const b = useBusiness();
  const [候选, set候选] = useState<可挑客户[]>([]);
  const [搜着, set搜着] = useState(false);
  const 次 = useRef(0);

  function 搜(词: string) {
    const n = ++次.current;
    set搜着(true);
    void 搜客户(词)
      .then((rows) => { if (n === 次.current) set候选(rows); })
      .catch(() => { if (n === 次.current) set候选([]); })
      .finally(() => { if (n === 次.current) set搜着(false); });
  }

  // 挂上就拉一次「最近跟进的几位」（不靠 afterOpenChange：动画回调在部分环境不触发）
  useEffect(() => { 搜(""); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      title="速记"
      destroyOnHidden
      width="100%"
      className="m-note-sheet"
    >
      <div className="m-note-hint">先挑一位{b.customer}，到他的页面顶部写速记</div>
      <Select
        showSearch
        autoFocus
        filterOption={false}
        loading={搜着}
        placeholder={`搜${b.customer}名、公司或电话`}
        aria-label={`挑${b.customer}`}
        style={{ width: "100%" }}
        onSearch={搜}
        notFoundContent={搜着 ? "搜索中…" : `没有找到${b.customer}`}
        options={候选.map((c) => ({ value: c.id, label: c.附注 ? `${c.name} · ${c.附注}` : c.name }))}
        onChange={(id: string) => { onClose(); 去(`/customers/${id}`); }}
      />
    </Modal>
  );
}
