import http from '@/axios/index.js';

export function tenantList() {
    return http.get('/tenant/list')
}

export function tenantAdd(form) {
    return http.post('/tenant/add', form)
}

export function tenantUpdate(form) {
    return http.put('/tenant/update', form)
}

export function tenantDelete(tenantId) {
    return http.delete('/tenant/delete?tenantId=' + tenantId)
}

export function myTenantGet() {
    return http.get('/tenant/my')
}

export function myTenantUpdate(form) {
    return http.put('/tenant/my', form)
}
