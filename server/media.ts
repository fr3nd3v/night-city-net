import express from 'express';
import {randomUUID} from 'node:crypto';
import {writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import sharp from 'sharp';
import QRCode from 'qrcode';
import {z} from 'zod';
import type {Runtime} from './runtime.js';
import {addresses,check,netId,Problem} from './util.js';

export function media(rt:Runtime) {
  const {app,store:s}=rt;
  app.post('/api/attachments',express.raw({type:'application/octet-stream',limit:'12mb'}),async(req,res)=>{
    const session=rt.session(req);
    rt.limit('image:'+session.user,50,60_000);
    const max=s.settings().uploadMB*1024*1024;
    check(Buffer.isBuffer(req.body)&&req.body.length,400,'Выберите изображение.');
    check(req.body.length<=max,413,'Изображение превышает допустимый размер.');
    let buffer:Buffer;
    try {
      const image=sharp(req.body,{limitInputPixels:25_000_000,failOn:'error'});
      const info=await image.metadata();
      check(['jpeg','png','webp','gif','heif'].includes(info.format||''),400,'Поддерживаются JPEG, PNG, WebP, GIF и HEIF.');
      buffer=await image.rotate().resize({width:1600,height:1600,fit:'inside',withoutEnlargement:true}).webp({quality:83}).toBuffer();
    } catch(error) {
      if(error instanceof Problem) throw error;
      throw new Problem(400,'Файл повреждён или имеет слишком высокое разрешение.');
    }
    const current=rt.session(req);
    check(current.token===session.token,401,'Подключитесь к NET снова.');
    const key=randomUUID();
    const file=join(s.uploads,key+'.webp');
    writeFileSync(file,buffer,{flag:'wx'});
    try {
      s.run('INSERT INTO attachments(id,owner,created_at) VALUES(?,?,?)',key,session.user,Date.now());
    } catch(error) {
      rmSync(file,{force:true});
      throw error;
    }
    res.status(201).json({id:key});
  });
  app.get('/api/attachments/:id',(req,res)=>{
    const session=rt.session(req);
    const value=z.string().uuid().parse(req.params.id);
    const allowed=s.get(`SELECT 1 FROM attachments a WHERE a.id=? AND (
      a.owner=? OR ?=1 OR EXISTS(SELECT 1 FROM characters WHERE avatar=a.id AND active=1)
      OR EXISTS(SELECT 1 FROM news_posts p LEFT JOIN news_agencies n ON p.agency=n.id
        LEFT JOIN characters c ON c.id=p.author WHERE p.deleted=0 AND (p.image=a.id OR n.logo=a.id OR c.avatar=a.id))
      OR EXISTS(SELECT 1 FROM conversations c JOIN conversation_members cm ON cm.chat_id=c.id
        WHERE cm.character=? AND (c.kind<>'global' OR ?=1) AND (
          c.avatar=a.id OR EXISTS(SELECT 1 FROM messages m LEFT JOIN characters sender ON sender.id=m.sender
            WHERE m.chat_id=c.id AND m.deleted=0 AND (m.image=a.id OR sender.avatar=a.id))))
      )`,value,session.user,Number(session.role==='admin'),session.character,Number(s.settings().globalChat));
    check(allowed,404,'Изображение недоступно.');
    res.type('webp').set('Cache-Control','private, max-age=0, must-revalidate')
      .sendFile(join(s.uploads,value+'.webp'),err=>{if(err&&!res.headersSent) res.status(404).json({error:'Изображение недоступно.'});});
  });
  app.get('/api/qr',async(req,res)=>{
    const session=rt.session(req);
    const mode=z.enum(['join','pay']).parse(req.query.mode);
    const choice=z.string().max(200).optional().parse(req.query.address);
    const local=addresses(rt.port);
    const origin='http://'+req.get('host');
    const base=choice&&local.some(a=>a.url===choice)?choice:origin;
    check(!choice||local.some(a=>a.url===choice),400,'Выберите локальный сетевой интерфейс.');
    if(mode==='join') check(session.role==='admin',403,'Доступ разрешён только мастеру.');
    if(mode==='pay') check(session.character,403,'Требуется игровой NET ID.');
    const destination=mode==='pay'?`${base}/bank?pay=${netId(session.character!)}`:base;
    const png=await QRCode.toBuffer(destination,{width:320,margin:2,errorCorrectionLevel:'M'});
    res.type('png').send(png);
  });
}
