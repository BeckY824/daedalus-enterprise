-- 客户分配「公海领取」改叫「出公海归您（含他人分配）」（2026-12-03，E-797 第 2 条，Even 按建议）：别人从公海分给员工、脚本把客户放出公海也写这一项，员工会以为是自己点了领取。
-- 两样一起改：字典 custAssign 的默认第 3 项（id dict-custAssign-2，只改还叫「公海领取」的；人改过名、停用了的名字不动）、客户上存的值（只改值正好是「公海领取」的）。
-- 新名字被别的项占着（唯一键 kind + name）就不动字典项；字典项没改成时客户的值也不动，免得值对不上字典里任何一项。
-- 字典里一直没建过这一项（代码按默认名读）= 没有被人占用 / 改过名，客户的值照改。
-- 每次启动整个重跑：第二遍没有「公海领取」可改，什么也不写。本表客户行数 c2 约 2 万，一条 UPDATE。
UPDATE "EntDictItem" SET "name" = '出公海归您（含他人分配）'
  WHERE "id" = 'dict-custAssign-2' AND "kind" = 'custAssign' AND "name" = '公海领取'
    AND NOT EXISTS (SELECT 1 FROM "EntDictItem" WHERE "kind" = 'custAssign' AND "name" = '出公海归您（含他人分配）');
UPDATE "Customer" SET "assignWay" = '出公海归您（含他人分配）'
  WHERE "assignWay" = '公海领取'
    AND (NOT EXISTS (SELECT 1 FROM "EntDictItem" WHERE "id" = 'dict-custAssign-2')
      OR EXISTS (SELECT 1 FROM "EntDictItem" WHERE "id" = 'dict-custAssign-2' AND "name" = '出公海归您（含他人分配）'));
