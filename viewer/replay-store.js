// Session-scoped data only: keep the original recording untouched. A private
// browser that denies IndexedDB falls back to compact checkpoints in memory.
export async function openReplayStore(factory = globalThis.indexedDB) {
  if (factory) {
    try {
      const name='arena-agent.replay.'+globalThis.crypto.randomUUID();
      const db=await new Promise((resolve,reject)=>{
        const request=factory.open(name,1);
        request.onupgradeneeded=()=>request.result.createObjectStore('rounds');
        request.onsuccess=()=>resolve(request.result);
        request.onerror=()=>reject(request.error);
      });
      const transact = (mode,operation) => new Promise((resolve,reject)=>{
        const tx=db.transaction('rounds',mode);
        const request=operation(tx.objectStore('rounds'));
        tx.oncomplete=()=>resolve(request.result);
        tx.onabort=tx.onerror=()=>reject(tx.error??request.error);
      });
      let closed=false;
      return {
        resident:false,
        put:(number,data)=>transact('readwrite',store=>store.put(data,number)),
        get:number=>transact('readonly',store=>store.get(number)),
        close() {
          if (closed) return;
          closed=true;
          db.close();
          factory.deleteDatabase(name);
        },
      };
    } catch { /* IndexedDB unavailable */ }
  }
  const compact = new Map();
  return {
    resident:true,
    async put(number,data) { compact.set(number,data); },
    async get(number) { return compact.get(number); },
    close() { compact.clear(); },
  };
}

export function createReplayRoundCache(store, restore, size=2) {
  const cache=new Map(), pending=new Map();
  let closed=false;
  return {
    peek(number) {
      const data=cache.get(number);
      if (data) { cache.delete(number); cache.set(number,data); }
      return data;
    },
    read(number) {
      if (closed) return Promise.reject(new Error('回放已关闭。'));
      const hit=this.peek(number);
      if (hit) return Promise.resolve(hit);
      if (!pending.has(number)) {
        pending.set(number,store.get(number).then(data=>{
          if (closed) throw new Error('回放已关闭。');
          if (!data) throw new Error(`读取第 ${number} 局失败。`);
          if (cache.size>=size) cache.delete(cache.keys().next().value);
          const hydrated=restore(data);
          cache.set(number,hydrated);
          return hydrated;
        }).finally(()=>pending.delete(number)));
      }
      return pending.get(number);
    },
    close() {
      closed=true;
      cache.clear();
      store.close();
    }
  };
}
