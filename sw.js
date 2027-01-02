/* Service Worker — Network-First (개발/배포 즉시 반영 + 오프라인 폴백) */
const CACHE_NAME = 'smartview-v38-cache-20-3';
const ASSETS = [
  "./",
  "./index.html",
  "./manifest.json",
  "./icons/icon.svg",
  "./css/01-base.css",
  "./css/02-analysis-invest.css",
  "./css/03-input-modals.css",
  "./css/04-modern-theme.css",
  "./css/05-settings-modals.css",
  "./css/06-income-tax-payroll.css",
  "./js/01-state.js",
  "./js/02-ledger-utils.js",
  "./js/03-dashboard.js",
  "./js/04-analysis.js",
  "./js/05-invest.js",
  "./js/06-input-expense.js",
  "./js/07-input-income-payroll.js",
  "./js/08-input-asset-debt.js",
  "./js/09-input-securities.js",
  "./js/10-settings-cat-acct.js",
  "./js/11-settings-user-data.js",
  "./js/12-app-init.js",
  "./js/13-cashflow.js",
  "./js/14-debt-analysis.js",
  "./js/15-fire-insights.js",
  "./js/16-crypto-vault.js",
  "./js/17-ai-advisor.js",
  "./js/18-rebalance.js",
  "./js/19-mobile-simple.js",
  "./js/20-cloud-sync.js"
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)).catch(() => {})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  // 외부 API 호출(Gemini, Yahoo 시세 등)은 캐시하지 않고 바로 네트워크 통과
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then(res => {
        if (res && res.status === 200) {
          const copy = res.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(req, copy)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then(cached => cached || caches.match('./index.html')))
  );
});
