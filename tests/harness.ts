import {mkdtempSync,rmSync} from 'node:fs';
import {once} from 'node:events';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import request from 'supertest';
import type {AddressInfo} from 'node:net';
import {app} from '../server/app';
import {Store} from '../server/store';
import {setupAdmin} from '../server/people';
import type {Identity} from '../shared/model';

export const masterPassword='NCN-test-strong-password';
export const pin='601337';
export const testKey=()=>crypto.randomUUID();
export const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+cni8AAAAASUVORK5CYII=','base64');
export async function realm(existing?:string){
  const root=existing||mkdtempSync(join(tmpdir(),'ncn-world-'));
  const store=new Store(join(root,'data'),join(root,'uploads'),join(root,'backups'));
  const rt=app(store);
  if(!existing)await setupAdmin(rt,masterPassword);
  rt.http.listen(0,'127.0.0.1');
  await once(rt.http,'listening');
  const origin='http://127.0.0.1:'+(rt.http.address() as AddressInfo).port;
  return {root,origin,rt,http:request(rt.http),async stop(remove=true){
    await new Promise<void>(resolve=>rt.io.close(()=>resolve()));
    rt.store.db.close();
    if(remove)rmSync(root,{recursive:true,force:true});
  }};
}
export type World=Awaited<ReturnType<typeof realm>>;
export type Auth={cookie:string;csrf:string;identity:Identity};
type Response={headers:Record<string,string|string[]>;body:Identity};
function parse(response:Response):Auth{
  const cookie=response.headers['set-cookie'];
  return {cookie:(Array.isArray(cookie)?cookie[0]:cookie).split(';')[0],csrf:response.body.csrf,identity:response.body};
}
export async function login(world:World,login:string,secret=pin,admin=false){
  return parse(await world.http.post('/api/auth/login').send({login,secret,admin}).expect(200));
}
export async function master(world:World){return login(world,'',masterPassword,true);}
export async function player(world:World,call_sign:string){
  return parse(await world.http.post('/api/auth/register').send({name:'Игрок '+call_sign,call_sign,pin,confirm:pin}).expect(200));
}
export const opts=(auth:Auth)=>({Cookie:auth.cookie,'X-NC-CSRF':auth.csrf});
export const cid=(auth:Auth)=>auth.identity.character!.id;
