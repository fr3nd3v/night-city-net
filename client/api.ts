import {useCallback,useEffect,useRef,useState} from 'react';
import type {Identity, Page} from '../shared/model';

let csrf='';
let hasSession=false;
const events=new EventTarget();
export const expired=()=>events.dispatchEvent(new Event('expired'));
export function onExpired(callback:()=>void) {
  events.addEventListener('expired',callback);
  return ()=>events.removeEventListener('expired',callback);
}
export function identify(value:Identity|null) {
  csrf=value?.csrf||'';
  hasSession=!!value;
}
export class ApiError extends Error {
  constructor(message:string,public status=0){super(message);}
}
export async function api<T>(path:string,method='GET',data?:unknown,extra:Record<string,string>={},signal?:AbortSignal):Promise<T>{
  const headers:Record<string,string>={...extra};
  let body:BodyInit|undefined;
  if(data instanceof Blob){
    body=data;
    headers['Content-Type']??='application/octet-stream';
  }else if(data!==undefined){
    body=JSON.stringify(data);
    headers['Content-Type']='application/json';
  }
  if(method!=='GET' && csrf) headers['X-NC-CSRF']=csrf;
  let response:Response;
  try{response=await fetch('/api'+path,{method,body,headers,signal,cache:'no-store'});}
  catch{throw new ApiError('Соединение с NET потеряно. Проверьте Wi-Fi и повторите запрос.');}
  if(!response.ok) {
    const value=await response.json().catch(()=>null);
    if(response.status===401&&hasSession&&!path.startsWith('/auth/')) expired();
    throw new ApiError(value?.error||'Сервер временно недоступен.',response.status);
  }
  try{return await response.json() as T;}
  catch{throw new ApiError('Ответ сервера не удалось прочитать.');}
}
export async function upload(file:File){
  return (await api<{id:string}>('/attachments','POST',file)).id;
}
export const imageUrl=(id:string)=>'/api/attachments/'+id;
export const query=(path:string,values:Record<string,string|number|null|undefined>)=>{
  const search=new URLSearchParams();
  for(const [key,value] of Object.entries(values)) if(value!==undefined&&value!==null&&value!=='') search.set(key,String(value));
  const text=search.toString();
  return text?path+'?'+text:path;
};
export const key=()=>Array.from(crypto.getRandomValues(new Uint8Array(20)),num=>num.toString(16).padStart(2,'0')).join('');
export function message(error:unknown){return error instanceof Error?error.message:'Не удалось выполнить операцию.';}

export function useData<T>(url:string|null,revision=0){
  const [result,setResult]=useState<{url:string;data?:T;error?:string}|null>(null);
  const [reload,setReload]=useState(0);
  useEffect(()=>{
    if(!url) return;
    let active=true;
    api<T>(url).then(data=>{if(active) setResult({url,data});})
      .catch(error=>{if(active) setResult(old=>({url,data:old?.url===url?old.data:undefined,error:message(error)}));});
    return ()=>{active=false;};
  },[url,revision,reload]);
  return {data:result?.url===url?result.data:undefined,error:result?.url===url?result.error:undefined,
    loading:!!url&&result?.url!==url,reload:()=>setReload(v=>v+1)};
}
export function usePage<T extends {id:number}>(url:string|null,revision=0){
  const base=useData<Page<T>>(url,revision);
  const [more,setMore]=useState<{url:string;items:T[];next:number|null}|null>(null);
  const [busy,setBusy]=useState(false);
  const pending=useRef(0);
  const [moreError,setMoreError]=useState<string>();
  useEffect(()=>{
    pending.current++;
    setMore(null);
    setMoreError(undefined);
    setBusy(false);
  },[url,revision]);
  const cursor=more?.url===url?more.next:base.data?.next;
  async function loadMore(){
    if(!url||!cursor||busy) return;
    const version=++pending.current;
    setBusy(true);setMoreError(undefined);
    try{
      const response=await api<Page<T>>(url+(url.includes('?')?'&':'?')+'before='+cursor);
      if(version===pending.current) setMore(old=>({url,items:[...(old?.url===url?old.items:[]),...response.items],next:response.next}));
    }catch(error){if(version===pending.current) setMoreError(message(error));}
    finally{if(version===pending.current)setBusy(false);}
  }
  const distinct=new Map((base.data?.items??[]).map(item=>[item.id,item]));
  if(more?.url===url) for(const item of more.items) if(!distinct.has(item.id)) distinct.set(item.id,item);
  return {...base,items:[...distinct.values()],next:cursor,loadMore,busy,error:base.error||moreError};
}
export function useLocation(){
  const read=()=>location.pathname+location.search;
  const [path,setPath]=useState(read);
  useEffect(()=>{
    const update=()=>setPath(read());
    addEventListener('popstate',update);
    return ()=>removeEventListener('popstate',update);
  },[]);
  const go=useCallback((url:string,replace=false)=>{
    if(read()!==url) {
      if(replace) history.replaceState(null,'',url);
      else history.pushState(null,'',url);
      setPath(read());
      window.scrollTo(0,0);
    }
  },[]);
  return {path,go};
}
