<template>
  <section class="page" :data-module="meta.key">
    <header class="page-head">
      <div>
        <h2>{{ meta.name }}</h2>
        <p class="page-desc">{{ meta.desc }}</p>
      </div>
      <div class="page-actions">
        <button v-if="meta.allowCreate !== false" class="btn primary" data-testid="open-create" type="button" @click="openCreate">
          登记{{ meta.entity }}
        </button>
        <button class="btn" data-testid="export" type="button" @click="exportRows">
          导出{{ meta.name }}清单
        </button>
      </div>
    </header>

    <div class="stat-row">
      <article v-for="item in stats" :key="item.label" class="stat-card">
        <span class="stat-label">{{ item.label }}</span>
        <strong class="stat-value">{{ item.value }}</strong>
      </article>
    </div>

    <p class="status-legend">
      <span v-for="item in statusSummary" :key="item.status" class="legend-item">
        {{ item.status }}：{{ item.count }}
      </span>
    </p>

    <form class="filter-bar" @submit.prevent="reload">
      <label v-for="field in filterFields" :key="field" class="filter-item">
        <span>{{ field }}</span>
        <input v-model="filters[field]" :data-testid="`filter-${field}`" :placeholder="`按${field}检索`" />
      </label>
      <button class="btn" data-testid="query" type="submit">查询</button>
      <button class="btn ghost" data-testid="reset" type="button" @click="resetFilters">重置条件</button>
    </form>

    <div class="table-scroll"><table class="data-table">
      <thead>
        <tr>
          <th v-for="column in meta.fields" :key="column">{{ column }}</th>
          <th>当前状态</th>
          <th>可执行动作</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="row in rows" :key="String(row.id)" :data-testid="`row-${row.id}`" :data-status="String(row.status)">
          <td v-for="column in meta.fields" :key="column">{{ row[column] ?? '—' }}</td>
          <td>{{ row.status }}</td>
          <td class="row-actions">
            <button
              v-for="action in availableActions(row)"
              :key="action"
              class="link"
              type="button"
              :data-testid="`action-${row.id}-${action}`"
              @click="runAction(action, row)"
            >
              {{ action }}
            </button>
            <button
              v-if="meta.key === 'stakedispatch'"
              class="link"
              type="button"
              :data-testid="`offline-${row.id}`"
              @click="inspectOffline(row)"
            >
              回查旧单
            </button>
            <span v-if="!availableActions(row).length && meta.key !== 'stakedispatch'" class="muted-inline">
              按当前状态无可办动作
            </span>
          </td>
        </tr>
        <tr v-if="!rows.length">
          <td :colspan="meta.fields.length + 2" class="empty-state">
            暂无{{ meta.name }}数据{{ meta.allowCreate === false ? '，由现场流程生成' : `，可先登记${meta.entity}` }}
          </td>
        </tr>
      </tbody>
    </table></div>

    <div v-if="showCreate" class="modal-backdrop" data-testid="create-modal">
      <form class="modal" @submit.prevent="submitCreate">
        <h3>登记{{ meta.entity }}</h3>
        <label v-for="field in meta.fields" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="createValues[field]" :data-testid="`create-${field}`" :required="domainRequired.includes(field)" />
        </label>
        <div class="page-actions">
          <button class="btn" type="button" @click="showCreate = false">取消</button>
          <button class="btn primary" data-testid="submit-create" type="submit" :disabled="creating">
            {{ creating ? '提交中…' : '确认登记' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="pendingAction" class="modal-backdrop" data-testid="action-modal">
      <form class="modal" @submit.prevent="submitAction">
        <h3>{{ pendingAction.action }}</h3>
        <p class="page-desc">{{ actionHint(pendingAction.action) }}</p>
        <label v-for="field in pendingAction.inputs" :key="field" class="create-field">
          <span>{{ field }}</span>
          <input v-model="actionValues[field]" :data-testid="`action-input-${field}`" />
        </label>
        <p v-if="pendingAction.action === '领取离线工作' && pendingAction.scope.length" class="page-desc">
          放行范围：{{ pendingAction.scope.join('、') }}；不填本次先做桩位时默认全部列入本次。
        </p>
        <div class="page-actions">
          <button class="btn" type="button" @click="pendingAction = null">取消</button>
          <button class="btn primary" data-testid="submit-action" type="submit" :disabled="acting">
            {{ acting ? '办理中…' : '确认办理' }}
          </button>
        </div>
      </form>
    </div>

    <div v-if="offlineView" class="modal-backdrop" data-testid="offline-modal">
      <div class="modal">
        <h3>离线旧单回查</h3>
        <dl class="offline-detail">
          <div v-for="item in offlineView" :key="item.label">
            <dt>{{ item.label }}</dt>
            <dd>{{ item.value || '—' }}</dd>
          </div>
        </dl>
        <div class="page-actions">
          <button class="btn" type="button" @click="offlineView = null">关闭</button>
        </div>
      </div>
    </div>

    <p v-if="lastMessage" class="receipt-text" data-testid="receipt">{{ lastMessage }}</p>

    <footer class="page-foot">
      <span>共 {{ total }} 条{{ meta.name }}记录</span>
      <span v-if="errorMessage" class="error-text">{{ errorMessage }}</span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'

import {
  createEntry,
  downloadEntries,
  listEntries,
  moduleMeta,
  runAction as applyAction,
} from '@/api/local-service'
import type { EntryRow } from '@/data/types'
import { domainFor } from '@/domain'

const props = defineProps<{ moduleKey: string }>()
const meta = moduleMeta(props.moduleKey)
const rows = ref<EntryRow[]>([])
const total = ref(0)
const errorMessage = ref('')
const lastMessage = ref('')
const filters = ref<Record<string, string>>({})
const filterFields = meta.fields.slice(0, 3)
const showCreate = ref(false)
const creating = ref(false)
const createValues = ref<Record<string, string>>({})
const domainRequired = domainFor(props.moduleKey).REQUIRED_FIELDS as string[]
const pendingAction = ref<{ action: string; row: EntryRow; inputs: string[]; scope: string[] } | null>(null)
const actionValues = ref<Record<string, string>>({})
const acting = ref(false)
const offlineView = ref<{ label: string; value: string }[] | null>(null)

const stats = computed(() =>
  meta.metrics.map((label, index) => {
    const status = meta.metricStatuses?.[index] ?? meta.statuses[index]
    const value = status === null
      ? total.value
      : rows.value.filter((row) => String(row.status) === status).length
    return { label, value }
  }),
)
const statusSummary = computed(() =>
  meta.statuses.map((status) => ({
    status,
    count: rows.value.filter((row) => String(row.status) === status).length,
  })),
)

// 各页面按记录当前状态给出可办动作；没有配置状态矩阵的模块沿用动作全集。
function availableActions(row: EntryRow): string[] {
  return meta.actionsFor?.[String(row.status)] ?? meta.actions
}

function resetFilters() {
  filters.value = {}
  void reload()
}

async function exportRows() {
  errorMessage.value = ''
  try {
    await downloadEntries(meta.key, filters.value)
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '导出失败'
  }
}

function openCreate() {
  createValues.value = Object.fromEntries(meta.fields.map((field) => [field, '']))
  errorMessage.value = ''
  showCreate.value = true
}

async function submitCreate() {
  creating.value = true
  errorMessage.value = ''
  try {
    const result = await createEntry(meta.key, createValues.value)
    if (!result.ok) throw new Error(result.message)
    showCreate.value = false
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登记失败'
  } finally {
    creating.value = false
  }
}

const ACTION_INPUTS: Record<string, string[]> = {
  'root:更正根况': ['更正根况'],
  'root:领取复看': ['领取人'],
  'root:接手复看': ['领取人'],
  'root:提交复看': ['复看结论'],
  'rootrecheck:领取复看': ['领取人'],
  'rootrecheck:提交复核': ['复看结论', '新根况'],
  'rootrelease:领取离线工作': ['守桩人', '本次先做桩位'],
  'stake:登记实拆': ['实际拆桩时刻'],
  'stake:开具现场实拆票': ['桩体编号', '实际拆桩时刻'],
  'stakedispatch:开具现场实拆票': ['桩体编号', '实际拆桩时刻'],
}

function actionHint(action: string): string {
  if (action === '更正根况') return '根况更正后从原放行单发复看单，同时撤下旧单对未开工桩位的正式开工动作。'
  if (action === '领取离线工作') return '守桩人领取后生成手机离线派活，旧单可回查；本次未选的放行桩位留待下次进入。'
  if (action === '登记实拆') return '现场票未回传时按现场登记时刻记录；同一实拆票重复回传不会重复计入。'
  if (action === '开具现场实拆票') return '断网现场先留票：只记实际拆桩时刻与桩号，等回传后才写入实拆历史。'
  return '按当前放行状态办理，结果写入本机并联动支撑桩与放行单。'
}

async function runAction(action: string, row: EntryRow) {
  errorMessage.value = ''
  lastMessage.value = ''
  const inputs = ACTION_INPUTS[`${meta.key}:${action}`] ?? []
  if (inputs.length) {
    pendingAction.value = {
      action,
      row,
      inputs,
      scope: String(row['可作业桩位'] ?? '').split(/[、,，;；\s]+/).filter(Boolean),
    }
    actionValues.value = Object.fromEntries(inputs.map((field) => [field, '']))
    return
  }
  await performAction(action, row, {})
}

async function submitAction() {
  if (!pendingAction.value) return
  acting.value = true
  await performAction(pendingAction.value.action, pendingAction.value.row, actionValues.value)
  if (!errorMessage.value) pendingAction.value = null
  acting.value = false
}

async function performAction(action: string, row: EntryRow, values: Record<string, string>) {
  errorMessage.value = ''
  try {
    const result = await applyAction(meta.key, Number(row.id), action, values)
    if (!result.ok) throw new Error(result.message)
    lastMessage.value = result.message
    await reload()
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '操作失败'
  }
}

// 守桩人手机上的离线旧单：即使放行单已撤下或已核销，也按派活时快照回查。
function inspectOffline(row: EntryRow) {
  const releaseNo = String(row['放行单号'] ?? '')
  const release = listEntries('rootrelease').items.find(
    (item) => String(item['放行单号'] ?? '') === releaseNo,
  )
  offlineView.value = [
    { label: '派活单号', value: String(row['派活单号'] ?? '') },
    { label: '离线文件', value: String(row['离线文件'] ?? '') },
    { label: '守桩人', value: String(row['守桩人'] ?? '') },
    { label: '领取时间', value: String(row['领取时间'] ?? '') },
    { label: '本次可作业桩位', value: String(row['可作业桩位'] ?? '') },
    { label: '留待下次桩位', value: String(row['留待下次桩位'] ?? '') },
    { label: '派活回传状态', value: String(row['回传状态'] ?? '') },
    { label: '原放行单号', value: releaseNo },
    { label: '原放行单状态', value: String(release?.status ?? '本机无该单，按离线快照回查') },
    { label: '原放行范围', value: String(release?.['放行范围'] ?? row['可作业桩位'] ?? '') },
    { label: '原放行单可作业桩位', value: String(release?.['可作业桩位'] ?? '') },
    { label: '原放行单备注', value: String(release?.['附注'] ?? '') },
  ]
}

let requestNumber = 0
async function reload() {
  const current = ++requestNumber
  errorMessage.value = ''
  try {
    const payload = await listEntries(meta.key, filters.value)
    if (current !== requestNumber) return
    rows.value = payload.items
    total.value = payload.total
  } catch (error) {
    if (current === requestNumber) errorMessage.value = error instanceof Error ? error.message : '业务列表读取失败'
  }
}

onMounted(reload)
</script>
