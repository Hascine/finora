const { seedDefaultCategories } = require('./seed');
// Buat user + space PERSONAL + keanggotaan owner + kategori bawaan (port handle_new_user, 015). Panggil di dalam transaksi.
async function createUserWithSpace(c, { username, passwordHash, displayName }) {
  const u = await c.query('INSERT INTO users(username,password_hash,display_name) VALUES($1,$2,$3) RETURNING id,username,display_name', [username, passwordHash, displayName]);
  const user = u.rows[0];
  const s = await c.query("INSERT INTO spaces(type,name,created_by) VALUES('PERSONAL',$1,$2) RETURNING id", [displayName + "'s Space", user.id]);
  await c.query("INSERT INTO space_members(space_id,user_id,role) VALUES($1,$2,'owner')", [s.rows[0].id, user.id]);
  await seedDefaultCategories(c, s.rows[0].id);
  return user;
}
module.exports = { createUserWithSpace };
