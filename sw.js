/*
 * Mizkar — offline support.
 * The page and its code open straight from this release's own cache (fast, also offline), so they always belong together.
 * A new release is a new worker: it fetches everything first, takes over, and tells the open pages to reload.
 * The one POST it answers is Android's «share» sheet: the text is parked in IndexedDB for the page to pick up.
 */
var CACHE = 'mizkar-2.83';   /* tools/build.py keeps this in step with version.json */
var APP = 'app.js?v=' + CACHE.slice(7);
/* Beside the page and its code: big, and the same from release to release. ASSETS_V (tools/build.py) says when one has changed. */
var ASSETS_V = 'c1f6dcf7d1c9';
var ASSETS = ['vendor/mermaid.min.js', 'vendor/katex.min.js', 'vendor/katex.min.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'apple-touch-icon.png'];
var SHARE_DB = 'mizkar', SHARE_STORE = 'meta', SHARE_KEY = 'inbox-share';

self.addEventListener('install', function(event){
  event.waitUntil(caches.open(CACHE).then(function(cache){
    // cache:'reload' — past the browser's HTTP cache (Pages serves max-age=600), so a new release never stores an old file
    return cache.addAll(['index.html', APP].map(function(u){ return new Request(u, { cache: 'reload' }); })).then(function(){
      return Promise.all(['index.html', APP].map(function(u){ return cache.match(u).then(function(r){ return r.text(); }); }));
    }).then(function(t){
      // right after a release the server may still hand out an old file: then this install fails, and is tried again later
      if (t[0].indexOf(APP) < 0 || t[1].indexOf("APP_BUILD = '" + CACHE.slice(7) + "'") < 0) return caches.delete(CACHE).then(function(){ throw new Error('mixed release'); });
      // on a slow line these must never hold a release back: what is missing is fetched when it is first used
      return Promise.race([keepAssets(cache), new Promise(function(r){ setTimeout(r, 20000); })]);
    });
  }).then(function(){ return self.skipWaiting(); }));
});

/** The other files: from the last release's cache when they are the same, else from the network. */
function keepAssets(cache){
  return caches.match('assets-version').then(function(r){ return r ? r.text() : ''; }).then(function(v){
    return Promise.all(ASSETS.map(function(u){
      return (v === ASSETS_V ? caches.match(u) : Promise.resolve(null)).then(function(hit){
        return hit || fetch(new Request(u, { cache: 'no-cache' }));
      }).then(function(res){
        if (!res.ok) throw new Error(res.status);
        return cache.put(u, res);
      }).then(function(){ return true; }, function(){ return false; });
    }));
  }).then(function(all){ if (all.every(Boolean)) return cache.put('assets-version', new Response(ASSETS_V)); }).catch(function(){});
}

self.addEventListener('activate', function(event){
  event.waitUntil(caches.keys().then(function(keys){
    // drop older mizkar / leftover beta caches on this origin
    var old = keys.filter(function(k){ return k !== CACHE && (/^mizkar-/.test(k) || /^mzbeta2?-/.test(k)); });
    return Promise.all(old.map(function(k){ return caches.delete(k); })).then(function(){ return self.clients.claim(); })
      .then(function(){ if (old.length) return notifyFsUpdate(); });
  }));
});

/* --- «share» from the phone: park the text, then land on the app --- */
function shareStore(item){
  return new Promise(function(resolve){
    var rq = indexedDB.open(SHARE_DB, 2);
    rq.onupgradeneeded = function(){
      ['kv', 'notes', 'queue', 'search', 'meta'].forEach(function(n){ if (!rq.result.objectStoreNames.contains(n)) rq.result.createObjectStore(n); });
    };
    rq.onerror = function(){ resolve(false); };
    rq.onsuccess = function(){
      var db = rq.result;
      try {
        var tx = db.transaction(SHARE_STORE, 'readwrite');
        tx.objectStore(SHARE_STORE).put(item, SHARE_KEY);
        tx.oncomplete = function(){ resolve(true); };
        tx.onerror = function(){ resolve(false); };
      } catch(e){ resolve(false); }
    };
  });
}

self.addEventListener('fetch', function(event){
  var request = event.request;
  if (request.method === 'POST' && /\/share$/i.test(new URL(request.url).pathname)){
    event.respondWith(request.formData().then(function(form){
      var item = {
        at: Date.now(),
        title: (form.get('title') || '').toString().slice(0, 200),
        text: [(form.get('text') || '').toString(), (form.get('url') || '').toString()].filter(Boolean).join('\n').slice(0, 20000)
      };
      return shareStore(item);
    }).catch(function(){ return false; }).then(function(){
      return Response.redirect(new URL('./', request.url).href, 303);
    }));
    return;
  }
  if (request.method !== 'GET' || new URL(request.url).origin !== self.location.origin) return;
  // the update check must always see the live version
  if (/\/version\.json$/.test(new URL(request.url).pathname)) return;
  // the speech engine keeps its own copy, in a cache that outlives releases (see «ویس به متن» in app.js)
  if (/\/vendor\/voice\//.test(new URL(request.url).pathname)) return;
  if (request.cache === 'no-store') return;                                 // the app fetching a new release by itself
  if (request.mode === 'navigate'){
    event.respondWith(navigationPage());
    return;
  }
  event.respondWith(caches.match(request).then(function(hit){
    return hit || fetch(request).then(function(response){
      if (response && response.ok){
        var copy = response.clone();
        caches.open(CACHE).then(function(cache){ cache.put(request, copy); });
      }
      return response;
    });
  }));
});

/** This release is here, whole: open pages are told (they reload at a quiet moment). */
function notifyFsUpdate(){
  return self.clients.matchAll({ type: 'window' }).then(function(list){
    list.forEach(function(c){ try { c.postMessage({ type: 'fs-update', installed: true, release: CACHE.slice(7) }); } catch(e){} });
  });
}

/** The page of this release; from the network only when the browser has thrown the cache away. */
function navigationPage(){
  return caches.open(CACHE).then(function(cache){
    return cache.match('index.html').then(function(cached){
      return cached || fetch('index.html', { cache: 'no-cache' }).then(function(res){
        if (!res.ok) return res;
        // kept again only when it is this release's own page
        return res.clone().text().then(function(t){ return t.indexOf(APP) < 0 ? null : cache.put('index.html', res.clone()); }).catch(function(){}).then(function(){ return res; });
      });
    });
  });
}
