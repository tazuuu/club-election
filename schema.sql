-- Club Election Database Schema (PostgreSQL / Supabase / Neon)
-- Note: The API also initializes these tables automatically on first request.

-- Secret ballot design: voters table stores ONLY who voted (name + phone),
-- with NO link or reference to which candidate they chose.
CREATE TABLE IF NOT EXISTS voters (
  id BIGSERIAL PRIMARY KEY,
  voter_name TEXT NOT NULL,
  phone_display TEXT NOT NULL,
  phone_norm TEXT NOT NULL UNIQUE,
  voted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Aggregate vote totals per candidate (updated atomically during voting)
CREATE TABLE IF NOT EXISTS vote_counts (
  category_id TEXT NOT NULL,
  candidate_id TEXT NOT NULL,
  votes INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (category_id, candidate_id)
);

-- Seed all 8 candidates safely (idempotent)
INSERT INTO vote_counts (category_id, candidate_id, votes) VALUES
  ('cat1', 'seheer', 0),
  ('cat1', 'abid', 0),
  ('cat1', 'manikandan', 0),
  ('cat1', 'arjun_pp', 0),
  ('cat2', 'pranav', 0),
  ('cat2', 'anas', 0),
  ('cat2', 'vishnu', 0),
  ('cat2', 'arun_e', 0)
ON CONFLICT (category_id, candidate_id) DO NOTHING;

-- Optional: lock down Supabase public PostgREST access (our app uses Vercel /api/*)
ALTER TABLE voters ENABLE ROW LEVEL SECURITY;
ALTER TABLE vote_counts ENABLE ROW LEVEL SECURITY;
