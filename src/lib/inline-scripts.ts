/**
 * 根布局里直接内联的三段脚本（主题、Service Worker、安装引导）。单独成一个模块，是因为后台页面的内容安全策略（lib/csp.ts）
 * 要按它们的 SHA-256 放行：中间件与根布局引的是同一份文本，改了脚本哈希自动跟着变。
 */
/** 主题在首屏渲染前应用，避免闪烁：读 localStorage 的 aiword.theme */
export const themeScript = `(function(){try{var t=localStorage.getItem('aiword.theme');if(t==='light'||t==='dark'){document.documentElement.setAttribute('data-theme',t)}}catch(e){}})();`;
/** 开发包的 URL 会跨编译复用。清理逻辑随 HTML 下发，旧客户端脚本损坏时也能运行。 */
export const swScript = process.env.NODE_ENV === "production"
  ? `if ('serviceWorker' in navigator && location.hostname !== 'localhost') {
       window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
     }`
  : `(async () => {
       if (!('serviceWorker' in navigator)) return;
       const sw = navigator.serviceWorker;
       const script = new URL('/sw.js', location.origin).href;
       const controlled = sw.controller?.scriptURL === script;
       const reg = await sw.getRegistration('/');
       const ours = reg && [reg.active, reg.waiting, reg.installing].some(worker => worker?.scriptURL === script);
       if (!ours && !controlled) return;
       if (ours) await reg.unregister();
       if ('caches' in window) {
         const names = await caches.keys();
         await Promise.all(names.filter(name => /^aiword-v\\d+$/.test(name)).map(name => caches.delete(name)));
       }
       if (controlled) location.reload();
     })().catch(() => {});`;
/**
 * 安装引导（需求 4.1）：Chromium 的 beforeinstallprompt 可能在 React 挂载前就抛出，这里先截下来存到 window，
 * 并压掉浏览器自己的安装小条（由应用内横幅统一引导，见 lib/client/install.ts）；装完记一笔，横幅与设置入口不再出现
 */
export const installScript = `window.addEventListener('beforeinstallprompt',function(e){e.preventDefault();window.__aiwordInstall=e;window.dispatchEvent(new Event('aiword:install'))});window.addEventListener('appinstalled',function(){window.__aiwordInstall=null;try{localStorage.setItem('aiword.installed','1')}catch(e){}window.dispatchEvent(new Event('aiword:install'))});`;

/** 按根布局里的出现顺序 */
export const INLINE_SCRIPTS = [themeScript, swScript, installScript];
