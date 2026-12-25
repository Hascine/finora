const bcrypt = require('bcryptjs');
const pool = require('../src/db');
if (!/\/finora_test$/.test(process.env.DATABASE_URL || '')) throw new Error('hanya finora_test');
(async () => {
  for (const [username, displayName, role, password] of [['adminui', 'Admin UI', 'admin', 'Synthetic-Ui-Admin-12'], ['userui', 'User UI', 'user', 'Synthetic-Ui-User-12']]) {
    const { rows: [user] } = await pool.query(`INSERT INTO users(username,password_hash,display_name,role) VALUES($1,$2,$3,$4)
      ON CONFLICT(username) DO UPDATE SET password_hash=EXCLUDED.password_hash,display_name=EXCLUDED.display_name,role=EXCLUDED.role
      RETURNING id`, [username, await bcrypt.hash(password, 4), displayName, role]);
    const membership = await pool.query('SELECT 1 FROM space_members WHERE user_id=$1 AND deleted_at IS NULL LIMIT 1', [user.id]);
    if (!membership.rowCount) {
      const { rows: [space] } = await pool.query("INSERT INTO spaces(type,name,created_by) VALUES('PERSONAL',$1,$2) RETURNING id", [`Personal ${displayName}`, user.id]);
      await pool.query("INSERT INTO space_members(space_id,user_id,role) VALUES($1,$2,'owner')", [space.id, user.id]);
    }
  }
  console.log('synthetic UI accounts and personal spaces prepared in finora_test');
  await pool.end();
})().catch(async e => { console.error(e.message); await pool.end(); process.exit(1); });
