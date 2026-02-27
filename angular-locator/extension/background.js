// Minimal implementation for MV3 compliance
chrome.runtime.onInstalled.addListener(() => {
    console.log("AngularLocator Extension installed successfully!");
    // Could open a welcome tab here
    // chrome.tabs.create({ url: "https://github.com/your-repo/angular-locator#readme" });
});
