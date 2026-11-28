import {useState} from 'react';
import {ArrowRight,Cpu,Globe2,KeyRound,Radio,ScanLine,ShieldCheck,UserRound,Wifi} from 'lucide-react';
import type {Identity} from '../shared/model';
import {api} from './api';
import {Action,Brand,Form,InlineError,value} from './ui';
import {sound,wakeAudio} from './sound';

export type PublicInfo={network:string;campaign:string;registration:boolean;ready:boolean};
export function Access({admin,info,onLogin,error}:{admin:boolean;info?:PublicInfo;onLogin:(identity:Identity)=>void;error?:string}){
  const [mode,setMode]=useState<'start'|'login'|'create'>(admin?'login':'start');
  const create=mode==='create';
  const ready=info?.ready;
  async function send(data:FormData){
    wakeAudio();
    if(create){
      const identity=await api<Identity>('/auth/register','POST',{name:value(data,'name'),pin:value(data,'pin')});
      sound('login');
      onLogin(identity);
      return;
    }
    const identity=await api<Identity>('/auth/login','POST',{login:value(data,'login'),secret:value(data,'secret'),admin});
    sound('login');
    onLogin(identity);
  }
  return <div className={'access-shell'+(!admin?' player-access access-'+mode:'')}>
    <header className="access-header"><Brand admin={admin} network={info?.network}/><div className="access-connection"><Wifi size={16}/><span>ЛОКАЛЬНАЯ СЕТЬ</span></div></header>
    <main className="access-grid">
      <section className="access-hero" aria-label="NIGHT CITY NET">
        <div className="hero-top"><span><ScanLine size={17}/> PERSONAL NETWORK TERMINAL</span><span className="hero-coordinate">NC / 2077</span></div>
        <div className="access-hero-text"><div className="eyebrow"><i className="signal"/> ESTABLISHING CONNECTION<span className="blink">...</span></div>
          <h1>{admin?<>NET<br/><em>WATCH</em></>:info?.network&&info.network!=='NIGHT CITY NET'?info.network:<>NIGHT<span className="hero-break"><br/></span> CITY<br/><em>NET<span className="hero-period">.</span></em></>}</h1>
          {info?.campaign&&<p>{info.campaign}</p>}
        </div>
        <div className="hero-bottom"><span><Globe2 size={16}/> NIGHT CITY / LOCAL GRID</span><span className="hero-bars" aria-hidden="true"/></div>
      </section>
      <section className="access-form">
        <div className="access-form-core">
          {admin&&<div className="terminal-mark"><span><ShieldCheck size={25}/></span><small>NETWATCH / ADMIN</small></div>}
          <h2>{admin?'Вход мастера':create?'Создать NET ID':mode==='login'?'Вход в сеть':'Подключение к NET'}</h2>
          {admin&&<p className="access-help">Введите пароль, заданный в консоли сервера.</p>}
          <InlineError error={error||(!ready&&info?'Мастер ещё настраивает сеть.':undefined)}/>
          {mode==='start'?<div className="access-fields access-choices">
            <Action variant="primary" onClick={()=>setMode('login')}>ВОЙТИ В СЕТЬ <ArrowRight size={17}/></Action>
            <Action disabled={!ready||!info?.registration} onClick={()=>setMode('create')}>СОЗДАТЬ NET ID <ArrowRight size={17}/></Action>
            {ready&&!info?.registration&&<small>Регистрация временно закрыта.</small>}
          </div>:<>
          <Form key={mode} submit={send} label={create?'Создать NET ID':'Подключиться'} className="access-fields" disabled={!!info&&(!ready||create&&!info.registration)}>
            {create?<><label>Имя персонажа<input name="name" required maxLength={80} autoComplete="off"/></label>
              <label>PIN-код<input name="pin" type="password" inputMode="numeric" pattern="[0-9]{4}" required maxLength={4} autoComplete="new-password" placeholder="4 цифры"/></label>
            </>:<>
              {!admin&&<label>NET ID или позывной<span className="input-icon"><UserRound size={17}/><input name="login" required maxLength={80} placeholder="Позывной / NC-0001" autoComplete="username"/></span></label>}
              <label>{admin?'Пароль мастера':'PIN-код'}<span className="input-icon"><KeyRound size={17}/><input name="secret" type="password" required maxLength={admin?128:12} inputMode={admin?undefined:'numeric'} autoComplete="current-password" placeholder={admin?'Пароль':'PIN'}/></span></label>
            </>}
          </Form>
          {!admin&&<Action className="access-second" onClick={()=>setMode('start')}>Назад</Action>}
          </>}
        </div>
      </section>
    </main>
    <footer className="access-footer"><span><Cpu size={15}/> NIGHT CITY NET OPERATIONS</span><a href={admin?'/':'/admin'}>{admin?<Globe2 size={15}/>:<Radio size={15}/>} {admin?'Терминал игрока':'Терминал мастера'} <ArrowRight size={15}/></a></footer>
  </div>;
}
