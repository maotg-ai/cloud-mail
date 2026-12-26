<template>
  <div class="account-box">
    <div class="head-opt">
      <div class="head-title">
        <span>{{ $t('myMailboxes') }}</span>
        <span class="head-count" v-if="accounts.length">{{ accounts.length }}{{ noLoading ? '' : '+' }}</span>
      </div>
      <button class="refresh-btn" type="button" @click="refresh" :title="$t('refresh')">
        <Icon icon="ion:reload" width="15" height="15"/>
        <span>{{ $t('refresh') }}</span>
      </button>
    </div>
    <div class="add-mailbox-bar" v-perm="'account:add'">
      <button class="add-mailbox-btn" type="button" @click="add">
        <Icon icon="ion:add" width="20" height="20"/>
        <span>{{ $t('addAccount') }}</span>
      </button>
      <button class="batch-add-btn" type="button" @click="openBatch">
        <Icon icon="ion:layers" width="18" height="18"/>
        <span>{{ $t('batchAddAccount') }}</span>
      </button>
    </div>
    <div class="group-bar">
      <el-select v-model="groupFilter" class="group-select" :placeholder="$t('groupFilter')" @change="changeGroupFilter">
        <el-option :label="$t('groupAll')" value="__all__"/>
        <el-option :label="`${$t('groupNone')} (${groupCountOf('')})`" value="__none__"/>
        <el-option v-for="g in namedGroups" :key="g.groupName" :label="`${g.groupName} (${g.count})`" :value="g.groupName"/>
      </el-select>
      <button class="group-export-btn" type="button" @click="openExport">
        <Icon icon="ion:download-outline" width="14" height="14"/>
        <span>{{ $t('groupExport') }}</span>
      </button>
      <button class="group-export-btn" type="button" v-if="hasPerm('account:delete')" @click="toggleMulti">
        <Icon icon="ion:checkbox-outline" width="14" height="14"/>
        <span>{{ multiMode ? $t('multiSelectExit') : $t('multiSelect') }}</span>
      </button>
      <el-input v-model="searchKeyword" class="mailbox-search" clearable :placeholder="$t('mailboxSearch')"
                @input="onSearchInput" @clear="onSearchInput">
        <template #prefix><Icon icon="ion:search" width="14" height="14"/></template>
      </el-input>
    </div>
    <div class="select-bar" v-if="multiMode">
      <button type="button" @click="selectAllCurrent">{{ $t('selectAllCurrent') }}</button>
      <button type="button" @click="selectInvert">{{ $t('selectInvert') }}</button>
      <button type="button" class="select-del" :disabled="!selectedIds.size || batchDelLoading" @click="confirmBatchDelete">
        {{ $t('batchDeleteBtn', {msg: selectedIds.size}) }}
      </button>
    </div>
    <el-scrollbar class="scrollbar" ref="scrollbarRef">
      <div v-infinite-scroll="getAccountList" :infinite-scroll-distance="600" :infinite-scroll-immediate="false">
        <el-card class="item" :class="itemBg(item.accountId)" v-for="(item, index) in accounts" :key="item.accountId"
                 @click="onCardClick(item)">
          <div class="account-head">
            <el-checkbox v-if="multiMode" class="account-check" :model-value="selectedIds.has(item.accountId)"
                         :disabled="item.accountId === userStore.user.account.accountId"
                         @click.stop @change="toggleSelect(item)"/>
            <div class="account-avatar" :style="{background: avatarBg(item.email)}">{{ avatarText(item.email) }}</div>
            <div class="account-meta">
              <div class="account">{{ item.email }}</div>
              <div class="account-name" v-if="item.name && item.name !== item.email.split('@')[0]">{{ item.name }}</div>
              <span class="group-tag" v-if="item.groupName">{{ item.groupName }}</span>
            </div>
            <span class="current-badge" v-if="accountStore.currentAccountId === item.accountId">{{ $t('currentAccount') }}</span>
          </div>
          <div class="opt">
            <div class="send-email" @click.stop>
              <Icon @click="setAllReceive(item)" v-if="!item.allReceive" icon="eva:email-fill" width="22" height="22" color="#fccb1a"/>
              <Icon @click="setAllReceive(item)" v-else icon="flat-color-icons:folder" width="22" height="22" color="#23c4f1" />
            </div>
            <div class="settings" @click.stop>
              <Icon icon="fluent-color:clipboard-24" width="22" height="22" @click.stop="copyAccount(item.email)"/>
              <Icon icon="fluent:settings-24-filled" width="21" height="21" color="#909399"
                    v-if="showNullSetting(item)"/>
              <el-dropdown v-else>
                <Icon icon="fluent:settings-24-filled" width="21" height="21" color="#909399"/>
                <template #dropdown>
                  <el-dropdown-menu>
                    <el-dropdown-item v-if="hasPerm('email:send')" @click="openSetName(item)">{{ $t('rename') }}</el-dropdown-item>
                    <el-dropdown-item @click="openSetGroup(item)">{{ $t('groupSet') }}</el-dropdown-item>
                    <el-dropdown-item @click="openFetchApi(item)">{{ $t('fetchApi') }}</el-dropdown-item>
                    <el-dropdown-item @click="resetFetchApi(item)">{{ $t('fetchApiReset') }}</el-dropdown-item>
                    <el-dropdown-item v-if="item.accountId !== userStore.user.account.accountId" @click="setAsTop(item, index)">{{ $t('pin') }}</el-dropdown-item>
                    <el-dropdown-item v-if="item.accountId !== userStore.user.account.accountId && hasPerm('account:delete')"
                                      @click="remove(item)">{{ $t('delete') }}
                    </el-dropdown-item>
                  </el-dropdown-menu>
                </template>
              </el-dropdown>
            </div>
          </div>
        </el-card>

        <!-- Initial Loading Skeleton -->
        <template v-if="loading">
          <el-skeleton v-for="i in skeletonRows" :key="i" animated>
            <template #template>
              <el-card class="item">
                <el-skeleton-item variant="p" style="width: 70%; height: 20px; margin-bottom: 25px"/>
                <div style="display: flex; justify-content: space-between">
                  <el-skeleton-item variant="text" style="width: 20px"/>
                  <el-skeleton-item variant="text" style="width: 20px"/>
                </div>
              </el-card>
            </template>
          </el-skeleton>
        </template>

        <!-- Follow Loading Skeleton -->
        <template v-if="accounts.length > 0 && !noLoading">
          <el-skeleton animated>
            <template #template>
              <el-card class="item">
                <el-skeleton-item variant="p" style="width: 70%; height: 20px; margin-bottom: 20px"/>
                <div style="display: flex; justify-content: space-between">
                  <el-skeleton-item variant="text" style="width: 20px"/>
                  <el-skeleton-item variant="text" style="width: 20px"/>
                </div>
              </el-card>
            </template>
          </el-skeleton>
        </template>

        <div class="noLoading" v-if="noLoading && accounts.length > 0">
          <div>{{ $t('noMoreData') }}</div>
        </div>
        <div class="empty" v-if="noLoading && accounts.length === 0">
          <el-empty :image-size="160" :description="searchKeyword.trim() ? $t('mailboxNoMatch') : $t('noMailbox')">
            <template #image><EmptyArt /></template>
            <p class="empty-hint" v-if="!searchKeyword.trim()">{{ $t('addMailboxHint') }}</p>
            <button class="add-mailbox-btn empty-add-btn" type="button" v-perm="'account:add'" v-if="!searchKeyword.trim()" @click="add">
              <Icon icon="ion:add" width="20" height="20"/>
              <span>{{ $t('addAccount') }}</span>
            </button>
          </el-empty>
        </div>
      </div>

    </el-scrollbar>
    <el-dialog v-model="showAdd" :title="$t('addAccount')">
      <div class="container">
        <el-input v-model="addForm.email" ref="addRef" type="text" :placeholder="$t('emailAccount')" autocomplete="off" @keyup.enter="submit">
          <template #append>
            <div @click.stop="openSelect">
              <el-select
                  ref="mySelect"
                  v-model="addForm.suffix"
                  :placeholder="$t('select')"
                  class="select"
              >
                <el-option
                    v-for="item in domainList"
                    :key="item"
                    :label="item"
                    :value="item"
                />
              </el-select>
              <div>
                <span>{{ addForm.suffix }}</span>
                <Icon class="setting-icon" icon="mingcute:down-small-fill" width="20" height="20"/>
              </div>
            </div>
          </template>
        </el-input>
        <el-input v-model="addForm.groupName" class="group-input" type="text" :placeholder="$t('groupOptional')" autocomplete="off"/>
        <el-button class="btn" type="primary" @click="submit" :loading="addLoading"
        >{{ $t('add') }}
        </el-button>
      </div>
      <div
          ref="turnstileContainer"
          :key="turnstileContainerKey"
          class="add-email-turnstile"
          :class="verifyShow ? 'turnstile-show' : 'turnstile-hide'"
          :data-sitekey="settingStore.settings.siteKey"
          data-callback="onTurnstileSuccess"
          data-error-callback="onTurnstileError"
      >
        <span style="font-size: 12px;color: #F56C6C" v-if="botJsError">{{ $t('verifyModuleFailed', {action: $t('add')}) }}</span>
      </div>
    </el-dialog>
    <el-dialog v-model="showBatch" :title="$t('batchAddAccount')">
      <div class="batch-box">
        <el-radio-group v-model="batchForm.mode" class="batch-mode">
          <el-radio-button value="range">{{ $t('batchModeRange') }}</el-radio-button>
          <el-radio-button value="list">{{ $t('batchModeList') }}</el-radio-button>
          <el-radio-button value="random">{{ $t('batchModeRandom') }}</el-radio-button>
        </el-radio-group>
        <div class="batch-max-hint">{{ $t('batchMaxHint') }}</div>
        <template v-if="batchForm.mode === 'range'">
          <el-input v-model="batchForm.prefix" :placeholder="$t('batchPrefix')" autocomplete="off">
            <template #append><span>{{ batchForm.suffix }}</span></template>
          </el-input>
          <div class="batch-row">
            <el-input-number v-model="batchForm.start" :min="0" :controls="false" :placeholder="$t('batchStart')"/>
            <span class="batch-sep">—</span>
            <el-input-number v-model="batchForm.end" :min="0" :controls="false" :placeholder="$t('batchEnd')"/>
          </div>
          <div class="batch-pad">
            <span>{{ $t('batchPad') }}</span>
            <el-input-number v-model="batchForm.pad" :min="0" :max="10" size="small"/>
          </div>
        </template>
        <el-input v-else-if="batchForm.mode === 'list'" v-model="batchForm.text" type="textarea" :rows="6"
                  :placeholder="$t('batchListPlaceholder')" autocomplete="off"/>
        <template v-else>
          <el-input v-model="batchForm.randomPrefix" :placeholder="$t('batchRandomPrefix')" autocomplete="off">
            <template #append><span>{{ $t('batchRandomPart') }}{{ batchForm.suffix }}</span></template>
          </el-input>
          <div class="batch-pad">
            <span>{{ $t('batchRandomCount') }}</span>
            <el-input-number v-model="batchForm.count" :min="1" :max="100" size="small"/>
          </div>
          <div class="batch-pad">
            <span>{{ $t('batchRandomLength') }}</span>
            <el-input-number v-model="batchForm.length" :min="4" :max="20" size="small"/>
          </div>
          <div class="batch-pad">
            <span>{{ $t('batchRandomCharset') }}</span>
            <el-radio-group v-model="batchForm.charset" size="small">
              <el-radio-button value="letters">{{ $t('batchRandomLetters') }}</el-radio-button>
              <el-radio-button value="alnum">{{ $t('batchRandomAlnum') }}</el-radio-button>
            </el-radio-group>
          </div>
          <div class="batch-pad">
            <span>{{ $t('batchRandomUppercase') }}</span>
            <el-switch v-model="batchForm.uppercase" size="small"/>
          </div>
        </template>
        <el-input v-model="batchForm.groupName" :placeholder="$t('groupOptional')" autocomplete="off"/>
        <el-select v-model="batchForm.suffix" class="batch-suffix">
          <el-option v-for="item in domainList" :key="item" :label="item" :value="item"/>
        </el-select>
        <div class="batch-preview" v-if="batchPreview.count > 0">
          {{ $t('batchPreview', {msg: batchPreview.count}) }}
          <span v-if="batchPreview.example">（{{ $t('batchPreviewExample', {msg: batchPreview.example}) }}）</span>
        </div>
        <el-button class="btn batch-submit" type="primary" @click="submitBatch" :loading="batchLoading">
          {{ $t('batchSubmit') }}
        </el-button>
        <div class="batch-result" v-if="batchResult">
          <div class="batch-result-title">{{ $t('batchResult', {ok: batchResult.successCount, fail: batchResult.failedCount}) }}</div>
          <div class="batch-failed" v-for="item in batchResult.failed" :key="item.email">
            {{ item.email }} — {{ item.reason }}
          </div>
        </div>
      </div>
    </el-dialog>
    <el-dialog v-model="setGroupShow" :title="$t('groupSet')">
      <div class="container">
        <el-input v-model="groupNameInput" type="text" :placeholder="$t('groupSetPlaceholder')" autocomplete="off" @keyup.enter="submitSetGroup" list="group-suggestions"/>
        <datalist id="group-suggestions">
          <option v-for="g in namedGroups" :key="g.groupName" :value="g.groupName"/>
        </datalist>
        <el-button class="btn" type="primary" @click="submitSetGroup" :loading="setGroupLoading">{{ $t('save') }}</el-button>
      </div>
    </el-dialog>
    <el-dialog v-model="fetchApiShow" :title="$t('fetchApiTitle')">
      <div class="container">
        <div class="fetch-email">{{ fetchApiEmail }}</div>
        <template v-if="fetchApiLink">
          <div class="fetch-label">{{ $t('fetchApiLink') }}</div>
          <el-input :model-value="fetchApiLink" readonly type="textarea" :rows="3"/>
          <el-button class="btn" type="primary" @click="copyAccount(fetchApiLink)">{{ $t('groupExportCopy') }}</el-button>
          <div class="fetch-hint">{{ $t('fetchApiPerAccount') }}</div>
        </template>
        <template v-else>
          <div class="fetch-hint">{{ $t('fetchApiLoading') }}</div>
        </template>
      </div>
    </el-dialog>
    <el-dialog v-model="exportShow" :title="$t('groupExportTitle')">
      <div class="batch-box">
        <el-select v-model="exportGroup" class="batch-suffix" @change="loadExportList">
          <el-option :label="$t('groupAll')" value="__all__"/>
          <el-option :label="`${$t('groupNone')} (${groupCountOf('')})`" value="__none__"/>
          <el-option v-for="g in namedGroups" :key="g.groupName" :label="`${g.groupName} (${g.count})`" :value="g.groupName"/>
        </el-select>
        <el-checkbox v-if="isAdminUser" v-model="exportAllUsers" @change="loadExportList">{{ $t('groupExportAllUsers') }}</el-checkbox>
        <el-radio-group v-model="exportFormat">
          <el-radio value="email">{{ $t('groupExportEmailOnly') }}</el-radio>
          <el-radio value="link">{{ $t('groupExportWithApi') }}</el-radio>
        </el-radio-group>
        <div class="batch-preview">{{ $t('groupExportCount', {msg: exportList.length}) }} · {{ $t('groupExportSelected', {msg: exportSelected.size}) }}</div>
        <div class="export-select-bar">
          <button type="button" @click="exportSelectAll">{{ $t('selectAllCurrent') }}</button>
          <button type="button" @click="exportSelectInvert">{{ $t('selectInvert') }}</button>
        </div>
        <div class="export-check-list">
          <label class="export-check-item" v-for="row in exportList" :key="row.accountId">
            <el-checkbox :model-value="exportSelected.has(row.accountId)" @change="toggleExportSelect(row)"/>
            <span>{{ row.email }}</span>
          </label>
        </div>
        <el-input :model-value="exportText" readonly type="textarea" :rows="6"/>
        <div class="export-btns">
          <el-button type="primary" @click="copyAccount(exportText)">{{ $t('groupExportCopy') }}</el-button>
          <el-button @click="downloadExport">{{ $t('groupExportDownload') }}</el-button>
          <el-button type="danger" plain v-if="hasPerm('account:delete') && exportGroup !== '__all__'"
                     :disabled="!exportList.length || batchDelLoading" @click="confirmDeleteGroup">
            {{ $t('groupDelete') }} ({{ exportList.length }})
          </el-button>
        </div>
      </div>
    </el-dialog>
    <el-dialog v-model="setNameShow" :title="$t('changeUserName')">
      <div class="container">
        <el-input v-model="accountName" type="text" :placeholder="$t('username')" autocomplete="off" @keyup.enter="setName">
        </el-input>
        <el-button class="btn" type="primary" @click="setName" :loading="setNameLoading"
        >{{ $t('save') }}
        </el-button>
      </div>
    </el-dialog>
  </div>
</template>
<script setup>
import {Icon} from "@iconify/vue";
import {computed, nextTick, reactive, ref, watch} from "vue";
import {
  accountList,
  accountAdd,
  accountBatchAdd,
  accountDelete,
  accountSetName,
  accountSetAllReceive,
  accountSetAsTop,
  accountGroups,
  accountExportGroup,
  accountSetGroup,
  accountFetchToken,
  accountResetFetchToken,
  accountBatchDelete,
  accountDeleteGroup
} from "@/request/account.js";
import {sleep} from "@/utils/time-utils.js"
import {refreshWebsiteConfig} from "@/utils/website-config.js";
import {isEmail} from "@/utils/verify-utils.js";
import {useSettingStore} from "@/store/setting.js";
import EmptyArt from "@/components/brand/empty-art.vue";
import {useAccountStore} from "@/store/account.js";
import {useEmailStore} from "@/store/email.js";
import {useUserStore} from "@/store/user.js";
import {hasPerm} from "@/perm/perm.js"
import {useI18n} from "vue-i18n";
import {AccountAllReceiveEnum} from "@/enums/account-enum.js";
import {reloadTurnstileScript} from "@/utils/turnstile-script.js";

const {t} = useI18n();
const userStore = useUserStore();
const accountStore = useAccountStore();
const settingStore = useSettingStore();
const emailStore = useEmailStore();
const showAdd = ref(false)
const addLoading = ref(false);
const domainList = computed(() => settingStore.domainList)
const accounts = reactive([])
const noLoading = ref(false)
const loading = ref(false)
const followLoading = ref(false);
const verifyShow = ref(false)
const setNameShow = ref(false)
const setNameLoading = ref(false)
const accountName = ref(null)
const addRef = ref({})
const scrollbarRef = ref({})
let account = null
let turnstileId = null
const botJsError = ref(false)
let verifyToken = ''
let verifyErrorCount = 0
let turnstileRecoveryAttempted = false
const turnstileContainer = ref(null)
const turnstileContainerKey = ref(0)
let first = true
const addForm = reactive({
  email: '',
  groupName: '',
  suffix: settingStore.domainList[0]
})
const showBatch = ref(false)
const batchLoading = ref(false)
const batchResult = ref(null)
const batchForm = reactive({
  mode: 'range',
  prefix: '',
  start: 1,
  end: 10,
  pad: 3,
  text: '',
  count: 10,
  length: 8,
  charset: 'alnum',
  uppercase: false,
  randomPrefix: '',
  groupName: '',
  suffix: settingStore.domainList[0]
})
const batchPreview = computed(() => {
  if (batchForm.mode === 'random') {
    const {count, length, charset, uppercase, randomPrefix, suffix} = batchForm
    if (!count || count < 1 || !length) return {count: 0, example: ''}
    const sample = (charset === 'letters'
      ? (uppercase ? 'AbCdEfGhIjKlMnOpQrSt' : 'abcdefghijklmnopqrst')
      : (uppercase ? 'Ab3dEf7hIj2lMn5pQr8t' : 'abc123def456ghi789jk')).slice(0, length)
    return {count, example: `${randomPrefix || ''}${sample}${suffix}`}
  }
  if (batchForm.mode === 'list') {
    const lines = batchForm.text.split(/[\r\n,;，；\s]+/).map(x => x.trim()).filter(Boolean)
    return {count: lines.length, example: lines[0] ? (lines[0].includes('@') ? lines[0] : lines[0] + batchForm.suffix) : ''}
  }
  const {prefix, start, end, pad, suffix} = batchForm
  if (!prefix || start == null || end == null || end < start) return {count: 0, example: ''}
  return {count: end - start + 1, example: `${prefix}${String(start).padStart(pad || 0, '0')}${suffix}`}
})

const groups = ref([])
const isAdminUser = ref(false)
const groupFilter = ref('__all__')
const namedGroups = computed(() => groups.value.filter(g => g.groupName))
const setGroupShow = ref(false)
const setGroupLoading = ref(false)
const groupNameInput = ref('')
const fetchApiShow = ref(false)
const fetchApiEmail = ref('')
const fetchApiLink = ref('')
const exportShow = ref(false)
const exportGroup = ref('__all__')
const exportFormat = ref('email')
const exportAllUsers = ref(false)
const exportList = ref([])
const exportSelected = ref(new Set())
const searchKeyword = ref('')
let searchTimer = null
let listSeq = 0
function onSearchInput() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => refresh(), 300)
}
const multiMode = ref(false)
const selectedIds = ref(new Set())
const batchDelLoading = ref(false)

function toggleMulti() {
  multiMode.value = !multiMode.value
  selectedIds.value = new Set()
}
function onCardClick(item) {
  if (multiMode.value) { toggleSelect(item); return }
  changeAccount(item)
}
function toggleSelect(item) {
  if (item.accountId === userStore.user.account.accountId) return
  const next = new Set(selectedIds.value)
  next.has(item.accountId) ? next.delete(item.accountId) : next.add(item.accountId)
  selectedIds.value = next
}
function selectAllCurrent() {
  selectedIds.value = new Set(accounts.filter(a => a.accountId !== userStore.user.account.accountId).map(a => a.accountId))
}
function selectInvert() {
  const next = new Set()
  accounts.forEach(a => {
    if (a.accountId !== userStore.user.account.accountId && !selectedIds.value.has(a.accountId)) next.add(a.accountId)
  })
  selectedIds.value = next
}
async function twoStepConfirm(msg1, msg2) {
  const opts = {confirmButtonText: t('confirm'), cancelButtonText: t('cancel'), type: 'warning'}
  await ElMessageBox.confirm(msg1, opts)
  await ElMessageBox.confirm(msg2, {...opts, confirmButtonClass: 'el-button--danger'})
}
async function confirmBatchDelete() {
  const ids = [...selectedIds.value]
  if (!ids.length || batchDelLoading.value) return
  try {
    await twoStepConfirm(t('batchDeleteConfirm', {msg: ids.length}), t('batchDeleteConfirm2', {msg: ids.length}))
  } catch { return }
  batchDelLoading.value = true
  try {
    const res = await accountBatchDelete(ids, false)
    ElMessage({message: t('batchDeleteResult', {ok: res.successCount, fail: res.failedCount}), type: res.failedCount ? 'warning' : 'success', plain: true})
    multiMode.value = false
    selectedIds.value = new Set()
    loadGroups()
    refresh()
    userStore.refreshUserInfo()
  } finally { batchDelLoading.value = false }
}
async function confirmDeleteGroup() {
  const count = exportList.value.length
  if (!count || batchDelLoading.value) return
  const name = exportGroup.value === '__none__' ? t('groupNone') : exportGroup.value
  try {
    await twoStepConfirm(t('groupDeleteConfirm', {name, msg: count}), t('groupDeleteConfirm2', {name, msg: count}))
  } catch { return }
  batchDelLoading.value = true
  try {
    const res = await accountDeleteGroup(exportGroup.value, exportAllUsers.value)
    ElMessage({message: t('batchDeleteResult', {ok: res.successCount, fail: res.failedCount}), type: res.failedCount ? 'warning' : 'success', plain: true})
    exportShow.value = false
    selectedIds.value = new Set()
    loadGroups()
    refresh()
    userStore.refreshUserInfo()
  } finally { batchDelLoading.value = false }
}

function groupCountOf(name) {
  return groups.value.find(g => (g.groupName || '') === name)?.count || 0
}

function loadGroups() {
  accountGroups(false).then(res => {
    groups.value = res.list || []
    isAdminUser.value = !!res.isAdmin
  }).catch(() => {})
}

function changeGroupFilter() {
  selectedIds.value = new Set()
  refresh()
}

function openSetGroup(item) {
  account = item
  groupNameInput.value = item.groupName || ''
  setGroupShow.value = true
}

function submitSetGroup() {
  if (setGroupLoading.value || !account) return
  setGroupLoading.value = true
  accountSetGroup(account.accountId, groupNameInput.value.trim()).then(res => {
    account.groupName = res.groupName
    setGroupShow.value = false
    loadGroups()
    ElMessage({message: t('saveSuccessMsg'), type: 'success', plain: true})
  }).finally(() => { setGroupLoading.value = false })
}

function fetchLink(email, token) {
  return `${window.location.origin}/api/public/fetch?token=${encodeURIComponent(token)}&toEmail=${encodeURIComponent(email)}`
}

async function openFetchApi(item) {
  fetchApiEmail.value = item.email
  fetchApiLink.value = ''
  fetchApiShow.value = true
  try {
    const data = await accountFetchToken(item.accountId)
    fetchApiLink.value = fetchLink(data.email, data.token)
  } catch {
    fetchApiShow.value = false
    ElMessage({message: t('fetchApiAdminOnly'), type: 'error', plain: true})
  }
}

async function resetFetchApi(item) {
  try {
    const data = await accountResetFetchToken(item.accountId)
    fetchApiEmail.value = data.email
    fetchApiLink.value = fetchLink(data.email, data.token)
    fetchApiShow.value = true
    ElMessage({message: t('fetchApiResetSuccess'), type: 'success', plain: true})
  } catch {
    ElMessage({message: t('fetchApiAdminOnly'), type: 'error', plain: true})
  }
}

function toggleExportSelect(row) {
  const next = new Set(exportSelected.value)
  next.has(row.accountId) ? next.delete(row.accountId) : next.add(row.accountId)
  exportSelected.value = next
}
function exportSelectAll() { exportSelected.value = new Set(exportList.value.map(r => r.accountId)) }
function exportSelectInvert() {
  exportSelected.value = new Set(exportList.value.filter(r => !exportSelected.value.has(r.accountId)).map(r => r.accountId))
}
const exportText = computed(() => exportList.value.filter(row => exportSelected.value.has(row.accountId)).map(row =>
  exportFormat.value === 'link' && row.fetchToken ? `${row.email}----${fetchLink(row.email, row.fetchToken)}` : row.email
).join('\n'))

function loadExportList() {
  accountExportGroup(exportGroup.value, exportAllUsers.value).then(res => {
    exportList.value = res.list || []
    exportSelected.value = new Set(exportList.value.map(r => r.accountId))
  }).catch(() => { exportList.value = []; exportSelected.value = new Set() })
}

async function openExport() {
  exportGroup.value = groupFilter.value
  exportShow.value = true
  loadGroups()
  loadExportList()
}

function downloadExport() {
  const name = exportGroup.value === '__all__' ? 'all' : exportGroup.value === '__none__' ? 'ungrouped' : exportGroup.value
  const blob = new Blob([exportText.value], {type: 'text/plain;charset=utf-8'})
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `mailboxes-${name}.txt`
  a.click()
  URL.revokeObjectURL(url)
}

function openBatch() {
  refreshWebsiteConfig()
  batchForm.suffix = batchForm.suffix || settingStore.domainList[0]
  batchResult.value = null
  showBatch.value = true
}

function submitBatch() {
  if (batchLoading.value) return
  if (batchPreview.value.count === 0) {
    ElMessage({message: t('batchInvalid'), type: 'error', plain: true})
    return
  }
  batchLoading.value = true
  accountBatchAdd({...batchForm}).then(res => {
    batchResult.value = res
    ElMessage({
      message: t('batchResult', {ok: res.successCount, fail: res.failedCount}),
      type: res.failedCount ? 'warning' : 'success',
      plain: true
    })
    if (res.successCount > 0) {
      loadGroups()
      refresh()
      userStore.refreshUserInfo()
    }
  }).finally(() => {
    batchLoading.value = false
  })
}
let skeletonRows = 10
const queryParams = {
  size: 30
}

const mySelect = ref()

if (hasPerm('account:query')) {
  getAccountList()
  loadGroups()
}

watch(() => accountStore.changeUserAccountName, () => {
  accounts[0].name = accountStore.changeUserAccountName
})

watch(() => settingStore.domainList, (list) => {
  if (!addForm.suffix && list.length > 0) {
    addForm.suffix = list[0]
  }
}, {immediate: true})


const openSelect = () => {
  mySelect.value.toggleMenu()
}

async function recoverTurnstile() {
  if (turnstileRecoveryAttempted) return
  turnstileRecoveryAttempted = true
  botJsError.value = false
  verifyToken = ''
  turnstileId = null
  turnstileContainerKey.value++
  try {
    const api = await reloadTurnstileScript()
    await nextTick()
    if (!showAdd.value || !turnstileContainer.value) return
    turnstileId = api.render(turnstileContainer.value)
  } catch (error) {
    botJsError.value = true
    console.warn('Turnstile recovery failed', error)
  } finally {
    turnstileRecoveryAttempted = false
  }
}

window.onTurnstileError = (e) => {
  if (verifyErrorCount >= 4) {
    return
  }
  verifyErrorCount++
  console.warn('人机验加载失败', e)
  setTimeout(() => {
    nextTick(() => {
      if (!turnstileId) {
        turnstileId = window.turnstile.render('.add-email-turnstile')
      } else {
        window.turnstile.reset(turnstileId);
      }
    })
  }, 1500)
};

window.onTurnstileSuccess = (token) => {
  verifyToken = token;
};

function getSkeletonRows() {
  if (accounts.length > 20) return skeletonRows = 20
  if (accounts.length === 0) return skeletonRows = 1
  skeletonRows = accounts.length
}

function setName() {

  if (setNameLoading.value) return

  let name = accountName.value

  if (name === account.name) {
    setNameShow.value = false
    return
  }

  if (!name) {
    ElMessage({
      message: t('emptyUserNameMsg'),
      type: 'error',
      plain: true,
    })
    return;
  }

  setNameLoading.value = true
  accountSetName(account.accountId, name).then(() => {
    account.name = name
    setNameShow.value = false

    if (account.accountId === userStore.user.account.accountId) {
      userStore.user.name = name
    }

    ElMessage({
      message: t('saveSuccessMsg'),
      type: "success",
      plain: true
    })
  }).finally(() => {
    setNameLoading.value = false
  })
}

function openSetName(accountItem) {
  accountName.value = accountItem.name
  account = accountItem
  setNameShow.value = true
}

function setAllReceive(account) {
  let allReceiveAccount = accounts.find(account => account.allReceive === AccountAllReceiveEnum.ENABLED);
  if (allReceiveAccount && allReceiveAccount.accountId !== account.accountId) allReceiveAccount.allReceive = AccountAllReceiveEnum.DISABLED;
  account.allReceive = account.allReceive === AccountAllReceiveEnum.DISABLED ? AccountAllReceiveEnum.ENABLED : AccountAllReceiveEnum.DISABLED;
  accountSetAllReceive(account.accountId).catch(() => {
    account.allReceive = account.allReceive === AccountAllReceiveEnum.DISABLED ? AccountAllReceiveEnum.ENABLED : AccountAllReceiveEnum.DISABLED;
    if (allReceiveAccount) allReceiveAccount.allReceive = AccountAllReceiveEnum.ENABLED;
  }).then(() => {
    changeAccount(account);
    emailStore.emailScroll?.refreshList();
    emailStore.sendScroll?.refreshList();
  })
}


function showNullSetting(item) {
  return false
}

function avatarText(email) {
  return (email || '?').trim().charAt(0).toUpperCase()
}

function avatarBg(email) {
  const src = email || ''
  let h = 0
  for (let i = 0; i < src.length; i++) h = (h * 31 + src.charCodeAt(i)) % 360
  return `linear-gradient(135deg, hsl(${h} 72% 52%), hsl(${(h + 48) % 360} 78% 44%))`
}

function itemBg(accountId) {
  return accountStore.currentAccountId === accountId ? 'item-choose' : ''
}



function remove(account) {
  ElMessageBox.confirm(t('delConfirm', {msg: account.email}), {
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel'),
    type: 'warning'
  }).then(() => {
    accountDelete(account.accountId).then(() => {
      const index = accounts.findIndex(item => item.accountId === account.accountId);
      accounts.splice(index, 1);
      loadGroups()
      if (accounts.length < queryParams.size) {
        getAccountList()
      }
      ElMessage({
        message: t('delSuccessMsg'),
        type: 'success',
        plain: true,
      })
    })
  });
}

function refresh() {
  listSeq++
  loading.value = false
  followLoading.value = false
  noLoading.value = false
  queryParams.accountId = 0
  queryParams.lastSort = null
  getSkeletonRows();
  scrollbarRef.value.setScrollTop(0)
  accounts.splice(0, accounts.length)
  getAccountList()
}

function changeAccount(account) {
  accountStore.currentAccountId = account.accountId
  accountStore.currentAccount = account
}

function add() {
  refreshWebsiteConfig()
  addForm.suffix = addForm.suffix || settingStore.domainList[0]
  showAdd.value = true
  setTimeout(() => {
    addRef.value.focus()
  }, 100)
}

function setAsTop(account, index) {
  accountSetAsTop(account.accountId).then(() => {
    ElMessage({
      message: t('setSuccess'),
      type: 'success',
      plain: true,
    })

    const [item] = accounts.splice(index, 1);
    accounts.splice(1, 0, item);

  });
}

async function copyAccount(account) {
  try {
    await navigator.clipboard.writeText(account);
    ElMessage({
      message: t('copySuccessMsg'),
      type: 'success',
      plain: true,
    })
  } catch (err) {
    console.error(`${t('copyFailMsg')}:`, err);
    ElMessage({
      message: t('copyFailMsg'),
      type: 'error',
      plain: true,
    })
  }
}

function getAccountList() {

  if (loading.value || followLoading.value || noLoading.value) return;

  if (accounts.length === 0) {
    loading.value = true
  } else {
    followLoading.value = true
  }

  let start = Date.now();

  const accountId = accounts.length > 0 ? accounts.at(-1).accountId : 0;
  const lastSort = accounts.length > 0 ? accounts.at(-1).sort : null;

  const seq = listSeq
  accountList(accountId, queryParams.size, lastSort, groupFilter.value, searchKeyword.value.trim()).then(async list => {
    if (seq !== listSeq) return

    let end = Date.now();
    let duration = end - start;
    if (duration < 300) {
      await sleep(300 - duration)
    }

    if (list.length < queryParams.size) {
      noLoading.value = true
    }
    if (accounts.length === 0 && !searchKeyword.value.trim() && list[0]) {
      accountStore.currentAccount = list[0]
    }

    accounts.push(...list)

    loading.value = false
    followLoading.value = false
    first = false
  }).catch(() => {
    if (seq !== listSeq) return
    loading.value = false
    followLoading.value = false
  })
}


function submit() {

  if (addLoading.value) return

  if (!addForm.email) {
    ElMessage({
      message: t('emptyEmailMsg'),
      type: "error",
      plain: true
    })
    return
  }

  if (addForm.email.length < settingStore.settings.minEmailPrefix) {
    ElMessage({
      message: t('minEmailPrefix', {msg: settingStore.settings.minEmailPrefix}),
      type: 'error',
      plain: true,
    })
    return
  }

  if (!isEmail(addForm.email + addForm.suffix)) {
    ElMessage({
      message: t('notEmailMsg'),
      type: "error",
      plain: true
    })
    return
  }

  if (!verifyToken && (settingStore.settings.addEmailVerify === 0 || (settingStore.settings.addEmailVerify === 2 && settingStore.settings.addVerifyOpen))) {
    if (turnstileRecoveryAttempted) return
    if (!verifyShow.value) {
      verifyShow.value = true
      nextTick(() => {
        if (!turnstileId) {
          try {
            turnstileId = window.turnstile.render('.add-email-turnstile')
          } catch (e) {
            botJsError.value = true
            console.log('人机验证js加载失败')
            recoverTurnstile()
          }
        } else {
          window.turnstile.reset('.add-email-turnstile')
        }
      })
    } else if (botJsError.value) {
      recoverTurnstile()
    } else {
      ElMessage({
        message: t('botVerifyMsg'),
        type: "error",
        plain: true
      })
    }
    return;
  }

  addLoading.value = true
  accountAdd(addForm.email + addForm.suffix, verifyToken, addForm.groupName.trim()).then(account => {
    addLoading.value = false
    addForm.email = ''
    loadGroups()
    accounts.push(account)
    verifyToken = ''
    settingStore.settings.addVerifyOpen = account.addVerifyOpen
    ElMessage({
      message: t('addSuccessMsg'),
      type: "success",
      plain: true
    })
    verifyShow.value = false
    showAdd.value = false
    userStore.refreshUserInfo()
  }).catch(res => {
    if (res.code === 400) {
      verifyToken = ''
      if (turnstileId) {
        window.turnstile.reset(turnstileId)
      } else {
        nextTick(() => {
          turnstileId = window.turnstile.render('.add-email-turnstile')
        })
      }
      verifyShow.value = true
    }
    addLoading.value = false
  })
}
</script>
<style>
path[fill="#ffdda1"] {
  fill: #ffdd7d;
}
</style>
<style scoped lang="scss">
.account-box {

  border-right: 1px solid var(--el-border-color) !important;
  background-color: var(--el-bg-color);
  height: 100%;
  overflow: hidden;
  display: flex;
  flex-direction: column;

  .head-opt {
    display: flex;
    align-items: center;
    justify-content: space-between;
    min-height: 46px;
    box-shadow: var(--header-actions-border);
    padding: 6px 12px;
    flex: none;

    .head-title {
      display: flex;
      align-items: center;
      gap: 8px;
      font-size: 16px;
      font-weight: 700;
      color: var(--el-text-color-primary);
    }

    .head-count {
      font-size: 12px;
      font-weight: 700;
      line-height: 1;
      padding: 3px 8px;
      border-radius: 999px;
      color: var(--brand-color);
      background: color-mix(in srgb, var(--brand-color) 12%, transparent);
    }

    .refresh-btn {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      border: 1px solid var(--el-border-color);
      background: var(--card-bg);
      color: var(--el-text-color-regular);
      font-size: 13px;
      padding: 6px 10px;
      border-radius: 999px;
      cursor: pointer;
      transition: color .15s, border-color .15s;
      &:hover { color: var(--brand-color); border-color: var(--brand-color); }
    }
  }

  .add-mailbox-bar {
    flex: none;
    padding: 12px 12px 4px;
    display: flex;
    gap: 8px;
  }

  .batch-add-btn {
    flex: none;
    min-height: 46px;
    display: flex;
    align-items: center;
    gap: 5px;
    padding: 0 14px;
    border: 1.5px solid var(--brand-color);
    border-radius: 12px;
    background: transparent;
    color: var(--brand-color);
    font-size: 15px;
    font-weight: 700;
    cursor: pointer;
    transition: background .12s;
    &:hover { background: color-mix(in srgb, var(--brand-color) 10%, transparent); }
    @media (max-width: 767px) { min-height: 50px; }
  }

  .batch-box {
    display: flex;
    flex-direction: column;
    gap: 12px;

    .batch-mode { align-self: center; }
    .batch-max-hint { text-align: center; font-size: 12px; color: var(--secondary-text-color); }
    .batch-row { display: flex; align-items: center; gap: 8px; }
    .batch-row :deep(.el-input-number) { flex: 1; }
    .batch-sep { color: var(--secondary-text-color); }
    .batch-pad { display: flex; align-items: center; justify-content: space-between; font-size: 13px; color: var(--el-text-color-regular); }
    .batch-suffix { width: 100%; }
    .batch-preview { font-size: 13px; color: var(--brand-color); font-weight: 600; }
    .batch-submit { margin-top: 0; }
    .batch-result { font-size: 13px; }
    .batch-result-title { font-weight: 700; margin-bottom: 6px; }
    .batch-failed { color: #F56C6C; line-height: 1.7; word-break: break-all; }
  }

  .add-mailbox-btn {
    flex: 1;
    width: 100%;
    min-height: 46px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    border: none;
    border-radius: 12px;
    background: var(--brand-gradient);
    color: #fff;
    font-size: 16px;
    font-weight: 700;
    letter-spacing: .04em;
    cursor: pointer;
    box-shadow: 0 6px 16px color-mix(in srgb, var(--brand-color) 38%, transparent);
    transition: transform .12s, box-shadow .12s, filter .12s;
    &:hover { filter: brightness(1.07); box-shadow: 0 8px 20px color-mix(in srgb, var(--brand-color) 45%, transparent); }
    &:active { transform: scale(.985); }
    @media (max-width: 767px) { min-height: 50px; font-size: 17px; }
  }

  .empty-hint {
    margin: 0 0 14px;
    font-size: 13px;
    color: var(--secondary-text-color);
  }

  .empty-add-btn {
    width: auto;
    min-width: 200px;
    padding: 0 28px;
    margin: 0 auto;
  }

  .group-bar {
    flex: none;
    padding: 8px 12px 2px;
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    .group-select { flex: 1 1 130px; min-width: 130px; }
    .mailbox-search { flex: 1 1 120px; min-width: 110px; }
    .mailbox-search :deep(.el-input__wrapper) {
      background: var(--card-bg);
      box-shadow: 0 0 0 1px var(--el-border-color) inset;
      border-radius: 8px;
      min-height: 32px;
    }
    .mailbox-search :deep(.el-input__inner) { color: var(--el-text-color-primary); font-size: 13px; }
    .group-select :deep(.el-select__wrapper) {
      background: var(--card-bg);
      box-shadow: 0 0 0 1px var(--el-border-color) inset;
    }
    .group-select :deep(.el-select__selected-item),
    .group-select :deep(.el-select__placeholder),
    .group-select :deep(.el-select__input) {
      color: var(--el-text-color-primary) !important;
      font-size: 13px;
      font-weight: 600;
    }
    .group-select :deep(.el-select__caret) { color: var(--el-text-color-regular); }
    .group-export-btn {
      flex: none;
      display: inline-flex;
      align-items: center;
      gap: 3px;
      padding: 0 8px;
      min-height: 32px;
      border: 1px solid var(--brand-color);
      border-radius: 8px;
      background: transparent;
      color: var(--brand-color);
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
      &:hover { background: color-mix(in srgb, var(--brand-color) 10%, transparent); }
    }
  }

  .select-bar {
    flex: none; padding: 6px 12px 2px; display: flex; gap: 8px; flex-wrap: wrap;
    button { padding: 6px 12px; border: 1px solid var(--el-border-color); border-radius: 999px; background: var(--card-bg); color: var(--el-text-color-regular); font-size: 13px; font-weight: 600; cursor: pointer; }
    .select-del { border-color: #F56C6C; color: #F56C6C; }
    .select-del:disabled { opacity: .45; cursor: not-allowed; }
  }
  .account-check { flex: none; }
  .group-tag {
    display: inline-block;
    margin-top: 3px;
    font-size: 11px;
    font-weight: 700;
    color: var(--brand-color);
    background: color-mix(in srgb, var(--brand-color) 12%, transparent);
    padding: 2px 8px;
    border-radius: 999px;
  }

  .group-input { margin-top: 12px; }
  .fetch-email { font-weight: 700; margin-bottom: 10px; word-break: break-all; }
  .fetch-label { font-size: 13px; color: var(--el-text-color-regular); margin-bottom: 6px; }
  .fetch-hint { font-size: 13px; color: #E6A23C; line-height: 1.6; margin-bottom: 10px; }
  .export-btns { display: flex; gap: 8px; flex-wrap: wrap; }
  .export-select-bar { display: flex; gap: 8px;
    button { padding: 5px 12px; border: 1px solid var(--el-border-color); border-radius: 999px; background: var(--card-bg); color: var(--el-text-color-regular); font-size: 13px; font-weight: 600; cursor: pointer; } }
  .export-check-list { max-height: 180px; overflow: auto; border: 1px solid var(--el-border-color-lighter); border-radius: 10px; padding: 6px 10px; }
  .export-check-item { display: flex; align-items: center; gap: 8px; padding: 4px 0; font-size: 13px; cursor: pointer; word-break: break-all; }

  .scrollbar {
    width: 100%;
    flex: 1;
    min-height: 0;
    overflow: auto;

    .empty {
      display: flex;
      justify-content: center;
      align-items: center;
      height: 100%;
    }

    .noLoading {
      display: flex;
      justify-content: center;
      align-items: center;
      padding: 10px 0;
      color: var(--secondary-text-color);
    }
  }

  .btn {
    width: 100%;
    margin-top: 15px;
  }

  .item {
    background-color: var(--card-bg);
    border: 1px solid var(--light-border-color, var(--el-border-color-lighter));
    border-radius: 14px;
    padding: 12px;
    margin-bottom: 11px;
    margin-left: 12px;
    margin-right: 12px;
    cursor: pointer;
    transition: border-color .15s, box-shadow .15s, background .15s;
    &:hover { border-color: color-mix(in srgb, var(--brand-color) 45%, transparent); }

    .account-head {
      display: flex;
      align-items: center;
      gap: 10px;
      margin-bottom: 14px;
    }

    .account-avatar {
      flex: none;
      width: 38px;
      height: 38px;
      border-radius: 50%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: #fff;
      font-size: 16px;
      font-weight: 700;
      box-shadow: 0 3px 8px rgba(30,27,75,.22);
    }

    .account-meta { flex: 1; min-width: 0; }

    .account {
      font-weight: 600;
      font-size: 15px;
      color: var(--el-text-color-primary);
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }

    .account-name {
      font-size: 12px;
      color: var(--secondary-text-color);
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
      margin-top: 2px;
    }

    .current-badge {
      flex: none;
      font-size: 11px;
      font-weight: 700;
      color: #fff;
      background: var(--brand-gradient);
      padding: 3px 9px;
      border-radius: 999px;
    }

    .opt {
      display: flex;
      justify-content: space-between;
      font-size: 12px;
      color: #888;

      .settings {
        display: flex;
        align-items: center;
        gap: 10px;
      }

      .send-email {
        display: flex;
        align-items: center;
      }
    }

    :deep(.el-card__body) {
      padding: 0;
    }
  }

  .item:first-child {
    margin-top: 10px;
  }

  .item-choose {
    background: color-mix(in srgb, var(--brand-color) 8%, var(--card-bg));
    border-color: var(--brand-color);
    box-shadow: inset 3px 0 0 var(--brand-color), 0 6px 16px color-mix(in srgb, var(--brand-color) 18%, transparent);
    .account { font-weight: 700; }
  }
}


.setting-icon {
  position: relative;
  top: 6px;
}

:deep(.el-input-group__append) {
  padding: 0 !important;
  padding-left: 8px !important;
  background: var(--el-bg-color);
}

:deep(.el-dialog) {
  width: 400px !important;
  @media (max-width: 440px) {
    width: calc(100% - 40px) !important;
    margin-right: 20px !important;
    margin-left: 20px !important;
  }
}

.select {
  position: absolute;
  right: 30px;
  width: 100px;
  opacity: 0;
  pointer-events: none;
}

:deep(.el-pagination .el-select) {
  width: 100px;
  background: var(--el-bg-color);
}

.add-email-turnstile {
  margin-top: 15px;
}

.turnstile-show {
  opacity: 1;
}

.turnstile-hide {
  opacity: 0;
  pointer-events: none;
  position: fixed;
}

</style>
