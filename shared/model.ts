export const categories = ['Городские новости','Криминал','Корпорации','Политика','Экономика','Слухи','Объявления','Личные публикации','Срочные новости'] as const;
export const maxMoney = 1_000_000_000_000;
export const defaults = {
  network: 'NIGHT CITY NET', campaign: '', startingBalance: 0, maxTransfer: 1_000_000,
  registration: true, transfers: true, globalChat: true, groups: true, publishing: true,
  comments: true, uploadMB: 5, backupMinutes: 0
};
export type Settings = typeof defaults;
export type Character = {
  id: number; net_id: string; name: string; call_sign: string; avatar: string | null;
  about: string; created_at: number; online: boolean; account: string; npc: number;
};
export const characterLabel=(p:Pick<Character,'call_sign'|'net_id'|'name'>)=>p.call_sign===p.net_id?p.name:p.call_sign;
export type ManagedCharacter = Character & {
  balance: number; frozen: number; blocked: number; active: number; has_account: boolean;
  muted_until: number; news_until: number;
};
export type Wallet = {balance: number; frozen: number; account: string; net_id: string};
export type Transaction = {
  id: number; kind: 'transfer'|'grant'|'debit'|'adjust'|'reversal';
  sender: number|null; recipient: number|null; amount: number; memo: string;
  created_at: number; admin: number|null; reversal_of: number|null; reversed: number;
  sender_name: string|null; recipient_name: string|null; audit_id: number|null; status: 'completed';
};
export type Chat = {
  id: number; kind: 'global'|'direct'|'group'; title: string; avatar: string|null;
  owner: number|null; peer: number|null; peer_net: string|null; online: boolean; unread: number; last: string|null; last_at: number|null; peer_npc: number;
};
export type Message = {
  id: number; chat_id: number; sender: number|null; author: string|null; author_npc: number|null; avatar: string|null;
  kind: 'text'|'transfer'|'system'; body: string; image: string|null;
  created_at: number; deleted: number; transaction?: Transaction;
};
export type Post = {
  id: number; author: number|null; agency: number|null; name: string;
  avatar: string|null; title: string; body: string; category: typeof categories[number];
  image: string|null; pinned: number; urgent: number; deleted: number; created_at: number; comments: number;
};
export type Comment = {
  id: number; post: number; author: number|null; name: string; avatar: string|null; body: string; created_at: number;
};
export type Agency = {id: number; name: string; logo: string|null; description: string};
export type Notice = {id: number; kind: string; title: string; body: string; href: string; seen: number; created_at: number};
export type Identity = {role: 'admin'|'player'; character: Character|null; csrf: string};
export type Log = {id: number; administrator: number; action: string; object: string; previous: string|null; next: string|null; reason: string; created_at: number};
export type Dashboard = {
  players: number; online: number; npcs: number; money: number; connections: number; uptime: number;
  addresses: {label:string; url:string}[]; transactions: Transaction[]; posts: Post[]; logs: Log[];
};
export type Page<T> = {items:T[]; next:number|null};
