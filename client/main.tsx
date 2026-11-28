import {useCallback,useEffect,useRef,useState} from 'react';
import {createRoot} from 'react-dom/client';
import {AlertCircle,AlertTriangle,ArrowUpRight,Bell,Check,CircleDollarSign,ContactRound,Landmark,MessageSquare,Newspaper,Radio,Volume2,X} from 'lucide-react';
import {io} from 'socket.io-client';
import '@fontsource-variable/roboto-condensed/wght.css';
import './style.css';
import {characterLabel,type Identity,type Notice,type Page} from '../shared/model';
import {api,ApiError,identify,message,onExpired,useData,useLocation} from './api';
import {Access,type PublicInfo} from './access';
import {Admin} from './admin';
import {Bank} from './bank';
import {Net,Profile} from './net';
import {News} from './news';
import {audioSettings,saveAudio,sound,sounds,wakeAudio,type Tone} from './sound';
import {Action,Avatar,Brand,classes,Connection,date,Empty,InlineError,Loading,Modal,type Toast} from './ui';

type Notices=Page<Notice>&{unread:number};
const navigation=[
  ['/bank','BANK',Landmark],['/net','NET',MessageSquare],['/news','NEWS',Newspaper],['/profile','PROFILE',ContactRound]
] as const;
function Sounds(){
  const [settings,setSettings]=useState(audioSettings);
  function update(next:typeof settings){setSettings(next);saveAudio(next);}
  return <section className="sound-settings"><label className="check-line"><input type="checkbox" checked={settings.enabled} onChange={e=>update({...settings,enabled:e.target.checked})}/> Звуки NET</label>
    <label>Громкость · {settings.volume}%<input type="range" min={0} max={100} value={settings.volume} onChange={e=>update({...settings,volume:Number(e.target.value)})}/></label>
    <div className="settings-toggles">{Object.entries(sounds).map(([key,label])=><label className="check-line" key={key}>
      <input type="checkbox" checked={settings.tones[key as Tone]} onChange={e=>update({...settings,tones:{...settings.tones,[key]:e.target.checked}})}/>{label}</label>)}</div>
    <Action onClick={()=>{wakeAudio();setTimeout(()=>sound('success'),50);}}><Volume2 size={17}/> Проверить звук</Action></section>;
}
function tone(n:Notice):Tone|null {
  if(n.kind==='incoming'||n.kind==='grant')return 'incoming';
  if(n.kind==='urgent')return 'urgent';
  if(n.kind==='system'||n.kind==='debit')return 'system';
  if(n.kind==='message'||n.kind==='comment')return 'message';
  return null;
}
function NoticeIcon({notice}:{notice:Notice}){
  return notice.kind==='urgent'?<AlertTriangle size={18}/>:['incoming','outgoing','grant','debit'].includes(notice.kind)?
    <CircleDollarSign size={18}/>:notice.kind==='system'?<Radio size={18}/>:<MessageSquare size={18}/>;
}
function App(){
  const {path,go}=useLocation();
  const [identity,setIdentity]=useState<Identity|null>(null);
  const [loading,setLoading]=useState(true);
  const [connected,setConnected]=useState(false);
  const [revisions,setRevisions]=useState<Record<string,number>>({});
  const [center,setCenter]=useState(false);
  const [soundPage,setSoundPage]=useState(false);
  const [toastData,setToast]=useState<{text:string;kind:'good'|'bad'}>();
  const [oldNotices,setOldNotices]=useState<Notice[]>([]);
  const [noticeCursor,setNoticeCursor]=useState<number|null>();
  const [paging,setPaging]=useState(false);
  const [dismissed,setDismissed]=useState<number[]>([]);
  const [loginError,setLoginError]=useState<string>();
  const ready=useRef(false), lastNotice=useRef(0);
  const adminRoute=path.startsWith('/admin');
  const admin=identity?.role==='admin';
  const signed=!!identity && admin===adminRoute;
  const me=identity?.character;
  const rev=(tag:string)=>(revisions[tag]||0)+(revisions.all||0);
  const info=useData<PublicInfo>('/public',rev('settings'));
  const noticeData=useData<Notices>(signed&&!!me?'/notices':null,rev('notices'));
  const toast:Toast=useCallback((text,kind='good')=>setToast({text,kind}),[]);
  const session=identity?.csrf;
  function apply(value:Identity|null){identify(value);setIdentity(value);}
  useEffect(()=>{
    let active=true;
    api<Identity>('/me').then(value=>{if(active)apply(value);}).catch(error=>{
      if(active&&(!(error instanceof ApiError)||error.status!==401))setLoginError(message(error));
    }).finally(()=>{if(active)setLoading(false);});
    const unsubscribe=onExpired(()=>{apply(null);setCenter(false);});
    return ()=>{active=false;unsubscribe();};
  },[]);
  useEffect(()=>{
    const wake=()=>wakeAudio();
    addEventListener('pointerdown',wake);
    addEventListener('keydown',wake);
    return ()=>{removeEventListener('pointerdown',wake);removeEventListener('keydown',wake);};
  },[]);
  useEffect(()=>{
    ready.current=false;
    lastNotice.current=0;
    setDismissed([]);setOldNotices([]);setNoticeCursor(undefined);
  },[session]);
  useEffect(()=>{
    if(!session||!signed){setConnected(false);return;}
    const socket=io({auth:{csrf:session},reconnection:true,timeout:4000});
    let timer:ReturnType<typeof setTimeout>|undefined;
    let batch:ReturnType<typeof setTimeout>|undefined;
    let active=true;
    const areas=new Set<string>();
    function update(area:string){
      areas.add(area);
      if(batch)return;
      batch=setTimeout(()=>{
        const received=[...areas];areas.clear();batch=undefined;
        setRevisions(old=>{
          const next={...old};
          for(const tag of received)next[tag]=(next[tag]||0)+1;
          return next;
        });
      },60);
    }
    async function status(){
      try{
        const value=await api<Identity>('/me');
        if(!active)return;
        setIdentity(old=>old?.csrf===value.csrf?value:old);
        if(!socket.connected&&!socket.active)socket.connect();
      }catch{/* reconnect on next retry */}
    }
    function retry(){
      setConnected(false);
      if(!timer)timer=setTimeout(()=>{
        timer=undefined;if(active)void status();
      },1400);
    }
    socket.on('connect',()=>{setConnected(true);update('all');});
    socket.on('connect_error',retry);
    socket.on('disconnect',retry);
    socket.on('refresh',(type:string)=>{update(type);if(type==='people')void status();});
    const health=setInterval(()=>{if(!socket.connected)void status();},5000);
    return ()=>{active=false;clearInterval(health);clearTimeout(timer);clearTimeout(batch);socket.removeAllListeners();socket.disconnect();};
  },[session,signed]);
  useEffect(()=>{
    if(!noticeData.data)return;
    const items=noticeData.data.items;
    if(ready.current){
      const fresh=items.filter(n=>n.id>lastNotice.current&&!n.seen);
      const soundEvent=fresh.find(n=>n.kind==='urgent')||fresh.find(n=>tone(n));
      if(soundEvent){const tag=tone(soundEvent);if(tag)sound(tag);}
    }
    ready.current=true;
    lastNotice.current=Math.max(lastNotice.current,...items.map(n=>n.id));
  },[noticeData.data]);
  useEffect(()=>{
    if(!toastData)return;
    const timeout=setTimeout(()=>setToast(undefined),4200);
    return ()=>clearTimeout(timeout);
  },[toastData]);
  async function mark(id?:number){
    await api('/notices','PATCH',id?{id}:{});
    setOldNotices(rows=>rows.map(n=>!id||n.id===id?{...n,seen:1}:n));
    noticeData.reload();
  }
  async function openNotice(n:Notice){
    try{if(!n.seen)await mark(n.id);}
    catch(error){toast(message(error),'bad');}
    setCenter(false);go(n.href);
  }
  async function loadNotices(){
    const cursor=noticeCursor===undefined?noticeData.data?.next:noticeCursor;
    if(!cursor||paging)return;
    setPaging(true);
    try{
      const result=await api<Notices>('/notices?before='+cursor);
      setOldNotices(rows=>[...rows,...result.items]);setNoticeCursor(result.next);
    }catch(error){toast(message(error),'bad');}
    finally{setPaging(false);}
  }
  async function logout(){
    await api('/auth/logout','POST');
    apply(null);setCenter(false);setLoginError(undefined);
  }
  function login(value:Identity){setLoginError(undefined);apply(value);if(path==='/')go('/bank',true);}
  const mainPath=path.split('?')[0];
  const section=navigation.some(tab=>tab[0]===mainPath)?mainPath:'/bank';
  const nonbank=section!=='/bank';
  const inChat=!admin&&section==='/net'&&Number(new URLSearchParams(path.split('?')[1]).get('chat'))>0;
  const unread=noticeData.data?.unread||0;
  const urgent=noticeData.data?.items.find(n=>n.kind==='urgent'&&!n.seen&&!dismissed.includes(n.id));
  const notices=[...new Map([...(noticeData.data?.items||[]),...oldNotices.filter(old=>!noticeData.data?.items.some(n=>n.id===old.id))].map(n=>[n.id,n])).values()];
  const moreNotices=noticeCursor===undefined?noticeData.data?.next:noticeCursor;
  const context={path,go,rev,toast};
  return <>
    {loading?<div className="startup"><Loading/></div>:!signed?<Access key={adminRoute?'admin':'player'} admin={adminRoute} info={info.data} onLogin={login} error={loginError||info.error}/>:
      <div className={classes('application',admin?'adminapp':'playerapp',section==='/net'&&'cyan-app',section==='/news'&&'red-app',inChat&&'conversation-app')}>
        <header className="app-header"><div className="app-header-inner">
          <button type="button" className="brand-button" aria-label={admin?'Обзор NETWATCH':'Главная NIGHT CITY NET'} onClick={()=>go(admin?'/admin':'/bank')}><Brand admin={admin} network={info.data?.network}/></button>
          {!admin&&info.data?.campaign&&<span className="campaign-label">{info.data.campaign}</span>}
          <div className="header-tools"><Connection connected={connected}/>
            {!admin&&<><button type="button" className="icon-button notice-trigger" aria-label={'Уведомления'+(unread?' ('+unread+')':'')} onClick={()=>{setCenter(true);setSoundPage(false);}}><Bell size={21}/>{!!unread&&<b>{unread>99?'99+':unread}</b>}</button>
              {me&&<button className="top-profile" type="button" aria-label="Профиль" onClick={()=>go('/profile')}><Avatar name={characterLabel(me)} src={me.avatar} size="small"/><strong>{characterLabel(me)}</strong></button>}</>}
          </div>
        </div></header>
        {admin?<Admin {...context} logout={logout} onReset={()=>{apply(null);go('/admin',true);}}/>:me&&<>
          {urgent&&<div className="urgent-banner" role="status"><AlertTriangle size={20}/><span><strong>СРОЧНАЯ НОВОСТЬ</strong> {urgent.title}</span>
            <Action onClick={()=>void openNotice(urgent)}>Открыть <ArrowUpRight size={15}/></Action>
            <button type="button" className="icon-button" aria-label="Закрыть срочную новость" onClick={()=>{setDismissed(old=>[...old,urgent.id]);void mark(urgent.id).catch(e=>toast(message(e),'bad'));}}><X size={19}/></button></div>}
          <main className={classes('player-main',nonbank&&'module-main')}>
            {section==='/net'?<Net {...context} me={me} connected={connected}/>:section==='/news'?<News {...context} me={me}/>:section==='/profile'?
              <Profile me={me} connected={connected} rev={rev} toast={toast} onUpdate={p=>setIdentity(old=>old?{...old,character:p}:old)} onLogout={logout}/>:<Bank {...context} me={me}/>}
          </main>
          <nav aria-label="Основные разделы" className="player-nav"><div>{navigation.map(([href,name,Icon])=>
            <button className={classes(section===href&&'active',name.toLowerCase())} type="button" key={href}
              aria-current={section===href?'page':undefined} onClick={()=>go(href)}><Icon size={21}/>{name}</button>)}</div></nav>
          {center&&<Modal title={soundPage?'Настройки звука':'Уведомления'} close={()=>setCenter(false)}>
            <div className="notice-tools"><Action onClick={()=>setSoundPage(old=>!old)}><Volume2 size={17}/>{soundPage?'К уведомлениям':'Звук'}</Action>
              {!soundPage&&<Action onClick={()=>void mark().catch(e=>toast(message(e),'bad'))} disabled={!unread}><Check size={17}/> Прочитать все</Action>}</div>
            {soundPage?<Sounds/>:<><InlineError error={noticeData.error}/>
              {noticeData.loading?<Loading/>:notices.length?<div className="notice-list">{notices.map(n=><button key={n.id} type="button" className={classes('notice-item',!n.seen&&'unseen')} onClick={()=>void openNotice(n)}>
                <span className="ledger-icon"><NoticeIcon notice={n}/></span><span><strong>{n.title}</strong><p>{n.body}</p><time>{date(n.created_at)}</time></span>{!n.seen&&<i/>}</button>)}</div>:<Empty icon={<Bell/>} title="Уведомлений пока нет"/>}
              {!!moreNotices&&<Action onClick={()=>void loadNotices()} disabled={paging}>Загрузить ещё</Action>}</>}
          </Modal>}
        </>}
      </div>}
    {toastData&&<div className={classes('toast',toastData.kind)} role="status">{toastData.kind==='good'?<Check size={19}/>:<AlertCircle size={19}/>}
      <span>{toastData.text}</span><button type="button" className="icon-button" onClick={()=>setToast(undefined)} aria-label="Закрыть уведомление"><X size={17}/></button></div>}
  </>;
}
createRoot(document.getElementById('root')!).render(<App/>);
