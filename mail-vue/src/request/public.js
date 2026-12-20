import http from '@/axios/index.js';

export function genPublicToken(email, password) {
    return http.post('/public/genToken', {email, password})
}

export function accountAllList(num, size) {
    return http.get('/account/allList', {params: {num, size}})
}
