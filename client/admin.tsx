import {useEffect,useState} from 'react';
import {Activity,Archive,ArrowUpRight,Bot,ChevronDown,CircleDollarSign,Clock3,Database,FileText,Landmark,LayoutDashboard,LogOut,MessageSquare,Newspaper,QrCode,Radio,Settings2,Users,Wifi} from 'lucide-react';
import type {Dashboard,ManagedCharacter} from '../shared/model';
import {ApiError,api,message,query,useData} from './api';
import {AdminBank,AdminPeople,AdminPicker,npcTransfer,type Manage} from './manage-people';
import {AdminBackups,AdminChats,AdminLogs,AdminNews,AdminSettings,LogList} from './manage-world';
import {Action,Avatar,classes,date,Empty,InlineError,Loading,number,PanelTitle,Section,TransactionRows} from './ui';

const tabs=[
  ['/admin','Обзор',LayoutDashboard],['/admin/players','Игроки',Users],['/admin/npcs','Персонажи NPC',Bot],
  ['/admin/bank','Банк',Landmark],['/admin/chats','Переписки',MessageSquare],['/admin/news','Новости',Newspaper],
  ['/admin/settings','Настройки',Settings2],['/admin/backups','Резервные копии',Archive],['/admin/logs','Журнал',FileText]
] as const;
function AdminHome({go,rev}:Manage){
  const changes=['admin','people','presence','connections','wallet','news','chat','settings'].reduce((total,tag)=>total+rev(tag),0);
  const stats=useData<Dashboard>('/admin/dashboard',changes);
  useEffect(()=>{
    const timer=setInterval(()=>stats.reload(),30_000);
    return ()=>clearInterval(timer);
  // Refresh uptime periodically as well as on socket events.
  },[]);
  const [address,setAddress]=useState('');
  const d=stats.data;
  const selected=address||d?.addresses.find(item=>item.url===location.origin)?.url||d?.addresses[0]?.url;
  const uptime=d?Math.floor(d.uptime/3600)+' ч '+Math.floor(d.uptime%3600/60)+' мин':'—';
  return <div className="admin-page"><Section title="Обзор сети" code="NETWATCH / УПРАВЛЕНИЕ"/>
    <InlineError error={stats.error}/>{stats.loading&&<Loading/>}
    {d&&<>
      <div className="stat-grid">{[
        {icon:<Users size={19}/>,title:'Аккаунты',value:number(d.players),detail:number(d.online)+' онлайн'},
        {icon:<Bot size={19}/>,title:'NPC',value:number(d.npcs),detail:'Все персонажи со статусом NPC'},
        {icon:<CircleDollarSign size={19}/>,title:'Эдди в обращении',value:number(d.money),detail:'Евродоллары (€$)'},
        {icon:<Wifi size={19}/>,title:'Подключения',value:number(d.connections),detail:'Активные соединения'}
      ].map(card=><div className="panel stat" key={card.title}><span>{card.icon}{card.title}</span><strong>{card.value}</strong><small>{card.detail}</small></div>)}</div>
      <div className="dashboard-grid">
        <section className="panel connection-panel"><PanelTitle title="Подключение игроков" icon={<QrCode size={19}/>}/>
          <div className="connect-body"><img src={query('/api/qr',{mode:'join',address:selected})} alt="QR-код подключения игроков"/>
          <div><label>Сетевой интерфейс<select value={selected} onChange={event=>setAddress(event.target.value)}>{d.addresses.map(a=><option key={a.url} value={a.url}>{a.label} · {a.url}</option>)}</select></label>
          <a className="local-address" href={selected} target="_blank" rel="noreferrer">{selected}<ArrowUpRight size={15}/></a>
          <p>Игроки подключаются к Wi-Fi мастера и открывают этот адрес или сканируют QR-код.</p></div></div></section>
        <section className="panel server-panel"><PanelTitle title="Сервер" icon={<Activity size={18}/>}/>
          <div className="server-status"><span className="connection"><i/> РАБОТАЕТ</span><dl className="review"><div><dt><Clock3 size={16}/> Время работы</dt><dd>{uptime}</dd></div>
          <div><dt><Database size={16}/> Хранилище</dt><dd>SQLite / WAL</dd></div></dl></div></section>
      </div>
      <section className="panel ledger-panel"><PanelTitle title="Последние операции" icon={<Landmark size={18}/>}>
        <Action variant="ghost" onClick={()=>go('/admin/bank')}>Банк <ArrowUpRight size={15}/></Action></PanelTitle>
        <TransactionRows rows={d.transactions}/></section>
      <div className="dashboard-grid">
        <section className="panel"><PanelTitle title="Последние публикации" icon={<Newspaper size={18}/>}/>
          {d.posts.length?<div className="summary-list">{d.posts.map(p=><button type="button" key={p.id} onClick={()=>go('/admin/news?post='+p.id)}><span><strong>{p.title}</strong><small>{p.name} · {date(p.created_at)}</small></span><ArrowUpRight size={16}/></button>)}</div>:
            <Empty icon={<Newspaper/>} title="Публикаций пока нет"/>}</section>
        <section className="panel"><PanelTitle title="Последние действия" icon={<FileText size={18}/>}/>
          <LogList items={d.logs}/></section></div>
    </>}
  </div>;
}
export function Admin(props:Manage&{path:string;logout:()=>Promise<void>;onReset:()=>void}){
  const {path,go,toast,logout,onReset,rev}=props;
  const route=path.split('?')[0];
  const [npc,setNpc]=useState<ManagedCharacter|null>(null);
  const [mode,setMode]=useState<'npc'|'transfer'>();
  const actor=npc?.id??null;
  const peopleRevision=rev('people');
  useEffect(()=>{
    let current=true;
    const update=()=>void api('/admin/actor','POST',{actor}).catch(error=>{
      if(current&&actor&&error instanceof ApiError&&(error.status===403||error.status===404)){
        setNpc(null);setMode(undefined);
      }
    });
    update();
    const interval=setInterval(update,35_000);
    return ()=>{current=false;clearInterval(interval);};
  },[actor,peopleRevision]);
  function selectNpc(person:ManagedCharacter){
    setNpc(person);setMode(undefined);toast('Активный NPC: '+person.call_sign);
  }
  const active=route==='/admin/agencies'?'/admin/news':route;
  let current;
  switch (active) {
    case '/admin/players': current=<AdminPeople key="players" {...props} npc={false} selectNpc={selectNpc}/>;break;
    case '/admin/npcs': current=<AdminPeople key="npcs" {...props} npc selectNpc={selectNpc}/>;break;
    case '/admin/bank': current=<AdminBank {...props}/>;break;
    case '/admin/chats': current=<AdminChats {...props} npc={npc}/>;break;
    case '/admin/news': current=<AdminNews {...props} npc={npc}/>;break;
    case '/admin/settings': current=<AdminSettings {...props}/>;break;
    case '/admin/backups': current=<AdminBackups {...props} onReset={onReset}/>;break;
    case '/admin/logs': current=<AdminLogs {...props}/>;break;
    default: current=<AdminHome go={go} toast={toast} rev={rev}/>;
  }
  return <div className="admin-grid">
    <aside className="admin-sidebar"><nav aria-label="Разделы NETWATCH">
      {tabs.map(([to,label,Icon])=><button type="button" className={classes(active===to&&'selected')} aria-current={active===to?'page':undefined} key={to} onClick={()=>go(to)}><Icon size={18}/>{label}</button>)}
    </nav><button className="admin-exit" onClick={()=>void logout().catch(e=>toast(message(e),'bad'))}><LogOut size={17}/> Выйти</button></aside>
    <main className="admin-workspace">
      <div className="npc-bar"><button className="npc-select" onClick={()=>setMode('npc')}><Radio size={16}/><span>Активный NPC</span>
        {npc&&<Avatar name={npc.call_sign} src={npc.avatar} size="small"/>}<strong>{npc?.call_sign||'Выбрать'}</strong><ChevronDown size={15}/></button>
        {npc&&<div className="button-row"><Action onClick={()=>go(query('/admin/chats',{character:npc.id}))}><MessageSquare size={16}/> Диалоги</Action>
          <Action onClick={()=>setMode('transfer')}><Landmark size={16}/> Перевод</Action><Action onClick={()=>go('/admin/news')}><Newspaper size={16}/> Публикации</Action>
          <Action variant="ghost" onClick={()=>setNpc(null)}>Снять выбор</Action></div>}</div>
      {current}</main>
    {mode==='npc'&&<AdminPicker npc close={()=>setMode(undefined)} picked={p=>{
      if(!p.active||p.blocked){toast('Персонаж недоступен','bad');return;}selectNpc(p);
    }}/>}
    {mode==='transfer'&&npc&&npcTransfer(npc,toast,()=>setMode(undefined))}
  </div>;
}
