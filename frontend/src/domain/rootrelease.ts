import type { EntryRow } from '@/data/types'

export const MODULE = 'rootrelease'
export const ENTITY = '根系复核放行单'
export const NAME = '根系复核放行单'
export const OPERATION_TERM = "放行单"
export const FIELDS = ["放行单号", "母树编号", "放行株号", "放行范围", "本次可作业", "检查范围", "可作业桩位", "不可作业桩位", "复看来源单号", "复看移出桩位", "发单时间", "领用守桩人", "离线领取时间", "回传时间", "撤下时间", "负责人", "附注"]
export const REQUIRED_FIELDS = ["放行单号", "母树编号", "可作业桩位"]
export const STATUS_ORDER = ["待领取", "执行中", "已核销", "已撤下"]
export const ACTION_RULES: Record<string, string> = {
  "领取离线工作": "执行中",
  "回传核销": "已核销",
  "撤下旧单": "已撤下",
}

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}
