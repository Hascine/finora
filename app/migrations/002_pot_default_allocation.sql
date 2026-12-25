-- Nominal alokasi rutin terakhir tiap pot (diisi otomatis di form "Alokasi ke pot"); NULL = belum ada.
ALTER TABLE pots ADD COLUMN default_allocation numeric(14, 2);

-- Backfill: nominal entri allocation terakhir (tidak terhapus) tiap pot
UPDATE pots p SET default_allocation = x.amount
FROM (
  SELECT DISTINCT ON (pot_id) pot_id, amount
  FROM pot_entries
  WHERE type = 'allocation' AND deleted_at IS NULL
  ORDER BY pot_id, entry_date DESC, created_at DESC
) x
WHERE x.pot_id = p.id;
