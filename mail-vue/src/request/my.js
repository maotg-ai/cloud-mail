import http from '@/axios/index.js';

export function loginUserInfo() {
    return http.get('/my/loginUserInfo')
}

export function resetPassword(password) {
    return http.put('/my/resetPassword', {password})
}

export function getMyResend() {
    return http.get('/my/resend')
}

export function setMyResend(resendToken) {
    return http.put('/my/resend', {resendToken})
}

export function userDelete() {
    return http.delete('/my/delete')
}

