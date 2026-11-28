export const schemaVersion = 1;
export const initialSchema = `
CREATE TABLE users (
  id INTEGER PRIMARY KEY, role TEXT NOT NULL CHECK(role IN ('player','admin')),
  secret TEXT NOT NULL
);
CREATE UNIQUE INDEX single_admin ON users(role) WHERE role='admin';
CREATE TABLE attachments (
  id TEXT PRIMARY KEY, owner INTEGER REFERENCES users(id), created_at INTEGER NOT NULL
);
CREATE TABLE characters (
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER UNIQUE REFERENCES users(id),
  name TEXT NOT NULL, call_sign TEXT NOT NULL, call_key TEXT NOT NULL UNIQUE,
  about TEXT NOT NULL DEFAULT '', avatar TEXT REFERENCES attachments(id),
  npc INTEGER NOT NULL DEFAULT 0 CHECK(npc IN (0,1)),
  active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
  blocked INTEGER NOT NULL DEFAULT 0 CHECK(blocked IN (0,1)),
  muted_until INTEGER NOT NULL DEFAULT 0, news_until INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
);
CREATE TABLE wallets (
  character INTEGER PRIMARY KEY REFERENCES characters(id),
  balance INTEGER NOT NULL DEFAULT 0 CHECK(balance BETWEEN 0 AND 1000000000000),
  frozen INTEGER NOT NULL DEFAULT 0 CHECK(frozen IN (0,1))
);
CREATE TABLE sessions (
  token TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id),
  csrf TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);
CREATE INDEX sessions_expires ON sessions(expires);
CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE admin_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT, administrator INTEGER NOT NULL REFERENCES users(id),
  action TEXT NOT NULL, object TEXT NOT NULL, previous TEXT, next TEXT,
  reason TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL
);
CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kind TEXT NOT NULL CHECK(kind IN ('transfer','grant','debit','adjust','reversal')),
  sender INTEGER REFERENCES characters(id), recipient INTEGER REFERENCES characters(id),
  amount INTEGER NOT NULL CHECK(amount>0 AND amount<=1000000000000),
  memo TEXT NOT NULL DEFAULT '', admin INTEGER REFERENCES users(id),
  reversal_of INTEGER UNIQUE REFERENCES transactions(id), audit_id INTEGER REFERENCES admin_logs(id),
  status TEXT NOT NULL DEFAULT 'completed' CHECK(status='completed'), created_at INTEGER NOT NULL,
  CHECK(sender IS NOT NULL OR recipient IS NOT NULL),
  CHECK(sender IS NULL OR recipient IS NULL OR sender<>recipient)
);
CREATE INDEX ledger_sender ON transactions(sender,id);
CREATE INDEX ledger_recipient ON transactions(recipient,id);
CREATE TABLE requests (
  scope TEXT NOT NULL, key TEXT NOT NULL, fingerprint TEXT NOT NULL, result INTEGER NOT NULL,
  PRIMARY KEY(scope,key)
);
CREATE TABLE conversations (
  id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL CHECK(kind IN ('global','direct','group')),
  title TEXT NOT NULL, avatar TEXT REFERENCES attachments(id), owner INTEGER REFERENCES characters(id),
  pair TEXT UNIQUE, created_at INTEGER NOT NULL
);
CREATE UNIQUE INDEX single_global ON conversations(kind) WHERE kind='global';
CREATE TABLE conversation_members (
  chat_id INTEGER NOT NULL REFERENCES conversations(id), character INTEGER NOT NULL REFERENCES characters(id),
  read_through INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(chat_id,character)
);
CREATE INDEX members_character ON conversation_members(character,chat_id);
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, chat_id INTEGER NOT NULL REFERENCES conversations(id),
  sender INTEGER REFERENCES characters(id), kind TEXT NOT NULL CHECK(kind IN ('text','system','transfer')),
  body TEXT NOT NULL DEFAULT '', image TEXT REFERENCES attachments(id), transaction_id INTEGER UNIQUE REFERENCES transactions(id),
  deleted INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX messages_chat ON messages(chat_id,id);
CREATE INDEX messages_sender ON messages(sender,id);
CREATE TABLE news_agencies (
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL UNIQUE,
  logo TEXT REFERENCES attachments(id), description TEXT NOT NULL DEFAULT ''
);
CREATE TABLE news_posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT, author INTEGER REFERENCES characters(id), agency INTEGER REFERENCES news_agencies(id),
  title TEXT NOT NULL, body TEXT NOT NULL, category TEXT NOT NULL, image TEXT REFERENCES attachments(id),
  pinned INTEGER NOT NULL DEFAULT 0, urgent INTEGER NOT NULL DEFAULT 0, deleted INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL, CHECK(author IS NULL OR agency IS NULL)
);
CREATE INDEX news_feed ON news_posts(deleted,urgent DESC,pinned DESC,id DESC);
CREATE INDEX news_author ON news_posts(author,id);
CREATE TABLE news_comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT, post INTEGER NOT NULL REFERENCES news_posts(id),
  author INTEGER REFERENCES characters(id), body TEXT NOT NULL, created_at INTEGER NOT NULL
);
CREATE INDEX news_comments_post ON news_comments(post,id);
CREATE TABLE notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT, character INTEGER NOT NULL REFERENCES characters(id),
  kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, href TEXT NOT NULL,
  seen INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
);
CREATE INDEX notifications_character ON notifications(character,id);
CREATE INDEX notifications_unread ON notifications(character,seen);
INSERT INTO conversations (id,kind,title,created_at) VALUES (1,'global','NIGHT CITY GLOBAL',unixepoch()*1000);
`;
