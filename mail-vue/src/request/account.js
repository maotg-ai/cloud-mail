import http from '@/axios/index.js'

export function accountList(accountId, size, lastSort, groupName, keyword) {
    return http.get('/account/list', {params: {accountId, size, lastSort, groupName, keyword}});
}

export function accountAdd(email,token,groupName) {
    return http.post('/account/add', {email,token,groupName})
}

export function accountSetName(accountId,name) {
    return http.put('/account/setName', {name,accountId})
}

export function accountDelete(accountId) {
    return http.delete('/account/delete', {params: {accountId}})
}

export function accountSetAllReceive(accountId) {
    return http.put('/account/setAllReceive', {accountId})
}

export function accountSetAsTop(accountId) {
    return http.put('/account/setAsTop', {accountId})
}
export function accountBatchAdd(data) {
    return http.post('/account/batchAdd', data)
}

export function accountGroups(all) {
    return http.get('/account/groups', {params: {all: all ? 1 : 0}})
}

export function accountExportGroup(groupName, all) {
    return http.get('/account/exportGroup', {params: {groupName, all: all ? 1 : 0}})
}

export function accountSetGroup(accountId, groupName) {
    return http.put('/account/setGroup', {accountId, groupName})
}

export function accountFetchToken(accountId) {
    return http.get('/account/fetchToken', {params: {accountId}})
}
export function accountResetFetchToken(accountId) {
    return http.post('/account/fetchToken/reset', {accountId})
}
export function accountBatchDelete(accountIds, all) {
    return http.post('/account/batchDelete', {accountIds, all: all ? 1 : 0})
}
export function accountDeleteGroup(groupName, all) {
    return http.post('/account/deleteGroup', {groupName, all: all ? 1 : 0})
}
