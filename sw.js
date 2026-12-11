// ホーム画面に追加できるようにするための最小限の仕組み。
// 古い画面が残らないよう、ファイルは保存せず毎回ネットから読む。
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
