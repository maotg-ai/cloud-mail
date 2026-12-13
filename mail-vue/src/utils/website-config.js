import {websiteConfig} from "@/request/setting.js";
import {useSettingStore} from "@/store/setting.js";
import {applyBrandColor} from "@/utils/brand.js";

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
