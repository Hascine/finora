-- Finora skema lokal (port dari supabase/migrations 001..024, tanpa RLS / auth.users Supabase).
-- Pengecekan keanggotaan & role dilakukan di API (src/access.js); trigger di sini hanya
-- menjaga invarian struktural yang tak boleh pecah walau ada bug di kode aplikasi.

CREATE TYPE space_type AS ENUM ('PERSONAL', 'COLLABORATIVE');
CREATE TYPE member_role AS ENUM ('owner', 'admin', 'member', 'viewer');
CREATE TYPE account_type AS ENUM ('cash', 'bank', 'ewallet', 'saving', 'other');
CREATE TYPE category_type AS ENUM ('income', 'expense');
CREATE TYPE transaction_type AS ENUM ('income', 'expense', 'transfer_in', 'transfer_out');
CREATE TYPE pot_entry_type AS ENUM ('allocation', 'transfer_in', 'transfer_out');

-- profiles Supabase -> users (login lokal). id = id profile lama supaya rujukan tetap nyambung.
CREATE TABLE users (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  username                text NOT NULL UNIQUE,
  password_hash           text NOT NULL,
  display_name            text NOT NULL,
  avatar_url              text,
  onboarding_completed_at timestamptz,
  created_at              timestamptz NOT NULL DEFAULT now(),
  updated_at              timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);
CREATE INDEX idx_sessions_user ON sessions(user_id);

-- kode undangan pendaftaran akun baru (sekali pakai), dibuat lewat scripts/create-invite.js
CREATE TABLE signup_invites (
  id         bigserial PRIMARY KEY,
  code_hash  text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  used_at    timestamptz,
  used_by    uuid REFERENCES users(id)
);

CREATE TABLE spaces (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  type               space_type NOT NULL,
  name               text NOT NULL,
  created_by         uuid NOT NULL REFERENCES users(id),
  monthly_pot_budget numeric(14, 2),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz
);
-- tepat satu space PERSONAL aktif per user, dijamin di level database
CREATE UNIQUE INDEX one_personal_space_per_user ON spaces (created_by) WHERE type = 'PERSONAL' AND deleted_at IS NULL;

CREATE TABLE space_members (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id   uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id),
  role       member_role NOT NULL,
  invited_by uuid REFERENCES users(id),
  joined_at  timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE UNIQUE INDEX one_active_membership ON space_members (space_id, user_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_space_members_user ON space_members(user_id) WHERE deleted_at IS NULL;

CREATE TABLE space_invites (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id   uuid NOT NULL REFERENCES spaces(id) ON DELETE CASCADE,
  code       text NOT NULL UNIQUE DEFAULT substr(replace(gen_random_uuid()::text, '-', ''), 1, 10),
  role       member_role NOT NULL DEFAULT 'member' CHECK (role <> 'owner'),
  created_by uuid NOT NULL REFERENCES users(id),
  max_uses   integer CHECK (max_uses IS NULL OR max_uses > 0),
  uses_count integer NOT NULL DEFAULT 0,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_space_invites_space ON space_invites(space_id);

CREATE TABLE accounts (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id                 uuid NOT NULL REFERENCES spaces(id),
  name                     text NOT NULL,
  type                     account_type NOT NULL,
  provider                 text,
  account_number           text,
  initial_balance          numeric(14, 2) NOT NULL DEFAULT 0,
  is_active                boolean NOT NULL DEFAULT true,
  include_in_total_balance boolean NOT NULL DEFAULT true,
  created_by               uuid NOT NULL REFERENCES users(id),
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  deleted_at               timestamptz
);
CREATE INDEX idx_accounts_space ON accounts(space_id) WHERE deleted_at IS NULL;

CREATE TABLE categories (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id   uuid NOT NULL REFERENCES spaces(id),
  name       text NOT NULL,
  type       category_type NOT NULL,
  parent_id  uuid REFERENCES categories(id),
  is_active  boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX idx_categories_space ON categories(space_id) WHERE deleted_at IS NULL;

CREATE TABLE pots (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id   uuid NOT NULL REFERENCES spaces(id),
  name       text NOT NULL,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX idx_pots_space ON pots(space_id) WHERE deleted_at IS NULL;

CREATE TABLE transactions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  space_id         uuid NOT NULL REFERENCES spaces(id),
  account_id       uuid NOT NULL REFERENCES accounts(id),
  category_id      uuid REFERENCES categories(id),
  pot_id           uuid REFERENCES pots(id),
  created_by       uuid NOT NULL REFERENCES users(id),
  type             transaction_type NOT NULL,
  amount           numeric(14, 2) NOT NULL CHECK (amount > 0),
  transaction_date date NOT NULL,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz
);
CREATE INDEX idx_transactions_space_date ON transactions(space_id, transaction_date DESC) WHERE deleted_at IS NULL;
CREATE INDEX idx_transactions_account ON transactions(account_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_transactions_pot ON transactions(pot_id) WHERE deleted_at IS NULL AND pot_id IS NOT NULL;
CREATE INDEX idx_transactions_category ON transactions(category_id) WHERE deleted_at IS NULL AND category_id IS NOT NULL;

CREATE TABLE transfers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_account_id    uuid NOT NULL REFERENCES accounts(id),
  to_account_id      uuid NOT NULL REFERENCES accounts(id),
  from_space_id      uuid NOT NULL REFERENCES spaces(id),
  to_space_id        uuid NOT NULL REFERENCES spaces(id),
  out_transaction_id uuid NOT NULL REFERENCES transactions(id),
  in_transaction_id  uuid NOT NULL REFERENCES transactions(id),
  amount             numeric(14, 2) NOT NULL CHECK (amount > 0),
  transfer_date      date NOT NULL,
  note               text,
  counted_as_expense boolean NOT NULL DEFAULT false,
  created_by         uuid NOT NULL REFERENCES users(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  deleted_at         timestamptz,
  CHECK (from_account_id <> to_account_id)
);
CREATE INDEX idx_transfers_from_space ON transfers(from_space_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_transfers_to_space ON transfers(to_space_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_transfers_out_tx ON transfers(out_transaction_id);
CREATE INDEX idx_transfers_in_tx ON transfers(in_transaction_id);

-- pair_id: dua leg transfer antar pot berbagi pair_id supaya bisa dihapus bersama (NULL untuk data lama)
CREATE TABLE pot_entries (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pot_id     uuid NOT NULL REFERENCES pots(id),
  space_id   uuid NOT NULL REFERENCES spaces(id),
  type       pot_entry_type NOT NULL,
  amount     numeric(14, 2) NOT NULL CHECK (amount > 0),
  note       text,
  entry_date date NOT NULL DEFAULT current_date,
  pair_id    uuid,
  created_by uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE INDEX idx_pot_entries_pot ON pot_entries(pot_id) WHERE deleted_at IS NULL;
CREATE INDEX idx_pot_entries_space ON pot_entries(space_id) WHERE deleted_at IS NULL;

-- ---------- view saldo (selalu dihitung, tidak disimpan) ----------
CREATE VIEW account_balances AS
SELECT a.id AS account_id, a.space_id,
  a.initial_balance + COALESCE(SUM(CASE
    WHEN t.type IN ('income', 'transfer_in') THEN t.amount
    WHEN t.type IN ('expense', 'transfer_out') THEN -t.amount
  END), 0) AS balance,
  a.include_in_total_balance
FROM accounts a
LEFT JOIN transactions t ON t.account_id = a.id AND t.deleted_at IS NULL
WHERE a.deleted_at IS NULL
GROUP BY a.id;

CREATE VIEW space_balances AS
SELECT space_id, SUM(balance) AS total_balance
FROM account_balances
WHERE include_in_total_balance
GROUP BY space_id;

-- pot_balances: leg transfer yang diberi pot_id ikut dihitung (perbaikan 023 dipertahankan)
CREATE VIEW pot_balances AS
SELECT p.id AS pot_id, p.space_id,
  COALESCE(SUM(CASE
    WHEN pe.type IN ('allocation', 'transfer_in') THEN pe.amount
    WHEN pe.type = 'transfer_out' THEN -pe.amount
  END), 0)
  + COALESCE((SELECT SUM(t.amount) FROM transactions t
              WHERE t.pot_id = p.id AND t.type IN ('income', 'transfer_in') AND t.deleted_at IS NULL), 0)
  - COALESCE((SELECT SUM(t.amount) FROM transactions t
              WHERE t.pot_id = p.id AND t.type IN ('expense', 'transfer_out') AND t.deleted_at IS NULL), 0)
  AS balance
FROM pots p
LEFT JOIN pot_entries pe ON pe.pot_id = p.id AND pe.deleted_at IS NULL
WHERE p.deleted_at IS NULL
GROUP BY p.id;

-- ---------- trigger invarian (013, 020 + space_id turunan) ----------
-- space_id transaksi selalu diturunkan dari akun, tak pernah dipercaya dari klien
CREATE FUNCTION set_transaction_space_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT space_id INTO new.space_id FROM accounts WHERE id = new.account_id;
  RETURN new;
END $$;
CREATE TRIGGER trg_set_transaction_space_id BEFORE INSERT OR UPDATE OF account_id ON transactions
  FOR EACH ROW EXECUTE FUNCTION set_transaction_space_id();

-- space_id entri pot diturunkan dari pot-nya (di Supabase lama klien bisa mengirim space_id lain)
CREATE FUNCTION set_pot_entry_space_id() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  SELECT space_id INTO new.space_id FROM pots WHERE id = new.pot_id;
  RETURN new;
END $$;
CREATE TRIGGER trg_set_pot_entry_space_id BEFORE INSERT OR UPDATE OF pot_id ON pot_entries
  FOR EACH ROW EXECUTE FUNCTION set_pot_entry_space_id();

CREATE FUNCTION protect_space_immutable_fields() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF new.type IS DISTINCT FROM old.type THEN RAISE EXCEPTION 'space type cannot be changed'; END IF;
  IF new.created_by IS DISTINCT FROM old.created_by THEN RAISE EXCEPTION 'space owner cannot be changed'; END IF;
  IF old.type = 'PERSONAL' AND new.deleted_at IS NOT NULL AND old.deleted_at IS NULL THEN
    RAISE EXCEPTION 'a personal space cannot be deleted';
  END IF;
  RETURN new;
END $$;
CREATE TRIGGER trg_protect_space_immutable_fields BEFORE UPDATE ON spaces
  FOR EACH ROW EXECUTE FUNCTION protect_space_immutable_fields();

CREATE FUNCTION guard_membership_changes() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_type space_type; v_owners integer;
BEGIN
  SELECT type INTO v_type FROM spaces WHERE id = new.space_id;
  IF v_type = 'PERSONAL' THEN RAISE EXCEPTION 'personal space membership cannot be changed'; END IF;
  -- keanggotaan yang sudah dihapus tidak boleh dihidupkan lagi (di Supabase lama anggota bisa meng-undelete barisnya sendiri)
  IF old.deleted_at IS NOT NULL AND new.deleted_at IS NULL THEN
    RAISE EXCEPTION 'a removed membership cannot be reactivated';
  END IF;
  IF old.role = 'owner' AND (new.role <> 'owner' OR new.deleted_at IS NOT NULL) THEN
    SELECT count(*) INTO v_owners FROM space_members
      WHERE space_id = new.space_id AND role = 'owner' AND deleted_at IS NULL AND id <> old.id;
    IF v_owners = 0 THEN RAISE EXCEPTION 'a collaborative space must always have at least one owner'; END IF;
  END IF;
  RETURN new;
END $$;
CREATE TRIGGER trg_guard_membership_changes BEFORE UPDATE ON space_members
  FOR EACH ROW EXECUTE FUNCTION guard_membership_changes();

-- leg transfer hanya boleh diubah lewat fungsi transfer di backend (yang menyalakan flag lokal-transaksi)
CREATE FUNCTION protect_transfer_legs() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF old.type IN ('transfer_in', 'transfer_out')
     AND coalesce(current_setting('finora.allow_transfer_leg_write', true), '') <> 'true' THEN
    RAISE EXCEPTION 'transfer transactions can only be modified via the transfer functions';
  END IF;
  RETURN new;
END $$;
CREATE TRIGGER trg_protect_transfer_legs BEFORE UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION protect_transfer_legs();
