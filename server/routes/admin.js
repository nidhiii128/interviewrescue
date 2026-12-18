export function adminRoutes(app, { db, admin }) {
  const one = (sql, ...args) => db.prepare(sql).get(...args).n ?? 0;
  app.get('/api/admin/stats', admin, (req, res) => {
    const marked = one("SELECT COUNT(*) AS n FROM blocks WHERE status != 'pending'");
    const done = one("SELECT COUNT(*) AS n FROM blocks WHERE status = 'done'");
    res.json({
      users: one('SELECT COUNT(*) AS n FROM users'),
      activeThisWeek: one('SELECT COUNT(*) AS n FROM users WHERE last_seen > ?', Date.now() - 7 * 864e5),
      plansBuilt: one('SELECT COUNT(*) AS n FROM interviews WHERE built = 1'),
      returningUsers: one('SELECT COUNT(*) AS n FROM (SELECT user_id FROM interviews GROUP BY user_id HAVING COUNT(*) > 1)'),
      doneShare: marked ? Math.round((done / marked) * 100) : 0,
      mocksTaken: one('SELECT COUNT(*) AS n FROM mocks WHERE answers IS NOT NULL'),
      payingUsers: one("SELECT COUNT(DISTINCT user_id) AS n FROM payments WHERE status = 'paid'"),
      revenueRupees: one("SELECT SUM(amount) AS n FROM payments WHERE status = 'paid'") / 100,
      reports: db.prepare('SELECT id, topic, comment, created FROM reports ORDER BY id DESC LIMIT 50').all(),
    });
  });
}
