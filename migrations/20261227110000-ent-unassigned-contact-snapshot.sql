-- 联系人移出时的整份快照（T-1358，E-1666）：性别、生日、爱好、地址、号码几行、项目角色、关联客户。挂回时照它还原。可空、不回填；只放 ADD COLUMN（README 第 4 条）
ALTER TABLE "UnassignedContact" ADD COLUMN "snapshot" TEXT;
