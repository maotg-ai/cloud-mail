import http from '@/axios/index.js';

export function genPublicToken(email, password) {
    return http.post('/public/genToken', {email, password})
}

export function accountAllList(num, size) {
    return http.get('/account/allList', {params: {num, size}})
}

export function getReceiveToken() {
    return http.get('/setting/receiveToken')
}

export function resetReceiveToken() {
    return http.post('/setting/receiveToken/reset', {})
}
