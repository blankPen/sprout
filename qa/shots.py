"""Visual QA driver: system Chrome + Playwright. Usage: python3 qa/shots.py <base_url>"""
import sys, json, os
from playwright.sync_api import sync_playwright
CHROME='/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
BASE=sys.argv[1] if len(sys.argv)>1 else 'http://127.0.0.1:5188/'
ROOT=os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS=os.path.join(ROOT,'shots'); os.makedirs(SHOTS,exist_ok=True)
TODAY='2027-01-01'
def rec(i,d,h=None,w=None,hc=None):
    r={"id":f"s{i}","date":d,"createdAt":d+"T08:00:00.000Z","updatedAt":d+"T08:00:00.000Z"}
    if h is not None:r["height"]=h
    if w is not None:r["weight"]=w
    if hc is not None:r["head"]=hc
    return r
RECORDS=[
 rec(1,"2023-04-20",78.5,10.2,46.6),
 rec(2,"2023-10-15",83.0,11.1,47.3),
 rec(3,"2024-04-19",91.0,12.4,48.0),
 rec(4,"2024-10-12",97.6,13.6,48.8),
 rec(5,"2025-04-18",100.4,14.8,49.4),
 rec(6,"2025-10-11",104.8,16.1,49.9),
 rec(7,"2026-04-19",106.9,17.0,None),
 rec(8,"2026-12-19",108.4,17.6,None),
]
# note: head values after 36 months are intentionally only kept for <=36m except rec 6? keep head for 36m boundary later
RECORDS[5]={"id":"s6","date":"2025-10-11","height":104.8,"weight":16.1,"createdAt":"2025-10-11T08:00:00.000Z","updatedAt":"2025-10-11T08:00:00.000Z"}
def state(rs=RECORDS, baby=None):
    b = baby or {"id":"sprout","name":"小芽","gender":"girls","birthDate":"2022-04-19"}
    return {"schemaVersion":2,"activeProfileId":b["id"],"updatedAt":"2026-12-19T08:00:00.000Z","revision":0,"profiles":[{"schemaVersion":2,"baby":b,"records":list(reversed(rs))}]}
def new_page(b, w=390, h=844):
    ctx=b.new_context(viewport={'width':w,'height':h},device_scale_factor=2,locale='zh-CN',accept_downloads=True)
    pg=ctx.new_page(); errs=[]
    pg.on('console', lambda m: errs.append((m.type,m.text)) if m.type=='error' else None)
    pg.on('pageerror', lambda e: errs.append(('pageerror',str(e))))
    pg.errs=errs
    return ctx, pg
def seed(pg, st):
    # The app keeps its spaces in IndexedDB and mirrors the active library to
    # localStorage; wipe both so every run starts from the requested state.
    pg.goto(BASE, wait_until='networkidle')
    pg.evaluate("""async (s) => {
      try { localStorage.clear(); } catch (e) {}
      try {
        const db = await new Promise((res, rej) => {
          const r = indexedDB.open('sprout');
          r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv'); };
          r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
        });
        await new Promise((res) => {
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').clear();
          tx.oncomplete = tx.onerror = tx.onabort = () => res();
        });
        db.close();
      } catch (e) {}
      if (s) localStorage.setItem('sprout.growth.v2', JSON.stringify(s));
      // Seeded runs act as a returning user: skip the first-run welcome page.
      localStorage.setItem('sprout.onboarded.v1', '1');
    }""", st)
    pg.reload(wait_until='networkidle'); pg.wait_for_timeout(1700)
def shot(pg,name,full=False):
    pg.screenshot(path=os.path.join(SHOTS,name),full_page=full); print('shot',name)
