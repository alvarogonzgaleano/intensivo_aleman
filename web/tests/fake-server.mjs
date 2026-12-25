import assert from 'node:assert/strict';

export class MemoryStorage {
  constructor() { this.map = new Map(); }
  getItem(k) { return this.map.get(k) ?? null; }
  setItem(k, v) { this.map.set(k, String(v)); }
  removeItem(k) { this.map.delete(k); }
}

/** Imita lo que usa la app de Supabase, con las mismas reglas que supabase/schema.sql. */
export class FakeServer {
  constructor() { this.users = {}; this.clock = Date.now(); this.maxRows = 1000; this.bank = { bank_articles: new Map(), bank_tests: new Map() }; this.videoTests = new Map(); }

  user(id) { return (this.users[id] ??= { profile: null, cards: new Map(), days: new Map(), articles: new Map(), videos: new Map() }); }

  /** Tablas del banco común: todos leen, y cada uno solo añade y borra lo suyo. */
  bankTable(table, user, now) {
    const rows = this.bank[table];
    const error = this.withoutBank ? { code: 'PGRST205' } : null;
    const read = (r) => structuredClone({ ...r, bank_tests: [...this.bank.bank_tests.values()].filter((t) => t.article_id === r.id) });
    const removable = (ids) => ids.filter((id) => rows.get(id)?.shared_by === user);
    const erase = async (ids) => {
      if (table === 'bank_articles' && removable(ids).some((id) => read(rows.get(id)).bank_tests.length)) return { error: { code: '23503' } };
      for (const id of removable(ids)) rows.delete(id);
      return { error };
    };
    const q = {
      select: () => q,
      order: () => q,
      eq: (_, id) => ({ maybeSingle: async () => ({ data: rows.has(id) ? read(rows.get(id)) : null, error }) }),
      range: async () => ({ data: error ? null : [...rows.values()].map(read), error }),
      upsert: async (list) => {
        if (!error) for (const r of list) if (!rows.has(r.id)) rows.set(r.id, { ...structuredClone(r), shared_by: user, created_at: now() });
        return { data: null, error };
      },
      delete: () => ({ eq: (_, id) => erase([id]), in: (_, ids) => erase(ids) }),
    };
    return q;
  }

  /** Tests de TV compartidos: se piden por subtítulo y nivel. */
  videoBank(user, now) {
    const error = this.withoutVideos ? { code: 'PGRST205' } : null;
    let rows = [...this.videoTests.values()];
    const q = {
      select: () => q,
      eq: (column, value) => { rows = rows.filter((r) => r[column] === value); return q; },
      order: async () => ({ data: error ? null : structuredClone(rows), error }),
      upsert: async (list) => {
        if (!error) for (const r of list) if (!this.videoTests.has(r.id)) this.videoTests.set(r.id, { ...structuredClone(r), shared_by: user, created_at: now() });
        return { data: null, error };
      },
    };
    return q;
  }

  client(id) {
    const server = this;
    const now = () => new Date((server.clock += 1)).toISOString();
    return {
      from(table) {
        if (server.bank[table]) return server.bankTable(table, id, now);
        if (table === 'bank_video_tests') return server.videoBank(id, now);
        const u = server.user(id);
        let rows = { profiles: u.profile ? [u.profile] : [], card_progress: [...u.cards.values()],
          daily_progress: [...u.days.values()], articles: [...u.articles.values()], videos: [...u.videos.values()] }[table].map((r) => ({ ...r }));
        const missing = (server.withoutArticles && table === 'articles') || (server.withoutVideos && table === 'videos') ? { code: 'PGRST205' } : null;
        const q = {
          select: () => q,
          gte: (c, v) => { rows = rows.filter((r) => r[c] >= v); return q; },
          order: () => q,
          maybeSingle: async () => ({ data: rows[0] || null, error: null }),
          range: async (a, b) => ({ data: missing ? null : rows.slice(a, Math.min(b + 1, a + server.maxRows)), error: missing }),
        };
        return q;
      },
      async rpc(name, { p_epoch, p_rows, p_cards, p_days, p_settings }) {
        assert.ok(['push_progress', 'push_articles', 'push_videos'].includes(name));
        if (server.down) return { data: null, error: new Error('Failed to fetch') };
        const u = server.user(id);
        if (name !== 'push_progress') {
          const saved = u[name.slice('push_'.length)];
          u.profile ??= { epoch: p_epoch, goals: {}, settings_at: 0 };
          if (u.profile.epoch !== p_epoch) return { data: u.profile.epoch, error: null };
          for (const r of structuredClone(p_rows)) {
            if (!(saved.get(r.id)?.changed_at >= r.changed_at)) saved.set(r.id, { ...r, updated_at: now() });
          }
          return { data: p_epoch, error: null };
        }
        u.profile ??= { epoch: p_epoch, goals: {}, settings_at: 0 };
        if (p_epoch < u.profile.epoch) return { data: u.profile.epoch, error: null };
        if (p_epoch > u.profile.epoch) { u.cards.clear(); u.days.clear(); u.articles.clear(); u.videos.clear(); u.profile.epoch = p_epoch; }
        for (const c of p_cards) {
          const k = `${c.deck}/${c.card_id}`;
          if (!u.cards.has(k) || c.last_at > u.cards.get(k).last_at) u.cards.set(k, { ...c, updated_at: now() });
        }
        for (const d of p_days) {
          const k = `${d.deck}/${d.day}/${d.device}`;
          const old = u.days.get(k) || { answers: 0, fresh: 0 };
          u.days.set(k, { ...d, answers: Math.max(d.answers, old.answers), fresh: Math.max(d.fresh, old.fresh), updated_at: now() });
        }
        if (p_settings && p_settings.at > u.profile.settings_at) {
          Object.assign(u.profile, { goals: p_settings.goals, settings_at: p_settings.at });
        }
        return { data: p_epoch, error: null };
      },
    };
  }
}
