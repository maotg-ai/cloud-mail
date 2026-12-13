<template>
  <div class="tenant-page">
    <div class="header-actions">
      <Icon class="icon" icon="ion:add-outline" width="23" height="23" @click="openAdd"/>
      <span class="page-title">{{ $t('tenantManage') }}</span>
      <Icon class="icon" icon="ion:reload" width="18" height="18" @click="getList(true)"/>
    </div>

    <el-scrollbar class="scrollbar">
      <div class="loading" :class="listLoading ? 'loading-show' : 'loading-hide'">
        <loading/>
      </div>
      <div class="table-card">
        <el-table :data="tenantData" :fit="true" style="width: 100%">
          <el-table-column :label="$t('tenantName')" min-width="130" show-overflow-tooltip>
            <template #default="props">
              <div class="tenant-name">
                <span class="brand-dot" :style="{background: props.row.brandColor || 'var(--brand-color)'}"></span>
                {{ props.row.name }}
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('tenantDomain')" min-width="160" prop="domain" show-overflow-tooltip/>
          <el-table-column :label="$t('tenantBrand')" min-width="130" show-overflow-tooltip>
            <template #default="props">{{ props.row.brandTitle || '-' }}</template>
          </el-table-column>
          <el-table-column :label="$t('tenantUsers')" min-width="110">
            <template #default="props">
              {{ props.row.userCount }} / {{ props.row.maxUsers || $t('unlimited') }}
            </template>
          </el-table-column>
          <el-table-column :label="$t('tenantAccounts')" min-width="110">
            <template #default="props">
              {{ props.row.accountCount }} / {{ props.row.maxAccounts || $t('unlimited') }}
            </template>
          </el-table-column>
          <el-table-column :label="$t('tenantExpire')" min-width="120">
            <template #default="props">
              <el-tag v-if="props.row.expired" type="danger" disable-transitions>{{ $t('expired') }}</el-tag>
              <span v-else-if="props.row.expireTime">{{ formatExpire(props.row.expireTime) }}</span>
              <span v-else>{{ $t('unlimited') }}</span>
            </template>
          </el-table-column>
          <el-table-column label="Resend" min-width="120">
            <template #default="props">
              <el-tag v-if="props.row.resendConfigured" type="success" disable-transitions>
                {{ props.row.resendMask }}
              </el-tag>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('tenantAdmins')" min-width="160" show-overflow-tooltip>
          <template #default="props">{{ (props.row.admins || []).join(', ') || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('tabStatus')" min-width="80">
            <template #default="props">
              <el-tag v-if="props.row.status === 1" type="success" disable-transitions>{{ $t('tenantEnabled') }}</el-tag>
              <el-tag v-else type="info" disable-transitions>{{ $t('tenantDisabled') }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('action')" width="150" fixed="right">
            <template #default="props">
              <el-button size="small" type="primary" plain @click="openEdit(props.row)">{{ $t('edit') }}</el-button>
              <el-button size="small" type="danger" plain @click="remove(props.row)">{{ $t('delete') }}</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="empty" v-if="!listLoading && tenantData.length === 0">
          <el-empty :description="$t('tenantEmpty')"/>
        </div>
      </div>
      <div class="tip">{{ $t('tenantTip') }}</div>
    </el-scrollbar>

    <el-dialog v-model="showForm" :title="form.tenantId ? $t('tenantEdit') : $t('tenantAdd')" class="tenant-dialog">
      <el-form :model="form" label-width="110px" label-position="left">
        <el-form-item :label="$t('tenantName')" required>
          <el-input v-model="form.name" :placeholder="$t('tenantNamePlaceholder')"/>
        </el-form-item>
        <el-form-item :label="$t('tenantDomain')" required>
          <el-input v-model="form.domain" placeholder="example.com"/>
        </el-form-item>
        <el-form-item :label="$t('tenantBrand')">
          <el-input v-model="form.brandTitle" :placeholder="$t('tenantBrandPlaceholder')"/>
        </el-form-item>
        <el-form-item :label="$t('tenantBrandColor')">
          <div class="color-row">
            <el-color-picker v-model="form.brandColor"/>
            <el-input v-model="form.brandColor" placeholder="#1890ff" class="color-input"/>
          </div>
        </el-form-item>
        <el-form-item :label="$t('tenantMaxUsers')">
          <el-input-number v-model="form.maxUsers" :min="0" :max="999999"/>
          <span class="form-hint">{{ $t('tenantZeroUnlimited') }}</span>
        </el-form-item>
        <el-form-item :label="$t('tenantMaxAccounts')">
          <el-input-number v-model="form.maxAccounts" :min="0" :max="999999"/>
          <span class="form-hint">{{ $t('tenantZeroUnlimited') }}</span>
        </el-form-item>
        <el-form-item :label="$t('tenantExpire')">
          <el-date-picker v-model="form.expireDate" type="date" clearable
                          :placeholder="$t('tenantExpirePlaceholder')"/>
        </el-form-item>
        <el-form-item :label="$t('tenantResendKey')">
          <el-input v-model="form.resendToken" type="password" show-password autocomplete="off"
                    :placeholder="form.resendConfigured ? $t('tenantResendConfigured', {msg: form.resendMask}) : $t('tenantResendPlaceholder')"/>
          <el-checkbox v-if="form.tenantId && form.resendConfigured" v-model="form.clearResend">
            {{ $t('tenantResendClear') }}
          </el-checkbox>
        </el-form-item>
        <el-form-item :label="$t('tenantAdminEmail')">
          <el-input v-model="form.adminEmail" :placeholder="$t('tenantAdminEmailPlaceholder')"/>
        </el-form-item>
        <el-form-item :label="$t('tabStatus')">
          <el-switch v-model="form.status" :active-value="1" :inactive-value="0"
                     :active-text="$t('tenantEnabled')" :inactive-text="$t('tenantDisabled')"/>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="showForm = false">{{ $t('cancel') }}</el-button>
        <el-button type="primary" :loading="submitLoading" @click="submit">{{ $t('save') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import {defineOptions, reactive, ref} from "vue"
import {Icon} from "@iconify/vue";
import loading from "@/components/loading/index.vue";
import {tenantList, tenantAdd, tenantUpdate, tenantDelete} from "@/request/tenant.js";
import dayjs from "dayjs";
import {tzDayjs} from "@/utils/day.js";
import {useI18n} from "vue-i18n";

defineOptions({
  name: 'tenant'
})

const {t} = useI18n()
const tenantData = reactive([])
const listLoading = ref(true)
const showForm = ref(false)
const submitLoading = ref(false)

const form = reactive({
  tenantId: null,
  name: '',
  domain: '',
  brandTitle: '',
  brandColor: '',
  maxUsers: 0,
  maxAccounts: 0,
  expireDate: null,
  status: 1,
  resendToken: '',
  resendConfigured: false,
  resendMask: '',
  clearResend: false,
  adminEmail: ''
})

getList(true)

function getList(showLoading = false) {
  if (showLoading) listLoading.value = true
  tenantList().then(list => {
    tenantData.length = 0
    tenantData.push(...list)
  }).finally(() => {
    listLoading.value = false
  })
}

function formatExpire(expireTime) {
  return tzDayjs(expireTime).subtract(1, 'second').format('YYYY-MM-DD')
}

function resetForm() {
  form.tenantId = null
  form.name = ''
  form.domain = ''
  form.brandTitle = ''
  form.brandColor = ''
  form.maxUsers = 0
  form.maxAccounts = 0
  form.expireDate = null
  form.status = 1
  form.resendToken = ''
  form.resendConfigured = false
  form.resendMask = ''
  form.clearResend = false
  form.adminEmail = ''
}

function openAdd() {
  resetForm()
  showForm.value = true
}

function openEdit(row) {
  form.tenantId = row.tenantId
  form.name = row.name
  form.domain = row.domain
  form.brandTitle = row.brandTitle || ''
  form.brandColor = row.brandColor || ''
  form.maxUsers = row.maxUsers || 0
  form.maxAccounts = row.maxAccounts || 0
  form.expireDate = row.expireTime ? tzDayjs(row.expireTime).subtract(1, 'second').toDate() : null
  form.status = row.status
  form.resendToken = ''
  form.resendConfigured = !!row.resendConfigured
  form.resendMask = row.resendMask || ''
  form.clearResend = false
  form.adminEmail = (row.admins || [])[0] || ''
  showForm.value = true
}

function submit() {
  if (submitLoading.value) return
  if (!form.name.trim()) {
    ElMessage({message: t('tenantNameEmpty'), type: 'error', plain: true})
    return
  }
  if (!form.domain.trim()) {
    ElMessage({message: t('tenantDomainEmpty'), type: 'error', plain: true})
    return
  }
  const payload = {
    tenantId: form.tenantId,
    name: form.name.trim(),
    domain: form.domain.trim().toLowerCase().replace(/^@/, ''),
    brandTitle: form.brandTitle.trim(),
    brandColor: form.brandColor || '',
    maxUsers: form.maxUsers || 0,
    maxAccounts: form.maxAccounts || 0,
    expireTime: form.expireDate
        ? dayjs(form.expireDate).add(1, 'day').startOf('day').utc().format('YYYY-MM-DD HH:mm:ss')
        : null,
    status: form.status,
    adminEmail: form.adminEmail.trim()
  }
  // resendToken：新建直接带；编辑时勾清除传空串、填了新值传新值、都没动则不传（不改）
  if (!form.tenantId) {
    payload.resendToken = form.resendToken.trim()
  } else if (form.clearResend) {
    payload.resendToken = ''
  } else if (form.resendToken.trim()) {
    payload.resendToken = form.resendToken.trim()
  }
  submitLoading.value = true
  const request = form.tenantId ? tenantUpdate(payload) : tenantAdd(payload)
  request.then(() => {
    showForm.value = false
    ElMessage({message: t('tenantSaveSuccess'), type: 'success', plain: true})
    getList()
  }).finally(() => {
    submitLoading.value = false
  })
}

function remove(row) {
  ElMessageBox.confirm(t('tenantDeleteConfirm', {msg: row.name}), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    tenantDelete(row.tenantId).then(() => {
      ElMessage({message: t('delSuccessMsg'), type: 'success', plain: true})
      getList()
    })
  }).catch(() => {})
}
</script>

<style scoped lang="scss">
.tenant-page {
  height: 100%;
  overflow: hidden;
}

.header-actions {
  padding: 9px 15px;
  display: flex;
  gap: 18px;
  align-items: center;
  box-shadow: inset 0 -1px 0 0 rgba(100, 121, 143, 0.12);
  font-size: 18px;

  .page-title {
    font-size: 15px;
    font-weight: 600;
  }

  .icon {
    cursor: pointer;
  }
}

.scrollbar {
  height: calc(100% - 48px);
  position: relative;
  background: var(--settings-page-background);
}

.table-card {
  margin: 15px;
  padding: 6px 10px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 14px;
  box-shadow: 0 6px 24px rgba(15, 23, 42, 0.06);
  overflow: hidden;
}

.tenant-name {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
}

.brand-dot {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  flex-shrink: 0;
}

.tip {
  margin: 0 15px 20px;
  color: var(--secondary-text-color);
  font-size: 13px;
  line-height: 1.7;
}

.empty {
  display: flex;
  justify-content: center;
}

.color-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.color-input {
  width: 140px;
}

.form-hint {
  margin-left: 10px;
  color: var(--secondary-text-color);
  font-size: 12px;
}

:deep(.tenant-dialog.el-dialog) {
  width: 520px !important;
  max-width: calc(100vw - 32px);
}

.loading {
  position: absolute;
  left: 0;
  top: 0;
  width: 100%;
  height: 100%;
  display: flex;
  justify-content: center;
  align-items: center;
  background: var(--loadding-background);
  z-index: 2;
}

.loading-show {
  transition: all 200ms ease 200ms;
  opacity: 1;
}

.loading-hide {
  pointer-events: none;
  transition: var(--loading-hide-transition);
  opacity: 0;
}

:deep(.el-table__inner-wrapper:before) {
  background: var(--el-bg-color);
}
</style>
