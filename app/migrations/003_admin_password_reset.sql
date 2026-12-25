-- Reset password dibantu admin. Aditif: akun existing lain tetap user.
ALTER TABLE users ADD COLUMN IF NOT EXISTS role text NOT NULL DEFAULT 'user';
DO $$ BEGIN
  ALTER TABLE users ADD CONSTRAINT users_role_chk CHECK (role IN ('user', 'admin'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Pemilik yang dikonfirmasi eksplisit oleh Badzlin. Tidak ada akun lain dipromosikan.
UPDATE users SET role = 'admin' WHERE username = 'badzlinmaladzi' AND role <> 'admin';

CREATE TABLE IF NOT EXISTS password_resets (
  id bigserial PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS password_resets_one_active
  ON password_resets(user_id) WHERE used_at IS NULL AND revoked_at IS NULL;
