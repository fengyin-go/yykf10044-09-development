import type { EntryRow } from '@/data/types'

export const MODULE = 'root'
export const ENTITY = '根系检查'
export const NAME = '根系检查'
export const OPERATION_TERM = "登记根系检查"
export const FIELDS = ["母树编号", "检查株号", "桩位", "根况结论", "检查时间", "原放行单号", "原放行范围", "复看范围", "复看结论", "复查时间", "关联实拆票", "根况更正", "复核人", "负责人", "附注"]
export const REQUIRED_FIELDS = ["母树编号", "检查株号", "桩位"]
export const STATUS_ORDER = ["草稿", "已发单", "待复核", "复看中", "已复核"]
export const ACTION_RULES: Record<string, string> = {
  "发单": "已发单",
  "更正根况": "待复核",
  "领取复看": "复看中",
  "接手复看": "复看中",
  "提交复看": "已复核",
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
