// express-session store backed by the same SQLite database, so logins and carts survive restarts.
const session = require('express-session');

class SqliteStore extends session.Store {
  constructor(db) {
    super();
    db.exec('CREATE TABLE IF NOT EXISTS sessions (sid TEXT PRIMARY KEY, sess TEXT NOT NULL, expires INTEGER NOT NULL)');
    this.q = {
      get: db.prepare('SELECT sess, expires FROM sessions WHERE sid=?'),
      set: db.prepare('INSERT INTO sessions (sid, sess, expires) VALUES (?, ?, ?) ON CONFLICT(sid) DO UPDATE SET sess=excluded.sess, expires=excluded.expires'),
      del: db.prepare('DELETE FROM sessions WHERE sid=?'),
      touch: db.prepare('UPDATE sessions SET expires=? WHERE sid=?'),
      prune: db.prepare('DELETE FROM sessions WHERE expires < ?'),
    };
    this.prune();
    setInterval(() => this.prune(), 60 * 60 * 1000).unref();
  }
  expires(sess) { return sess && sess.cookie && sess.cookie.expires ? new Date(sess.cookie.expires).getTime() : Date.now() + 86400000; }
  prune() { this.q.prune.run(Date.now()); }
  get(sid, cb) {
    try { const r = this.q.get.get(sid); cb(null, r && r.expires > Date.now() ? JSON.parse(r.sess) : null); } catch (e) { cb(e); }
  }
  set(sid, sess, cb) { try { this.q.set.run(sid, JSON.stringify(sess), this.expires(sess)); cb && cb(null); } catch (e) { cb && cb(e); } }
  destroy(sid, cb) { try { this.q.del.run(sid); cb && cb(null); } catch (e) { cb && cb(e); } }
  touch(sid, sess, cb) { try { this.q.touch.run(this.expires(sess), sid); cb && cb(null); } catch (e) { cb && cb(e); } }
}

module.exports = SqliteStore;
