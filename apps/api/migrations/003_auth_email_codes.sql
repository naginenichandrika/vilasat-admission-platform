CREATE TABLE auth_email_codes (
  email text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('registration', 'password_reset')),
  code_hash text NOT NULL,
  pending_registration jsonb,
  expires_at timestamptz NOT NULL,
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, purpose)
);

CREATE INDEX auth_email_codes_expires_at_idx ON auth_email_codes (expires_at);
