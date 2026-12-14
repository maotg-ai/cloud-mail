import {websiteConfig} from "@/request/setting.js";
import {useSettingStore} from "@/store/setting.js";
import {applyBrandColor} from "@/utils/brand.js";

export async function refreshWebsiteConfig() {
    const settingStore = useSettingStore();
    try {
        const setting = await websiteConfig();
        // websiteConfig 只是公开子集（无 smtp_* 等管理员字段），必须合并不能整表替换，
        // 否则系统设置页刚从 /setting/query 拿到的完整配置会被冲掉、回显成空/已关闭。
        settingStore.settings = {...settingStore.settings, ...setting};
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
