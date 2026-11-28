import express from 'express';
import {existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {Runtime,errors} from './runtime.js';
import {Store} from './store.js';
import {people} from './people.js';
import {bank} from './bank.js';
import {chats} from './chat.js';
import {news} from './news.js';
import {media} from './media.js';
import {admin} from './admin.js';
import {backups} from './backup.js';

export function app(store=new Store(),port=3000,host='0.0.0.0') {
  const rt=new Runtime(store,port,host);
  people(rt);
  bank(rt);
  chats(rt);
  news(rt);
  media(rt);
  admin(rt);
  backups(rt);
  rt.app.use('/api',(_req,res)=>res.status(404).json({error:'Раздел недоступен.'}));
  const path=resolve(process.env.CLIENT_DIR||'dist/client');
  const html=join(path,'index.html');
  rt.app.use(express.static(path,{index:false,dotfiles:'deny',maxAge:'1h'}));
  rt.app.get('/{*route}',(_,res)=>{
    if(existsSync(html)) res.set('Cache-Control','no-cache').sendFile(html);
    else res.status(503).send('Сначала соберите приложение командой npm run build.');
  });
  rt.app.use(errors);
  return rt;
}
