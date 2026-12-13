import {websiteConfig} from "@/request/setting.js";
import {useSettingStore} from "@/store/setting.js";
import {applyBrandColor} from "@/utils/brand.js";

// 拉取最新 websiteConfig 并更新 settingStore（含租户域名合并后的 domainList）。
// 会话中新建/停用租户后，各页面打开时调用即可拿到最新域名下拉，无需强刷。
// Host 命中租户时后端只返回该租户域名，品牌隔离不受影响。
export async function refreshWebsiteConfig() {
    const settingStore = useSettingStore();
    try {
        const setting = await websiteConfig();
        settingStore.settings = setting;
        applyBrandColor(setting.brandColor);
        settingStore.domainList = setting.domainList || [];
        if (setting.title) {
            document.title = setting.title;
        }
        return setting;
    } catch (e) {
        console.error(e);
        return null;
    }
}
