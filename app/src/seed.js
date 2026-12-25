// Kategori bawaan untuk space baru (port seed_default_categories, 014)
const DEFAULT_CATEGORIES = [
  ['Gaji', 'income'], ['Makan', 'expense'], ['Transport', 'expense'], ['Anak', 'expense'],
  ['Rumah Tangga', 'expense'], ['Internet / PLN / WiFi', 'expense'], ['Kesehatan', 'expense'], ['Tabungan', 'expense']
];
async function seedDefaultCategories(db, spaceId) {
  for (const [name, type] of DEFAULT_CATEGORIES)
    await db.query('INSERT INTO categories(space_id,name,type) VALUES($1,$2,$3)', [spaceId, name, type]);
}
module.exports = { seedDefaultCategories };
