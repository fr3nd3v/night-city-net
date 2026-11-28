import {createServer} from 'node:http';
import {timingSafeEqual} from 'node:crypto';
import express, {type Request, type Response, type NextFunction} from 'express';
import {Server} from 'socket.io';
import type {Character, Identity} from '../shared/model.js';
import {Store} from './store.js';
import {check, digest, Problem, random} from './util.js';

export type Session={token:string;user:number;role:'admin'|'player';character:number|null;csrf:string;expires:number};
const ttl=7*24*60*60_000;
function cookie(header?:string) {
  return /(?:^|;\s*)nc_session=([a-f0-9]{64})(?:;|$)/.exec(header||'')?.[1];
}
export class Runtime {
  app=express();
  http=createServer(this.app);
  io:Server;
  maintenance=false;
  private limits=new Map<string,{count:number;until:number}>();
  private online=new Map<number,Set<string>>();
  private acting=new Map<string,{character:number;until:number}>();
  readonly host:string;
  constructor(readonly store:Store,readonly port=3000,host='0.0.0.0') {
    this.host=host;
    this.io=new Server(this.http,{
      serveClient:false,
      maxHttpBufferSize:4096,
      allowRequest:(req,done)=>done(null,!this.maintenance && this.validOrigin(req.headers.origin,req.headers.host,req.headers['sec-fetch-site']))
    });
    this.io.use((socket,next)=>{
      const sess=this.readSession(socket.request.headers.cookie);
      if(this.maintenance || !sess || socket.handshake.auth.csrf!==sess.csrf) return next(new Error('Требуется вход в NET.'));
      socket.data.session=sess;
      next();
    });
    this.io.on('connection',socket=>{
      const sess:Session=socket.data.session;
      if (this.maintenance || !this.readSession(socket.request.headers.cookie)) {socket.disconnect(true); return;}
      void socket.join('session:'+sess.token);
      void socket.join('user:'+sess.user);
      if(sess.role==='admin') void socket.join('admin');
      if(sess.character) {
        const character=sess.character;
        const set=this.online.get(character)||new Set<string>();
        void socket.join('person:'+character);
        this.online.set(character,set);
        set.add(socket.id);
        if(set.size===1) this.invalidate('presence');
        socket.on('disconnect',()=>{
          set.delete(socket.id);
          if(!set.size){this.online.delete(character);this.invalidate('presence');}
        });
      }
      // WebSocket clients receive invalidations only. All reads and writes go through the authenticated HTTP API.
      socket.use((_packet,next)=>{
        if (!this.readSession(socket.request.headers.cookie)) socket.disconnect(true);
        next(new Error('Команда недоступна.'));
      });
      socket.on('error',()=>{});
      const expiration=setTimeout(()=>socket.disconnect(true),Math.max(1,sess.expires-Date.now())).unref();
      socket.on('disconnect',()=>{clearTimeout(expiration);this.invalidate('connections',[]);});
      this.invalidate('connections',[]);
    });
    this.app.disable('x-powered-by');
    this.app.use((req,res,next)=>{
      res.set({
        'X-Content-Type-Options':'nosniff','X-Frame-Options':'DENY','Referrer-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
      });
      if(req.path.startsWith('/api/')){
        res.set('Cache-Control','no-store');
        if(this.maintenance) return next(new Problem(503,'Сеть в режиме обслуживания. Подключитесь снова через несколько секунд.'));
        if(!['GET','HEAD','OPTIONS'].includes(req.method) && !this.validOrigin(req.get('origin'),req.get('host'),req.get('sec-fetch-site'))) {
          return next(new Problem(403,'Запрос должен исходить из локального приложения.'));
        }
      }
      next();
    });
    this.app.use(express.json({limit:'128kb'}));
  }
  validOrigin(origin?:string, host?:string, site?:string) {
    if (site==='cross-site') return false;
    return !origin || origin===`http://${host}` || origin===`https://${host}`;
  }
  writable() {check(!this.maintenance,503,'Сеть в режиме обслуживания.');}
  isOnline(character:number) {
    return this.online.has(character) || [...this.acting.values()].some(a=>a.character===character&&a.until>Date.now());
  }
  setActor(token:string,character:number|null){
    const previous=this.acting.get(token);
    if(character) this.acting.set(token,{character,until:Date.now()+95_000});
    else this.acting.delete(token);
    if(previous?.character!==character || (previous&&previous.until<=Date.now())) this.invalidate('presence');
  }
  expireActors(){
    for(const [token,actor] of this.acting) if(actor.until<=Date.now()) this.setActor(token,null);
  }
  clearActor(character:number){
    for(const [token,actor] of this.acting) if(actor.character===character) this.setActor(token,null);
  }
  clearActors(){
    this.acting.clear();
  }
  readSession(header?:string) {
    const value=cookie(header);
    if (!value) return undefined;
    return this.store.get<Session>(`SELECT s.token,s.csrf,s.expires,u.id user,u.role,c.id character
      FROM sessions s JOIN users u ON u.id=s.user_id LEFT JOIN characters c ON c.user_id=u.id
      WHERE s.token=? AND s.expires>? AND (u.role='admin' OR (c.active=1 AND c.blocked=0))`,digest(value),Date.now());
  }
  session(req:Request) {
    this.writable();
    const session=this.readSession(req.headers.cookie);
    check(session,401,'Подключитесь к NET.');
    if (!['GET','HEAD','OPTIONS'].includes(req.method)) {
      const value=req.get('x-nc-csrf')||'';
      check(value.length===64 && Buffer.byteLength(value)===64 && timingSafeEqual(Buffer.from(value),Buffer.from(session.csrf)),403,'Обновите страницу и повторите запрос.');
    }
    return session;
  }
  admin(req:Request) {
    const session=this.session(req);
    check(session.role==='admin',403,'Доступ разрешён только мастеру.');
    return session;
  }
  player(req:Request) {
    const session=this.session(req);
    check(session.role==='player' && session.character,403,'Требуется игровой NET ID.');
    return session as Session & {character:number};
  }
  issue(res:Response,user:number,role:Identity['role'],character:Character|null) {
    const token=random(), csrf=random();
    this.store.run('INSERT INTO sessions(token,user_id,csrf,expires) VALUES(?,?,?,?)',digest(token),user,csrf,Date.now()+ttl);
    res.cookie('nc_session',token,{httpOnly:true,sameSite:'strict',maxAge:ttl,path:'/',secure:false});
    res.json({role,character,csrf} satisfies Identity);
  }
  invalidate(area:string, targets?:number[]) {
    if (!targets) this.io.emit('refresh',area);
    else this.io.to(['admin',...new Set(targets.map(target=>'person:'+target))]).emit('refresh',area);
  }
  disconnectSession(token:string){this.setActor(token,null);this.io.in('session:'+token).disconnectSockets(true);}
  disconnectUser(user:number){this.io.in('user:'+user).disconnectSockets(true);}
  limit(key:string,max:number,ms:number) {
    const now=Date.now();
    if (this.limits.size>1000) for (const [k,value] of this.limits) if (value.until<=now) this.limits.delete(k);
    if(this.limits.size>4000&&!this.limits.has(key)) throw new Problem(429,'Слишком много попыток. Повторите позже.');
    let value=this.limits.get(key);
    if(!value || value.until<=now){value={count:0,until:now+ms};this.limits.set(key,value);}
    check(value.count<max,429,'Слишком много попыток. Повторите позже.');
    value.count++;
  }
  clearLimit(key:string){this.limits.delete(key);}
}
export function errors(error:unknown,_req:Request,res:Response,next:NextFunction) {
  if(res.headersSent) return next(error);
  if(error instanceof Problem) return res.status(error.status).json({error:error.message});
  const e=error as {name?:string;type?:string;issues?:{message:string}[]};
  if(e.name==='ZodError') {
    const message=e.issues?.[0]?.message;
    return res.status(400).json({error:message && /[А-Яа-я]/.test(message)?message:'Проверьте заполнение полей и допустимые значения.'});
  }
  if(e.type==='entity.too.large') return res.status(413).json({error:'Файл или запрос превышает допустимый размер.'});
  if(e.type==='entity.parse.failed') return res.status(400).json({error:'Некорректные данные запроса.'});
  console.error(error);
  res.status(500).json({error:'Сервер временно недоступен. Повторите запрос.'});
}
