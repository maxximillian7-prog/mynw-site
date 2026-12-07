-- Durable local request allocation for @pt_ryadom; UTC calendar days.
CREATE TABLE IF NOT EXISTS public.pr_buffer_request_budget_daily (
 day_utc date PRIMARY KEY,
 read_count integer NOT NULL DEFAULT 0 CHECK (read_count >= 0),
 write_count integer NOT NULL DEFAULT 0 CHECK (write_count >= 0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
