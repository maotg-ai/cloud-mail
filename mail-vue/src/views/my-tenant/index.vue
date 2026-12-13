<template>
  <div class="tenant-page">
    <div class="header-actions">
      <span class="page-title">{{ $t('myTenant') }}</span>
      <Icon class="icon" icon="ion:reload" width="18" height="18" @click="load"/>
    </div>
    <el-scrollbar class="scrollbar">
      <div class="table-card">
        <el-form :model="form" label-width="110px" label-position="left">
          <el-form-item :label="$t('tenantName')">
            <el-input v-model="form.name" disabled/>
          </el-form-item>
          <el-form-item :label="$t('tenantDomain')">
            <el-input v-model="form.domain" disabled/>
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
          <el-form-item :label="$t('tenantResendKey')">
            <el-input v-model="form.resendToken" type="password" show-password autocomplete="off"
                      :placeholder="form.resendConfigured ? $t('tenantResendConfigured', {msg: form.resendMask}) : $t('tenantResendPlaceholder')"/>
            <el-checkbox v-if="form.resendConfigured" v-model="form.clearResend">
              {{ $t('tenantResendClear') }}
            </el-checkbox>
          </el-form-item>
          <el-form-item>
            <el-button type="primary" :loading="submitLoading" @click="submit">{{ $t('save') }}</el-button>
          </el-form-item>
        </el-form>
      </div>
      <div class="tip">{{ $t('myTenantTip') }}</div>
    </el-scrollbar>
  </div>
</template>

<script setup>
import {reactive, ref} from "vue";
import {Icon} from "@iconify/vue";
import {ElMessage} from "element-plus";
import {useI18n} from "vue-i18n";
import {myTenantGet, myTenantUpdate} from "@/request/tenant.js";

const {t} = useI18n()
const submitLoading = ref(false)
const form = reactive({
  name: '', domain: '', brandTitle: '', brandColor: '',
  resendToken: '', resendConfigured: false, resendMask: '', clearResend: false
})

function apply(row) {
  form.name = row.name || ''
  form.domain = row.domain || ''
  form.brandTitle = row.brandTitle || ''
  form.brandColor = row.brandColor || ''
  form.resendToken = ''
  form.resendConfigured = !!row.resendConfigured
  form.resendMask = row.resendMask || ''
  form.clearResend = false
}

function load() {
  myTenantGet().then(apply).catch(() => {})
}

function submit() {
  if (submitLoading.value) return
  const payload = {brandTitle: form.brandTitle.trim(), brandColor: form.brandColor || ''}
  if (form.clearResend) {
    payload.resendToken = ''
  } else if (form.resendToken.trim()) {
    payload.resendToken = form.resendToken.trim()
  }
  submitLoading.value = true
  myTenantUpdate(payload).then(row => {
    apply(row)
    ElMessage({message: t('tenantSaveSuccess'), type: 'success', plain: true})
  }).finally(() => {
    submitLoading.value = false
  })
}

load()
</script>

<style scoped lang="scss">
.tenant-page { height: 100%; overflow: hidden; }
.header-actions {
  padding: 9px 15px; display: flex; gap: 18px; align-items: center;
  box-shadow: inset 0 -1px 0 0 rgba(100, 121, 143, 0.12); font-size: 18px;
  .page-title { font-size: 15px; font-weight: 600; }
  .icon { cursor: pointer; }
}
.scrollbar { height: calc(100% - 48px); background: var(--settings-page-background); }
.table-card {
  margin: 15px; padding: 18px 20px 6px; max-width: 640px;
  background: var(--el-bg-color); border: 1px solid var(--el-border-color-lighter);
  border-radius: 14px; box-shadow: 0 6px 24px rgba(15, 23, 42, 0.06);
}
.tip { margin: 0 15px 20px; color: var(--secondary-text-color); font-size: 13px; line-height: 1.7; }
.color-row { display: flex; align-items: center; gap: 10px; }
.color-input { width: 140px; }
</style>
