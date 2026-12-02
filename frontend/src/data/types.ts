/** 工作台的记录、分页结果与操作回执。 */

export type EntryRow = {
  id: number
  status: string
  pending: boolean
  abnormal: boolean
  [field: string]: string | number | boolean
}

export type ModuleMeta = {
  key: string
  name: string
  entity: string
  desc: string
  fields: string[]
  statuses: string[]
  actions: string[]
  actionTargets: Record<string, string>
  /** 按照记录当前状态给出可办动作；未登记的模块使用 actions 全集。 */
  actionsFor?: Record<string, string[]>
  hold?: { action: string; source: string; match_field: string; source_status: string; message: string } | null
  metrics: string[]
  /** 是否允许从列表页手工登记。放行单、复看、派活和实拆票由现场流程生成。 */
  allowCreate?: boolean
  /** 与 metrics 一一对应的状态口径；第一项为 null 时表示取总数。 */
  metricStatuses?: (string | null)[]
}

export type PageResult = {
  items: EntryRow[]
  total: number
  page: number
  size: number
}

export type ActionResult = {
  ok: boolean
  message: string
}

export type OverviewResult = {
  cards: { label: string; value: number }[]
  modules: { name: string; created: number; pending: number; abnormal: number }[]
}
